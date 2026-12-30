(() => {
  function check(ok,why) {
    if(!ok) throw Error(why)
  }
  function near(a,b,tol=1e-9) {
    check(Math.abs(a-b)<tol*Math.max(Math.abs(b),1),a+' expected '+b)
  }
  function vector(actual,expected,tol) {
    for(let i=0;i<3;i++) near(actual[i],expected[i],tol)
  }
  function balance({nx,ny,pitch,forces},k,force,moment) {
    const f=forces[k],sum=[0,0,0],torque=[0,0,0]
    for(let n=0;n<f.length/3;n++) {
      const r=[n%(nx+1),Math.floor(n/(nx+1))%(ny+1),Math.floor(n/(nx+1)/(ny+1))]
      for(let d=0;d<3;d++) {
        const a=(d+1)%3,b=(d+2)%3
        sum[d]+=f[3*n+d]
        torque[d]+=pitch*(r[a]*f[3*n+b]-r[b]*f[3*n+a])
      }
    }
    vector(sum,force)
    vector(torque,moment)
  }
  const full=0xffffffff,code=6*(7+8*(2+6))+1
  const load={paint:[[code,full,0]],vector:[0,-10,-20]}
  const c={...defaults,dimensions:[16,12,8],resolution:8,fraction:.6,iterations:5,
    pressureMPa:3,torqueNmm:-32,loads:[load]}
  const m=problem(c)
  const r=optimize(m,c)
  const fine=refinedGrid(m,r.mesh)
  const verified=verifyOnGrid(m,c,fine,r.fields.energy,()=>{},'uniform').summary
  check(verified.cases.length===3 && verified.cases[2].rotationRad<0,'Finer check lost torque')
  for(const model of [m,applyContacts(fine,c,m.pads)]) {
    check(!model.issue,model.issue)
    // The lower half of the face covers 2 mm² centered at (16,5,2.5) mm.
    balance(model,1,[-6,0,0],[0,-15,30])
    balance(model,2,[0,0,0],[-32,0,0])
  }
  const fe=new Elasticity(m,m.fixed)
  fe.assemble(r.fill)
  const solutions=m.forces.map(f=>{
    const u=new Float64Array(f.length)
    fe.solve(f,u,1e-11,3200)
    return u
  })
  const [wall]=supportReactions(m,r.fill,solutions)
  vector(wall.cases[1].force,[6,0,0],1e-6)
  vector(wall.cases[1].moment,[0,15,-30],1e-6)
  vector(wall.cases[2].force,[0,0,0],1e-6)
  vector(wall.cases[2].moment,[32,0,0],1e-6)
  for(const k of [1,2]) {
    const u=solutions[k]
    const peak=Math.max(...[0,1,2,3].map(j=>{
      const n=8+9*(2+(j&1)+7*(1+(j>>1)))
      return Math.hypot(...u.slice(3*n,3*n+3))
    }))
    near(r.cases[k].deflection/peak,1,1e-5)
  }
  near(r.cases[2].rotationRad*c.torqueNmm/dot(solutions[2],m.forces[2]),1,1e-5)
  const bottom=6*(5+8*2)+4
  const cells={...load,paint:[[bottom,full,full]],cellFaces:true}
  const pair=problem({...c,loads:[cells,load],separate:true,secondary:.5})
  balance(pair,3,[0,0,12],[60,-132,0])
  balance(pair,4,[0,0,0],[0,0,32])
  const side=problem({...c,patch:.05,torqueNmm:15,
    loads:[{cell:[5,5,2],face:'+Y',vector:load.vector}]})
  balance(side,1,[0,-12,0],[60,0,-132])
  balance(side,2,[0,0,0],[0,15,0])
  const grid=designGrid(c)
  check(applyContacts(grid,{...c,pressureMPa:-1}).issue,'Accepted negative pressure')
  check(applyContacts(grid,{...c,torqueNmm:NaN}).issue,'Accepted invalid torque')
  function rejected(paint) {
    check(applyContacts(grid,{...c,loads:[{...load,paint}]}).issue,'Accepted an unsuitable F1 patch')
  }
  rejected([])
  rejected([...load.paint,...cells.paint])
  rejected([[code-6,full,full]])
  grid.active[7+8*(3+6)]=0
  rejected([...load.paint,[code+6*7,full,full]])
  return 'Pressure, torque, refinement, motion and reaction balance passed'
})()
