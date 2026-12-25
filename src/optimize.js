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

function presetForce(c) {
  const vector=[0,0,0]
  vector[axisOf(c.direction)]=(c.direction[0]==='+'?1:-1)*c.force
  return {face:c.face,u:c.u,v:c.v,vector,...c.points?.load}
}

function applyContacts(grid,c) {
  const {nx,ny,nz,active,total}=grid, dims=[nx,ny,nz], stride=[1,nx,nx*ny]
  const keep=new Uint8Array(active.length), fixed=new Set(), pads=[]
  const sy=nx+1,sz=sy*(ny+1), nodes=sz*(nz+1)
  const supports=c.points?.supports||[]
  const targets=c.loads||[presetForce(c)]
  const loads=targets.map(({vector})=>({
    vector, magnitude:Math.hypot(...vector), weights:new Map(),center:[0,0,0],count:0
  }))

  function addFace(i,pos,d,high,load){
    const a=(d+1)%3,b=(d+2)%3
    for(let j=0;j<4;j++){
      const r=pos.slice()
      r[d]+=high?1:0
      r[a]+=j&1
      r[b]+=j>>1
      const id=r[0]+sy*r[1]+sz*r[2]
      if(load) load.weights.set(id,(load.weights.get(id)||0)+1)
      else fixed.add(id)
    }
    const center=pos.map((v,k)=>v+(k===d?Number(high):.5))
    if(load){
      load.count++
      for(let k=0;k<3;k++) load.center[k]+=center[k]
    }
    pads.push({center,d,clamped:!load})
    keep[i]=1
  }
  function addPatch(point,load) {
    for(const {i,pos} of patchCells(grid,point,c.patch))
      addFace(i,pos,axisOf(point.face),point.face[0]==='+',load)
  }
  for(const point of supports) addPatch(point)
  if(!supports.length) for(let i=0;i<active.length;i++) if(active[i]){
    const x=i%nx,y=Math.floor(i/nx)%ny,z=Math.floor(i/nx/ny)
    const pos=[x,y,z]
    const edgeX=Math.min(x,nx-1-x)<Math.max(1,Math.round(nx*.09))
    const edgeY=Math.min(y,ny-1-y)<Math.max(1,Math.round(ny*.16))
    if(c.support==='wall' && x===0) addFace(i,pos,0,false)
    if(c.support==='right' && x===nx-1) addFace(i,pos,0,true)
    if(c.support==='back' && y===ny-1) addFace(i,pos,1,true)
    if(z===0 && (c.support==='base' || (c.support==='bridge' && edgeX) ||
       (c.support==='corners' && edgeX && edgeY))) addFace(i,pos,2,false)
  }
  function addProjected({face,u,v},load) {
    const axis=axisOf(face), positive=face[0]==='+'
    const [a,b]=[0,1,2].filter(d=>d!==axis)
    const patch=Math.max(.75,c.patch*Math.min(dims[a],dims[b])/2)
    const faces=[]
    let nearest=Infinity
    for(let i=0;i<active.length;i++) if(active[i]){
      const pos=[i%nx,Math.floor(i/nx)%ny,Math.floor(i/nx/ny)]
      if(pos[axis]!==(positive?dims[axis]-1:0) && active[i+stride[axis]*(positive?1:-1)]) continue
      const dist=(pos[a]+.5-u*dims[a])**2+(pos[b]+.5-v*dims[b])**2+
        (positive?dims[axis]-1-pos[axis]:pos[axis])**2
      faces.push({i,pos,dist})
      nearest=Math.min(nearest,dist)
    }
    for(const {i,pos,dist} of faces) if(dist<=nearest+patch**2) addFace(i,pos,axis,positive,load)
  }
  const forces=[new Float64Array(3*nodes)]
  let issue,side
  function distribute({weights,count},vector,f) {
    for(const [node,weight] of weights) {
      if(fixed.has(node)) issue='Force and support share a node. Move them apart or reduce the patch diameter.'
      for(let d=0;d<3;d++) f[3*node+d]+=vector[d]*weight/(4*count)
    }
  }
  for(const [index,load] of loads.entries()){
    const target=targets[index]
    if(target.cell) addPatch(target,load)
    else addProjected(target,load)
    if(!load.count) issue='Place F'+(index+1)+' on an exposed face.'
    else {
      for(let d=0;d<3;d++) load.center[d]/=load.count
      distribute(load,load.vector,forces[0])
    }
    if(!(load.magnitude>=.01 && load.magnitude<=1e8))
      issue='Set F'+(index+1)+' between 0.01 and 100,000,000 N.'
  }
  const pinned=keep.reduce((a,b)=>a+b)
  if(!issue && (!fixed.size || !loads.length)) issue='Set a force and at least one fixed support on the model.'
  if(!issue && !forces[0].some(Boolean)) issue='The forces cancel at every node. Move a force or change its direction.'
  if(!issue && pinned+0.012*total>=total*c.fraction)
    issue='The solid pads need more material. Increase the budget or reduce the patch diameter.'
  if(c.secondary>0 && loads.length) {
    const [x,y,z]=loads[0].vector.map(Math.abs)
    side=y>Math.max(x,z)?0:1
    const lateral=[0,0,0]
    lateral[side]=loads[0].magnitude*c.secondary
    forces.push(new Float64Array(3*nodes))
    distribute(loads[0],lateral,forces[1])
  }
  return {...grid,issue,keep,pinned,pads,fixed:[...fixed],loads,forces,side,E:c.E,nu:c.nu}
}

