'use strict'
const assert=require('node:assert/strict'),fs=require('node:fs'),v8=require('node:v8')
const {createHash}=require('node:crypto')
const fixture=require('./grid-benchmark.cjs')
globalThis.blockWasm=fs.readFileSync('src/block.wasm').toString('base64')

const shapes=['beam','bridge','rib','shift']
const policies=['uniform','adaptive','1','2']
const [shape,policy]=process.argv.slice(2)
if(!shape) {
  const {execFileSync}=require('node:child_process')
  for(const shape of shapes) {
    const input=execFileSync(process.execPath,[__filename,shape,'freeze'],{maxBuffer:32<<20})
    const warm=new Map()
    for(let trial=0;trial<=5;trial++) {
      const order=policies.slice(trial%4).concat(policies.slice(0,trial%4))
      for(const p of order) {
        const r=JSON.parse(execFileSync(process.execPath,[__filename,shape,p],{input}))
        const {elapsedMS,setupMS,solveMS,peakKiB,cpuMS,...values}=r
        if(!trial) warm.set(p,values)
        assert.deepEqual(values,warm.get(p))
        assert.equal(r.fingerprint,warm.get('uniform').fingerprint)
        if(p!=='uniform' && warm.has('adaptive'))
          assert.ok(Math.abs(r.elements/warm.get('adaptive').elements-1)<.01)
        if(trial) console.log(JSON.stringify({trial,...r,mask:trial===1?r.mask:undefined}))
      }
    }
  }
  return
}
assert.ok(shapes.includes(shape))
function specimen() {
  if(shape==='rib' || shape==='shift') return require('./rib-fixture.cjs')(Number(shape==='shift'))
  return fixture(shape)
}
if(policy==='freeze') {
  fs.writeFileSync(1,v8.serialize(specimen()))
  return
}
assert.ok(policies.includes(policy))
const {model,config,mesh,energy,m,patch}=v8.deserialize(fs.readFileSync(0))
const method=policy==='uniform'?'uniform':'adaptive'
const estimate=refinementError
let setupMS=0, solveMS=0
const plan=refinementPlan,solve=BlockSolver.prototype.solve
refinementPlan=(...args)=>{
  const start=performance.now()
  const result=plan(...args)
  setupMS=performance.now()-start
  return result
}
BlockSolver.prototype.solve=function(...args){
  const start=performance.now()
  const result=solve.apply(this,args)
  solveMS+=performance.now()-start
  return result
}
if(policy!=='adaptive' && policy!=='uniform') {
  const priority=require('./mesh-priority.cjs')
  const layers=Number(policy)
  assert.ok(layers===1 || layers===2)
  refinementError=(grid,split,...args)=>{
    const score=estimate(grid,split,...args),sizes=new Uint8Array(split.length)
    const {nx,ny}=model
    for(let i=0;i<grid.fill.length;i++) if(grid.fill[i])
      sizes[Math.floor(i%grid.nx/2)+nx*(Math.floor(i/grid.nx/2)%ny+ny*Math.floor(i/(grid.nx*grid.ny*2)))]++
    return priority(model,grid,sizes,split,score,layers)
  }
}

let measured,displacement
const report=solvedCase
solvedCase=function captureDisplacementForReactions(grid,k,solved,u,fill){
  assert.equal(k,0)
  measured=grid
  displacement=u
  return report(grid,k,solved,u,fill)
}
const cpu=process.cpuUsage(),start=performance.now()
const result=mesh?verifyOnGrid(model,config,refinedGrid(model,mesh,true),energy,()=>{},method):
  solveMeasured(model,config,m,()=>{},method)
const elapsedMS=performance.now()-start,peakKiB=process.resourceUsage().maxRSS
const {user,system}=process.cpuUsage(cpu),cpuMS=(user+system)/1000
const {summary:s}=result
assert.ok(s.residual<=1.05e-6 && Math.abs(2*s.energyNmm/s.compliance-1)<1e-5)
assert.ok(blockModule!==null && solveMS>0)
const {nx,ny,nz,pitch,forces:[f],fixed,fill}=measured
const fingerprint=createHash('sha256').update(fill).update(f).update(Uint32Array.from(fixed)).digest('hex')
const reactions=supportReactions(measured,fill,[displacement]).map(p=>p.cases[0])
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
const stress=result.fields?.stress??result.maps.stress
const patchMPa=patch && patch.reduce((s,i)=>s+stress[i],0)/patch.length
const mask=result.plan?.split??result.maps?.refinement
console.log(JSON.stringify({shape,policy,fingerprint,elements:s.elements,dof:3*s.freeNodes,
  steps:s.cases[0].steps,movement:s.movement,compliance:s.compliance,residual:s.residual,
  patchMPa,reactions,forceError,momentError,setupMS,solveMS,elapsedMS,peakKiB,cpuMS,
  mask:mask && Buffer.from(mask).toString('base64')}))
