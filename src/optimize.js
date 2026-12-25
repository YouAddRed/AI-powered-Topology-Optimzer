'use strict'

const defaults={resolution:48, dimensions:[144,36,66], support:'wall', face:'+X', u:.5,v:.5,
  force:200, direction:'-Z', secondary:0, E:69000, nu:.33, fraction:.23, radius:1.55,
  iterations:45, curve:'Auto', patch:.26}

function rectangular(dimensions,resolution){
  const pitch=Math.max(...dimensions)/resolution
  const [nx,ny,nz]=dimensions.map(x=>Math.round(x/pitch))
  if(Math.min(nx,ny,nz)<3) throw Error('The thinnest axis needs 3 cells. Increase resolution.')
  if(nx*ny*nz>160000) throw Error('The grid exceeds 160,000 cells. Lower the resolution.')
  return {nx,ny,nz,pitch,active:new Uint8Array(nx*ny*nz).fill(1)}
}

function checkConnected({nx,ny,nz,active}) {
  const seen=new Uint8Array(active.length), q=new Int32Array(active.length)
  let count=1
  q[0]=active.indexOf(1)
  seen[q[0]]=1
  function visit(i){
    if(active[i] && !seen[i]) {q[count++]=i;seen[i]=1}
  }
  for(let k=0;k<count;k++){
    const i=q[k],x=i%nx,y=Math.floor(i/nx)%ny,z=Math.floor(i/nx/ny)
    if(x>0) visit(i-1)
    if(x<nx-1) visit(i+1)
    if(y>0) visit(i-nx)
    if(y<ny-1) visit(i+nx)
    if(z>0) visit(i-nx*ny)
    if(z<nz-1) visit(i+nx*ny)
  }
  if(count!==active.reduce((a,b)=>a+b)) throw Error('The voxel grid has separate solids. Increase resolution or import a single body.')
  return count
}

function designGrid(c,stl) {
  const grid=stl?voxelize(stl,c.resolution):rectangular(c.dimensions,c.resolution)
  grid.total=checkConnected(grid)
  return grid
}

const axisOf=face=>'XYZ'.indexOf(face[1])

function patchCells({nx,ny,nz,active}, {cell,face}, diameter) {
  const dims=[nx,ny,nz],stride=[1,nx,nx*ny],d=axisOf(face),sign=face[0]==='+'?1:-1
  const a=(d+1)%3,b=(d+2)%3, radius=diameter*Math.min(dims[a],dims[b])/2
  const cells=[], seen=new Set()
  function visit(pos) {
    if(pos[a]<0 || pos[a]>=dims[a] || pos[b]<0 || pos[b]>=dims[b]) return
    if((pos[a]-cell[a])**2+(pos[b]-cell[b])**2>radius**2) return
    const i=pos[0]+nx*(pos[1]+ny*pos[2])
    if(seen.has(i) || !active[i]) return
    if(pos[d]+sign>=0 && pos[d]+sign<dims[d] && active[i+sign*stride[d]]) return
    seen.add(i)
    cells.push({i,pos})
  }
  visit(cell)
  for(const {pos} of cells) {
    for(const axis of [a,b]) for(const step of [-1,1]) {
      const next=pos.slice()
      next[axis]+=step
      visit(next)
    }
  }
  return cells
}

function problem(c,stl) {
  const model=applyContacts(designGrid(c,stl),c)
  if(model.issue) throw Error(model.issue)
  return model
}

