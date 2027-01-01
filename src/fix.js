'use strict'

let fixState
const previousInputs = new Map()
const settingNames = {
  E3:'Across-layer modulus',nu13:'Poisson’s ratio ν₁₃',G13:'Interlayer shear modulus',
  pressureMPa:'Pressure',torqueNmm:'Torque',
  backingDepth:'Face backing',pickMating:'Mating faces',
  layerTensionMPa:'Layer tension',layerShearMPa:'Layer shear',
  x:'Width X', y:'Depth Y', z:'Height Z', resolution:'Grid', patch:'Point diameter', wallLoss:'Measured wall loss',
  fraction:'Material kept', goal:'Design goal', limit:'Movement limit', curve:'Surface',
  ribMode:'Curved ribs', extraVolume:'Extra volume', angle:'Overhang limit', wall:'Thickness',
  nozzle:'Nozzle', lineWidth:'Line width', wallLines:'Wall lines', printLayer:'Layer height',
  filamentDensity:'Density', E:'Modulus', nu:'Poisson’s ratio', yieldStrength:'Yield strength',
  iterations:'Iterations', support:'Hold fixed', moveForce:'Contact', addRegion:'Reserved regions'
}
const settingUnit = {
  pressureMPa:' MPa',torqueNmm:' N·mm',E3:' MPa',G13:' MPa',
  layerTensionMPa:' MPa',layerShearMPa:' MPa',
  x:' mm',y:' mm',z:' mm',resolution:' cells',patch:'%',fraction:'%',limit:' mm',extraVolume:'%',wallLoss:' mm',
  angle:'°',wall:' mm',nozzle:' mm',lineWidth:' mm',printLayer:' mm',filamentDensity:' g/cm³',
  E:' MPa',yieldStrength:' MPa'
}

function resetFix() {
  if (!fixState) return
  if (view.gap) {
    view.gap=null
    view.draw()
  }
  if (fixState.kind==='checking') fixState.job.terminate()
  if (!model && !worker) $('vectors').inert = false
  fixState = null
  $('fixPanel').hidden = true
  $('run').hidden = false
  for(const field of $('study').querySelectorAll('.suggested')) field.classList.remove('suggested')
  $('fixChanges').replaceChildren()
  $('notice').classList.remove('inSetup')
}

function focusSetting(id,index) {
  if (worker) return
  if (index!==undefined && selected!==index) selectForce(index)
  let target = $(id)
  if (model && ['chooseCells','paintForce','moveForce'].includes(id)) {
    selectTool({chooseCells:'cells',paintForce:'paint',moveForce:'load'}[id])
    return
  }
  if (!target || target.matches(':disabled') || target.closest('[hidden]')) target = $('resolution')
  const group = target.closest('details')
  if (group) group.open = true
  target.focus({preventScroll:true})
  target.scrollIntoView({block:'center'})
}

function showFix(state) {
  const {kind,title,reason,changes=[]} = state
  if (fixState?.kind==='applied') {
    state.before=fixState.before
    state.accepted=fixState.changes
  }
  fixState = state
  $('testMaterial').hidden = !state.trials
  if (state.trials) $('testMaterial').textContent='Test '+state.trials.join('%, then ')+'%'+
    (state.trials.length>1 ? ' if needed' : '')
  const ready = kind==='ready', applied = kind==='applied'
  $('fixPanel').dataset.kind = kind
  $('fixTitle').textContent = title
  $('fixReason').textContent = reason
  $('fixReason').hidden = !reason
  $('fixChanges').replaceChildren(...changes.map(change=>{
    if (ready) $(change.id).classList.add('suggested')
    const line = document.createElement('button')
    line.type = 'button'
    line.textContent = change.text
    line.title = 'Show this setting'
    line.onclick = ()=>focusSetting(change.id,change.index)
    return line
  }))
  $('fixChanges').hidden = applied || !changes.length
  $('autoFix').hidden = !ready
  $('autoFix').textContent = state.solved && state.values.fraction ? 'Use '+state.values.fraction+'% design' :
    state.solved ? 'Use '+state.values.limit+' mm limit' :
    state.wallOffer ? 'Set '+state.values.wall+' mm' : 'Auto-fix'
  $('fixRun').hidden = !ready || !!state.solved
  $('fixRun').textContent = state.wallOffer ? 'Set & retry' : state.retry ? 'Fix & retry' : 'Fix & run'
  $('undoFix').hidden = !state.before
  $('showProblem').hidden = kind!=='manual'
  const pick = model && {chooseCells:'Select cells for',paintForce:'Paint',moveForce:'Move'}[state.field]
  $('showProblem').textContent = pick ? pick+' F'+((state.index ?? selected)+1) :
    'Show '+(settingNames[state.field] || 'setting').toLowerCase()
  $('run').hidden = ready || (kind!=='applied' && $('run').disabled)
  $('fixPanel').hidden = false
  if (!$('notice').hidden) $('notice').classList.add('inSetup')
}

