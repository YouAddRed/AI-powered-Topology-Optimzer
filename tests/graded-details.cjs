'use strict'
const assert=require('node:assert/strict'),fs=require('node:fs')
require('./grid-benchmark.cjs')
const gradedSolver=require('./graded-bricks.cjs')
globalThis.blockWasm=fs.readFileSync('src/block.wasm').toString('base64')
const sum=xs=>xs.reduce((a,b)=>a+b,0)
const relative=(a,b)=>Math.abs(a/b-1)
const caps=[1,1.10,1.15,1.20]

function bore() {
  const stl=readSTL(Uint8Array.from(fs.readFileSync('examples/Bore.stl')).buffer)
  const config={...defaults,dimensions:stl.dims,resolution:24,force:10}
  const m=problem(config,stl)
  assert.ok(!m.issue,m.issue)
  m.fill=Float64Array.from(m.active)
  // The 40 x 40 mm square hole is exactly six cells across.
  assert.equal(m.total,(24*12-6*6)*12)
  return {m,config}
}

// Refine the same occupied cells, including the staircase in the shifted rib.
// Resampling the analytic circle would also change the physical domain.
function subdivide(m,config) {
  const nx=2*m.nx,ny=2*m.ny,nz=2*m.nz,pitch=m.pitch/2
  const active=Uint8Array.from({length:nx*ny*nz},(_,i)=>{
    const x=i%nx,y=Math.floor(i/nx)%ny,z=Math.floor(i/(nx*ny))
    return m.active[(x>>1)+m.nx*((y>>1)+m.ny*(z>>1))]
  })
  const grid={nx,ny,nz,pitch,active,fill:Float64Array.from(active),total:8*m.total}
  const fine=applyContacts(grid,config,m.pads)
  assert.ok(!fine.issue,fine.issue)
  assert.deepEqual(fine.loads[0].center,m.loads[0].center.map(x=>2*x))
  assert.equal(fine.loads[0].count,4*m.loads[0].count)
  assert.equal(fine.pads.length,4*m.pads.length)
  return fine
}

// Start at the hole and grow outwards on each solid span. The binary search
// keeps the span length fixed. Leave every cross section through the hole
// cubic, so neither a wall nor a step can move when the ratio changes.
function widths(m,cap) {
  const {nx,ny,nz,pitch,active}=m
  const section=Array(nx).fill(0)
  for(let i=0;i<active.length;i++) section[i%nx]+=active[i]
  const cut=count=>count<Math.max(...section)
  const left=section.findIndex(cut),right=section.findLastIndex(cut)+1
  assert.ok(left>0 && right<nx && Math.min(...section)>0 && Math.max(...section)<=ny*nz)
  function span(n) {
    let low=0,high=n,dx
    for(let i=0;i<56;i++) {
      const offset=(low+high)/2
      dx=Array.from({length:n},(_,j)=>pitch*Math.min(1.5,Math.max(1/cap,cap**(j-offset))))
      if(sum(dx)>n*pitch) low=offset
      else high=offset
    }
    assert.ok(relative(sum(dx),n*pitch)<1e-12)
    return dx
  }
  const dx=[...span(left).reverse(),...Array(right-left).fill(pitch),...span(nx-right)]
  const ratios=dx.slice(1).map((v,i)=>Math.max(v/dx[i],dx[i]/v))
  assert.ok(Math.abs(Math.max(...ratios)-cap)<1e-12)
  const volume=sum(section.map((n,i)=>n*dx[i]))*pitch**2
  assert.ok(relative(volume,m.total*pitch**3)<1e-12)
  return dx
}

function measure(m,cap) {
  const {nx,ny,nz,pitch,fixed,loads:[load],forces:[f]}=m
  const {cells}=traceContacts(m,m.fill)
  assert.equal(cells,m.total)
  assert.ok(m.pads.every(p=>p.d===0 && p.center[0]===(p.clamped?0:nx)))
  const start=performance.now()
  const dx=widths(m,cap)
  const {solver}=gradedSolver(m,dx)
  solver.normal=fixed.flatMap(i=>[3*i,3*i+1,3*i+2])
  solver.cycleReady=solver.gridCycle.update(solver.full,solver.values,solver.inv,solver.normal)
  const u=new Float64Array(f.length)
  const {residual,compliance,steps}=solver.solve(f,u,1e-8,3200)
  const ms=performance.now()-start
  const movement=patchMotion(load,u)
  assert.ok(residual<=1.05e-8 && movement>0 && relative(movement,compliance/load.magnitude)<1e-10)
  // supportReactions assumes cubes. Use the actual rectangular stiffnesses.
  solver.normal=null
  const r=new Float64Array(f.length)
  solver.multiply(u,r)
  const force=[0,0,0],moment=[0,0,0],L=nx*pitch
  const support=new Set(fixed)
  for(let n=0;n<r.length/3;n++) {
    const x=n%(nx+1),y=Math.floor(n/(nx+1))%(ny+1),z=Math.floor(n/((nx+1)*(ny+1)))
    const pos=[x===nx?L:0,y*pitch,z*pitch]
    if(support.has(n)) assert.equal(x,0)
    for(let d=0;d<3;d++) {
      const applied=f[3*n+d]
      if(applied) assert.equal(x,nx)
      const v=applied+(support.has(n)?r[3*n+d]:0)
      const a=(d+1)%3,b=(d+2)%3
      force[d]+=v
      moment[a]+=pos[b]*v
      moment[b]-=pos[a]*v
    }
  }
  const forceError=Math.hypot(...force)/load.magnitude
  const momentError=Math.hypot(...moment)/(L*load.magnitude)
  assert.ok(forceError<1e-6 && momentError<1e-6)
  return {cells,cap,movement,residual,forceError,momentError,steps,ms}
}

const worst=new Map(caps.map(cap=>[cap,0]))
for(const [shape,{m,config}] of [['shift',require('./rib-fixture.cjs')(1)],['bore',bore()]]) {
  const current=solveMeasured(m,config,m,()=>{},'uniform').summary
  const fine=measure(subdivide(m,config),1)
  console.log(JSON.stringify({shape,mesh:'fine',...fine}))
  const times=new Map(caps.map(cap=>[cap,[]])),warm=new Map()
  for(let trial=0;trial<=4;trial++) {
    // Rotate so each ratio runs once in each timing position after warmup.
    for(const cap of caps.slice(trial%4).concat(caps.slice(0,trial%4))) {
      const {ms,...result}=measure(m,cap)
      if(!trial) warm.set(cap,result)
      else times.get(cap).push(ms)
      assert.deepEqual(result,warm.get(cap))
      if(cap===1) assert.ok(relative(result.movement,current.movement)<1e-6)
    }
  }
  for(const cap of caps) {
    const result=warm.get(cap),error=relative(result.movement,fine.movement)
    worst.set(cap,Math.max(worst.get(cap),error))
    const ms=times.get(cap).sort((a,b)=>a-b)
    console.log(JSON.stringify({shape,mesh:'trial',...result,error,medianMS:(ms[1]+ms[2])/2,ms}))
  }
}
for(const [cap,error] of worst) console.log(JSON.stringify({cap,worst:error,reject:error>worst.get(1)}))
