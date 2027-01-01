'use strict'
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const [file='Forma3D.html',side='64',part='cube']=process.argv.slice(2)
const html=fs.readFileSync(file,'utf8')
const engine=html.split('<script id="engine">')[1].split('</script>')[0]
vm.runInThisContext(engine)
const resolution=Number(side)
assert.ok(['cube','offset','loads','search','bracket','braced'].includes(part))
const config={...defaults,dimensions:[144,144,144],resolution,iterations:10,curve:'Cubic B-spline',
  goal:'volume',fraction:.4,largeGrid:'workstation',multigrid:'auto',build:buildDefaults}
if(part==='offset') config.u=.27
const source={bracket:'Bracket.stl',braced:'Braced.stl'}[part]
const stl=source && readSTL(Uint8Array.from(fs.readFileSync('examples/'+source)).buffer)
if(stl) config.dimensions=stl.dims
if(part==='braced') config.fraction=.7
if(part==='loads' || stl) config.secondary=.35
if(part==='search') Object.assign(config,{goal:'efficient',dimensions:defaults.dimensions,curve:'Auto'})
const model=problem(config,stl)
assert.ok(!model.issue,model.issue)
if(stl) assert.ok(model.total<=model.active.length/2)
config.radius=smoothingRadius(model)
const start=performance.now(),stageMiB={}
const peak=()=>Math.round(process.resourceUsage().maxRSS/1024)
const result=optimize(model,config,({stage})=>{
  if(stage!=='equilibrium') stageMiB[stage]=peak()
})
const ms=Math.round(performance.now()-start),peakMiB=peak()
const {mesh,fields,originalFields,history,movement,compliance,residual,volumeFraction,triangles,searchCells}=result
assert.ok(result.paths.fixed && result.paths.loaded && originalFields && history.length===10)
assert.equal(result.cases.length,config.secondary ? 2 : 1)
assert.ok(residual<=1.05e-6 && volumeFraction>0 && compliance>0 && movement>0)
if(config.goal==='volume') assert.ok(fitsVolume(volumeFraction,config.fraction))
if(model.multigrid) assert.ok(result.multigrid.solves>0)
assert.notEqual(blockModule,null)
const hash=createHash('sha256')
for(const data of [mesh.positions,mesh.indices,result.fill,result.density,Float64Array.from(history),
    ...Object.values(fields),...Object.values(originalFields),...result.frames.map(f=>f.values)]) hash.update(data)
console.log(JSON.stringify({resolution,part,ms,peakMiB,stageMiB,
  result:{cells:model.total,searchCells,triangles,movement,compliance,residual,volumeFraction,
    loads:result.cases.length,digest:hash.digest('hex')}}))
