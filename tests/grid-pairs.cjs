'use strict'
const assert=require('node:assert/strict'),fs=require('node:fs'),v8=require('node:v8')
const {execFileSync}=require('node:child_process')
const {createHash}=require('node:crypto')
const balance=require('./grid-balance.cjs')
require('./grid-benchmark.cjs')
globalThis.blockWasm=fs.readFileSync('src/block.wasm').toString('base64')

const fixtures=[['Bracket',19],['Bracket',20],['Braced',21],['Braced',22],
  ['Bridge',27],['Bridge',28],['Bore',20],['Bore',21]]
const methods=['uniform','adaptive']
function freeze(name,resolution) {
  const stl=readSTL(Uint8Array.from(fs.readFileSync('examples/'+name+'.stl')).buffer)
  const config={...defaults,dimensions:stl.dims,resolution,goal:'volume',fraction:.7,
    iterations:10,curve:'Cubic B-spline',build:buildDefaults}
  const model=problem(config,stl)
  assert.ok(!model.issue,model.issue)
  config.radius=smoothingRadius(model)
  const {mesh,fields}=optimize(model,config)
  return {config,model,mesh,energy:fields.energy}
}

function check(method) {
  assert.ok(methods.includes(method))
  const {config,model,mesh,energy}=v8.deserialize(fs.readFileSync(0))
  const report=solvedCase,solutions=[]
  let measured
  solvedCase=(m,k,solved,u,fill)=>{
    measured=m
    solutions[k]=u
    return report(m,k,solved,u,fill)
  }
  const start=performance.now()
  const {summary:s,maps}=verifyShape(model,config,mesh,energy,()=>{},method)
  const ms=performance.now()-start
  assert.ok(blockModule && s.residual<=1.05e-6 && Math.abs(2*s.energyNmm/s.compliance-1)<1e-5)
  assert.equal(s.cases.length,config.secondary?2:1)
  const {fill,fixed,forces,pads}=measured
  const patch=pads.filter(p=>!p.clamped).map(p=>Math.floor(p.code/6))
  assert.ok(patch.length && patch.every(i=>fill[i]>0 && maps.stress[i]>0))
  const contactMPa=patch.reduce((sum,i)=>sum+maps.stress[i],0)/patch.length
  const hash=createHash('sha256').update(fill).update(Uint32Array.from(fixed))
    .update(Uint32Array.from(pads,p=>p.code)).update(forces[0])
  const primary=hash.copy().digest('hex')
  if(forces.length>1) hash.update(forces[1])
  const cases=balance(measured,solutions).map(({forceError,momentError},i)=>
    ({forceError,momentError,movement:s.cases[i].deflection,steps:s.cases[i].steps}))
  return {ms,primary,all:hash.digest('hex'),active:s.activeCells,elements:s.elements,
    residual:s.residual,movement:s.movement,contactMPa,faces:patch.length,cases}
}

if(require.main!==module) { module.exports=freeze; return }

if(process.argv[2]==='check') {
  console.log(JSON.stringify(check(process.argv[3])))
  return
}

const repeats=Number(process.argv[2]??5)
assert.ok(Number.isInteger(repeats) && repeats>=1)
for(const [name,resolution] of fixtures) {
  const frozen=freeze(name,resolution),starting=frozen.model.active.length
  const selected=firstGridCheck(starting,frozen.config.goal)
  let primary
  for(const loads of [1,2]) {
    frozen.config.secondary=loads===1 ? 0 : .35
    const input=v8.serialize(frozen),seen=new Map()
    for(let trial=0;trial<=repeats;trial++) {
      for(const method of methods) {
        const output=execFileSync(process.execPath,[__filename,'check',method],{input})
        const {ms,...result}=JSON.parse(output)
        if(!trial) seen.set(method,result)
        primary??=result.primary
        assert.equal(primary,result.primary)
        assert.equal(result.all,seen.get(methods[0]).all)
        assert.deepEqual(result,seen.get(method))
        if(trial) console.log(JSON.stringify({name,resolution,starting,selected,loads,trial,method,ms,...result}))
      }
      methods.reverse()
    }
    assert.ok(seen.get('adaptive').elements<=seen.get('uniform').elements)
  }
}
