(() => {
  const near=(a,b,tol=1e-5)=>{
    if(!(Math.abs(a-b)<tol*Math.max(1,Math.abs(b)))) throw Error(a+' expected '+b)
  }
  const c={...defaults,resolution:16,iterations:8,dimensions:[96,36,36],goal:'volume',fraction:.5,
    gravity:'-Z',densityGPerCM3:2.7,curve:'Cubic B-spline',build:buildDefaults}
  const m=problem(c)
  if(m.forces.length!==2) throw Error('Missing weight case')
  const r=optimize(m,c)
  const load=r.cases[1]
  const force=r.volume*2.7e-6*9.80665
  near(load.weightN,force)
  near(load.vector[2],-force)
  let moment=0
  for(let i=0;i<r.fill.length;i++) moment+=(i%m.nx+.5)*m.pitch*r.fill[i]*m.pitch**3*2.7e-6*9.80665
  near(r.reactions.reduce((a,p)=>a+p.cases[1].force[2],0),force)
  near(r.reactions.reduce((a,p)=>a+p.cases[1].moment[1],0),-moment)
  const fine=verifyShape(m,c,r.mesh,r.fields.energy)
  near(fine.summary.cases[1].weightN,force)
  const small=coarseModel(m)
  near(small.weight.perCellN,8*m.weight.perCellN)
  const fe=new Elasticity(m,m.fixed)
  const rho=Float64Array.from(m.active,()=>.65)
  function state(){
    fe.assemble(rho.map(x=>.0001+.9999*x**3))
    const f=caseForces(m,rho).at(-1)
    const u=new Float64Array(f.length)
    const {compliance}=fe.solve(f,u,1e-10,4000)
    return {compliance,u}
  }
  const {u}=state(),gradient=fe.energies(u)
  weightSensitivity(m,rho,u,gradient)
  for(const i of [0,7,113,448]){
    const step=1e-4
    rho[i]+=step
    const upper=state().compliance
    rho[i]-=2*step
    const lower=state().compliance
    rho[i]+=step
    const expected=(upper-lower)/(2*step)
    near(-3*.9999*rho[i]**2*gradient[i]/expected,1,2e-5)
  }
  return {weightN:load.weightN,peak:load.deflection}
})()
