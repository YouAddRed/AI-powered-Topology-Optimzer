'use strict'

const curves=['Catmull-Rom','Cubic B-spline','Cubic Bézier','Cosine','Gaussian']
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x))

// Set Bézier handles with monotone slopes so an interpolated density stays in range.
function bezierMid(a,b,c,d){
  const s=b-a, t=c-b, u=d-c
  const h1=b+(s*t>0?2*s*t/(3*(s+t)):0)
  const h2=c-(u*t>0?2*u*t/(3*(u+t)):0)
  return (b+3*h1+3*h2+c)/8
}

// Evaluate each tensor-product curve on a grid with two intervals per brick.
function interpolate(m, density, curve) {
  const dims=[m.nx,m.ny,m.nz]
  let field=density
  for(let axis=0;axis<3;axis++){
    const n=dims[axis], stride=axis===0?1:axis===1?dims[0]:dims[0]*dims[1]
    const length=2*n+1, next=new Float32Array(field.length/n*length)
    for(let j=0;j<length;j++) {
      const x=(j-1)/2
      if(curve==='Cubic Bézier'){
        const [a,b,c,d]=[-1,0,1,2].map(k=>clamp(Math.floor(x)+k,0,n-1)*stride)
        for(let base=0,dst=j*stride;base<field.length;base+=n*stride,dst+=length*stride){
          for(let k=0;k<stride;k++){
            const i=base+k
            next[dst+k]=j%2?field[i+b]:bezierMid(field[i+a],field[i+b],field[i+c],field[i+d])
          }
        }
        continue
      }
      let weights=[], sum=0
      for(let i=Math.floor(x)-2;i<=Math.floor(x)+3;i++){
        const t=Math.abs(i-x)
        let w
        switch(curve){
          case 'Catmull-Rom': w=t<1?1+t*t*(1.5*t-2.5):t<2?0.5*(1-t)*(2-t)**2:0; break
          case 'Cubic B-spline': w=t<1?(4-6*t*t+3*t**3)/6:t<2?(2-t)**3/6:0; break
          case 'Cosine': w=t<1.5?1+Math.cos(Math.PI*t/1.5):0; break
          case 'Gaussian': w=Math.exp(-t*t/(2*.84**2)); break
          default: throw Error('Unknown curve')
        }
        if(w!==0) {weights.push([clamp(i,0,n-1)*stride,w]);sum+=w}
      }
      for(const [off,w] of weights){
        for(let base=0,dst=j*stride;base<field.length;base+=n*stride,dst+=length*stride)
          for(let k=0;k<stride;k++) next[dst+k]+=field[base+off+k]*(w/sum)
      }
    }
    dims[axis]=length
    field=next
  }
  return field
}

// Each cube uses the same body diagonal. Adjacent cubes agree on face diagonals.
const tetrahedra=[0,1,3,7, 0,3,2,7, 0,2,6,7, 0,6,4,7, 0,4,5,7, 0,5,1,7]
const cuts=Array.from({length:16},(_,mask)=>{
  const inside=[],outside=[]
  for(let i=0;i<4;i++) ((mask>>i)&1?inside:outside).push(i)
  return {size:inside.length,order:inside.length===3?outside.concat(inside):inside.concat(outside)}
})
const crossing=(a,b)=>clamp(a/(a-b),.012,.988)

function contourBounds({nx,ny,nz,active,keep}) {
  const sx=2*nx+1, sy=2*ny+1, sz=2*nz+1, plane=sx*sy
  const forced=new Uint8Array(plane*sz), boundary=new Uint8Array(plane*sz)
  for(let z=0;z<sz;z++) for(let y=0;y<sy;y++) for(let x=0;x<sx;x++){
    const i=x+sx*y+plane*z
    if(x*y*z===0 || x===sx-1 || y===sy-1 || z===sz-1) boundary[i]=1
  }
  for(let e=0;e<active.length;e++) if(!active[e] || keep[e]){
    const i=2*((e%nx)+sx*(Math.floor(e/nx)%ny)+plane*Math.floor(e/(nx*ny)))
    for(let z=0;z<3;z++) for(let y=0;y<3;y++) for(let x=0;x<3;x++){
      const j=i+x+y*sx+z*plane
      if(!active[e]) boundary[j]=1
      else forced[j]=1
    }
  }
  return {forced,boundary}
}

