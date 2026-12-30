'use strict'

// Axis and sign of the part direction that points up from the build plate.
const buildAxes={'+Z':[2,1],'-Z':[2,-1],'+Y':[1,1],'-Y':[1,-1],'+X':[0,1],'-X':[0,-1]}

// Langelaar (2017), equations 1–2, doi:10.1007/s00158-016-1522-2.
// Store the previous-layer neighbors in bed-to-top order for repeated OC trials.
function layerFilter(m,{direction,angle}) {
  const [k,sign]=buildAxes[direction],u=(k+1)%3,v=(k+2)%3
  const size=[m.nx,m.ny,m.nz],stride=[1,m.nx,m.nx*m.ny]
  const reach=Math.tan(angle*Math.PI/180),range=Math.floor(reach+1e-9)
  const offsets=[]
  for(let j=-range;j<=range;j++) for(let i=-range;i<=range;i++)
    if(i*i+j*j<=reach*reach+1e-9) offsets.push([i,j,i*stride[u]+j*stride[v]-sign*stride[k]])
  const n=m.active.length, cells=new Int32Array(n), rows=new Int32Array(n+1), below=new Int32Array(n*offsets.length)
  let count=0,t=0,started=false
  for(let level=0;level<size[k];level++){
    const z=sign>0?level:size[k]-1-level
    let occupied=false
    for(let y=0;y<size[v];y++) for(let x=0;x<size[u];x++){
      const cell=z*stride[k]+x*stride[u]+y*stride[v]
      if(!m.active[cell]) continue
      occupied=true
      if(!started || m.keep[cell]) continue
      cells[count]=cell
      for(const [i,j,shift] of offsets){
        if(x+i<0 || x+i>=size[u] || y+j<0 || y+j>=size[v]) continue
        if(m.active[cell+shift]) below[t++]=cell+shift
      }
      rows[++count]=t
    }
    started ||= occupied
  }
  function support(printed,row) {
    let max=0
    for(let j=rows[row];j<rows[row+1];j++) max=Math.max(max,printed[below[j]])
    return max
  }
  function project(density,printed=density.slice(),partial=false) {
    for(let i=0;i<n;i++) printed[i]=!m.active[i]?0:m.keep[i]?1:density[i]
    for(let r=0;r<count;r++){
      const i=cells[r], limit=support(printed,r)
      if(printed[i]>limit) printed[i]=partial ? printed[i]-.3*(printed[i]-limit) : limit
    }
    return printed
  }
  // Exact min/max. At ties split the adjoint equally between the active branches.
  function backward(density,printed,gradient) {
    for(let r=count-1;r>=0;r--){
      const i=cells[r], limit=support(printed,r)
      if(density[i]<limit) continue
      const passed=gradient[i]*(density[i]===limit ? .5 : 1)
      gradient[i]-=passed
      let ties=0
      for(let j=rows[r];j<rows[r+1];j++) if(printed[below[j]]===limit) ties++
      for(let j=rows[r];j<rows[r+1];j++) if(printed[below[j]]===limit) gradient[below[j]]+=passed/ties
    }
    for(let i=0;i<n;i++) if(!m.active[i] || m.keep[i]) gradient[i]=0
    return gradient
  }
  return {axis:k,project,backward}
}

function buildBounds(p){
  const min=[Infinity,Infinity,Infinity],max=min.map(x=>-x)
  for(let i=0;i<p.length;i++){
    const k=i%3
    min[k]=Math.min(min[k],p[i])
    max[k]=Math.max(max[k],p[i])
  }
  return {min,max}
}

function bedMesh({positions:p,indices},direction,tiltX=0,tiltY=0){
  const [z,s]=buildAxes[direction],x=(z+1)%3,y=(z+2)%3
  const {min,max}=buildBounds(p),base=s>0?min:max
  const positions=new Float32Array(p.length)
  if(!tiltX && !tiltY) for(let i=0;i<p.length;i+=3){
    positions[i]=p[i+x]-min[x]
    positions[i+1]=s*p[i+y]-s*base[y]
    positions[i+2]=s*p[i+z]-s*base[z]
  }
  else {
    // Apply right-handed rotations around the bed's X axis and then its Y axis.
    // Round only after shifting to the bed so small facets keep their depth.
    const a=tiltX*Math.PI/180,b=tiltY*Math.PI/180
    const cx=Math.cos(a),sx=Math.sin(a),cy=Math.cos(b),sy=Math.sin(b)
    const rotated=new Float64Array(p.length)
    for(let i=0;i<p.length;i+=3){
      const u=p[i+x]-min[x],v=s*(p[i+y]-base[y]),w=s*(p[i+z]-base[z])
      const h=sx*v+cx*w
      rotated[i]=cy*u+sy*h
      rotated[i+1]=cx*v-sx*w
      rotated[i+2]=cy*h-sy*u
    }
    const offset=buildBounds(rotated).min
    for(let i=0;i<p.length;i++) positions[i]=rotated[i]-offset[i%3]
  }
  return {positions,indices}
}

