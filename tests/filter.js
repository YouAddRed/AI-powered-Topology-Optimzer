(() => {
  function check(nx,ny,nz,enabled,protectedCell) {
    const n=nx*ny*nz
    const active=Uint8Array.from({length:n},(_,i)=>+enabled(i))
    const keep=Uint8Array.from(active,(a,i)=>+(a && protectedCell(i)))
    for(const radius of [0,1,1.55,2.125,3,4.1]) {
      const {rows,neighbors,shift,weights,sums}=filterTable({nx,ny,nz,active,keep},radius)
      let partial=0,shared=0
      for(let i=0;i<n;i++) {
        const x=i%nx,y=Math.floor(i/nx)%ny,z=Math.floor(i/(nx*ny))
        const start=rows[2*i]
        let sum=0,k=start
        if(active[i] && !keep[i]) for(let j=0;j<n;j++) if(active[j]) {
          const w=radius-Math.hypot(j%nx-x,Math.floor(j/nx)%ny-y,Math.floor(j/(nx*ny))-z)
          if(w<=0) continue
          const offset=neighbors[k++]
          if(i+shift[offset]!==j || weights[offset]!==Math.fround(w))
            throw Error('Wrong smoothing neighbor or weight')
          sum+=w
        }
        if(k!==rows[2*i+1] || sums[i]!==sum) throw Error('Wrong smoothing row or normalization')
        if(k-start===shift.length) {
          if(start!==0) throw Error('Full stencils must share the first row')
          shared=shift.length
        } else partial+=k-start
      }
      for(let k=0;k<shared;k++) if(neighbors[k]!==k) throw Error('Wrong shared stencil order')
      if(neighbors.buffer.byteLength!==(shared+partial)*(shift.length<=256?1:2))
        throw Error('Smoothing table allocated unused entries')
    }
  }
  check(9,8,7,i=>i%11!==3,i=>i%17===1)
  check(10,9,9,()=>true,i=>i===213)
  check(10,9,7,i=>i!==143,()=>false)
  check(1,3,5,()=>false,()=>false)
  check(2,5,3,()=>true,()=>true)
  return 'Compact smoothing matches exhaustive distances at edges, holes and protected cells'
})()
