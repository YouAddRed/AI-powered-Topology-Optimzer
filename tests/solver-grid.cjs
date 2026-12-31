const {readFileSync}=require('node:fs')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const html=readFileSync('Forma3D.html','utf8')
vm.runInThisContext(html.split('<script id="engine">')[1].split('</script>')[0])
const [size='64',repeats='3',part='beam',mode='both']=process.argv.slice(2)
const resolution=Number(size), runs=Number(repeats)
assert(Number.isInteger(resolution) && resolution>=16 && resolution<=128)
assert(Number.isInteger(runs) && runs>0)
assert(['beam','cube','slender'].includes(part))
assert(['both','multigrid'].includes(mode))
function measure(n,mg,shape=part) {
  const study={...defaults,resolution:n,goal:'volume',fraction:.4,iterations:10,curve:'Cubic B-spline',
    build:buildDefaults,largeGrid:'workstation',multigrid:mg}
  if(shape==='cube') study.dimensions=[100,100,100]
  if(shape==='slender') study.dimensions=[192,18,24]
  const m=problem(study)
  study.radius=smoothingRadius(m)
  const start=performance.now()
  const result=optimize(m,study)
  const ms=Math.round(performance.now()-start)
  const {compliance,movement,residual,volumeFraction,triangles,paths,multigrid}=result
  assert.ok(paths.fixed && paths.loaded && result.originalFields && result.history.length===study.iterations)
  assert.ok(residual<=1.05e-6 && compliance>0 && movement>0 && fitsVolume(volumeFraction,study.fraction))
  if(mg) assert.ok(multigrid.solves>0 && result.cases.every(c=>c.multigridLevels>1))
  assert.notEqual(blockModule,null)
  return {ms,compliance,movement,residual,volumeFraction,triangles,cells:m.total,multigrid}
}
const samples=[[],[]]
for(const i of [0,1]) measure(16,!!i,'beam')
for(let k=0;k<runs;k++) {
  for(const i of mode==='multigrid'?[1]:k%2?[1,0]:[0,1]) {
    const r=measure(resolution,!!i)
    console.log(i?'Multigrid':'Standard',JSON.stringify(r))
    samples[i].push(r.ms)
  }
}
for(const list of samples) if(list.length) {
  list.sort((a,b)=>a-b)
  console.log('Median (ms)',(list[(runs-1)>>1]+list[runs>>1])/2)
}
console.log('Process peak RSS (MiB)',Math.round(process.resourceUsage().maxRSS/1024))
