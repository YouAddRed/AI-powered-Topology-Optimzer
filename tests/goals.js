(() => {
  for (const [shortSide, radius] of [[6,1.55],[12,1.55],[16,2],[24,3],[48,3]]) {
    if(smoothingRadius({nx:64,ny:shortSide,nz:48})!==radius) throw Error('Smoothing did not follow the grid')
  }
  const base={...defaults,resolution:16,iterations:14,goal:'efficient'}
  const m=problem(base)
  const r=optimize(m,base)
  const choices=r.results.filter(row=>!row.error)
  if(new Set(choices.map(x=>x.target)).size<3) throw Error('Too few material amounts checked')
  const efficiencyCost=x=>x.volumeFraction*x.compliance
  if(choices.some(x=>1.001*efficiencyCost(x)<efficiencyCost(r))) throw Error('Exceeded the efficiency allowance')
  const limit=choices.map(x=>x.movement).sort((a,b)=>a-b)[Math.floor(choices.length/2)]
  const constrained=optimize(m,{...base,goal:'movement',limit})
  if(!(constrained.movement<=limit)) throw Error('Movement limit exceeded')
  if(constrained.results.some(x=>x.movement<=limit && 1.001*x.volumeFraction<constrained.volumeFraction))
    throw Error('Passed over a lighter feasible shape')
  let failed=false
  try {optimize(m,{...base,goal:'movement',limit:1e-10})}
  catch(error){failed=error.message.includes('mm')}
  if(!failed) throw Error('Unattainable movement limit needs a clear message')
  const manual=optimize(m,{...base,goal:'volume',fraction:.4})
  if(manual.results.filter(x=>!x.variant).length!==5 || manual.volumeFraction>.4 || manual.volumeFraction<.4*.9998) throw Error('Fixed volume changed')
  for(const result of [r,constrained,manual]) {
    if(result.movement!==Math.max(...result.cases.map(k=>k.deflection))) throw Error('Wrong displacement')
    const replay=surface(m,result.density,result.curve,result.fraction)
    if(validateMesh(replay.mesh).volume!==result.volume) throw Error('Wrong field saved for export')
  }
  const crowded={...base,patch:.8,fraction:.12,support:'base',face:'+Z'}
  const domain=designGrid(crowded)
  const fixed=applyContacts(domain,{...crowded,goal:'volume'})
  const auto=applyContacts(domain,crowded)
  if(!fixed.issue || auto.issue || auto.minPercent<=12) throw Error('Did not account for the solid attachment area')
  return {checked:choices.map(x=>x.target),selected:r.volumeFraction,limit,constrained:constrained.volumeFraction}
})()