function patchMotion(load,u) {
  let motion=0
  for(const [node,weight] of load.weights)
    for(let d=0;d<3;d++) motion+=weight*u[3*node+d]*load.vector[d]
  return motion/(4*load.count*load.magnitude)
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
      if(final) {
        const motions=k?[solved.compliance/(m.loads[0].magnitude*c.secondary)]:m.loads.map(load=>patchMotion(load,u[k]))
        cases.push({...solved,motions,deflection:Math.max(...motions.map(Math.abs))})
      }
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
  function candidate(curve,density,fraction) {
    const {mesh,fill}=surface(m,density,curve,fraction)
    const stats=validateMesh(mesh)
    const volumeFraction=stats.volume/(m.total*m.pitch**3)
    const score={curve,...stats,volumeFraction,...evaluate(fill,true,curve)}
    return {score,mesh,density,fraction,fill:Float32Array.from(fill),
      work:Float32Array.from(energy,(e,i)=>e*fill[i])}
  }
  let best
  for(const curve of choices) {
    report({stage:'curve',curve,index:results.length,count:choices.length})
    try {
      const item=candidate(curve,rho,c.fraction)
      results.push(item.score)
      if(!best || item.score.compliance<best.score.compliance) best=item
    } catch(error) {results.push({curve,error:error.message})}
  }
  if(!best) throw Error('No curve passed. '+results[0].error)
  let refinement
  if(c.curve==='Auto') {
    const {score,work,fill}=best
    report({stage:'refine'})
    const mean=score.compliance/(score.volumeFraction*m.total)
    const {rows,col,val}=filter
    const adjusted=rho.slice()
    for(let i=0;i<n;i++) if(m.active[i] && !m.keep[i]){
      let sum=0, mass=0
      for(let j=rows[i];j<rows[i+1];j++){
        sum+=val[j]*work[col[j]]
        mass+=val[j]*fill[col[j]]
      }
      if(mass>0) adjusted[i]=clamp(rho[i]+.18*(sum-mean*mass)/(sum+mean*mass),.01,1)
    }
    refinement={before:score.compliance,volumeBefore:score.volumeFraction,accepted:false}
    try {
      const trial=candidate(score.curve,adjusted,Math.min(c.fraction,score.volumeFraction)*.9995)
      refinement.after=trial.score.compliance
      refinement.volumeAfter=trial.score.volumeFraction
      if(trial.score.volumeFraction<=Math.min(c.fraction,score.volumeFraction) && trial.score.compliance<score.compliance) {
        refinement.accepted=true
        results[results.indexOf(score)]=trial.score
        best=trial
      }
    } catch(error) {refinement.error=error.message}
  }
  report({stage:'original'})
  try {
    evaluate(m.active,true,'Original')
    best.originalWork=Float32Array.from(energy)
  } catch(error) {
    best.originalError=error.message
  }
  const {score,...geometry}=best
  return {...score,...geometry,results,history,refinement}
}
