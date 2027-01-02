(() => {
  const assert=(ok,message)=>{if(!ok) throw Error(message)}
  const near=(a,b)=>assert(Math.abs(a-b)<1e-8*Math.max(1,Math.abs(a),Math.abs(b)),a+' differs from '+b)
  // Same two-cell window on both grids. The worst cell has little material.
  const shape={nx:3,ny:2,nz:1,pitch:2}
  const coarse={stress:[9,2,6,0,0,0],fill:[1,1,.5,0,0,0]}
  const fineFields={stress:new Float32Array(48),fill:new Float32Array(48)}
  for(const [i,v,w] of [[0,7,1],[2,3,1],[5,20,.125]]){
    fineFields.stress[i]=v
    fineFields.fill[i]=w
  }
  const peaks=stressComparison(shape,coarse,fineFields)
  assert(peaks.design.centerMM.join()==='1,1,1' && peaks.checked.centerMM.join()==='5.5,0.5,0.5','Cell coordinates')
  near(peaks.checked.fillFraction,.125)
  near(peaks.checked.stressMPa,20)
  near(peaks.distanceMM,Math.hypot(4.5,.5,.5))
  const box=peaks.checked.region
  assert(box.minMM.join()==='2,0,0' && box.sizeMM.join()==='4,4,2','Edge box must stay in the model')
  near(box.designMeanMPa,5/1.5)
  near(box.checkedMeanMPa,5.5/1.125)
  near(peaks.design.region.checkedMeanMPa,5)
  assert(!stressComparison(shape,coarse,{...fineFields,stress:new Float32Array(48)}),'No peak on an unloaded grid')
  const settings={...defaults,resolution:16,iterations:12,goal:'volume',fraction:.4,
    secondary:.4,curve:'Auto',points:{supports:[{face:'-X',cell:[0,1,2]}]},
    loads:[{vector:[30,-4,-150],paint:[[6*(15+16*(1+4*3))+1,0x203fbef0,0x90008803]]},
      {vector:[0,23,-50],face:'+Z',cell:[8,2,6]}]}
  const model=problem(settings),result=optimize(model,settings)
  const grid=refinedGrid(model,result.mesh)
  const fine=applyContacts(grid,settings,model.pads)
  assert(!fine.issue && fine.forces.length===2 && fine.pads.some(p=>p.clamped),'Missing contacts')
  for(const [i,load] of model.loads.entries()){
    const next=fine.loads[i]
    near(next.count,load.count*4)
    for(let d=0;d<3;d++) near(next.center[d],load.center[d]*2)
  }
  for(const [k,f] of model.forces.entries()) for(let d=0;d<3;d++){
    const sum=force=>force.reduce((a,b,i)=>i%3===d?a+b:a,0)
    near(sum(f),sum(fine.forces[k]))
  }
  const check=verifyShape(model,{...settings,goal:'movement',limit:1e-10},result.mesh,result.fields.energy)
  const {summary:s,maps}=check
  const bending=verifyShape(model,settings,result.mesh,result.fields.energy,undefined,'bending')
  assert(bending.maps.refinement && bending.summary.freeNodes<s.freeNodes,'No constrained nodes')
  assert(bending.summary.cases.length===2 && bending.summary.residual<=1.05e-6,'Lost bending load case')
  near(bending.summary.volumeMM3,s.volumeMM3)
  for(const [i,c] of s.cases.entries()) {
    const b=bending.summary.cases[i]
    assert(b.motions.length===c.motions.length && Math.abs(b.deflection/c.deflection-1)<.001,
      'Bending changed load case '+i)
  }
  assert(Math.abs(bending.summary.movement/s.movement-1)<.001,'Bending check moved too far')
  near(s.volumeMM3,result.volume)
  assert(s.cases.length===2 && s.cases[0].motions.length===2 && s.cases[1].motions.length===1,'Lost a load case')
  assert(s.limitMet===false && s.movement===Math.max(...s.cases.map(c=>c.deflection)),'Missed movement violation')
  assert(s.residual<=1.05e-6 && Math.abs(2*s.energyNmm/s.compliance-1)<1e-5,'Imbalanced verification')
  assert(maps.difference.length===model.active.length && maps.difference.every(Number.isFinite) &&
    maps.difference.some(v=>v>0) && maps.strain.length===grid.active.length,'Invalid grid maps')
  assert(Math.max(...maps.stress)===s.maxVonMisesMPa && Math.max(...maps.strain)===s.maxAbsolutePrincipalMicrostrain,'Incorrect peaks')
  const verifyAdaptive=()=>verifyShape(model,{...settings,goal:'movement',limit:1e-10},result.mesh,result.fields.energy,undefined,'adaptive')
  function checkKernel() {
    const allocate=blockWorkspace,compiled=blockModule
    const calls=[]
    try {
      blockWorkspace=(...args)=>{
        const workspace=allocate(...args)
        assert(workspace,'Missing adaptive WebAssembly workspace')
        const index=calls.push(0)-1
        return {...workspace,multiply(){ calls[index]++; workspace.multiply() }}
      }
      const accelerated=verifyAdaptive()
      assert(calls.length===2 && calls.every(n=>n>0),'Both adaptive solves must use the kernel')
      blockWorkspace=allocate
      blockModule=null
      const fallback=verifyAdaptive()
      assert(JSON.stringify(accelerated.summary)===JSON.stringify(fallback.summary),'Adaptive summaries differ')
      for(const key of ['refinement','stress','strain','difference']) {
        const a=accelerated.maps[key],b=fallback.maps[key]
        assert(a.length===b.length && a.every((v,i)=>v===b[i]),'Adaptive kernel changed '+key)
      }
      return accelerated
    } finally {
      blockWorkspace=allocate
      blockModule=compiled
    }
  }
  const adaptive=globalThis.blockWasm ? checkKernel() : verifyAdaptive()
  const {summary:a,maps:{refinement}}=adaptive
  near(s.volumeMM3,a.volumeMM3)
  assert(a.residual<=1.05e-6 && a.limitMet===false && a.cases.length===2,'Incorrect adaptive load cases')
  assert(a.coarseParents>0 && a.refinedParents>0 && a.freeNodes<s.freeNodes && a.elements<s.elements,'No local savings')
  assert(model.pads.every(p=>refinement[Math.floor(p.code/6)]),'A contact was coarsened')
  assert(a.compliance<=s.compliance*1.00001 && a.compliance>s.compliance*.98,'Unexpected energy on mixed grid')
  near(2*a.energyNmm,a.compliance)
  const matrix=adaptiveMatrix(fine,refinement)
  for(const force of fine.forces) {
    const restored=matrix.expand(matrix.reduce(force))
    // Contact nodes remain independent when a load crosses a parent edge.
    for(let n=0;n<force.length;n++) if(force[n]) near(restored[n],force[n])
  }
  const moment=(m,f)=>{
    const sy=m.nx+1,sz=sy*(m.ny+1),sum=[0,0,0]
    for(let n=0;n<f.length/3;n++){
      const p=[n%sy,Math.floor(n/sy)%(m.ny+1),Math.floor(n/sz)]
      for(let i=0;i<3;i++) {
        const j=(i+1)%3,k=(i+2)%3
        sum[i]+=m.pitch*(p[j]*f[3*n+k]-p[k]*f[3*n+j])
      }
    }
    return sum
  }
  model.forces.forEach((f,k)=>moment(model,f).forEach((v,i)=>near(moment(fine,fine.forces[k])[i],v)))
  function missing(x,y,z,where) {
    const lost=grid.active.slice()
    lost[x+grid.nx*(y+grid.ny*z)]=0
    let message=''
    try {applyContacts({...grid,active:lost},settings,model.pads)} catch(e){message=e.message}
    assert(message.includes('1 contact face') && message.includes(where) && message.includes('empty'),message || 'Moved a contact')
  }
  missing(0,2,4,'support on -X at X 0, Y 11.25, Z 20.25 mm')
  missing(16,4,13,'load 2 on +Z at X 74.25, Y 20.25, Z 63 mm')
  const covered={...grid,active:grid.active.slice().fill(1)}
  let reason=''
  const internal={...model.pads[0],center:[1,1.5,2.5],code:model.pads[0].code+6}
  try {applyContacts(covered,settings,[internal])} catch(e){reason=e.message}
  assert(reason.includes('inside the part'),reason || 'Buried support accepted')
  return {movement:s.movement,residual:s.residual}
})()
