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
  if(!(result.residual<.0001 && result.results.length===5 && result.cases.length===2)) throw Error('Incomplete result')
  if(!result.results.some(r=>r.error?.includes('shells'))) throw Error('Disconnected candidate was not rejected')
  if(result.results.some(r=>r.curve===result.curve && r.error)) throw Error('Selected invalid candidate')
  if(result.results.some(r=>r.compliance<result.compliance)) throw Error('Did not select the stiffest')
  return {first,last,selected:result.curve,results:result.results}
})()
