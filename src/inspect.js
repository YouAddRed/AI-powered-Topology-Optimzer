// Run on the validated, indexed export surface. The same tree culls face pairs
// for self-intersection, short inward rays and optional opposing face spans.
function inspectExport({positions:p,indices:f},wall,spans=false,marks) {
  const count=f.length/3, order=new Uint32Array(count)
  const center=new Float64Array(f.length), normal=new Float64Array(f.length)
  const low=new Float64Array(f.length), high=new Float64Array(f.length)
  for(let i=0;i<f.length;i+=3) {
    order[i/3]=i
    const a=3*f[i],b=3*f[i+1],c=3*f[i+2]
    for(let d=0;d<3;d++) {
      const u=(d+1)%3,v=(d+2)%3
      normal[i+d]=(p[b+u]-p[a+u])*(p[c+v]-p[a+v])-(p[b+v]-p[a+v])*(p[c+u]-p[a+u])
      center[i+d]=(p[a+d]+p[b+d]+p[c+d])/3
      low[i+d]=Math.min(p[a+d],p[b+d],p[c+d])
      high[i+d]=Math.max(p[a+d],p[b+d],p[c+d])
    }
    const length=Math.hypot(normal[i],normal[i+1],normal[i+2])
    for(let d=0;d<3;d++) normal[i+d]/=length
  }

  function build(start,end) {
    const lo=[Infinity,Infinity,Infinity], hi=[-Infinity,-Infinity,-Infinity]
    for(let k=start;k<end;k++) {
      const i=order[k]
      for(let d=0;d<3;d++) {
        lo[d]=Math.min(lo[d],low[i+d])
        hi[d]=Math.max(hi[d],high[i+d])
      }
    }
    const node={lo,hi,start,end}
    if(end-start<=6) return node
    let axis=0
    for(let d=1;d<3;d++) if(hi[d]-lo[d]>hi[axis]-lo[axis]) axis=d
    const split=(lo[axis]+hi[axis])/2
    let mid=start
    for(let k=start;k<end;k++) {
      const i=order[k]
      if(center[i+axis]<split) {
        order[k]=order[mid]
        order[mid++]=i
      }
    }
    // Bound recursion even for long triangles or coincident centers.
    if(Math.min(mid-start,end-mid)<(end-start)/8) {
      order.subarray(start,end).sort((a,b)=>center[a+axis]-center[b+axis])
      mid=(start+end)>>>1
    }
    node.left=build(start,mid)
    node.right=build(mid,end)
    return node
  }
  const root=build(0,count)
  const epsilon=64*Number.EPSILON*Math.max(1,...root.hi.map((x,d)=>x-root.lo[d]))

  // Project relative to one vertex to preserve precision after translation.
  function separated(i,j,x,y,z) {
    const a=3*f[i]
    let minA=0,maxA=0,minB=Infinity,maxB=-Infinity
    for(let k=0;k<3;k++) {
      const b=3*f[i+k],c=3*f[j+k]
      const u=(p[b]-p[a])*x+(p[b+1]-p[a+1])*y+(p[b+2]-p[a+2])*z
      const v=(p[c]-p[a])*x+(p[c+1]-p[a+1])*y+(p[c+2]-p[a+2])*z
      minA=Math.min(minA,u)
      maxA=Math.max(maxA,u)
      minB=Math.min(minB,v)
      maxB=Math.max(maxB,v)
    }
    const tolerance=epsilon*(Math.abs(x)+Math.abs(y)+Math.abs(z))
    return maxA+tolerance<minB || maxB+tolerance<minA
  }

  function intersects(i,j) {
    for(let d=0;d<3;d++) {
      if(high[i+d]<low[j+d] || high[j+d]<low[i+d]) return false
      if(f[i+d]===f[j] || f[i+d]===f[j+1] || f[i+d]===f[j+2]) return false
    }
    // Separating axes are the face normals and all pairs of crossed edges.
    // Coplanar pairs also need the in-plane perpendicular to each edge.
    const x=normal[i],y=normal[i+1],z=normal[i+2]
    if(separated(i,j,x,y,z) || separated(i,j,normal[j],normal[j+1],normal[j+2])) return false
    const parallel=Math.abs(x*normal[j]+y*normal[j+1]+z*normal[j+2])>1-1e-10
    for(let k=0;k<3;k++) {
      const a=3*f[i+k],b=3*f[i+(k+1)%3]
      const u=p[b]-p[a],v=p[b+1]-p[a+1],w=p[b+2]-p[a+2]
      if(parallel && separated(i,j,v*z-w*y,w*x-u*z,u*y-v*x)) return false
      for(let l=0;l<3;l++) {
        const c=3*f[j+l],d=3*f[j+(l+1)%3]
        const r=p[d]-p[c],s=p[d+1]-p[c+1],t=p[d+2]-p[c+2]
        if(parallel && !k && separated(i,j,s*z-t*y,t*x-r*z,r*y-s*x)) return false
        if(separated(i,j,v*t-w*s,w*r-u*t,u*s-v*r)) return false
      }
    }
    return true
  }

  const report=spans===true ? {pairs:0,thin:0,minimum:null,faces:[]} : null
  // Allow for coordinate quantization when a rotated mesh is stored in Float32.
  const scale=Math.max(...root.hi,...root.lo.map(x=>-x))
  const tolerance=Math.max(epsilon,scale*(p.BYTES_PER_ELEMENT===4 ? 2**-23 : Number.EPSILON))
  const reach=report ? wall+tolerance : 0
  // A triangle clipped by three half-planes has at most six vertices.
  const polygon=report && new Float64Array(18), scratch=report && new Float64Array(18)

  function checkSpan(i,j) {
    const nx=normal[j],ny=normal[j+1],nz=normal[j+2]
    const dot=nx*normal[i]+ny*normal[i+1]+nz*normal[i+2]
    if(dot>-.9) return
    let distance2=0
    for(let d=0;d<3;d++) {
      const gap=Math.max(0,low[i+d]-high[j+d],low[j+d]-high[i+d])
      distance2+=gap*gap
    }
    if(distance2>reach*reach) return

    // The bisector points into i and out of j. Clip i in 3D against the
    // sides of j extruded along that direction. Work relative to j's origin.
    const dx=nx-normal[i],dy=ny-normal[i+1],dz=nz-normal[i+2],o=3*f[j]
    let input=polygon,output=scratch,size=9
    for(let k=0;k<3;k++) {
      const a=3*f[i+k]
      for(let d=0;d<3;d++) input[3*k+d]=p[a+d]-p[o+d]
    }
    for(let k=0;k<3;k++) {
      const a=3*f[j+k],b=3*f[j+(k+1)%3]
      const ex=p[b]-p[a],ey=p[b+1]-p[a+1],ez=p[b+2]-p[a+2]
      const x=dy*ez-dz*ey,y=dz*ex-dx*ez,z=dx*ey-dy*ex
      const offset=x*(p[a]-p[o])+y*(p[a+1]-p[o+1])+z*(p[a+2]-p[o+2])
      let r=size-3,u=x*input[r]+y*input[r+1]+z*input[r+2]-offset,n=0
      for(let s=0;s<size;s+=3) {
        const v=x*input[s]+y*input[s+1]+z*input[s+2]-offset
        if((u<0 && v>0) || (u>0 && v<0)) {
          const t=u/(u-v)
          for(let d=0;d<3;d++) output[n++]=input[r+d]+t*(input[s+d]-input[r+d])
        }
        if(v>=0) for(let d=0;d<3;d++) output[n++]=input[s+d]
        r=s
        u=v
      }
      if(n<9) return
      const swap=input
      input=output
      output=swap
      size=n
    }

    // Signed separation is affine over the overlap, so its extrema occur at
    // polygon vertices. Divide normal distances by cos(half the tilt).
    let lo=Infinity,hi=-Infinity,area=0,radius2=0
    for(let s=0;s<size;s+=3) {
      const h=-(nx*input[s]+ny*input[s+1]+nz*input[s+2])
      lo=Math.min(lo,h)
      hi=Math.max(hi,h)
      const x=input[s]-input[0],y=input[s+1]-input[1],z=input[s+2]-input[2]
      radius2=Math.max(radius2,x*x+y*y+z*z)
      if(s>=6) {
        const u=input[s-3]-input[0],v=input[s-2]-input[1],w=input[s-1]-input[2]
        area+=(v*z-w*y)*normal[i]+(w*x-u*z)*normal[i+1]+(u*y-v*x)*normal[i+2]
      }
    }
    // Ignore boundary-only projections and outward gaps. A wedge sharing an
    // edge has positive interior depth even though its minimum is zero.
    if(hi<=epsilon || area<=tolerance*Math.sqrt(radius2)) return
    const distance=lo<=epsilon ? 0 : lo*Math.sqrt(2/(1-dot))
    if(distance>reach) return
    // Count close inward pairs once. Any intervening surface would make
    // the first solid chord even shorter, so no visibility ray is needed.
    report.pairs++
    if(distance>=wall-tolerance) return
    report.thin++
    if(marks) marks[i/3]=marks[j/3]=3
    if(report.minimum===null || distance<report.minimum) {
      report.minimum=distance
      report.faces[0]=i/3
      report.faces[1]=j/3
    }
  }

  function check(i,node) {
    for(let d=0;d<3;d++) if(high[i+d]+reach<node.lo[d] || low[i+d]-reach>node.hi[d]) return
    if(node.left) {
      check(i,node.left)
      check(i,node.right)
    } else for(let k=node.start;k<node.end;k++) {
      const j=order[k]
      if(i>=j) continue
      if(intersects(i,j))
        throw Error('The export surface has a self-intersection between faces '+(i/3+1)+' and '+(j/3+1)+'.')
      if(report) checkSpan(i,j)
    }
  }

  // Use the first exit, including oblique hits that block a ray from
  // continuing across a gap to a different wall.
  let nearest,alignment,exitFace
  function intersectRayTriangle(i,j) {
    if(i===j) return
    const x=-normal[i],y=-normal[i+1],z=-normal[i+2]
    const cosine=x*normal[j]+y*normal[j+1]+z*normal[j+2]
    if(cosine<=1e-12) return
    const a=3*f[j],b=3*f[j+1],c=3*f[j+2]
    const bx=p[b]-p[a],by=p[b+1]-p[a+1],bz=p[b+2]-p[a+2]
    const cx=p[c]-p[a],cy=p[c+1]-p[a+1],cz=p[c+2]-p[a+2]
    const hx=y*cz-z*cy,hy=z*cx-x*cz,hz=x*cy-y*cx
    const det=bx*hx+by*hy+bz*hz
    if(!det) return
    const sx=center[i]-p[a],sy=center[i+1]-p[a+1],sz=center[i+2]-p[a+2]
    const u=(sx*hx+sy*hy+sz*hz)/det
    if(u < -1e-9 || u > 1+1e-9) return
    const qx=sy*bz-sz*by,qy=sz*bx-sx*bz,qz=sx*by-sy*bx
    const v=(x*qx+y*qy+z*qz)/det
    if(v < -1e-9 || u+v > 1+1e-9) return
    const distance=(cx*qx+cy*qy+cz*qz)/det
    if(distance>epsilon && distance<=nearest+epsilon) {
      if(distance<nearest-epsilon || cosine>alignment) exitFace=j/3
      alignment=distance<nearest-epsilon ? cosine : Math.max(alignment,cosine)
      nearest=Math.min(nearest,distance)
    }
  }

  function probe(i,node) {
    let from=0,to=nearest+epsilon
    for(let d=0;d<3;d++) {
      const origin=center[i+d],dir=-normal[i+d]
      const a=node.lo[d]-epsilon-origin,b=node.hi[d]+epsilon-origin
      if(!dir) {
        if(a>0 || b<0) return
      } else {
        from=Math.max(from,(dir>0?a:b)/dir)
        to=Math.min(to,(dir>0?b:a)/dir)
        if(from>to) return
      }
    }
    if(node.left) {
      probe(i,node.left)
      probe(i,node.right)
    } else for(let k=node.start;k<node.end;k++) intersectRayTriangle(i,order[k])
  }

  let thin=0,minimum=Infinity
  for(let i=0;i<f.length;i+=3) {
    check(i,root)
    nearest=wall
    alignment=0
    probe(i,root)
    if(alignment>=.9 && nearest<wall*(1-1e-6)) {
      thin++
      if(marks) marks[i/3]=marks[exitFace]=3
      minimum=Math.min(minimum,nearest)
    }
  }
  const result={probes:count,thin,minimum:thin ? minimum : null}
  if(report) result.spans=report
  return result
}
