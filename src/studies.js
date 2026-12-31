'use strict'

const recentRuns = []

async function sourceHash(raw) {
  if (!raw || !globalThis.crypto?.subtle) return
  const bytes = await crypto.subtle.digest('SHA-256',new Float64Array(raw.p))
  return Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('')
}

function studyMetadata() {
  const preset = $('preset').value
  return {version:1,preset,partName:$('title').textContent,material:$('material').value,
    supportPreset,sourceTriangles:preset==='custom' ? stlSource.p.length/9 : undefined}
}

function currentStudy() {
  const study = studyMetadata()
  study.config = structuredClone(config)
  if (study.preset==='custom') study.raw = stlSource
  return study
}

function rememberStudy() {
  recentRuns.unshift({...currentStudy(),result})
  if (recentRuns.length>4) recentRuns.pop()
}

async function studyFile() {
  const {raw,...study} = currentStudy()
  if (raw) {
    study.sourceSHA256 = await sourceHash(raw)
    const compact = raw.p instanceof Float32Array && raw.p.length*8>64*1024*1024
    const coords = compact ? raw.p : new Float64Array(raw.p)
    const bytes = new Uint8Array(coords.buffer,coords.byteOffset,coords.byteLength)
    const blocks = []
    for (let i=0;i<bytes.length;i+=24576)
      blocks.push(btoa(String.fromCharCode(...bytes.subarray(i,i+24576))))
    study[compact?'coordinates32':'coordinates64'] = blocks.join('')
  }
  return JSON.stringify(study)
}

