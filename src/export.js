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
    const {mesh,source,format,wall,requireWalls} = data
    const output = source ? await clipToSource(mesh,source) : mesh
    const stats = validateMesh(output)
    const walls = wallCheck(output,wall)
    if (requireWalls && (!walls.tested || walls.thin))
      throw Error('The exported shape fails the required wall check.')
    const stl = writeSTL(output)
    const check = readSTL(stl)
    if (check.shells) throw Error('The file contains separate shells. Check the original mesh.')
    const file = format==='3mf' ? write3MF(output) : new Blob([stl],{type:'model/stl'})
    self.postMessage({file,dims:check.dims,stats,walls,output:source ? output : null})
  } catch(error) {
    self.postMessage({error:error.message || 'This shape could not be exported.'})
  }
}

const exportPreview = new Viewer(document.getElementById('exportPreview'))

function openExport() {
  if (!result) return
  if (player) setMode('solid')
  const dialog = $('exportDialog'), status = $('exportStatus'), save = $('saveDesign')
  const custom = $('preset').value==='custom'
  const preview = exportPreview
  preview.reset()
  const study = result
  let task, file
  $('exportSource').hidden = !custom
  $('boundary').value = 'solved'
  $('exportFormat').value = 'stl'
  dialog.showModal()
  function prepare() {
    task?.terminate()
    file = null
    save.disabled = true
    const clip = custom && $('boundary').value==='source'
    const format = $('exportFormat').value
    preview.mesh = null
    $('exportPreview').style.visibility = 'hidden'
    $('clipNotice').hidden = !clip
    $('clipNotice').textContent = (study.rib?.expand ? 'This can cut off added ribs. ' : '') +
      'Intersection trims anything beyond the source STL. It cannot restore material lost to rounding. Movement and stress refer to the uncut design.'
    save.textContent = 'Save ' + format.toUpperCase()
    status.textContent = clip ? 'Intersecting the two surfaces…' : 'Checking the mesh…'
    const code = [$('engine').textContent,$('packageCode').textContent,prepareExport.toString(),'self.onmessage = prepareExport']
    if (clip) code.push($('clipCode').textContent,loadManifold.toString())
    const url = URL.createObjectURL(new Blob([code.join('\n')],{type:'text/javascript'}))
    task = new Worker(url)
    URL.revokeObjectURL(url)
    task.onerror = () => {
      status.textContent = 'Could not prepare this file. Try a smaller mesh.'
      task.terminate()
    }
    task.onmessage = ({data}) => {
      task.terminate()
      if (data.error) {
        status.textContent = 'Export stopped. ' + data.error
        return
      }
      const {stats,dims,walls} = data
      const removed = Math.max(0,study.volume-stats.volume)
      const wallNote = !walls.tested ? 'No wall samples.' :
        pretty(walls.thin) + ' of ' + pretty(walls.tested) + ' wall samples below ' + precision(walls.wall) + ' mm.'
      status.textContent = dims.map(precision).join(' × ') + ' mm · ' + pretty(stats.triangles) + ' triangles · One closed shell. ' +
        (clip ? pretty(removed) + ' mm³ trimmed. ' : '') + wallNote
      preview.set(model,config,data.output || study.mesh)
      $('exportPreview').style.visibility = ''
      file = data.file
      save.disabled = false
    }
    task.postMessage({mesh:study.mesh,source:clip ? {p:imported.p,min:imported.min,shells:imported.shells} : null,
      format,wall:config.build.wall,requireWalls:config.build.requireWalls})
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
    download(file,$('exportFormat').value,file.type,$('boundary').value==='source' ? '-trimmed' : '')
    dialog.close()
  }
  prepare()
}
