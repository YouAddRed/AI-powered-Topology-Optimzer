(() => {
  const near = (a,b) => { if (!(Math.abs(a-b) < 1e-7*Math.max(1,Math.abs(b)))) throw Error(a+' differs from '+b) }
  // With zero Poisson ratio a uniformly pulled bar has a uniform exact strain.
  const nx=5, ny=3, nz=2, pitch=2, E=1200, F=73
  const model = {nx,ny,nz,pitch,E,nu:0,active:new Uint8Array(nx*ny*nz).fill(1)}
  const fixed=[], f=new Float64Array(3*(nx+1)*(ny+1)*(nz+1))
  for(let z=0;z<=nz;z++) for(let y=0;y<=ny;y++){
    const a=3*(nx+1)*(y+z*(ny+1))
    fixed.push(a/3)
    f[a+3*nx]=F/(ny*nz)*(z===0||z===nz?.5:1)*(y===0||y===ny?.5:1)
  }
  const fe = new Elasticity(model,fixed)
  const rho=Float64Array.from(model.active)
  const u = new Float64Array(f.length)
  const exact=F*F*nx/(ny*nz*pitch*E)
  fe.assemble(rho)
  const result=fe.solve(f,u,1e-10)
  near(result.compliance,exact)
  const work=fe.energies(u)
  near(work.reduce((a,b)=>a+b),exact)
  const fields=fe.fields([u],rho,work)
  const pressure=F/(ny*nz*pitch*pitch)
  for(let i=0;i<rho.length;i++){
    near(fields.stress[i],pressure)
    near(fields.strain[i],pressure/E*1e6)
  }
  near(fields.energy.reduce((a,b)=>a+b),exact/2)
  for(const n of fixed) near(u[3*n+3*nx],exact/F)
  rho.fill(.25)
  fe.assemble(rho)
  near(fe.solve(f,u,1e-10).compliance,4*exact)
  // An off-axis point force exercises shear, coupling and the derivative used by the optimizer.
  const flex = new Elasticity({...model,nu:.32},fixed)
  f.fill(0)
  f[f.length-1]=-F
  const test = stiffness=>{
    u.fill(0)
    flex.assemble(stiffness)
    return flex.solve(f,u,1e-10).compliance
  }
  rho.fill(1)
  const bending=test(rho)
  const elementEnergy=flex.energies(u)
  near(elementEnergy.reduce((a,b)=>a+b),bending)
  const eps=1e-5
  rho[0]=1-eps
  const minus=test(rho)
  rho[0]=1+eps
  near((minus-test(rho))/(2*eps),elementEnergy[0])
  rho.fill(1)
  f[f.length-1]=-2*F
  near(test(rho),bending*4)
  // Alternate partial and full grids on the same solver, just as contour trials do.
  const sample=Float64Array.from(u,(_,i)=>Math.sin(i*.07))
  const product=new Float64Array(u.length)
  for(const empty of [true,false,true]) {
    const scales=Float64Array.from(rho,(_,i)=>empty && i%3!==1 ? 0 : 1)
    flex.assemble(scales)
    flex.multiply(sample,product)
    const work=flex.energies(sample).reduce((sum,e,i)=>sum+e*scales[i],0)
    near(dot(product,sample),work)
  }
  return result
})()