function contourLevel(field,{forced,boundary},level,g){
  for(let i=0;i<g.length;i++){
    const v=forced[i]?Math.max(.35,field[i]-level):field[i]-level
    g[i]=!boundary[i]?v:v<-.34?v-.002:-.002-Math.max(0,.34-v)**2/1.36
  }
}

function fitsVolume(actual,target) {
  return actual<=target && target-actual<=target*.0002
}

function trimIslands(g,forced,sx,plane,mirror) {
  const reached=new Uint8Array(g.length), queue=new Uint32Array(g.length)
  let count=0
  function visit(i) {
    if(g[i]>0 && !reached[i]) {
      reached[i]=1
      queue[count++]=i
    }
  }
  for(let i=0;i<g.length;i++) if(forced[i]) visit(i)
  const edges=[1,sx,1+sx,plane,1+plane,sx+plane,1+sx+plane]
  const opposite=mirror && edges.map((v,k)=>v-(((k+1)&mirror.bit) ? 2*mirror.stride : 0))
  for(let i=0;i<count;i++) {
    const at=queue[i]
    const side=mirror ? Math.floor(at/mirror.stride)%mirror.size-mirror.mid : -1
    if(side===0) {
      for(let k=0;k<edges.length;k++) {
        visit(at-edges[k])
        visit(at+(edges[k]===opposite[k] ? edges[k] : -opposite[k]))
      }
    } else for(const edge of side>0 ? opposite : edges) {
      visit(at-edge)
      visit(at+edge)
    }
  }
  let trimmed=false
  for(let i=0;i<g.length;i++) if(g[i]>0 && !reached[i]) {
    g[i]=-.5
    trimmed=true
  }
  return trimmed
}

// A slab shares only its upper XY edges with the next slab. Index edges by
// the lower node and the offset to the other end, including mirrored diagonals.
function surfaceEdges(sx,plane) {
  const flat=[new Uint32Array(4*plane),new Uint32Array(4*plane)]
  const across=new Uint32Array(9*plane)
  const slot=new Uint32Array(plane+sx+2)
  const directions=[1,sx-1,sx,sx+1]
  directions.forEach((delta,k)=>slot[delta]=k*plane)
  for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++)
    slot[plane+dy*sx+dx]=(4+3*dy+dx)*plane
  return {flat,across,slot}
}

