'use strict'

// A surface net has one vertex per cut cube. The three edges at its low corner own the adjacent quads.
function surfaceNet(sx,sy,sz,pitch,offset) {
  const plane=sx*sy,n=plane*sz
  const steps=[1,sx,plane], corners=[0,1,sx,sx+1,plane,plane+1,plane+sx,plane+sx+1]
  const vertices=new Float32Array(n*3),faces=new Uint32Array(n*18),ids=new Uint32Array(n)
  const edges=[]
  for(let a=0;a<8;a++) for(const bit of [1,2,4]) if(!(a&bit)) edges.push(a,a+bit)
  const g=new Float32Array(n)
  return (left,right,t)=>{
    for(let i=0;i<n;i++) g[i]=left[i]+t*(right[i]-left[i])
    let nv=0,nf=0
    for(let z=0;z<sz-1;z++) for(let y=0;y<sy-1;y++) for(let x=0;x<sx-1;x++){
      const i=x+sx*y+plane*z
      let mask=0
      for(let k=0;k<8;k++) if(g[i+corners[k]]>0) mask|=1<<k
      if(mask===0 || mask===255) continue
      let dx=0,dy=0,dz=0,count=0
      for(let e=0;e<edges.length;e+=2){
        const a=edges[e],b=edges[e+1]
        if(!(((mask>>a)^(mask>>b))&1)) continue
        const v=g[i+corners[a]],f=v/(v-g[i+corners[b]])
        dx+=(a&1)+(b-a===1?f:0)
        dy+=((a>>1)&1)+(b-a===2?f:0)
        dz+=(a>>2)+(b-a===4?f:0)
        count++
      }
      vertices[nv*3]=(x+dx/count+offset)*pitch
      vertices[nv*3+1]=(y+dy/count+offset)*pitch
      vertices[nv*3+2]=(z+dz/count+offset)*pitch
      ids[i]=nv
      for(let axis=0;axis<3;axis++){
        if(!((mask^(mask>>(1<<axis)))&1)) continue
        const b=steps[(axis+(mask&1?1:2))%3],c=steps[(axis+(mask&1?2:1))%3]
        faces[nf++]=nv;faces[nf++]=ids[i-b];faces[nf++]=ids[i-b-c]
        faces[nf++]=nv;faces[nf++]=ids[i-b-c];faces[nf++]=ids[i-c]
      }
      nv++
    }
    return {positions:vertices.subarray(0,nv*3),indices:faces.subarray(0,nf),transient:true}
  }
}

function replayGeometry(m,result) {
  const {nx,ny,nz,pitch,active}=m, frames=result.frames
  const end=result.rib?.expand ? ribDomain(m,result.density) : m
  const fine=active.length<=20000
  const [sx,sy,sz]=[nx,ny,nz].map(n=>fine?2*n+1:n+2)
  const bounds=fine && contourBounds(m)
  const build=surfaceNet(sx,sy,sz,fine?pitch/2:pitch,fine?0:-.5)
  const cache=new Map()
  function sample(k){
    if(cache.has(k)) return cache.get(k)
    const frame=frames[k]
    const rho=frame ? Float32Array.from(frame.values,v=>v/255) : result.density
    const phase=k/(frames.length-1)
    const level=frame ? .008+(.42-.008)*Math.min(1,phase*1.35) : result.level
    const g=new Float32Array(sx*sy*sz)
    if(fine) contourLevel(interpolate(m,rho,result.curve),frame || end===m ? bounds : contourBounds(end),level,g)
    else {
      g.fill(-.5)
      const occupied=frame ? active : end.active
      for(let i=0;i<rho.length;i++) if(occupied[i]){
        const j=1+i%nx+sx*(1+Math.floor(i/nx)%ny+sy*(1+Math.floor(i/nx/ny)))
        g[j]=m.keep[i] ? .5 : rho[i]-level
      }
    }
    cache.set(k,g)
    return g
  }
  return progress=>{
    const last=frames.length-1
    const u=progress<.8 ? progress/.8*last : last+(progress-.8)/.2
    const k=Math.min(last,Math.floor(u)),t=u-k
    for(const j of cache.keys()) if(j!==k && j!==k+1) cache.delete(j)
    const iter=k===last ? null : Math.round(frames[k].iter+t*(frames[k+1].iter-frames[k].iter))
    return {mesh:build(sample(k),sample(k+1),t),iter}
  }
}
