(() => {
  const config={...defaults,resolution:16,iterations:15,secondary:0.3}
  const m=problem(config)
  let first, last
  const result=optimize(m,config,progress=>{
    if(progress.stage==='density'){
      if(!first) first=progress.compliance
      last=progress.compliance
      if(Math.abs(progress.volume-config.fraction)>.0002) throw Error('OC budget failure')
    }
  })
  if(!(last<first*.9 && result.compliance<first)) throw Error('Missed improvement')
  if(!(result.residual<=1.05e-6 && result.results.filter(r=>!r.variant).length===5 && result.cases.length===2)) throw Error('Incomplete result')
  if(!result.results.some(r=>r.error?.includes('shells'))) throw Error('Disconnected candidate was not rejected')
  if(result.results[result.choice.selectedIndex].error) throw Error('Selected invalid candidate')
  if(result.results.some(r=>1.001*r.compliance<result.compliance)) throw Error('Exceeded the compliance allowance')
  const full = new Elasticity(m,m.fixed)
  full.assemble(m.active)
  let originalCompliance=0
  for (const force of m.forces)
    originalCompliance+=full.solve(force,new Float64Array(force.length),1e-7,2500).compliance
  for(const [work,expected] of [[result.originalFields.energy,originalCompliance],[result.fields.energy,result.compliance]]) {
    if(work?.length!==m.active.length || !work.every(Number.isFinite))
      throw Error('Expected a finite energy field on the design grid')
    if(Math.abs(2*work.reduce((a,b)=>a+b,0)/expected-1)>1e-4)
      throw Error('Twice the strain energy must sum to the compliance of its own shape across all load cases')
  }
  if(!(originalCompliance<result.compliance)) throw Error('The uncut beam should be stiffer')
  return {first,last,selected:result.curve,results:result.results}
})()