function surface(m,density,curve,fraction,trimmed=false,projection) {
  const {nx,ny,nz,active,pitch}=m
  const sx=2*nx+1, sy=2*ny+1, sz=2*nz+1, plane=sx*sy
  const field=interpolate(m,density,curve)
  let mirror
  if(m.mirror) {
    const {axis}=m.mirror, mid=[nx,ny,nz][axis], bit=1<<axis
    const stride=[1,sx,plane][axis], size=mid*2+1
    mirror={mid,stride,size,bit,corners:tetrahedra.map(i=>i^bit)}
    for(let i=0;i<field.length;i++) {
      const d=Math.floor(i/stride)%size
      if(d>mid) field[i]=field[i-2*(d-mid)*stride]
    }
  }
  const g=new Float64Array(field.length)
  const offsets=[0,1,sx,sx+1,plane,plane+1,plane+sx,plane+sx+1]
  const corners=new Int32Array(8), ids=new Int32Array(4)
  const fill=new Float64Array(active.length)
  const maxTriangles=Math.floor(32*1024*1024/3)
  const chunk=4096, points=[], faces=[]
  let edges,vertexCount=0,faceCount=0
  function pack(blocks,count,Type) {
    const out=new Type(3*count)
    for(let k=0;k<blocks.length;k++) {
      const start=3*chunk*k
      out.set(blocks[k].subarray(0,out.length-start),start)
    }
    blocks.length=0
    return out
  }
  const xyz=i=>[i%sx, Math.floor(i/sx)%sy, Math.floor(i/plane)]
  const h=pitch/2
  function vertex(i,j,t){
    const first=Math.min(i,j),delta=Math.abs(i-j)
    const cache=delta<=sx+1 ? edges.flat[Math.floor(first/plane)&1] : edges.across
    const key=edges.slot[delta]+first%plane
    if(cache[key]) return cache[key]-1
    const a=xyz(i),b=xyz(j),offset=3*(vertexCount%chunk)
    if(!offset) points.push(new Float64Array(3*chunk))
    const block=points[points.length-1]
    for(let d=0;d<3;d++) block[offset+d]=(a[d]+(b[d]-a[d])*t)*h
    cache[key]=vertexCount+1
    return vertexCount++
  }
  function triangle(a,b,c,i,j) {
    if(faceCount===maxTriangles)
      throw Error('Too many triangles to check the surface. Choose a coarser grid or a smoother curve.')
    const u=xyz(i),v=xyz(j)
    const A=points[Math.floor(a/chunk)],B=points[Math.floor(b/chunk)],C=points[Math.floor(c/chunk)]
    const ia=3*(a%chunk),ib=3*(b%chunk),ic=3*(c%chunk)
    let normal=0
    for(let d=0;d<3;d++){
      const p=(d+1)%3,q=(d+2)%3
      normal+=(v[d]-u[d])*((B[ib+p]-A[ia+p])*(C[ic+q]-A[ia+q])-
                           (C[ic+p]-A[ia+p])*(B[ib+q]-A[ia+q]))
    }
    const offset=3*(faceCount++%chunk)
    if(!offset) faces.push(new Uint32Array(3*chunk))
    const block=faces[faces.length-1]
    block[offset]=a
    block[offset+1]=normal>0?b:c
    block[offset+2]=normal>0?c:b
  }
  function integrate(emit) {
    let total=0
    for(let z=0;z<sz-1;z++) {
      if(emit) {
        edges.flat[(z+1)&1].fill(0)
        edges.across.fill(0)
      }
      total=integrateSlab(z,emit,total)
    }
    return total
  }
  // Carry the running sum between slabs to preserve the original addition order.
  function integrateSlab(z,emit,total) {
    for(let y=0;y<sy-1;y++) for(let x=0;x<sx-1;x++){
      const start=x+sx*y+plane*z
      let num=0,volume=0
      for(let i=0;i<8;i++) {
        corners[i]=start+offsets[i]
        if(g[corners[i]]>0) num++
      }
      if(!num) continue
      const order=mirror && (mirror.bit===1 ? x : mirror.bit===2 ? y : z)>=mirror.mid ? mirror.corners : tetrahedra
      if(num===8) volume=6
      else for(let k=0;k<24;k+=4){
        let mask=0
        for(let d=0;d<4;d++){
          ids[d]=corners[order[k+d]]
          if(g[ids[d]]>0) mask|=1<<d
        }
        if(!mask) continue
        if(mask===15){volume++;continue}
        const {size,order:o}=cuts[mask]
        const a=ids[o[0]],b=ids[o[1]],c=ids[o[2]],d=ids[o[3]]
        const t=crossing(g[a],g[c]),u=crossing(g[a],g[d])
        // The two-positive case is a clipped prism. Sum its three tetrahedral volumes.
        if(size===2){
          const v=crossing(g[b],g[c]),w=crossing(g[b],g[d])
          volume+=t*u+t*w*(1-u)+v*w*(1-t)
          if(emit){
            const ac=vertex(a,c,t),ad=vertex(a,d,u),bc=vertex(b,c,v),bd=vertex(b,d,w)
            triangle(ac,ad,bd,a,c)
            triangle(ac,bd,bc,b,d)
          }
        } else {
          const v=crossing(g[a],g[b])
          volume+=size===1?t*u*v:1-t*u*v
          if(emit) triangle(vertex(a,c,t),vertex(a,d,u),vertex(a,b,v),size===1?a:b,size===1?b:a)
        }
      }
      if(emit) fill[(x>>1)+nx*((y>>1)+ny*(z>>1))]+=volume/48
      total+=volume/48
    }
    return total
  }
  const bounds=contourBounds(m)
  const originalCellCount=m.total ?? active.reduce((a,b)=>a+b,0)
  const target=fraction*originalCellCount
  // Leave room for Float32 vertex rounding below the material limit.
  const tolerance=target*5e-6, goal=target-2*tolerance
  let low={level:-.05},high={level:1.1}
  if(projection!==undefined) high.level=projection
  for(let iter=0;projection===undefined && iter<32;iter++){
    // Alternate interpolation with bisection so a nearly flat field still converges.
    let t=.5
    if(iter%2 && low.volume!==undefined && high.volume!==undefined)
      t=(low.volume-goal)/(low.volume-high.volume)
    const level=low.level+t*(high.level-low.level)
    if(level===low.level || level===high.level) break
    contourLevel(field,bounds,level,g)
    if(trimmed) trimIslands(g,bounds.forced,sx,plane,mirror)
    const sample={level,volume:integrate(false)}
    if(sample.volume>goal+tolerance) low=sample
    else {
      high=sample
      if(sample.volume>=goal-tolerance) break
    }
  }
  contourLevel(field,bounds,high.level,g)
  if(projection===undefined && m.pads?.length && trimIslands(g,bounds.forced,sx,plane,mirror) && !trimmed)
    return surface(m,density,curve,fraction,true)
  edges=surfaceEdges(sx,plane)
  const actual=integrate(true)
  if(!faceCount || (projection===undefined && !fitsVolume(actual,target)))
    throw Error('This surface missed the target volume. Try a finer grid or another curve.')
  const mesh={positions:pack(points,vertexCount,Float32Array),indices:pack(faces,faceCount,Uint32Array)}
  return {mesh,fill,level:high.level,trimmed}
}

