'use strict'

const assert=require('node:assert/strict')
const fs=require('node:fs')
const load=new Function('blockWasm',fs.readFileSync('src/solid.js','utf8')+'\nreturn {Elasticity,dot}')
const {Elasticity,dot}=load(fs.readFileSync('src/block.wasm').toString('base64'))
const Plain=load(null).Elasticity

function beam(nx,ny,nz,partial=false,mirror=false) {
  const nodes=(nx+1)*(ny+1)*(nz+1),force=new Float64Array(3*nodes)
  const fixed=[],normal=mirror ? [] : null
  for(let i=0;i<nodes;i++) {
    const x=i%(nx+1),y=Math.floor(i/(nx+1))%(ny+1)
    if(x===0 && (!partial || y<ny/2)) fixed.push(i)
    if(x===nx) force[3*i+2]=-1
    if(mirror && y===ny) normal.push(3*i+1)
  }
  const active=new Uint8Array(nx*ny*nz).fill(1)
  const stiffness=Float64Array.from(active,(_,i)=>{
    if(!partial) return 1
    const x=i%nx,y=Math.floor(i/nx)%ny,z=Math.floor(i/nx/ny)
    if(x>nx*.35 && x<nx*.65 && y>.2*ny && y<.8*ny) return 0
    return .05+(.5+.5*Math.sin(x+y+z))**3
  })
  return {grid:{nx,ny,nz,pitch:2,E:1000,nu:.33,active},stiffness,fixed,normal,force}
}

function compare(model,Engine=Elasticity,tol=1e-6) {
  const {grid,stiffness,fixed,normal,force}=model
  const a=new Float64Array(force.length),b=a.slice()
  const times=[]
  let reference
  for(const multigrid of [false,true]) {
    const u=multigrid ? b : a
    const start=performance.now()
    const solver=new Engine({...grid,multigrid},fixed,normal)
    solver.assemble(stiffness)
    const setup=performance.now()-start
    const result=solver.solve(force,u,tol,3200)
    times.push({steps:result.steps,setupMs:Math.round(setup),totalMs:Math.round(performance.now()-start)})
    const r=new Float64Array(u.length)
    solver.multiply(u,r)
    for(let i=0;i<u.length;i++) r[i]-=force[i]
    const residual=Math.sqrt(dot(r,r)/dot(force,force))
    assert.ok(residual<=tol*1.05)
    assert.equal(result.residual,residual)
    for(const i of fixed) for(let k=0;k<3;k++) assert.equal(u[3*i+k],0)
    if(normal) for(const i of normal) assert.equal(u[i],0)
    for(let i=0;i<u.length;i++) if(!solver.inv[i]) assert.equal(u[i],0)
    if(multigrid) {
      assert.ok(result.multigridLevels>=2)
      assert.ok(result.steps<reference.steps)
      assert.ok(Math.abs(result.compliance/reference.compliance-1)<tol)
      const diff=a.map((v,i)=>v-b[i])
      assert.ok(Math.sqrt(dot(diff,diff)/dot(a,a))<tol)
    } else {
      reference=result
      assert.equal(result.multigridLevels,undefined)
    }
  }
  return times
}

// The two timings include construction, assembly, hierarchy setup and one
// Wasm-backed solve. Compare iteration counts, never assert wall clock speed.
compare(beam(16,6,4))
for(const partial of [false,true]) {
  const [jacobi,multigrid]=compare(beam(48,12,12,partial))
  console.log(partial?'Beam with cutout and partial clamp':'Solid beam',{jacobi,multigrid})
}

const odd=beam(17,5,7,true,true)
odd.grid.transverse={axis:2,E3:450,nu13:.22,G13:240}
odd.grid.element='incompatible'
odd.grid.active=Uint8Array.from(odd.stiffness,v=>Number(v>0))
odd.fixed=[0,5*18,7*6*18]
compare(odd,Plain,1e-8)

// Reuse a solver over multiple loads, warm starts and changing packed layouts.
const {grid,fixed,force}=beam(19,7,5,true)
const fast=new Elasticity({...grid,multigrid:true},fixed)
const base=new Elasticity(grid,fixed)
const v=new Float64Array(force.length),u=v.slice()
for(const cut of [false,true,false]) {
  const stiffness=Float64Array.from(grid.active,(_,i)=>cut && i===123?0:1)
  fast.assemble(stiffness)
  base.assemble(stiffness)
  for(const f of [force,force.map((_,i)=>i===force.length-3?50:0)]) {
    const result=fast.solve(f,v,1e-8,3200)
    assert.ok(result.multigridLevels>=2)
    assert.ok(Math.abs(result.compliance/base.solve(f,u,1e-8,3200).compliance-1)<1e-8)
  }
}

// Force a breakdown after a successful step. The retry must reproduce Jacobi
// bit for bit, including its starting displacement and original error checks.
const apply=fast.gridCycle.apply.bind(fast.gridCycle)
let calls=0
fast.gridCycle.apply=(b,x)=>++calls===2 ? x.fill(NaN) : apply(b,x)
u.set(v)
assert.deepEqual(fast.solve(force,v,1e-7),base.solve(force,u,1e-7))
assert.equal(calls,2)
assert.deepEqual(v,u)
assert.throws(()=>fast.solve(force,v,1e-12,0),/could not balance/)
assert.throws(()=>fast.solve(new Float64Array(force.length),v),/Move the force/)
console.log('Peak process MiB',Math.round(process.resourceUsage().maxRSS/1024))
