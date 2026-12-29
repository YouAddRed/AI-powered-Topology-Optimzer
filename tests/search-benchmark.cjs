const fs=require('node:fs')
const {execFileSync}=require('node:child_process')
const vm=require('node:vm')
const assert=require('node:assert/strict')

const revision='0aa534ae1869f0b145151d1eec1e2a4e30e71039'
const modules=['solid','geometry','build','reactions','ribs','optimize','refined','adaptive','refinement','verify']
function engine(base) {
  const code=modules.map(name=>{
    const path='src/'+name+'.js'
    return base ? execFileSync('git',['show',revision+':'+path],{encoding:'utf8'}) : fs.readFileSync(path,'utf8')
  }).join('\n')
  return vm.compileFunction(code+'\nreturn {defaults,readSTL,buildDefaults,problem,smoothingRadius,optimize,verifyShape}')()
}
const engines=[engine(true),engine(false)]
const bracket=JSON.parse(fs.readFileSync('examples/Braced.json')).config
const part=Uint8Array.from(fs.readFileSync('examples/Bracket.stl')).buffer
const jobs=[
  ['Bridge',{dimensions:[160,50,55],support:'bridge',face:'+Z',fraction:.28}],
  ['Freestanding',{iterations:12,build:{angle:40,direction:'+Z',stand:true,wall:10}}],
  ['Bracket',{...bracket,ribs:undefined},part],
  ['High starting fraction',{fraction:.8}]
]
function study(api,settings,file) {
  const c={...api.defaults,resolution:16,iterations:14,build:api.buildDefaults,...settings,goal:'efficient'}
  const m=api.problem(c,file && api.readSTL(file))
  c.radius=api.smoothingRadius(m)
  const start=performance.now()
  const r=api.optimize(m,c)
  const seconds=(performance.now()-start)/1000
  const fine=api.verifyShape(m,c,r.mesh,r.fields.energy).summary
  assert.ok(Math.max(r.residual,fine.residual)<=1.05e-6 && r.choice.penalty<=.001)
  assert.ok(Math.abs(fine.volumeMM3/r.volume-1)<1e-5)
  return {seconds,history:r.history,attempts:r.results.length,volume:r.volumeFraction,
    cost:r.compliance*r.volumeFraction,fineCost:fine.compliance*fine.volumeMM3/(m.total*m.pitch**3),
    movement:r.movement,fineMovement:fine.movement}
}

for(const [name,settings,file] of jobs) {
  const runs=[[],[]],results=[]
  for(const i of [0,1,1,0,0,1]) {
    const {seconds,...data}=study(engines[i],settings,file)
    if(results[i]) assert.deepEqual(data,results[i])
    results[i]=data
    runs[i].push(seconds)
  }
  assert.deepEqual(results[0].history,results[1].history)
  for(const [i,{history,...data}] of results.entries()) {
    const medianSeconds=runs[i].sort((a,b)=>a-b)[1]
    console.log(name,i?'current':'previous',JSON.stringify({...data,medianSeconds}))
  }
}
