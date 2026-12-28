'use strict'

// Geometry samples are cheap compared with the stiffness matrix. Keep separate
// ceilings for the measurement lattice and the number of solved elements.
const uniformLimit=160000, adaptiveSampleLimit=512000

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
  const {positions:p,indices:f}=mesh
  if(p.length%3 || f.length%3) throw Error('Incomplete mesh for verification.')
  const {volume}=validateMesh(mesh)
  const fill=new Float64Array(count),flux=new Float64Array(count),active=new Uint8Array(count)
  const v=new Float64Array(9)
  function cell(d,n) {
    const lo=Math.min(v[d],v[d+3],v[d+6]),hi=Math.max(v[d],v[d+3],v[d+6])
    const i=Math.min(Math.floor(lo),n-1)
    if(!(i>=0 && hi<=i+1)) throw Error('The mesh is not aligned with the verification grid.')
    return i
  }
  for(let i=0;i<f.length;i+=3){
    for(let j=0;j<9;j++){
      const a=p[3*f[i+Math.floor(j/3)]+j%3]
      const u=a/pitch,plane=Math.round(u)
      // Snap only coordinates that round to the very same Float32 grid plane.
      v[j]=a===Math.fround(plane*pitch)?plane:u
    }
    const x=cell(0,nx),y=cell(1,ny),z=cell(2,nz),e=x+nx*(y+ny*z)
    const area=((v[4]-v[1])*(v[8]-v[2])-(v[7]-v[1])*(v[5]-v[2]))/2
    // Integrate clamp(X-x,0,1) against the signed yz projection. The ramp
    // averages to its centroid value here and equals one in earlier cells.
    fill[e]+=area*((v[0]+v[3]+v[6])/3-x)
    flux[e]+=area
  }
  let sum=0
  for(let end=nx;end<=count;end+=nx){
    let suffix=0
    for(let e=end-1;e>=end-nx;e--){
      const value=fill[e]+suffix
      suffix+=flux[e]
      // The smallest tetrahedral cut is .012^3/6, well above roundoff.
      if(!(value>=-1e-10 && value<=1+1e-10)) throw Error('Invalid verification cell volume.')
      fill[e]=value<1e-10?0:Math.min(1,value)
      active[e]=fill[e]>0
      sum+=fill[e]
    }
    if(Math.abs(suffix)>1e-10) throw Error('Unbalanced mesh projection in verification.')
  }
  if(!(Math.abs(sum*pitch**3-volume)<=volume*1e-5))
    throw Error('The verification grid does not match the STL volume.')
  const grid={nx,ny,nz,pitch,active,fill}
  grid.total=checkConnected(grid)
  return grid
}
