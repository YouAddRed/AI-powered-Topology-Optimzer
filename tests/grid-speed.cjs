'use strict'
const assert=require('node:assert/strict'),v8=require('node:v8')
const {execFileSync}=require('node:child_process')
require('./grid-benchmark.cjs')

function beam(resolution) {
  const config={...defaults,resolution,dimensions:[120,30,40]},model=problem(config)
  const nx=2*model.nx,ny=2*model.ny,nz=2*model.nz,total=nx*ny*nz
  const grid={nx,ny,nz,pitch:model.pitch/2,total,active:new Uint8Array(total).fill(1),
    fill:new Float64Array(total).fill(1)}
  const m=applyContacts(grid,config,model.pads)
  assert.ok(!m.issue)
  return v8.serialize({model,config,m})
}

const run=(cwd,method,input)=>execFileSync(process.execPath,['tests/mesh-study.cjs','beam',method],
  {cwd,input,maxBuffer:32<<20})
const current=process.cwd(),previous=process.argv[2]
function compare(input,methods){
  const seen=new Map()
  for(let trial=0;trial<=5;trial++){
    for(const [label,dir,method] of methods) {
      const r=JSON.parse(run(dir,method,input))
      const {fingerprint,movement,compliance,residual,elements}=r
      const values={fingerprint,movement,compliance,residual,elements}
      if(!trial) seen.set(label,values)
      assert.deepEqual(values,seen.get(label))
      assert.equal(fingerprint,seen.get(methods[0][0]).fingerprint)
      if(trial) console.log(label,trial,elements,movement,residual,Math.round(r.elapsedMS),r.peakKiB)
    }
    methods.reverse()
  }
}
if(previous) compare(run(previous,'freeze'),[['previous',previous,'adaptive'],['current',current,'adaptive']])
else for(const resolution of [24,32]) {
  console.log('Resolution',resolution,'trial elements movementMM residual timeMS peakKiB')
  compare(beam(resolution),[['full',current,'uniform'],['adaptive',current,'adaptive']])
}
