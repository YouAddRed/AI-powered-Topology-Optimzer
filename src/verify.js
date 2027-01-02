'use strict'

function fieldSummary(fields) {
  const {energy,stress,strain}=fields
  let energyNmm=0,maxVonMisesMPa=0,maxAbsolutePrincipalMicrostrain=0
  for(let i=0;i<energy.length;i++) {
    energyNmm+=energy[i]
    maxVonMisesMPa=Math.max(maxVonMisesMPa,stress[i])
    maxAbsolutePrincipalMicrostrain=Math.max(maxAbsolutePrincipalMicrostrain,strain[i])
  }
  return {energyNmm,maxVonMisesMPa,maxAbsolutePrincipalMicrostrain}
}

// Each grid reports a cell maximum. Compare both neighborhoods in the
// same model coordinates, even when the maximum moves to another member.
function stressComparison({nx,ny,nz,pitch},design,checked,ratio=2) {
  const size=[nx,ny,nz].map(n=>Math.min(n,2))
  function mean({stress,fill},scale,lo) {
    let sum=0,weight=0
    for(let z=0;z<size[2]*scale;z++) for(let y=0;y<size[1]*scale;y++){
      const row=lo[0]*scale+nx*scale*(lo[1]*scale+y+ny*scale*(lo[2]*scale+z))
      for(let x=0;x<size[0]*scale;x++){
        weight+=fill[row+x]
        sum+=fill[row+x]*stress[row+x]
      }
    }
    return weight ? sum/weight : null
  }
  function peak({stress,fill},scale) {
    let i=-1
    for(let j=0;j<stress.length;j++) if(fill[j]>0 && stress[j]>0 && (i<0 || stress[j]>stress[i])) i=j
    if(i<0) return null
    const w=nx*scale,h=ny*scale
    const cell=[i%w,Math.floor(i/w)%h,Math.floor(i/(w*h))]
    const centerMM=cell.map(v=>(v+.5)*pitch/scale)
    const lo=[nx,ny,nz].map((n,d)=>Math.min(n-size[d],2*Math.floor(cell[d]/(2*scale))))
    return {centerMM,fillFraction:fill[i],stressMPa:stress[i],region:{
      minMM:lo.map(v=>v*pitch),sizeMM:size.map(v=>v*pitch),
      designMeanMPa:mean(design,1,lo),checkedMeanMPa:mean(checked,ratio,lo)
    }}
  }
  const a=peak(design,1),b=peak(checked,ratio)
  if(!a || !b) return null
  return {design:a,checked:b,distanceMM:Math.hypot(...a.centerMM.map((v,d)=>v-b.centerMM[d]))}
}

function adaptiveCheck(method) {
  return method==='adaptive' || method==='detail' || method==='bending'
}

function verifyShape(model,config,mesh,energy,progress=()=>{},method='uniform') {
  const grid=refinedGrid(model,mesh,adaptiveCheck(method))
  return verifyOnGrid(model,config,grid,energy,progress,method)
}

function compareLayerAxes(model,config,fill,progress=()=>{}) {
  const active=Uint8Array.from(fill,v=>Number(v>0))
  const total=checkConnected({...model,active})
  return [...'XYZ'].map((name,axis)=>{
    const m={...model,active,fill,total,transverse:{...model.transverse,axis}}
    progress({name})
    const {summary}=solveMeasured(model,config,m,p=>progress({name,...p}),'design')
    const {movement,limitMet,compliance,residual,layerStress,maxVonMisesMPa}=summary
    return {axis:name,movement,limitMet,compliance,residual,maxVonMisesMPa,
      tensionMPa:layerStress.tensionMPa[axis],shearMPa:layerStress.shearMPa[axis]}
  })
}

