'use strict'

function coarseModel(m) {
  const [nx,ny,nz]=[m.nx,m.ny,m.nz].map(n=>Math.ceil(n/2))
  if(Math.min(nx,ny,nz)<3) throw Error('The coarse grid would be under three cells thick.')
  const active=new Uint8Array(nx*ny*nz),keep=new Uint8Array(active.length)
  const parent=new Int32Array(m.active.length)
  for(let i=0;i<m.active.length;i++) if(m.active[i]) {
    const j=((i%m.nx)>>1)+nx*((Math.floor(i/m.nx)%m.ny>>1)+ny*(Math.floor(i/(m.nx*m.ny))>>1))
    parent[i]=j
    active[j]=1
    if(m.keep[i]) keep[j]=1
  }
  const sy=nx+1,sz=sy*(ny+1),count=sz*(nz+1)
  const fx=m.nx+1,fy=m.ny+1
  const point=i=>[i%fx,Math.floor(i/fx)%fy,Math.floor(i/(fx*fy))]
  const locked=new Set()
  for(const i of m.fixed) {
    const [x,y,z]=point(i).map(v=>Math.round(v/2))
    locked.add(x+sy*y+sz*z)
  }
  const forces=m.forces.map((f,k)=>{
    const out=new Float64Array(3*count)
    if(m.weight && k===m.forces.length-1) return out
    for(let i=0;i<f.length/3;i++) {
      if(!(f[3*i] || f[3*i+1] || f[3*i+2])) continue
      const [x,y,z]=point(i)
      const base=(x>>1)+sy*(y>>1)+sz*(z>>1)
      const copies=1<<((x&1)+(y&1)+(z&1))
      for(let a=0;a<=(x&1);a++) for(let b=0;b<=(y&1);b++) for(let c=0;c<=(z&1);c++) {
        const node=base+a+b*sy+c*sz
        if(locked.has(node)) throw Error('A load overlaps a support on the coarse grid.')
        for(let d=0;d<3;d++) out[3*node+d]+=f[3*i+d]/copies
      }
    }
    if(!out.some(Boolean)) throw Error('A load case cancels on the coarse grid.')
    return out
  })
  const total=active.reduce((a,b)=>a+b,0),pinned=keep.reduce((a,b)=>a+b,0)
  const weight=m.weight && {...m.weight,perCellN:8*m.weight.perCellN}
  return {nx,ny,nz,active,keep,parent,forces,total,pinned,fixed:[...locked],weight,
    pitch:2*m.pitch,E:m.E,nu:m.nu,multigrid:m.multigrid,element:m.element,transverse:m.transverse}
}

function coarseSearch(fine,c,target,steps,progress) {
  const m=coarseModel(fine)
  const layers=c.build?.layerFilter ? layerFilter(m,c.build) : null
  const usable=layers ? layers.project(m.active).reduce((a,b)=>a+b,0) : m.total
  const amount=target*m.total/(fine.available ?? fine.total)
  if(amount<=m.pinned || amount>=usable) throw Error('The coarser grid cannot fit the reserved material.')
  const free=(amount-m.pinned)/(usable-m.pinned)
  let raw=Float64Array.from(m.active,(v,i)=>m.keep[i]?1:v*free)
  const filter=filterTable(m,smoothingRadius(m))
  const fe=new Elasticity(m,m.fixed)
  const u=m.forces.map(f=>new Float64Array(f.length))
  const stiffness=new Float64Array(raw.length),energy=new Float64Array(raw.length)
  const expand=values=>Float64Array.from(fine.active,(v,i)=>fine.keep[i]?1:v*values[m.parent[i]])
  for(let iter=1;iter<=steps;iter++) {
    const rho=layers ? layers.project(raw) : raw
    for(let i=0;i<rho.length;i++) stiffness[i]=m.active[i]*(.0001+.9999*rho[i]**3)
    fe.assemble(stiffness)
    energy.fill(0)
    let compliance=0,residual=0
    const forces=m.weight ? caseForces(m,rho) : m.forces
    for(const [k,f] of forces.entries()) {
      const solved=fe.solve(f,u[k],m.multigrid?5e-5:5e-4,1600)
      const work=fe.energies(u[k])
      if(m.weight && k===forces.length-1) weightSensitivity(m,rho,u[k],work)
      for(let i=0;i<energy.length;i++) energy[i]+=work[i]
      compliance+=solved.compliance
      residual=Math.max(residual,solved.residual)
    }
    raw=update(m,filter,raw,energy,amount,layers,rho)
    progress({stage:'density',iter,coarse:true,compliance,residual,searchCells:m.total,
      volume:rho.reduce((a,b)=>a+b,0)/m.total},()=>expand(rho))
  }
  return expand(raw)
}

function fitSeed(m,values,target,layers,region) {
  if(region) for(let i=0;i<values.length;i++) values[i]=values[region.source[region.fold[i]]]
  const raw=new Float64Array(values.length),printed=layers && new Float64Array(values.length)
  let low=-1,high=1
  for(let pass=0;pass<28;pass++) {
    const shift=(low+high)/2
    for(let i=0;i<values.length;i++)
      raw[i]=m.keep[i]?1:m.active[i]*clamp(values[i]+shift,.01,1)
    const sum=(layers ? layers.project(raw,printed) : raw).reduce((a,b)=>a+b,0)
    if(sum>target) high=shift
    else low=shift
  }
  return raw
}
