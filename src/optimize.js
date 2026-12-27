'use strict'

const defaults={resolution:48, dimensions:[144,36,66], support:'wall', face:'+X', u:.5,v:.5,
  force:200, direction:'-Z', secondary:0, E:69000, nu:.33, fraction:.23, radius:1.55,
  iterations:45, curve:'Auto', patch:.26}

function rectangular(dimensions,resolution){
  const pitch=Math.max(...dimensions)/resolution
  const [nx,ny,nz]=dimensions.map(x=>Math.round(x/pitch))
  if(Math.min(nx,ny,nz)<3) throw Error('The grid needs at least three cells across the thinnest side. Choose a finer grid.')
  if(nx*ny*nz>160000) throw Error('This grid has more than 160,000 cells. Choose a coarser grid.')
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
  if(count!==active.reduce((a,b)=>a+b)) throw Error('The grid shows separate solids. Try a finer grid to capture thin connections, or import a single part.')
  return count
}

function designGrid(c,stl) {
  const grid=stl?voxelize(stl,c.resolution):rectangular(c.dimensions,c.resolution)
  grid.total=checkConnected(grid)
  return grid
}

const axisOf=face=>'XYZ'.indexOf(face[1])

function patchCells({nx,ny,nz,active}, {cell,face}, diameter, center=cell, reachSquared) {
  const dims=[nx,ny,nz],stride=[1,nx,nx*ny],d=axisOf(face),sign=face[0]==='+'?1:-1
  const a=(d+1)%3,b=(d+2)%3, radius=diameter*Math.min(dims[a],dims[b])/2
  const maxDistance=reachSquared ?? radius**2
  const cells=[], seen=new Set()
  function visit(pos) {
    if(pos[a]<0 || pos[a]>=dims[a] || pos[b]<0 || pos[b]>=dims[b]) return
    if((pos[a]-center[a])**2+(pos[b]-center[b])**2>maxDistance) return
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

function paintWeights({lo,hi}) {
  // A full face has unit weight at each corner. Each covered square contributes 4/64.
  const w=[0,0,0,0]
  for(let t=0;t<64;t++) {
    const bits=t<32?lo:hi
    if(!(bits & (1<<(t%32)))) continue
    const u=((t&7)+.5)/8, v=((t>>3)+.5)/8
    w[0]+=(1-u)*(1-v)/16
    w[1]+=u*(1-v)/16
    w[2]+=(1-u)*v/16
    w[3]+=u*v/16
  }
  return w
}

function applyContacts(grid,c) {
  const {nx,ny,nz,active,total}=grid, dims=[nx,ny,nz], stride=[1,nx,nx*ny]
  const keep=new Uint8Array(active.length), fixed=new Set(), pads=[]
  const sy=nx+1,sz=sy*(ny+1), nodes=sz*(nz+1)
  const supports=c.points?.supports||[]
  const targets=c.loads||[presetForce(c)]
  const loads=targets.map(({vector},index)=>({
    index,vector, magnitude:Math.hypot(...vector), weights:new Map(),center:[0,0,0],count:0
  }))

  function addFace(i,pos,d,high,load,paint){
    const a=(d+1)%3,b=(d+2)%3
    const corners=paint && paintWeights(paint)
    for(let j=0;j<4;j++){
      const r=pos.slice()
      r[d]+=high?1:0
      r[a]+=j&1
      r[b]+=j>>1
      const id=r[0]+sy*r[1]+sz*r[2]
      if(load) {
        const weight=corners?corners[j]:1
        load.weights.set(id,(load.weights.get(id)||0)+weight)
        load.count+=weight/4 // Loaded area in grid faces, including partial faces.
        for(let k=0;k<3;k++) load.center[k]+=r[k]*weight/4
      } else fixed.add(id)
    }
    const center=pos.map((v,k)=>v+(k===d?Number(high):.5))
    const pad={center,d,clamped:!load}
    if(load) Object.assign(pad,{code:6*i+2*d+Number(high),loadIndex:load.index},paint)
    pads.push(pad)
    keep[i]=1
  }
  function addPaint(paint,load) {
    load.areaMM2=load.faceCount=0
    if(!Array.isArray(paint)) return
    const faces=new Map()
    const uint32=n=>Number.isInteger(n) && n>=0 && n<=0xffffffff
    // Validate the whole patch before reserving cells or applying any force.
    for(const entry of paint) {
      if(!Array.isArray(entry) || entry.length!==3) return
      const [code,lo,hi]=entry
      if(!uint32(code) || !uint32(lo) || !uint32(hi) || !(lo||hi)) return
      const face=faces.get(code)
      if(face) {
        face.lo=(face.lo|lo)>>>0
        face.hi=(face.hi|hi)>>>0
        continue
      }
      const i=Math.floor(code/6),d=(code%6)>>1,high=code&1,step=high?1:-1
      const pos=[i%nx,Math.floor(i/nx)%ny,Math.floor(i/nx/ny)]
      if(!active[i] || (pos[d]+step>=0 && pos[d]+step<dims[d] && active[i+step*stride[d]])) return
      faces.set(code,{i,pos,d,high,lo,hi})
    }
    for(const {i,pos,d,high,lo,hi} of faces.values()) addFace(i,pos,d,high,load,{lo,hi})
    load.faceCount=faces.size
    load.areaMM2=load.count*grid.pitch**2
  }
  function addPatch(point,load) {
    for(const {i,pos} of patchCells(grid,point,c.patch))
      addFace(i,pos,axisOf(point.face),point.face[0]==='+',load)
  }
  for(const point of supports) addPatch(point)
  let left=0,right=nx-1,front=0,back=ny-1,base=0
  if(!supports.length && total!==active.length){
    left=nx; right=-1; front=ny; back=-1; base=nz
    for(let i=0;i<active.length;i++) if(active[i]){
      const x=i%nx,y=Math.floor(i/nx)%ny,z=Math.floor(i/nx/ny)
      left=Math.min(left,x); right=Math.max(right,x)
      front=Math.min(front,y); back=Math.max(back,y)
      base=Math.min(base,z)
    }
  }
  if(!supports.length) for(let i=0;i<active.length;i++) if(active[i]){
    const x=i%nx,y=Math.floor(i/nx)%ny,z=Math.floor(i/nx/ny)
    const pos=[x,y,z]
    const edgeX=Math.min(x-left,right-x)<Math.max(1,Math.round(nx*.09))
    const edgeY=Math.min(y-front,back-y)<Math.max(1,Math.round(ny*.16))
    if(c.support==='wall' && x===left) addFace(i,pos,0,false)
    if(c.support==='right' && x===right) addFace(i,pos,0,true)
    if(c.support==='back' && y===back) addFace(i,pos,1,true)
    if(z===base && (c.support==='base' || (c.support==='bridge' && edgeX) ||
       (c.support==='corners' && edgeX && edgeY))) addFace(i,pos,2,false)
  }
  function addProjected({face,u,v},load) {
    const axis=axisOf(face), positive=face[0]==='+'
    const [a,b]=[0,1,2].filter(d=>d!==axis)
    const patch=Math.max(.75,c.patch*Math.min(dims[a],dims[b])/2)
    const center=[0,0,0]
    center[a]=u*dims[a]-.5
    center[b]=v*dims[b]-.5
    center[axis]=positive?dims[axis]-1:0
    let cell, nearest=Infinity
    for(let i=0;i<active.length;i++) if(active[i]){
      const pos=[i%nx,Math.floor(i/nx)%ny,Math.floor(i/nx/ny)]
      if(pos[axis]!==(positive?dims[axis]-1:0) && active[i+stride[axis]*(positive?1:-1)]) continue
      const dist=(pos[a]-center[a])**2+(pos[b]-center[b])**2+(pos[axis]-center[axis])**2
      if(dist<nearest){cell=pos;nearest=dist}
    }
    const reachSquared=nearest+patch**2-(cell[axis]-center[axis])**2
    for(const {i,pos} of patchCells(grid,{cell,face},c.patch,center,reachSquared))
      addFace(i,pos,axis,positive,load)
  }
  const forces=[new Float64Array(3*nodes)]
  const sums=loads.length>1 ? new Float64Array(3*nodes) : null
  let issue,side
  function distribute({weights,count},vector,f,absolute) {
    for(const [node,weight] of weights) {
      if(fixed.has(node)) issue='A force touches a fixed point. Move it away or make the contact patch smaller.'
      for(let d=0;d<3;d++){
        const value=vector[d]*weight/(4*count)
        f[3*node+d]+=value
        if(absolute) absolute[3*node+d]+=Math.abs(value)
      }
    }
  }
  for(const [index,load] of loads.entries()){
    const target=targets[index]
    if(target.paint!==undefined) addPaint(target.paint,load)
    else if(target.cell) addPatch(target,load)
    else addProjected(target,load)
    if(!load.count) issue=(target.paint!==undefined?'Paint':'Place')+' F'+(index+1)+' on an exposed face.'
    else {
      for(let d=0;d<3;d++) load.center[d]/=load.count
      distribute(load,load.vector,forces[0],sums)
    }
    if(!(load.magnitude>=.01 && load.magnitude<=1e8))
      issue='Set F'+(index+1)+' between 0.01 and 100,000,000 N.'
  }
  if(sums) for(let i=0;i<sums.length;i++) {
    if(Math.abs(forces[0][i])<=Number.EPSILON*(loads.length+2)*sums[i]) forces[0][i]=0
  }
  if(c.build?.stand) {
    const start=Math.floor(active.indexOf(1)/(nx*ny))*nx*ny
    for(let i=start;i<start+nx*ny;i++) if(active[i]) keep[i]=1
  }
  const pinned=keep.reduce((a,b)=>a+b)
  if(!issue && (!fixed.size || !loads.length)) issue='Set a force and at least one fixed support on the model.'
  if(!issue && !forces[0].some(Boolean)) issue='These forces cancel at every contact. Move one or change its direction.'
  const minPercent=Math.max(12,Math.floor(100*(pinned/total+.012))+1)
  if(!issue && minPercent>80)
    issue='Too much material is reserved. Try smaller contacts or a finer grid.'
  let goalIssue
  if(!issue && c.goal==='movement' && !(Number.isFinite(c.limit) && c.limit>0))
    goalIssue='Enter how far each loaded contact can move. Use a distance greater than zero.'
  if(!issue && !searchMaterial(c) && (c.fraction*100<minPercent-1e-8 || c.fraction>.8 ||
     !Number.isFinite(c.fraction) || Math.abs(c.fraction*100-Math.round(c.fraction*100))>1e-8))
    goalIssue='Enter a whole percentage from '+minPercent+' to 80. Reserved cells need enough material to stay solid.'
  if(c.secondary>0 && loads.length) {
    const [x,y,z]=loads[0].vector.map(Math.abs)
    side=y>Math.max(x,z)?0:1
    const lateral=[0,0,0]
    lateral[side]=loads[0].magnitude*c.secondary
    forces.push(new Float64Array(3*nodes))
    distribute(loads[0],lateral,forces[1])
  }
  return {...grid,issue:issue || goalIssue,goalIssue,keep,pinned,minPercent,pads,fixed:[...fixed],loads,forces,side,E:c.E,nu:c.nu}
}

function searchMaterial(c) {
  return c.goal==='efficient' || c.goal==='movement'
}

function smoothingRadius({nx,ny,nz}) {
  return clamp(Math.min(nx,ny,nz)/8,1.55,3)
}

function materialTargets(m,c) {
  if(!searchMaterial(c)) return [c.fraction]
  const start=Math.max(Math.round(c.fraction*100),m.minPercent)
  const levels=[start,m.minPercent,start+7,start+19,start+32]
  if(c.goal==='movement') levels.push(start+50)
  return [...new Set(levels.map(v=>Math.min(v,80)/100))]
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

const buildDefaults={direction:'Auto',angle:45,wall:1.2,stand:false}

function supportTrial(m,density,direction,angle) {
  const [k,sign]=buildAxes[direction],u=(k+1)%3,v=(k+2)%3
  const size=[m.nx,m.ny,m.nz],stride=[1,m.nx,m.nx*m.ny]
  const reach=Math.tan(angle*Math.PI/180),range=Math.floor(reach+1e-9)
  const offsets=[]
  for(let j=-range;j<=range;j++) for(let i=-range;i<=range;i++)
    if(i*i+j*j<=reach*reach+1e-9) offsets.push([i,j,i*stride[u]+j*stride[v]-sign*stride[k]])
  const adjusted=density.slice()
  // An imported mesh can leave empty grid slices below its first occupied layer.
  let started=false
  for(let level=0;level<size[k];level++){
    const z=sign>0?level:size[k]-1-level
    let occupied=false
    for(let y=0;y<size[v];y++) for(let x=0;x<size[u];x++){
      const cell=z*stride[k]+x*stride[u]+y*stride[v]
      if(!m.active[cell]) continue
      occupied=true
      if(!started || m.keep[cell]) continue
      let support=0
      for(const [i,j,shift] of offsets){
        if(x+i<0 || x+i>=size[u] || y+j<0 || y+j>=size[v]) continue
        support=Math.max(support,adjusted[cell+shift])
        if(support>=density[cell]) break
      }
      // A partial step leaves room for bridges. The new contour must pass a fresh solve.
      adjusted[cell]-=.3*Math.max(0,density[cell]-support)
    }
    started ||= occupied
  }
  return adjusted
}

function printOrder(a,b) {
  const x=a.build.print,y=b.build.print
  const bed=p=>Number(p.margin>0 && p.contact>0)
  const thin=r=>Number(!r.build.walls.tested || r.build.walls.thin>0)
  return bed(y)-bed(x) || thin(a)-thin(b) ||
    Math.round(100*x.overhang/x.area)-Math.round(100*y.overhang/y.area) ||
    a.normalVariation-b.normalVariation
}

function optimize(m,c,report=()=>{}) {
  if(c.build) {
    const {angle,wall,direction}=c.build
    if(!(Number.isFinite(angle) && angle>=1 && angle<=75 && wall>0 && Number.isFinite(wall) &&
        (direction==='Auto' || Object.hasOwn(buildAxes,direction))))
      throw Error('Check the print direction, overhang angle and wall target.')
  }
  const targets=materialTargets(m,c), seed=targets[0]
  const fe=new Elasticity(m,m.fixed), n=m.active.length, target=seed*m.total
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
  const history=[],frames=[]
  const checkpoints=new Set([2])
  for(let i=0;i<=12;i++) checkpoints.add(1+Math.round((c.iterations-1)*(i/12)**2))
  for(let iter=1;iter<=c.iterations;iter++){
    const {compliance,residual}=evaluate(rho,false,'Iteration '+iter)
    history.push(compliance)
    if(checkpoints.has(iter)) frames.push({iter,values:Uint8Array.from(rho,d=>Math.round(d*255))})
    report({stage:'density',iter,compliance,residual,volume:rho.reduce((a,b)=>a+b)/m.total})
    if(iter<c.iterations) rho=update(m,filter,rho,energy,target)
  }
  rho=Float32Array.from(rho)
  const results=[], choices=c.curve==='Auto'?curves:[c.curve]
  const seedEnergy=targets.length>1 ? energy.slice() : null
  function candidate(curve,density,fraction) {
    const {mesh,fill,level}=surface(m,density,curve,fraction)
    const stats=validateMesh(mesh)
    const volumeFraction=stats.volume/(m.total*m.pitch**3)
    const build=c.build && buildCheck(mesh,c.build)
    if(c.build?.stand && !(build.upright.margin>0 && build.upright.contact>0))
      throw Error('The upright part has no balanced flat base. Try a finer grid or a wider footprint.')
    const score={curve,target:fraction,...stats,volumeFraction,build,...evaluate(fill,true,curve)}
    score.movement=Math.max(...score.cases.map(item=>item.deflection))
    return {score,mesh,density,fraction,level,fill}
  }
  function retain(item) {
    const work=Float32Array.from(energy,(e,i)=>e*item.fill[i])
    return {...item,work,fill:Float32Array.from(item.fill),solutions:u.map(v=>v.slice())}
  }
  function cost(score) {
    if(c.goal==='efficient') return score.compliance*score.volumeFraction
    if(c.goal==='movement') return score.movement<=c.limit ? score.volumeFraction : Infinity
    return score.compliance
  }
  const allowance=c.curve==='Auto' ? .01 : 0
  const designs=[]
  let best
  function testShape(curve,density,fraction,target,variant) {
    try {
      const item=candidate(curve,density,fraction)
      const score=item.score
      if(variant) {
        if(score.volumeFraction>Math.min(target,best.score.volumeFraction))
          throw Error('The adjustment used more material.')
        if(Math.abs(score.volumeFraction-target)>target*.006)
          throw Error('The adjustment missed the requested volume.')
        score.target=target
        score.variant=variant
      }
      const rank=cost(score), current=best && cost(best.score)
      // The leading cost only decreases. A shape outside this band cannot win later.
      if(c.build && Number.isFinite(rank) && (!best || rank<=current*(1+allowance)))
        score.build.walls=wallCheck(item.mesh,c.build.wall)
      results.push(score)
      designs.push({score,density,fraction})
      if(!best || rank<current || (rank===current && score.movement<best.score.movement))
        best=retain(item)
    } catch(error) {results.push({curve,target,variant,error:error.message})}
  }
  let index=0
  const count=targets.length*choices.length
  for(const fraction of targets) {
    let density=rho
    const steps=Math.floor(Math.abs(fraction-seed)/.12)
    try {
      for(let j=1;j<=steps;j++) {
        if(j>1) evaluate(density,false,'Redistributing material')
        const amount=seed+(fraction-seed)*j/(steps+1)
        density=update(m,filter,density,j===1?seedEnergy:energy,amount*m.total)
      }
    } catch(error) {
      results.push({target:fraction,error:error.message})
      index+=choices.length
      continue
    }
    if(steps) density=Float32Array.from(density)
    for(const curve of choices) {
      report({stage:'curve',curve,fraction,index:index++,count})
      testShape(curve,density,fraction,fraction)
    }
  }
  if(!best) throw Error('No connected shape passed the checks. '+results[0].error)
  const leader=best.score
  if(c.curve==='Auto') {
    for(const variant of ['energy','smooth']) {
      report({stage:'refine',variant})
      const {score,work,fill,density}=best
      const mean=score.compliance/(score.volumeFraction*m.total)
      const {rows,col,val}=filter
      const adjusted=density.slice()
      for(let i=0;i<n;i++) if(m.active[i] && !m.keep[i]){
        let sum=0, mass=0, average=0
        for(let j=rows[i];j<rows[i+1];j++){
          const k=col[j]
          sum+=val[j]*work[k]
          mass+=val[j]*fill[k]
          average+=val[j]*density[k]
        }
        if(variant==='smooth') adjusted[i]=.7*density[i]+.3*average
        else if(mass>0) adjusted[i]=clamp(density[i]+.18*(sum-mean*mass)/(sum+mean*mass),.01,1)
      }
      const fraction=Math.min(score.target,score.volumeFraction)*.9995
      testShape(score.curve,adjusted,fraction,score.target,variant)
    }
  }
  if(c.build && c.curve==='Auto') {
    const {score,density}=best
    report({stage:'refine',variant:'support'})
    const adjusted=supportTrial(m,density,score.build.print.direction,c.build.angle)
    const fraction=Math.min(score.target,score.volumeFraction)*.9995
    testShape(score.curve,adjusted,fraction,score.target,'support')
  }
  const strict=best.score
  if(c.goal==='movement' && strict.movement>c.limit)
    throw Error('No tested shape met '+c.limit+' mm. The smallest movement was '+strict.movement.toPrecision(4)+' mm. Check the supports or try a different shape.')
  const ceiling=cost(strict)*(1+allowance)
  let selected=best
  for(const design of designs) {
    if(cost(design.score)>ceiling) continue
    const order=c.build ? printOrder(design.score,selected.score) :
      design.score.normalVariation-selected.score.normalVariation
    if(order<0) selected=design
  }
  // Only the leading solve keeps displacement vectors. Rebuild any alternate from its exact contour.
  if(selected!==best) {
    const {score,density,fraction}=selected
    const item=candidate(score.curve,density,fraction)
    best=retain({...item,score})
  }
  const choice={bestIndex:results.indexOf(strict),selectedIndex:results.indexOf(best.score),
    allowance,penalty:cost(best.score)/cost(strict)-1}
  const refinement=c.curve==='Auto' ? {before:leader.compliance,volumeBefore:leader.volumeFraction,
    accepted:!!best.score.variant,after:best.score.compliance,volumeAfter:best.score.volumeFraction} : undefined
  const {score,solutions,work,...geometry}=best
  const fields=fe.fields(solutions,best.fill,work)
  report({stage:'original'})
  try {
    evaluate(m.active,true,'Original')
    geometry.originalFields=fe.fields(u,m.active,energy)
  } catch(error) {
    geometry.originalError=error.message
  }
  return {...score,...geometry,fields,results,history,refinement,choice,frames}
}
