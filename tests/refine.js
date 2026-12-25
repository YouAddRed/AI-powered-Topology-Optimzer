(() => {
  const examples=[
    {resolution:16,iterations:15,secondary:.3},
    {resolution:16,iterations:14,dimensions:[160,50,55],support:'bridge',face:'+Z',fraction:.28},
    {resolution:24,iterations:25},
    {resolution:16,iterations:15,fraction:.4,loads:[
      {cell:[15,2,4],face:'+X',vector:[10,0,-200]},
      {cell:[8,2,6],face:'+Z',vector:[0,40,-80]}
    ]},
  ]
  return examples.map(settings=>{
    const c={...defaults,...settings}, m=problem(c)
    const r=optimize(m,c), check=r.refinement
    if(c.loads){
      const motion=r.cases[0].motions
      const work=motion.reduce((sum,v,i)=>sum+v*Math.hypot(...c.loads[i].vector),0)
      if(motion.length!==2 || Math.abs(work-r.compliance)>1e-7) throw Error('Combined work mismatch')
    }
    if(settings.resolution===24 && !check.accepted) throw Error('Beam refinement no longer improves compliance')
    if(r.compliance>check.before || r.volumeFraction>check.volumeBefore)
      throw Error('Refinement regressed the selected candidate')
    if(r.compliance!==(check.accepted?check.after:check.before)) throw Error('Trial decision mismatch')
    const mesh=surface(m,r.density,r.curve,r.fraction).mesh
    if(validateMesh(mesh).volume!==r.volume) throw Error('Saved density did not reproduce the part')
    return {curve:r.curve,...check}
  })
})()