// On a bed-aligned mesh, a group of vertices born in the same layer needs a path
// down to an earlier layer. This catches separate starts even if they join later.
function layerStarts({positions,indices},height,marks) {
  if(!(height>0 && Number.isFinite(height))) throw Error('Enter a positive layer height.')
  const count=positions.length/3, groups=components(count)
  const layer=Float64Array.from({length:count},(_,i)=>Math.floor(positions[3*i+2]/height+1e-6))
  const below=new Uint8Array(count)
  for(let i=0;i<indices.length;i++) {
    const a=indices[i],b=indices[i%3===2?i-2:i+1]
    if(layer[a]===layer[b]) groups.join(a,b)
    else below[layer[a]>layer[b]?a:b]=1
  }
  for(let i=0;i<count;i++) if(below[i]) below[groups.root(i)]=1
  const starts=[]
  for(let i=0;i<count;i++) if(layer[i] && i===groups.root(i) && !below[i]) starts.push(layer[i]+1)
  if(marks && starts.length) for(let i=0;i<indices.length;i++){
    const v=indices[i]
    if(layer[v] && !below[groups.root(v)]) marks[Math.floor(i/3)]=4
  }
  return {layerHeightMM:height,starts:starts.sort((a,b)=>a-b)}
}

function bedPlane({min,max},direction){
  const [k,s]=buildAxes[direction]
  const limit=(s>0?min[k]:-max[k])+(max[k]-min[k])*1e-7
  return {direction,k,s,limit}
}

// Even separated feet support the whole convex hull of their contact points.
function footprint(p,{k,s,limit},center){
  const x=(k+1)%3,y=(k+2)%3,points=[]
  for(let i=0;i<p.length;i+=3) if(s*p[i+k]<=limit)
    points.push([p[i+x],p[i+y]])
  points.sort((a,b)=>a[0]-b[0] || a[1]-b[1])
  function half(){
    const chain=[]
    for(const c of points){
      while(chain.length>=2){
        const a=chain[chain.length-2],b=chain[chain.length-1]
        if((b[0]-a[0])*(c[1]-a[1])>(b[1]-a[1])*(c[0]-a[0])) break
        chain.pop()
      }
      chain.push(c)
    }
    chain.pop()
    return chain
  }
  const lower=half()
  points.reverse()
  const hull=points.length===1?points:lower.concat(half())
  return {hull,point:[center[x],center[y]]}
}

function buildMargin({hull,point}){
  if(hull.length<3) return null
  let inside=true,distance=Infinity,span=0
  for(let i=0;i<hull.length;i++){
    const a=hull[i],b=hull[(i+1)%hull.length]
    const u=a[0]-point[0],v=a[1]-point[1],dx=b[0]-a[0],dy=b[1]-a[1]
    span=Math.max(span,Math.abs(u),Math.abs(v))
    if(u*dy<v*dx) inside=false
    const t=clamp(-(u*dx+v*dy)/(dx*dx+dy*dy),0,1)
    distance=Math.min(distance,Math.hypot(u+t*dx,v+t*dy))
  }
  return distance<=span*1e-12?0:inside?distance:-distance
}

function scanBuild({positions:p,indices:f},angle,view){
  const bounds=buildBounds(p),origin=bounds.min.map((v,k)=>(v+bounds.max[k])/2)
  const planes=(view?[view]:Object.keys(buildAxes)).map(direction=>({
    ...bedPlane(bounds,direction),contact:0,overhang:0
  }))
  const faces=view && new Uint8Array(f.length/3)
  // Float32 rounding when moving to the bed can tilt a threshold face by a few thousandths of a degree.
  const slope=Math.sin((Number(angle)+.01)*Math.PI/180),n=[0,0,0],moment=[0,0,0]
  let volume=0,area=0
  for(let i=0;i<f.length;i+=3){
    const a=f[i]*3,b=f[i+1]*3,c=f[i+2]*3
    let norm=0,v=0
    for(let j=0;j<3;j++){
      const u=(j+1)%3,w=(j+2)%3
      n[j]=(p[b+u]-p[a+u])*(p[c+w]-p[a+w])-(p[b+w]-p[a+w])*(p[c+u]-p[a+u])
      norm+=n[j]*n[j]
      v+=(p[a+j]-origin[j])*n[j]
    }
    const length=Math.sqrt(norm)
    if(!faces){
      // Six times the signed tetrahedron volume. The fourth vertex is the local origin.
      volume+=v
      area+=length/2
      for(let j=0;j<3;j++) moment[j]+=v*((p[a+j]-origin[j])+(p[b+j]-origin[j])+(p[c+j]-origin[j]))
    }
    for(const plane of planes){
      const {k,s,limit}=plane
      if(s*n[k]>=0) continue
      if(s*p[a+k]<=limit && s*p[b+k]<=limit && s*p[c+k]<=limit){
        plane.contact+=Math.abs(n[k])/2
        if(faces) faces[i/3]=2
      } else if(-s*n[k]>slope*length){
        plane.overhang+=length/2
        if(faces) faces[i/3]=1
      }
    }
  }
  if(faces) return faces
  const center=origin.map((v,k)=>v+moment[k]/(4*volume))
  const options=planes.map(plane=>({
    direction:plane.direction,margin:buildMargin(footprint(p,plane,center)),contact:plane.contact,overhang:plane.overhang,area
  }))
  return {center,options}
}

