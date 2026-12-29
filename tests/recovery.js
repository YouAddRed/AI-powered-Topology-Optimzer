(() => {
  const check=(ok,why)=>{if(!ok) throw Error(why)}
  const beam={...defaults,resolution:16,iterations:5,goal:'movement',limit:1e-10,build:buildDefaults}
  function failure(c,kind,offer,part) {
    const m=problem(c,part)
    const original=JSON.stringify(c)
    let failed
    try { optimize(m,c,undefined,offer) } catch(error) {failed=error}
    check(failed instanceof Error && failed.recovery?.kind===kind,'Expected '+kind+' rejection, got '+failed)
    check(JSON.stringify(c)===original,'A failed solve changed the settings')
    return failed.recovery
  }
  const plain=failure(beam,'movement')
  check(!plain.solved,'Opted into a new movement limit without permission')
  function alternative(c,part) {
    const {solved:r,bestMM,limitMM}=failure(c,'movement',true,part)
    const passing=r.results.filter(row=>!row.error && (!c.build?.requireWalls ||
      (row.build.walls.tested && !row.build.walls.thin)))
    check(bestMM===Math.min(...passing.map(row=>row.movement)),'Incorrect measured movement')
    check(bestMM>c.limit && bestMM<=limitMM && limitMM<=bestMM*1.0001,'Incorrect proposed limit')
    const eligible=passing.filter(row=>row.movement<=limitMM)
    const min=Math.min(...eligible.map(row=>row.volumeFraction))
    check(r.results[r.choice.bestIndex].volumeFraction===min && r.volumeFraction<=min*1.001,
      'A lighter qualifying design was skipped')
    check(r.results[r.choice.selectedIndex].movement===r.movement && r.movement<=limitMM,'Selection mismatch')
    check(r.alternatives.every(d=>eligible.includes(r.results[d.index])),'Invalid alternative')
    if(c.ribs) check(r.ribStudy.passing===eligible.filter(row=>row.rib).length,'Stale rib count')
    check(r.build.walls.tested && r.paths.fixed && r.paths.loaded,'Incomplete mesh checks')
    check(r.history.length===c.iterations && r.frames.at(-1).iter===c.iterations,'Missing replay')
    check(r.fields.stress.some(Boolean) && r.originalFields.stress.some(Boolean) &&
      Math.abs(r.fields.energy.reduce((a,b)=>a+b)*2/r.compliance-1)<1e-4,'Wrong maps')
    check(r.residual<=1.05e-6 && validateMesh(r.mesh).volume===r.volume,'Invalid solved geometry')
    return limitMM
  }
  const limitMM=alternative(beam)
  check(limitMM===plain.limitMM,'Opt-in changed the offer')
  const accepted={...beam,limit:limitMM}
  const fresh=optimize(problem(accepted),accepted,undefined,true)
  check(fresh.movement<=limitMM && fresh.build.walls.tested,'A fresh solve missed the offered limit')
  const bracket={...beam,curve:'Cubic Bézier',support:'base',patch:.12,ribs:{expand:true,extra:.05},
    loads:[{cell:[15,2,10],face:'+X',vector:[0,0,-200]}],build:{...buildDefaults,requireWalls:true}}
  const bracketLimit=alternative(bracket,readSTL(bracketSTL()))
  const walls=failure({...beam,build:{...buildDefaults,wall:25,requireWalls:true}},'walls',true)
  check(walls.wallMM===25 && walls.thin && walls.tested && !walls.solved,'Bypassed a required wall')
  const manual={...beam,goal:'efficient',build:{...buildDefaults,wall:25,requireWalls:true}}
  const proposal=failure(manual,'walls',true)
  check(proposal.nextWallMM>0 && proposal.nextWallMM<25,'Missing measured wall option')
  const revised={...manual,build:{...manual.build,wall:proposal.nextWallMM}}
  const passing=optimize(problem(revised),revised)
  check(passing.build.walls.tested && !passing.build.walls.thin,'New wall target did not pass the retry')
  const locked=failure({...manual,build:{...manual.build,filament:{}}},'walls',true)
  check(!locked.nextWallMM && !walls.nextWallMM,'Changed printer settings or ignored a motion limit')
  check(!failure(manual,'walls').nextWallMM,'Made a proposal without opt-in')
  const shape=failure({...beam,goal:'volume',fraction:.12,curve:'Catmull-Rom',patch:.12},'shape',true)
  check(shape.reasons.length>0 && !shape.solved,'Unverified geometry offered')
  return {limitMM,bracketLimit,thin:walls.thin}
})()
