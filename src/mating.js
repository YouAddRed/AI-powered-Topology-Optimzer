'use strict'

let matingFaces = []

function matingView() {
  const mesh = imported.mesh ??= sourceSTL(imported)
  if (!grid?.interfaces) return mesh
  const marks = new Uint8Array(mesh.indices.length/3)
  for (const patch of grid.interfaces.patches)
    for (const i of patch.triangles) marks[i] = 5
  return {...mesh,marks}
}

function matingIndex(triangle) {
  return grid?.interfaces?.patches.findIndex(p=>p.triangles.includes(triangle)) ?? -1
}

function selectingWall() {
  return $('matingKind').value === 'curve'
}

function matingHelp() {
  $('matingHelp').textContent = selectingWall()
    ? 'Click inside a bore or seat. The selection follows turns up to 30°. Check the green area and click again to remove it.'
    : 'Pick a flat face to keep its outline. Click it again to remove it.'
  if (view.tool === 'mating') matingHint()
}

function matingHint(point) {
  const index = matingIndex(point?.sourceHit?.triangle)
  $('pickHint').textContent = index>=0 ? 'Remove mating face ' + (index+1) :
    (selectingWall() ? 'Pick a curved wall' : 'Pick a flat face') + ' · Drag to rotate · ' + matingFaces.length + ' kept'
}

function setMating(next) {
  if (worker) return
  const status = $('matingStatus')
  try {
    if (grid) {
      const plan = next.length ? interfacePlan(imported.mesh ??= sourceSTL(imported),grid,next) : undefined
      grid = {...grid,interfaces:plan}
    }
    matingFaces = next
    refresh()
  } catch (error) {
    status.hidden = false
    status.textContent = $('pickHint').textContent = error.message
  }
}

function removeMating(index) {
  setMating(matingFaces.filter((_,i)=>i!==index))
}

function pickMating(point) {
  if (!point.sourceHit) return
  const {triangle} = point.sourceHit
  const index = matingIndex(triangle)
  if (index>=0) return removeMating(index)
  const input = $('backingDepth')
  if (!input.reportValidity()) return
  const depthMM = input.value ? input.valueAsNumber : wallTarget(config.build)
  const next = {triangle,depthMM}
  if (selectingWall()) next.curved = true
  setMating([...matingFaces,next])
}

function showMating() {
  const custom = $('preset').value==='custom'
  $('matingPanel').hidden = !custom
  if (custom) matingHelp()
  $('pickMating').disabled = !model
  $('backingDepth').disabled = !custom
  $('matingList').replaceChildren(...matingFaces.map(({depthMM},i)=>{
    const button = document.createElement('button')
    const patch = grid?.interfaces?.patches[i]
    button.type = 'button'
    const name = (patch?.curved ? 'Wall ' : 'Face ') + (i+1) + (patch ? ' · ' + pretty(patch.areaMM2) + ' mm²' : '')
    button.setAttribute('aria-label','Remove mating face ' + (i+1))
    button.textContent = name + ' · ' + precision(depthMM) + ' mm'
    const action = document.createElement('span')
    action.textContent = 'Remove'
    button.append(action)
    button.onclick = ()=>removeMating(i)
    return button
  }))
  $('matingStatus').hidden = !matingFaces.length
  $('matingStatus').textContent = 'Green faces reserve cells during the search. Export restores the original surfaces and solves the finished part again.'
}

function matingReport() {
  if (!model.interfaces) return ''
  const rows = model.interfaces.patches.map((p,i)=>'<li>' + (p.curved ? 'Wall ' : 'Face ') + (i+1) + ' · ' +
    pretty(p.areaMM2) + ' mm² · ' + precision(p.depthMM) + ' mm backing</li>')
  return '<h3>Mating faces</h3><ul>' + rows.join('') +
    '</ul><p>The maps show the grid design. Open Export to check the restored surfaces and their movement.</p>'
}
