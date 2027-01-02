'use strict'

// Estimate the energy omitted by constraining each midpoint. Lift a provisional
// solution, then measure force imbalance on all fine nodes, weighted by flexibility.
function refinementError(grid,split,cells,progress,detail=false,starts) {
  const matrix=adaptiveMatrix(grid,split)
  const solver=adaptiveSolver(matrix)
  const {elements,local}=cells
  const {nx,ny,fill}=grid,sy=nx+1,sz=sy*(ny+1)
  const error=new Float64Array(grid.forces[0].length/3)
  const peak=detail && new Float64Array(split.length)
  const diag=new Float64Array(error.length),v=new Float64Array(24)
  for(const [load,force] of grid.forces.entries()) {
    const rhs=matrix.reduce(force),x=new Float64Array(rhs.length)
    solver.solve(rhs,x,5e-4,3200,steps=>progress({phase:'estimate',load:load+1,steps}))
    const u=matrix.expand(x),r=force.slice()
    if(starts) starts[load]=u
    diag.fill(0)
    for(let i=0;i<fill.length;i++) if(fill[i]) {
      for(let a=0;a<8;a++){
        const n=elements[i*8+a]
        if(n>=0) diag[n/3]+=fill[i]
        for(let k=0;k<3;k++) v[a*3+k]=n<0?0:u[n+k]
      }
      let work=0
      for(let a=0;a<8;a++){
        const n=elements[i*8+a]
        if(n<0) continue
        for(let k=0;k<3;k++){
          let w=0
          for(let j=0;j<24;j++) w+=local[(a*3+k)*24+j]*v[j]
          r[n+k]-=fill[i]*w
          if(peak) work+=v[3*a+k]*w
        }
      }
      // Use work per unit material for ranking only. Multiplying by fill
      // here would hide high strain in partly occupied boundary cells.
      if(peak) {
        const p=Math.floor(i%nx/2)+nx/2*(Math.floor(i/nx/2)%(ny/2)+ny/2*Math.floor(i/(nx*ny*2)))
        peak[p]=Math.max(peak[p],work)
      }
    }
    for(let n=0;n<error.length;n++) if(diag[n]) {
      const i=3*n
      error[n]+=(r[i]**2/local[0]+r[i+1]**2/local[25]+r[i+2]**2/local[50])/diag[n]
    }
  }
  const score=new Float64Array(split.length)
  for(let i=0;i<score.length;i++){
    const x=i%(nx/2),y=Math.floor(i/(nx/2))%(ny/2),z=Math.floor(i/(nx*ny/4))
    const n=2*(x+sy*y+sz*z)
    for(let k=0;k<=2;k++) for(let j=0;j<=2;j++) for(let d=0;d<=2;d++)
      score[i]+=error[n+d+j*sy+k*sz]
    if(peak) score[i]*=Math.sqrt(peak[i])
  }
  return score
}

// Kinematics may stay coarse, but every cut is measured at half pitch.
function refinementPlan(model,grid,cells,progress,method='adaptive') {
  const {nx,ny,nz}=model, plane=nx*ny, n=nx*ny*nz
  const sizes=new Uint8Array(n), split=new Uint8Array(n)
  let occupied=0
  for(let i=0;i<grid.fill.length;i++) if(grid.fill[i]) {
    const parent=Math.floor((i%grid.nx)/2)+nx*(Math.floor(i/grid.nx/2)%ny)+
      plane*Math.floor(i/(grid.nx*grid.ny*2))
    if(!sizes[parent]++) occupied++
  }
  let elements=occupied
  function refine(i) {
    if(!sizes[i] || split[i]) return
    elements+=sizes[i]-1
    split[i]=1
  }
  // No constrained midpoints on a support, a loaded face or its shared edges.
  for(const {code} of model.pads) {
    const i=Math.floor(code/6), x=i%nx, y=Math.floor(i/nx)%ny, z=Math.floor(i/plane)
    for(let c=Math.max(0,z-1);c<=Math.min(nz-1,z+1);c++)
      for(let b=Math.max(0,y-1);b<=Math.min(ny-1,y+1);b++)
        for(let a=Math.max(0,x-1);a<=Math.min(nx-1,x+1);a++) refine(a+nx*b+plane*c)
  }
  if(elements>uniformLimit) throw Error('The contacts alone need too many refined cells. Start with a coarser grid.')
  // A one-child tip costs no extra elements. Refining it also avoids adding
  // independent coarse corners outside the part.
  const candidates=[]
  for(let i=0;i<n;i++) if(sizes[i] && !split[i]) {
    if(sizes[i]===1) refine(i)
    else candidates.push(i)
  }
  // Keep the contact neighborhood even if it exceeds the usual work target.
  const fraction=method==='bending' ? .4 : method==='detail' ? .95 : .55
  const budget=Math.min(uniformLimit,Math.ceil(occupied+fraction*(grid.total-occupied)))
  const starts=[]
  if(elements<budget && candidates.length) {
    const priority=refinementError(grid,split,cells,progress,method==='detail',starts)
    candidates.sort((a,b)=>priority[b]-priority[a])
    for(const i of candidates) if(elements+sizes[i]-1<=budget) refine(i)
  }
  const refined=split.reduce((a,b)=>a+b,0)
  return {split,refined,coarse:occupied-refined,elements,starts}
}
