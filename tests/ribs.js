(() => {
  const assert=(value,message)=>{if(!value) throw Error(message)}
  const file=readSTL(bracketSTL())
  const config={...defaults,resolution:16,iterations:15,goal:'volume',fraction:.4,patch:.12,
    support:'base',loads:[{cell:[15,2,10],face:'+X',vector:[0,0,-200]}],
    build:buildDefaults,ribs:{expand:true,extra:.05}}
  const run=(c,part=file)=>{
    const m=problem(c,part), original=m.active.slice(),result=optimize(m,c)
    const {choice,ribStudy:study,results}=result
    assert(m.active.every((v,i)=>v===original[i]),'Changed input geometry')
    assert(choice.penalty<=.001 && result.residual<=1.05e-6,'Rank or equilibrium failure')
    if(!study) return result
    for(const row of results.filter(r=>r.rib && !r.error)) {
      assert(row.volumeFraction<=study.cap,'Rib exceeded material cap')
      if(!c.ribs.expand) assert(!row.outsideMM3,'Unapproved growth')
    }
    const actual=result.fill.reduce((s,v,i)=>s+(m.active[i]?0:v*m.pitch**3),0)
    assert(Math.abs(actual-(result.outsideMM3||0))<.1,'Incorrect outside volume')
    const verified=verifyShape(m,c,result.mesh,result.fields.energy)
    assert(verified.summary.residual<=1.05e-6,'A rib lost a load or support on the finer grid')
    assert(Math.abs(verified.summary.volumeMM3/result.volume-1)<1e-6,'Finer mesh volume changed')
    for(const d of result.alternatives) {
      const score=results[d.index], trial=inspectAlternative(m,c,d,score)
      assert(Math.abs(trial.summary.movement-score.movement)<1e-8,'Rebuilt trial movement differs')
    }
    return result
  }
  const plain=run({...config,ribs:undefined})
  const fixed=run(config)
  const start=fixed.results[fixed.ribStudy.beforeIndex]
  assert(start.volume===plain.volume && start.compliance===plain.compliance,'Reference differs from Off')
  assert(fixed.rib && fixed.outsideMM3>0 && fixed.movement<plain.movement &&
    fitsVolume(fixed.volumeFraction,config.fraction),'Failed to redistribute the fixed volume')
  assert(fixed.alternatives.some(d=>d.reason==='unbraced'),'No baseline comparison')
  const inside=run({...config,ribs:{extra:0,expand:false}})
  assert(!inside.outsideMM3,'Rib crossed original boundary')
  const efficient=run({...config,goal:'efficient'})
  const initial=efficient.results[efficient.ribStudy.beforeIndex]
  assert(efficient.volume>initial.volume && efficient.volume<=initial.volume*1.05 &&
    efficient.compliance*efficient.volume<initial.compliance*initial.volume,'Added material failed to earn its cost')
  const limit=.025
  const light=run({...config,goal:'movement',limit})
  assert(light.movement<=limit && light.volume<light.results[light.ribStudy.beforeIndex].volume,'Lost the movement limit')
  const wall=run({...config,goal:'movement',limit,support:'wall'})
  const unbraced=wall.results[wall.ribStudy.beforeIndex]
  assert(unbraced.movement<=limit && wall.movement<=limit && wall.volume<unbraced.volume,'A passing bracket got heavier')
  const unchanged=run({...config,goal:'efficient',dimensions:[160,60,120],ribs:{expand:false,extra:.05},
    points:{supports:[{cell:[0,1,10],face:'-X'},{cell:[0,4,1],face:'-X'}]},
    loads:[{cell:[12,1,11],face:'+Z',vector:[0,0,-200]}]},null)
  assert(!unchanged.rib && unchanged.ribStudy.passing>0 && unchanged.choice.selectedIndex===unchanged.ribStudy.beforeIndex,
    'A rib that failed to improve the score displaced the original')
  assert(unchanged.alternatives.some(d=>d.reason==='rib'),'Lost the nonwinning rib comparison')
  const contact=problem({...config,support:'wall',loads:[{cell:[3,2,5],face:'+X',vector:[0,0,-200]}]},file)
  const bridge=ribDensity(contact,new Float32Array(contact.active.length),
    {pointsMM:[[5,25,55],[55,25,55],[90,25,55],[155,25,55]]},2,ribSpace(contact,{expand:true}).allowed)
  const loaded=3+16*(2+6*5)
  assert(contact.keep[loaded] && !bridge[loaded+1] && bridge[loaded+2]>0,'Buried a contact in a rib')
  const guide=parseRibGuide('X,Y,Z\r\n44,28,40\r\n99,25,62\n')
  const loadFace=6*(15+16*(2+6*10))+1
  const twoSupports={...config,points:{supports:[{cell:[6,2,11],face:'+Z'},{cell:[1,3,0],face:'-Z'}]},
    loads:[{cellFaces:true,paintGrid:[16,6,12],paint:[[loadFace,0xffffffff,0xffffffff]],vector:[0,0,-200]}]}
  const braced=run(twoSupports)
  const other=braced.alternatives.find(d=>d.reason==='unbraced')
  const model=problem(twoSupports,file)
  const without=inspectAlternative(model,twoSupports,other,braced.results[other.index])
  const finer={}
  for(const method of ['uniform','adaptive']) {
    const pair=[without,braced].map(trial=>verifyShape(model,twoSupports,trial.mesh,trial.fields.energy,()=>{},method).summary)
    assert(pair[1].movement<pair[0].movement && Math.abs(pair[1].volumeMM3/pair[0].volumeMM3-1)<.0002,
      'The selected rib lost its benefit on the '+method+' grid')
    finer[method]=pair.map(s=>s.movement)
  }
  const guided=run({...twoSupports,ribs:{expand:true,guide}})
  const trials=guided.results.filter(r=>r.rib)
  assert(trials.length===2 && trials.every(r=>r.rib.pointsMM.slice(1,3).join()===guide.join()),'Lost CSV guide')
  const shares=guided.ribStudy.beforeReactions.map(p=>p.share)
  assert(shares.length===2 && shares[trials[0].rib.support]===Math.min(...shares),'Did not start at least engaged support')
  assert(guided.reactions.length===2 && Math.abs(guided.reactions.reduce((s,r)=>s+r.cases[0].force[2],0)-200)<.01,
    'Added material changed force balance')
  for(const text of ['0,0,0','a,b,c\n1,2,3','1,2,3\n4,,5','1,2,3\n0,0,999']) {
    let failed=false
    try{checkRibSettings(problem(config,file),{guide:parseRibGuide(text)})} catch {failed=true}
    assert(failed,'Accepted invalid guide')
  }
  return {before:plain.movement,fixed:fixed.movement,extra:efficient.volume/initial.volume-1,
    movementLimit:light.movement,volume:light.volumeFraction,wall:[unbraced.volumeFraction,wall.volumeFraction],shares,finer}
})()
