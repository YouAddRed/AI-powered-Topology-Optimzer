'use strict'

// Offline only. Hold the finished beam and the physical faces fixed.
const assert=require('node:assert/strict'),fs=require('node:fs')
const fixture=require('./grid-benchmark.cjs')
globalThis.blockWasm=fs.readFileSync('src/block.wasm').toString('base64')
const {model,config,mesh,design}=fixture('beam')
const volume=validateMesh(mesh).volume

function sample(scale) {
  const grid={nx:scale*model.nx,ny:scale*model.ny,nz:scale*model.nz,pitch:model.pitch/scale}
  grid.fill=meshFill(grid,mesh,volume,true)
  grid.active=Uint8Array.from(grid.fill,v=>Number(v>0))
  grid.total=checkConnected(grid)
  return grid
}

function measure(m,scale) {
  assert(!m.issue && m.pads.length===scale*scale*model.pads.length)
  assert(m.pads.every(p=>p.clamped?p.center[0]===0:p.center[0]===m.nx))
  assert.equal(m.fixed.length,(m.ny+1)*(m.nz+1))
  assert.deepEqual(m.loads[0].center,model.loads[0].center.map(x=>x*scale))
  const resultant=force=>force.reduce((v,f,i)=>{ v[i%3]+=f; return v },[0,0,0])
  const expected=resultant(model.forces[0])
  assert(resultant(m.forces[0]).every((v,i)=>Math.abs(v-expected[i])<1e-8))
  const {summary,fields}=solveMeasured(model,config,m,()=>{},'uniform')
  assert(summary.residual<1.05e-6 && Math.abs(summary.volumeMM3/volume-1)<1e-5)
  const peaks=stressComparison(model,design,{stress:fields.stress,fill:m.fill},scale)
  assert.deepEqual(peaks.checked.region.minMM,[0,30,60])
  assert.equal(peaks.checked.stressMPa,summary.maxVonMisesMPa)
  console.log(JSON.stringify({pitch:m.pitch,elements:summary.elements,residual:summary.residual,
    movementMM:summary.movement,...peaks}))
}

const half=applyContacts(refinedGrid(model,mesh),config,model.pads)
measure(half,2)

// A 3:1 check cannot use the usual 2:1 split. Each original load face
// covers exactly nine fully painted faces at 1 mm. The whole left wall is fixed.
const grid=sample(3),paint=[]
for(const pad of model.pads) if(!pad.clamped) {
  assert.equal(pad.code%6,1)
  for(let j=0;j<3;j++) for(let k=0;k<3;k++){
    const y=3*(pad.center[1]-.5)+j,z=3*(pad.center[2]-.5)+k
    const i=grid.nx-1+grid.nx*(y+grid.ny*z)
    paint.push([6*i+1,0xffffffff,0xffffffff])
  }
}
measure(applyContacts(grid,{...config,loads:[{...presetForce(config),paint}]}),3)

// At 0.75 mm some locations on the clamp have no material. Moving those
// supports would invalidate the comparison, so keep the rejection.
const quarter=sample(4)
const {nx,ny,nz}=quarter
let missing=0
for(let z=0;z<nz;z++) for(let y=0;y<ny;y++){
  const empty=!quarter.active[nx*(y+ny*z)]
  assert.equal(empty,y===ny-1 || z===nz-1)
  if(empty) missing++
}
assert.equal(missing,135)
let minX=Infinity
for(let i=0;i<mesh.positions.length;i+=3) minX=Math.min(minX,mesh.positions[i])
assert.ok(Math.abs(minX-.018)<1e-6)
assert.throws(()=>applyContacts(quarter,config,half.pads),/135 contact faces.*support on -X/)
console.log(JSON.stringify({pitch:quarter.pitch,missingSupportFaces:missing,totalSupportFaces:ny*nz,minX}))
