'use strict'

let stlSource
const repairView = new Viewer(document.getElementById('repairPreview'))

function importSTL(data,name) {
  stlSource = imported = data
  $('stlUnits').value = 'mm'
  const option = $('preset').querySelector('[value=custom]')
  option.textContent = name
  option.hidden = false
  loadPreset('custom')
}

function scaledSTL(raw,unit) {
  if (unit==='mm') return raw
  const {p,min,dims,shells}=raw
  return {p:Float64Array.from(p,x=>x*25.4),min:min.map(x=>x*25.4),dims:dims.map(x=>x*25.4),shells}
}

function scaleImport() {
  const scaled = scaledSTL(stlSource,$('stlUnits').value)
  const ratio = scaled.dims[0]/imported.dims[0]
  imported = scaled
  dimIds.forEach((id,k)=>$(id).value=+imported.dims[k].toPrecision(7))
  const scale = v => v.map(x=>x*ratio)
  const anchor = point => point.anchorMM ? {...point,anchorMM:scale(point.anchorMM),
    anchorPitchMM:point.anchorPitchMM*ratio} : point
  loads = loads.map(load => load.paintPitchMM ? {...load,paintPitchMM:load.paintPitchMM*ratio} : anchor(load))
  points = {...points,supports:points.supports.map(anchor)}
  regions = regions.map(r=>r.kind==='bore' ? {...r,center:scale(r.center),diameter:r.diameter*ratio,rim:r.rim*ratio} :
    {...r,min:scale(r.min),max:scale(r.max)})
  if (guidePoints) guidePoints=guidePoints.map(scale)
  actions.length=0
  clearGrid(true)
}

function reviewSTL(error,name) {
  const {patched,bad,canOrient} = error
  const dialog = $('repairDialog')
  const note = patched ? 'Open STL. One triangle can close this gap in a copy. Cancel if the opening is intentional.' :
    error.message + (canOrient ? '' : ' Only a single missing triangle on a flat, axis-aligned outer face can be filled. Repair other gaps in your modeler.')
  $('repairNote').textContent = name + ' · ' + bad.length + ' affected triangles. ' + note
  $('orientFaces').hidden = !canOrient
  $('fillFace').hidden = !patched
  dialog.showModal()
  const part = error.part
  previewRepair(part,bad,patched)
  $('fillFace').onclick = () => {
    if (!patched) return
    dialog.close()
    importSTL(patched,name)
    if (model && !model.issue) message('Added one triangle in this copy. The source file is unchanged.')
  }
  $('orientFaces').onclick = () => {
    if (!canOrient) return
    try {
      const p = part.p.slice()
      for (const face of bad) for (let j=face*9;j<face*9+3;j++) {
        const t=p[j]
        p[j]=p[j+3]
        p[j+3]=t
      }
      const shells = checkSTLEdges(p,true)
      dialog.close()
      importSTL({...part,p,shells},name)
      if (!model?.issue && model) message('Corrected ' + bad.length + ' triangles in this copy. The source file is unchanged.')
    } catch (e) {
      $('repairNote').textContent = e.message
    }
  }
  $('cancelRepair').onclick = () => dialog.close()
  dialog.onclose = () => {
    if (dialog.open) return
    repairView.mesh = repairView.solid = null
    $('orientFaces').onclick = $('fillFace').onclick = null
  }
}

function previewRepair(part,bad,patched) {
  let legend = 'Red marks the affected triangles.'
  if (part.p.length/9>200000) {
    const shown = bad.slice(0,100000)
    const p = new Float64Array(shown.length*9)
    shown.forEach((face,i)=>p.set(part.p.subarray(face*9,face*9+9),i*9))
    part = stlBounds(p)
    legend = 'Large mesh. Showing only ' + shown.length + ' of ' + bad.length + ' affected triangles in red.'
    bad = shown.map((_,i)=>i)
  } else if (patched) {
    part = patched
    bad = [part.p.length/9-1]
    legend = 'Red shows the proposed triangle.'
  }
  $('repairLegend').textContent = legend + ' Drag to rotate.'
  const n = part.p.length
  const positions = new Float32Array(n+bad.length*9)
  positions.set(localPositions(part))
  const marks = new Uint8Array(positions.length/9)
  for (const [i,face] of bad.entries()) {
    const j = face*9
    marks[face] = marks[n/9+i] = 4
    for (let k=0;k<9;k++) positions[n+9*i+k] = positions[j+(k<3 ? k+3 : k<6 ? k-3 : k)]
  }
  const [nx,ny,nz] = part.dims
  repairView.reset()
  repairView.set({nx,ny,nz,pitch:1},{},{positions,indices:Uint32Array.from({length:positions.length/3},(_,i)=>i),marks,flat:true})
}
