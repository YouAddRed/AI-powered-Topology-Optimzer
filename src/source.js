'use strict'

function localPositions({p,min}) {
  return Float64Array.from(p,(v,i)=>v-min[i%3])
}

function sourceSTL(part) {
  const {shells}=part, positions=localPositions(part)
  const indices=Uint32Array.from({length:positions.length/3},(_,i)=>i)
  const volumes=new Float64Array(shells?.count || 1)
  for(let i=0;i<positions.length;i+=9){
    const [a,b,c,d,e,f,g,h,j]=positions.subarray(i,i+9)
    volumes[shells?.shell[i/9] ?? 0]+=a*(e*j-f*h)+b*(f*g-d*j)+c*(d*h-e*g)
  }
  let outer=0
  for(let i=0;i<volumes.length;i++){
    if(!volumes[i]) throw Error('Source STL has a shell with no volume.')
    if(Math.abs(volumes[i])>Math.abs(volumes[outer])) outer=i
  }
  for(let i=0;i<indices.length;i+=3){
    const id=shells?.shell[i/3] ?? 0
    if((id===outer)!==(volumes[id]>0)){
      indices[i]=i+1
      indices[i+1]=i
    }
  }
  return {positions,indices,flat:true,source:true}
}

function sourceTriangle({positions,indices},triangle) {
  const offsets=[0,1,2].map(k=>3*indices[3*triangle+k])
  const [a,b,c]=offsets.map(i=>positions.subarray(i,i+3))
  const cross=[0,1,2].map(d=>{
    const i=(d+1)%3,j=(d+2)%3
    return (b[i]-a[i])*(c[j]-a[j])-(b[j]-a[j])*(c[i]-a[i])
  })
  const length=Math.hypot(...cross)
  const normal=cross.map(n=>n/length)
  const largest=Math.max(...normal.map(Math.abs))
  const axis=normal.findIndex(n=>Math.abs(n)>=largest-1e-12)
  const face=(normal[axis]>0 ? '+' : '-')+'XYZ'[axis]
  return {a,b,c,offsets,normal,axis,face,areaMM2:length/2}
}

// STL corners are unshared. Only complete edges connect a planar contact.
function sourceEdge(a,b){
  const u=a.join(','),v=b.join(',')
  return u<v ? u+'|'+v : v+'|'+u
}

function planeGap({a,normal:n},p,i=0){
  return (p[i]-a[0])*n[0]+(p[i+1]-a[1])*n[1]+(p[i+2]-a[2])*n[2]
}

function* trianglesOnPlane({positions:p,indices:f},seed,tolerance){
  for(let i=0;i<f.length;i+=3)
    if(Math.abs(planeGap(seed,p,3*f[i]))<=tolerance &&
       Math.abs(planeGap(seed,p,3*f[i+1]))<=tolerance &&
       Math.abs(planeGap(seed,p,3*f[i+2]))<=tolerance) yield i/3
}

function planarPatch(mesh,triangle,tolerance){
  const seed=sourceTriangle(mesh,triangle)
  const group=components(mesh.indices.length/3), edges=new Map(), candidates=new Map()
  for(const id of trianglesOnPlane(mesh,seed,tolerance)){
    const {a,b,c,normal,areaMM2}=sourceTriangle(mesh,id)
    if(!normal.every((x,k)=>Math.abs(x-seed.normal[k])<1e-5)) continue
    if(candidates.size>=50000) throw Error('Too many coplanar triangles. Simplify the STL first.')
    candidates.set(id,areaMM2)
    for(const key of [sourceEdge(a,b),sourceEdge(b,c),sourceEdge(c,a)]){
      if(edges.has(key)) group.join(id,edges.get(key))
      else edges.set(key,id)
    }
  }
  const triangles=[]
  let areaMM2=0
  for(const [id,area] of candidates) if(group.root(id)===group.root(triangle)){
    triangles.push(id)
    areaMM2+=area
  }
  if(!(areaMM2>0)) throw Error('Select a planar STL face with positive area.')
  return {triangle,triangles,areaMM2,normal:seed.normal,face:seed.face}
}