function loadStudyData(data) {
  const invalid = reason => { throw Error('Cannot open this study. ' + reason) }
  const c = data?.config
  if (!c || (data.version!==undefined && data.version!==1)) invalid('Choose a Forma study or report.')
  const vector = p => Array.isArray(p) && p.length===3 && p.every(Number.isFinite)
  const sameSize = dims => c.dimensions.every((v,d)=>Math.abs(v-dims[d])<=1e-4*dims[d])
  if (!vector(c.dimensions) || !c.dimensions.every(v=>v>0)) invalid('Check the dimensions.')
  if (data.version===1 && typeof data.preset!=='string') invalid('Missing starting shape.')
  const preset = data.preset ?? ($('preset').value==='custom' && sameSize(imported.dims) ? 'custom' :
    ['beam','bridge','table','stand'].find(key=>sameSize(presets[key].dimensions)))
  if (typeof preset!=='string' || !Object.hasOwn(presets,preset)) invalid('Open the original STL first, then load its report.')
  const element = c.element ?? 'standard'
  const check = (id,value) => {
    const input = $(id).cloneNode(true)
    input.disabled = false
    input.value = value
    if (typeof value!=='string' && typeof value!=='number') invalid('Check the '+id+' value.')
    if (input.value==='' || !input.validity.valid || (input.type==='range' && +input.value!==value))
      invalid('Check the '+id+' setting.')
  }
  if (!Number.isInteger(c.resolution) || !Number.isInteger(c.iterations) || ![c.E,c.nu,c.fraction,c.patch,c.secondary].every(Number.isFinite))
    invalid('Missing solver settings.')
  for (const id of ['goal','resolution','iterations','curve','E','nu','secondary','support']) check(id,c[id])
  check('element',element)
  if (c.yieldMPa!==undefined) {
    if (!Number.isFinite(c.yieldMPa)) invalid('Invalid yield strength.')
    check('yieldStrength',c.yieldMPa)
  }
  if (c.settle!==undefined && typeof c.settle!=='boolean') invalid('Invalid stop rule.')
  if (c.symmetry!==undefined && !['X','Y','Z'].includes(c.symmetry)) invalid('Invalid symmetry axis.')
  if (c.multigrid!==undefined && c.multigrid!=='auto' && typeof c.multigrid!=='boolean') invalid('Check the solver choice.')
  if (c.coarseStart!==undefined && typeof c.coarseStart!=='boolean') invalid('Invalid starting grid.')
  if (!Number.isSafeInteger(Math.round(c.patch*100)) || Math.abs(c.patch*100-Math.round(c.patch*100))>1e-8) invalid('Check the contact diameter.')
  check('patch',Math.round(c.patch*100))
  const build = c.build ?? {...buildDefaults}
  for (const id of ['pressureMPa','torqueNmm']) if (c[id]!==undefined) {
    if (!Number.isFinite(c[id])) invalid('Check pressure and torque.')
    check(id,c[id])
  }
  if (c.transverse!==undefined) {
    if (!c.transverse || c.yieldMPa!==undefined || c.transverse.axis!==axisOf(build.direction || ''))
      invalid('Check the layer direction and material model.')
    for (const id of ['E3','nu13','G13']) check(id,c.transverse[id])
    validateTransverse(c.E,c.nu,c.transverse)
  }
  if ((c.separate!==undefined && typeof c.separate!=='boolean') ||
      (c.sweep!==undefined && ![0,5,10,15].includes(c.sweep))) invalid('Check the load cases.')
  for (const id of layerStrengths) if (c[id]!==undefined) {
    if (!Number.isFinite(c[id])) invalid('Check the layer bond strengths.')
    check(id,c[id])
  }
  if (c.largeGrid!==undefined && c.largeGrid!=='workstation' && typeof c.largeGrid!=='boolean') invalid('Check the grid budget.')
  check('angle',build.angle)
  check('buildAxis',build.direction)
  if (build.layerFilter!==undefined && (typeof build.layerFilter!=='boolean' || (build.layerFilter && build.direction==='Auto')))
    invalid('Choose a print direction for layer support.')
  check('wall',build.wall)
  if (![build.angle,build.wall].every(Number.isFinite) || typeof build.stand!=='boolean') invalid('Check print settings.')
  const filament = build.filament
  if (c.densityGPerCM3!==undefined) {
    if (filament || !Number.isFinite(c.densityGPerCM3)) invalid('Check the solid density.')
    check('filamentDensity',c.densityGPerCM3)
  }
  if (c.gravity!==undefined && (!Object.hasOwn(buildAxes,c.gravity) || !solidDensity(c)))
    invalid('Check the gravity direction and solid density.')
  if (build.wallLossMM!==undefined) wallTarget(build)
  if ((build.requireWalls!==undefined && typeof build.requireWalls!=='boolean') ||
      (build.robust!==undefined && typeof build.robust!=='boolean') || (build.robust && build.requireWalls!==true))
    invalid('Check the wall sampling rule.')
  if (filament) {
    for (const [id,value] of Object.entries({nozzle:filament.nozzleMM,lineWidth:filament.lineWidthMM,
      wallLines:filament.wallLines,printLayer:filament.layerHeightMM,filamentDensity:filament.densityGPerCM3})) {
      if (id==='filamentDensity' && value==null) continue
      if (!Number.isFinite(value)) invalid('Check the filament dimensions.')
      check(id,value)
    }
    if (lineThickness(filament)!==build.wall || (filament.estimatedWidth && filament.lineWidthMM!==filament.nozzleMM))
      invalid('The wall thickness does not match the line settings.')
  }
  let raw, part
  const unit = c.stlUnits ?? 'mm'
  if (preset==='custom') {
    check('stlUnits',unit)
    if (data.coordinates64 || data.coordinates32) {
      if (data.coordinates64 && data.coordinates32) invalid('Conflicting geometry in the study.')
      const Type = data.coordinates32 ? Float32Array : Float64Array
      const encoded = atob(data.coordinates32 || data.coordinates64)
      if (encoded.length%(9*Type.BYTES_PER_ELEMENT) || encoded.length>64*1024*1024) invalid('Invalid geometry size.')
      const bytes = new Uint8Array(encoded.length)
      for (let i=0;i<bytes.length;i++) bytes[i] = encoded.charCodeAt(i)
      raw = sourceTriangles(new Type(bytes.buffer),true)
    } else {
      raw = stlSource
      if (!raw || (data.partName && data.partName!==$('preset').querySelector('[value=custom]').textContent) ||
          (data.sourceTriangles && raw.p.length!==data.sourceTriangles*9))
        invalid('A report has no geometry. Import its original STL first.')
    }
    part = scaledSTL(raw,unit)
    if (!sameSize(part.dims)) invalid('STL dimensions do not match.')
  } else dimIds.forEach((id,i)=>check(id,c.dimensions[i]))

  const grid = designGrid(c,part)
  const dims = paintDimensions(grid)
  const supports = c.points?.supports ?? [], targets = c.loads ?? [presetForce(c)]
  if (!Array.isArray(targets) || !targets.length || !Array.isArray(supports) ||
      (c.support==='points')!==!!supports.length) invalid('Check loads and supports.')
  const contact = point => {
    if (!['+X','-X','+Y','-Y','+Z','-Z'].includes(point.face)) invalid('Unknown face.')
    if (point.sourceHit!==undefined) {
      if (!part || !point.cell || !vector(point.anchorMM) || !vector(point.sourceHit?.normal) ||
          !matchesSourceHit(part,point)) invalid('A picked point does not match its STL triangle.')
      if (!data.coordinates64 && !data.coordinates32 && !data.sourceSHA256) invalid('The report is missing its original STL fingerprint.')
    }
    if (point.cell) {
      if (!vector(point.cell) || !point.cell.every((n,d)=>Number.isInteger(n) && n>=0 && n<dims[d]) ||
          !patchCells(grid,point,c.patch).length) invalid('A picked point is no longer on an exposed face.')
      if (point.anchorMM==null) {
        point.anchorMM=pointCenter(point,grid.pitch)
        point.anchorPitchMM=grid.pitch
      }
      if (!vector(point.anchorMM) || !Number.isFinite(point.anchorPitchMM) || point.anchorPitchMM<=0 ||
          !samePoint(regridPoint(point,grid,'contact'),point)) invalid('A saved pick does not match its anchor.')
    } else if (point.anchorMM!=null) invalid('Missing cell for a saved point.')
  }
  for (const support of supports) {
    if (!support.cell) invalid('Missing support location.')
    contact(support)
  }
  for (const load of targets) {
    contact(load)
    if (!vector(load.vector) || ![load.u,load.v].every(n=>Number.isFinite(n) && n>=0 && n<=1))
      invalid('Invalid force or position.')
    if (load.paint!==undefined && (!Array.isArray(load.paint) || !vector(load.paintGrid) ||
      !load.paintGrid.every((n,d)=>n===dims[d]) || load.cell)) invalid('The saved paint does not match this grid.')
    load.paintPitchMM = load.paint && !load.cellFaces ? grid.pitch : undefined
    delete load.lastVector
  }
  if (c.regions && !Array.isArray(c.regions)) invalid('Check reserved regions.')
  const settings = {...c,points:{supports},loads:targets,build,element,stlUnits:unit}
  const solved = applyContacts(grid,settings)
  if (solved.issue) invalid(solved.issue)
  if (c.ribs) {
    checkRibSettings(solved,c.ribs)
    if (!Number.isFinite(c.ribs.extra)) invalid('Missing rib limit.')
  }
  return {preset,raw,partName:String(data.partName || 'Imported STL'),material:data.material,
    supportPreset:data.supportPreset,config:settings}
}

