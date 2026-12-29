'use strict'

async function clipToSource(mesh,{p,min,shells}){
  const {Mesh,Mesh64,Manifold}=await loadManifold()
  const xyz=Float64Array.from(p,(v,i)=>v-min[i%3])
  const indices=Uint32Array.from({length:p.length/3},(_,i)=>i)
  // voxelize accepts either winding. In a single solid the largest shell
  // encloses the cavities, whose faces must point into the void.
  const volumes=new Float64Array(shells?.count || 1)
  for(let i=0;i<xyz.length;i+=9){
    const [a,b,c,d,e,f,g,h,j]=xyz.subarray(i,i+9)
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

  const source=new Mesh64({numProp:3,vertProperties:xyz,triVerts:indices}).merge()
  const design=new Mesh({numProp:3,vertProperties:mesh.positions,triVerts:mesh.indices})
  let body,part,cut,rounded,clean
  try {
    body=new Manifold(source)
    part=new Manifold(design)
    cut=part.intersect(body)
    const status=cut.status()
    if(status!=='NoError') throw Error('STL intersection failed ('+status+').')
    if(cut.isEmpty()) throw Error('The design and source STL have no common volume.')
    rounded=new Manifold(cut.getMesh())
    clean=rounded.removeDegenerates()
    const clipped=clipMesh32(clean.getMesh())
    validateMesh(clipped)
    return clipped
  } finally {
    clean?.delete()
    rounded?.delete()
    cut?.delete()
    part?.delete()
    body?.delete()
  }
}

// STL rounds to float32. Collapse only edges with identical endpoints after
// rounding, then let validateMesh reject any remaining topology problems.
function clipMesh32({vertProperties:p,triVerts:f}){
  const vertices=components(p.length/3)
  for(let i=0;i<f.length;i++){
    const a=f[i],b=f[i%3===2?i-2:i+1]
    if(p[3*a]===p[3*b] && p[3*a+1]===p[3*b+1] && p[3*a+2]===p[3*b+2])
      vertices.join(a,b)
  }
  if(vertices.count===p.length/3) return {positions:p,indices:f}
  let n=0
  for(let i=0;i<f.length;i+=3){
    const a=vertices.root(f[i]),b=vertices.root(f[i+1]),c=vertices.root(f[i+2])
    if(a===b || b===c || c===a) continue
    f[n++]=a
    f[n++]=b
    f[n++]=c
  }
  return {positions:p,indices:f.slice(0,n)}
}
