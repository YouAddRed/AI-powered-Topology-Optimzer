(() => {
  const nx=12,ny=8,nz=6, pitch=2,active=new Uint8Array(nx*ny*nz).fill(1)
  const m={nx,ny,nz,pitch,active,keep:new Uint8Array(active.length)}
  const density=Float64Array.from(active,(_,i)=>1-((i%nx-5.5)**2/50+(Math.floor(i/nx)%ny-3.5)**2/28+(Math.floor(i/nx/ny)-2.5)**2/15))
  const out=[]
  for(const curve of curves) {
    const {mesh,fill}=surface(m,density,curve,0.41)
    const stats=validateMesh(mesh)
    if(Math.abs(stats.volume/8/active.length-.41)>.001 || Math.abs(stats.volume/8-fill.reduce((a,b)=>a+b))>.01) throw Error('Volume mismatch')
    const bytes=writeSTL(mesh), obj=readSTL(bytes)
    const vox=voxelize(obj,24)
    if(Math.abs(vox.active.reduce((a,b)=>a+b)*vox.pitch**3/stats.volume-1)>.08) throw Error('Import changed volume')
    out.push([curve,stats.volume,stats.triangles])
  }
  return out
})()