function applyContacts(grid,c) {
  const {nx,ny,nz,active}=grid
  const {load,supports=[]}=c.points||{}
  const {total}=grid, dims=[nx,ny,nz], stride=[1,nx,nx*ny]
  const keep=new Uint8Array(active.length), fixed=new Set(), loads=new Map(),pads=[]
  const sy=nx+1,sz=sy*(ny+1)
  const nodes=(nx+1)*(ny+1)*(nz+1)
  const axis=axisOf(c.face), positive=c.face[0]==='+'
  const transverse=[0,1,2].filter(d=>d!==axis)
  const patch=Math.max(.75,c.patch*Math.min(...transverse.map(d=>dims[d]))/2)
  const loadFaces=[]
  let nearest=Infinity
  function addFace(i,pos,d,high,clamped){
    const a=(d+1)%3,b=(d+2)%3
    for(let j=0;j<4;j++){
      const r=pos.slice()
      r[d]+=high?1:0
      r[a]+=j&1
      r[b]+=j>>1
      const id=r[0]+sy*r[1]+sz*r[2]
      if(clamped) fixed.add(id)
      else loads.set(id,(loads.get(id)||0)+1)
    }
    const center=pos.map((v,k)=>v+(k===d?Number(high):.5))
    pads.push({center,d,clamped})
    keep[i]=1
  }
  function addPatch(point,clamped) {
    const cells=patchCells(grid,point,c.patch)
    for(const {i,pos} of cells) addFace(i,pos,axisOf(point.face),point.face[0]==='+',clamped)
  }
  for(const point of supports) addPatch(point,true)
  if(load) addPatch(load,false)
  const support=supports.length?null:c.support
  if(!load || support) for(let i=0;i<active.length;i++) if(active[i]){
    const x=i%nx,y=Math.floor(i/nx)%ny,z=Math.floor(i/nx/ny)
    const pos=[x,y,z]
    const edgeX=Math.min(x,nx-1-x)<Math.max(1,Math.round(nx*.09))
    const edgeY=Math.min(y,ny-1-y)<Math.max(1,Math.round(ny*.16))
    if(support==='wall' && x===0) addFace(i,pos,0,false,true)
    if(support==='right' && x===nx-1) addFace(i,pos,0,true,true)
    if(support==='back' && y===ny-1) addFace(i,pos,1,true,true)
    if(z===0 && (support==='base' || (support==='bridge' && edgeX) ||
       (support==='corners' && edgeX && edgeY))) addFace(i,pos,2,false,true)
    if(!load && (pos[axis]===(positive?dims[axis]-1:0) || !active[i+stride[axis]*(positive?1:-1)])){
      const [a,b]=transverse
      const dist=(pos[a]+.5-c.u*dims[a])**2+(pos[b]+.5-c.v*dims[b])**2+
        (positive?dims[axis]-1-pos[axis]:pos[axis])**2
      loadFaces.push({i,pos,dist})
      nearest=Math.min(nearest,dist)
    }
  }
  for(const {i,pos,dist} of loadFaces) if(dist<=nearest+patch**2) addFace(i,pos,axis,positive,false)
  const pinned=keep.reduce((a,b)=>a+b)
  let issue
  if(!loads.size||!fixed.size) issue='Set a force and at least one fixed support on the model.'
  else if([...loads.keys()].some(n=>fixed.has(n))) issue='Force and support share a node. Move them apart or reduce the patch diameter.'
  else if(pinned+0.012*total>=total*c.fraction) issue='The solid pads need more material. Increase the budget or reduce the patch diameter.'
  const sum=[...loads.values()].reduce((a,b)=>a+b)
  function forceVector(axis,force) {
    const f=new Float64Array(3*nodes)
    for(const [n,w] of loads) f[3*n+axis]=force*w/sum
    return f
  }
  const main=axisOf(c.direction), sign=c.direction[0]==='+'?1:-1
  const forces=[forceVector(main,sign*c.force)]
  const side=main===1?0:1
  if(c.secondary>0) forces.push(forceVector(side,c.secondary*c.force))
  return {...grid,issue,keep,pinned,pads,fixed:[...fixed],forces,side,E:c.E,nu:c.nu}
}

function filterTable(m,radius) {
  const {nx,ny,nz,active,keep}=m, n=active.length
  const offsets=[], r=Math.ceil(radius)-1
  for(let z=-r;z<=r;z++) for(let y=-r;y<=r;y++) for(let x=-r;x<=r;x++){
    const w=radius-Math.hypot(x,y,z)
    if(w>0) offsets.push([x,y,z,w])
  }
  const rows=new Int32Array(n+1),col=new Int32Array(n*offsets.length),val=new Float32Array(col.length)
  let t=0
  for(let i=0;i<n;i++){
    rows[i]=t
    if(!active[i] || keep[i]) continue
    const x=i%nx,y=Math.floor(i/nx)%ny,z=Math.floor(i/nx/ny)
    let sum=0
    for(const [a,b,c,w] of offsets) {
      if(x+a<0||x+a>=nx||y+b<0||y+b>=ny||z+c<0||z+c>=nz) continue
      const j=i+a+nx*(b+ny*c)
      if(!active[j]) continue
      col[t]=j;val[t++]=w;sum+=w
    }
    for(let k=rows[i];k<t;k++) val[k]/=sum
  }
  rows[n]=t
  return {rows,col,val}
}

