(() => {
  const study=(overrides={})=>{
    const c={...defaults,resolution:16,iterations:15,goal:'efficient',...overrides}
    const m=problem(c), result=optimize(m,c)
    const score=r=>c.goal==='efficient'?r.compliance*r.volumeFraction:
      c.goal==='movement'?(r.movement<=c.limit?r.volumeFraction:Infinity):r.compliance
    const rows=result.results.filter(r=>!r.error && Number.isFinite(score(r)))
    const best=Math.min(...rows.map(score))
    const initial=materialTargets(m,c)
    const targets=new Set(result.results.filter(r=>!r.variant).map(r=>r.target))
    if(c.goal==='movement' && rows.some(r=>!r.variant && r.target>m.minPercent/100) &&
       !rows.some(r=>r.target===m.minPercent/100) && targets.size===initial.length)
      throw Error('Skipped the search between material targets')
    for(const fraction of new Set([...initial,...targets])) {
      const tried=result.results.filter(r=>r.target===fraction && !r.variant)
      if(new Set(tried.map(r=>r.curve)).size!==5) throw Error('Skipped curves at '+fraction)
    }
    for(const variant of ['energy','smooth']) {
      const steps=result.results.filter(r=>r.variant===variant).map(r=>r.scale)
      if(!steps.includes(1) || !steps.includes(.5)) throw Error('Missing adjustment size for '+variant)
    }
    const eligible=rows.filter(r=>score(r)<=1.001*best)
    if(!(score(result)<=1.001*best)) throw Error('Exceeded the 0.1% allowance')
    if(!(result.normalVariation>0 && result.normalVariation===Math.min(...eligible.map(r=>r.normalVariation))))
      throw Error('Missed the smoothest qualifying surface')
    const {choice,results}=result
    if(choice.allowance!==.001 || choice.penalty!==score(result)/best-1) throw Error('Misreported the trade-off')
    if(!rows.every(r=>r.volumeFraction<=r.target && r.volumeFraction>=.9998*r.target && r.residual<=1.05e-6))
      throw Error('Insufficient precision for a ranked shape')
    if(score(results[choice.bestIndex])!==best || results[choice.selectedIndex].volume!==result.volume)
      throw Error('Report does not identify both designs')
    if(result.residual>1.05e-6 || Math.abs(result.fields.energy.reduce((s,e)=>s+e,0)*2/result.compliance-1)>1e-4)
      throw Error('Wrong physics on the selected surface')
    if(validateMesh(surface(m,result.density,result.curve,result.fraction).mesh).volume!==result.volume)
      throw Error('Selected STL cannot be reproduced')
    const ids=new Set([choice.selectedIndex])
    const named=[{index:choice.selectedIndex,names:choice.names},...result.alternatives]
    const shapes=new Set(named.map(({index})=>results[index].volume+','+results[index].normalVariation))
    if(!result.alternatives.length || shapes.size!==named.length) throw Error('Missing or duplicate comparison')
    for(const [name,measure] of [['Lightest',s=>s.volume],['Stiffest',s=>s.compliance],
      ['Balanced',s=>s.compliance*s.volumeFraction]]) {
      const matches=named.filter(d=>d.names.includes(name))
      if(matches.length!==1 || measure(results[matches[0].index])!==Math.min(...rows.map(measure)))
        throw Error('Wrong comparison for '+name)
    }
    if(named.some(d=>d.names.includes('Print-friendly'))) throw Error('No print settings to rank')
    if(c.goal==='volume' && named.some(d=>results[d.index].volumeFraction>c.fraction))
      throw Error('Comparison exceeded fixed volume')
    for(const design of result.alternatives) {
      const row=results[design.index]
      if(ids.has(design.index) || !rows.includes(row) || design.withinBand!==(score(row)<=1.001*best) ||
        design.penalty!==score(row)/best-1) throw Error('Comparison does not match an eligible trial')
      ids.add(design.index)
      const preview=inspectAlternative(m,c,design,row)
      if(preview.summary.cases.length!==result.cases.length || preview.summary.residual>1.05e-6 ||
         Math.abs(preview.summary.movement-row.movement)>1e-8 ||
         Math.abs(2*preview.fields.energy.reduce((s,e)=>s+e,0)/row.compliance-1)>1e-5)
        throw Error('Alternative does not have its own field solution')
      if(validateMesh(preview.mesh).volume!==row.volume) throw Error('Comparison geometry differs')
    }
    return {curve:result.curve,kept:result.volumeFraction,penalty:choice.penalty,eligible:eligible.length}
  }
  const light=study({goal:'movement',limit:.0255,iterations:12})
  if(light.kept>.301) throw Error('Missed a passing shape at 30 percent')
  const side=study({goal:'movement',limit:.03154,iterations:19,dimensions:[160,30,30],secondary:.5,
    loads:[[173,0,-100],[-173,0,-100]].map(vector=>({face:'+X',cell:[15,1,1],vector}))})
  const tight={...defaults,goal:'movement',resolution:16,iterations:15,limit:.005}
  let message=''
  try { optimize(problem(tight),tight) } catch(error) { message=error.message }
  const minimum=Number(message.match(/smallest movement was ([0-9.e+-]+)/)?.[1])
  if(!(minimum>.005 && minimum<=.005039)) throw Error('Incorrect closest movement: '+message)
  return {light,side,efficient:study(),volume:study({goal:'volume',fraction:.4})}
})()
