const assert=require('node:assert/strict')
const fs=require('node:fs'),vm=require('node:vm')
for(const name of ['solid','geometry','build','reactions','ribs','regions','optimize'])
  vm.runInThisContext(fs.readFileSync('src/'+name+'.js','utf8'),{filename:name})

for(const [direction,[axis,sign]] of Object.entries(buildAxes)) {
  const dims=[1,1,1]
  dims[axis]=7
  const [nx,ny,nz]=dims
  const orient=a=>sign>0?a:a.reverse()
  const active=orient(Uint8Array.of(0,1,1,0,1,1,1)),keep=orient(Uint8Array.of(0,0,0,0,0,1,0))
  const filter=layerFilter({nx,ny,nz,active,keep},{direction,angle:45})
  const raw=orient(Float64Array.of(1,.6,.9,1,.8,.1,.7))
  assert.deepEqual([...orient(filter.project(raw))],[0,.6,.6,0,0,1,.7])
}

const grid={nx:3,ny:1,nz:3,active:new Uint8Array(9).fill(1),keep:new Uint8Array(9)}
const layers=angle=>layerFilter(grid,{direction:'+Z',angle})
const input=Float64Array.of(.5,.2,.1, .8,.7,.6, .9,.4,.3)
assert.deepEqual([...layers(44).project(input)],[.5,.2,.1, .5,.2,.1, .5,.2,.1])
assert.deepEqual([...layers(45).project(input)],[.5,.2,.1, .5,.5,.2, .5,.4,.3])
assert.deepEqual([...layers(65).project(input)],[.5,.2,.1, .5,.5,.5, .5,.4,.3])

// A tied support gets half of the sensitivity of the cell above it.
const tied=Float64Array.of(.7,.7,.1, .1,.8,.1, 0,0,0)
const filter=layers(45)
const load=Float64Array.of(0,0,0, 0,1,0, 0,0,0)
assert.deepEqual([...filter.backward(tied,filter.project(tied),load)],[.5,.5,0, 0,0,0, 0,0,0])

// Check both volume and a nonuniform work field with central differences.
for(const weights of [new Float64Array(9).fill(1),Float64Array.of(.2,2,0, 4,3,1, 0,1,9)]) {
  const grad=filter.backward(input,filter.project(input),weights.slice())
  const sum=a=>filter.project(a).reduce((s,x,i)=>s+x*weights[i],0)
  for(let i=0;i<grad.length;i++) {
    const lo=input.slice(),hi=input.slice(),h=1e-6
    lo[i]-=h
    hi[i]+=h
    assert.ok(Math.abs((sum(hi)-sum(lo))/(2*h)-grad[i])<1e-8)
  }
}

const build={...buildDefaults,direction:'+Z',layerFilter:true}
const config={...defaults,resolution:16,iterations:15,goal:'volume',fraction:.4,build}
const m=problem(config)
assert.throws(()=>optimize(m,{...config,build:{...build,direction:'Auto'}}),/print direction/)
const baseline=optimize(m,{...config,build:{...build,layerFilter:false}})
const solved=optimize(m,config,p=>{
  if(p.stage==='density') assert.ok(Math.abs(p.volume-config.fraction)<1e-7)
})
const cap=layerFilter(m,build)
for(const d of [solved,...solved.alternatives]) assert.deepEqual(cap.project(d.density),d.density)
assert.ok(solved.history.at(-1)<solved.history[0])
assert.ok(solved.build.print.overhang<baseline.build.print.overhang)
assert.ok(solved.build.print.overhang>0)
assert.ok(fitsVolume(solved.volumeFraction,config.fraction))
const {mesh,fill}=surface(m,solved.density,solved.curve,solved.fraction)
assert.deepEqual(mesh,solved.mesh)
assert.deepEqual(buildCheck(mesh,build).print,solved.build.print)
const solver=new Elasticity(m,m.fixed),displacement=new Float64Array(m.forces[0].length)
solver.assemble(fill)
solver.solve(m.forces[0],displacement,1e-7,3200)
assert.ok(Math.abs(patchMotion(m.loads[0],displacement)/solved.movement-1)<1e-5)
assert.throws(()=>optimize(m,{...config,goal:'movement',curve:solved.curve,limit:1e-10}),
  e=>e.recovery?.kind==='movement' && e.recovery.bestMM>1e-10)
for(const r of [baseline,solved])
  console.log({overhangMM2:r.build.print.overhang,movementMM:r.movement,volumeFraction:r.volumeFraction})

const study={...config,dimensions:[80,40,40],iterations:8,fraction:.5,curve:'Cubic Bézier',patch:.15,
  regions:[{kind:'solid',min:[0,10,10],max:[10,30,30]},
    {kind:'empty',min:[30,0,0],max:[40,10,40]},
    {kind:'bore',axis:2,center:[55,20],diameter:8,rim:4}]}
const reserved=problem(study),result=optimize(reserved,study)
assert.ok(fitsVolume(result.volumeFraction,.5))
for(let i=0;i<reserved.active.length;i++){
  if(reserved.keep[i]) assert.equal(result.density[i],1)
  if(reserved.empty[i]) {
    assert.equal(result.density[i],0)
    assert.equal(result.fill[i],0)
  }
}
