'use strict'

const fs=require('node:fs')
const assert=require('node:assert/strict')
const path=require('node:path')
const read=name=>fs.readFileSync(path.join(__dirname,'..',name))
const {readSTL,writeSTL,validateMesh,clipToSource,voxelize,surface}=new Function('loadManifold',
  read('src/geometry.js')+'\n'+read('src/source.js')+'\n'+read('src/clip.js')+
  '\nreturn {readSTL,writeSTL,validateMesh,clipToSource,voxelize,surface}')(loadManifold)

let lib
async function loadManifold(){
  if(!lib){
    const {default:Module}=await import('../src/manifold.js')
    lib=await Module({wasmBinary:read('src/manifold.wasm'),locateFile:name=>name})
    lib.setup()
  }
  return lib
}

function box(origin,size){
  const body=lib.Manifold.cube(size)
  try {
    const {vertProperties,triVerts}=body.getMesh()
    return {positions:vertProperties.map((v,i)=>v+origin[i%3]),indices:triVerts}
  } finally {body.delete()}
}

async function main(){
  await loadManifold()
  const bore=readSTL(Uint8Array.from(read('examples/Bore.stl')).buffer)
  const slab=box([-10,-10,10],[180,100,35])
  const original=structuredClone(slab)
  const shifted=structuredClone(bore)
  shifted.min=[120,-23,900]
  // Swap the first two vertices of every triangle.
  shifted.p=bore.p.map((v,i)=>bore.p[i+(i%9<3?3:i%9<6?-3:0)]+shifted.min[i%3])
  for(const source of [bore,shifted]){
    const cut=await clipToSource(slab,source)
    assert(cut.positions instanceof Float32Array)
    assert(cut.indices instanceof Uint32Array)
    assert(Math.abs(validateMesh(cut).volume-(160*80-40*40)*35)<1e-6)
    const roundTrip=readSTL(writeSTL(cut))
    assert.deepEqual(roundTrip.min,[0,0,10])
    assert.deepEqual(roundTrip.dims,[160,80,35])
    assert.equal(roundTrip.shells,null)
    const plug=box([60,20,0],[40,40,35])
    await assert.rejects(clipToSource(plug,roundTrip),/no common volume/)
  }
  assert.deepEqual(slab,original)
  await assert.rejects(clipToSource(box([0,25,0],[160,30,80]),bore),/separate shells/)
  const bridge=readSTL(Uint8Array.from(read('examples/Bridge.stl')).buffer)
  const grid=voxelize(bridge,24)
  grid.keep=new Uint8Array(grid.active.length)
  const field=Float32Array.from(grid.active,(v,i)=>v*(.9+.1*Math.sin(i*.01)))
  const {mesh}=surface(grid,field,'Gaussian',.93)
  const clipped=await clipToSource(mesh,bridge)
  assert(validateMesh(clipped).volume<validateMesh(mesh).volume)
  assert.equal(readSTL(writeSTL(clipped)).shells,null)
  console.log('STL clipping passed')
}

main().catch(error=>{console.error(error);process.exitCode=1})