function buildFaces(mesh,direction,angle=45){
  return scanBuild(mesh,angle,direction)
}

function printCandidates(options){
  const balanced=options.filter(o=>o.margin>0)
  const candidates=balanced.length ? balanced : options
  // Reject slivers below a tenth of the best available first-layer contact.
  const minimum=Math.max(...candidates.map(o=>o.contact))*.1
  return candidates.filter(o=>o.contact>=minimum).sort((a,b)=>
    a.overhang-b.overhang || b.contact-a.contact || b.margin-a.margin)
}

function buildCheck(mesh,{direction='Auto',angle=45}={}){
  const {center,options}=scanBuild(mesh,angle)
  const upright=options[0]
  const print=direction==='Auto' ? printCandidates(options)[0] : options.find(o=>o.direction===direction)
  return {center,upright,print,options}
}

// Sample solid spans between opposing faces. Short grazes across corners are not walls.
function wallCheck({positions:p,indices:f},wall,marks) {
  const {min:lo,max:hi}=buildBounds(p)
  const size=hi.map((x,k)=>x-lo[k])
  // Cap the grid at 192 samples across. Finer details need a slicer check.
  const spacing=Math.max(wall/2,Math.max(...size)/192)
  const normals=new Float32Array(f.length)
  for(let i=0;i<f.length;i+=3) {
    const a=3*f[i],b=3*f[i+1],c=3*f[i+2]
    for(let d=0;d<3;d++) {
      const u=(d+1)%3,v=(d+2)%3
      normals[i+d]=(p[b+u]-p[a+u])*(p[c+v]-p[a+v])-(p[b+v]-p[a+v])*(p[c+u]-p[a+u])
    }
  }
  const ox=.500013,oy=.500017
  let minimum=Infinity, tested=0,thin=0
  for(let d=0;d<3;d++) {
    const u=(d+1)%3,v=(d+2)%3
    const w=Math.ceil(size[u]/spacing),h=Math.ceil(size[v]/spacing)
    const sx=size[u]/w,sy=size[v]/h
    const rows=new Array(w*h)
    for(let i=0;i<f.length;i+=3) {
      const a=3*f[i],b=3*f[i+1],c=3*f[i+2]
      const x=(p[a+u]-lo[u])/sx,y=(p[a+v]-lo[v])/sy
      const bx=(p[b+u]-p[a+u])/sx,by=(p[b+v]-p[a+v])/sy
      const cx=(p[c+u]-p[a+u])/sx,cy=(p[c+v]-p[a+v])/sy
      const det=bx*cy-cx*by
      if(!det) continue
      const x0=Math.max(0,Math.ceil(x+Math.min(0,bx,cx)-ox))
      const x1=Math.min(w-1,Math.floor(x+Math.max(0,bx,cx)-ox))
      const y0=Math.max(0,Math.ceil(y+Math.min(0,by,cy)-oy))
      const y1=Math.min(h-1,Math.floor(y+Math.max(0,by,cy)-oy))
      for(let j=y0;j<=y1;j++) for(let k=x0;k<=x1;k++) {
        const dx=k+ox-x,dy=j+oy-y
        const r=(dx*cy-dy*cx)/det,s=(bx*dy-by*dx)/det
        if(r<0 || s<0 || r+s>1) continue
        const t=p[a+d]+r*(p[b+d]-p[a+d])+s*(p[c+d]-p[a+d])
        const hits=rows[j*w+k]??=[]
        hits.push({t,i})
      }
    }
    for(const hits of rows) {
      if(!hits || hits.length%2) continue
      hits.sort((a,b)=>a.t-b.t)
      for(let j=0;j<hits.length;j+=2) {
        const a=hits[j].i,b=hits[j+1].i
        const span=hits[j+1].t-hits[j].t
        if(span<=0 || normals[a+d]>=0 || normals[b+d]<=0) continue
        let product=0,na=0,nb=0
        for(let k=0;k<3;k++){
          product+=normals[a+k]*normals[b+k]
          na+=normals[a+k]**2
          nb+=normals[b+k]**2
        }
        const cosine=product/Math.sqrt(na*nb)
        if(cosine>-.9) continue
        tested++
        // On concentric walls the two projections sum to thickness times (1 - cosine).
        const thickness=span*(normals[b+d]/Math.sqrt(nb)-normals[a+d]/Math.sqrt(na))/(1-cosine)
        minimum=Math.min(minimum,thickness)
        if(thickness>=wall*(1-1e-6)) continue
        thin++
        if(marks) marks[a/3]=marks[b/3]=3
      }
    }
  }
  return {wall,spacing,minimum:tested?minimum:null,tested,thin}
}
