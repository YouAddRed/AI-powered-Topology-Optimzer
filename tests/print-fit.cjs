'use strict'
const fs=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')
const read=name=>fs.readFileSync(path.join(__dirname,'../src',name))
const engine=['geometry','build','source','clip','package','inspect','optimize'].map(name=>read(name+'.js')).join('\n')
let lib
const {surface,requiredWalls,readSTL,writeSTL,write3MF,validateMesh,
  rectangular,clipToSource,voxelize,sourceSTL,sourceTriangle,interfacePlan}=new Function('loadManifold',engine+
  '\nreturn {surface,requiredWalls,readSTL,writeSTL,write3MF,validateMesh,'+
  'rectangular,clipToSource,voxelize,sourceSTL,sourceTriangle,interfacePlan}')(()=>lib)

function coupon(shape,resolution,width,tip=width) {
  // Synthetic signed distances fix the shape across pitches. An odd row
  // count keeps the straight centerline on cell centers for both grids.
  const grid=rectangular([9,3.75,3],resolution)
  const {nx,ny,pitch,active}=grid
  grid.keep=new Uint8Array(active.length)
  const angle=shape==='angled'?Math.atan(1/3):0
  const length=6
  const density=Float32Array.from(active,(_,i)=>{
    const x=(i%nx+.5)*pitch-4.5,y=(Math.floor(i/nx)%ny+.5)*pitch-1.875
    const z=(Math.floor(i/(nx*ny))+.5)*pitch
    const u=x*Math.cos(angle)+y*Math.sin(angle),v=y*Math.cos(angle)-x*Math.sin(angle)
    const w=width+(tip-width)*(.5+u/length)
    const rib=Math.min(length/2-Math.abs(u),w/2-Math.abs(v))
    return Math.min(1,Math.max(0,.5+Math.max(.75-z,rib)/.6))
  })
  // The fixed 0.5 contour avoids changing the rib while fitting a volume.
  const {mesh}=surface(grid,density,'Cubic B\u00e9zier',.5,false,.5)
  validateMesh(mesh)
  const name=[shape,width,resolution].join('-')
  const checks={}
  for(const target of [.42,.06]){
    const {tested,thin,minimum}=requiredWalls(mesh,target)
    assert(tested)
    checks[target]={pass:!thin,minimum}
  }
  // Include every complete and partial loss recorded in PRINT-FIT.json.
  // An underspecified target passes both vanished straight ribs and the
  // broken 36-cell diagonal. One nominal line flags all the losses.
  assert.equal(checks[.42].pass,tip===.52,name)
  assert.equal(checks[.06].pass,shape!=='tapered',name)
  return {mesh,name,shape,width,tip,resolution,angle,length,checks,triangles:mesh.indices.length/3}
}

