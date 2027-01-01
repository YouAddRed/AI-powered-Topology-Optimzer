'use strict'
const assert=require('node:assert/strict')

// Compare each load with reactions recovered from the expanded displacement,
// including constrained midpoints, on the common measurement grid.
module.exports=function balance(m,solutions) {
  const {nx,ny,nz,pitch,forces}=m
  assert.equal(solutions.length,forces.length)
  const supports=supportReactions(m,m.fill,solutions)
  return forces.map((f,k)=>{
    const reactions=supports.map(p=>p.cases[k])
    const force=[0,0,0],moment=[0,0,0]
    for(let n=0;n<f.length/3;n++) {
      const x=[n%(nx+1),Math.floor(n/(nx+1))%(ny+1),Math.floor(n/((nx+1)*(ny+1)))]
      for(let d=0;d<3;d++){
        const a=(d+1)%3,b=(d+2)%3
        force[d]+=f[3*n+d]
        moment[d]+=pitch*(x[a]*f[3*n+b]-x[b]*f[3*n+a])
      }
    }
    const imbalance=(key,applied)=>Math.hypot(...applied.map((v,d)=>reactions.reduce((s,r)=>s+r[key][d],v)))
    const forceError=imbalance('force',force)/Math.hypot(...force)
    const momentError=imbalance('moment',moment)/(Math.hypot(...force)*pitch*Math.max(nx,ny,nz))
    assert.ok(forceError<1e-5 && momentError<1e-5,JSON.stringify({forceError,momentError}))
    return {reactions,forceError,momentError}
  })
}
