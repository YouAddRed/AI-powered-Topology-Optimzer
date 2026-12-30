(() => {
  const loads=[[9,17,-140],[-9,-17,140],[24,-50,-60]].map((vector,i)=>
    ({face:'+X',u:.5,v:i===2?.75:.5,vector}))
  const c={...defaults,loads,separate:true,secondary:.5,sweep:10,resolution:16,iterations:8,goal:'volume',fraction:.5}
  const m=problem(c)
  const r=optimize(m,c)
  if(r.cases.length!==6) throw Error('Missing load case')
  const fe=new Elasticity(m,m.fixed)
  fe.assemble(r.fill)
  const vectors=loads.map(load=>load.vector).concat(m.extraCases.map(e=>e.vector))
  for(const [i,vector] of vectors.entries()){
    const expected=problem({...c,loads:[{...loads[i]||loads[0],vector}],secondary:0,separate:false,sweep:0})
    if(expected.forces[0].some((v,j)=>Math.abs(v-m.forces[i][j])>1e-9)) throw Error('Load changed in case '+i)
    const u=new Float64Array(m.forces[i].length)
    fe.solve(expected.forces[0],u,1e-7,3200)
    const motion=patchMotion(expected.loads[0],u)
    if(Math.abs(r.cases[i].deflection/motion-1)>2e-5) throw Error('Wrong movement in case '+i)
    if(i>=4) {
      const f=loads[0].vector
      const dot=f.reduce((a,v,j)=>a+v*vector[j],0)
      if(Math.abs(Math.hypot(...vector)-Math.hypot(...f))>1e-8 ||
          Math.abs(dot/Math.hypot(...f)**2-Math.cos(Math.PI/18))>1e-8) throw Error('F1 direction sweep')
    }
  }
  const check=verifyShape(m,c,r.mesh,r.fields.energy)
  if(check.summary.cases.length!==6) throw Error('Finer solve lost a case')
  return r.cases.map(x=>x.deflection)
})()
