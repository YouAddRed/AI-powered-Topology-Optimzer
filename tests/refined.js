(() => {
  for(const [count,goal,expected] of [
    [320,'volume','uniform'],[2048,'volume','uniform'],[2049,'volume','adaptive'],
    [12672,undefined,'adaptive'],[20000,'movement','uniform'],[20001,'movement','adaptive'],
    [64000,'volume','adaptive'],[64001,'volume',null]
  ]) {
    if(firstGridCheck(count,goal)!==expected) throw Error('Unexpected first grid check for '+count)
  }

  function check(m,{mesh,fill}){
    const {nx,ny,nz,pitch}=m
    const g=refinedGrid({nx,ny,nz,pitch},mesh)
    if(g.nx!==2*nx || g.ny!==2*ny || g.nz!==2*nz || g.pitch!==pitch/2 ||
       g.fill.length!==8*fill.length || g.active.length!==g.fill.length ||
       g.total!==g.active.reduce((a,b)=>a+b)) throw Error('Wrong refined grid')
    const combined=new Float64Array(fill.length)
    for(let i=0;i<g.fill.length;i++){
      const x=i%g.nx,y=Math.floor(i/g.nx)%g.ny,z=Math.floor(i/g.nx/g.ny)
      const parent=(x>>1)+nx*((y>>1)+ny*(z>>1))
      const v=g.fill[i]
      if(!(v>=0 && v<=1) || g.active[i]!==Number(v>0)) throw Error('Invalid occupancy')
      if(!fill[parent] && v) throw Error('Filled an empty cell')
      combined[parent]+=v/8
    }
    if(combined.some((v,i)=>Math.abs(v-fill[i])>4e-6)) throw Error('Child volumes disagree with parent')
    const measured=g.fill.reduce((a,b)=>a+b)*g.pitch**3
    if(Math.abs(measured/validateMesh(mesh).volume-1)>1e-7) throw Error('Changed STL volume')
    return g
  }

  const sample=exampleSample(),model=problem(defaults)
  const density=new Float32Array(Uint8Array.from(atob(sample.density),c=>c.charCodeAt(0)).buffer)
  const result=surface(model,density,sample.curve,sample.fraction)
  if(!Buffer.from(writeSTL(result.mesh)).equals(Buffer.from(exampleSTL()))) throw Error('Example STL changed')
  const beam=check(model,result)

  const nx=10,ny=7,nz=5,pitch=10/7
  const active=Uint8Array.from({length:nx*ny*nz},(_,i)=>i%nx>0 && i%nx<nx-1)
  const padded={nx,ny,nz,pitch,active,keep:new Uint8Array(active.length)}
  const field=Float32Array.from(active,(a,i)=>a*(1-(i%nx-4.5)**2/32-
    (Math.floor(i/nx)%ny-3)**2/23-(Math.floor(i/nx/ny)-2)**2/17+.002*Math.sin(i)))
  for(const curve of curves) for(const fraction of [.005,.43])
    check(padded,surface(padded,field,curve,fraction))

  // An asymmetric tetrahedron in one known child cell checks the axis order.
  const grid={nx:2,ny:2,nz:2,pitch:2}
  const positions=Float32Array.of(1,2,3, 2,2,3, 1,2.5,3, 1,2,3.25)
  const indices=Uint32Array.of(0,2,1, 0,1,3, 0,3,2, 1,2,3)
  const tetra=refinedGrid(grid,{positions,indices})
  if(tetra.total!==1 || Math.abs(tetra.fill[57]-1/48)>1e-12) throw Error('Misplaced tetrahedron')
  // A trimmed face can span all three axes. Three unit tetrahedra (1/6
  // each) project out of the first cell, leaving 5/6 in its original location.
  const cut={positions:Float32Array.of(2,4,2, 6,4,2, 2,8,2, 2,4,6),indices}
  const fill=meshFill({nx:4,ny:5,nz:3,pitch:2},cut,32/3,true)
  const expected=new Float64Array(60)
  expected[29]=5/6
  expected[30]=expected[33]=expected[49]=1/6
  if(fill.some((v,i)=>Math.abs(v-expected[i])>1e-12)) throw Error('Shifted or lost a trim cell')
  function reject(m,mesh,pattern,adaptive=false) {
    try {refinedGrid(m,mesh,adaptive)}
    catch(e){if(pattern.test(e.message)) return;throw e}
    throw Error('Accepted invalid input '+pattern)
  }
  reject({...grid,nx:1000000},null,/160,000/)
  const boundary={nx:40,ny:40,nz:40,pitch:2}
  reject(boundary,null,/160,000/)
  reject({...boundary,nz:41},null,/64,000/,true)
  if(refinedGrid(boundary,{positions,indices},true).total!==1) throw Error('Lost a tip at the adaptive limit')
  reject({...grid,nx:1.5},null,/Invalid verification grid/)
  reject(grid,{positions,indices:indices.slice(3)},/Open/)
  reject(grid,{positions,indices:indices.slice(1)},/Incomplete/)
  reject(grid,{positions:positions.map((v,i)=>i===3?2.1:v),indices},/aligned/)
  const pair={positions:Float32Array.of(...positions,...positions.map((v,i)=>v-i%3-1)),
    indices:Uint32Array.of(...indices,...indices.map(i=>i+4))}
  reject(grid,pair,/separate/)
  return {cantileverCells:beam.total}
})()