function manualFix(reason,field,index) {
  showFix({kind:'manual',title:'Check this setting',reason,field,index})
}

function previewFix(values, nextLoads, reason, options={}) {
  const changes = []
  for (const [id,value] of Object.entries(values)) {
    const input = $(id)
    const describe = v => {
      if (input.options && id!=='resolution') return [...input.options].find(o=>o.value===v)?.textContent || v
      return v==='' ? 'blank' : v+(settingUnit[id]||'')
    }
    if (input.value!==String(value)) changes.push({id,text:settingNames[id]+'  '+describe(input.value)+' → '+describe(String(value))})
  }
  nextLoads.forEach((load,index)=>{
    const before = loads[index], name = 'F'+(index+1)
    const row = $('forceList').children[index]
    const invalid = row.querySelector('input:invalid') || (selected===index && !$('force').validity.valid)
    if (invalid || load.vector.some((n,d)=>n!==before.vector[d])) {
      const fmt = v => v.map(n=>+n.toPrecision(7)).join(', ')+' N'
      changes.unshift({id:'force',index,text:name+'  '+(invalid?'invalid':fmt(before.vector))+' → '+fmt(load.vector)})
    }
    const position = l => l.face+' ('+Math.round(l.u*100)+'%, '+Math.round(l.v*100)+'%)'
    if (load.face!==before.face || load.u!==before.u || load.v!==before.v)
      changes.unshift({id:'face',index,text:name+'  '+position(before)+' → '+position(load)})
  })
  if (!changes.length) return manualFix(reason,'resolution')
  showFix({kind:'ready',title:options.solved ? 'Movement exceeds the limit' :
    options.wallOffer ? 'Wall target not met' : options.retry ? 'Try a wider search' :
    changes.length===1 ? 'One suggested change' : changes.length+' suggested changes',
    values,nextLoads,changes,reason,...options})
}

function fixDraft(invalid) {
  const fields = new Map(), values = {}
  function propose(id,value) {
    const field = $(id).cloneNode(true)
    field.value = value
    fields.set(id,field)
    values[id] = field.value
  }
  for (const input of invalid) {
    const id = input.id
    if (id==='iterations' && input.value)
      propose(id,clamp(Math.round(input.valueAsNumber),+input.min,+input.max))
    else if (previousInputs.has(id)) propose(id,previousInputs.get(id))
    else if (!input.required) propose(id,'')
    else return {error:'Enter a value for '+settingNames[id].toLowerCase()+' in the allowed range.',field:id}
  }
  if ($('goal').value==='movement' && !($('limit').valueAsNumber>0)) {
    if (+previousInputs.get('limit')>0) propose('limit',previousInputs.get('limit'))
    else propose('goal','efficient')
  }
  if ($('ribMode').value==='guide' && !guidePoints) propose('ribMode','auto')
  const draft = readConfig(id=>fields.get(id) || $(id))
  draft.loads = loads.map(load=>!validForce(load.vector) && load.lastVector && validForce(load.lastVector)
    ? {...load,vector:load.lastVector,lastVector:undefined} : load)
  return {draft,values}
}

function checkSetup() {
  const inputs = [...$('settings').querySelectorAll('input[type=number][id]:enabled:not(#fraction):not(#force)')]
  const invalid = inputs.filter(input=>!input.validity.valid)
  if (model && !model.issue) {
    for (const input of inputs) previousInputs.set(input.id,input.value)
    return
  }
  const issue = !$('force').validity.valid ? 'Enter a positive force magnitude of up to 100,000,000 N.' :
    model?.issue || $('notice').textContent
  let reason = invalid.length ? invalid.map(input=>{
    const range = input.max ? input.min+'–'+input.max : 'at least '+input.min
    return settingNames[input.id]+' needs '+range+(settingUnit[input.id]||'')+'.'
  }).join(' ') : issue
  const {draft,values,error,field} = fixDraft(invalid)
  if (error) return manualFix(error,field)
  if (values.goal==='efficient') reason='No positive movement limit was set. This option compares stiffness per volume without a movement limit.'
  const missing = loads.findIndex(l=>l.paint && !l.paint.length)
  if (missing>=0) return manualFix(issue,loads[missing].cellFaces ? 'chooseCells' : 'paintForce',missing)
  const job = new Worker(workerURL)
  showFix({kind:'checking',title:'Checking the setup…',reason,job})
  job.onmessage = ({data})=>{
    job.terminate()
    if (fixState?.job!==job) return
    const next = data.config
    if (!next) return manualFix(data.error || data.message || issue,data.field || 'resolution',data.index)
    if (next.resolution!==draft.resolution) values.resolution=next.resolution
    if (next.patch!==draft.patch) values.patch=Math.round(next.patch*100)
    if (next.goal==='volume' && next.fraction!==draft.fraction) values.fraction=Math.round(next.fraction*100)
    if (draft.ribs?.guide && !next.ribs?.guide) values.ribMode='auto'
    previewFix(values,next.loads,reason)
    if (data.preview && !model && fixState?.kind==='ready') {
      const {preview}=data
      $('state').textContent='Proposed setup'
      $('cells').textContent=next.resolution+' cells · '+pretty(preview.pitch)+' mm grid'
      $('vectors').inert=true
      view.set(preview,next,stl ? (imported.mesh ??= sourceSTL(imported)) : voxelMesh(preview))
    }
  }
  job.onerror = ()=>{
    job.terminate()
    if (fixState?.job===job) manualFix(issue,'resolution')
  }
  const resolutions = [...$('resolution').options].map(o=>+o.value)
  let stl
  if ($('preset').value==='custom') {
    const {p,min,dims,shells}=imported
    stl={p,min,dims,shells}
  }
  job.postMessage({config:draft,stl,resolutions,preview:!model})
}

