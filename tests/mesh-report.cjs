'use strict'
const fs=require('node:fs'),assert=require('node:assert/strict')
const input=fs.readFileSync(process.argv[2],'utf8').trim().split(/\r?\n/).map(s=>JSON.parse(s))
const stats=(runs,key,scale=1)=>{
  const v=runs.map(r=>r[key]/scale).sort((a,b)=>a-b)
  assert.equal(v.length,5)
  assert.ok(v.every(x=>Number.isFinite(x) && x>=0))
  return {median:v[2],range:v[2].toFixed(1)+' ['+v[0].toFixed(1)+', '+v[4].toFixed(1)+']'}
}
const policies=['uniform','adaptive','1','2']
const rows=[]
const worst=Object.fromEntries(policies.map(p=>[p,{movement:0,compliance:0}]))
const failures={'1':[],'2':[]}
for(const shape of ['beam','bridge','rib','shift']) {
  let full,base
  for(const policy of policies) {
    const runs=input.filter(r=>r.shape===shape && r.policy===policy)
    assert.deepEqual(runs.map(r=>r.trial),[1,2,3,4,5])
    const r=runs[0],time=stats(runs,'elapsedMS'),peak=stats(runs,'peakKiB',1024)
    full??=r
    const error=k=>100*Math.abs(r[k]/full[k]-1)
    for(const k of ['movement','compliance']) {
      assert.ok(Number.isFinite(error(k)))
      worst[policy][k]=Math.max(worst[policy][k],error(k))
    }
    if(policy==='adaptive') base={...r,time,peak}
    if(failures[policy]) {
      for(const key of ['movement','compliance']) {
        if(error(key)>100*Math.abs(base[key]/full[key]-1)+.1)
          failures[policy].push(shape+' '+key)
      }
      if(time.median>base.time.median*1.1) failures[policy].push(shape+' time')
      if(peak.median>base.peak.median*1.1) failures[policy].push(shape+' memory')
    }
    rows.push({shape,policy,elements:r.elements,unknowns:r.dof,mm:r.movement.toPrecision(8),
      Nmm:r.compliance.toPrecision(8),'move%':error('movement').toFixed(5),'work%':error('compliance').toFixed(5),
      patchMPa:r.patchMPa?.toFixed(5),residual:r.residual.toExponential(3),ms:time.range,
      planMS:Math.round(stats(runs,'setupMS').median),peakMiB:peak.range})
  }
}
console.table(rows)
for(const policy of ['1','2']) {
  const gain=k=>100*(1-worst[policy][k]/worst.adaptive[k])
  if(Math.max(gain('movement'),gain('compliance'))<20) failures[policy].push('worst error')
  console.log('Layers',policy,'movement gain %',gain('movement'),'compliance gain %',gain('compliance'),
    'failed checks',failures[policy])
}
