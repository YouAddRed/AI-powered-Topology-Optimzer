(() => {
  const nx=9,ny=8,nz=7,n=nx*ny*nz
  const active=Uint8Array.from({length:n},(_,i)=>+(i%11!==3))
  const keep=Uint8Array.from(active,(a,i)=>+(a && i%17===1))
  for(const radius of [1.55,2.125,3,4.1]) {
    const {rows,neighbors,shift,weights,sums}=filterTable({nx,ny,nz,active,keep},radius)
    for(let i=0;i<n;i++) {
      const x=i%nx,y=Math.floor(i/nx)%ny,z=Math.floor(i/(nx*ny))
      let sum=0,k=rows[i]
      if(active[i] && !keep[i]) for(let j=0;j<n;j++) if(active[j]) {
        const w=radius-Math.hypot(j%nx-x,Math.floor(j/nx)%ny-y,Math.floor(j/(nx*ny))-z)
        if(w<=0) continue
        const offset=neighbors[k++]
        if(i+shift[offset]!==j || weights[offset]!==Math.fround(w))
          throw Error('Wrong smoothing neighbor or weight')
        sum+=w
      }
      if(k!==rows[i+1] || sums[i]!==sum) throw Error('Wrong smoothing row or normalization')
    }
  }
  return 'Smoothing matches exhaustive distances at edges, holes and protected cells'
})()
