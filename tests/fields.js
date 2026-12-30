(() => {
  const near=(a,b)=>{if(!(Math.abs(a-b)<2e-6*Math.max(1,Math.abs(b))))throw Error(a+' expected '+b)}
  const m={nx:1,ny:1,nz:1,pitch:2,E:1200,nu:0,active:Uint8Array.of(1)}
  const fe=new Elasticity(m,[])
  function displacement(fn) {
    const u=new Float64Array(24)
    for(let i=0;i<8;i++) u.set(fn(2*(i&1),i&2,(i>>1)&2),3*i)
    return u
  }
  const pull=displacement(x=>[.001*x,0,0])
  const shear=displacement((x,y)=>[.002*y,0,0])
  const expansion=displacement((x,y,z)=>[.001*x,.001*y,.001*z])
  const spin=displacement((x,y)=>[.01*y+2,-.01*x-3,0])
  for(const [u,stress,strain] of [[pull,1.2,1000],[shear,Math.sqrt(3)*1.2,1000],[expansion,0,1000],[spin,0,0]]){
    const field=fe.fields([u],m.active,fe.energies(u))
    near(field.stress[0],stress)
    near(field.strain[0],strain)
    near(field.energy[0],fe.energies(u)[0]/2)
  }
  const max=fe.fields([pull,shear],m.active,new Float64Array(1))
  near(max.stress[0],Math.sqrt(3)*1.2)
  near(max.strain[0],1000)
  const wall=fe.fields([pull],[0],[0])
  for(const a of Object.values(wall)) near(a[0],0)
  function checkPlanes(solver,loads,fill,tension,shear) {
    const out={}
    const field=solver.fields(loads,fill,[0],out)
    if(Object.keys(field).sort().join()!=='energy,strain,stress') throw Error('Changed field shape')
    for(const [values,expected] of [[out.tensionMPa,tension],[out.shearMPa,shear]]) {
      if(!Array.isArray(values) || values.length!==3) throw Error('Missing plane tractions')
      expected.forEach((value,i)=>near(values[i],value))
    }
  }
  // With both Lamé constants 500 MPa, normal stresses are (2,-1,4), shears (3,-4,5).
  const coupled=new Elasticity({...m,E:1250,nu:.25},[])
  const mixed=displacement((x,y,z)=>[.001*x+.006*y-.008*z,-.002*y+.010*z,.003*z])
  const tangential=[5,Math.sqrt(34),Math.sqrt(41)]
  checkPlanes(coupled,[mixed],[1],[2,0,4],tangential)
  checkPlanes(coupled,[mixed,mixed.map(v=>-v)],[1],[2,1,4],tangential)
  checkPlanes(coupled,[mixed],[0],[0,0,0],[0,0,0])
  const bilinear=displacement((x,y)=>[.001*x*y,0,0])
  const peak=1.2*(1+1/Math.sqrt(3))
  checkPlanes(fe,[bilinear],[1],[peak,0,0],[peak/2,peak/2,0])
  const c={...defaults,iterations:15,resolution:16,goal:'movement',limit:1,secondary:0}
  const r=optimize(problem(c),c)
  if(!r.results.some(s=>s.target===.30 && !s.error)) throw Error('A failed curve hid a working alternative')
  if(!r.frames.length || r.frames[0].iter!==1 || r.frames.at(-1).iter!==15 || r.frames.length>16)
    throw Error('Incomplete or unbounded history')
  if(r.frames.some(f=>!(f.values instanceof Uint8Array) || f.values.length!==r.fill.length))
    throw Error('Unexpected checkpoint size')
  for (const kind of ['stress','strain','energy']) {
    for(const layer of [r.fields,r.originalFields]) {
      if(!layer[kind].every(Number.isFinite) || !layer[kind].some(x=>x>0)) throw Error('Missing '+kind)
    }
  }
  near(r.fields.energy.reduce((a,b)=>a+b)*2,r.compliance)
  return 'Tension, shear, expansion, rotation, load envelope, alternative curves and replay passed'
})()
