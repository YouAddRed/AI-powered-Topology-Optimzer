(() => {
  const assert=(ok,message)=>{if(!ok) throw Error(message)}
  const near=(a,b)=>assert(Math.abs(a-b)<1e-8*Math.max(1,Math.abs(a),Math.abs(b)),a+' differs from '+b)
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
  near(s.volumeMM3,result.volume)
  assert(s.cases.length===2 && s.cases[0].motions.length===2 && s.cases[1].motions.length===1,'Lost a load case')
  assert(s.limitMet===false && s.movement===Math.max(...s.cases.map(c=>c.deflection)),'Missed movement violation')
  assert(s.residual<=1.05e-6 && Math.abs(2*s.energyNmm/s.compliance-1)<1e-5,'Imbalanced verification')
  assert(maps.difference.length===model.active.length && maps.difference.every(Number.isFinite) &&
    maps.difference.some(v=>v>0) && maps.strain.length===grid.active.length,'Invalid grid maps')
  assert(Math.max(...maps.stress)===s.maxVonMisesMPa && Math.max(...maps.strain)===s.maxAbsolutePrincipalMicrostrain,'Incorrect peaks')
  const lost=grid.active.slice()
  lost[0+grid.nx*(2+grid.ny*4)]=0
  let message=''
  try {applyContacts({...grid,active:lost},settings,model.pads)} catch(e){message=e.message}
  assert(message.includes('contact is missing'),'A missing support silently moved')
  return {movement:s.movement,residual:s.residual}
})()
