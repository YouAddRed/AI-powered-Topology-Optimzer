'use strict'

const assert=require('node:assert/strict')

module.exports=function ribFixture(shift,direction='-Z',holeX=16) {
  assert.ok(shift===0 || shift===1)
  const nx=40,ny=16,nz=4,y0=2+shift
  const active=new Uint8Array(nx*ny*nz),patch=[]
  for(let z=0;z<nz;z++) for(let y=0;y<12;y++) for(let x=0;x<nx;x++) {
    if((x+.5-holeX)**2+(y+.5-6)**2<4**2) continue
    const i=x+nx*(y0+y+ny*z)
    active[i]=1
    if(x>=14 && x<18 && y>=10) patch.push(i)
  }
  const grid={nx,ny,nz,pitch:1,active,fill:Float64Array.from(active)}
  grid.total=checkConnected(grid)
  const config={...defaults,dimensions:[nx,ny,nz],resolution:nx,support:'wall',
    face:'+X',force:10,direction,patch:.26,u:(y0+9)/ny,v:.5}
  const m=applyContacts(grid,config)
  assert.equal(m.issue,undefined)
  assert.deepEqual(m.loads[0].center,[nx,y0+9,2])
  assert.equal(m.loads[0].count,4)
  assert.equal(m.fixed.length,13*5)

  const model={nx:nx/2,ny:ny/2,nz:nz/2,pitch:2}
  model.pads=mapContactsToParentFaces(m.pads,model)
  return {model,config,m,patch}
}

function mapContactsToParentFaces(pads,model) {
  const parents=new Map()
  for(const {center,clamped} of pads) {
    const x=clamped ? 0 : model.nx-1
    const y=Math.floor(center[1]/2),z=Math.floor(center[2]/2)
    const code=6*(x+model.nx*(y+model.ny*z))+Number(!clamped)
    parents.set(code,{code,clamped,d:0,center:[clamped?0:model.nx,y+.5,z+.5]})
  }
  return [...parents.values()]
}

if(require.main===module) {
  require('./grid-benchmark.cjs')

  const fields=GridFields.prototype.fields
  let displacements
  GridFields.prototype.fields=function captureDisplacements(solutions,...args) {
    displacements=solutions
    return fields.call(this,solutions,...args)
  }
  const near=(a,b,tol)=>assert.ok(Math.abs(a-b)<=tol*Math.max(1,Math.abs(b)),a+' differs from '+b)
  const reference=[0,1].map(shift=>{
    const {model,config,m,patch}=module.exports(shift)
    assert.equal(patch.length,32)
    let uniform
    for(const method of ['uniform','adaptive']) {
      displacements=undefined
      const {summary,fields}=solveMeasured(model,config,m,()=>{},method)
      assert.ok(summary.residual<=1.05e-6)
      const [{cases:[{force,moment}]}]=supportReactions(m,m.fill,displacements)
      force.forEach((v,d)=>near(v,[0,0,10][d],1e-4))
      moment.forEach((v,d)=>near(v,[10*(11+shift),-400,0][d],1e-4))
      const stress=patch.map(i=>fields.stress[i])
      assert.ok(stress.every(v=>v>0 && Number.isFinite(v)))
      if(method==='uniform') uniform=[summary.movement,summary.compliance,...stress]
    }
    return uniform
  })
  reference[1].forEach((v,i)=>near(v,reference[0][i],1e-8))
}