function nextCorner(i) {
  return i%3===2?i-2:i+1
}

function checkVertexFans(next,ids,count) {
  const seen=new Uint8Array(count)
  for(let i=0;i<next.length;i++) {
    if(next[i]===-1) continue
    const id=ids[i]
    if(seen[id]) throw Error('Non-manifold vertex. Two surface patches touch at only one corner.')
    seen[id]=1
    let j=i
    do {
      const k=next[j]
      next[j]=-1
      j=k
    } while(j!==i)
  }
}

function shellGap(p,f,faces) {
  const shell=faces.root(0)
  let a=f[0]*3,b=a
  for(let pass=0;pass<4;pass++) {
    let best=Infinity,nearest=b
    for(let i=0;i<f.length;i+=3) {
      if((faces.root(i/3)===shell)!==Boolean(pass%2)) continue
      for(let j=i;j<i+3;j++) {
        const k=f[j]*3
        const distance=(p[k]-p[b])**2+(p[k+1]-p[b+1])**2+(p[k+2]-p[b+2])**2
        if(distance<best) {best=distance;nearest=k}
      }
    }
    a=b
    b=nearest
  }
  return {shells:faces.count,points:[a,b].map(i=>[p[i],p[i+1],p[i+2]])}
}

function validateMesh({positions:p,indices:f},locateGap=false) {
  const next=new Int32Array(f.length)
  const nv=p.length/3, faces=components(f.length/3)
  const normals=new Float64Array(f.length)
  // A closed shell has f.length/2 undirected edges. Positive slots store
  // the first corner plus one. Negative slots have already been paired.
  const edges=new Int32Array(2**Math.ceil(Math.log2(f.length*.75)))
  const mask=edges.length-1
  let unique=0,open=0
  let volume=0, area=0, bend=0
  for(let i=0;i<f.length;i+=3){
    const a=3*f[i],b=3*f[i+1],c=3*f[i+2]
    let v=0,norm=0
    for(let j=0;j<3;j++){
      const k=(j+1)%3,l=(j+2)%3
      const n=(p[b+k]-p[a+k])*(p[c+l]-p[a+l])-(p[b+l]-p[a+l])*(p[c+k]-p[a+k])
      v+=p[a+j]*n
      norm+=n*n
      normals[i+j]=n
    }
    if(!(norm>0)) throw Error('Degenerate triangle.')
    const length=Math.sqrt(norm)
    volume+=v/6
    area+=length/2
    for(let j=0;j<3;j++) normals[i+j]/=length
    for(let j=0;j<3;j++){
      const x=f[i+j],y=f[i+(j+1)%3]
      let slot=(Math.imul(Math.min(x,y),2654435761)+Math.imul(Math.max(x,y),2246822518))&mask
      let opposite
      while(edges[slot]) {
        opposite=Math.abs(edges[slot])-1
        const u=f[opposite],v=f[nextCorner(opposite)]
        if((u===x && v===y) || (u===y && v===x)) break
        slot=(slot+1)&mask
      }
      if(!edges[slot]) {
        if(++unique>f.length/2) throw Error('Open surface.')
        edges[slot]=i+j+1
        open++
        continue
      }
      if(edges[slot]<0 || f[opposite]===x) throw Error('Non-manifold or inconsistent surface.')
      edges[slot]=-edges[slot]
      open--
      next[i+j]=nextCorner(opposite)
      next[opposite]=nextCorner(i+j)
      const neighbor=opposite-opposite%3
      faces.join(i/3,neighbor/3)
      let edge2=0,change2=0
      for(let k=0;k<3;k++){
        edge2+=(p[3*x+k]-p[3*y+k])**2
        change2+=(normals[i+k]-normals[neighbor+k])**2
      }
      bend+=Math.sqrt(edge2*change2)
    }
  }
  if(open) throw Error('Open surface.')
  if(!(volume>0)) throw Error('Invalid mesh volume.')
  if(faces.count!==1) {
    const error=Error('This curve left separate shells. Try a finer grid or keep more volume.')
    if(locateGap) error.gap=shellGap(p,f,faces)
    throw error
  }
  checkVertexFans(next,f,nv)
  return {volume,triangles:f.length/3,area,normalVariation:bend/area}
}