// Original STL corners stay in triangle order even when a shell is flipped.
// Reuse the exact edge pairing from import. Never jump a gap or a point contact.
const wallNeighbors=new WeakMap()
function curvedPatch(mesh,triangle,tolerance,scan=false){
  if(!wallNeighbors.has(mesh)) wallNeighbors.set(mesh,stlAdjacency(mesh.positions).next)
  const next=wallNeighbors.get(mesh),limit=Math.cos(Math.PI/6)-1e-7
  const facets=[],seen=new Set(),pending=new Set([triangle])
  let areaMM2=0
  for(const start of pending){
    if(seen.has(start)) continue
    if(!scan && facets.length>=512) throw Error('This wall spans over 512 planes. Simplify the STL or pick a flat face.')
    const seed=sourceTriangle(mesh,start)
    const facet={triangle:start,triangles:[start],normal:seed.normal,areaMM2:0}
    seen.add(start)
    for(const id of facet.triangles){
      const tri=sourceTriangle(mesh,id)
      facet.areaMM2+=tri.areaMM2
      for(let k=0;k<3;k++){
        const other=Math.floor(next[3*id+k]/3)
        if(seen.has(other)) continue
        const {a,b,c,normal}=sourceTriangle(mesh,other)
        if(tri.normal.reduce((s,n,d)=>s+n*normal[d],0)<limit) continue
        if(normal.every((n,d)=>Math.abs(n-seed.normal[d])<1e-5) &&
           [a,b,c].every(p=>Math.abs(planeGap(seed,p))<=tolerance)){
          seen.add(other)
          if(seen.size>50000) throw Error('Too many wall triangles. Simplify the STL first.')
          facet.triangles.push(other)
        } else pending.add(other)
      }
    }
    facets.push(facet)
    areaMM2+=facet.areaMM2
  }
  if(!scan && facets.length<2) throw Error('Pick a curved wall with turns up to 30° or switch to Flat face.')
  return {triangle,triangles:[...seen],curved:true,facets,areaMM2}
}

// A smooth strip alone could be a fillet running into a flat face. Require two
// closed circular rims and check the entire strip against the inward taper.
function boreBand(mesh,patch,tolerance){
  const next=wallNeighbors.get(mesh),inside=new Set(patch.triangles),edges=new Map()
  const corner=i=>mesh.positions.subarray(3*i,3*i+3)
  for(const id of inside) for(let i=id*3;i<id*3+3;i++){
    if(inside.has(Math.floor(next[i]/3))) continue
    const key=corner(i).join(',')
    if(edges.has(key)) return
    edges.set(key,i)
  }
  const rims=[]
  while(edges.size){
    if(rims.length===2) return
    const start=edges.keys().next().value,points=[],across=[]
    let key=start
    do {
      const i=edges.get(key)
      if(i===undefined) return
      edges.delete(key)
      points.push(corner(i))
      across.push(Math.floor(next[i]/3))
      key=corner(nextCorner(i)).join(',')
    } while(key!==start)
    if(points.length<12) return
    const center=[0,1,2].map(k=>points.reduce((s,p)=>s+p[k],0)/points.length)
    const radius=Math.hypot(...center.map((v,k)=>v-points[0][k]))
    if(radius<=tolerance) return
    rims.push({center,radius,across,points})
  }
  if(rims.length!==2) return
  const [a,b]=rims.sort((u,v)=>u.radius-v.radius)
  const delta=b.center.map((v,k)=>v-a.center[k])
  const height=Math.hypot(...delta)
  if(height<=tolerance) return
  const axis=delta.map(v=>v/height)
  for(const rim of rims)
    if(rim.points.some(p=>Math.abs(planeGap({a:rim.center,normal:axis},p))>tolerance)) return
  for(const id of inside){
    const tri=sourceTriangle(mesh,id)
    for(const p of [tri.a,tri.b,tri.c]){
      const z=planeGap({a:a.center,normal:axis},p)
      const radial=axis.map((v,k)=>p[k]-a.center[k]-z*v)
      if(z < -tolerance || z>height+tolerance ||
         Math.abs(Math.hypot(...radial)-a.radius-(b.radius-a.radius)*z/height)>tolerance ||
         !(radial.reduce((s,x,k)=>s+x*tri.normal[k],0)<0)) return
    }
  }
  return {patch,small:a,large:b,bore:b.radius-a.radius<=tolerance}
}

