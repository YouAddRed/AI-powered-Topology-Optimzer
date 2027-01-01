'use strict'

function addBacking({Manifold,Mesh64},mesh,{triangles,normal,depthMM},joints,solids){
  const positions=[],indices=[],vertices=new Map(),edges=new Map()
  const inward=p=>p.map((v,k)=>v-normal[k]*depthMM)
  function vertex(p){
    const key=p.join(',')
    if(!vertices.has(key)){
      vertices.set(key,positions.length/3)
      positions.push(...p,...inward(p))
    }
    return vertices.get(key)
  }
  function edge(a,b,c){
    const key=sourceEdge(a,b)
    if(!edges.delete(key)) edges.set(key,{a,b,c})
  }
  for(const id of triangles){
    const {a,b,c}=sourceTriangle(mesh,id)
    const i=vertex(a),j=vertex(b),k=vertex(c)
    indices.push(i,j,k,i+1,k+1,j+1)
    edge(a,b,c)
    edge(b,c,a)
    edge(c,a,b)
  }
  for(const [key,{a,b,c}] of edges){
    const i=vertex(a),j=vertex(b)
    indices.push(j,i,i+1,j,i+1,j+1)
    const other=joints.get(key)
    if(!other) joints.set(key,{a,normal,inward})
    else if(planeGap(other,c)>0)
      solids.push(Manifold.hull([a,b,inward(a),inward(b),other.inward(a),other.inward(b)].map(p=>[...p])))
  }
  solids.push(new Manifold(new Mesh64({
    numProp:3,vertProperties:new Float64Array(positions),triVerts:new Uint32Array(indices)
  })))
}

function checkInterface(CrossSection,mesh,output,{triangle,triangles,areaMM2},tolerance){
  const seed=sourceTriangle(mesh,triangle)
  const {axis,normal}=seed
  const i=(axis+1)%3,j=(axis+2)%3
  const project=({a,b,c})=>[a,b,c].map(v=>[v[i],v[j]])
  const expected=triangles.map(id=>project(sourceTriangle(mesh,id)))
  const actual=[]
  for(const id of trianglesOnPlane(output,seed,tolerance)){
    const tri=sourceTriangle(output,id)
    if(tri.normal[axis]*normal[axis]>0) actual.push(project(tri))
  }
  let target,contact,overlap
  try {
    target=CrossSection.nonZero(expected)
    contact=CrossSection.nonZero(actual)
    overlap=target.intersect(contact)
    const keptMM2=overlap.area()/Math.abs(normal[axis])
    if(!(Math.abs(keptMM2-areaMM2)<=areaMM2*1e-6))
      throw Error('A mating face lost contact area. Check the source STL and backing depth.')
    return keptMM2
  } finally {
    overlap?.delete()
    contact?.delete()
    target?.delete()
  }
}

async function clipToSource(mesh,stl,plan){
  const lib=await loadManifold()
  const {Mesh,Mesh64,Manifold}=lib
  const original=sourceSTL(stl)
  const {positions:xyz,indices}=original
  const source=new Mesh64({numProp:3,vertProperties:xyz,triVerts:indices}).merge()
  const design=new Mesh({numProp:3,vertProperties:mesh.positions,triVerts:mesh.indices})
  const backing=[]
  let body,part,combined,cut,rounded,clean
  try {
    body=new Manifold(source)
    part=new Manifold(design)
    if(plan?.patches.length){
      const joints=new Map()
      for(const patch of plan.patches) for(const face of patch.facets ?? [patch])
        addBacking(lib,original,{...face,depthMM:patch.depthMM},joints,backing)
      combined=Manifold.union([part,...backing])
    }
    cut=(combined || part).intersect(body)
    const status=cut.status()
    if(status!=='NoError') throw Error('STL intersection failed ('+status+').')
    if(cut.isEmpty()) throw Error('The design and source STL have no common volume.')
    rounded=new Manifold(cut.getMesh())
    clean=rounded.removeDegenerates()
    const clipped=clipMesh32(clean.getMesh())
    validateMesh(clipped)
    if(combined){
      const tolerance=xyz.reduce((s,v)=>Math.max(s,v),0)*2e-7
      clipped.interfaces=plan.patches.map(p=>{
        let keptMM2=0
        for(const face of p.facets ?? [p])
          keptMM2+=checkInterface(lib.CrossSection,original,clipped,face,tolerance)
        return {areaMM2:p.areaMM2,keptMM2,depthMM:p.depthMM}
      })
    }
    return clipped
  } finally {
    clean?.delete()
    rounded?.delete()
    cut?.delete()
    combined?.delete()
    for(const solid of backing) solid.delete()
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
