'use strict'

function fieldSummary(fields) {
  const peak=values=>values.reduce((a,b)=>Math.max(a,b),0)
  return {
    energyNmm:fields.energy.reduce((a,b)=>a+b,0),
    maxVonMisesMPa:peak(fields.stress),
    maxAbsolutePrincipalMicrostrain:peak(fields.strain)
  }
}

function verifyShape(model,config,mesh,energy,progress=()=>{}) {
  const grid=refinedGrid(model,mesh)
  const m=applyContacts(grid,config,model.pads)
  if(m.issue) throw Error(m.issue)
  const {nx,ny,nz,pitch,fill}=grid
  const fe=new Elasticity(m,m.fixed)
  fe.assemble(fill)
  const work=new Float64Array(fill.length),solutions=[]
  const cases=m.forces.map((force,k)=>{
    const u=new Float64Array(force.length)
    const solved=fe.solve(force,u,1e-6,3200*Math.max(1,nx/48,ny/48,nz/48),
      steps=>progress({load:k+1,steps}))
    solutions.push(u)
    const e=fe.energies(u)
    for(let i=0;i<work.length;i++) work[i]+=e[i]*fill[i]
    const motions=k ? [solved.compliance/(m.loads[0].magnitude*config.secondary)] :
      m.loads.map(load=>patchMotion(load,u))
    return {...solved,motions,deflection:Math.max(...motions.map(Math.abs))}
  })
  const fields=fe.fields(solutions,fill,work)
  const movement=Math.max(...cases.map(c=>c.deflection))
  const summary={
    grid:[nx,ny,nz],cellSizeMM:pitch,activeCells:grid.total,
    volumeMM3:fill.reduce((a,b)=>a+b,0)*pitch**3,
    compliance:cases.reduce((a,b)=>a+b.compliance,0),movement,cases,
    residual:Math.max(...cases.map(c=>c.residual)),...fieldSummary(fields)
  }
  if(config.goal==='movement') summary.limitMet=movement<=config.limit
  // Sum all eight children before comparing energy over the same physical region.
  const difference=new Float32Array(energy.length)
  for(let i=0;i<difference.length;i++) {
    const x=i%model.nx,y=Math.floor(i/model.nx)%model.ny,z=Math.floor(i/(model.nx*model.ny))
    const first=2*(x+nx*(y+ny*z))
    let sum=0
    for(let j=0;j<8;j++) sum+=fields.energy[first+(j&1)+nx*((j>>1&1)+ny*(j>>2))]
    difference[i]=Math.abs(sum-energy[i])
  }
  return {summary,maps:{difference,stress:fields.stress,strain:fields.strain,fill:Float32Array.from(fill)}}
}
