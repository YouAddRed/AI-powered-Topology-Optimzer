(() => {
  const nx=12,ny=8,nz=6, pitch=2,active=new Uint8Array(nx*ny*nz).fill(1)
  const m={nx,ny,nz,pitch,active,keep:new Uint8Array(active.length)}
  const density=Float64Array.from(active,(_,i)=>1-((i%nx-5.5)**2/50+(Math.floor(i/nx)%ny-3.5)**2/28+(Math.floor(i/nx/ny)-2.5)**2/15))
  const out=[]
  const cube={positions:Float32Array.of(0,0,0,1,0,0,1,1,0,0,1,0,0,0,1,1,0,1,1,1,1,0,1,1),
    indices:Uint32Array.of(0,2,1,0,3,2,0,1,5,0,5,4,1,2,6,1,6,5,2,3,7,2,7,6,3,0,4,3,4,7,4,5,6,4,6,7)}
  const stats=validateMesh(cube)
  const flipped=cube.indices.slice()
  flipped.set([0,1,2])
  for(const indices of [cube.indices.slice(0,-3),flipped,Uint32Array.of(...cube.indices,0,2,1)]) {
    let rejected=false
    try { validateMesh({...cube,indices}) }
    catch(error) { rejected=/Open surface|Non-manifold/.test(error.message) }
    if(!rejected) throw Error('Accepted an open, flipped or repeated face')
  }
  const shuffled=cube.indices.slice()
  for(let t=0;t<12;t++) shuffled.set(cube.indices.subarray(3*t,3*t+3),3*(7*t%12))
  const shuffledStats=validateMesh({...cube,indices:shuffled})
  if(shuffledStats.volume!==stats.volume || shuffledStats.area!==stats.area) throw Error('Face order changed the solid')
  if(stats.area!==6 || Math.abs(stats.normalVariation-2*Math.SQRT2)>1e-12)
    throw Error('Flat face diagonals must not contribute to the twelve cube creases')
  function checkFit(grid,field,curve,fraction) {
    const {mesh,fill}=surface(grid,field,curve,fraction)
    const stats=validateMesh(mesh)
    const target=fraction*grid.active.reduce((a,b)=>a+b)
    const measured=stats.volume/grid.pitch**3, integrated=fill.reduce((a,b)=>a+b)
    for(const volume of [measured,integrated])
      if(!(volume<=target && target-volume<=target*.00005)) throw Error(curve+' missed the volume budget')
    if(Math.abs(measured-integrated)>target*1e-6) throw Error('Mesh and cell volumes disagree')
    return {mesh,stats,fill}
  }
  const lowContrast=Float32Array.from(density,d=>.5+.01*d)
  for(const curve of curves) {
    checkFit(m,lowContrast,curve,.41)
    const {mesh,stats}=checkFit(m,density,curve,.41)
    const bytes=writeSTL(mesh), obj=readSTL(bytes)
    const vox=voxelize(obj,24)
    if(Math.abs(vox.active.reduce((a,b)=>a+b)*vox.pitch**3/stats.volume-1)>.08) throw Error('Import changed volume')
    out.push([curve,stats.volume,stats.triangles])
  }
  const keep=Uint8Array.from(active,(_,i)=>i%nx<nx/2)
  const reserved={...m,keep}
  const {fill}=checkFit(reserved,keep,'Catmull-Rom',.52)
  if(fill[1+nx*(3+ny*3)]!==1) throw Error('Fitting removed reserved material')
  // The reserved half exceeds 50.12%. The next jump in the contour skips 53%.
  for(const fraction of [.5012,.53]){
    let rejected=false
    try {surface(reserved,keep,'Catmull-Rom',fraction)}
    catch(error){rejected=error.message.includes('target volume')}
    if(!rejected) throw Error('Accepted an unattainable volume at '+fraction)
  }
  return out
})()