function restoreStudy(study) {
  const {preset,raw,partName,config:c} = study
  const {build,ribs} = c
  if (view.focused) focusModel(false)
  if (raw) {
    stlSource = raw
    $('stlUnits').value = c.stlUnits
    imported = scaledSTL(raw,c.stlUnits)
    const option = $('preset').querySelector('[value=custom]')
    option.textContent = partName
    option.hidden = false
  }
  clearedPoints = false
  clearGrid()
  $('preset').value = preset
  fields(c)
  supportPreset = c.support==='points' ?
    (['wall','right','back','base','bridge','corners'].includes(study.supportPreset) ? study.supportPreset : 'wall') : c.support
  setPoints(structuredClone(c.points))
  loads = structuredClone(c.loads)
  selected = 0
  regions = structuredClone(c.regions || [])
  $('goal').value = c.goal
  $('limit').value = c.limit ?? ''
  goalFields()
  $('material').value = Object.keys(materials).find(k=>materials[k][0]===c.E && materials[k][1]===c.nu) || 'Custom'
  if (study.material==='Custom') $('material').value = 'Custom'
  $('buildAxis').value = build.direction
  if (c.multigrid===undefined) $('multigrid').value = 'off'
  $('angle').value = build.angle
  $('layerFilter').value = build.layerFilter ? 'on' : 'off'
  $('wall').value = build.wall
  $('wallLoss').value = build.wallLossMM ?? ''
  $('standing').value = build.stand ? 'free' : 'mounted'
  $('wallRule').value = build.robust ? 'robust' : build.requireWalls ? 'require' : 'prefer'
  if (build.filament) {
    const f=build.filament
    $('wallMode').value='lines'
    $('nozzle').value=f.nozzleMM
    $('lineWidth').value=f.estimatedWidth ? '' : f.lineWidthMM
    $('wallLines').value=f.wallLines
    $('printLayer').value=$('layerHeight').value=f.layerHeightMM
    $('filamentDensity').value=f.densityGPerCM3 ?? ''
  }
  updateFilament()
  if (ribs) {
    guidePoints=ribs.guide
    $('ribMode').value=guidePoints ? 'guide' : 'auto'
    $('ribSpace').value=ribs.allowHoles ? 'all' : ribs.expand ? 'expand' : 'inside'
    $('extraVolume').value=+(100*ribs.extra).toFixed(8)
    if (guidePoints) $('guideNote').textContent='Restored ' + guidePoints.length + ' guide points.'
  }
  ribControls()
  editLoads()
  view.reset()
  refresh()
  if (study.result && model && !model.issue) {
    result=study.result
    iterationHistory=result.history
    $('state').textContent='Solved'
    setMode('solid')
    metrics()
  }
}

