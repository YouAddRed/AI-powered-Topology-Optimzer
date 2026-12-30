'use strict'

const fs=require('node:fs')
const assert=require('node:assert/strict')
const path=require('node:path')
const read=name=>fs.readFileSync(path.join(__dirname,'..',name))
const {readSTL,writeSTL,validateMesh,clipToSource,voxelize,surface,sourceSTL,interfacePlan}=new Function('loadManifold',
  read('src/geometry.js')+'\n'+read('src/source.js')+'\n'+read('src/clip.js')+
  '\nreturn {readSTL,writeSTL,validateMesh,clipToSource,voxelize,surface,sourceSTL,interfacePlan}')(loadManifold)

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

async function matingFaces(bore,slab){
  const wide=structuredClone(bore)
  const {p}=wide
  for(let i=0;i<p.length;i+=3) if([60,100].includes(p[i]) && [20,60].includes(p[i+1])){
    p[i]=80+(p[i]-80)*1.1
    p[i+1]=40+(p[i+1]-40)*1.1
  }
  const mesh=sourceSTL(wide),grid=voxelize(wide,16)
  const planFor=(ids,depthMM=2)=>interfacePlan(mesh,grid,ids.map(triangle=>({triangle,depthMM})))
  assert.throws(()=>planFor([2,3]),/already selected/)
  assert.throws(()=>planFor([-1]),/triangle/)
  for(const depth of [0,Infinity,NaN,-1,1e6]) assert.throws(()=>planFor([2],depth),/depth/)
  const walls=[2,10,18,26]
  const plan=planFor(walls)
  assert.equal(plan.patches.length,4)
  await assert.rejects(clipToSource(slab,bore,plan),/lost contact area/)
  for(let i=0;i<plan.mask.length;i++){
    const x=i%16,y=Math.floor(i/16)%8
    const rim=x>=5 && x<=10 && y>=1 && y<=6 && grid.active[i]
    assert.equal(plan.mask[i],Number(rim))
  }
  grid.keep=plan.mask
  const field=Float32Array.from(grid.active,(v,i)=>v*(grid.keep[i]?1:.5+.1*Math.sin(i*.01)))
  const smooth=surface(grid,field,'Gaussian',.4).mesh
  for(const design of [slab,smooth]){
    const cut=await clipToSource(design,wide,plan)
    assert.deepEqual(cut.interfaces,walls.map(()=>({areaMM2:3520,keptMM2:3520,depthMM:2})))
    const stl=readSTL(writeSTL(cut))
    assert.equal(stl.shells,null)
    const plug=box([58,18,0],[44,44,80])
    await assert.rejects(clipToSource(plug,{...stl,min:[0,0,0]}),/no common volume/)
    const f=stl.p
    for(const [k,value] of [[0,58],[0,102],[1,18],[1,62]]){
      let area=0
      for(let t=0;t<f.length;t+=9) if(f[t+k]===value && f[t+k+3]===value && f[t+k+6]===value){
        const u=t+1-k,v=t+2
        area+=Math.abs((f[u+3]-f[u])*(f[v+6]-f[v])-(f[u+6]-f[u])*(f[v+3]-f[v]))/2
      }
      assert.equal(area,44*80)
    }
    if(design===slab){
      // The remaining 45 mm have four backing strips and four corner triangles.
      const volume=(160*80-44**2)*35+45*(4*44*2+4*2**2/2)
      assert(Math.abs(validateMesh(cut).volume-volume)<1e-6)
    }
  }
  const top=planFor([6])
  await assert.rejects(clipToSource(slab,wide,top),/separate shells/)
  const cap=await clipToSource(box([0,0,63],[20,80,16]),wide,top)
  assert.equal(cap.interfaces[0].keptMM2,160*80-44**2)
  const stl=readSTL(writeSTL(cap))
  assert.equal(stl.shells,null)
  await assert.rejects(clipToSource(box([58,18,0],[44,44,80]),stl),/no common volume/)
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
  await matingFaces(bore,slab)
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
