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
  const {part,bad,canOrient} = error
  const dialog = $('repairDialog')
  $('repairNote').textContent = name + ' · ' + bad.length + ' affected triangles. ' + error.message
  $('orientFaces').hidden = !canOrient
  $('repairPlot').hidden = part.p.length/9>200000
  dialog.showModal()
  if (!$('repairPlot').hidden) {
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
    $('orientFaces').onclick = null
  }
}
