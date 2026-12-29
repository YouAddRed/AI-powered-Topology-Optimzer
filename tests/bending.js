(() => {
  const near=(a,b,tol=1e-7)=>{
    if(!(Math.abs(a-b)<tol*Math.max(1,Math.abs(b)))) throw Error(a+' differs from '+b)
  }
  const E=3500,nu=.3,length=96,width=12,F=10
  const h=3,element='incompatible'
  const cell=new Elasticity({nx:1,ny:1,nz:1,pitch:h,E,nu,active:[1],element},[])
  cell.assemble([1])
  const coordinates=Array.from({length:8},(_,n)=>[0,1,2].map(d=>h*(((n>>d)&1)-.5)))
  const checkField=(displace,stress,strain,work)=>{
    const u=Float64Array.from(coordinates.flatMap(displace))
    const internal=cell.energies(u)
    const fields=cell.fields([u],[1],internal)
    near(fields.stress[0],stress)
    near(fields.strain[0],strain*1e6)
    near(internal[0],work)
    return u
  }
  const rigid=checkField(([x,y,z])=>[3+z-2*y,5+2*x-3*z,1+3*y-x],0,0,0)
  const forces=new Float64Array(24)
  cell.multiply(rigid,forces)
  for(const v of forces) near(v,0)
  const stretch=.001
  const affine=checkField(([x,y,z])=>[x*stretch,-nu*y*stretch,-nu*z*stretch],
    E*stretch,stretch,E*stretch**2*h**3)
  cell.multiply(affine,forces)
  for(let i=0;i<24;i++) near(forces[i],i%3?0:Math.sign(coordinates[i/3][0])*E*stretch*h*h/4)
  const curvature=.002,peak=curvature*h/Math.sqrt(12)
  for(let axis=0;axis<3;axis++) for(let depth=0;depth<3;depth++) if(axis!==depth) {
    const side=3-axis-depth
    checkField(r=>{
      const u=[0,0,0]
      u[axis]=curvature*r[axis]*r[depth]
      u[side]=-nu*curvature*r[side]*r[depth]
      return u
    },E*peak,peak,E*peak**2*h**3)
  }

  const reference=F*length**3/(3*E*(width**4/12))
  function cantilever(n,element) {
    const pitch=width/n,nx=length/pitch
    const active=new Uint8Array(nx*n*n).fill(1)
    const fixed=[],pads=[],f=new Float64Array(3*(nx+1)*(n+1)**2)
    for(let z=0;z<=n;z++) for(let y=0;y<=n;y++) {
      const left=(nx+1)*(y+(n+1)*z)
      fixed.push(left)
      if(z<n && y<n) pads.push({clamped:true,code:left,d:0,center:[0,y+.5,z+.5]})
      f[3*(left+nx)+2]=F/(n*n)*(y===0||y===n?.5:1)*(z===0||z===n?.5:1)
    }
    const model={nx,ny:n,nz:n,pitch,E,nu,element,fixed,pads,active}
    const fe=new Elasticity(model,fixed),u=new Float64Array(f.length)
    fe.assemble(active)
    const {compliance,residual}=fe.solve(f,u,1e-9)
    near(residual,0,1.1e-9)
    near(dot(active,fe.energies(u)),compliance)
    const [{cases:[{force,moment}]}]=supportReactions(model,active,[u])
    for(let i=0;i<3;i++) {
      near(force[i],i===2?-F:0)
      near(moment[i],[-F*width/2,F*length,0][i])
    }
    const tip=compliance/F
    return {tip,residual}
  }
  const results=[1,2,4,8].map(n=>{
    const full=cantilever(n),incompatible=cantilever(n,element)
    near(incompatible.tip/reference,1,.01)
    if(Math.abs(incompatible.tip-reference)>=Math.abs(full.tip-reference))
      throw Error('Expected a closer bending estimate')
    return {n,full:full.tip,fullResidual:full.residual,
      incompatible:incompatible.tip,incompatibleResidual:incompatible.residual}
  })
  return {reference,results}
})()