function solveMeasured(model,config,m,progress,method) {
  const adaptive=adaptiveCheck(method)
  const {nx,ny,nz,pitch,fill}=m
  if(m.weight) m={...m,forces:caseForces(m,fill)}
  const recovery=adaptive && new GridFields(m,m.fixed)
  const plan=adaptive && refinementPlan(model,m,recovery,progress,method)
  const matrix=adaptive && adaptiveMatrix(m,plan.split,method==='bending')
  const solver=adaptive ? adaptiveSolver(matrix) : new Elasticity(m,m.fixed)
  if(!adaptive) solver.assemble(fill)
  const cells=recovery || solver.cells
  const work=new Float64Array(fill.length),solutions=[]
  const cases=m.forces.map((force,k)=>{
    const rhs=adaptive ? matrix.reduce(force) : force
    const start=adaptive && plan.starts[k]
    const x=adaptive ? matrix.initial(start) : new Float64Array(rhs.length)
    const solved=solver.solve(rhs,x,1e-6,3200*Math.max(1,nx/48,ny/48,nz/48),
      steps=>progress({load:k+1,steps}))
    const u=adaptive ? matrix.expand(x,start) : x
    solutions.push(u)
    const e=cells.energies(u)
    for(let i=0;i<work.length;i++) work[i]+=e[i]*fill[i]
    return solvedCase(m,k,solved,u,fill)
  })
  const layerStress=m.transverse ? {} : undefined
  const fields=cells.fields(solutions,fill,work,layerStress)
  const movement=Math.max(...cases.map(c=>c.deflection))
  const summary={
    method,grid:[nx,ny,nz],cellSizeMM:pitch,activeCells:m.total,
    elements:adaptive ? plan.elements : m.total,
    freeNodes:adaptive ? matrix.masterCount : solver.inv.reduce((count,v,i)=>count+Number(i%3===0 && v>0),0),
    volumeMM3:fill.reduce((a,b)=>a+b,0)*pitch**3,
    compliance:cases.reduce((a,b)=>a+b.compliance,0),movement,cases,
    residual:Math.max(...cases.map(c=>c.residual)),...fieldSummary(fields)
  }
  if(adaptive) {
    summary.refinedParents=plan.refined
    summary.coarseParents=plan.coarse
  }
  if(layerStress) summary.layerStress=layerStress
  if(!(Math.abs(2*summary.energyNmm/summary.compliance-1)<1e-4))
    throw Error('Internal energy and external work disagree. Try a finer design grid.')
  if(config.goal==='movement') summary.limitMet=movement<=config.limit
  return {summary,fields,plan}
}

function analyzeTrim(model,config,mesh,volume,original,progress=()=>{}) {
  const fill=meshFill(model,mesh,volume,true)
  if (model.interfaces) {
    if (mesh.interfaces?.length!==model.interfaces.patches.length)
      throw Error('The mating face check is incomplete.')
    if (model.empty && fill.some((v,i)=>model.empty[i] && v>1e-7))
      throw Error('Restoring a mating face would fill a reserved clearance.')
    if (config.goal==='volume' && volume>config.fraction*model.total*model.pitch**3*(1+1e-6))
      throw Error('Restoring the mating faces would exceed your material budget. Try a finer grid or more material.')
  }
  const contacts=traceContacts(model,fill)
  // Keep the original load weights and constraints. Expanded ribs can leave
  // material in cells outside the imported part's center-sampled mask.
  const active=Uint8Array.from(fill,v=>Number(v>0))
  const measured={...model,active,fill,total:contacts.cells}
  const {summary}=solveMeasured(model,config,measured,progress,'design')
  const removedMM3=Math.max(0,original.volume-volume)
  const density=config.build?.filament?.densityGPerCM3 ?? config.densityGPerCM3
  const trim={...summary,contacts,originalMovement:original.movement,removedMM3}
  if(mesh.interfaces) {
    trim.interfaces=mesh.interfaces
    trim.addedMM3=Math.max(0,volume-original.volume)
  }
  if(density) {
    trim.massG=volume*density/1000
    trim.removedG=removedMM3*density/1000
  }
  return trim
}

function inspectAlternative(model,config,design,score,progress=()=>{}) {
  if(score.rib?.expand) model=ribDomain(model,design.density)
  const {mesh,fill}=surface(model,design.density,score.curve,design.fraction)
  const {volume,triangles}=validateMesh(mesh)
  if(triangles!==score.triangles || !(Math.abs(volume/score.volume-1)<1e-7))
    throw Error('This surface differs from the saved trial.')
  const total=fill.reduce((n,v)=>n+Number(v>0),0)
  const {fields,summary}=solveMeasured(model,config,{...model,fill,total},progress,'design')
  if(!(Math.abs(summary.compliance/score.compliance-1)<1e-6) || summary.limitMet===false)
    throw Error('The new solve could not reproduce this trial under your loads.')
  const walls=config.build && (config.build.requireWalls
    ? requiredWalls(mesh,wallTarget(config.build)) : wallCheck(mesh,config.build.wall))
  if(config.build?.requireWalls && (!walls.tested || walls.thin))
    throw Error('The new surface failed the wall check.')
  return {mesh,fill:Float32Array.from(fill),fields,summary,walls}
}

function verifyOnGrid(model,config,grid,energy,progress,method) {
  const m=applyContacts(grid,config,model.pads)
  if(m.issue) throw Error(m.issue)
  const {nx,ny,fill}=grid
  const {summary,fields,plan}=solveMeasured(model,config,m,progress,method)
  // Sum all eight children before comparing energy over the same physical region.
  const difference=new Float32Array(energy.length)
  for(let i=0;i<difference.length;i++) {
    const x=i%model.nx,y=Math.floor(i/model.nx)%model.ny,z=Math.floor(i/(model.nx*model.ny))
    const first=2*(x+nx*(y+ny*z))
    let sum=0
    for(let j=0;j<8;j++) sum+=fields.energy[first+(j&1)+nx*((j>>1&1)+ny*(j>>2))]
    difference[i]=Math.abs(sum-energy[i])
  }
  const maps={difference,stress:fields.stress,strain:fields.strain,fill:Float32Array.from(fill)}
  if(plan) maps.refinement=plan.split
  return {summary,maps}
}
