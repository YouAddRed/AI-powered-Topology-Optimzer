'use strict'

// Geometry samples are cheap compared with the stiffness matrix. Keep separate
// ceilings for the measurement lattice and the number of solved elements.
const uniformLimit=160000, adaptiveSampleLimit=512000

function firstGridCheck(startingCells,goal) {
  const samples=8*startingCells
  if(samples>adaptiveSampleLimit) return null
  if(samples>uniformLimit) return 'adaptive'
  return goal==='movement' || startingCells<=2048 ? 'uniform' : 'adaptive'
}

// surface() cuts each tetrahedron inside a single half-pitch cell. Measure
// those cells from the oriented STL triangles, independent of the design field.
function refinedGrid({nx,ny,nz,pitch},mesh,adaptive=false) {
  if(![nx,ny,nz].every(n=>Number.isInteger(n)&&n>0) || !(pitch>0 && Number.isFinite(pitch)))
    throw Error('Invalid verification grid.')
  nx*=2
  ny*=2
  nz*=2
  pitch/=2
  const count=nx*ny*nz
  if(count>(adaptive ? adaptiveSampleLimit : uniformLimit))
    throw Error(adaptive ? 'Start with at most 64,000 design cells for an adaptive check.' :
      'The full check needs more than 160,000 cells. Try an adaptive check.')
  if(mesh.positions.length%3 || mesh.indices.length%3) throw Error('Incomplete mesh for verification.')
  const {volume}=validateMesh(mesh)
  const grid={nx,ny,nz,pitch}
  grid.fill=meshFill(grid,mesh,volume)
  grid.active=Uint8Array.from(grid.fill,v=>Number(v>0))
  grid.total=checkConnected(grid)
  return grid
}

function meshFill({nx,ny,nz,pitch},{positions:p,indices:f},volume,split=false) {
  const count=nx*ny*nz, dims=[nx,ny,nz], stride=[1,nx,nx*ny]
  const fill=new Float64Array(count),flux=new Float64Array(count)
  function integrate(poly) {
    let e=0
    for(let d=0;d<3;d++) {
      let lo=Infinity,hi=-Infinity
      for(const v of poly) {
        lo=Math.min(lo,v[d])
        hi=Math.max(hi,v[d])
      }
      if(!(lo>=0 && hi<=dims[d])) throw Error('The mesh lies outside the verification grid.')
      const cell=Math.min(Math.floor(lo),dims[d]-1)
      e+=cell*stride[d]
      if(hi<=cell+1) continue
      if(!split) throw Error('The mesh is not aligned with the verification grid.')
      // Intersection can add large source triangles. Split only the faces
      // crossing a grid plane, keeping winding and the original grid origin.
      const plane=Math.floor((cell+Math.ceil(hi))/2), left=[],right=[]
      let a=poly[poly.length-1]
      for(const b of poly) {
        if((a[d]-plane)*(b[d]-plane)<0) {
          const t=(plane-a[d])/(b[d]-a[d])
          const cut=a.map((v,k)=>k===d ? plane : v+t*(b[k]-v))
          left.push(cut)
          right.push(cut)
        }
        if(b[d]<=plane) left.push(b)
        if(b[d]>=plane) right.push(b)
        a=b
      }
      integrate(left)
      integrate(right)
      return
    }
    // Integrate clamp(X-x,0,1) against the signed yz projection. The ramp
    // averages to its centroid value here and equals one in earlier cells.
    const a=poly[0]
    for(let j=2;j<poly.length;j++) {
      const b=poly[j-1],c=poly[j]
      const area=((b[1]-a[1])*(c[2]-a[2])-(c[1]-a[1])*(b[2]-a[2]))/2
      fill[e]+=area*((a[0]+b[0]+c[0])/3-e%nx)
      flux[e]+=area
    }
  }
  const triangle=[[],[],[]]
  for(let i=0;i<f.length;i+=3){
    for(let j=0;j<3;j++) for(let d=0;d<3;d++){
      const a=p[3*f[i+j]+d]
      const u=a/pitch,plane=Math.round(u)
      // Snap only coordinates that round to the very same Float32 grid plane.
      triangle[j][d]=a===Math.fround(plane*pitch)?plane:u
    }
    integrate(triangle)
  }
  let sum=0
  for(let end=nx;end<=count;end+=nx){
    let suffix=0
    for(let e=end-1;e>=end-nx;e--){
      const value=fill[e]+suffix
      suffix+=flux[e]
      if(!(value>=-1e-10 && value<=1+1e-10)) throw Error('Invalid verification cell volume.')
      fill[e]=value<1e-10?0:Math.min(1,value)
      sum+=fill[e]
    }
    if(Math.abs(suffix)>1e-10) throw Error('Unbalanced mesh projection in verification.')
  }
  if(!(Math.abs(sum*pitch**3-volume)<=volume*1e-5))
    throw Error('The verification grid does not match the STL volume.')
  return fill
}
