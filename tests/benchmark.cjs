const fs = require('node:fs')
const vm = require('node:vm')
const assert = require('node:assert/strict')
const {execFileSync} = require('node:child_process')

// Only the elasticity solver changes. Both arms run today's full curve search.
const old = execFileSync('git',['show','ebde6a3:src/solid.js'],{encoding:'utf8'})
const source = name => fs.readFileSync('src/'+name+'.js','utf8')
const shared = ['geometry','build','reactions','ribs','optimize'].map(source).join('\n')
const engines = [old,source('solid')].map(solid =>
  vm.compileFunction(solid+'\n'+shared+'\nreturn {defaults,problem,optimize}')())
const samples = [[],[]]
let reference
for(let i=0;i<10;i++){
  const {defaults,problem,optimize}=engines[i%2]
  const config={...defaults,resolution:24,iterations:24,goal:'efficient'}
  const start=performance.now()
  const result=optimize(problem(config),config)
  const elapsed=performance.now()-start
  reference ??= result
  assert.deepEqual(result,reference)
  const trials=result.results.filter(row=>!row.variant)
  assert.ok(trials.length && result.history.length===24 && result.originalFields && result.residual<=1.05e-6)
  for(const rows of Map.groupBy(trials,row=>row.target).values()){
    assert.equal(rows.length,5)
    assert.equal(new Set(rows.map(row=>row.curve)).size,5)
  }
  samples[i%2].push(Math.round(elapsed))
}
console.log(process.version,reference.triangles,'triangles',reference.compliance,'N mm')
for(const [i,times] of samples.entries())
  console.log(i?'Current':'Previous',times,'ms, median',times.slice().sort((a,b)=>a-b)[2])