// Sensitivity filtering and a move-limited optimality criteria update at fixed volume.
function update(m,filter,rho,energy,target) {
  const {rows,col,val}=filter, {active,keep}=m
  const next=new Float64Array(rho.length), factor=new Float64Array(rho.length)
  let high=0
  for(let i=0;i<rho.length;i++) if(active[i] && !keep[i]){
    let sum=0
    for(let k=rows[i];k<rows[i+1];k++) {
      const j=col[k]
      sum+=val[k]*rho[j]**3*energy[j]
    }
    factor[i]=Math.sqrt(Math.max(0,sum*rho[i]))
    high=Math.max(high,factor[i])
  }
  let low=0
  high*=1001
  for(let k=0;k<50;k++){
    const lambda=(high+low)*.5
    let sum=0
    for(let i=0;i<rho.length;i++) if(active[i]){
      next[i]=keep[i]?1:clamp(factor[i]/lambda,Math.max(.01,rho[i]-.18),Math.min(1,rho[i]+.18))
      sum+=next[i]
    }
    if(Math.abs(sum-target)<1e-8*target) break
    if(sum>target) low=lambda
    else high=lambda
  }
  return next
}

function optimize(m,c,report=()=>{}) {
  const fe=new Elasticity(m,m.fixed), n=m.active.length, target=c.fraction*m.total
  const filter=filterTable(m,c.radius)
  const u=m.forces.map(f=>new Float64Array(f.length))
  const stiffness=new Float64Array(n),energy=new Float64Array(n)
  let rho=Float64Array.from(m.active,(x,i)=>m.keep[i]?1:x*(target-m.pinned)/(m.total-m.pinned))
  const capacity=Math.max(1,c.resolution/48)
  function evaluate(frac,final,phase){
    // A small stiffness floor keeps the search connected. Remove it for the reconstructed solids.
    for(let i=0;i<n;i++) stiffness[i]=final?frac[i]:m.active[i]*(.0001+.9999*frac[i]**3)
    fe.assemble(stiffness)
    energy.fill(0)
    let compliance=0,residual=0
    const cases=[]
    for(let k=0;k<m.forces.length;k++){
      const f=m.forces[k]
      if(final) u[k].fill(0)
      const progress=n>=20000?steps=>report({stage:'equilibrium',phase,steps,load:k+1}):null
      const solved=fe.solve(f,u[k],final?1e-5:5e-4,(final?2500:1400)*capacity,progress)
      compliance+=solved.compliance
      residual=Math.max(residual,solved.residual)
      const e=fe.energies(u[k])
      for(let i=0;i<n;i++) energy[i]+=e[i]
      cases.push({...solved,deflection:solved.compliance/(c.force*(k?c.secondary:1))})
    }
    return {compliance,residual,cases}
  }
  const history=[]
  for(let iter=1;iter<=c.iterations;iter++){
    const {compliance,residual}=evaluate(rho,false,'Iteration '+iter)
    history.push(compliance)
    report({stage:'density',iter,compliance,residual,volume:rho.reduce((a,b)=>a+b)/m.total,
            density:iter===1||iter%3===0||iter===c.iterations?Float32Array.from(rho):null})
    if(iter<c.iterations) rho=update(m,filter,rho,energy,target)
  }
  rho=Float32Array.from(rho)
  const results=[], choices=c.curve==='Auto'?curves:[c.curve]
  let best
  for(const curve of choices) {
    report({stage:'curve',curve,index:results.length,count:choices.length})
    try {
      const {mesh,fill}=surface(m,rho,curve,c.fraction)
      const stats=validateMesh(mesh)
      const volume=stats.volume/(m.total*m.pitch**3)
      const measured=evaluate(fill,true,curve)
      const score={curve,...stats,volumeFraction:volume,...measured}
      results.push(score)
      if(!best || score.compliance<best.compliance) best={...score,mesh,fill:Float32Array.from(fill),
        work:Float32Array.from(energy,(e,i)=>e*fill[i])}
    } catch(error) {results.push({curve,error:error.message})}
  }
  if(!best) throw Error('No curve passed. '+results[0].error)
  return {...best,results,history,density:Float32Array.from(rho)}
}