function writeSTL({positions:p,indices:f}) {
  const bytes=new ArrayBuffer(84+50*(f.length/3)), d=new DataView(bytes)
  new Uint8Array(bytes).set(new TextEncoder().encode('Forma 3D | millimeters'))
  d.setUint32(80,f.length/3,true)
  for(let i=0,o=84;i<f.length;i+=3,o+=50){
    const a=f[i]*3,b=f[i+1]*3,c=f[i+2]*3
    const n=[0,0,0]
    for(let j=0;j<3;j++){
      const k=(j+1)%3,l=(j+2)%3
      n[j]=(p[b+k]-p[a+k])*(p[c+l]-p[a+l])-(p[b+l]-p[a+l])*(p[c+k]-p[a+k])
    }
    const length=Math.hypot(...n)
    for(let j=0;j<3;j++) d.setFloat32(o+4*j,n[j]/length,true)
    for(let j=0;j<9;j++) d.setFloat32(o+12+4*j,p[3*f[i+Math.floor(j/3)]+j%3],true)
  }
  return bytes
}

function components(size) {
  const parent=Int32Array.from({length:size},(_,i)=>i)
  let count=size
  function root(i) {
    while(parent[i]!==i) {parent[i]=parent[parent[i]];i=parent[i]}
    return i
  }
  function join(a,b) {
    a=root(a);b=root(b)
    if(a!==b) {parent[a]=b;count--}
  }
  return {root,join,get count(){return count}}
}