function openStudies() {
  const dialog=$('studyDialog')
  if (player) setMode('solid')
  $('saveStudy').disabled=!model || !!model.issue || $('run').disabled
  $('studyNote').textContent=$('saveStudy').disabled ? 'Resolve the setup warning before saving.' :
    'Open a saved study or load a report. For an STL report, import the matching part first.'
  $('recentRuns').replaceChildren(...recentRuns.map(study=>{
    const {result:r,config:c}=study
    const row=document.createElement('button')
    const title=document.createElement('strong'), detail=document.createElement('span'), stats=document.createElement('span')
    title.textContent=study.partName
    detail.textContent=c.resolution+' cells · '+r.history.length+' steps · '+c.loads.length+(c.loads.length===1 ? ' force · ' : ' forces · ')+
      (c.element==='incompatible' ? 'Enhanced' : 'Standard') + ' · ' + r.curve
    stats.textContent=pretty(r.volume/1000)+' cm³ · '+precision(r.movement)+' mm movement'
    row.append(title,detail,stats)
    row.onclick=()=>{
      restoreStudy(study)
      dialog.close()
    }
    return row
  }))
  $('saveStudy').onclick=async()=>download(await studyFile(),'json','application/json','','study')
  $('openStudy').onclick=()=>$('studyFile').click()
  $('studyFile').onchange=async()=>{
    const file=$('studyFile').files[0]
    if (!file) return
    $('studyFile').value=''
    try {
      if(file.size>128*1024*1024) throw Error('Choose a study under 128 MB.')
      const data=JSON.parse(await file.text())
      if (!dialog.open || worker) return
      const study=loadStudyData(data)
      if (data.sourceSHA256 && study.raw) {
        const hash=await sourceHash(study.raw)
        if (!hash) throw Error('Open Forma offline or over HTTPS to verify the original STL.')
        if (hash!==data.sourceSHA256) throw Error('This STL has different geometry. Open the exact file used for the report.')
        if (!dialog.open || worker || (!data.coordinates64 && !data.coordinates32 && study.raw!==stlSource)) return
      }
      restoreStudy(study)
      dialog.close()
      if (!model?.issue && model) message('Setup restored. Run optimization to calculate fresh results.')
    } catch(error) {
      $('studyNote').textContent=error.message
    }
  }
  $('closeStudies').onclick=()=>dialog.close()
  dialog.showModal()
}
