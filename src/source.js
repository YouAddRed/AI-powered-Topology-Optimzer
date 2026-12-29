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
  return {a,b,c,offsets,normal,axis,face}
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