function windingRepairs(p,opposite,id) {
  const signs=new Int8Array(p.length/9), queue=new Int32Array(signs.length), flips=[]
  const x0=p[0],y0=p[1],z0=p[2]
  for(let start=0;start<signs.length;start++) if(!signs[start]) {
    queue[0]=start
    signs[start]=1
    let volume=0, count=1
    for(let k=0;k<count;k++) {
      const face=queue[k], i=face*9
      for(let j=3*face;j<3*face+3;j++){
        const twin=opposite[j], other=Math.floor(twin/3)
        const sign=id[twin]===id[j] ? -signs[face] : signs[face]
        if(!signs[other]) {
          signs[other]=sign
          queue[count++]=other
        } else if(signs[other]!==sign) throw Error('Faces do not form an orientable surface. Repair the mesh before importing.')
      }
      const ax=p[i]-x0,ay=p[i+1]-y0,az=p[i+2]-z0
      const bx=p[i+3]-x0,by=p[i+4]-y0,bz=p[i+5]-z0
      const cx=p[i+6]-x0,cy=p[i+7]-y0,cz=p[i+8]-z0
      volume+=signs[face]*(ax*(by*cz-bz*cy)+ay*(bz*cx-bx*cz)+az*(bx*cy-by*cx))
    }
    if(!volume) throw Error('The STL has a shell with no enclosed volume.')
    const outward=count===signs.length ? Math.sign(volume) : 1
    for(let k=0;k<count;k++) if(signs[queue[k]]!==outward) flips.push(queue[k])
  }
  return flips
}

function missingSTLFace(p,id,boundary) {
  const [a,b,c]=boundary
  const third=id[nextCorner(a)]===id[b] ? c : b
  const face=[nextCorner(a),a,third]
  const z=[0,1,2].find(k=>face.every(i=>p[3*i+k]===p[3*a+k]))
  if(z===undefined) return
  const x=(z+1)%3, y=(z+2)%3, plane=p[3*a+z]
  const turn=(i,j,k)=>(p[3*j+x]-p[3*i+x])*(p[3*k+y]-p[3*i+y])-
    (p[3*j+y]-p[3*i+y])*(p[3*k+x]-p[3*i+x])
  const area=turn(...face), sign=Math.sign(area)
  if(!area || !Number.isFinite(area)) return

  // Only continue a flat exterior face. Bound the patch by a coplanar neighbor.
  if(!boundary.some(i=>p[3*nextCorner(nextCorner(i))+z]===plane &&
    sign*turn(i,nextCorner(i),nextCorner(nextCorner(i)))>=Math.abs(area))) return

  // An edge of either polygon must separate them, except at shared corners.
  const separates=(poly,other)=>poly.some((i,k)=>{
    const j=poly[(k+1)%poly.length]
    return other.every(v=>id[v]===id[i] || id[v]===id[j] || sign*turn(i,j,v)<0)
  })
  for(let i=0;i<p.length/3;i+=3) {
    const onPlane=[]
    for(let j=i;j<i+3;j++) {
      const h=p[3*j+z]-plane
      if(h*sign>0) return
      if(!h) onPlane.push(j)
    }
    if(!onPlane.length) continue
    if(onPlane.length===3 && !(turn(...onPlane)*sign>0)) return
    if(!separates(face,onPlane) && !separates(onPlane,face)) return
  }
  return face
}