function matingCandidates(mesh,depthMM,kept=[]){
  const count=mesh.indices.length/3
  if(count>50000) throw Error('Preview supports up to 50,000 triangles. Pick faces manually or simplify the STL.')
  const tolerance=Math.hypot(...stlBounds(mesh.positions).dims)*1e-7
  const seen=new Uint8Array(count),reserved=new Uint8Array(count)
  for(const patch of kept) for(const id of patch.triangles) reserved[id]=1
  const bands=[],bores=new Map(),pads=[]
  for(let triangle=0;triangle<count;triangle++){
    if(seen[triangle]) continue
    const patch=curvedPatch(mesh,triangle,tolerance,true)
    for(const id of patch.triangles) seen[id]=1
    if(patch.triangles.some(id=>reserved[id])) continue
    if(patch.facets.length===1 && patch.triangles.length>=2) pads.push(patch)
    if(patch.facets.length<12 || patch.facets.length>512) continue
    const band=boreBand(mesh,patch,tolerance*5)
    if(!band) continue
    if(band.bore) for(const id of patch.triangles) bores.set(id,band)
    bands.push(band)
  }
  const choices=[]
  function offer(label,patches,normal){
    if(choices.length>=32) return
    choices.push({label,normal,triangles:patches.flatMap(p=>p.triangles),
      areaMM2:patches.reduce((s,p)=>s+p.areaMM2,0),
      selections:patches.map(p=>({triangle:p.triangle,depthMM,curved:p.facets.length>1}))})
  }
  for(const band of bands) if(!band.bore){
    const rim=band.small.across,bore=bores.get(rim[0])
    if(bore && rim.every(id=>bores.get(id)===bore)){
      bore.sinks??=[]
      bore.sinks.push(band)
    }
  }
  for(const bore of bands) if(bore.bore){
    const sinks=bore.sinks ?? [],end=sinks[0] ?? bore
    const normal=end.large.center.map((v,k)=>v-end.small.center[k])
    offer(sinks.length?'Countersink + bore':'Bore wall',[bore.patch,...sinks.map(s=>s.patch)],normal)
  }
  for(const p of pads.sort((a,b)=>b.areaMM2-a.areaMM2)){
    if(choices.length>=32) break
    const {normal,face}=sourceTriangle(mesh,p.triangle)
    offer('Flat pad '+face,[p],normal)
  }
  return choices
}

function pinBacking({nx,ny,nz,active,pitch},mask,{a,b,c},normal,depthMM){
  // A center-sampled grid can miss the first half cell of a thin backing.
  const step=normal.map(v=>-v*Math.max(depthMM,pitch/2))
  const lower=[0,1,2].map(k=>Math.max(0,Math.floor((Math.min(a[k],b[k],c[k])+Math.min(0,step[k]))/pitch)))
  const upper=[nx,ny,nz].map((n,k)=>Math.min(n,Math.ceil((Math.max(a[k],b[k],c[k])+Math.max(0,step[k]))/pitch)))
  const axes=[]
  const dot=(p,n)=>p[0]*n[0]+p[1]*n[1]+p[2]*n[2]
  function axis(n){
    const r=pitch/2*(Math.abs(n[0])+Math.abs(n[1])+Math.abs(n[2]))
    if(!r) return
    const u=dot(a,n),v=dot(b,n),w=dot(c,n),d=dot(step,n)
    axes.push([...n,Math.min(u,v,w)+Math.min(0,d)-r,Math.max(u,v,w)+Math.max(0,d)+r])
  }
  axis(normal)
  const edges=[[a,b],[b,c],[c,a]].map(([p,q])=>q.map((v,k)=>v-p[k]))
  for(const [x,y,z] of [...edges,step]){
    axis([0,z,-y])
    axis([-z,0,x])
    axis([y,-x,0])
  }
  for(const [x,y,z] of edges)
    axis([y*step[2]-z*step[1],z*step[0]-x*step[2],x*step[1]-y*step[0]])
  let hit=false
  for(let z=lower[2];z<upper[2];z++) for(let y=lower[1];y<upper[1];y++)
    for(let x=lower[0];x<upper[0];x++){
      const i=x+nx*(y+ny*z)
      if(!active[i]) continue
      if(axes.every(([u,v,w,lo,hi])=>{
        const t=pitch*(u*(x+.5)+v*(y+.5)+w*(z+.5))
        return lo<t && t<hi
      })){
        mask[i]=1
        hit=true
      }
    }
  const tested=upper.reduce((n,v,k)=>n*Math.max(0,v-lower[k]),1)
  return {hit,tested}
}

