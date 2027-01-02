'use strict'

const defaults={resolution:48, dimensions:[144,36,66], support:'wall', face:'+X', u:.5,v:.5,
  force:200, direction:'-Z', secondary:0, E:69000, nu:.33, fraction:.23, radius:1.55,
  iterations:45, curve:'Auto', patch:.26}

function rectangular(dimensions,resolution,largeGrid){
  const pitch=Math.max(...dimensions)/resolution
  const [nx,ny,nz]=dimensions.map(x=>Math.round(x/pitch))
  if(Math.min(nx,ny,nz)<3) throw Error('The grid needs at least three cells across the thinnest side. Choose a finer grid.')
  checkDesignSize(nx*ny*nz,largeGrid)
  return {nx,ny,nz,pitch,active:new Uint8Array(nx*ny*nz).fill(1)}
}

function checkConnected({nx,ny,nz,active},start=active.indexOf(1)) {
  const seen=new Uint8Array(active.length), q=new Int32Array(active.length)
  if(!active[start]) throw Error('No material at the starting cell.')
  let count=1
  q[0]=start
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
  if(count!==active.reduce((a,b)=>a+b)) {
    let touch=4
    for(let i=0;i<active.length;i++) if(active[i] && !seen[i]) {
      const x=i%nx,y=Math.floor(i/nx)%ny,z=Math.floor(i/nx/ny)
      for(let k=-1;k<=1;k++) for(let j=-1;j<=1;j++) for(let h=-1;h<=1;h++) {
        if(x+h<0 || x+h>=nx || y+j<0 || y+j>=ny || z+k<0 || z+k>=nz) continue
        if(seen[i+h+nx*(j+ny*k)]) touch=Math.min(touch,h*h+j*j+k*k)
      }
    }
    const why=touch===2 ? ' They touch only along an edge.' : touch===3 ? ' They touch only at a corner.' : ''
    throw Error('The grid shows separate solids.'+why+' Try a finer grid or join the parts across a face.')
  }
  return count
}

function traceContacts(m,fill) {
  const active=Uint8Array.from(fill,v=>Number(v>0))
  let fixed=0, loaded=0, start
  for(const pad of m.pads) {
    const cell=Math.floor(pad.code/6)
    if(!active[cell]) throw Error('The finished shape lost a load or support contact.')
    if(pad.clamped) { fixed++; start ??= cell }
    else loaded++
  }
  if(!fixed || !loaded) throw Error('Check the loads and fixed contacts.')
  return {fixed,loaded,cells:checkConnected({...m,active},start)}
}

