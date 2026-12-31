'use strict'

module.exports=function meshPriority(model,grid,sizes,split,score,layers) {
  const {nx,ny,nz}=model,n=nx*ny*nz,{fill}=grid
  const dims=[2*nx,2*ny,2*nz],stride=[1,2*nx,4*nx*ny]
  const parent=new Uint32Array(fill.length)
  const feature=new Uint8Array(n),faces=new Uint8Array(n)
  for(let i=0;i<fill.length;i++) if(fill[i])
    parent[i]=Math.floor(i/2)%nx+nx*(Math.floor(i/(4*nx))%ny)+
      nx*ny*Math.floor(i/(8*nx*ny))

  function markInsideCorner(i,p,q,r) {
    if(!!fill[i]+!!fill[p]+!!fill[q]+!!fill[r]!==3) return
    if(!fill[i]) feature[parent[r]]=1
    else if(!fill[p]) feature[parent[q]]=1
    else if(!fill[q]) feature[parent[p]]=1
    else feature[parent[i]]=1
  }

  const thickness=new Uint8Array(n)
  for(let a=0;a<3;a++) {
    const b=(a+1)%3,c=(a+2)%3,u=stride[a],v=stride[b]
    thickness.fill(5)
    let widest=0
    for(let z=0;z<dims[c];z++) for(let y=0;y<dims[b];y++) {
      const start=z*stride[c]+y*v
      let last=-1,run=0
      for(let x=0,i=start;x<dims[a];x++,i+=u) {
        if(x && y) markInsideCorner(i,i-u,i-v,i-u-v)
        if(!fill[i]) continue
        if(!x || !fill[i-u]) {
          if(last>=0) feature[parent[last]]=feature[parent[i]]=1
          run=x
        } else if(x%2===0) {
          faces[parent[i-u]]|=1<<a
        }
        if(x+1===dims[a] || !fill[i+u]) {
          last=i
          const width=x-run+1
          widest=Math.max(widest,width)
          if(width<=4) for(let j=i;j>=start+run*u;j-=u)
            thickness[parent[j]]=Math.min(thickness[parent[j]],width)
        }
      }
    }
    for(let i=0;i<n;i++) if(thickness[i]<=4 && thickness[i]<widest) feature[i]=1
  }

  const step=[1,nx,nx*ny]
  let priority=new Float64Array(score)
  for(let layer=0;layer<layers;layer++) {
    const next=priority.slice()
    for(let i=0;i<n;i++) if(faces[i]) for(let a=0;a<3;a++) if(faces[i]&(1<<a)) {
      const j=i+step[a]
      next[i]=Math.max(next[i],.35*priority[j])
      next[j]=Math.max(next[j],.35*priority[i])
    }
    priority=next
  }
  for(let i=0;i<n;i++) priority[i]=split[i] || sizes[i]<2 ? 0 :
    priority[i]*(feature[i]?1.5:1)/(sizes[i]-1)
  return priority
}
