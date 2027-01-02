'use strict'
// Compare adaptive split masks on identical measured geometry and contacts.
const assert=require('node:assert/strict'),fs=require('node:fs')
const freeze=require('./grid-pairs.cjs')
const rib=require('./rib-fixture.cjs'),balance=require('./grid-balance.cjs')
const standard=refinementError,assemble=adaptiveMatrix,report=solvedCase

// Record provisional work without changing the residual estimate.
function weighted(policy,grid,split,cells,progress,detail,starts) {
  const work=new Float64Array(grid.fill.length)
  adaptiveMatrix=(...args)=>{
    const matrix=assemble(...args),expand=matrix.expand
    matrix.expand=x=>{
      const u=expand(x),e=cells.energies(u)
      for(let i=0;i<e.length;i++) work[i]+=e[i]*grid.fill[i]
      return u
    }
    return matrix
  }
  let score
  try { score=standard(grid,split,cells,progress,detail,starts) }
  finally { adaptiveMatrix=assemble }
  const {nx,ny}=grid
  const sum=new Float64Array(split.length),peak=new Float64Array(split.length)
  for(let i=0;i<work.length;i++) if(work[i]>0) {
    const p=Math.floor(i%nx/2)+nx/2*(Math.floor(i/nx/2)%(ny/2)+ny/2*Math.floor(i/(nx*ny*2)))
    sum[p]+=work[i]
    peak[p]=Math.max(peak[p],work[i])
  }
  // Scale by the peak alone or relative to the parent mean, including
  // empty children. The relative factor is between 1 and sqrt(8).
  for(let p=0;p<score.length;p++) if(sum[p])
    score[p]*=Math.sqrt(policy==='peak'?peak[p]:8*peak[p]/sum[p])
  return score
}

function solve({model,config,m},policy) {
  const u=[]
  refinementError=policy==='peak' || policy==='relative'?weighted.bind(null,policy):standard
  solvedCase=(grid,k,solved,x,fill)=>{
    u[k]=x
    return report(grid,k,solved,x,fill)
  }
  const start=performance.now()
  const method=policy==='relative' || policy==='peak'?'adaptive':policy
  const {summary:s,fields}=solveMeasured(model,config,m,()=>{},method)
  refinementError=standard
  solvedCase=report
  const ms=performance.now()-start
  assert.ok(blockModule && s.residual<=1.05e-6 && Math.abs(2*s.energyNmm/s.compliance-1)<1e-5)
  const [{forceError,momentError}]=balance(m,u)
  assert.equal(traceContacts(m,m.fill).cells,s.activeCells)
  return {fields,s,metrics:{ms,forceError,momentError,residual:s.residual,
    elements:s.elements,dof:3*s.freeNodes,movement:s.movement}}
}

function compare({fields,s,metrics},ref,regions) {
  const {stress,energy}=fields
  const movementError=100*(s.movement/ref.s.movement-1)
  let pathError=0
  for(let i=0;i<energy.length;i++)
    pathError+=50*Math.abs(energy[i]/s.energyNmm-ref.fields.energy[i]/ref.s.energyNmm)
  const errors={}
  for(const [key,indices] of Object.entries(regions)) {
    assert.ok(indices.length)
    let norm=0,diff=0,total=0
    for(const i of indices) {
      norm+=ref.fields.stress[i]**2
      diff+=(stress[i]-ref.fields.stress[i])**2
      total+=stress[i]
    }
    errors[key]=100*Math.sqrt(diff/norm)
    if(key==='patch') errors.patchMPa=total/indices.length
  }
  return {...metrics,movementError,pathError,...errors}
}

function detail(name,sample,extra=false) {
  const {config,model,mesh}=sample
  if(mesh) sample.m=applyContacts(refinedGrid(model,mesh,true),config,model.pads)
  const {m}=sample
  assert.equal(m.issue,undefined)
  const input=structuredClone({fill:m.fill,fixed:m.fixed,forces:m.forces,pads:m.pads})
  const ref=solve(sample,'uniform')
  const cells=Array.from(m.fill.keys()).filter(i=>m.fill[i]>0)
  const hot=cells.sort((a,b)=>ref.fields.stress[b]-ref.fields.stress[a]).slice(0,Math.ceil(cells.length*.05))
  const region=clamped=>m.pads.filter(p=>!!p.clamped===clamped).map(p=>Math.floor(p.code/6))
  const regions={hot,clamp:region(true),patch:sample.patch??region(false)}
  let count,baseline
  const policies=extra ? ['uniform','adaptive','detail','bending'] :
    ['uniform','adaptive','relative','peak','detail','bending']
  for(const policy of policies) {
    const run=policy==='uniform'?ref:solve(sample,policy)
    const row=compare(run,ref,regions)
    if(policy==='adaptive') {
      count=run.s.elements
      baseline=row
    }
    assert.deepEqual({fill:m.fill,fixed:m.fixed,forces:m.forces,pads:m.pads},input)
    if(policy==='relative' || policy==='peak') assert.ok(Math.abs(run.s.elements-count)<7)
    console.log(JSON.stringify({name,policy,...row}))
    if(policy==='bending') {
      assert.ok(Math.abs(row.movementError)<.1,name+' missed the bending movement target')
      assert.ok(row.hot<.5,name+' missed the hot-cell stress target')
      assert.ok(row.elements<=.8*ref.s.elements && row.dof<ref.metrics.dof,name+' failed to reduce the grid')
      if(!extra) assert.ok(row.dof<=.8*ref.metrics.dof,name+' saved fewer than 20% of the free components')
    }
    if(policy==='detail' && !extra) {
      assert.ok(run.s.refinedParents && run.s.coarseParents && row.elements>count && row.elements<ref.s.elements,name)
      assert.ok(Math.abs(row.movementError)<.1,name+' missed the 0.1% movement target')
      for(const key of ['hot','clamp','patch','pathError'])
        assert.ok(row[key]<=baseline[key],name+' regressed on '+key+' '+row[key]+' vs '+baseline[key])
    }
  }
}
detail('rib',rib(0))
detail('shift',rib(1))
for(const [name,size] of [['Bracket',19],['Bracket',20],['Braced',21],['Braced',22]])
  detail(name+size,freeze(name,size))
if(process.argv.includes('--extended')) {
  detail('lateral',rib(0,'-Y',15),true)
  detail('axial',rib(1,'-X',17),true)
  for(const [name,size] of [['Bridge',27],['Bore',20],['Bracket',21],['Braced',23]])
    detail(name+size,freeze(name,size),true)
  detail('beam',require('./grid-benchmark.cjs')('beam'),true)
}