function stlAdjacency(p,inspect=false) {
  const n=p.length/3
  const order=new Uint32Array(n)
  for(let i=0;i<n;i++) order[i]=i
  const compare=(a,b)=>p[3*a]-p[3*b] || p[3*a+1]-p[3*b+1] || p[3*a+2]-p[3*b+2]
  order.sort(compare)
  const id=new Uint32Array(n)
  let vertex=0
  for(let i=0;i<n;i++){
    if(i && compare(order[i-1],order[i])) vertex++
    id[order[i]]=vertex
  }
  const edges=new Float64Array(n), next=new Int32Array(n)
  for(let i=0;i<n;i++){
    const a=id[i],b=id[i%3===2?i-2:i+1]
    if(a===b) throw Object.assign(Error('The STL has a collapsed triangle. Repair the mesh before importing.'),{bad:[Math.floor(i/3)]})
    edges[i]=2*(Math.min(a,b)*n+Math.max(a,b))+Number(a>b)
  }
  order.sort((a,b)=>edges[a]-edges[b])
  const bad=new Set(), boundary=[]
  let reversed=false, nonmanifold=false
  for(let i=0;i<n;) {
    let end=i+1
    while(end<n && Math.floor(edges[order[i]]/2)===Math.floor(edges[order[end]]/2)) end++
    if(end-i!==2) {
      if(end-i>2) nonmanifold=true
      else if(boundary.length<4) boundary.push(order[i])
      for(let j=i;j<end;j++) bad.add(Math.floor(order[j]/3))
    } else {
      const a=order[i],b=order[i+1]
      if(edges[a]===edges[b]) reversed=true
      next[a]=b
      next[b]=a
    }
    i=end
  }
  if(bad.size) {
    const error=Error('Open or non-manifold STL. Check for gaps, holes or duplicate faces.')
    error.bad=[...bad]
    if(inspect && !reversed && !nonmanifold && boundary.length===3 && bad.size===3)
      error.face=missingSTLFace(p,id,boundary)
    throw error
  }
  if(reversed || inspect) {
    const flips=windingRepairs(p,next,id)
    if(flips.length) throw Object.assign(Error('The STL has reversed triangles. You can correct their orientation without moving any vertices.'),{bad:flips,canOrient:true})
  }
  return {order,id,next,vertex}
}

function checkSTLEdges(p,inspect=false) {
  const n=p.length/3,faces=components(n/3)
  const {order,id,next,vertex}=stlAdjacency(p,inspect)
  for(let i=0;i<n;i+=2) {
    const a=order[i],b=order[i+1]
    next[a]=nextCorner(b)
    next[b]=nextCorner(a)
    faces.join(Math.floor(a/3),Math.floor(b/3))
  }
  checkVertexFans(next,id,vertex+1)
  if(faces.count===1) return null
  const ids=new Map()
  const shell=Uint32Array.from({length:n/3},(_,i)=>{
    const key=faces.root(i)
    if(!ids.has(key)) ids.set(key,ids.size)
    return ids.get(key)
  })
  return {shell,count:ids.size}
}

function readSTL(bytes,inspect=false) {
  const d=new DataView(bytes), count=bytes.byteLength>=84?d.getUint32(80,true):0
  let p
  if(count && 84+count*50===bytes.byteLength){
    p=new Float32Array(count*9)
    for(let i=0;i<count;i++) for(let j=0;j<9;j++) p[i*9+j]=d.getFloat32(96+i*50+4*j,true)
  } else {
    const data=new TextDecoder().decode(bytes), coords=[]
    for(const v of data.matchAll(/\bvertex\s+(\S+)\s+(\S+)\s+(\S+)/gi)) coords.push(+v[1],+v[2],+v[3])
    p=new Float64Array(coords)
  }
  return sourceTriangles(p,inspect)
}

function stlBounds(p) {
  const min=[Infinity,Infinity,Infinity], max=min.map(x=>-x)
  for(let i=0;i<p.length;i++){
    const k=i%3
    min[k]=Math.min(min[k],p[i]); max[k]=Math.max(max[k],p[i])
  }
  const dims=max.map((v,i)=>v-min[i])
  return {p,min,dims}
}

