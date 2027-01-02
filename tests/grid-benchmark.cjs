// Run one case per process so a previous solve doesn't inflate the peak memory.
const assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm')
for(const name of ['solid','geometry','build','reactions','ribs','optimize','refined','adaptive','refinement','verify'])
  vm.runInThisContext(fs.readFileSync('src/'+name+'.js','utf8'),{filename:name})
module.exports=fixture
function fixture(shape){
  if(shape==='bridge') {
    const config={...defaults,dimensions:[160,40,50],support:'bridge',face:'+Z',
      resolution:64,iterations:10,fraction:.34,curve:'Cubic B-spline'}
    const model=problem(config)
    const {mesh,fields}=optimize(model,config)
    return {model,config,mesh,energy:fields.energy}
  }
  const data=JSON.parse(fs.readFileSync('src/sample.json'))
  const decode=s=>new Float32Array(Uint8Array.from(Buffer.from(s,'base64')).buffer)
  const model=problem(defaults)
  const {mesh,fill}=surface(model,decode(data.density),data.curve,data.fraction)
  return {model,config:defaults,mesh,energy:decode(data.fields.energy),
    design:{stress:decode(data.fields.stress),fill}}
}
if(require.main!==module) return
const [shape,method]=process.argv.slice(2)
assert.ok(['beam','bridge'].includes(shape) && ['uniform','adaptive','detail','bending'].includes(method))
const wasm=process.argv.includes('--wasm')
if(wasm) globalThis.blockWasm=fs.readFileSync('src/block.wasm').toString('base64')
const cold=process.argv.includes('--cold')
if(cold){
  const plan=refinementPlan
  refinementPlan=(...args)=>({...plan(...args),starts:[]})
}
const {model,config,mesh,energy}=fixture(shape)
const start=performance.now()
// The 64-cell bridge needs 163,840 sampling locations. Run the full reference
// offline for this one fixture, without changing the browser's full-grid limit.
const grid=refinedGrid(model,mesh,true)
const {summary:s}=verifyOnGrid(model,config,grid,energy,()=>{},method)
const elapsedMS=Math.round(performance.now()-start)
assert.ok(s.residual<=1.05e-6 && Math.abs(2*s.energyNmm/s.compliance-1)<1e-5)
if(wasm) assert.ok(blockModule)
console.log(JSON.stringify({shape,method,wasm,cold,elements:s.elements,cells:s.activeCells,nodes:s.freeNodes,steps:s.cases[0].steps,
  movement:s.movement,stress:s.maxVonMisesMPa,strain:s.maxAbsolutePrincipalMicrostrain,
  elapsedMS,processPeakKiB:process.resourceUsage().maxRSS}))
