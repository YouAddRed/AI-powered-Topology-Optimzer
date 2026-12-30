'use strict'

function solidDensity(c) {
  return c.build?.filament?.densityGPerCM3 ?? c.densityGPerCM3
}

function cellWeight(c,pitch) {
  const density=solidDensity(c)
  if(!Object.hasOwn(buildAxes,c.gravity) || !Number.isFinite(density) || !(density>0))
    throw Error('Choose a gravity direction and enter the solid density for self-weight.')
  const [axis,sign]=buildAxes[c.gravity]
  return {axis,perCellN:sign*density*1e-6*pitch**3*9.80665}
}

function gravityNodes(m,fill,visit) {
  const {nx,ny,weight}=m
  const sy=nx+1,sz=sy*(ny+1)
  const offsets=[0,3,3*sy,3*sy+3,3*sz,3*sz+3,3*(sy+sz),3*(sy+sz)+3]
  for(let i=0;i<fill.length;i++) if(fill[i]>0) {
    const n=i%nx+sy*(Math.floor(i/nx)%ny)+sz*Math.floor(i/(nx*ny))
    visit(i,3*n+weight.axis,offsets)
  }
}

function caseForces(m,fill) {
  if(!m.weight) return m.forces
  const forces=m.forces.slice()
  const f=new Float64Array(forces[0].length)
  const {perCellN,axis}=m.weight
  gravityNodes(m,fill,(i,n,offsets)=>{
    const share=fill[i]*perCellN/8
    for(const offset of offsets) f[n+offset]+=share
  })
  for(const node of m.fixed) f[3*node+axis]=0
  forces[forces.length-1]=f
  return forces
}

// dC = 2 uᵀ df − uᵀ dK u. The density update multiplies by the SIMP derivative.
function weightSensitivity(m,rho,u,energy) {
  gravityNodes(m,rho,(i,n,offsets)=>{
    let displacement=0
    for(const offset of offsets) displacement+=u[n+offset]
    energy[i]-=2*m.weight.perCellN*(displacement/8)/(3*.9999*rho[i]**2)
  })
}

function weightResult(m,fill,solved,u,extra) {
  const {axis,perCellN}=m.weight, vector=[0,0,0]
  vector[axis]=perCellN*fill.reduce((a,b)=>a+b,0)
  let peak2=0
  for(let i=0;i<u.length;i+=3) peak2=Math.max(peak2,u[i]**2+u[i+1]**2+u[i+2]**2)
  const deflection=Math.sqrt(peak2)
  return {...solved,...extra,weightN:Math.abs(vector[axis]),vector,deflection,motions:[deflection]}
}