function designGrid(c,stl) {
  const grid=stl?voxelize(stl,c.resolution,c.largeGrid):rectangular(c.dimensions,c.resolution,c.largeGrid)
  grid.total=checkConnected(grid)
  if(c.interfaces!==undefined) {
    if(!stl || !Array.isArray(c.interfaces) || !c.interfaces.length)
      throw Error('Select mating faces on an imported STL.')
    grid.interfaces=interfacePlan(stl.mesh ??= sourceSTL(stl),grid,c.interfaces)
  }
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

function validForce(vector) {
  const magnitude=Math.hypot(...vector)
  return magnitude>=.01 && magnitude<=1e8
}
function presetForce(c) {
  const vector=[0,0,0]
  vector[axisOf(c.direction)]=(c.direction[0]==='+'?1:-1)*c.force
  return {face:c.face,u:c.u,v:c.v,vector,...c.points?.load}
}

function* faceSquares(paint,quarter) {
  if(!paint) {
    yield [.5,.5,1]
    return
  }
  const {lo,hi}=paint
  for(let t=0;t<64;t++) {
    const bits=t<32?lo:hi
    if(!(bits & (1<<(t%32)))) continue
    let u=((t&7)+.5)/8, v=((t>>3)+.5)/8
    if(quarter!==undefined) {
      u=2*u-(quarter&1)
      v=2*v-(quarter>>1)
      if(u<0 || v<0 || u>1 || v>1) continue
    }
    yield [u,v,quarter===undefined?1/8:1/4]
  }
}

function paintWeights(paint,quarter) {
  const w=[0,0,0,0]
  for(const [u,v,width] of faceSquares(paint,quarter)) {
    const area=4*width*width
    w[0]+=(1-u)*(1-v)*area
    w[1]+=u*(1-v)*area
    w[2]+=(1-u)*v*area
    w[3]+=u*v*area
  }
  return w
}

function torqueForces({nx,ny,nz,pitch},faces,center,d,moment) {
  const a=(d+1)%3,b=(d+2)%3, stride=[1,nx+1,(nx+1)*(ny+1)]
  const f=new Float64Array(3*stride[2]*(nz+1))
  let polar=0
  const gauss=[-1/Math.sqrt(12),1/Math.sqrt(12)]
  for(const {pos,high,paint,quarter} of faces) {
    const base=pos[0]+pos[1]*stride[1]+pos[2]*stride[2]+high*stride[d]
    for(const [x,y,width] of faceSquares(paint,quarter))
      for(const i of gauss) for(const j of gauss) {
        const u=x+i*width,v=y+j*width,area=width*width/4
        const ra=pos[a]-center[a]+u,rb=pos[b]-center[b]+v
        polar+=area*(ra*ra+rb*rb)
        for(let k=0;k<4;k++) {
          const node=base+(k&1)*stride[a]+(k>>1)*stride[b]
          const weight=area*(k&1?u:1-u)*(k>>1?v:1-v)
          f[3*node+a]-=rb*weight
          f[3*node+b]+=ra*weight
        }
      }
  }
  const scale=moment/(pitch*polar)
  if(!Number.isFinite(scale) || !scale) return
  for(let k=0;k<f.length;k++) f[k]*=scale
  return f
}

function mirrorCells(grid,space,keep,axis) {
  const {nx,ny,nz}=grid, active=space?.active ?? grid.active
  const count=[nx,ny,nz][axis], stride=[1,nx,nx*ny][axis]
  const pairs=new Int32Array(active.length)
  for(let i=0;i<active.length;i++) {
    const j=i+stride*(count-1-2*(Math.floor(i/stride)%count))
    if(active[i]!==active[j] || space?.empty[i]!==space?.empty[j])
      throw Error('The stock and clearances must be symmetric about this plane. Check the original part and keep-empty regions.')
    if(keep[i]) keep[j]=1
    pairs[i]=j
  }
  return {axis,pairs}
}

function matchDensity(values,{pairs}) {
  for(let i=0;i<values.length;i++) if(i<pairs[i])
    values[i]=values[pairs[i]]=(values[i]+values[pairs[i]])/2
  return values
}

function applyContacts(grid,c,sourcePads) {
  if(c.transverse) {
    validateTransverse(c.E,c.nu,c.transverse)
    if(!Object.hasOwn(buildAxes,c.build?.direction) || axisOf(c.build.direction)!==c.transverse.axis)
      throw Error('Choose the print direction that matches your layer properties.')
  }
  const {nx,ny,nz,active,total}=grid, dims=[nx,ny,nz], stride=[1,nx,nx*ny]
  const keep=new Uint8Array(active.length), fixed=new Set(), pads=[]
  const sy=nx+1,sz=sy*(ny+1), nodes=sz*(nz+1)
  const supports=c.points?.supports||[]
  if(!sourcePads && grid.interfaces) keep.set(grid.interfaces.mask)
  const targets=c.loads||[presetForce(c)]
  const loads=targets.map(({vector},index)=>({
    index,vector, magnitude:Math.hypot(...vector), weights:new Map(),center:[0,0,0],count:0
  }))

  const {pressureMPa=0,torqueNmm=0}=c
  const surfaceFaces=pressureMPa!==0 || torqueNmm!==0 ? [] : null
  function addFace(i,pos,d,high,load,paint,corners=paint && paintWeights(paint),quarter){
    const a=(d+1)%3,b=(d+2)%3
    if(surfaceFaces && load?.index===0)
      surfaceFaces.push({pos,d,high:Number(high),paint,quarter})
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
    const pad={center,d,clamped:!load,code:6*i+2*d+Number(high)}
    if(load) Object.assign(pad,{loadIndex:load.index},sourcePads?undefined:paint)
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
  if(sourcePads) {
    // Split the actual contacts in place. Searching for the nearest face would change the load case.
    let missing=0,first
    for(const pad of sourcePads) for(let q=0;q<4;q++) {
      const {d,center,code,loadIndex}=pad, high=code&1
      const corners=pad.lo===undefined ? null : paintWeights(pad,q)
      if(corners && !corners.some(Boolean)) continue
      const pos=center.map(x=>2*x-1)
      pos[d]+=1-high
      pos[(d+1)%3]+=q&1
      pos[(d+2)%3]+=q>>1
      const i=pos[0]+nx*(pos[1]+ny*pos[2]), step=high?1:-1
      if(!active[i] || (pos[d]+step>=0 && pos[d]+step<dims[d] && active[i+step*stride[d]])) {
        if(++missing===1) {
          const target=pad.clamped?'support':'load '+(loadIndex+1)
          const face=(high?'+':'-')+'XYZ'[d]
          const point=pos.map((v,k)=>'XYZ'[k]+' '+Number(((v+(k===d?high:.5))*grid.pitch).toPrecision(6)))
          first=target+' on '+face+' at '+point.join(', ')+' mm. '+
            (active[i]?'That face is inside the part.':'That cell is empty.')
        }
        continue
      }
      addFace(i,pos,d,high,loads[loadIndex],corners && pad,corners,q)
    }
    if(missing) throw Error('The finer grid cannot use '+missing+' contact face'+(missing===1?'':'s')+
      '. Check the '+first+' No contacts were moved.')
  } else for(const point of supports) addPatch(point)
  let left=0,right=nx-1,front=0,back=ny-1,base=0
  if(!sourcePads && !supports.length && total!==active.length){
    left=nx; right=-1; front=ny; back=-1; base=nz
    for(let i=0;i<active.length;i++) if(active[i]){
      const x=i%nx,y=Math.floor(i/nx)%ny,z=Math.floor(i/nx/ny)
      left=Math.min(left,x); right=Math.max(right,x)
      front=Math.min(front,y); back=Math.max(back,y)
      base=Math.min(base,z)
    }
  }
  if(!sourcePads && !supports.length) for(let i=0;i<active.length;i++) if(active[i]){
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
  const separate=c.separate===true
  if(separate && loads.length>8) throw Error('Test up to eight forces separately or switch to simultaneous forces.')
  const forces=Array.from({length:separate ? Math.max(1,loads.length) : 1},()=>new Float64Array(3*nodes))
  const sums=!separate && loads.length>1 ? new Float64Array(3*nodes) : null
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
    if(!sourcePads) {
      if(target.paint!==undefined) addPaint(target.paint,load)
      else if(target.cell) addPatch(target,load)
      else addProjected(target,load)
    }
    if(!load.count) issue=target.cellFaces ? 'Select at least one exposed cell face for F'+(index+1)+'.' :
      (target.paint!==undefined?'Paint':'Place')+' F'+(index+1)+' on an exposed face.'
    else {
      for(let d=0;d<3;d++) load.center[d]/=load.count
      distribute(load,load.vector,forces[separate?index:0],sums)
    }
    if(!validForce(load.vector))
      issue='Set F'+(index+1)+' between 0.01 and 100,000,000 N.'
  }
  if(sums) for(let i=0;i<sums.length;i++) {
    if(Math.abs(forces[0][i])<=Number.EPSILON*(loads.length+2)*sums[i]) forces[0][i]=0
  }
  if(c.build?.stand) {
    const start=Math.floor(active.indexOf(1)/(nx*ny))*nx*ny
    for(let i=start;i<start+nx*ny;i++) if(active[i]) keep[i]=1
  }
  let space
  if(!sourcePads && c.regions?.length) {
    try {space=reserveRegions(grid,keep,c.regions)}
    catch(error) {issue=error.message}
  }
  let mirror
  if(c.symmetry && !sourcePads && !issue) {
    const axis=['X','Y','Z'].indexOf(c.symmetry)
    if(axis<0) issue='Choose X, Y or Z for symmetry.'
    else if(c.build?.layerFilter && axis===axisOf(c.build.direction))
      issue='The layer filter works in one direction. Choose a different symmetry axis or turn off layer shaping.'
    else {
      try {mirror=mirrorCells(grid,space,keep,axis)}
      catch(error) {issue=error.message}
    }
  }
  const maxPercent=space?.maxPercent ?? 80
  const pinned=keep.reduce((a,b)=>a+b)
  if(!issue && (!fixed.size || !loads.length)) issue='Set a force and at least one fixed support on the model.'
  if(!issue && !forces[0].some(Boolean)) issue='These forces cancel at every contact. Move one or change its direction.'
  const minPercent=Math.max(12,Math.floor(100*(pinned/total+.012))+1)
  if(!sourcePads && !issue && minPercent>maxPercent)
    issue='Too much material is reserved. Try smaller contacts or regions, or a finer grid.'
  let goalIssue
  if(!issue && c.goal==='movement' && !(Number.isFinite(c.limit) && c.limit>0))
    goalIssue='Enter how far each loaded contact can move. Use a distance greater than zero.'
  if(!sourcePads && !issue && !searchMaterial(c) && (c.fraction*100<minPercent-1e-8 || c.fraction>maxPercent/100 ||
     !Number.isFinite(c.fraction) || Math.abs(c.fraction*100-Math.round(c.fraction*100))>1e-8))
    goalIssue='Enter a whole percentage from '+minPercent+' to '+maxPercent+'. Reserved cells need enough material to stay solid.'
  const extraCases=[]
  if((c.secondary>0 || c.sweep) && loads.length) {
    const [x,y,z]=loads[0].vector.map(Math.abs)
    side=y>Math.max(x,z)?0:1
    const {vector,magnitude}=loads[0]
    function extra(label,v) {
      const f=new Float64Array(3*nodes)
      distribute(loads[0],v,f)
      forces.push(f)
      extraCases.push({label,vector:v,magnitude:Math.hypot(...v)})
    }
    if(c.secondary>0) {
      const lateral=[0,0,0]
      lateral[side]=magnitude*c.secondary
      extra('Separate side load',lateral)
    }
    if(c.sweep && validForce(vector)) {
      if(![5,10,15].includes(c.sweep)) throw Error('Choose a valid F1 direction change.')
      const radians=c.sweep*Math.PI/180
      const unit=vector.map(v=>v/magnitude)
      const tangent=unit.map((v,i)=>Number(i===side)-unit[side]*v)
      const scale=magnitude*Math.sin(radians)/Math.hypot(...tangent)
      for(const sign of [-1,1]) extra('F1 '+c.sweep+(sign>0?'° toward +':'° away from +')+'XYZ'[side],
        vector.map((v,i)=>v*Math.cos(radians)+sign*tangent[i]*scale))
    }
  }
  if(!issue && surfaceFaces) {
    const {d,pos,high}=surfaceFaces[0],sign=high?1:-1
    const axis=value=>(value<0?'-':'+')+'XYZ'[d]
    const areaMM2=loads[0].count*grid.pitch**2
    if(!Number.isFinite(pressureMPa) || pressureMPa<0 || !Number.isFinite(torqueNmm))
      issue='Enter a nonnegative pressure in MPa and a signed torque in N·mm.'
    else if(surfaceFaces.some(p=>p.d!==d || p.high!==high || p.pos[d]!==pos[d]))
      issue='Pressure and torque need a flat F1 patch. Select exposed faces on one plane facing the same direction.'
    else if(!(areaMM2>0 && Number.isFinite(areaMM2)))
      issue='Pressure and torque need a nonzero contact area on F1.'
    if(!issue && pressureMPa) {
      const vector=[0,0,0],magnitude=pressureMPa*areaMM2
      vector[d]=-sign*magnitude
      if(!(magnitude>0 && Number.isFinite(magnitude))) issue='Check the pressure and F1 area.'
      else {
        const f=new Float64Array(3*nodes)
        distribute(loads[0],vector,f)
        forces.push(f)
        extraCases.push({label:'Pressure '+pressureMPa+' MPa '+axis(-sign),pressureMPa,areaMM2,vector,magnitude})
      }
    }
    if(!issue && torqueNmm) {
      const momentNmm=[0,0,0]
      momentNmm[d]=sign*torqueNmm
      const f=torqueForces(grid,surfaceFaces,loads[0].center,d,momentNmm[d])
      if(!f) issue='Check the torque and the size of the F1 patch.'
      else {
        forces.push(f)
        extraCases.push({label:'Torque '+Math.abs(torqueNmm)+' N·mm about '+axis(momentNmm[d]),
          torqueNmm,areaMM2,vector:[0,0,0],momentNmm})
      }
    }
  }
  const weight=c.gravity ? cellWeight(c,grid.pitch) : undefined
  if(weight) {
    extraCases.push({label:'Self-weight '+c.gravity,gravity:c.gravity})
    forces.push(new Float64Array(3*nodes))
  }
  const multigrid=c.multigrid===true || (c.multigrid==='auto' && c.resolution>=48)
  const model={...grid,...space,multigrid,element:c.element,transverse:c.transverse,issue:issue || goalIssue,goalIssue,
    keep,pinned,minPercent,pads,fixed:[...fixed],loads,forces,side,separate,extraCases,weight,mirror,E:c.E,nu:c.nu}
  if(weight) model.forces=caseForces(model,model.fill || model.active)
  return model
}

function searchMaterial(c) {
  return c.goal==='efficient' || c.goal==='movement'
}

function smoothingRadius({nx,ny,nz}) {
  return clamp(Math.min(nx,ny,nz)/8,1.55,3)
}

function materialTargets(m,c) {
  if(!searchMaterial(c)) return [c.fraction]
  const cap=m.maxPercent ?? 80, min=Math.min(m.minPercent,cap)
  const start=clamp(Math.round(c.fraction*100),min,cap)
  const levels=new Set([start,min])
  for(const step of [7,19,32]) {
    const up=Math.min(start+step,cap)
    levels.add(c.goal==='efficient' && levels.has(up) ? Math.max(min,start-step) : up)
  }
  if(c.goal==='movement') levels.add(Math.min(start+50,cap))
  return Array.from(levels,v=>v/100)
}

function patchMotion(load,u) {
  let motion=0
  for(const [node,weight] of load.weights)
    for(let d=0;d<3;d++) motion+=weight*u[3*node+d]*load.vector[d]
  return motion/(4*load.count*load.magnitude)
}

function solvedCase(m,k,solved,u,fill) {
  const extra=m.extraCases?.[k-(m.separate ? m.loads.length : 1)]
  if(extra?.gravity) return weightResult(m,fill,solved,u,extra)
  if(extra?.pressureMPa || extra?.torqueNmm) {
    let deflection=0
    for(const node of m.loads[0].weights.keys())
      deflection=Math.max(deflection,Math.hypot(u[3*node],u[3*node+1],u[3*node+2]))
    const result={...solved,...extra,motions:[deflection],deflection}
    if(extra.torqueNmm) result.rotationRad=solved.compliance/extra.torqueNmm
    return result
  }
  const motions=extra ? [solved.compliance/extra.magnitude] :
    m.separate ? [patchMotion(m.loads[k],u)] : m.loads.map(load=>patchMotion(load,u))
  const result={...solved,motions,deflection:Math.max(...motions.map(Math.abs))}
  if(extra) Object.assign(result,{label:extra.label,vector:extra.vector})
  return result
}

function filterTable(m,radius) {
  const {nx,ny,nz,active,keep}=m, n=active.length
  const offsets=[], r=Math.ceil(radius)-1
  for(let z=-r;z<=r;z++) for(let y=-r;y<=r;y++) for(let x=-r;x<=r;x++){
    const w=radius-Math.hypot(x,y,z)
    if(w>0) offsets.push([x,y,z,w])
  }
  const shift=Int32Array.from(offsets,([x,y,z])=>x+nx*(y+ny*z))
  const weights=Float32Array.from(offsets,o=>o[3])
  const rows=new Int32Array(2*n), sums=new Float64Array(n)
  const Index=offsets.length<=256 ? Uint8Array : Uint16Array
  const solid=active.every(Boolean), fullSum=offsets.reduce((sum,o)=>sum+o[3],0)
  function scan(i,entries,start) {
    const x=i%nx,y=Math.floor(i/nx)%ny,z=Math.floor(i/nx/ny)
    const inside=x>=r && x<nx-r && y>=r && y<ny-r && z>=r && z<nz-r
    if(inside && !entries) {
      let k=solid ? shift.length : 0
      while(k<shift.length && active[i+shift[k]]) k++
      if(k===shift.length) {
        sums[i]=fullSum
        return shift.length
      }
    }
    let count=0,sum=0
    for(let k=0;k<offsets.length;k++) {
      if(!inside) {
        const offset=offsets[k],a=x+offset[0],b=y+offset[1],c=z+offset[2]
        if(a<0||a>=nx||b<0||b>=ny||c<0||c>=nz) continue
      }
      if(!active[i+shift[k]]) continue
      if(entries) entries[start+count]=k
      else sum+=offsets[k][3]
      count++
    }
    if(!entries) sums[i]=sum
    return count
  }
  let shared=0,partial=0
  for(let i=0;i<n;i++) if(active[i] && !keep[i]) {
    const count=scan(i,null,0)
    rows[2*i+1]=count
    if(count===offsets.length) shared=count
    else partial+=count
  }
  const neighbors=new Index(shared+partial)
  for(let k=0;k<shared;k++) neighbors[k]=k
  let t=shared
  for(let i=0;i<n;i++) {
    const count=rows[2*i+1]
    if(!count || count===offsets.length) continue
    rows[2*i]=t
    scan(i,neighbors,t)
    t+=count
    rows[2*i+1]=t
  }
  return {rows,neighbors,shift,weights,sums}
}

// Sensitivity filtering and a move-limited optimality criteria update at fixed volume.
function update(m,filter,rho,energy,target,layers,printed) {
  const {rows,neighbors,shift,weights,sums}=filter, {active,keep}=m
  const next=new Float64Array(rho.length), factor=new Float64Array(rho.length)
  const work=layers && layers.backward(rho,printed,Float64Array.from(energy,(e,i)=>printed[i]**2*e))
  const volume=layers && layers.backward(rho,printed,new Float64Array(rho.length).fill(1))
  const trial=layers && new Float64Array(rho.length)
  const cube=layers ? null : Float64Array.from(rho,v=>v**3)
  let high=0
  for(let i=0;i<rho.length;i++) if(active[i] && !keep[i]){
    let sum=0, mass=layers ? 0 : 1
    for(let k=rows[2*i];k<rows[2*i+1];k++) {
      const offset=neighbors[k],j=i+shift[offset],w=Math.fround(weights[offset]/sums[i])
      if(layers) {
        sum+=w*rho[j]*work[j]
        mass+=w*volume[j]
      } else sum+=w*cube[j]*energy[j]
    }
    factor[i]=mass ? Math.sqrt(Math.max(0,sum*rho[i]/mass)) : 0
    high=Math.max(high,factor[i])
  }
  if(layers || m.weight) {
    // A capped cell can have zero gradient now but become useful when its support grows.
    high=high || 1
    for(let i=0;i<factor.length;i++) factor[i]=Math.max(factor[i],high*1e-9)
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
    if(layers) sum=layers.project(next,trial).reduce((a,b)=>a+b,0)
    if(Math.abs(sum-target)<1e-8*target) break
    if(sum>target) low=lambda
    else high=lambda
  }
  return next
}

const buildDefaults={direction:'Auto',angle:45,wall:1.2,stand:false,layerFilter:false}

function supportTrial(m,density,direction,angle) {
  return layerFilter(m,{direction,angle}).project(density,density.slice(),true)
}

function wallReinforcement(m,mesh,walls,{rows,neighbors,shift,weights,sums}) {
  const {indices,positions}=mesh, {nx,ny,nz,pitch}=m
  const marks=new Uint8Array(indices.length/3)
  // The detailed scan runs only when the first wall samples passed.
  if(walls.spans) inspectExport(mesh,walls.wall,true,marks)
  else wallCheck(mesh,walls.wall,marks)
  // Mark both sides of a short crossing, then spread its influence across the local filter.
  const thin=new Uint8Array(m.active.length)
  for(let t=0;t<marks.length;t++) if(marks[t]){
    const a=indices[3*t]*3,b=indices[3*t+1]*3,c=indices[3*t+2]*3
    const coord=(d,n)=>clamp(Math.floor((positions[a+d]+positions[b+d]+positions[c+d])/(3*pitch)),0,n-1)
    thin[coord(0,nx)+nx*(coord(1,ny)+ny*coord(2,nz))]=1
  }
  const weight=new Float32Array(thin.length)
  for(let i=0;i<weight.length;i++) {
    let sum=0
    for(let j=rows[2*i];j<rows[2*i+1];j++) {
      const offset=neighbors[j]
      sum+=Math.fround(weights[offset]/sums[i])*thin[i+shift[offset]]
    }
    weight[i]=Math.sqrt(sum)
  }
  return weight
}

function wallFraction({build:{walls}}) {
  return walls.tested ? walls.thin/walls.tested : 2
}

function printOrder(a,b) {
  const x=a.build.print,y=b.build.print
  const bed=p=>Number(p.margin>0 && p.contact>0)
  const thin=score=>Math.ceil(1000*wallFraction(score))
  return bed(y)-bed(x) || thin(a)-thin(b) ||
    Math.round(10000*x.overhang/x.area)-Math.round(10000*y.overhang/y.area) ||
    a.normalVariation-b.normalVariation
}

// A mirror is usable only when the material, constraints and every load case agree.
// Even cell counts put the symmetry plane on a layer of nodes.
function mirrorRegion(m,buildAxis,owner) {
  const size=[m.nx,m.ny,m.nz], nodes=size.map(n=>n+1)
  const fixed=new Uint8Array(nodes[0]*nodes[1]*nodes[2])
  for(const i of m.fixed) fixed[i]=1
  function symmetric(d) {
    if(size[d]%2) return false
    const cellStep=[1,size[0],size[0]*size[1]][d]
    const nodeStep=[1,nodes[0],nodes[0]*nodes[1]][d]
    for(let i=0;i<m.active.length;i++){
      const x=Math.floor(i/cellStep)%size[d]
      const j=i+(size[d]-1-2*x)*cellStep
      if(m.active[i]!==m.active[j] || m.keep[i]!==m.keep[j]) return false
    }
    for(let i=0;i<fixed.length;i++){
      const x=Math.floor(i/nodeStep)%nodes[d]
      const j=i+(size[d]-2*x)*nodeStep
      if(fixed[i]!==fixed[j]) return false
      for(const f of m.forces) for(let k=0;k<3;k++)
        if(f[3*i+k]!== (k===d ? -f[3*j+k] : f[3*j+k])) return false
    }
    return true
  }
  const axes=[0,1,2].filter(d=>d!==buildAxis && symmetric(d))
  if(!axes.length) return null
  const copies=2**axes.length, half=size.slice()
  for(const d of axes) half[d]/=2
  const [nx,ny,nz]=half
  const source=new Int32Array(nx*ny*nz), fold=new Int32Array(m.active.length)
  for(let i=0;i<fold.length;i++){
    const p=[i%m.nx,Math.floor(i/m.nx)%m.ny,Math.floor(i/(m.nx*m.ny))]
    let inside=true
    for(const d of axes) if(p[d]>=half[d]){
      p[d]=size[d]-1-p[d]
      inside=false
    }
    const j=p[0]+nx*(p[1]+ny*p[2])
    fold[i]=j
    if(inside) source[j]=i
  }
  const active=Uint8Array.from(source,i=>m.active[i])
  const forces=m.forces.map(()=>new Float64Array(3*(nx+1)*(ny+1)*(nz+1)))
  const locks=[], normal=[]
  for(let z=0;z<=nz;z++) for(let y=0;y<=ny;y++) for(let x=0;x<=nx;x++){
    const i=x+nodes[0]*(y+nodes[1]*z), j=x+(nx+1)*(y+(ny+1)*z)
    if(fixed[i]) locks.push(j)
    let share=1
    for(const d of axes) if([x,y,z][d]===half[d]) {
      share*=2
      normal.push(3*j+d)
    }
    for(let k=0;k<forces.length;k++) for(let a=0;a<3;a++)
      forces[k][3*j+a]=m.forces[k][3*i+a]/share
  }
  const fe=new Elasticity({...m,nx,ny,nz,active},locks,Int32Array.from(normal),owner)
  return {fe,source,fold,forces,copies,u:forces.map(f=>new Float64Array(f.length))}
}

function wallTarget(build) {
  const loss=build.wallLossMM ?? 0
  if(!Number.isFinite(loss) || loss<0 || loss>5000 || (loss && !build.requireWalls))
    throw Error('Enter the measured loss across a whole wall in millimeters.')
  return build.wall+loss
}

function requiredWalls(mesh,wall) {
  const sample=wallCheck(mesh,wall)
  if(!sample.tested || sample.thin) return sample
  const {thin,minimum,probes,spans}=inspectExport(mesh,wall,true)
  sample.spans=spans
  if(thin || spans.thin) {
    sample.thin=thin+spans.thin
    sample.tested+=probes+spans.pairs
    sample.minimum=Math.min(sample.minimum,minimum ?? Infinity,spans.minimum ?? Infinity)
  }
  return sample
}

function findPassingWallThickness(mesh,sample) {
  for(let scan=0;scan<3 && sample.tested && sample.thin;scan++) {
    const wall=Math.floor(sample.minimum*100)/100
    if(!(wall>=.01 && wall<sample.wall)) return
    sample=requiredWalls(mesh,wall)
    if(sample.tested && !sample.thin) return wall
  }
}

function optimize(m,c,report=()=>{},offer=false) {
  if(c.ribs) checkRibSettings(m,c.ribs)
  const targetWall=c.build && wallTarget(c.build)
  if(c.build) {
    const {angle,wall,direction}=c.build
    if(!(Number.isFinite(angle) && angle>=1 && angle<=75 && wall>0 && Number.isFinite(wall) &&
        (direction==='Auto' || Object.hasOwn(buildAxes,direction))))
      throw Error('Check the print direction, overhang angle and wall target.')
    if(c.build.layerFilter===true && direction==='Auto')
      throw Error('Choose a print direction to use the layer filter.')
  }
  const targets=materialTargets(m,c), seed=targets[0]
  const n=m.active.length, target=seed*m.total
  const history=[],frames=[]
  const cycles=m.multigrid ? {solves:0,levels:0,standard:0,steps:0} : null
  const checkpoints=new Set([2])
  for(let i=0;i<=12;i++) checkpoints.add(1+Math.round((c.iterations-1)*(i/12)**2))
  let start,coarseSteps=0,coarseReason
  if(c.coarseStart) {
    try {
      start=coarseSearch(m,c,target,Math.floor(c.iterations/2),(step,expand)=>{
        history.push(step.compliance)
        if(checkpoints.has(step.iter)) {
          const frame=expand()
          if(m.mirror) matchDensity(frame,m.mirror)
          frames.push({iter:step.iter,values:Uint8Array.from(frame,d=>Math.round(d*255))})
        }
        report(step)
      })
      coarseSteps=history.length
    } catch(error) {
      if(error instanceof TypeError || error instanceof ReferenceError) throw error
      history.length=frames.length=0
      coarseReason=error.message
      report({stage:'restart',reason:coarseReason})
    }
  }
  let fe=new Elasticity(m,m.fixed)
  let filter=filterTable(m,c.radius)
  const u=m.forces.map(f=>new Float64Array(f.length))
  const stiffness=new Float64Array(n),energy=new Float64Array(n)
  const layers=c.build?.layerFilter===true ? layerFilter(m,c.build) : null
  const reachable=layers ? layers.project(m.active).reduce((a,b)=>a+b,0) : m.available ?? m.total
  const initial=Math.min(1,(target-m.pinned)/(reachable-m.pinned))
  let region=c.resolution>=48 && !m.weight ? mirrorRegion(m,layers?.axis,fe) : null
  if(start && m.mirror) matchDensity(start,m.mirror)
  let blueprint=start ? fitSeed(m,start,target,layers,region) : Float64Array.from(m.active,(x,i)=>m.keep[i]?1:x*initial)
  let rho=layers ? layers.project(blueprint) : blueprint
  const searchCells=(m.available ?? m.total)/(region?.copies ?? 1)
  const capacity=Math.max(1,c.resolution/48)
  function evaluate(frac,final,phase){
    // A small stiffness floor keeps the search connected. Remove it for the reconstructed solids.
    const part=final ? null : region
    const solver=part ? part.fe : fe, forces=part ? part.forces : m.weight ? caseForces(m,frac) : m.forces
    const copies=part ? part.copies : 1
    const values=part ? stiffness.subarray(0,part.source.length) : stiffness
    for(let i=0;i<values.length;i++) {
      const j=part ? part.source[i] : i
      values[i]=final ? frac[j] : m.active[j]*(.0001+.9999*frac[j]**3)
    }
    solver.assemble(values)
    energy.fill(0)
    let compliance=0,residual=0
    const cases=[]
    for(let k=0;k<forces.length;k++){
      const f=forces[k], displacement=part ? part.u[k] : u[k]
      if(final) displacement.fill(0)
      const progress=n>=20000?steps=>report({stage:'equilibrium',phase,steps,load:k+1}):null
      // A node shared by all copies can amplify the relative residual by sqrt(copies).
      const tol=final ? 1e-6 : (m.multigrid?5e-5:5e-4)/Math.sqrt(copies)
      const solved=solver.solve(f,displacement,tol,(final?3200:1400)*capacity,progress)
      if(cycles && solved.steps) {
        cycles.steps+=solved.steps
        if(solved.multigridLevels) {
          cycles.solves++
          cycles.levels=Math.max(cycles.levels,solved.multigridLevels)
        } else cycles.standard++
      }
      compliance+=solved.compliance*copies
      residual=Math.max(residual,solved.residual*Math.sqrt(copies))
      const e=solver.energies(displacement)
      if(m.weight && !final && k===forces.length-1) weightSensitivity(m,frac,displacement,e)
      for(let i=0;i<n;i++) energy[i]+=e[part ? part.fold[i] : i]
      if(final) {
        cases.push(solvedCase(m,k,solved,u[k],frac))
      }
    }
    return {compliance,residual,cases}
  }
  function redistribute(raw,density,work,amount) {
    if(m.mirror) matchDensity(work,m.mirror)
    const next=update(m,filter,raw,work,amount,layers,density)
    // Mirrored filter rows sum in opposite orders. Keep the two sides identical.
    if(region) for(let i=0;i<n;i++) next[i]=next[region.source[region.fold[i]]]
    return m.mirror ? matchDensity(next,m.mirror) : next
  }
  let stable=0
  for(let iter=coarseSteps+1;iter<=c.iterations;iter++){
    const {compliance,residual}=evaluate(rho,false,'Iteration '+iter)
    history.push(compliance)
    if(checkpoints.has(iter)) frames.push({iter,values:Uint8Array.from(rho,d=>Math.round(d*255))})
    report({stage:'density',iter,compliance,residual,searchCells,volume:rho.reduce((a,b)=>a+b)/m.total})
    if(iter===c.iterations) break
    const raw=redistribute(blueprint,rho,energy,target)
    const next=layers ? layers.project(raw) : raw
    if(c.settle && iter>coarseSteps+1) {
      let change=0
      for(let i=0;i<rho.length;i++) change=Math.max(change,Math.abs(next[i]-rho[i]))
      stable=change<.005 && Math.abs(compliance-history[iter-2])<.001*compliance ? stable+1 : 0
      if(stable>=6) {
        if(!checkpoints.has(iter)) frames.push({iter,values:Uint8Array.from(rho,d=>Math.round(d*255))})
        break
      }
    }
    blueprint=raw
    rho=next
  }
  const seedDensity=Float32Array.from(rho)
  if(!searchMaterial(c)) {
    region=null
    if(c.curve!=='Auto') filter=null
  }
  const results=[], choices=c.curve==='Auto'?curves:[c.curve]
  let gap
  function noShape(message) {
    const reasons=[...new Set(results.map(row=>row.error).filter(Boolean))]
    return Object.assign(Error(message),{recovery:{kind:'shape',reasons,gap}})
  }
  const seedEnergy=targets.length>1 ? energy.slice() : null
  function checkProjection(name,space,density,curve,fraction,level) {
    try {
      const {mesh,fill}=surface(space,density,curve,fraction,false,level)
      const {volume}=validateMesh(mesh)
      traceContacts(space,fill)
      const walls=requiredWalls(mesh,targetWall)
      if(!walls.tested || walls.thin) throw Error('Wall samples did not pass.')
      if(c.build.stand) {
        const {upright}=buildCheck(mesh,c.build)
        if(!(upright.margin>0 && upright.contact>0)) throw Error('The base lost balance.')
      }
      const {compliance,residual,cases}=evaluate(fill,true,name)
      const movement=Math.max(...cases.map(item=>item.deflection))
      if(c.goal==='movement' && movement>c.limit) throw Error('Movement exceeds the limit.')
      return {level,volume,movement,compliance,residual,walls}
    } catch(error) {
      throw Error(name+' shape failed. '+error.message)
    }
  }
  function candidate(curve,density,fraction,base,rib) {
    const space=rib?.expand ? ribDomain(m,density) : m
    const {mesh,fill,level,trimmed}=surface(space,density,curve,fraction)
    const stats=validateMesh(mesh,offer && !gap && !best)
    const paths=traceContacts(space,fill)
    if(trimmed) paths.trimmed=true
    const volumeFraction=stats.volume/(m.total*m.pitch**3)
    if(!fitsVolume(volumeFraction,fraction) || (base && !fitsVolume(volumeFraction,base.target)))
      throw Error('The finished mesh missed the requested volume.')
    const build=c.build && buildCheck(mesh,c.build)
    if(c.build?.stand && !(build.upright.margin>0 && build.upright.contact>0))
      throw Error('The upright part has no balanced flat base. Try a finer grid or a wider footprint.')
    if(c.build?.robust) {
      const eroded=checkProjection('Eroded',space,density,curve,fraction,level+.05)
      const dilated=checkProjection('Dilated',space,density,curve,fraction,level-.05)
      build.projections={eroded,dilated}
    }
    const nominal=evaluate(fill,true,curve)
    const score={curve,target:fraction,...stats,volumeFraction,build,paths,...nominal}
    if(rib) score.outsideMM3=fill.reduce((v,w,i)=>m.active[i]?v:v+w,0)*m.pitch**3
    score.movement=Math.max(...score.cases.map(item=>item.deflection))
    return {score,mesh,density,fraction,level,fill}
  }
  function retain(item) {
    const work=Float32Array.from(energy,(e,i)=>e*item.fill[i])
    return {...item,work,fill:Float32Array.from(item.fill),solutions:u.map(v=>v.slice())}
  }
  const requireWalls=c.build?.requireWalls || c.build?.robust
  let movementLimit=c.limit
  function cost(score) {
    if(requireWalls && wallFraction(score)>0) return Infinity
    if(c.goal==='efficient') return score.compliance*score.volumeFraction
    if(c.goal==='movement') return score.movement<=movementLimit ? score.volumeFraction : Infinity
    return score.compliance
  }
  const allowance=c.curve==='Auto' ? .001 : 0
  const designs=[]
  let best, printable
  function testShape(curve,density,fraction,base,trial) {
    const target=base?.target ?? fraction
    try {
      if(m.mirror && trial) density=matchDensity(density.slice(),m.mirror)
      if(layers && trial) {
        const cap=trial.rib?.expand ? layerFilter(ribDomain(m,density),c.build) : layers
        density=cap.project(density)
      }
      const item=candidate(curve,density,fraction,base,trial?.rib)
      const score=item.score
      if(trial) Object.assign(score,{target,...trial})
      if(requireWalls) score.build.walls=requiredWalls(item.mesh,targetWall)
      const rank=cost(score), current=best && cost(best.score)
      // The leading cost only decreases. A shape outside this band cannot win later.
      if(c.build && !requireWalls && Number.isFinite(rank) && (!best || rank<=current*(1+allowance)))
        score.build.walls=wallCheck(item.mesh,targetWall)
      results.push(score)
      designs.push({score,density,fraction})
      const wallOrder=requireWalls && best ? wallFraction(score)-wallFraction(best.score) : 0
      const keepUnbraced=score.rib && !best?.score.rib && Number.isFinite(rank)
      if(!best || rank<current || (rank===current && !keepUnbraced && (wallOrder<0 ||
         (wallOrder===0 && score.movement<best.score.movement)))) best=retain(item)
      // Keep just one printable alternative. A later, tighter band can disqualify it.
      if(score.build?.walls && Number.isFinite(rank) && (!printable || cost(printable.score)>cost(best.score)*(1+allowance) ||
          printOrder(score,printable.score)<0))
        printable=score===best.score ? best : retain(item)
    } catch(error) {
      if(error.gap) gap={...error.gap,curve}
      results.push({curve,target,...trial,error:error.message})
    }
  }
  function testTarget(fraction,progress) {
    let density=layers ? rho : seedDensity,raw=layers ? blueprint : seedDensity
    const steps=Math.floor(Math.abs(fraction-seed)/.12)
    try {
      if(layers && fraction*m.total>reachable+1e-8)
        throw Error('Too little material has support in this print direction. Try another axis or a lower volume.')
      for(let j=1;j<=steps;j++) {
        if(j>1) evaluate(density,false,'Redistributing material')
        const amount=seed+(fraction-seed)*j/(steps+1)
        raw=redistribute(raw,density,j===1?seedEnergy:energy,amount*m.total)
        density=layers ? layers.project(raw) : raw
      }
    } catch(error) {
      results.push({target:fraction,error:error.message})
      return
    }
    density=steps ? Float32Array.from(density) : seedDensity
    for(const curve of choices) {
      if(progress) report({...progress,curve,fraction})
      else report({stage:'curve',curve,fraction,index:index++,count})
      testShape(curve,density,fraction)
    }
  }
  let index=0
  const count=targets.length*choices.length
  for(const fraction of targets) testTarget(fraction)
  if(c.curve==='Auto' && c.goal==='movement' && best && Number.isFinite(cost(best.score))) {
    // Probe the gap below the lightest pass. A failed trial only steers the next probe.
    let high=best.score.target
    let low=Math.max(m.minPercent/100,...targets.filter(t=>t<high))
    for(let round=1;round<=10 && high-low>high*.001;round++) {
      const mid=(low+high)/2
      testTarget(mid,{stage:'narrow',round})
      if(best.score.target===mid) high=mid
      else low=mid
    }
  }
  if(!best && !c.ribs) {
    const failed=results.find(row=>/^(Eroded|Dilated) shape failed/.test(row.error))
    throw noShape('No connected shape passed the checks. '+(failed || results[0]).error)
  }
  const leader=best?.score
  if(leader && c.curve==='Auto') {
    for(const variant of ['energy','smooth']) {
      report({stage:'refine',variant})
      const {score,work,fill,density}=best
      const mean=score.compliance/(score.volumeFraction*m.total)
      const {rows,neighbors,shift,weights,sums}=filter
      const adjusted=density.slice()
      for(let i=0;i<n;i++) if(m.active[i] && !m.keep[i]){
        let sum=0, mass=0, average=0
        for(let j=rows[2*i];j<rows[2*i+1];j++){
          const offset=neighbors[j],k=i+shift[offset],w=Math.fround(weights[offset]/sums[i])
          sum+=w*work[k]
          mass+=w*fill[k]
          average+=w*density[k]
        }
        if(variant==='smooth') adjusted[i]=.7*density[i]+.3*average
        else if(mass>0) adjusted[i]=clamp(density[i]+.18*(sum-mean*mass)/(sum+mean*mass),.01,1)
      }
      const fraction=score.volumeFraction
      testShape(score.curve,adjusted,fraction,score,{variant,scale:1})
      const half=Float32Array.from(density,(value,i)=>(value+adjusted[i])/2)
      testShape(score.curve,half,fraction,score,{variant,scale:.5})
    }
  }
  if(leader && c.build && !layers && c.curve==='Auto') {
    const {score,density}=best
    const directions=[score.build.print]
    if(c.build.direction==='Auto'){
      const second=printCandidates(score.build.options).find(o=>o.direction!==score.build.print.direction &&
        o.contact>0 && o.margin>0)
      if(second) directions.push(second)
    }
    const fraction=score.volumeFraction
    for(const {direction} of directions) {
      report({stage:'refine',variant:'support',direction})
      const adjusted=supportTrial(m,density,direction,c.build.angle)
      testShape(score.curve,adjusted,fraction,score,{variant:'support',trialDirection:direction})
    }
  }
  if(leader && c.curve==='Auto' && best.score.build?.walls?.thin) {
    const {score,mesh,density}=best
    const weight=wallReinforcement(m,mesh,score.build.walls,filter)
    for(const scale of [.02,.08,.18]) {
      report({stage:'refine',variant:'wall'})
      const adjusted=Float32Array.from(density,(v,i)=>m.active[i]?Math.min(1,v+scale*weight[i]):0)
      testShape(score.curve,adjusted,score.volumeFraction,score,{variant:'wall',scale})
    }
  }
  if(best && c.curve==='Auto' && c.goal==='efficient') {
    const pivot=best.score.target
    const levels=[...new Set([...targets,(m.maxPercent ?? 80)/100])].sort((a,b)=>a-b)
    const i=levels.indexOf(pivot)
    for(const neighbor of [levels[i-1],levels[i+1]]) {
      if(neighbor!==undefined) testTarget((pivot+neighbor)/2,{stage:'efficiency'})
    }
  }
  region=null
  filter=null
  function preferred(reference,strict=best) {
    const ceiling=cost(strict.score)*(1+allowance)
    let selected=strict
    for(const design of designs) {
      const rank=cost(design.score)
      if(rank>ceiling) continue
      if(design.score.rib && reference && rank>=cost(reference)) continue
      const order=c.build ? printOrder(design.score,selected.score) :
        design.score.normalVariation-selected.score.normalVariation
      if(order<0) selected=design
    }
    if(selected.score===printable?.score) return printable
    if(selected.score===best.score) return best
    const {score,density,fraction}=selected
    const item=candidate(score.curve,density,fraction,undefined,score.rib)
    return retain({...item,score})
  }
  let ribStudy,reference
  if(c.ribs) {
    const baseline=best && Number.isFinite(cost(best.score)) ? preferred() : best
    reference=baseline?.score
    const patches=supportReactions(m,baseline?.fill || m.active,baseline?.solutions || [])
    const start=baseline || {density:seedDensity,score:{target:seed}}
    const {trials,protectedCells}=ribTrials(m,c.ribs,start,patches)
    if(c.ribs.expand && trials.length) {
      const active=m.active.slice()
      for(const {density} of trials)
        for(let i=0;i<n;i++) if(density[i]>0) active[i]=1
      if(active.some((v,i)=>v!==m.active[i])) fe=new Elasticity({...m,active},m.fixed)
    }
    const volume=reference?.volumeFraction ?? seed
    const cap=searchMaterial(c) ? Math.min((m.maxPercent ?? 80)/100,volume*(1+(c.ribs.extra || 0))) : c.fraction
    const curve=reference?.curve || choices[0]
    const first=results.length
    for(const [i,{density,rib,fraction}] of trials.entries()) {
      report({stage:'refine',variant:'rib',index:i,count:trials.length})
      const target=Math.min(fraction,cap)
      testShape(curve,density,target,undefined,{variant:'rib',rib})
      if(cap>target*1.0002) testShape(curve,density,cap,undefined,{variant:'rib',rib})
    }
    if(c.goal==='movement') {
      const passing=designs.filter(d=>d.score.rib && Number.isFinite(cost(d.score)))
      const stiff=passing.sort((a,b)=>a.score.movement-b.score.movement)[0]
      if(stiff) {
        let low=m.minPercent/100,high=stiff.score.volumeFraction
        for(let k=0;k<10 && high-low>high*.001;k++) {
          const mid=(low+high)/2
          report({stage:'ribLimit',fraction:mid})
          testShape(curve,stiff.density,mid,undefined,{variant:'rib',rib:stiff.score.rib})
          const row=results[results.length-1]
          if(!row.error && Number.isFinite(cost(row))) high=mid
          else low=mid
        }
      }
    }
    ribStudy={protectedCells,beforeIndex:results.indexOf(reference),beforeReactions:reference?patches:[],
      cap,attempts:results.length-first,passing:results.slice(first).filter(s=>!s.error && Number.isFinite(cost(s))).length}
    if(!best) throw noShape('No connected shape passed the checks, even with ribs. Try more volume or a finer grid.')
  }
  if(requireWalls && wallFraction(best.score)>0) {
    const {minimum,thin,tested}=best.score.build.walls
    const error=Error('No tested shape passed the '+Number(targetWall.toPrecision(6))+' mm wall samples and opposing-face checks. Try more material or a finer grid.')
    error.recovery={kind:'walls',wallMM:targetWall,thin,tested}
    if(tested && Number.isFinite(minimum)) error.recovery.minimumMM=minimum
    if(offer && !c.build.robust && !c.build.filament && !c.build.wallLossMM && (c.goal!=='movement' || best.score.movement<=c.limit))
      error.recovery.nextWallMM=findPassingWallThickness(best.mesh,best.score.build.walls)
    throw error
  }
  let winner=best, missed
  if(c.goal==='movement' && best.score.movement>c.limit) {
    const bestMM=best.score.movement
    const scale=10**(4-Math.floor(Math.log10(bestMM)))
    const limitMM=Math.max(bestMM,+(Math.ceil(bestMM*scale)/scale).toPrecision(5))
    missed=Error('No tested shape met '+c.limit+' mm. The smallest movement was '+bestMM.toPrecision(4)+' mm. Check the supports or try a different shape.')
    missed.recovery={kind:'movement',bestMM,limitMM}
    if(!offer || !Number.isFinite(limitMM)) throw missed
    movementLimit=limitMM
    const eligible=designs.filter(d=>Number.isFinite(cost(d.score)))
    winner=eligible.reduce((a,b)=>cost(a.score)<=cost(b.score)?a:b)
    for(const {score,density,fraction} of eligible) {
      if(!score.build || score.build.walls) continue
      const space=score.rib?.expand ? ribDomain(m,density) : m
      const mesh=score===best.score ? best.mesh : surface(space,density,score.curve,fraction).mesh
      score.build.walls=wallCheck(mesh,targetWall)
    }
    if(ribStudy) ribStudy.passing=eligible.filter(d=>d.score.rib).length
  }
  const strict=winner.score
  const ceiling=cost(strict)*(1+allowance)
  best=preferred(reference,winner)
  const choice={bestIndex:results.indexOf(strict),selectedIndex:results.indexOf(best.score),
    allowance,penalty:cost(best.score)/cost(strict)-1}
  const refinement=leader && c.curve==='Auto' ? {before:leader.compliance,volumeBefore:leader.volumeFraction,
    accepted:!!best.score.variant,after:best.score.compliance,volumeAfter:best.score.volumeFraction} : undefined
  // Only rank designs after the winner is settled. One shape can lead several measures.
  const alternatives=[]
  if(designs.length>1) {
    const passing=designs.filter(d=>Number.isFinite(cost(d.score)))
    const same=(a,b)=>a.volume===b.volume && a.normalVariation===b.normalVariation
    choice.names=[]
    function keep(pick,reason,name) {
      if(!pick) return
      const {score,density,fraction}=pick
      let item=same(score,best.score) ? choice : alternatives.find(d=>same(score,results[d.index]))
      if(!item) {
        item={index:results.indexOf(score),reason,names:[],fraction,density,
          penalty:cost(score)/cost(strict)-1,withinBand:cost(score)<=ceiling}
        alternatives.push(item)
      }
      if(name) item.names.push(name)
    }
    function lowest(value,pool=passing) {
      return pool.reduce((a,b)=>!a || value(b.score)<value(a.score) ? b : a,null)
    }
    if(ribStudy) {
      if(best.score.rib) keep(passing.find(d=>d.score===reference),'unbraced')
      else keep(lowest(cost,passing.filter(d=>d.score.rib)),'rib')
    }
    keep(lowest(s=>s.volume),'lightest','Lightest')
    keep(lowest(s=>s.compliance),'stiffest','Stiffest')
    const sampled=passing.filter(({score:{build}})=>{
      return build?.walls?.tested && build.print.margin>0 && build.print.contact>0
    })
    keep(sampled.sort((a,b)=>printOrder(a.score,b.score))[0],'print','Print-friendly')
    keep(lowest(s=>s.compliance*s.volumeFraction),'balanced','Balanced')
    keep(winner,'score')
    if(!alternatives.length) keep(lowest(cost,passing.filter(d=>!same(d.score,best.score))),'score')
  }
  const {score,solutions,work,...geometry}=best
  if(c.layerTensionMPa || c.layerShearMPa) geometry.layerStress={}
  const fields=fe.fields(solutions,best.fill,work,geometry.layerStress)
  const domain=score.rib?.expand ? ribDomain(m,best.density) : m
  const reactions=supportReactions(domain,best.fill,solutions)
  report({stage:'original'})
  try {
    const stock=m.stock || m.active
    if(m.reserved?.cut) fe=new Elasticity({...m,active:stock},m.fixed)
    evaluate(stock,true,'Original')
    geometry.originalFields=fe.fields(u,stock,energy)
  } catch(error) {
    geometry.originalError=error.message
  }
  const solved={...score,...geometry,fields,results,history,refinement,choice,frames,searchCells,alternatives,reactions,ribStudy}
  if(cycles) solved.multigrid=cycles
  if(c.coarseStart) solved.coarse={steps:coarseSteps,reason:coarseReason}
  if(missed) {
    missed.recovery.solved=solved
    throw missed
  }
  return solved
}
