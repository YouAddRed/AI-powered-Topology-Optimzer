(() => {
  const c={...defaults,dimensions:[16,8,6],support:'bridge',face:'+Z',resolution:16,patch:.3}
  const m=problem(c), part=mirrorRegion(m)
  if(part?.copies!==4) throw Error('Missed two reflection planes')
  const stiffness=Float64Array.from(part.source,(_,i)=>.2+.7*Math.abs(Math.sin(i)))
  part.fe.assemble(stiffness)
  const result=part.fe.solve(part.forces[0],part.u[0],1e-9)
  const full=new Elasticity(m,m.fixed),u=new Float64Array(m.forces[0].length)
  full.assemble(Float64Array.from(part.fold,i=>stiffness[i]))
  const halfX=m.nx/2,halfY=m.ny/2
  for(let z=0;z<=m.nz;z++) for(let y=0;y<=m.ny;y++) for(let x=0;x<=m.nx;x++){
    const i=x+(m.nx+1)*(y+(m.ny+1)*z)
    const j=Math.min(x,m.nx-x)+(halfX+1)*(Math.min(y,m.ny-y)+(halfY+1)*z)
    for(let d=0;d<3;d++){
      const flip=(d===0 && x>halfX) || (d===1 && y>halfY)
      u[3*i+d]=(flip?-1:1)*part.u[0][3*j+d]
    }
  }
  const load=new Float64Array(u.length), f=m.forces[0]
  full.multiply(u,load)
  for(let i=0;i<f.length;i++) load[i]-=f[i]
  if(Math.sqrt(dot(load,load)/dot(f,f))>2.1e-9 || Math.abs(dot(u,f)/result.compliance-4)>1e-8)
    throw Error('The reflected displacement fails full equilibrium or force work')
  if(mirrorRegion(problem({...c,secondary:.4}))?.copies!==2)
    throw Error('Side load broke the wrong symmetry')
  for(const key of ['active','keep']) {
    const mask=m[key].slice()
    mask[0]^=1
    if(mirrorRegion({...m,[key]:mask})) throw Error('Ignored asymmetric '+key)
  }
  if(mirrorRegion({...m,fixed:m.fixed.slice(1)})) throw Error('Ignored asymmetric support')
  const paint=[[6*(5+m.nx*(2+m.ny*(m.nz-1)))+5,255,0]]
  if(mirrorRegion(problem({...c,loads:[{paint,vector:[0,0,-200]}]}))) throw Error('Mirrored an off-center stroke')
  return 'Full equilibrium, work, secondary loads, supports, material and asymmetric paint passed'
})()
