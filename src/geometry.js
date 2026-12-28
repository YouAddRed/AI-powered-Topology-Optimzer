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

function surface(m,density,curve,fraction) {
  const {nx,ny,nz,active,pitch}=m
  const sx=2*nx+1, sy=2*ny+1, sz=2*nz+1, plane=sx*sy
  const field=interpolate(m,density,curve)
  const g=new Float64Array(field.length)
  const offsets=[0,1,sx,sx+1,plane,plane+1,plane+sx,plane+sx+1]
  const corners=new Int32Array(8), ids=new Int32Array(4)
  const fill=new Float64Array(active.length)
  const edgeMap=new Map(), points=[], faces=[]
  const xyz=i=>[i%sx, Math.floor(i/sx)%sy, Math.floor(i/plane)]
  const h=pitch/2
  function vertex(i,j,t){
    const key=i<j?i*field.length+j:j*field.length+i
    let index=edgeMap.get(key)
    if(index===undefined){
      const a=xyz(i),b=xyz(j)
      index=points.length/3
      for(let d=0;d<3;d++) points.push((a[d]+(b[d]-a[d])*t)*h)
      edgeMap.set(key,index)
    }
    return index
  }
  function triangle(a,b,c,i,j) {
    const u=xyz(i),v=xyz(j)
    let normal=0
    for(let d=0;d<3;d++){
      const p=(d+1)%3,q=(d+2)%3
      normal+=(v[d]-u[d])*((points[3*b+p]-points[3*a+p])*(points[3*c+q]-points[3*a+q])-
                           (points[3*c+p]-points[3*a+p])*(points[3*b+q]-points[3*a+q]))
    }
    if(normal>0) faces.push(a,b,c)
    else faces.push(a,c,b)
  }
  // The two-positive case is a clipped prism. Sum its three tetrahedral volumes.
  function integrate(emit) {
    let total=0
    for(let z=0;z<sz-1;z++) for(let y=0;y<sy-1;y++) for(let x=0;x<sx-1;x++){
      const start=x+sx*y+plane*z
      let num=0,volume=0
      for(let i=0;i<8;i++) {
        corners[i]=start+offsets[i]
        if(g[corners[i]]>0) num++
      }
      if(!num) continue
      if(num===8) volume=6
      else for(let k=0;k<24;k+=4){
        let mask=0
        for(let d=0;d<4;d++){
          ids[d]=corners[tetrahedra[k+d]]
          if(g[ids[d]]>0) mask|=1<<d
        }
        if(!mask) continue
        if(mask===15){volume++;continue}
        const {size,order:o}=cuts[mask]
        const a=ids[o[0]],b=ids[o[1]],c=ids[o[2]],d=ids[o[3]]
        const t=crossing(g[a],g[c]),u=crossing(g[a],g[d])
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
  for(let iter=0;iter<32;iter++){
    // Alternate interpolation with bisection so a nearly flat field still converges.
    let t=.5
    if(iter%2 && low.volume!==undefined && high.volume!==undefined)
      t=(low.volume-goal)/(low.volume-high.volume)
    const level=low.level+t*(high.level-low.level)
    if(level===low.level || level===high.level) break
    contourLevel(field,bounds,level,g)
    const sample={level,volume:integrate(false)}
    if(sample.volume>goal+tolerance) low=sample
    else {
      high=sample
      if(sample.volume>=goal-tolerance) break
    }
  }
  contourLevel(field,bounds,high.level,g)
  const actual=integrate(true)
  if(!faces.length || !fitsVolume(actual,target))
    throw Error('This surface missed the target volume. Try a finer grid or another curve.')
  const mesh={positions:new Float32Array(points),indices:new Uint32Array(faces)}
  return {mesh,fill,level:high.level}
}

function validateMesh({positions:p,indices:f}) {
  const nv=p.length/3, faces=components(f.length/3)
  const normals=new Float64Array(f.length), edges=new Map()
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
      const key=Math.min(x,y)*nv+Math.max(x,y)
      const direction=x<y?1:-1, other=edges.get(key)
      if(other===undefined) {
        edges.set(key,direction*(i+1))
        continue
      }
      if(other*direction>=0) throw Error('Non-manifold or inconsistent surface.')
      edges.set(key,0)
      const neighbor=Math.abs(other)-1
      faces.join(i/3,neighbor/3)
      let edge2=0,change2=0
      for(let k=0;k<3;k++){
        edge2+=(p[3*x+k]-p[3*y+k])**2
        change2+=(normals[i+k]-normals[neighbor+k])**2
      }
      bend+=Math.sqrt(edge2*change2)
    }
  }
  for(const v of edges.values()) if(v!==0) throw Error('Open surface.')
  if(!(volume>0)) throw Error('Invalid mesh volume.')
  if(faces.count!==1) throw Error('This curve left separate shells. Try a finer grid or keep more volume.')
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

function checkSTLEdges(p) {
  const n=p.length/3
  const order=Uint32Array.from({length:n},(_,i)=>i)
  const compare=(a,b)=>p[3*a]-p[3*b] || p[3*a+1]-p[3*b+1] || p[3*a+2]-p[3*b+2]
  order.sort(compare)
  const id=new Uint32Array(n)
  let vertex=0
  for(let i=0;i<n;i++){
    if(i && compare(order[i-1],order[i])) vertex++
    id[order[i]]=vertex
  }
  const faces=components(n/3)
  const edges=new Float64Array(n)
  for(let i=0;i<n;i++){
    const a=id[i],b=id[i%3===2?i-2:i+1]
    if(a===b) throw Error('The STL has a collapsed triangle. Repair the mesh before importing.')
    edges[i]=2*(Math.min(a,b)*n+Math.max(a,b))+Number(a>b)
  }
  order.sort((a,b)=>edges[a]-edges[b])
  for(let i=0;i<n;i+=2) {
    const a=order[i],b=order[i+1]
    if(edges[a]%2 || edges[b]!==edges[a]+1)
      throw Error('The STL needs a closed surface. Check for holes, duplicate faces or reversed triangles.')
    faces.join(Math.floor(a/3),Math.floor(b/3))
  }
  if(faces.count===1) return null
  const ids=new Map()
  const shell=Uint32Array.from({length:n/3},(_,i)=>{
    const key=faces.root(i)
    if(!ids.has(key)) ids.set(key,ids.size)
    return ids.get(key)
  })
  return {shell,count:ids.size}
}

function readSTL(bytes) {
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
  if(!p.length || p.length%9) throw Error('Choose a binary or ASCII STL with complete triangles.')
  const min=[Infinity,Infinity,Infinity], max=min.map(x=>-x)
  for(let i=0;i<p.length;i++){
    const k=i%3
    min[k]=Math.min(min[k],p[i]); max[k]=Math.max(max[k],p[i])
  }
  const dims=max.map((v,i)=>v-min[i])
  if(!dims.every(v=>Number.isFinite(v)&&v>0)) throw Error('STL needs a finite 3D volume.')
  return {p,min,dims,shells:checkSTLEdges(p)}
}

function voxelize({p,min,dims,shells},resolution){
  const pitch=Math.max(...dims)/resolution
  const [nx,ny,nz]=dims.map(v=>Math.round(v/pitch))
  if(Math.min(nx,ny,nz)<3) throw Error('This part is too thin for the grid. Try more cells or a thicker solid.')
  if(nx*ny*nz>160000) throw Error('This grid has more than 160,000 cells. Choose a coarser grid.')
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
