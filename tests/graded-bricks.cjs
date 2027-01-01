'use strict'
const assert=require('node:assert/strict')

// Standard isotropic eight-node elements. Only the axial dimension varies.
// Keep the clamp rows for reaction recovery and constrain them at solve time.
function rectangularBrick(unit,dx,h) {
  const {mu,lambda}=unit,volume=dx*h*h
  const gradients=unit.gradients.map(g=>g.map(([x,y,z])=>[x/dx,y/h,z/h]))
  const K=new Float64Array(24*24)
  for(const g of gradients) for(let a=0;a<24;a++) for(let b=0;b<24;b++) {
    const u=g[Math.floor(a/3)],v=g[Math.floor(b/3)],i=a%3,j=b%3
    K[24*a+b]+=volume/8*(lambda*u[i]*v[j]+mu*(u[j]*v[i]+(i===j?dot(u,v):0)))
  }
  return {dx,K,gradients,volume}
}

module.exports=function gradedSolver({nx,ny,nz,pitch,E,nu,active},widths) {
  assert.equal(widths.length,nx)
  assert.ok(widths.every(dx=>dx>0))
  const unit=brickMatrix(1,E,nu),bricks=new Map()
  for(const dx of new Set(widths)) {
    const cell=rectangularBrick(unit,dx,pitch)
    if(dx===pitch) {
      const cube=brickMatrix(pitch,E,nu).K
      assert.ok(cell.K.every((k,i)=>Math.abs(k-cube[i])<1e-9))
    }
    bricks.set(dx,cell)
  }
  const sections=widths.map(dx=>bricks.get(dx))
  const solver=new Elasticity({nx,ny,nz,pitch,E,nu,active,multigrid:true},[])
  const {block,slots,values,full}=solver,{elements}=solver.cells
  for(let e=0;e<active.length;e++) if(active[e]) {
    const {K}=sections[e%nx]
    for(let a=0;a<8;a++) for(let b=a;b<8;b++) {
      const row=elements[8*e+a]/3
      const k=9*full.rows[row]+block[14*row+slots[8*a+b]]
      for(let i=0;i<3;i++) for(let j=0;j<3;j++)
        values[k+3*i+j]+=K[(3*a+i)*24+3*b+j]
    }
  }
  solver.workspace?.load(full)
  solver.setMatrix(full,values)
  return {solver,sections}
}