function solveFix(error,recovery) {
  if (!recovery) return
  if (recovery.kind==='movement') {
    if (!recovery.solved) return manualFix(error,'limit')
    return previewFix({limit:recovery.limitMM},loads,
      'Best tested movement was '+Number(recovery.bestMM.toPrecision(6))+' mm. Only accept if the new limit works for your part.',
      {solved:recovery.solved})
  }
  const walls = recovery.kind==='walls'
  let reason = walls ? 'None of the tested shapes met the '+recovery.wallMM+' mm wall target. It will stay required.' :
    recovery.reasons[0] || error
  const options={retry:true}
  if (recovery.gap) {
    view.gap=recovery.gap.points
    view.draw()
    options.title=recovery.gap.shells+' separate shells'
    reason='The orange rings mark two shells in the '+recovery.gap.curve+' design.'
  }
  if (walls || recovery.gap) {
    const current=Number($('fraction').value), max=model.maxPercent ?? 80
    if (config.goal==='volume' && current<max) {
      const first=Math.ceil((current+max)/2)
      options.trials=first===max ? [max] : [first,Math.ceil((first+max)/2)]
      reason+=' Testing more material keeps your '+current+'% target until you accept a result.'
    }
  }
  if (config.curve!=='Auto') return previewFix({curve:'Auto'},loads,reason,options)
  if (config.goal==='volume') {
    const values={goal:'efficient'}
    if (config.ribs) values.extraVolume=0
    return previewFix(values,loads,reason+' Auto-fix will search a range of material amounts.',options)
  }
  if (walls && recovery.nextWallMM) return previewFix({wall:recovery.nextWallMM},loads,
    'This lowers the required thickness. A tested mesh passed a new scan at this value. Only accept if your process allows it.',
    {wallOffer:true})
  manualFix(reason+' Check the part size, grid and constraints before trying again.',walls ? ($('wallMode').value==='lines'?'wallLines':'wall') : 'resolution')
}

function beforeFix(values) {
  const controls = [...$('settings').querySelectorAll('input[type=number]')]
  return {
    values:Object.fromEntries(Object.keys(values).map(id=>[id,$(id).value])),
    points,loads,selected,actions:actions.slice(),previous:new Map(previousInputs),
    invalid:controls.filter(el=>!el.validity.valid).map(el=>[el,el.value])
  }
}

function installFix(state) {
  if (view.focused) focusModel(false)
  view.tool = null
  const {values} = state
  for (const [id,value] of Object.entries(values)) $(id).value=value
  if (['resolution',...dimIds].some(id=>id in values)) clearGrid(true)
  if (state.points) {
    setPoints(state.points)
    selected=state.selected
    previousInputs.clear()
    for (const [key,value] of state.previous) previousInputs.set(key,value)
  }
  actions.length=0
  if (state.actions) actions.push(...state.actions)
  loads=state.loads || state.nextLoads
  goalFields()
  ribControls()
  updateFilament()
  editLoads()
  for (const [el,value] of state.invalid || []) el.value=value
  refresh()
}

function applyFix(run) {
  const plan=fixState
  if (plan?.kind!=='ready' || worker) return
  const before=beforeFix(plan.values)
  installFix(plan)
  if (!model || model.issue) {
    installFix(before)
    resetFix()
    manualFix('The full setup still fails its checks. Your original settings are back.','resolution')
    return
  }
  const original=plan.before || before
  if (plan.before) original.values={...before.values,...original.values}
  const changes=[...(plan.accepted || []),...plan.changes]
  showFix({kind:'applied',title:plan.solved && plan.values.limit ? 'Updated movement limit' : 'Setup checked',
    reason:changes.map(c=>c.text).join(' · '),changes,before:original})
  if (plan.solved) finish(plan.solved)
  else if (run) $('run').click()
  if (run && worker) $('run').focus({preventScroll:true})
  else $('undoFix').focus({preventScroll:true})
}
