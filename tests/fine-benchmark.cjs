const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
const baseline='f94a435'
const engines=[true,false].map(old=>{
  const files=['solid','geometry','build',...(old?[]:['reactions','ribs']),'optimize'].map(name=>{
    const path='src/'+name+'.js'
    return old ? execFileSync('git',['show',baseline+':'+path],{encoding:'utf8'}) : fs.readFileSync(path,'utf8')
  })
  return vm.compileFunction(files.join('\n')+'\nreturn {defaults,problem,optimize,smoothingRadius}')()
})
const runs=[[],[]]
let reference
for(let i=0;i<10;i++){
  const {defaults,problem,optimize,smoothingRadius}=engines[i%2]
  const c={...defaults,dimensions:[160,40,50],support:'bridge',face:'+Z',resolution:48,iterations:12,
    goal:'volume',fraction:.34,curve:'Cubic B-spline',build:{direction:'Auto',angle:45,wall:1.2,stand:false}}
  const start=performance.now(),m=problem(c)
  c.radius=smoothingRadius(m)
  const result=optimize(m,c),elapsed=Math.round(performance.now()-start)
  reference ??=result
  const cells=result.searchCells??m.total
  assert.equal(cells,i%2 ? m.total/4 : m.total)
  assert.ok(result.residual<=1.05e-5 && result.originalFields && result.history.length===12)
  assert.ok(result.results.length===1 && result.triangles>0 && result.build.walls.tested>0)
  for(const key of ['compliance','volumeFraction','movement'])
    assert.ok(Math.abs(result[key]/reference[key]-1)<.001,key)
  runs[i%2].push(elapsed)
  if(i<2) console.log({cells,elapsed,compliance:result.compliance,triangles:result.triangles,residual:result.residual})
}
for(const [i,times] of runs.entries())
  console.log(process.version,i?'Current':baseline,times,'ms, median',times.slice().sort((a,b)=>a-b)[2])
