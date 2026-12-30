(() => {
  const c={...defaults,iterations:10,resolution:16,goal:'volume',fraction:.4,
    build:{...buildDefaults,robust:true,requireWalls:true,wall:.4}}
  const m=problem(c),r=optimize(m,c)
  const {eroded,dilated}=r.build.projections
  if(!(eroded.volume<r.volume && r.volume<dilated.volume && r.volumeFraction<=.4 &&
      eroded.compliance>=r.compliance && r.compliance>=dilated.compliance))
    throw Error('Wrong order for projected shapes')
  for(const p of [eroded,dilated]) {
    if(!(p.walls.minimum>=c.build.wall && p.residual<1.05e-6)) throw Error('Unverified projection')
  }
  const checked=solveMeasured(m,c,{...m,fill:r.fill},()=>{},'design')
  if(Math.abs(checked.summary.movement/r.movement-1)>1e-5) throw Error('Wrong solution retained')
  try {
    optimize(m,{...c,build:{...c.build,wall:150}})
  } catch(e) {
    if(!/Eroded shape failed/.test(e.message)) throw e
    return [eroded.volume,r.volume,dilated.volume]
  }
  throw Error('Oversized wall accepted')
})()
