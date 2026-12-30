'use strict'

function repairSetup(c,stl,resolutions,preview=false) {
  const supports=c.points?.supports || []
  if(c.support==='points' && !supports.length)
    return {field:'support',error:'Choose where the part is held before running.'}
  if(c.goal==='movement' && !(Number.isFinite(c.limit) && c.limit>0))
    return {field:'limit',error:'Enter the largest movement you can accept in millimeters.'}
  for(const [i,l] of c.loads.entries()) {
    if(!validForce(l.vector))
      return {field:'force',index:i,error:'Set a nonzero force between 0.01 and 100,000,000 N for F'+(i+1)+'.'}
    if(l.paint && !l.paint.length)
      return {field:'moveForce',error:'Select an area or place a point for F'+(i+1)+'.'}
  }

  const distance=n=>Math.abs(n-c.resolution)
  const order=[...new Set([c.resolution,...resolutions])].sort((a,b)=>distance(a)-distance(b) || b-a)
  let blocked
  for(const resolution of order) {
    if(resolution!==c.resolution && [...supports,...c.loads].some(p=>p.cell && !p.anchorMM)) continue
    let field='resolution'
    try {
      const grid=designGrid({...c,resolution},stl)
      field='support'
      const points={supports:supports.map((p,i)=>regridPoint(p,grid,'fixed point '+(i+1)))}
      field='moveForce'
      const contacts=c.loads.map((l,i)=>regridLoad(regridPoint(l,grid,'F'+(i+1)),grid))
      const next={...c,resolution}
      const trial=repairContacts(next,grid,points,contacts)
      if(trial.error) {
        if(!blocked || blocked.field==='resolution') blocked=trial
        continue
      }
      if(next.ribs) {
        field='ribMode'
        try {checkRibSettings(trial.model,next.ribs)}
        catch(error) {
          if(!next.ribs.guide) throw error
          next.ribs={...next.ribs,guide:undefined}
          checkRibSettings(trial.model,next.ribs)
        }
      }
      if (!preview) return {config:next}
      const {nx,ny,nz,active,pitch}=grid
      const {side,pads,loads}=trial.model
      const markers=loads.map(({vector,count,magnitude,center,faceCount})=>({vector,count,magnitude,center,faceCount}))
      return {config:{...next,points},preview:{nx,ny,nz,active,pitch,side,pads,loads:markers}}
    } catch(error) {
      if(!blocked || (field!=='resolution' && blocked.field==='resolution')) blocked={field,error:error.message}
    }
  }
  if(blocked.field==='resolution' && c.interfaces?.length) blocked.field='pickMating'
  else if(blocked.field==='resolution') {
    blocked.error=stl
      ? 'No grid could represent this STL as one connected solid. Check its closed surfaces and narrow connections.'
      : 'No grid fits this shape. The thinnest side needs three cells within the selected grid budget.'
  }
  return blocked
}

function largestValidPatch(evaluate,patch,canShrink) {
  const blocked=m=>m.issue && !m.goalIssue
  const current=evaluate(patch)
  if(!canShrink || patch<=.05 || !blocked(current)) return {patch,model:current}
  let lo=5, hi=Math.round(100*patch), model=evaluate(.05)
  if(blocked(model)) return {patch,model:current}
  while(hi-lo>1) {
    const mid=Math.floor((lo+hi)/2), trial=evaluate(mid/100)
    if(blocked(trial)) hi=mid
    else {lo=mid;model=trial}
  }
  return {patch:lo/100,model}
}

function repairContacts(next,grid,points,contacts) {
  function fit(loads) {
    const evaluate=patch=>applyContacts(grid,{...next,loads,points,patch})
    const round=points.supports.length || loads.some(l=>!l.paint)
    let {patch,model}=largestValidPatch(evaluate,next.patch,round)
    if(model.goalIssue && !searchMaterial(next)) {
      const percent=Number.isFinite(next.fraction) ? Math.round(next.fraction*100) : model.minPercent
      next.fraction=clamp(percent,model.minPercent,model.maxPercent ?? 80)/100
      model=evaluate(patch)
    }
    if(!model.issue) {
      next.patch=patch
      next.loads=loads.map((l,i)=>l===contacts[i] ? next.loads[i] : l)
    }
    return model
  }

  let loads=contacts, model=fit(loads)
  if(!model.issue) return {model}
  const missing=model.loads.findIndex(l=>!l.count)
  if(missing>=0) return {field:'moveForce',index:missing,error:model.issue}
  const projected=l=>!l.cell && !l.anchorMM && !l.paint && !l.cellFaces
  const fixed=new Set(model.fixed)
  const overlaps=model.loads.map(l=>Array.from(l.weights.keys()).some(n=>fixed.has(n)))
  if(overlaps.some(Boolean)) {
    if(points.supports.length || loads.some((l,i)=>overlaps[i] && !projected(l)))
      return {field:'moveForce',index:overlaps.indexOf(true),error:model.issue}
    const axis=model.pads.find(p=>p.clamped).d
    const shift=distance=>contacts.map((l,i)=>{
      if(!overlaps[i]) return l
      const d=axisOf(l.face)
      if(d===axis) return {...l,face:(l.face[0]==='+'?'-':'+')+l.face[1]}
      const key=axis===[0,1,2].find(k=>k!==d) ? 'u' : 'v'
      const start=Math.round(l[key]*100)
      return {...l,[key]:clamp(50,start-distance,start+distance)/100}
    })
    loads=shift(50)
    model=fit(loads)
    if(!model.issue) {
      if(loads.some((l,i)=>overlaps[i] && l.face===contacts[i].face)) {
        let lo=0, hi=50
        while(hi-lo>1) {
          const mid=Math.floor((lo+hi)/2), moved=shift(mid)
          const trial=applyContacts(grid,{...next,points,loads:moved})
          if(trial.issue) lo=mid
          else {
            hi=mid
            model=trial
            next.loads=moved.map((l,i)=>overlaps[i] ? l : next.loads[i])
          }
        }
      }
      return {model}
    }
  }

  if(loads.length>1 && !model.forces[0].some(Boolean)) {
    const index=loads.findLastIndex(projected)
    if(index>=0) {
      const l=loads[index], span=paintDimensions(grid).filter((_,d)=>d!==axisOf(l.face))
      for(const [k,key] of ['u','v'].entries()) {
        const shift=Math.ceil(100/span[k])*(l[key]>.5?-1:1)
        const moved={...l,[key]:(Math.round(l[key]*100)+shift)/100}
        const candidate=fit(loads.map((p,i)=>i===index ? moved : p))
        if(!candidate.issue) return {model:candidate}
      }
    }
    return {field:'moveForce',error:model.issue}
  }
  const field=next.regions?.length ? 'addRegion' : model.minPercent>(model.maxPercent ?? 80) ? 'patch' : 'moveForce'
  return {field,error:model.issue}
}
