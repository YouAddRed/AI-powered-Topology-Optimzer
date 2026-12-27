(() => {
  const config={...defaults,dimensions:[160,40,50],support:'bridge',face:'+Z',
    resolution:64,iterations:10,fraction:.34,curve:'Cubic B-spline'}
  const m=problem(config)
  let reports=0
  const result=optimize(m,config,p=>{ if(p.stage==='equilibrium') reports++ })
  if(result.searchCells!==m.total/4 || result.fields.energy.length!==m.total || !result.originalFields)
    throw Error('Fine bridge must restore the whole grid for inspection')
  if(!reports || result.residual>1.05e-6 || result.volumeFraction>config.fraction || result.volumeFraction<config.fraction*.9998)
    throw Error('Large study failed')
  return {cells:m.total,triangles:result.triangles,residual:result.residual,volumeFraction:result.volumeFraction}
})()