async function fit(folder) {
  const {default:Module}=await import('../src/manifold.js')
  lib=await Module({wasmBinary:read('manifold.wasm'),locateFile:name=>name})
  lib.setup()
  const {Manifold}=lib
  // A 44 mm through bore and a separate concave R16 seat. Only the
  // left datum has a planar mating patch. Hold two rows around the arcs.
  const plate=Manifold.cube([96,64,16])
  const hole=Manifold.cylinder(18,22,22,96),notch=Manifold.cylinder(18,16,16,96)
  const bore=hole.translate([32,32,-1])
  const seat=notch.translate([96,32,-1])
  const body=Manifold.difference([plate,bore,seat])
  const {vertProperties:positions,triVerts:indices}=body.getMesh()
  const bytes=writeSTL({positions,indices})
  for(const solid of [body,plate,bore,seat,hole,notch]) solid.delete()
  const source=readSTL(bytes),mesh=sourceSTL(source)
  fs.writeFileSync(path.join(folder,'source.stl'),Buffer.from(bytes))
  if(process.argv.includes('--source')) return
  let triangle=0
  while(sourceTriangle(mesh,triangle).face!=='-X' || sourceTriangle(mesh,triangle).a[0]!==0) triangle++
  function wall(x,radius){
    for(let id=0;id<mesh.indices.length/3;id++){
      const {a,b,c}=sourceTriangle(mesh,id)
      if([a,b,c].every(p=>Math.abs(Math.hypot(p[0]-x,p[1]-32)-radius)<1e-4))
        return {triangle:id,depthMM:2,curved:true}
    }
    assert.fail('Missing wall')
  }
  const contacts=[{triangle,depthMM:3},wall(32,22),wall(96,16)]
  for(const resolution of [36,60]){
    const grid=voxelize(source,resolution)
    const plan=interfacePlan(mesh,grid,[{triangle,depthMM:3}])
    const {active,nx,ny,pitch}=grid
    grid.keep=plan.mask.slice()
    const density=Float32Array.from(active,(solid,i)=>{
      if(!solid) return 0
      const x=(i%nx+.5)*pitch,y=(Math.floor(i/nx)%ny+.5)*pitch
      if(Math.hypot(x-32,y-32)<22+2*pitch || Math.hypot(x-96,y-32)<16+2*pitch)
        grid.keep[i]=1
      return grid.keep[i]?1:.75+.15*Math.cos(x*.1)
    })
    const design=surface(grid,density,'Gaussian',.8).mesh
    const cut=await clipToSource(design,source,plan)
    const stl=writeSTL(cut)
    assert.equal(readSTL(stl).shells,null)
    assert.equal(cut.interfaces[0].keptMM2,64*16)
    fs.writeFileSync(path.join(folder,resolution+'.stl'),Buffer.from(stl))
    fs.writeFileSync(path.join(folder,resolution+'.3mf'),Buffer.from(await write3MF(cut).arrayBuffer()))

    // Hold the smoothed design constant to isolate the effect of wall restoration.
    const protectedPlan=interfacePlan(mesh,grid,contacts)
    assert.deepEqual(protectedPlan.patches.slice(1).map(p=>p.triangles.length),[192,96])
    assert(protectedPlan.mask.some((v,i)=>v && !plan.mask[i]))
    assert.throws(()=>interfacePlan(mesh,grid,[{...contacts[0],curved:true}]),/curved wall/i)
    const other=protectedPlan.patches[1].triangles.at(-1)
    assert.throws(()=>interfacePlan(mesh,grid,[...contacts,{triangle:other,depthMM:1}]),/already selected/)
    const restored=await clipToSource(design,source,protectedPlan)
    assert.equal(restored.interfaces.length,3)
    for(const {keptMM2,areaMM2} of restored.interfaces)
      assert(Math.abs(keptMM2-areaMM2)<=areaMM2*1e-6)
    const saved=writeSTL(restored)
    assert.equal(readSTL(saved).shells,null)
    fs.writeFileSync(path.join(folder,resolution+'-protected.stl'),Buffer.from(saved))
    fs.writeFileSync(path.join(folder,resolution+'-protected.3mf'),Buffer.from(await write3MF(restored).arrayBuffer()))
  }
}

async function main(folder){
  const ribs=[]
  for(const resolution of [36,60]){
    for(const [shape,width,tip] of [
      ['straight',.08],['straight',.52],['angled',.21],['angled',.52],['tapered',.52,.04]
    ]){
      const {mesh,...rib}=coupon(shape,resolution,width,tip)
      ribs.push(rib)
      if(folder) fs.writeFileSync(path.join(folder,rib.name+'.stl'),Buffer.from(writeSTL(mesh)))
    }
  }
  if(folder){
    await fit(folder)
    fs.writeFileSync(path.join(folder,'ribs.json'),JSON.stringify(ribs))
  }
  console.log('Wall checks passed for',ribs.length,'coupons')
}

const run=process.argv.includes('--source')?fit:main
run(process.argv[2]).catch(e=>{console.error(e);process.exitCode=1})