function sourceTriangles(p,inspect) {
  if(!p.length || p.length%9) throw Error('Choose a binary or ASCII STL with complete triangles.')
  const data=stlBounds(p)
  if(!data.dims.every(v=>Number.isFinite(v)&&v>0)) throw Error('STL needs a finite 3D volume.')
  try {
    data.shells=checkSTLEdges(p,inspect)
  } catch(error) {
    if(error.bad) error.part=data
    if(error.face) {
      const copy=new p.constructor(p.length+9)
      copy.set(p)
      error.face.forEach((v,i)=>copy.set(p.subarray(3*v,3*v+3),p.length+3*i))
      try {
        if(!checkSTLEdges(copy,true)) error.patched={...data,p:copy,shells:null}
      } catch {
        // Keep the original diagnosis if the patch fails the closed-shell checks.
      }
    }
    throw error
  }
  return data
}

function designCellLimit(largeGrid) {
  if(largeGrid==='workstation') return 84**3
  return largeGrid===true ? 64**3 : 160000
}

function checkDesignSize(cells,largeGrid) {
  const limit=designCellLimit(largeGrid)
  if(cells<=limit) return
  const advice=cells>designCellLimit('workstation') ? 'Choose a coarser grid.' :
    'Choose a coarser grid or raise the grid budget on a desktop.'
  throw Error('This grid exceeds '+limit.toLocaleString('en-US')+' cells. '+advice)
}

function voxelize({p,min,dims,shells},resolution,largeGrid){
  const pitch=Math.max(...dims)/resolution
  const [nx,ny,nz]=dims.map(v=>Math.round(v/pitch))
  if(Math.min(nx,ny,nz)<3) throw Error('This part is too thin for the grid. Try more cells or a thicker solid.')
  checkDesignSize(nx*ny*nz,largeGrid)
  const rows=Array.from({length:ny*nz},()=>[]), active=new Uint8Array(nx*ny*nz)
  const bodies=shells && components(shells.count)
  const v=new Float64Array(9)
  for(let i=0;i<p.length;i+=9){
    for(let j=0;j<9;j++) v[j]=(p[i+j]-min[j%3])/pitch
    const [ax,ay,az,bx,by,bz,cx,cy,cz]=v
    const det=(by-ay)*(cz-az)-(cy-ay)*(bz-az)
    if(Math.abs(det)<1e-13) continue
    for(let z=Math.floor(Math.min(az,bz,cz));z<nz&&z<=Math.max(az,bz,cz);z++)
      for(let y=Math.floor(Math.min(ay,by,cy));y<ny&&y<=Math.max(ay,by,cy);y++){
        const dy=y+.50000073-ay,dz=z+.50000117-az
        const u=(dy*(cz-az)-dz*(cy-ay))/det,w=((by-ay)*dz-(bz-az)*dy)/det
        if(u>=0 && w>=0 && u+w<=1) rows[y+ny*z].push({x:ax+u*(bx-ax)+w*(cx-ax),face:i/9})
      }
  }
  rows.forEach((hits,i)=>{
    hits.sort((a,b)=>a.x-b.x)
    if(hits.length%2) throw Error('Check the STL for holes or duplicate faces.')
    for(let j=0;j<hits.length;j+=2){
      // A solid interval joins cavity walls to the outer shell before rounding to cells.
      const a=hits[j],b=hits[j+1]
      if(bodies && b.x>a.x) bodies.join(shells.shell[a.face],shells.shell[b.face])
      const start=Math.max(0,Math.ceil(a.x-.5))
      for(let x=start;x<nx&&x+.5<b.x;x++) active[x+nx*i]=1
    }
  })
  if(bodies && bodies.count>1)
    throw Error('The STL contains separate solids or the grid missed a closed surface. Import a single part or try a finer grid.')
  if(!active.includes(1)) throw Error('The grid missed the solid. Try more cells or check that the STL is closed.')
  return {nx,ny,nz,pitch,active}
}
