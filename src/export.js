'use strict'

async function loadManifold() {
  const url = URL.createObjectURL(new Blob([manifoldSource],{type:'text/javascript'}))
  try {
    const {default:Module} = await import(url)
    const wasmBinary = Uint8Array.from(atob(manifoldWasm),c=>c.charCodeAt(0))
    const module = await Module({wasmBinary,locateFile:name=>name})
    module.setup()
    return module
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function prepareExport({data}) {
  try {
    const {mesh,source,format,config,model,original} = data
    const {requireWalls,stand} = config.build
    const wall = wallTarget(config.build)
    if (config.interfaces?.length && (!source || !model?.interfaces))
      throw Error('Mating faces need the original STL and contact plan.')
    const output = source ? await clipToSource(mesh,source,model?.interfaces) : mesh
    const stats = validateMesh(output)
    function inspectWalls(surface) {
      const walls = wallCheck(surface,wall)
      if (requireWalls && (!walls.tested || walls.thin))
        throw Error('The exported shape fails the required wall check.')
      const probe = inspectExport(surface,wall,!walls.thin && !!walls.tested)
      if (requireWalls && (probe.thin || probe.spans?.thin)) {
        const mm = Math.min(probe.minimum ?? Infinity,probe.spans?.minimum ?? Infinity)
        throw Error('The exported shape has a wall span of ' + Number(mm.toPrecision(5)) +
          ' mm. The target is ' + Number(wall.toPrecision(5)) + ' mm.')
      }
      return {walls,probe}
    }
    let inspection = inspectWalls(output)
    if (source && stand) {
      const {upright} = buildCheck(output,config.build)
      if (!(upright.margin>0 && upright.contact>0))
        throw Error('The trimmed part has no balanced flat base.')
    }
    const bed = data.bed
    const actual = bed ? bedMesh(output,bed.direction,bed.tiltX,bed.tiltY) : output
    if (bed) {
      validateMesh(actual)
      inspection = inspectWalls(actual)
    }
    const stl = writeSTL(actual)
    const check = readSTL(stl)
    if (check.shells) throw Error('The file contains separate shells. Check the original mesh.')
    const trim = source && analyzeTrim(model,config,output,stats.volume,original,
      progress => self.postMessage({progress}))
    if (trim?.limitMet===false) {
      self.postMessage({trim})
      return
    }
    const file = format==='3mf' ? write3MF(actual) : new Blob([stl],{type:'model/stl'})
    self.postMessage({file,dims:check.dims,stats,...inspection,output:source && !data.quick ? output : null,trim})
  } catch(error) {
    self.postMessage({error:error.message || 'This shape could not be exported.'})
  }
}

const exportPreview = new Viewer(document.getElementById('exportPreview'))

function exportWorker(clip) {
  const code = [$('engine').textContent,$('packageCode').textContent,prepareExport.toString(),'self.onmessage = prepareExport']
  if (clip) code.push($('clipCode').textContent,loadManifold.toString())
  const url = URL.createObjectURL(new Blob([code.join('\n')],{type:'text/javascript'}))
  try { return new Worker(url) }
  finally { URL.revokeObjectURL(url) }
}

function clipInputs(clip,study) {
  if (!clip) return {}
  return {model,original:{volume:study.volume,movement:study.movement},
    source:{p:imported.p,min:imported.min,shells:imported.shells}}
}

function interfaceNote(trim) {
  if (!trim?.interfaces) return ''
  const area = trim.interfaces.reduce((sum,p)=>sum+p.keptMM2,0)
  return 'Mating faces verified · ' + pretty(area) + ' mm² retained. '
}

function spanNote(spans) {
  if (!spans) return ''
  return spans.thin ? ' Shortest flagged span between opposing faces is ' + precision(spans.minimum) + ' mm.'
    : ' No short spans found between near-opposite faces.'
}

function saveCheckedSTL(mesh, current, status, suffix, curve, score=result, {format='stl',intersect=false,done}={}) {
  const study = result
  const clip = !!model.interfaces || intersect
  const bed = clip && score===study ? study.printView : null
  const task = exportWorker(clip)
  const original = score===study ? status.textContent : format.toUpperCase() + ' checked.'
  status.textContent = clip ? 'Intersecting surfaces and rechecking the original loads…' : 'Checking the export surface…'
  function finish({error,file,probe,walls,trim,progress}) {
    if (result!==study || mesh!==current()) return task.terminate()
    if (progress) {
      status.textContent = 'Solving the trimmed part · Load case ' + progress.load + ' · Step ' + progress.steps
      return
    }
    task.terminate()
    done?.()
    if (trim?.limitMet===false) error = 'Trimmed movement exceeds your ' + config.limit + ' mm limit.'
    if (error) {
      status.textContent = 'Export stopped. ' + error
      return
    }
    const change = trim ? 'Movement ' + precision(trim.originalMovement) + ' to ' + precision(trim.movement) +
      ' mm after trimming. Peak stress ' + precision(trim.maxVonMisesMPa) + ' MPa. ' : ''
    status.textContent = interfaceNote(trim) + change + original + (probe.thin || walls.thin ?
      ' Thin spots found. Check the layers in your slicer.' : '') + spanNote(probe.spans)
    download(file,format,file.type,suffix,curve)
  }
  task.onerror = () => finish({error:'Try a smaller mesh.'})
  task.onmessage = ({data}) => finish(data)
  task.postMessage({mesh:bed ? study.mesh : mesh,bed,config,format,quick:true,...clipInputs(clip,score)})
  return task
}

function openExport() {
  if (!result) return
  if (player) setMode('solid')
  const dialog = $('exportDialog'), status = $('exportStatus'), save = $('saveDesign')
  const custom = $('preset').value==='custom'
  const preview = exportPreview
  preview.reset()
  const study = result
  let task, file, checked
  $('exportSource').hidden = !custom
  const protectedFaces = !!model.interfaces
  $('boundary').value = protectedFaces ? 'source' : 'solved'
  $('boundary').disabled = protectedFaces
  $('exportFormat').value = 'stl'
  dialog.showModal()
  function prepare() {
    task?.terminate()
    file = null
    save.disabled = true
    const clip = custom && (protectedFaces || $('boundary').value==='source')
    const format = $('exportFormat').value
    preview.mesh = null
    $('exportPreview').style.visibility = 'hidden'
    $('clipNotice').hidden = !clip
    $('clipNotice').textContent = (study.rib?.expand ? 'This can cut off added ribs. ' : '') +
      (protectedFaces ? 'Restoring selected faces and checking their area against the STL. ' :
        'Intersection cannot restore faces lost to rounding. ') + 'The design grid can miss details smaller than ' +
      precision(model.pitch) + ' mm.'
    save.textContent = 'Save ' + format.toUpperCase()
    status.textContent = clip ? 'Intersecting surfaces and rechecking the original loads…' : 'Checking the mesh…'
    const current = task = exportWorker(clip)
    task.onerror = () => {
      if (task!==current) return
      status.textContent = 'Could not prepare this file. Try a smaller mesh.'
      task.terminate()
    }
    task.onmessage = ({data}) => {
      if (task!==current) return
      if (data.progress) {
        status.textContent = 'Solving the trimmed part · Load case ' + data.progress.load + ' · Step ' + data.progress.steps
        return
      }
      task.terminate()
      if (data.error) {
        status.textContent = 'Export stopped. ' + data.error
        return
      }
      const {stats,dims,walls,trim,probe} = data
      let trimNote = ''
      if (trim) {
        trimNote = interfaceNote(trim) + 'Movement ' + precision(trim.originalMovement) + ' to ' + precision(trim.movement) +
          ' mm · Peak von Mises stress ' + precision(trim.maxVonMisesMPa) + ' MPa · ' +
          (trim.addedMM3 ? precision(trim.addedMM3) + ' mm³ added' : precision(trim.removedMM3) + ' mm³ removed')
        if (trim.massG!=null)
          trimNote += (trim.addedMM3 ? '' : ' (' + precision(trim.removedG) + ' g)') + ' · Solid mass ' + precision(trim.massG) + ' g'
        trimNote += '. '
        if (trim.limitMet===false) {
          status.textContent = 'Export stopped. Trimmed movement exceeds your ' + config.limit + ' mm limit. ' + trimNote
          return
        }
      }
      const wallNote = !walls.tested ? 'No wall samples.' :
        pretty(walls.thin) + ' of ' + pretty(walls.tested) + ' wall samples below ' + precision(walls.wall) + ' mm.'
      status.textContent = trimNote + dims.map(precision).join(' × ') + ' mm · ' + pretty(stats.triangles) +
        ' triangles · One closed shell. ' + wallNote + ' ' + pretty(probe.thin) +
        ' thin spots in ' + pretty(probe.probes) + ' face probes.' + spanNote(probe.spans) + ' Verify in your slicer.'
      preview.set(model,config,data.output || study.mesh)
      $('exportPreview').style.visibility = ''
      file = data.file
      checked = {format,triangles:stats.triangles,volumeMM3:stats.volume,closedShells:1,
        walls,probe,loadsRechecked:!!trim,trim:trim ?? null}
      save.disabled = false
    }
    task.postMessage({mesh:study.mesh,format,config,...clipInputs(clip,study)})
  }
  $('boundary').oninput = $('exportFormat').oninput = prepare
  $('closeExport').onclick = () => dialog.close()
  dialog.onclose = () => {
    if (dialog.open) return
    task?.terminate()
    preview.mesh = preview.solid = preview.m = preview.c = file = null
    save.onclick = $('boundary').oninput = $('exportFormat').oninput = null
    dialog.onclose = null
  }
  save.onclick = () => {
    if (!file || result!==study) return
    download(file,checked.format,file.type,checked.trim ? '-trimmed' : '')
    study.designExport = checked
    dialog.close()
  }
  prepare()
}