function interfacePlan(mesh,grid,selections){
  if(!Array.isArray(selections) || selections.length>32) throw Error('Choose up to 32 mating faces.')
  const mask=new Uint8Array(grid.active.length),patches=[]
  if(!selections.length) return {mask,patches}
  const max=[0,0,0]
  for(let i=0;i<mesh.positions.length;i++) max[i%3]=Math.max(max[i%3],mesh.positions[i])
  const diagonal=Math.hypot(...max), claimed=new Set()
  let checks=0
  for(const selection of selections){
    const {triangle,depthMM,curved=false}=selection || {}
    if(typeof curved!=='boolean') throw Error('Choose a flat face or curved wall.')
    if(!Number.isInteger(triangle) || triangle<0 || triangle>=mesh.indices.length/3)
      throw Error('Select a triangle on the imported STL.')
    if(!Number.isFinite(depthMM) || depthMM<=0 || depthMM>diagonal)
      throw Error('Mating depth must be positive and no larger than the part diagonal.')
    if(claimed.has(triangle)) throw Error('This mating face is already selected.')
    const patch=(curved ? curvedPatch : planarPatch)(mesh,triangle,diagonal*1e-7)
    let hit=false
    for(const facet of patch.facets ?? [patch]) for(const id of facet.triangles){
      if(claimed.has(id)) throw Error('Mating faces overlap. Choose separate faces.')
      claimed.add(id)
      const cells=pinBacking(grid,mask,sourceTriangle(mesh,id),facet.normal,depthMM)
      checks+=cells.tested
      if(checks>32000000) throw Error('Too many mating cells to test. Simplify the STL or use a coarser grid.')
      if(cells.hit) hit=true
    }
    if(!hit) throw Error('The grid missed a mating face. Try more cells or more backing depth.')
    patches.push({...patch,depthMM})
  }
  return {mask,patches}
}

function triangleWeights(a,b,c,x,y,i=0,j=1) {
  const bx=b[i]-a[i],by=b[j]-a[j],cx=c[i]-a[i],cy=c[j]-a[j]
  const det=bx*cy-by*cx
  const u=((x-a[i])*cy-(y-a[j])*cx)/det
  const v=((y-a[j])*bx-(x-a[i])*by)/det
  return [1-u-v,u,v]
}

function matchesSourceHit(part,{sourceHit,anchorMM,face}) {
  const {triangle,normal}=sourceHit
  if(!Number.isInteger(triangle) || triangle<0 || triangle>=part.p.length/9) return false
  const mesh=part.mesh ??= sourceSTL(part)
  const tri=sourceTriangle(mesh,triangle)
  if(face!==tri.face || !normal.every((v,k)=>Math.abs(v-tri.normal[k])<1e-8)) return false
  const gap=tri.normal.reduce((sum,n,k)=>sum+n*(anchorMM[k]-tri.a[k]),0)
  if(Math.abs(gap)>1e-9*Math.max(...part.dims)) return false
  const i=(tri.axis+1)%3, j=(tri.axis+2)%3
  return triangleWeights(tri.a,tri.b,tri.c,anchorMM[i],anchorMM[j],i,j).every(w=>w>=-1e-8)
}
