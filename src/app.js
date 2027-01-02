'use strict'

const $ = (id) => document.getElementById(id)
const view = new Viewer($('scene'), $('original'), $('vectors'))
const layers = {
  energy: { name: 'Strain energy per cell', unit: 'N·mm', key: 'energyNmm' },
  stress: { name: 'von Mises stress', unit: 'MPa', key: 'maxVonMisesMPa' },
  strain: { name: 'Principal strain magnitude', unit: 'µε', key: 'maxAbsolutePrincipalMicrostrain' },
}
const modes = ['solid', ...Object.keys(layers), 'domain', 'compare']
const presets = {
  beam: defaults,
  bridge: {
    ...defaults,
    dimensions: [160, 50, 55],
    support: 'bridge',
    face: '+Z',
    fraction: 0.28,
    resolution: 32,
  },
  table: {
    ...defaults,
    dimensions: [100, 80, 46],
    support: 'corners',
    face: '+Z',
    fraction: 0.24,
    patch: 0.34,
    resolution: 24,
  },
  stand: {
    ...defaults,
    dimensions: [60, 36, 100],
    support: 'base',
    face: '+Z',
    direction: '+X',
    patch: 0.42,
    fraction: 0.33,
    resolution: 32,
  },
  custom: { ...defaults, resolution: 32, fraction: 0.4 },
}
const materials = { Aluminum: [69000, 0.33], Steel: [200000, 0.3], Polymer: [2500, 0.36] }
const ranges = ['u', 'v', 'patch']
const fieldIds = ['support', 'resolution', 'secondary', 'E', 'nu', 'iterations', 'curve', 'fraction', 'patch']
const percentFields = ['fraction', 'patch']
const dimIds = ['x', 'y', 'z']
const pretty = (n) => n.toLocaleString('en-US', { maximumFractionDigits: 2 })
const precision = (n) =>
  (n !== 0 && Math.abs(n) < 0.0001) || Math.abs(n) >= 10000 ? n.toExponential(2) : Number(n.toPrecision(4)).toString()
for (const dir of Object.keys(buildAxes)) {
  $('buildAxis').add(new Option(dir + ' up',dir))
  $('materialDirection').add(new Option(dir + ' up',dir))
  $('gravity').add(new Option(dir,dir))
}
for (const curve of curves) $('curve').add(new Option(curve, curve))
for (const axis of 'XYZ')
  for (const sign of ['+', '-']) $('face').add(new Option((sign === '-' ? '−' : '+') + axis, sign + axis))

let config,
  model,
  grid,
  domainMesh,
  mappedOriginal,
  result,
  worker,
  imported,
  iterationHistory = [],
  mode = { layer: 'solid', compare: false },
  player,
  refreshId
let points = { supports: [] }
let loads = [], selected = 0
let supportPreset, previousMode, clearedPoints
const actions = []
function solveStudy({ data }) {
  const buffers = solved => [solved.mesh.positions,solved.mesh.indices,solved.fill,solved.density,
    ...Object.values(solved.fields),...Object.values(solved.originalFields || {}),
    ...solved.frames.map(frame=>frame.values)].map(a=>a.buffer)
  try {
    if (data.importBuffer) {
      const part = readSTL(data.importBuffer,true)
      self.postMessage({part},[part.p.buffer])
      return
    }
    if (data.axisFill) {
      const axes = compareLayerAxes(data.model,data.config,data.axisFill,
        p=>self.postMessage({stage:'axis',...p}))
      self.postMessage({axes})
      return
    }
    if (data.resolutions) {
      self.postMessage(repairSetup(data.config, data.stl, data.resolutions, data.preview))
      return
    }
    if (data.design) {
      const trial = inspectAlternative(data.model,data.config,data.design,data.score,
        progress => self.postMessage({stage:'checking', ...progress}))
      const arrays = [trial.mesh.positions,trial.mesh.indices,trial.fill,...Object.values(trial.fields)]
      self.postMessage({stage:'trial', trial},arrays.map(a=>a.buffer))
      return
    }
    if (data.check) {
      const { summary, maps } = verifyShape(data.model, data.config, data.mesh, data.energy,
        progress => self.postMessage({stage:'checking', ...progress}), data.method)
      self.postMessage({stage:'checked', summary, maps}, Object.values(maps).map(a=>a.buffer))
      return
    }
    const solved = optimize(data.model, data.config, (progress) => self.postMessage(progress), true)
    self.postMessage({ stage: 'done', solved }, buffers(solved))
  } catch (error) {
    if (data.importBuffer) {
      const {message,part,bad,patched,canOrient} = error
      self.postMessage({message,part,bad,patched,canOrient})
      return
    }
    const {message, recovery} = error
    self.postMessage({stage:'error', message, recovery}, recovery?.solved ? buffers(recovery.solved) : [])
  }
}
const source = $('engine').textContent + '\n' + $('contacts').textContent + '\nself.onmessage = ' + solveStudy.toString()
const workerURL = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))

function goalFields() {
  const goal = $('goal').value
  $('moveLimit').hidden = $('limit').disabled = goal !== 'movement'
  $('keepVolume').hidden = $('fraction').disabled = goal !== 'volume'
}

function fields(c) {
  previousInputs.clear()
  $('element').value = c.element || 'standard'
  $('settle').value = c.settle ? 'on' : 'off'
  $('yieldStrength').value = c.yieldMPa ?? ''
  $('elasticModel').value = c.transverse ? 'layers' : 'solid'
  for (const id of ['E3','nu13','G13']) $(id).value = c.transverse?.[id] ?? ''
  for (const id of ['pressureMPa','torqueNmm']) $(id).value = c[id] ?? ''
  for (const id of layerStrengths) $(id).value = c[id] ?? ''
  regions = []
  matingFaces = structuredClone(c.interfaces || [])
  $('backingDepth').value = ''
  $('matingKind').value = 'flat'
  $('goal').value = 'efficient'
  $('limit').value = ''
  goalFields()
  for (const id of fieldIds) $(id).value = percentFields.includes(id) ? Math.round(100 * c[id]) : c[id]
  $('material').value = 'Aluminum'
  $('standing').value = ['table','stand'].includes($('preset').value) ? 'free' : 'mounted'
  $('buildAxis').value = buildDefaults.direction
  $('largeGrid').value = c.largeGrid==='workstation' ? 'workstation' : c.largeGrid ? 'on' : 'off'
  $('multigrid').value = c.multigrid===true ? 'on' : c.multigrid===false ? 'off' : 'auto'
  $('loadMode').value = c.separate ? 'separate' : 'together'
  $('sweep').value = c.sweep || 0
  $('symmetry').value = c.symmetry || ''
  $('coarseStart').value = c.coarseStart ? 'on' : 'off'
  $('angle').value = buildDefaults.angle
  $('layerFilter').value = 'off'
  $('wall').value = buildDefaults.wall
  $('wallLoss').value = ''
  $('wallMode').value = 'manual'
  $('gravity').value = c.gravity || ''
  $('filamentDensity').value = solidDensity(c) ?? ''
  $('layerHeight').value = '0.2'
  updateFilament()
  $('wallRule').value = 'prefer'
  resetRibs()
  const fromSTL = $('preset').value === 'custom'
  $('stlScale').hidden = !fromSTL
  dimIds.forEach((id, k) => {
    $(id).value = fromSTL ? +imported.dims[k].toPrecision(7) : c.dimensions[k]
    $(id).disabled = fromSTL
  })
}
function labels() {
  for (const id of ranges) {
    const el = $(id)
    $(id + 'Out').textContent = el.value + '%'
    el.style.setProperty('--value', (100 * (el.value - el.min)) / (el.max - el.min) + '%')
  }
  const [a, b] = [...'XYZ'].filter((x) => x !== $('face').value[1])
  $('axisU').textContent = a + ' position'
  $('axisV').textContent = b + ' position'
  const [x, y, z] = loads[0].vector.map(Math.abs)
  $('secondLabel').textContent = 'F1 side load (+' + (y > Math.max(x, z) ? 'X' : 'Y') + ')'
  const separate = $('loadMode').value === 'separate', sweep = +$('sweep').value
  $('loadCaseHint').hidden = !separate && !sweep
  $('loadCaseHint').textContent = (separate ? 'Solve up to eight forces separately. ' : '') +
    (sweep ? 'Also test F1 alone, angled toward and away from +' + (y > Math.max(x, z) ? 'X' : 'Y') + '.' : '')
  const layered = $('elasticModel').value==='layers'
  $('materialLabel').textContent = layered ? 'Layered · ' + $('buildAxis').value : $('material').value
  $('layerConstants').disabled = $('layerConstants').hidden = !layered
  $('yieldRow').hidden = $('yieldHint').hidden = $('yieldStrength').disabled = layered
  $('modulusLabel').textContent = layered ? 'In-plane E₁ (MPa)' : 'Modulus (MPa)'
  $('poissonLabel').textContent = layered ? 'In-plane ν₁₂' : 'Poisson’s ratio'
  $('buildAxis').options[0].disabled = layered
  $('materialDirection').value = $('buildAxis').value
  $('solverHint').textContent = $('multigrid').value === 'auto'
    ? 'At 48 cells or more, multigrid speeds up the solve. The shape can change slightly. Final checks use the full grid.'
    : $('multigrid').value === 'on'
    ? 'Extra memory can save time on fine grids. If a solve fails the accuracy check, Forma retries with the standard solver.'
    : 'Use the standard solver for lower memory use or to reproduce an older study.'
  $('coarseHint').hidden = $('coarseStart').value !== 'on'
  const gravity = !!$('gravity').value
  $('gravityHint').hidden = !gravity
  $('filamentDensity').required = gravity
  $('filamentDensity').placeholder = gravity ? 'Required' : 'Optional'
  const auto = $('buildAxis').value === 'Auto'
  $('layerFilter').disabled = auto
  $('layerHint').hidden = !auto && $('layerFilter').value === 'off'
  $('layerHint').textContent = auto
    ? 'Pick a print direction to shape the part layer by layer.'
    : 'Below 45°, only the cell directly underneath counts as support. Fixed regions and rounded surfaces can still need supports.'
  const prefer = $('wallRule').value === 'prefer'
  $('wallLossRow').hidden = $('wallLoss').disabled = prefer
  $('wallHint').textContent = prefer
    ? 'Auto can move material toward thin spots. Check the layers in your slicer.'
    : ($('wallRule').value === 'robust' ? 'Also check thinner and thicker versions. ' : '') +
      'Reject thin samples and short spans across near-opposite faces. Sharp tips and print defects can still escape the check.'
  const free = $('standing').value === 'free'
  $('buildLabel').textContent = free ? 'Freestanding' : $('buildAxis').value
  $('baseHint').textContent = free
    ? 'Keep the lowest grid layer and check balance with Z up. Fixed supports still apply to the load study.'
    : 'Check upright balance without reserving a base. Choose Freestanding to require it.'
  $('title').textContent = $('preset').selectedOptions[0].textContent
}

const layerStrengths = ['layerTensionMPa','layerShearMPa']

function readConfig(field = $) {
  if (field === $ && $('study').querySelector('input:invalid:not(#fraction), select:invalid'))
    throw Error('Check the outlined field. Enter a number within its range.')
  const c = { dimensions: dimIds.map((id) => +field(id).value), points, loads, goal: field('goal').value }
  for (const id of fieldIds) {
    const v = field(id).value
    if (id === 'support' || id === 'curve') c[id] = v
    else c[id] = percentFields.includes(id) ? v / 100 : Number(v)
  }
  c.build = { direction: field('buildAxis').value, angle: +field('angle').value,
    wall: +field('wall').value, stand: field('standing').value === 'free', requireWalls: field('wallRule').value !== 'prefer' }
  if (field('wallRule').value === 'robust') c.build.robust = true
  if (c.build.requireWalls && +field('wallLoss').value) c.build.wallLossMM = +field('wallLoss').value
  if (field('wallMode').value === 'lines') {
    c.build.filament = filamentSetup(field)
    c.build.wall = lineThickness(c.build.filament)
  } else if (field('filamentDensity').value) c.densityGPerCM3 = field('filamentDensity').valueAsNumber
  if (field('gravity').value) c.gravity = field('gravity').value
  if (field('preset').value==='custom') {
    c.stlUnits = field('stlUnits').value
    c.dimensions = imported.dims
  }
  c.regions = regions
  if (matingFaces.length) c.interfaces = matingFaces
  if (field('largeGrid').value === 'workstation') c.largeGrid = 'workstation'
  else if (field('largeGrid').value === 'on') c.largeGrid = true
  c.multigrid = field('multigrid').value === 'auto' ? 'auto' : field('multigrid').value === 'on'
  if (field('loadMode').value === 'separate') c.separate = true
  if (+field('sweep').value) c.sweep = +field('sweep').value
  if (field('symmetry').value) c.symmetry = field('symmetry').value
  if (field('coarseStart').value === 'on') c.coarseStart = true
  if (c.build.direction !== 'Auto' && field('layerFilter').value === 'on') c.build.layerFilter = true
  c.element = field('element').value
  c.settle = field('settle').value === 'on'
  if (field('elasticModel').value==='layers') {
    c.transverse = {axis:axisOf(c.build.direction),E3:+field('E3').value,nu13:+field('nu13').value,G13:+field('G13').value}
  } else if (field('yieldStrength').value) c.yieldMPa = field('yieldStrength').valueAsNumber
  for (const id of ['pressureMPa','torqueNmm']) if (+field(id).value) c[id] = +field(id).value
  for (const id of layerStrengths) if (field(id).value) c[id] = field(id).valueAsNumber
  c.ribs = ribConfig(field)
  if (searchMaterial(c)) c.fraction = presets[field('preset').value].fraction
  if (c.goal === 'movement') c.limit = Number(field('limit').value)
  return c
}

function message(text = '') {
  $('notice').classList.remove('inSetup')
  $('notice').hidden = !text
  $('notice').textContent = text
}
function pointLabel(point) {
  const mm = point.anchorMM || pointCenter(point, grid.pitch)
  if (point.sourceHit) {
    const xyz = p => p.map(pretty).join(', ')
    return 'STL (' + xyz(mm) + ') → ' + point.face + ' cell (' + xyz(pointCenter(point, grid.pitch)) + ') mm'
  }
  return point.face + '  ·  ' + mm.map((v, i) => 'XYZ'[i] + ' ' + pretty(v)).join('   ') + ' mm'
}
function saveEdit() {
  actions.push({ points, loads, selected })
}
function selectForce(index) {
  selected = index
  const load = loads[index]
  $('face').value = load.face
  $('u').value = Math.round(load.u * 100)
  $('v').value = Math.round(load.v * 100)
  $('force').value = +Math.hypot(...load.vector).toPrecision(7)
  $('forceLabel').textContent = 'F' + (index+1) + ' force (N)'
  $('force').setAttribute('aria-label', 'F' + (index+1) + ' magnitude in newtons')
  $('faceLabel').textContent = 'F' + (index+1) + ' face'
  $('moveLabel').textContent = $('moveForce').textContent = 'Move F' + (index+1)
  Array.from($('forceList').children).forEach((row, i) => {
    row.querySelector('button').setAttribute('aria-pressed', index === i)
  })
  const list = $('forceList'), row = list.children[index]
  if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop
  if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight)
    list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight
  labels()
  view.selected = index
  brushLabels()
  view.arrows()
}
function editLoads() {
  const list = $('forceList')
  if (list.children.length !== loads.length) {
    list.replaceChildren()
    loads.forEach((load, i) => {
      const row = document.createElement('div')
      row.className = 'forceRow'
      row.innerHTML = '<button type="button" title="Select F' + (i+1) + '">F' + (i+1) + '</button>' +
        [...'XYZ'].map((axis, d) => '<input type="number" data-axis="' + d +
          '" min="-100000000" max="100000000" required step="any" aria-label="F' + (i+1) + ' ' + axis + ' in newtons">').join('') +
        '<button type="button" aria-label="Remove F' + (i+1) + '" title="Remove force">×</button>'
      row.firstElementChild.style.setProperty('--paint',loadColor(i))
      row.firstElementChild.onclick = () => selectForce(i)
      row.lastElementChild.disabled = loads.length === 1
      row.lastElementChild.onclick = () => {
        saveEdit()
        loads = loads.filter((_, k) => k !== i)
        selected = Math.max(0, selected - Number(i <= selected))
        editLoads()
        refresh()
      }
      row.onfocusin = e => {
        if (e.target.tagName === 'INPUT' && i !== selected) selectForce(i)
      }
      list.append(row)
    })
  }
  loads.forEach((load, i) => {
    load.vector.forEach((n, d) => {
      list.children[i].children[d+1].value = +n.toPrecision(7)
    })
  })
  selectForce(selected)
}
function updateLoad(change) {
  const load = loads[selected]
  if (change.vector) {
    change.lastVector = validForce(change.vector) ? undefined : load.lastVector || load.vector
  }
  loads = loads.map((item, i) => i === selected ? { ...item, ...change } : item)
}
view.selectForce = selectForce
view.setVector = vector => {
  if (worker) return
  saveEdit()
  updateLoad({vector})
  editLoads()
  refresh()
}
function paintSummary(load) {
  if (!load?.faceCount) return 'No faces selected'
  return pretty(load.areaMM2) + ' mm² · ' + pretty(load.faceCount) + (load.faceCount===1 ? ' face' : ' faces')
}

function brushLabels() {
  const f = 'F' + (selected+1)
  const painted = !!loads[selected].paint
  const cells = view.tool === 'cells'
  const canErase = painted && !!model?.loads[selected]?.faceCount
  if (view.tool === 'erase' && !canErase) {
    view.tool = 'paint'
    $('viewport').dataset.place = 'paint'
  }
  $('erase').disabled = !canErase
  $('paintForce').setAttribute('aria-pressed', view.tool === 'paint')
  $('erase').setAttribute('aria-pressed', view.tool === 'erase')
  $('paintLabel').textContent = 'Paint ' + f
  $('brushAction').textContent = (painted && !loads[selected].cellFaces ? 'Edit ' : 'Paint ') + f
  $('cellLabel').textContent = cells ? f + ' cells' : 'Cells'
  $('cellForce').setAttribute('aria-pressed',cells)
  $('chooseCells').setAttribute('aria-pressed',cells)
  $('paintInfo').hidden = !painted
  $('paintInfo').textContent = f + (loads[selected].cellFaces ? ' cells · ' : ' paint · ') + paintSummary(model?.loads[selected])
  $('pointFields').hidden = painted
  $('placeForce').setAttribute('aria-label','Move ' + f + ' in one click')
  $('viewport').style.setProperty('--paint',loadColor(selected))
  $('areaTools').style.setProperty('--paint',loadColor(selected))
  if (cells) {
    const current = loads[selected]
    $('pickHint').textContent = current.cellFaces ? f + ' · ' + paintSummary(model?.loads[selected]) +
      ' · Tap again to remove' : 'Click a cell or drag a rectangle' + (painted ? ' to replace the paint' : ' for ' + f)
    return
  }
  if (!isBrush()) return
  $('pickHint').textContent = painted && model?.loads[selected]?.faceCount
    ? f + ' · ' + pretty(Math.hypot(...loads[selected].vector)) + ' N total · ' + paintSummary(model.loads[selected])
    : 'Drag on the part to paint ' + f + ' · Drag outside to rotate'
}
function isBrush() {
  return view.tool === 'paint' || view.tool === 'erase'
}
$('brushSize').oninput = () => {
  const input = $('brushSize')
  input.style.setProperty('--value', (input.value - input.min) / (input.max - input.min) * 100 + '%')
  $('brushReadout').value = input.value + ' px'
}
$('brushSize').oninput()

view.beginStroke = () => {
  const index = view.tool === 'add' ? loads.length : selected
  const current = config.loads[index]?.paint || []
  if (view.tool === 'cells') {
    const faces = config.loads[index].cellFaces ? current : []
    return {index,initial:new Map(faces.map(row=>[row[0],row]))}
  }
  return {
    index, erase:view.tool === 'erase', radius:+$('brushSize').value/2,
    masks:new Map(current.map(row=>[row[0],row.slice()])),
    samples:Math.round((model.loads[index]?.areaMM2 || 0)*64/model.pitch**2)
  }
}
view.brushAt = e => {
  const ring = $('brushCursor')
  if (!e) {
    ring.setAttribute('r',0)
    return
  }
  const rect = view.canvas.getBoundingClientRect()
  const x = e.clientX-rect.left, y = e.clientY-rect.top
  const stroke = view.stroke
  if (view.tool === 'cells') {
    ring.setAttribute('r',0)
    if (stroke && selectCellFaces(view,stroke,view.faceCode(e))) {
      const count = stroke.masks.size
      $('pickHint').textContent = 'F' + (stroke.index+1) + ' · ' + pretty(count*model.pitch**2) +
        ' mm² · ' + pretty(count) + (count===1 ? ' face' : ' faces')
      view.draw()
    }
    return
  }
  ring.setAttribute('cx',x)
  ring.setAttribute('cy',y)
  ring.setAttribute('r',stroke?.radius || +$('brushSize').value/2)
  if (stroke && view.hit && brushSegment(view, stroke, x, y)) {
    const area = stroke.samples * model.pitch**2/64
    $('pickHint').textContent = 'F' + (stroke.index+1) + ' · ' + pretty(area) + ' mm² · ' +
      pretty(stroke.masks.size) + (stroke.masks.size===1 ? ' face' : ' faces')
    view.draw()
  }
}
view.commitStroke = stroke => {
  if (worker || !model) return
  saveEdit()
  const next = { ...loads[selected], cell:undefined, anchorMM:undefined, anchorPitchMM:undefined, sourceHit:undefined,
    cellFaces:stroke.initial ? true : undefined,
    paintPitchMM:stroke.initial ? undefined : grid.pitch,
    paintGrid:paintDimensions(grid), paint:Array.from(stroke.masks.values()) }
  if (view.tool === 'add') {
    selected = loads.length
    loads = [...loads,next]
  } else updateLoad(next)
  if ((!next.paint.length && !next.cellFaces) || view.tool==='add') view.tool = 'paint'
  editLoads()
  refresh()
}

function placementControls() {
  const tool = view.tool, count = points.supports.length
  const inspecting = !!layers[mode.layer] || mode.compare || mode.layer === 'replay'
  $('focusModel').disabled = !!worker || !!tool || !model
  $('placement').hidden = !!worker || !model || inspecting
  $('chooseCells').disabled = $('brushForce').disabled = $('moveForce').disabled = $('addForce').disabled = !model
  const brushing = isBrush()
  $('paintForce').hidden = !!tool && !brushing
  $('cellForce').hidden = !!tool && tool !== 'cells'
  $('erase').hidden = $('brushControl').hidden = !brushing
  $('placeForce').hidden = $('addHere').hidden = $('placeSupport').hidden = brushing || tool === 'cells' || tool === 'mating'
  $('pickMating').setAttribute('aria-pressed',tool==='mating')
  $('brushForce').setAttribute('aria-pressed', brushing)
  brushLabels()
  $('vectorHint').hidden = !!tool || !!worker || !model || !view.overlays ||
    !$('notice').hidden || inspecting
  $('placeForce').setAttribute('aria-pressed', tool === 'load')
  $('moveForce').setAttribute('aria-pressed', tool === 'load')
  $('addForce').setAttribute('aria-pressed', tool === 'add')
  $('addHere').setAttribute('aria-pressed', tool === 'add')
  $('placeSupport').setAttribute('aria-pressed', tool === 'support')
  $('pointCount').hidden = !count
  $('pointCount').textContent = count
  $('undoPoint').hidden = !actions.length
  $('done').hidden = !tool
  $('pickHint').hidden = !tool || !!model?.issue
  $('hint').hidden = !!tool || inspecting
  $('fixtures').disabled = !!tool
  if (tool) $('viewport').dataset.place = view.tool
  else delete $('viewport').dataset.place
  $('contactInfo').hidden = !model
  if (!$('contactInfo').hidden) {
    const lines = loads.map((f,i) => {
      const load = model.loads[i]
      const area = f.paint ? paintSummary(load) : pretty(load.count*model.pitch**2)+' mm² on the grid'
      return 'F'+(i+1)+' · '+area+(f.cell ? ' · '+pointLabel(f) : '')
    })
    points.supports.forEach((p, i) => lines.push('Fixed ' + (i + 1) + ' on ' + pointLabel(p)))
    $('contactInfo').textContent = lines.join('\n')
  }
  view.showPatch(null)
}
function selectTool(tool) {
  if (view.tool === tool) tool = null
  if (!view.tool) previousMode = player
    ? { layer: 'replay', position: player.position, running: !!player.request }
    : mode
  view.tool = tool
  if (tool) {
    view.overlays = true
    $('fixtures').setAttribute('aria-pressed', 'true')
    if (innerWidth <= 860) $('viewport').scrollIntoView({block:'center'})
    else if (tool !== 'support' && tool !== 'mating') {
      const editor = $('forceEditor'), study = $('study')
      if (editor.offsetTop < study.scrollTop || editor.offsetTop + editor.offsetHeight > study.scrollTop + study.clientHeight)
        study.scrollTop = editor.offsetTop
    }
  }
  if (tool || !result) setMode('domain')
  else if (previousMode.layer === 'replay') startReplay(previousMode.position, previousMode.running)
  else setMode(previousMode.layer, previousMode.compare)
}
$('paintForce').onclick = () => selectTool('paint')
$('chooseCells').onclick = $('cellForce').onclick = () => selectTool('cells')
$('brushForce').onclick = () => selectTool(isBrush() ? null : 'paint')
$('erase').onclick = () => selectTool(view.tool === 'erase' ? 'paint' : 'erase')
$('placeForce').onclick = $('moveForce').onclick = () => selectTool('load')
$('addForce').onclick = $('addHere').onclick = () => selectTool('add')
$('placeSupport').onclick = () => selectTool('support')
$('pickMating').onclick = () => selectTool('mating')
$('done').onclick = () => selectTool(null)
document.addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]')) return
  if ((isBrush() || view.tool==='cells') && (e.ctrlKey || e.metaKey) && e.key.toLowerCase()==='z' &&
      !e.shiftKey && e.target.type!=='number' && !view.stroke && actions.length) {
    e.preventDefault()
    $('undoPoint').click()
    return
  }
  if (e.key !== 'Escape') return
  if (view.tool) selectTool(null)
  else if (view.focused) focusModel(false)
  else if (player) setMode('solid')
})
function setPoints(next) {
  points = next
  const count = points.supports.length
  $('pickedOption').textContent = count + (count === 1 ? ' fixed point' : ' fixed points')
  $('support').value = count ? 'points' : supportPreset
}
function supportIndex(point, cells) {
  const exact = points.supports.findIndex(p => samePoint(p, point))
  if (exact !== -1) return exact
  return points.supports.findIndex(p => p.face === point.face &&
    cells.some(({pos}) => pos.every((v, i) => v === p.cell[i])))
}
view.showPatch = (point) => {
  if (!isBrush()) $('brushCursor').setAttribute('r',0)
  if (view.tool === 'mating') {
    $('patchOutline').removeAttribute('d')
    return matingHint(point)
  }
  if (!point) {
    $('patchOutline').removeAttribute('d')
    if (isBrush() || view.tool==='cells') return
    const stl = $('preset').value === 'custom'
    const last = view.tool === 'load' ? loads[selected] : points.supports.at(-1)
    if (last?.sourceHit && (view.tool === 'load' || view.tool === 'support') && model) {
      $('pickHint').textContent = pointLabel(last)
      return
    }
    $('pickHint').textContent = view.tool === 'load' ? 'Pick ' + (stl ? 'an STL surface' : 'a face') + ' for F' + (selected+1) + ' · Drag to rotate'
      : view.tool === 'add' ? 'F' + (loads.length+1) + ' · Click a point or drag to paint'
      : points.supports.length ? 'Pick a spot to fix it. Pick it again to undo.'
        : stl ? 'Pick an STL surface to hold in place.' : 'Pick the first point to hold in place.'
    return
  }
  if (point.sourceHit) {
    const [x,y] = view.project(...point.anchorMM), ring = $('brushCursor')
    ring.setAttribute('cx',x)
    ring.setAttribute('cy',y)
    ring.setAttribute('r',4)
    if (!point.cell) {
      $('patchOutline').removeAttribute('d')
      $('pickHint').textContent = 'This grid misses the STL wall. Try more cells.'
      return
    }
  }
  const cells = view.tool==='cells' ? [{pos:point.cell}] : patchCells(grid, point, config.patch)
  const index = view.tool === 'support' ? supportIndex(point, cells) : -1
  if (view.tool!=='cells') $('pickHint').textContent = index < 0 ? pointLabel(point) : 'Remove fixed point ' + (index + 1)
  const d = axisOf(point.face), a = (d + 1) % 3, b = (d + 2) % 3
  let path = ''
  const patch = index < 0 ? cells : patchCells(grid, points.supports[index], config.patch)
  for (const {pos} of patch) {
    const p = pos.slice()
    if (point.face[0] === '+') p[d]++
    for (const [i, j] of [[0,0],[1,0],[1,1],[0,1]]) {
      p[a] = pos[a] + i
      p[b] = pos[b] + j
      const [x, y] = view.project(...p.map(v => v * grid.pitch))
      path += (i || j ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1)
    }
    path += 'Z'
  }
  $('patchOutline').setAttribute('d', path)
}
view.place = (point) => {
  if (worker || !grid) return
  if (view.tool === 'mating') return pickMating(point)
  if (!point.cell) return view.showPatch(point)
  const current = loads[selected]
  if (view.tool === 'load' && samePoint(point, current) && point.sourceHit?.triangle===current.sourceHit?.triangle &&
      (!point.sourceHit || point.anchorMM.every((v,i)=>v===current.anchorMM[i]))) return
  saveEdit()
  if (!point.sourceHit) point = {...point, anchorMM:pointCenter(point, grid.pitch), anchorPitchMM:grid.pitch, sourceHit:undefined}
  if (view.tool !== 'support') {
    const dims = [grid.nx, grid.ny, grid.nz]
    const [u, v] = point.cell.map((n, i) => (n + 0.5) / dims[i])
      .filter((_, i) => i !== axisOf(point.face))
    const load = { ...loads[selected], paint:undefined, paintGrid:undefined, paintPitchMM:undefined, cellFaces:undefined, ...point, u, v }
    if (view.tool === 'add') {
      selected = loads.length
      loads = [...loads,load]
    } else updateLoad(load)
    editLoads()
  } else {
    const { supports } = points
    const index = supportIndex(point, patchCells(grid, point, config.patch))
    setPoints({ ...points, supports: index < 0 ? [...supports, point] : supports.filter((_, i) => i !== index) })
  }
  refresh()
}
$('undoPoint').onclick = () => {
  const previous = actions.pop()
  setPoints(previous.points)
  loads = previous.loads
  selected = previous.selected
  editLoads()
  refresh()
}

function originalMesh(tool) {
  if ($('preset').value === 'custom' && (!tool || ['load','support','mating'].includes(tool)))
    return matingView()
  return domainMesh ??= voxelMesh(grid)
}

function setMode(id, compare = false) {
  view.stroke = null
  view.brushAt(null)
  if (player) cancelAnimationFrame(player.request)
  player = null
  const replaying = id === 'replay'
  $('replay').hidden = !result || replaying
  view.playback = replaying
  $('playback').hidden = !replaying
  $('fixtures').hidden = replaying
  if (id === 'domain' || replaying) compare = false
  const layer = layers[id]
  if (result?.originalError) {
    const unavailable = compare && layer
    if (unavailable) compare = false
    message(unavailable ? 'Original map unavailable. ' + result.originalError : '')
  }
  mode = { layer: id, compare }
  if (id !== 'domain') view.tool = null
  for (const tab of modes) {
    const active = tab === 'compare' ? compare : tab === id
    $(tab).classList.toggle('active', active)
    $(tab).setAttribute('aria-pressed', String(active))
  }
  $('heat').hidden = !layer
  $('comparison').hidden = !compare
  placementControls()
  if (!model) return
  if (id === 'domain' || !result || replaying) {
    view.set(model, config, originalMesh(view.tool))
    return
  }
  let map
  if (layer) {
    const after = result.fields[id], before = result.originalFields?.[id]
    const limit = Math.max(fieldLimit(after, result.fill), fieldLimit(before, grid.active))
    map = { after, before, beforeFill:grid.active, limit: limit || 1, fill: id === 'energy' ? null : result.fill }
    const measure = fields => precision(fieldSummary(fields)[layer.key])
    const pair = compare && before
    const value = id === 'energy' ? 'Total' : 'Peak'
    $('heatLabel').textContent = layer.name + (pair ? ' · shared scale' : '')
    $('heatReadout').textContent = value + ' · ' + (pair ? 'Original ' + measure(result.originalFields) +
      ' → Optimized ' : '') + measure(result.fields) + ' ' + layer.unit
    $('heatMax').textContent = (limit ? '≥ ' + precision(limit) : '0') + ' ' + layer.unit
  }
  let original = compare ? originalMesh() : null
  if (layer && original?.flat) {
    mappedOriginal ??= mapSurface(original, model.pitch)
    original = mappedOriginal
  }
  view.set(model, config, result.mesh, map, original)
}

function showFrame(position) {
  const t = clamp(position, 0, 1)
  player.position = t
  const bar = $('scrub')
  bar.value = Math.round(1000 * t)
  bar.style.setProperty('--value', 100 * t + '%')
  let label
  if (t <= .06) {
    label = 'Original'
    if (view.mesh !== originalMesh()) view.set(model, config, originalMesh())
  } else if (t >= 1) {
    label = 'Selected design'
    view.set(model, config, result.mesh)
  } else {
    player.render ??= replayGeometry(model, result)
    const {mesh,iter} = player.render((t - .06) / .94)
    label = iter === null ? 'Fitting the surface' : 'Iteration ≈ ' + iter + ' / ' + result.history.length
    view.set(model, config, mesh)
  }
  $('frameLabel').textContent = label
  bar.setAttribute('aria-valuetext', label)
}

function play(running) {
  cancelAnimationFrame(player.request)
  player.request = null
  $('play').setAttribute('aria-label', running ? 'Pause replay' : 'Play replay')
  $('play').textContent = running ? 'Ⅱ' : '▶'
  if (!running) return
  if (player.position === 1) showFrame(0)
  let last
  function advance(now) {
    const step = last ? Math.min(80,now-last) : 0
    last = now
    const next = player.position + step / 6200
    if (next >= 1) {
      setMode('solid')
      return
    }
    showFrame(next)
    player.request = requestAnimationFrame(advance)
  }
  player.request = requestAnimationFrame(advance)
}

function startReplay(position = 0, running = true) {
  if (!result?.frames.length) return
  setMode('replay')
  player = {}
  showFrame(position)
  play(running)
}
$('replay').onclick = () => startReplay()
$('play').onclick = () => play(!player.request)
$('scrub').oninput = () => {
  play(false)
  showFrame(Number($('scrub').value) / 1000)
}
$('skip').onclick = () => setMode('solid')

const divider = $('divider')
function setSplit(percent) {
  const position = clamp(percent, 0, 100)
  $('comparison').style.setProperty('--split', position + '%')
  divider.setAttribute('aria-valuenow', Math.round(position))
  divider.setAttribute('aria-valuetext', Math.round(position) + '% original')
}
divider.onpointerdown = (e) => divider.setPointerCapture(e.pointerId)
divider.onpointermove = (e) => {
  if (!divider.hasPointerCapture(e.pointerId)) return
  const rect = $('viewport').getBoundingClientRect()
  setSplit((100 * (e.clientX - rect.left)) / rect.width)
}
divider.onkeydown = (e) => {
  const current = Number(divider.getAttribute('aria-valuenow'))
  const positions = {
    ArrowLeft: current - 5,
    ArrowDown: current - 5,
    ArrowRight: current + 5,
    ArrowUp: current + 5,
    Home: 0,
    End: 100,
  }
  if (!Object.hasOwn(positions, e.key)) return
  e.preventDefault()
  setSplit(positions[e.key])
}
divider.ondblclick = () => setSplit(50)

function plotCompliance(history) {
  const plot = $('plot')
  $('steps').textContent = history.length + ' / ' + (config?.iterations || 0)
  plot.style.visibility = history.length < 2 ? 'hidden' : ''
  plot.parentNode.title = ''
  if (history.length < 2) return
  const max = Math.max(...history),
    range = max - Math.min(...history) || 1
  const points = history.map((c, i) => [
    (i * 238) / ((result?.history.length ?? config.iterations) - 1) + 1,
    4 + (45 * (max - c)) / range,
  ])
  const path = 'M' + points.join(' L')
  $('chartLine').setAttribute('d', path)
  $('chartFill').setAttribute('d', path + ' V55 H1Z')
  const label =
    'Density search compliance, ' + precision(history[0]) + ' to ' + precision(history.at(-1)) + ' N mm'
  plot.setAttribute('aria-label', label)
  plot.parentNode.title = label
}
function toggleResultActions(available) {
  $('replay').hidden = !available || !!player
  $('printCheck').hidden = $('verify').hidden = !available
  $('verify').classList.toggle('risk', !!failedGridCheck(result))
  for (const id of [...Object.keys(layers), 'compare', 'export', 'report']) $(id).disabled = !available
}
function projectionReport(projections) {
  if (!projections) return ''
  const row = (label,p) => '<li>' + label + ' · ' + pretty(p.volume) + ' mm³ · ' +
    precision(p.movement) + ' mm movement · thinnest sample ' + precision(p.walls.minimum) + ' mm</li>'
  return '<h3>Wall sensitivity</h3><p>The two extra solves shift the density threshold by 0.05 in each direction. ' +
    'The volume target applies to the saved shape. The shifts do not represent a printer tolerance in millimeters.</p><ul>' +
    row('Thinner',projections.eroded) + row('Thicker',projections.dilated) + '</ul>'
}

function bondReport(axes) {
  if (!axes) return ''
  const rows = axes.map(({axis,tensionMPa,shearMPa,tensionRatio,shearRatio}) => {
    const stress = (value,ratio) => precision(value) + ' MPa' + (ratio==null ? '' : ' (' + precision(ratio) + '×)')
    return '<li>' + axis + ' up · tension ' + stress(tensionMPa,tensionRatio) +
      ' · shear ' + stress(shearMPa,shearRatio) + '</li>'
  })
  return '<h3>Stress across printed layers</h3><p>Each ratio divides your measured strength by peak stress. ' +
    'Below 1×, the estimated stress exceeds that strength. Opposite build directions share a layer plane.</p><ul>' +
    rows.join('') + '</ul><p>These checks omit combined failure, sparse infill and print defects.</p>'
}

function savedGrams() {
  const density = solidDensity(config)
  return density && (model.total * model.pitch**3 - result.volume) * density / 1000
}

function firstYieldFactor(stress) {
  return !config.transverse && config.yieldMPa>0 && stress>0 ? config.yieldMPa/stress : undefined
}

function studyMeasures(stress) {
  const density = solidDensity(config)
  const change = (before,after) => before ? 100*(after/before-1) : null
  const gridChanges = {}
  for (const [method,fine] of Object.entries(result.checks || {})) {
    gridChanges[method] = {movementPercent:change(result.movement,fine.movement),
      peakStressPercent:change(stress,fine.maxVonMisesMPa),
      factorAgainstYield:firstYieldFactor(fine.maxVonMisesMPa)}
  }
  const yieldStatus = config.transverse ? 'layered' : !(config.yieldMPa>0) ? 'missingStrength' :
    !(stress>0) ? 'noPeakStress' : 'estimated'
  const layers = result.layerStress
  const layerChecks = layers && [...'XYZ'].map((axis,i) => {
    const tensionMPa = layers.tensionMPa[i], shearMPa = layers.shearMPa[i]
    return {axis,tensionMPa,shearMPa,
      tensionRatio:config.layerTensionMPa && tensionMPa>0 ? config.layerTensionMPa/tensionMPa : undefined,
      shearRatio:config.layerShearMPa && shearMPa>0 ? config.layerShearMPa/shearMPa : undefined}
  })
  return { massG:density ? result.volume*density/1000 : null, solidGramsSaved:savedGrams() || undefined,
    layerChecks:config.transverse && layerChecks ? [layerChecks[config.transverse.axis]] : layerChecks,
    yieldStatus,factorAgainstYield:firstYieldFactor(stress),
    trimmedFactorAgainstYield:firstYieldFactor(result.designExport?.trim?.maxVonMisesMPa),
    gridChanges,iterations:result.history.length }
}

function metrics() {
  toggleResultActions(!!result)
  const automatic = config && searchMaterial(config)
  const fraction = result?.volumeFraction ?? (automatic ? null : config?.fraction)
  const targets = model ? materialTargets(model, config) : []
  $('materialTitle').textContent = result ? 'Volume kept' : 'Volume to keep'
  $('volumeRing').hidden = !fraction
  $('volumeRing').style.setProperty('--kept', 100 * (fraction || 0) + '%')
  $('used').textContent = fraction ? (100 * fraction).toFixed(1) + '%' : automatic ? 'Auto' : '—'
  $('volume').textContent = result ? pretty(result.volume / 1000) + ' cm³' :
    automatic && targets.length ? targets.length + (targets.length === 1 ? ' starting target' : ' starting targets') : 'Of original volume'
  $('deflect').textContent = result ? precision(result.movement) :
    config?.limit > 0 ? '≤ ' + precision(config.limit) : '—'
  $('deflectUnit').hidden = !result && !(config?.limit > 0)
  $('defText').textContent = loads.length > 1 || model?.forces.length>1 ? 'Largest at any load' : 'Along the force'
  $('winner').textContent = result?.curve ?? (config?.curve === 'Auto' ? 'Auto' : config?.curve || '—')
  $('triangles').textContent = result ? pretty(result.triangles) + ' triangles' :
    config?.curve === 'Auto' ? 'Five curves to try' : 'One curve'
  $('resultTitle').textContent = worker ? 'Finding a shape' : result ? (100 * (1 - fraction)).toFixed(1) + '% less material' : 'Study settings'
  if (result) {
    const { print, walls, upright } = result.build
    const grams = savedGrams()
    if (grams) $('volume').textContent = '≈ ' + precision(grams) + ' g saved (solid)'
    const warn = !(upright.margin > 0 && upright.contact && print.margin > 0 && print.contact) || walls.thin || !walls.tested
    $('printCheck').classList.toggle('risk', !!warn)
    $('printCheck').title = 'Review bed contact, overhangs and walls with ' + print.direction + ' up'
  }
  $('gain').textContent = result && automatic ? 'Chosen from ' + result.results.filter(r => !r.error).length + ' shapes' : ''
  $('smoothing').textContent = model ? pretty(config.radius * model.pitch) + ' mm · auto' : 'Auto'
  const goal = $('goal').value
  $('fraction').min = model?.minPercent ?? 12
  $('fraction').max = model?.maxPercent ?? 80
  updateRegions()
  $('goalHint').classList.toggle('prompt', !!model?.goalIssue)
  $('goalHint').textContent = model?.goalIssue || (goal === 'movement'
    ? 'Find a light shape that meets your limit. We check movement along each force.'
    : goal === 'volume'
      ? 'Keep ' + (model?.minPercent ?? 12) + '–' + (model?.maxPercent ?? 80) + '% of the starting volume. The contacts need room to stay solid.'
      : 'Compare stiffness per cm³ at several amounts of material.')
  $('state').classList.toggle('solved', !!result)
  plotCompliance(iterationHistory)
}

function busy(running) {
  for (const id of ['import', 'settings', 'restore', 'studies']) $(id).disabled = running
  $('vectors').toggleAttribute('inert', running)
  $('runLabel').textContent = running ? 'Stop optimization' : 'Run optimization'
  $('run').classList.toggle('running', running)
  $('progress').style.width = '0%'
  $('eta').hidden = true
}
function showGridSize({dimensions,resolution,largeGrid}) {
  const length = Math.max(...dimensions)
  const shapeAt = n => dimensions.map(v=>Math.round(v/(length/n)))
  const size = ([x,y,z]) => x*y*z
  const shape = shapeAt(resolution)
  const thin = Math.min(...shape)<3
  $('gridBudget').hidden = !thin && resolution<64 && !largeGrid
  if ($('gridBudget').hidden) return
  const limit = designCellLimit(largeGrid)
  $('gridEstimate').textContent = shape.join(' × ') + ' · ' + pretty(size(shape)) +
    ' cells in the box · ' + precision(length/resolution) + ' mm per cell.'
  if (thin || size(shape)>limit) {
    const options = [...$('resolution').options].map(option=>Number(option.value))
    const fit = (thin ? options : options.reverse()).find(n=>{
      const dims = shapeAt(n)
      return Math.min(...dims)>=3 && size(dims)<=limit
    })
    if (!fit) $('gridMemory').textContent = 'No grid in this budget fits three cells across the thinnest side.'
    else $('gridMemory').textContent = thin
      ? 'Choose ' + fit + ' cells to fit three across the thinnest side.'
      : 'This budget fits up to ' + fit + ' cells along the longest side.'
    return
  }
  const nodes = size(shape.map(n=>n+1))
  const adjacentPairs = size(shape.map(n=>3*n+1))
  const upperBlocks = (nodes+adjacentPairs)/2
  const mib = Math.ceil(upperBlocks*9*Float64Array.BYTES_PER_ELEMENT/2**20)
  $('gridMemory').textContent = 'Up to ' + mib + ' MiB for stiffness values alone. ' +
    (size(shape)>designCellLimit() ? 'Fine grids can use gigabytes. Start smaller on phones.' :
      'Leave room for loads, replay and export.')
}

function refresh(sample = false) {
  clearTimeout(refreshId)
  resetFix()
  labels()
  message()
  result = model = config = null
  setSplit(50)
  iterationHistory = []
  $('state').textContent = 'Ready to solve'
  $('gridEstimate').textContent = ''
  $('gridMemory').textContent = ''
  $('wallGrid').textContent = ''
  $('narrowWall').hidden = true
  $('cells').textContent = ''
  try {
    config = readConfig()
    showGridSize(config)
    if (!config.build.filament) {
      const {lineWidthMM,estimatedWidth}=filamentSetup()
      if (config.build.wall<lineWidthMM) {
        $('narrowWall').textContent='For filament printing, this target is narrower than one '+
          (estimatedWidth ? 'estimated ' : '')+precision(lineWidthMM)+' mm line. A rib can disappear in the slicer. Check Filament lines.'
        $('narrowWall').hidden=false
      }
    }
    grid ??= designGrid(config, $('preset').value === 'custom' ? imported : null)
    config.radius = smoothingRadius(grid)
    if (config.build.requireWalls) {
      const target = wallTarget(config.build)
      const width = target/grid.pitch
      $('wallGrid').textContent = 'Checking ' + precision(target) + ' mm including loss. ' +
        (width<1 ? 'One grid cell is wider than this wall. Try a finer grid to resolve it under load.'
          : 'That spans about ' + pretty(width) + ' cells on this grid.')
    }
    points = {...points, supports:points.supports.map((p,i)=>regridPoint(p,grid,'fixed point '+(i+1)))}
    config.points = points
    loads = loads.map((load,i)=>regridPoint(load,grid,'F'+(i+1)))
    config.loads = loads.map(load=>regridLoad(load,grid))
    model = applyContacts(grid, config)
    if(config.ribs && !model.issue) model.issue = ribIssue(model,config.ribs)
    if (model.issue) {
      const lost = loads.findIndex((load,i)=>load.paint?.length && !config.loads[i].paint.length)
      if (lost>=0) message('This grid could not keep the ' + (loads[lost].cellFaces ? 'cell selection' : 'painted area') +
        ' for F'+(lost+1)+'. Restore the previous grid or select the area again.')
      else if (!model.goalIssue) message(model.issue)
      $('state').textContent = 'Check setup'
    } else if (clearedPoints) {
      message('The grid changed. Check the forces and pick your fixed points again.')
    }
    clearedPoints = false
    const { nx, ny, nz, total, pitch } = model
    $('cells').textContent = pretty(total) + ' cells · ' + pretty(pitch) + ' mm grid'
    $('cells').title = [nx, ny, nz].map((n) => pretty(n * pitch)).join(' × ') + ' mm'
    if (sample) {
      const data = JSON.parse($('sample').textContent)
      const bytes = s => Uint8Array.from(atob(s), ch => ch.charCodeAt(0))
      const decode = s => new Float32Array(bytes(s).buffer)
      const fields = maps => Object.fromEntries(Object.entries(maps).map(([key,v]) => [key,decode(v)]))
      const density = decode(data.density)
      const { mesh, fill } = surface(model, density, data.curve, data.fraction)
      result = { ...data, ...validateMesh(mesh), mesh, density, fill: Float32Array.from(fill),
        alternatives: data.alternatives.map(d=>({...d,density:decode(d.density)})),
        fields: fields(data.fields), originalFields: fields(data.originalFields),
        frames: data.frames.map(({iter,values}) => ({iter,values:bytes(values)})) }
      iterationHistory = data.history
      $('state').textContent = 'Solved example'
    }
    setMode(result ? 'solid' : 'domain')
  } catch (e) {
    message(e.message)
    $('state').textContent = 'Check setup'
    model = null
    result = null
    view.tool = null
    setMode('domain')
    view.mesh = view.hit = null
    view.arrows()
    $('scene').width = $('scene').width
  }
  $('run').disabled = !model || !!model.issue
  metrics()
  checkSetup()
}

function clearGrid(keepPicks = false) {
  grid = domainMesh = mappedOriginal = null
  if (!keepPicks) {
    actions.length = 0
    setPoints({supports: []})
  }
  view.tool = null
  view.hit = null
}
function loadPreset(name, sample = false) {
  if (view.focused) focusModel(false)
  $('preset').value = name
  supportPreset = presets[name].support
  clearedPoints = false
  clearGrid()
  fields(presets[name])
  loads = [presetForce(presets[name])]
  selected = 0
  editLoads()
  if (sample) {
    for (const panel of $('study').querySelectorAll('details')) panel.open = false
    $('study').scrollTop = 0
  }
  view.reset()
  refresh(sample)
}
$('study').oninput = (e) => {
  if (e.target.id === 'backingDepth') return
  if (e.target.id === 'matingKind') {
    matingHelp()
    return
  }
  resetFix()
  if (player) setMode('solid')
  const id = e.target.id
  if (id === 'preset') {
    loadPreset(e.target.value)
    return
  }
  if (id === 'goal') goalFields()
  if (id === 'elasticModel' && $('elasticModel').value==='layers') {
    if ($('buildAxis').value==='Auto') $('buildAxis').value = '+Z'
    $('yieldStrength').value = ''
  }
  if (id === 'materialDirection') $('buildAxis').value = $('materialDirection').value
  if (id === 'buildAxis' && $('buildAxis').value === 'Auto') $('layerFilter').value = 'off'
  if (['goal','ribMode','ribSpace'].includes(id)) ribControls()
  if (e.target.dataset.axis !== undefined) {
    const vector = loads[selected].vector.slice()
    vector[+e.target.dataset.axis] = Number(e.target.value)
    updateLoad({vector})
    $('force').value = +Math.hypot(...vector).toPrecision(7)
    actions.length = 0
  } else if (id === 'force') {
    if (e.target.validity.valid) {
      const current = loads[selected].lastVector || loads[selected].vector
      const n = Math.hypot(...current)
      const vector = current.map(v => v*Number(e.target.value)/n)
      updateLoad({vector})
      const row = $('forceList').children[selected]
      vector.forEach((v,i) => row.children[i+1].value = +v.toPrecision(7))
      actions.length = 0
    }
  } else if (id === 'stlUnits') {
    scaleImport()
  } else if (id === 'resolution' || id === 'largeGrid') {
    if (id==='resolution' && +$('resolution').value < 64) $('largeGrid').value = 'off'
    clearGrid(true)
  } else if (dimIds.includes(id)) {
    const valid = dimIds.every(key=>$(key).validity.valid)
    if (valid) {
      if (loads.some(f => f.cell) || points.supports.length) clearedPoints = true
      loads = loads.map(({cell,anchorMM,anchorPitchMM,sourceHit,paintPitchMM,...load}) => load)
    }
    clearGrid(!valid)
  } else if (id === 'support') {
    supportPreset = $('support').value
    setPoints({ ...points, supports: [] })
    actions.length = 0
  } else if (id === 'face' || id === 'u' || id === 'v') {
    updateLoad({cell:undefined,anchorMM:undefined,anchorPitchMM:undefined,sourceHit:undefined,paint:undefined,paintGrid:undefined,
      cellFaces:undefined,paintPitchMM:undefined,face:$('face').value,u:+$('u').value/100,v:+$('v').value/100})
    actions.length = 0
  }
  if (['material','E','nu'].includes(id))
    for (const key of ['yieldStrength',...layerStrengths]) $(key).value = ''
  if (id === 'material' && materials[e.target.value]) {
    for (const key of ['E3','G13','nu13']) $(key).value = ''
    const [E, nu] = materials[e.target.value]
    $('E').value = E
    $('nu').value = nu
  }
  if (id === 'nu' || id === 'E') $('material').value = 'Custom'
  labels()
  if (['wallMode','elasticModel','materialDirection','gravity'].includes(id) || setupFields.includes(id) || directionalFields.includes(id) || layerStrengths.includes(id)) updateFilament()
  $('undoPoint').hidden = !actions.length
  result = null
  $('run').disabled = true
  toggleResultActions(false)
  clearTimeout(refreshId)
  const delay = e.target.type === 'range' ? 65 : e.target.validity.valid ? 0 : 500
  refreshId = setTimeout(() => refresh(), delay)
}
$('study').onsubmit = (e) => e.preventDefault()
$('addRegion').onclick = () => editRegion(regions.length)
$('studies').onclick = openStudies
$('autoFix').onclick = ()=>applyFix(false)
$('fixRun').onclick = ()=>applyFix(true)
$('testMaterial').onclick = ()=>runStudy(fixState.trials)
$('undoFix').onclick = ()=>{
  if (!fixState?.before) return
  if (worker) finish(null)
  installFix(fixState.before)
  if (!$('run').disabled) $('run').focus({preventScroll:true})
}
$('showProblem').onclick = ()=>focusSetting(fixState.field,fixState.index)
$('saveSetup').onclick = saveFilament
$('loadGuide').onclick = () => $('guideFile').click()
$('guideFile').onchange = readGuide
$('loadSetup').onclick = () => {
  for (const id of ['yieldStrength',...layerStrengths]) $(id).value = ''
  loadFilament()
}
$('restore').onclick = () => loadPreset('beam', true)

// The bar tracks milestones. Only like-for-like completed work informs a time estimate.
function studyProgress() {
  const started = performance.now()
  let phase, first, since, estimate, width = 0
  const duration = seconds => seconds >= 60 ? Math.ceil(seconds / 60) + ' min' : seconds + ' s'
  const refresh = () => {
    const now = performance.now()
    const left = Math.ceil((estimate - now) / 1000)
    const elapsed = Math.floor((now - started) / 1000)
    const label = (elapsed < 60 ? elapsed + ' s' : Math.floor(elapsed / 60) + ' min ' + elapsed % 60 + ' s') +
      ' elapsed' + (left >= 2 ? ' · About ' + duration(left) + ' of ' + phase + ' left' : '')
    $('eta').hidden = elapsed < 1
    if ($('eta').textContent !== label) $('eta').textContent = label
  }
  const clock = setInterval(refresh, 1000)
  refresh()
  function advance(percent, name, index, count) {
    const now = performance.now()
    if (phase !== name) {
      phase = name
      first = index
      since = now
    }
    const completed = index - first
    estimate = completed >= 2 && index < count ? now + (now - since) * (count - index) / completed : 0
    width = Math.max(width, percent)
    $('progress').style.width = width + '%'
    refresh()
  }
  return { advance, clock }
}

function finish(solved, error, recovery) {
  clearInterval(worker?.clock)
  worker?.terminate()
  worker = null
  busy(false)
  result = solved
  if (solved) {
    if (fixState?.kind==='applied') solved.setupChanges = fixState.changes.map(row=>row.text)
    rememberStudy()
    saveRecovery(recentRuns[0])
    iterationHistory = solved.history
    if (config.build.filament) $('layerHeight').value = config.build.filament.layerHeightMM
  }
  $('state').textContent = solved ? 'Solved' : error ? 'Solve failed' : 'Stopped'
  if (error) message(error)
  if (solved && !matchMedia('(prefers-reduced-motion: reduce)').matches) startReplay()
  else setMode(solved ? 'solid' : 'domain')
  metrics()
  if (error) solveFix(error, recovery)
}
$('run').onclick = () => runStudy()
function runStudy(trials) {
  if (cancelImport) return cancelImport()
  if (worker) {
    finish(null)
    return
  }
  if (!model || model.issue) return
  if (fixState?.kind !== 'applied') resetFix()
  saveRecovery()
  message()
  iterationHistory = []
  result = null
  worker = new Worker(workerURL)
  busy(true)
  metrics()
  view.tool = null
  setMode('domain')
  if (innerWidth <= 860) $('viewport').scrollIntoView({ block: 'start' })
  const percent=trials?.[0]
  $('state').textContent = percent ? 'Testing '+percent+'% material' : 'Setting up the grid'
  const job = worker
  const { advance, clock } = studyProgress()
  job.clock = clock
  job.onmessage = ({ data: p }) => {
    if (job !== worker) return
    if (p.stage === 'restart') {
      iterationHistory = []
      advance(0)
      $('state').textContent = 'Restarting on the full grid. ' + p.reason
    }
    if (p.stage === 'equilibrium') {
      $('state').textContent = p.phase + ' · case ' + p.load + ' · step ' + p.steps
    }
    if (p.stage === 'density') {
      iterationHistory.push(p.compliance)
      const count = p.coarse ? Math.floor(config.iterations / 2) : config.iterations
      advance(60 * p.iter / config.iterations, p.coarse ? 'coarse iterations' : 'iterations', p.iter, count)
      $('state').textContent = 'Iteration ' + p.iter + ' of ' + config.iterations +
        (p.coarse ? ' · coarse grid' : p.searchCells<(model.available ?? model.total) ? ' · ' + pretty(p.searchCells) + ' cells by symmetry' : '')
      plotCompliance(iterationHistory)
    }
    if (p.stage === 'curve') {
      $('state').textContent = 'Shape ' + (p.index + 1) + ' of ' + p.count + ' · ' + Math.round(100 * p.fraction) + '% · ' + p.curve
      const span = config.goal === 'movement' && config.curve === 'Auto' ? 24 : 36
      advance(60 + span * p.index / p.count, 'shape tests', p.index, p.count)
    }
    if (p.stage === 'narrow') {
      $('state').textContent = 'Checking lighter shapes · ' + pretty(100 * p.fraction) + '% · ' + p.curve
      advance(84 + p.round)
    }
    if (p.stage === 'ribLimit') {
      advance(99)
      $('state').textContent = 'Testing a lighter rib · ' + pretty(100*p.fraction) + '% kept'
    }
    if (p.stage === 'efficiency') {
      $('state').textContent = 'Checking efficiency at ' + pretty(100*p.fraction) + '% · ' + p.curve
      advance(98)
    }
    if (p.stage === 'refine') {
      $('state').textContent = p.variant === 'rib' ? 'Testing curved ribs · ' + (p.index+1) + ' of ' + p.count :
        p.variant === 'wall' ? 'Reinforcing thin wall samples' :
        p.variant === 'smooth' ? 'Checking a smoother contour' :
        p.variant === 'support' ? 'Checking layers with ' + p.direction + ' up' : 'Redistributing material'
      if (p.variant === 'rib') advance(98 + p.index / p.count, 'rib tests', p.index, p.count)
      else advance(p.variant === 'support' || p.variant === 'wall' ? 98 : p.variant === 'smooth' ? 97 : 96)
    }
    if (p.stage === 'original') {
      $('state').textContent = 'Checking the original under the same loads'
      advance(99)
    }
    if (p.stage === 'done') {
      if (!percent) return finish(p.solved)
      finish(null)
      $('state').textContent = 'Trial complete'
      const walls = config.build.requireWalls
        ? ' It passed the '+precision(wallTarget(config.build))+' mm wall checks.' : ''
      previewFix({fraction:percent},loads,'The tested shape has one connected shell.'+walls+
        ' Your original target stays in place until you accept.',
        {title:'Passed at '+percent+'% material',solved:p.solved})
    }
    if (p.stage === 'error') {
      if (trials?.length>1 && ['shape','walls'].includes(p.recovery?.kind)) {
        finish(null)
        return runStudy(trials.slice(1))
      }
      if (percent) return finish(null,'Trial at '+percent+'% failed. Your settings are unchanged. '+p.message)
      finish(null, p.message, p.recovery)
    }
  }
  job.onerror = (e) => job === worker && finish(null, e.message || 'The calculation stopped. Try a coarser grid.')
  worker.postMessage({model,config:percent ? {...config,fraction:percent/100} : config})
}
for (const id of modes) $(id).onclick = () => {
  if (id === 'compare') setMode(layers[mode.layer] ? mode.layer : 'solid', !mode.compare)
  else setMode(id, mode.compare)
}
$('iso').onclick = () => view.reset()
$('plus').onclick = () => view.zoomBy(1.18)
$('minus').onclick = () => view.zoomBy(1 / 1.18)
$('fitView').onclick = () => {
  view.fitPending = true
  view.draw()
}
function focusModel(enabled) {
  view.focused = enabled
  document.body.classList.toggle('focused', enabled)
  $('focusModel').setAttribute('aria-pressed', enabled)
  $('focusModel').title = enabled ? 'Show panels and loads (Esc)' : 'Hide panels and loads'
  view.draw()
}
$('focusModel').onclick = () => focusModel(!view.focused)
$('fixtures').onclick = () => {
  view.overlays = !view.overlays
  placementControls()
  $('fixtures').setAttribute('aria-pressed', view.overlays)
  view.draw()
}

let cancelImport
$('import').onclick = () => $('file').click()
$('file').onchange = async () => {
  const file = $('file').files[0]
  $('file').value = ''
  if (!file || worker || cancelImport) return
  const job = new Worker(workerURL)
  const disabled = $('run').disabled
  busy(true)
  $('run').disabled = false
  $('runLabel').textContent = 'Stop import'
  message('Checking the STL…')
  function finishImport(data) {
    if (cancelImport!==finishImport) return
    job.terminate()
    cancelImport = null
    busy(false)
    $('run').disabled = disabled
    message()
    if (!data) return
    if (!data.message) importSTL(data.part,file.name)
    else if (data.part) reviewSTL(data,file.name)
    else message(data.message)
  }
  cancelImport = finishImport
  job.onmessage = e => finishImport(e.data)
  job.onerror = () => finishImport({message:'Could not read the STL. Try a smaller mesh.'})
  try {
    if (file.size > 40*1024*1024) {
      const header = new DataView(await file.slice(0,84).arrayBuffer())
      if (file.size>80*1024*1024 || 84+50*header.getUint32(80,true)!==file.size)
        throw Error('Choose an ASCII STL up to 40 MB or a binary STL up to 80 MB.')
    }
    const importBuffer = await file.arrayBuffer()
    if (cancelImport===finishImport) job.postMessage({importBuffer},[importBuffer])
  } catch(error) {
    finishImport({message:error.message})
  }
}

function download(data, extension, mime, suffix = '', curve = result.curve) {
  const url = URL.createObjectURL(new Blob([data], { type: mime })),
    link = document.createElement('a')
  link.href = url
  link.download =
    'Forma-' + $('preset').value + '-' + curve.replaceAll(' ', '-') + suffix + '.' + extension
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}
$('export').onclick = openExport
const gridView = new Viewer($('gridView'))
let checkJob

function failedGridCheck(study) {
  const checks = Object.values(study?.checks || {})
  return checks.find(check=>check.limitMet === false) ||
    checks.find(check=>firstYieldFactor(check.maxVonMisesMPa)<1)
}

function refinedRegions(mesh, split) {
  const {indices,positions}=mesh, {nx,ny,pitch}=model
  const marks=new Uint8Array(indices.length/3)
  for(let i=0;i<indices.length;i+=3) {
    const a=3*indices[i], b=3*indices[i+1], c=3*indices[i+2]
    const coord=d=>Math.floor((positions[a+d]+positions[b+d]+positions[c+d])/(3*pitch))
    if(split[coord(0)+nx*(coord(1)+ny*coord(2))]) marks[i/3]=2
  }
  return {...mesh,marks}
}

function peakLocation(peak) {
  return peak.centerMM.map((v,i) => 'XYZ'[i] + ' ' + precision(v)).join(', ') +
    ' mm (' + precision(100*peak.fillFraction) + '% filled)'
}

function regionalStress({sizeMM,designMeanMPa,checkedMeanMPa}) {
  if (designMeanMPa==null || checkedMeanMPa==null) return 'No material on one grid in this region.'
  const size = sizeMM.map(precision).join(' × ')
  const change = designMeanMPa ? ' (' + precision(100*(checkedMeanMPa/designMeanMPa-1)) + '%)' : ''
  return 'Material-weighted mean of cell peaks in the same ' + size + ' mm region changed from ' +
    precision(designMeanMPa) + ' to ' + precision(checkedMeanMPa) + ' MPa' + change + '.'
}

function drawGridMap() {
  const key = $('gridLayer').value
  const fine = result.verification, maps = result.gridMaps[fine.method]
  const peaks = fine.stressComparison, design = key==='designStress'
  const stress = design || key==='stress'
  $('gridPeak').hidden = !peaks
  if (peaks) {
    $('gridPeak').querySelector('span').textContent = 'Peak cell centers are ' + precision(peaks.distanceMM) + ' mm apart.'
    $('locatePeak').textContent = key==='stress' ? 'Show design peak' : 'Show finer peak'
  }
  $('gridScale').hidden = key === 'refinement'
  if (key === 'refinement') {
    gridView.set(model,config,refinedRegions(result.mesh,maps.refinement))
    $('gridLegend').textContent = 'Blue regions use ' + precision(fine.cellSizeMM) +
      ' mm cells. ' + (fine.method==='bending' ? 'Gray regions can bend between corners. Thin cuts keep their own motion.' :
        'Gray regions keep the ' + precision(model.pitch) + ' mm grid. Drag to inspect the other side.')
    return
  }
  const change = key === 'difference'
  const [nx,ny,nz] = fine.grid
  const domain = change || design ? model : {nx,ny,nz,pitch:fine.cellSizeMM}
  const after = design ? result.fields.stress : maps[key]
  const fill = change || design ? result.fill : maps.fill
  const limit = stress ? Math.max(fieldLimit(result.fields.stress,result.fill),fieldLimit(maps.stress,maps.fill)) :
    fieldLimit(after,fill)
  const peak = stress && (design ? peaks?.design : peaks?.checked)
  gridView.set(domain, config, result.mesh, {after, limit:limit || 1, fill:change ? null : fill, markerMM:peak?.centerMM})
  $('gridHigh').textContent = '≥ ' + precision(limit) + ' ' + (change ? 'N·mm' : stress ? 'MPa' : layers[key].unit)
  if (stress) {
    $('gridLegend').textContent = peak ? 'The ring marks the center of a peak cell, even through the part. ' +
      precision(peak.stressMPa) + ' MPa at ' + peakLocation(peak) + '. ' + regionalStress(peak.region) :
      'No positive stress peak to compare.'
    return
  }
  $('gridLegend').textContent = change
    ? 'Red shows where strain energy changed most. Each original cell is compared with the sum of its eight smaller cells.'
    : 'Red shows high ' + layers[key].name.toLowerCase() + ' on the finer grid. Peaks near supports can shift with cell size.'
}

const gridMethods = {
  uniform: {title:'Finer', label:'Full grid'},
  adaptive: {title:'Adaptive', label:'Adaptive'},
  detail: {title:'High-detail', label:'High detail'},
  bending: {title:'Bending', label:'Bending'}
}

function gridCheckTitle(method) {
  return gridMethods[method].title + ' grid check'
}

function gridSizeText(fine) {
  return fine.method==='bending' ? pretty(fine.freeNodes) + ' independent nodes across ' + pretty(fine.activeCells) + ' occupied cells' :
    pretty(fine.elements) + ' elements'
}

function showGridResult(method) {
  const fine = result.verification = result.checks[method]
  const adaptive = method !== 'uniform', initial = fieldSummary(result.fields)
  $('gridTitle').textContent = gridCheckTitle(method)
  $('refinementLayer').hidden = !adaptive
  const {uniform} = result.checks
  for (const option of ['detail','bending']) {
    const toggle = $(option+'Check')
    toggle.hidden = method==='adaptive' && fine.coarseParents===0
    toggle.value = method===option ? 'adaptive' : option
    toggle.textContent = (result.checks[toggle.value] ? 'Show ' : 'Check ') +
      (method===option ? 'standard adaptive' : gridMethods[option].label.toLowerCase())
    toggle.title = toggle.value==='bending' ? 'Keep curved motion in coarse regions. This can take longer.' : ''
  }
  const comparisons = adaptive ? [fine] : Object.values(result.checks).filter(v=>v!==uniform)
  $('gridAgreement').hidden = !uniform || !comparisons.length
  $('gridAgreement').textContent = !uniform ? '' : comparisons.map(local=>{
    const gap = Math.abs(local.movement-uniform.movement)
    const relative = uniform.movement ? ' (' + precision(100*gap/uniform.movement) + '%)' : ''
    return gridMethods[local.method].label + ' and full grid differ by ' + precision(gap) + ' mm' + relative + ' in movement.'
  }).join(' ')
  const delta = (a,b) => a ? ((b>a ? '+' : '') + pretty(100*(b/a-1)) + '%') : '—'
  $('gridStatus').textContent = 'The largest movement changed from ' + precision(result.movement) + ' to ' +
    precision(fine.movement) + ' mm under the same loads.'
  $('gridResults').hidden = false
  $('coarsePitch').textContent = precision(model.pitch) + ' mm'
  $('finePitch').textContent = method==='detail' ? 'Detail' : adaptive ? gridMethods[method].label : precision(fine.cellSizeMM) + ' mm'
  const rows = [
    ['Move · mm',result.movement,fine.movement],
    ['Work · N·mm',result.compliance,fine.compliance],
    ['Energy · N·mm',initial.energyNmm,fine.energyNmm],
    ['Stress · MPa',initial.maxVonMisesMPa,fine.maxVonMisesMPa],
    ['Strain · µε',initial.maxAbsolutePrincipalMicrostrain,fine.maxAbsolutePrincipalMicrostrain]
  ]
  $('gridRows').replaceChildren()
  for (const [label,a,b] of rows) {
    const row = $('gridRows').insertRow()
    for (const value of [label,precision(a),precision(b),delta(a,b)]) row.insertCell().textContent = value
  }
  const overYield = firstYieldFactor(fine.maxVonMisesMPa)<1
  $('gridLimit').hidden = fine.limitMet === undefined && !overYield
  $('gridLimit').classList.toggle('risk',fine.limitMet === false || overYield)
  $('gridLimit').textContent = (fine.limitMet === undefined ? '' :
    'The finer result ' + (fine.limitMet ? 'meets' : 'exceeds') + ' your ' + config.limit + ' mm movement limit. ') +
    (overYield ? 'Peak stress exceeds yield on this grid (' + config.yieldMPa + ' MPa).' : '')
  const failed = failedGridCheck(result)
  $('verify').classList.toggle('risk',!!failed)
  if (failed) message(gridCheckTitle(failed.method) + (failed.limitMet===false ?
    ' predicts ' + precision(failed.movement) + ' mm of movement, above the ' + config.limit + ' mm limit.' :
    ' puts peak stress above the entered yield strength of ' + config.yieldMPa + ' MPa.'))
  $('gridDetail').textContent = gridSizeText(fine) + ' · residual ' + fine.residual.toExponential(2) +
    '. ' + (adaptive ? 'Cells narrow to ' + precision(fine.cellSizeMM) + ' mm near contacts and where forces were out of balance. ' : '') +
    'Stress and strain use sampled peaks. Contacts use grid faces. A rounded surface may stop short of a support.'
  $('gridLayer').value = 'difference'
  gridView.reset(view.yaw,view.el)
  gridView.fitPending = true
  drawGridMap()
}

function stopGridCheck() {
  checkJob?.terminate()
  checkJob = null
  $('gridDone').textContent = 'Done'
}

function runGridCheck(method) {
  stopGridCheck()
  const study = result, count = model.active.length
  const first = firstGridCheck(count,config.goal)
  const button = $('otherCheck')
  $('gridResults').hidden = true
  button.hidden = 8*count>uniformLimit
  if (!first) {
    $('gridTitle').textContent = 'Grid check'
    $('gridChoice').textContent = ''
    $('gridStatus').textContent = 'This design has ' + pretty(count) +
      ' cells. Start with 64,000 cells or fewer to run an adaptive check.'
    return
  }
  method ??= first
  const adaptive = method!=='uniform'
  if (method==='bending') $('gridChoice').textContent = 'This check lets edges bend between corners and keeps thin cuts independent. It can take longer.'
  else if (method==='detail') $('gridChoice').textContent = 'High detail prioritizes regions with high strain energy and unbalanced forces. It can take longer.'
  else if (button.hidden) $('gridChoice').textContent = 'The full grid exceeds the element limit.'
  else if (method!==first) $('gridChoice').textContent = 'Both checks use the same shape, loads and supports.'
  else if (adaptive) $('gridChoice').textContent = 'Adaptive first to save work on this grid. You can also check every cell.'
  else $('gridChoice').textContent = config.goal==='movement'
    ? 'Full grid first to check your movement limit.'
    : 'Full grid first. This part is small enough to check every cell directly.'
  const other = adaptive ? 'uniform' : 'adaptive'
  button.value = other
  button.textContent = (study.checks?.[other] ? 'Show ' : 'Check ') + (adaptive ? 'full grid' : 'adaptive grid')
  if (study.checks?.[method]) return showGridResult(method)
  $('gridTitle').textContent = gridCheckTitle(method)
  $('gridStatus').textContent = 'Measuring the finished mesh on a ' + precision(model.pitch/2) + ' mm grid…'
  $('gridDone').textContent = 'Stop check'
  function unavailable(reason) {
    stopGridCheck()
    const last = study.verification?.method
    const prior = study.checks?.[last] && study.gridMaps?.[last] && last
    if (prior) runGridCheck(prior)
    $('gridStatus').textContent = gridCheckTitle(method) + ' unavailable. ' + reason +
      (prior ? ' Showing the previous check.' : '')
  }
  const job = checkJob = new Worker(workerURL)
  job.onmessage = ({data}) => {
    if (job !== checkJob || result !== study) return
    if (data.stage === 'checking') {
      $('gridStatus').textContent = data.phase === 'estimate' ? 'Finding where to refine · step ' + pretty(data.steps) :
        'Balancing load case ' + data.load + ' on the ' + (adaptive?'adaptive':'full') + ' grid · step ' + pretty(data.steps)
      return
    }
    if (data.stage === 'error') return unavailable(data.message)
    stopGridCheck()
    study.checks ??= {}
    study.gridMaps ??= {}
    data.summary.stressComparison = stressComparison(model,{stress:study.fields.stress,fill:study.fill},data.maps)
    study.checks[method] = data.summary
    study.gridMaps[method] = data.maps
    showGridResult(method)
  }
  job.onerror = () => {
    if (job !== checkJob) return
    unavailable('Try a smaller design grid.')
  }
  job.postMessage({check:true,method,model,config,mesh:study.mesh,energy:study.fields.energy})
}
$('verify').onclick = () => {
  if (!result) return
  if (player) setMode('solid')
  $('gridDialog').showModal()
  runGridCheck(result.verification?.method)
}
for (const id of ['otherCheck','detailCheck','bendingCheck'])
  $(id).onclick = () => runGridCheck($(id).value)
$('gridLayer').onchange = drawGridMap
$('locatePeak').onclick = () => {
  $('gridLayer').value = $('gridLayer').value==='stress' ? 'designStress' : 'stress'
  drawGridMap()
  $('gridView').scrollIntoView({block:'nearest'})
}
$('closeGrid').onclick = $('gridDone').onclick = () => $('gridDialog').close()
$('gridDialog').onclose = () => {
  stopGridCheck()
  gridView.mesh = gridView.solid = gridView.m = null
}

const bedView = new Viewer($('bedView'))
let thinSpots, layerOptions

function balanceText(option) {
  if (option.margin == null) return 'Only an edge or point touches. Try a different side.'
  if (!option.margin) return 'Tipping risk. The center of mass projects onto the edge of the footprint.'
  if (option.margin < 0) return 'Tipping risk. The center of mass projects ' +
    pretty(-option.margin) + ' mm outside the footprint.'
  if (!option.contact) return 'Balanced on points. There’s no flat patch for the bed.'
  return 'Center of mass ' + pretty(option.margin) + ' mm inside the footprint.'
}

function drawFootprint(svg, item, p = result.mesh.positions, center = result.build.center) {
  const plane = bedPlane(buildBounds(p), item.direction)
  const { hull, point } = footprint(p, plane, center)
  let [left, low] = point, [right, high] = point
  for (const [x,y] of hull) {
    left = Math.min(left,x)
    low = Math.min(low,y)
    right = Math.max(right,x)
    high = Math.max(high,y)
  }
  const scale = Math.min(68 / (right-left), 48 / (high-low))
  if (!Number.isFinite(scale)) {
    svg.replaceChildren()
    return
  }
  const project = ([x,y]) => [40 + scale*(x-(left+right)/2), 30 - plane.s*scale*(y-(low+high)/2)]
  const [cx,cy] = project(point)
  svg.classList.toggle('risk', !(item.margin > 0))
  const [a,b] = hull.map(project)
  const outline = hull.length >= 3 ? '<polygon points="' + hull.map(project).join(' ') + '"/>' :
    '<path stroke="#25759b" stroke-width="3" stroke-linecap="round" d="M' + a + ' L' + (b || a) + '"/>'
  svg.innerHTML = outline + '<circle cx="' + cx + '" cy="' + cy + '" r="4.5"/>'
}

function showBed() {
  const { options } = result.build
  const direction = $('printDirection').value
  const valid = $('tiltX').validity.valid && $('tiltY').validity.valid
  $('tiltNote').classList.toggle('risk', !valid)
  $('tiltNote').textContent = valid ? 'Tilt around bed X first, then Y. Changing the starting side resets both angles.'
    : 'Enter both angles between −180° and 180°. The preview still shows the last valid tilt.'
  $('savePrint').disabled = !valid
  if (!valid) return
  const tiltX = +$('tiltX').value, tiltY = +$('tiltY').value
  if (config.transverse && (axisOf(direction)!==config.transverse.axis || tiltX || tiltY)) {
    $('tiltNote').classList.add('risk')
    $('tiltNote').textContent = 'Stiffness was solved with ' + config.build.direction + ' up. The preview changes orientation only. Recheck the loads before printing.'
  }
  const mesh = bedMesh(result.mesh, direction, tiltX, tiltY)
  const tilted = (tiltX || tiltY) ? scanBuild(mesh,config.build.angle) : null
  const item = tilted ? tilted.options[0] : options.find(o=>o.direction===direction)
  mesh.marks = buildFaces(tilted ? mesh : result.mesh,item.direction,config.build.angle)
  result.printView = {direction, tiltX, tiltY, contactMM2:item.contact,
    marginMM:item.margin, overhangMM2:item.overhang}
  if (result.build.walls.thin) {
    if (!thinSpots) {
      thinSpots = new Uint8Array(mesh.marks.length)
      wallCheck(result.mesh, result.build.walls.wall, thinSpots)
      for (const face of result.build.walls.spans?.faces || []) thinSpots[face] = 3
    }
    for (let i = 0; i < thinSpots.length; i++) if (thinSpots[i]) mesh.marks[i] = 3
  }
  const height = $('layerHeight'), status = $('islandStatus')
  const alternative = $('fewerStarts')
  alternative.hidden = true
  if (height.validity.valid) {
    const scan = layerStarts(mesh,height.valueAsNumber,mesh.marks)
    result.layerCheck = {direction, tiltX, tiltY, ...scan}
    const n = scan.starts.length, layers = [...new Set(scan.starts)]
    if (n) {
      if (layerOptions?.height !== scan.layerHeightMM) {
        const options = printCandidates(result.build.options).filter(o=>o.margin>0 && o.contact>0)
        const counts = options.map(o => {
          const starts = !tilted && o.direction===direction ? scan.starts :
            layerStarts(bedMesh(result.mesh,o.direction),scan.layerHeightMM).starts
          return {direction:o.direction,count:starts.length,overhang:o.overhang}
        })
        layerOptions = {height:scan.layerHeightMM, counts:counts.sort((a,b)=>a.count-b.count)}
      }
      const option = layerOptions.counts[0]
      if (option && option.count<n) {
        alternative.hidden = false
        alternative.value = option.direction
        alternative.textContent = 'Try ' + option.direction + ' up · ' + option.count +
          (option.count===1 ? ' island' : ' islands') + ' · ' + pretty(option.overhang) + ' mm² overhang'
      }
    }
    status.textContent = n ? pretty(n) + (n===1 ? ' possible island' : ' possible islands') +
      '. Check ' + (n===1 ? 'layer ' : 'layers ') + layers.slice(0,5).join(', ') +
      (layers.length>5 ? ' and later layers.' : '.') :
      'No separate starts found above the bed. Check bridges and overhangs in your slicer.'
    status.classList.toggle('risk',n>0)
  } else {
    delete result.layerCheck
    status.textContent = 'Use a layer height from 0.01 to 10 mm to check for islands.'
    status.classList.add('risk')
  }
  const [nx,ny,nz] = buildBounds(mesh.positions).max.map(v => v / model.pitch)
  bedView.set({ nx, ny, nz, pitch: model.pitch }, config, mesh)
  bedView.fitPending = true
  drawFootprint($('bedPlot'), item, tilted ? mesh.positions : result.mesh.positions, tilted?.center)
  $('bedStatus').textContent = pretty(item.contact) + ' mm² of flat contact. ' + balanceText(item)
  $('bedStatus').classList.toggle('risk', !(item.contact && item.margin > 0))
  $('overhangStatus').textContent = pretty(item.overhang) + ' mm² (' +
    pretty(100 * item.overhang / item.area) + '%) past ' + config.build.angle +
    '°. ' + (item.overhang ? 'Check supports or bridges here.' : 'No steep faces detected above the bed.')
}

function bedAngle(above) {
  bedView.reset(.85, above ? .48 : -.47)
  bedView.fitPending = true
  $('flipView').textContent = above ? 'View underside' : 'View from above'
}

$('printCheck').onclick = () => {
  if (player) setMode('solid')
  const { print, upright, options, walls } = result.build
  const select = $('printDirection')
  select.replaceChildren()
  for (const item of options) {
    const label = item.direction + ' up' + (item.direction === print.direction
      ? config.build.direction === 'Auto' ? ' · suggested' : ' · chosen' : '')
    select.add(new Option(label,item.direction))
  }
  select.value = result.printView?.direction ?? print.direction
  $('tiltX').value = result.printView?.tiltX ?? 0
  $('tiltY').value = result.printView?.tiltY ?? 0
  drawFootprint($('standPlot'), upright)
  $('standStatus').textContent = balanceText(upright)
  $('standStatus').classList.toggle('risk', !(upright.margin > 0 && upright.contact))
  $('wallStatus').textContent = walls.tested
    ? (walls.thin ? pretty(walls.thin) + ' samples below ' : 'None sampled below ') +
      precision(walls.wall) + ' mm. Thinnest wall sampled ' + precision(walls.minimum) + ' mm.' + spanNote(walls.spans)
    : 'No opposing faces sampled. Check wall thickness in the slicer.'
  $('filamentStatus').hidden = !config.build.filament
  $('filamentStatus').textContent = filamentText(config.build,result.volume)
  $('wallStatus').classList.toggle('risk', !!walls.thin || !walls.tested)
  $('buildDialog').showModal()
  $('buildDialog').scrollTop = 0
  bedAngle(false)
  showBed()
}
function resetTilt() {
  $('tiltX').value = $('tiltY').value = 0
  showBed()
}
$('resetTilt').onclick = $('printDirection').onchange = resetTilt
$('fewerStarts').onclick = () => {
  $('printDirection').value = $('fewerStarts').value
  resetTilt()
}
$('tiltX').onchange = $('tiltY').onchange = $('layerHeight').onchange = showBed
$('flipView').onclick = () => bedAngle(bedView.el < 0)
$('savePrint').onclick = () => {
  try {
    validateMesh(bedView.mesh)
  } catch {
    $('bedStatus').textContent = 'The rotated surface failed a mesh check. Choose another direction or export the original coordinates.'
    $('bedStatus').classList.add('risk')
    $('savePrint').disabled = true
    return
  }
  const {direction,tiltX,tiltY} = result.printView
  const angles = tiltX || tiltY ? '-x' + tiltX + '-y' + tiltY : ''
  saveCheckedSTL(bedView.mesh, () => bedView.mesh, $('bedStatus'), '-print-' + direction + angles)
}
$('closeBuild').onclick = () => $('buildDialog').close()
$('buildDialog').onclose = () => {
  thinSpots = layerOptions = null
  bedView.mesh = bedView.solid = null
}

function modal(title, body) {
  $('dialogTitle').textContent = title
  $('contents').innerHTML = body
  $('modal').showModal()
  $('modal').scrollTop = 0
}
$('close').onclick = () => $('modal').close()
function axisComparison() {
  const button = $('compareAxes'), output = $('axisResults'), study = result
  let task
  function show() {
    button.hidden = true
    output.replaceChildren(...study.axisChecks.map(item=>{
      const row = document.createElement('p')
      row.textContent = item.axis + ' up · ' + precision(item.movement) + ' mm movement · ' +
        precision(item.tensionMPa) + ' MPa tension · ' + precision(item.shearMPa) + ' MPa shear' +
        (item.limitMet===false ? ' · Exceeds movement limit' : '')
      if (item.limitMet===false) row.className = 'risk'
      return row
    }))
  }
  function stop(error) {
    task?.terminate()
    task = null
    button.textContent = 'Compare print axes'
    output.textContent = error || ''
  }
  if (study.axisChecks) show()
  $('modal').addEventListener('close',()=>stop(),{once:true})
  button.onclick = () => {
    if (task) return stop()
    button.textContent = 'Stop comparison'
    output.textContent = 'Checking the same shape in three orientations…'
    const job = task = new Worker(workerURL)
    job.onmessage = ({data}) => {
      if (job!==task || study!==result) return
      if (data.stage==='axis') {
        output.textContent = data.name + ' up' + (data.steps ? ' · Case ' + data.load + ' · Step ' + data.steps : '…')
        return
      }
      stop(data.message)
      if (data.axes) {
        study.axisChecks = data.axes
        show()
      }
    }
    job.onerror = () => { if (task===job) stop('The comparison stopped. Try a smaller grid.') }
    job.postMessage({model,config,axisFill:study.fill})
  }
}
function resultChecks(post,stress) {
  const row = (label,text) => '<dt>' + label + '</dt><dd>' + text + '</dd>'
  const warning = text => '<strong class="risk">' + text + '</strong>'
  const yieldNote = value => value==null ? '' : ' Estimated factor against first yield ' + precision(value) +
    '×.' + (value<1 ? ' ' + warning('Peak stress exceeds yield.') : '')
  const delta = value => value==null ? '' : ' (' + (value>0 ? '+' : '') + precision(value) + '%)'
  const path = p => p ? 'A connected path joins ' + pretty(p.loaded) + ' loaded and ' + pretty(p.fixed) +
    ' fixed faces on the grid.' : 'Contact paths were not checked.'
  const wall = w => !w.tested ? warning('No wall samples.') :
    (w.thin ? warning(pretty(w.thin) + ' thin samples') : 'No thin samples') +
    ' at a ' + precision(w.wall) + ' mm target.'

  const {print,upright,walls} = result.build
  const setup = config.build.filament
  const mass = post.massG==null ? 'Volume ' + precision(result.volume/1000) + ' cm³. Enter solid density in Print &amp; balance to estimate mass.' :
    precision(post.massG) + ' g at ' + precision(solidDensity(config)) + ' g/cm³. ' +
    (post.solidGramsSaved>0 ? precision(post.solidGramsSaved) + ' g less than solid starting stock. ' : '') +
    'Infill and supports change this estimate.'
  const factor = post.factorAgainstYield
  const yieldText = post.yieldStatus==='layered' ? 'A single yield ratio does not apply to layered material.' :
    post.yieldStatus==='missingStrength' ? 'Yield strength missing. Enter it under Material for a ductile, isotropic solid.' :
    post.yieldStatus==='noPeakStress' ? 'No positive stress peak for a yield ratio.' :
    'Estimated factor against first yield ' + precision(factor) + '× with ' + precision(config.yieldMPa) +
    ' MPa yield strength. ' + (factor<1 ? warning('Peak stress exceeds yield.') + ' ' : '') +
    'For ductile, isotropic solids only. Printed strength may differ.'
  let rows = row('Solid mass',mass) +
    row('Movement',precision(result.movement) + ' mm on the ' + precision(model.pitch) + ' mm design grid.') +
    row('Peak stress',precision(stress) + ' MPa (von Mises). ' + yieldText) +
    row('Load path',path(result.paths) + (result.paths?.trimmed ? ' Floating material was removed.' : ''))
  if (!Object.keys(post.gridChanges).length)
    rows += row('Grid sensitivity',firstGridCheck(model.active.length,config.goal) ?
      'Run Grid check to see how movement and peak stress change.' : 'This design exceeds the Grid check size limit.')
  for (const [method,change] of Object.entries(post.gridChanges)) {
    const fine = result.checks[method]
    const peaks = fine.stressComparison
    rows += row(gridCheckTitle(method),
      gridSizeText(fine) + '. Relative to the design grid, movement is ' + precision(fine.movement) +
      ' mm' + delta(change.movementPercent) + ', peak stress ' + precision(fine.maxVonMisesMPa) +
      ' MPa' + delta(change.peakStressPercent) + '.' + yieldNote(change.factorAgainstYield) +
      (fine.limitMet===false ? ' ' + warning('Movement exceeds your limit.') : '') +
      (peaks ? ' Peak cell centers are ' + precision(peaks.distanceMM) + ' mm apart. The design peak is at ' +
        peakLocation(peaks.design) + ' and the checked peak is at ' + peakLocation(peaks.checked) + '. ' +
        regionalStress(peaks.checked.region) : ''))
  }
  const preview = result.printView
  const direction = preview?.direction ?? print.direction
  const tilt = preview && (preview.tiltX || preview.tiltY) ? ', X ' + preview.tiltX + '°, Y ' + preview.tiltY + '°' : ''
  const bed = preview ? {contact:preview.contactMM2,margin:preview.marginMM} : print
  const islands = result.layerCheck?.starts.length
  const balance = option => option.contact && option.margin>0 ? pretty(option.margin) + ' mm balance margin.' : warning(balanceText(option))
  rows += row('Print check',wall(walls) +
    (setup ? ' ' + setup.wallLines + ' × ' + setup.lineWidthMM + ' mm' + (setup.estimatedWidth ? ' from nozzle diameter.' : ' from slicer width.') : '') +
    ' ' + direction + ' up' + tilt + ' · ' + pretty(preview?.overhangMM2 ?? print.overhang) + ' mm² of possible overhangs. ' +
    balance(bed) + (direction!=='+Z' || tilt ? ' Upright (+Z) · ' + balance(upright) : '') +
    (config.transverse && (tilt || axisOf(direction)!==config.transverse.axis) ?
      ' ' + warning('The layer orientation differs from the load calculation.') : '') +
    (islands==null ? ' Use Print check to look for islands.' : islands ? ' ' + warning('Possible islands · ' + pretty(islands)) :
      ' No separate starts found.'))
  const saved = result.designExport
  if (!saved) rows += row('Design export','No file saved through Export for this result.')
  else {
    const {trim,probe} = saved
    rows += row('Last design export',(trim ? 'Trimmed ' : 'Unchanged ') + saved.format.toUpperCase() +
      ' · one closed shell. ' + wall(saved.walls) + ' ' +
      (probe.thin ? warning(pretty(probe.thin) + ' thin spots') : 'No thin spots') + ' in ' + pretty(probe.probes) +
      ' face probes.' + (probe.spans ? spanNote(probe.spans) : ' Opposing spans were not checked.') +
      (trim ? '' : ' The loads were not rerun.') + ' Verify layers in your slicer.')
    if (trim) rows += row('Trimmed shape',interfaceNote(trim) +
      (trim.massG==null ? 'Mass needs density. ' : 'Solid mass ' + precision(trim.massG) + ' g. ') +
      'Loads rerun on the design grid only. Movement ' + precision(trim.movement) +
      ' mm, peak von Mises stress ' + precision(trim.maxVonMisesMPa) + ' MPa.' +
      yieldNote(post.trimmedFactorAgainstYield) + ' ' + path(trim.contacts))
  }
  return '<h3>What was checked</h3><dl id="resultChecks">' + rows + '</dl>'
}

$('report').onclick = () => {
  if (!result) return
  if (player) setMode('solid')
  const { results, choice } = result
  const chosen = results[choice.selectedIndex], best = results[choice.bestIndex]
  const pct = fraction => pretty(100 * fraction) + '%'
  const trials = results.filter(r => !r.error)
  const rank = r => r === chosen ? 0 : r === best ? 1 : 2
  trials.sort((a,b) => rank(a)-rank(b) || a.volumeFraction-b.volumeFraction)
  const atLimit = config.goal === 'movement'
  const fixed = config.goal === 'volume'
  const reason = atLimit
    ? 'The largest movement at a load was ' + precision(result.movement) +
      ' mm. Your limit was ' + config.limit + ' mm. The lightest passing shape kept ' + pct(best.volumeFraction) + ' of the original volume.'
    : fixed
      ? 'You asked to keep ' + pct(config.fraction) + ' of the part. The selected shape keeps ' + pct(result.volumeFraction) + '.'
      : 'We compared stiffness per cm³ under the same loads. The best score came from ' +
        best.curve + ' at ' + pct(best.volumeFraction) + ' of the original volume.'
  let trade = ''
  if (choice.allowance) {
    const band = pct(choice.allowance)
    const gap = choice.penalty > 0 && choice.penalty < .000001
      ? 'less than 0.0001%' : Number((100 * choice.penalty).toFixed(4)) + '%'
    const overhang = chosen.build.print.overhang, reference = best.build.print.overhang
    trade = chosen === best
      ? 'This design had the best score we found. We also checked print quality for shapes within ' + band + ' of that score.'
      : 'The selected shape is ' + gap + ' from the best score we found. Within ' + band +
        ', we favor a stable base, fewer thin spots, less overhang and smoother curves, in that order.'
    if (atLimit && chosen !== best) trade += ' The gap measures extra material. Both shapes meet your movement limit.'
    if (overhang < reference) trade += ' The area flagged for supports fell from ' +
      pretty(reference) + ' to ' + pretty(overhang) + ' mm².'
  }
  const variant = { energy: 'Adjusted', smooth: 'Smoothed', support: 'Layer check', wall: 'Wall repair', rib: 'Curved rib' }
  const wallTrials = results.filter(r => r.variant === 'wall').length
  const wallNote = (wallTrials ? '<p>We tried ' + wallTrials + ' ways to thicken the sampled thin spots within the same volume.</p>' : '') +
    (config.build.requireWalls ? '<p>Required thickness ' + precision(wallTarget(config.build)) + ' mm' +
      (config.build.wallLossMM ? ', including ' + precision(config.build.wallLossMM) + ' mm for measured print loss' : '') +
      '. The shape passed the samples and the continuous span check between overlapping faces within 26° of opposite. Check sharp tips in your slicer.</p>' : '') +
    (config.build.layerFilter ? '<p>Layer support shaped the search with ' + config.build.direction + ' up. Check the finished overhangs before slicing.</p>' : '')
  const directions = results.filter(r=>r.trialDirection).map(r=>r.trialDirection)
  const search = result.searchCells<(model.available ?? model.total)
    ? '<p>Mirror symmetry let us search ' + pretty(result.searchCells) + ' cells. Each finished shape was checked on all ' + pretty(model.total) + ' cells.</p>' : ''
  const printTrials = directions.length
    ? '<p>We tried reshaping unsupported regions with ' + directions.join(' and ') + ' up. Each finished shape gets its own print check.</p>' : ''
  const rows = trials.map(r => {
    const label = r === chosen ? 'Selected' : r === best ? 'Best score' : ''
    const adjustment = r.trialDirection ? 'Layer check ' + r.trialDirection : variant[r.variant]
    const step = r.scale === .5 ? adjustment + ' (half step)' : adjustment
    const walls = r.build.walls
    const wallFlag = walls && (!walls.tested ? 'No wall samples' : walls.thin && walls.thin + ' thin samples')
    const note = [label, step, wallFlag, atLimit && r.movement > config.limit && 'Over limit'].filter(Boolean).join(' · ')
    return '<tr' + (r === chosen ? ' class="best"' : '') + '><td>' + r.curve +
      (note ? '<small>' + note + '</small>' : '') +
      '<small>' + r.build.print.direction + ' up · ' + pretty(r.build.print.overhang) + ' mm²</small>' +
      '</td><td>' + pct(r.volumeFraction) + '</td><td>' + precision(r.movement) +
      '</td><td>' + precision(r.compliance) + '</td><td>' + precision(r.normalVariation) + '</td></tr>'
  })
  const intermediate = config.goal==='efficient' && !chosen.variant && !materialTargets(model,config).includes(chosen.target)
  const refinement = intermediate ? '<p>Auto found this shape while checking nearby volumes. It keeps ' +
    pct(chosen.volumeFraction) + ' of the material.</p>' : result.refinement ? '<p>Refinement ' + ({
    smooth: 'softened the density changes between neighboring cells.',
    energy: 'shifted material toward cells storing more strain energy.',
    wall: 'moved material toward the thin walls found by the print check.',
    support: 'reduced material above poorly supported regions and checked the new shape under load.',
    rib: 'added a curved rib and checked the new load path.'
  }[chosen.variant] || 'left the original curve fit in place.') + '</p>' : ''
  const motions = config.separate ? loads.map((_,i)=>result.cases[i].motions[0]) : result.cases[0].motions
  const forces = motions.map((v,i) =>
    '<li>F' + (i+1) + ' · ' + pretty(Math.hypot(...loads[i].vector)) + ' N · ' +
      Number(v.toPrecision(5)) + ' mm along the force' +
      (loads[i].paint ? ' · ' + paintSummary(model.loads[i]) : '') + '</li>')
  for (const load of result.cases.slice(config.separate ? loads.length : 1)) {
    let detail = ''
    if (load.pressureMPa) detail = ' · ' + precision(load.areaMM2) + ' mm² · ' + precision(load.magnitude) + ' N'
    if (load.torqueNmm) detail = ' · ' + precision(load.rotationRad) + ' rad'
    if (load.gravity) detail = ' · ' + precision(load.weightN) + ' N'
    forces.push('<li>' + (load.label || 'Separate side load') + detail + ' · ' + precision(load.deflection) +
      (load.gravity ? ' mm peak nodal movement' : load.torqueNmm || load.pressureMPa ? ' mm peak patch movement' : ' mm') + '</li>')
  }
  const maps = { original: result.originalFields && fieldSummary(result.originalFields), selected: fieldSummary(result.fields) }
  const post = studyMeasures(maps.selected.maxVonMisesMPa)
  const stableText = result.history.length<config.iterations ? '<p>The density search settled after ' +
    result.history.length + ' of ' + config.iterations + ' steps. All final checks still ran.</p>' : ''
  function comparison(name, key, unit) {
    const before = maps.original ? precision(maps.original[key]) + ' → ' : ''
    return '<li>' + name + ' · ' + before + precision(maps.selected[key]) + ' ' + unit + '</li>'
  }
  modal(
    'Why this shape?',
    '<p>' + reason + '</p>' + stableText + (trade ? '<p id="tradeoff">' + trade + '</p>' : '') + refinement +
    (result.alternatives.length ? '<button id="compareTrials">Compare designs in 3D</button>' : '') +
    '<details id="trials"><summary>Compare ' + trials.length + (trials.length === 1 ? ' shape' : ' shapes') +
    '<svg><use href="#chevron" /></svg></summary>' +
    '<table><thead><tr><th>Surface</th><th>Kept</th><th>Move<br>mm</th><th>Work<br>N·mm</th><th>Variation<br>1/mm</th></tr></thead><tbody>' +
    rows.join('') + '</tbody></table>' +
    '<p class="note">Move is the largest average displacement along a force. Work is compliance. Lower values mean a stiffer part under the same loads. ' +
    (config.goal === 'efficient' ? 'We multiply compliance by volume to rank efficiency. Lower is better. ' : '') +
    'The area under each curve name shows faces past your overhang angle, excluding the bed. Variation measures how much the surface turns across triangle edges per unit area. Lower values suggest smoother contours.</p></details>' +
    resultChecks(post,maps.selected.maxVonMisesMPa) + ribReport() + wallNote + printTrials +
    regionReport() + matingReport() + search + '<h3>Under your loads</h3><ul>' + forces.join('') + '</ul>' +
    '<h3>' + (maps.original ? 'Original → selected design' : 'Selected design') + '</h3><ul>' +
    comparison('Total strain energy','energyNmm','N·mm') +
    comparison('Peak von Mises stress','maxVonMisesMPa','MPa') +
    comparison('Largest absolute principal strain','maxAbsolutePrincipalMicrostrain','µε') + '</ul>' +
    (config.transverse ? '<p>The layer model uses ' + config.build.direction + ' up. In-plane modulus ' +
      precision(config.E) + ' MPa, through-layer modulus ' + precision(config.transverse.E3) +
      ' MPa, interlayer shear modulus ' + precision(config.transverse.G13) + ' MPa.</p>' +
      '<p>Rotate the material axes on this grid design while keeping the loads and shape fixed.</p>' +
      '<button id="compareAxes">Compare print axes</button><div id="axisResults" role="status"></div>' : '') +
    (config.symmetry ? '<p>Material mirrored across the midpoint of ' + config.symmetry + '. Loads and fixtures stayed in place.</p>' : '') +
    bondReport(post.layerChecks) + projectionReport(result.build.projections) +
    (result.multigrid ? '<p>' + (result.multigrid.solves
      ? 'Multigrid used up to ' + result.multigrid.levels + ' levels in ' + result.multigrid.solves + ' solves.'
      : 'The standard solver handled this grid.') +
      (result.multigrid.solves && result.multigrid.standard ? ' The standard solver handled ' + result.multigrid.standard + ' more.' : '') +
      ' The main grid took ' + pretty(result.multigrid.steps) + ' linear solver steps.</p>' : '') +
    (result.coarse ? '<p>' + (result.coarse.steps ? 'The first ' + result.coarse.steps +
      ' steps used a coarser grid. All shape comparisons used your chosen resolution.' :
      'The coarse start was skipped. The full grid was used throughout.') + '</p>' : '') +
    '<p class="note">Stress and strain show the largest values at the points we checked. Thin cells and fixed edges can give high local estimates. The color scale clips the highest values for readability.</p>' +
    (result.cases.length>1 ? '<p class="note">' + (config.separate ? 'Each force acts alone. ' : 'The main forces act together. ') +
      'Energy adds all ' + result.cases.length + ' cases. Stress and strain show the peak value at each cell.</p>' : '') +
    '<p class="note">The smoothing radius was ' + pretty(config.radius * model.pitch) +
      ' mm. The largest relative residual was ' + result.residual.toExponential(2) + '.</p>' +
    '<p>' + (config.element === 'incompatible' ? 'Bending-enhanced bricks' : 'Standard bricks') +
      ' model solid material. The solver does not model sparse infill, layer adhesion or print defects. These estimates are not certified for safety-critical use.</p>' +
    '<p>Small differences can change on a finer grid. Check strength, fatigue and buckling separately before building a load-bearing part.</p>' +
    '<button id="json">Save report (.json)</button>'
  )
  if ($('compareTrials')) $('compareTrials').onclick = openAlternatives
  if ($('compareAxes')) axisComparison()
  ribActions()
  if (result.setupChanges?.length) {
    const heading = document.createElement('h3'), list = document.createElement('ul')
    heading.textContent = 'Changes you accepted'
    for (const text of result.setupChanges) {
      const li = document.createElement('li')
      li.textContent = text
      list.append(li)
    }
    $('json').before(heading,list)
  }
  const failures = result.results.filter(r => r.error)
  if (failures.length) {
    const details = document.createElement('details')
    const summary = document.createElement('summary')
    summary.textContent = 'Why some shapes were skipped (' + failures.length + ')'
    details.append(summary)
    for (const row of failures) {
      const note = document.createElement('p')
      note.textContent = Math.round(row.target * 100) + '% · ' + (row.curve || 'Density search') + ' · ' + row.error
      details.append(note)
    }
    $('contents').insertBefore(details, $('json'))
  }
  $('json').onclick = async () => {
    const solved=result, metadata=studyMetadata()
    if (metadata.preset==='custom') metadata.sourceSHA256=await sourceHash(stlSource)
    if (solved!==result) return
    const { mesh, fill, fields, originalFields, frames, density, gridMaps, alternatives, ...scores } = result
    const loadAreas = model.loads.map(({index,faceCount,count,center})=>({
      force:'F'+(index+1), faceCount:faceCount ?? count, areaMM2:count*model.pitch**2, centerMM:center.map(v=>v*model.pitch)
    }))
    const paintedAreas = loadAreas.filter((_,i)=>config.loads[i].paint)
    download(
      JSON.stringify(
        { ...metadata, config, measures:post, reserved:model.reserved, assumptions:(config.transverse ? 'Transversely isotropic elasticity. ' : 'Solid, isotropic elasticity. ') + 'Layer checks compare peak tractions with supplied strengths. No infill or combined failure model.', grid: [model.nx, model.ny, model.nz], cellSizeMM: model.pitch, loadAreas, paintedAreas, maps, alternatives:alternatives.map(({density,...item})=>item), ...scores },
        null,
        2
      ),
      'json',
      'application/json'
    )
  }
}
$('help').onclick = () =>
  modal(
    'Set up a study',
    '<h3>Try the cantilever first</h3>' +
    '<p>Choose Restore sample study. Open Stress, then Compare. Slide the divider to see where the load concentrates. Return to Solid and move F1 closer to the blue support. Run again and compare movement in millimeters.</p>' +
    '<h3>When a study gets stuck</h3>' +
    '<p>Look above Run for suggested changes. Select a row to edit that setting yourself. Auto-fix applies the list. Fix &amp; run also starts the solver. Undo fix brings back the previous setup until you edit it.</p>' +
    '<p>Check any new contact location, movement limit or wall thickness against your part. If a picked point has nowhere to go, choose a new spot on the model.</p>' +
    '<h3>Start with the space you have.</h3>' +
    '<p>Pick a shape or import one closed STL. Check its dimensions in millimeters. If your CAD file uses inches, change STL units. Reversed triangles can be corrected in a local copy. Repair missing faces in CAD. Your file stays in this browser. Choose Paint F1 to mark a load. If a thin connection disappears, try more cells.</p>' +
    '<h3>Where does the part attach?</h3>' +
    '<p>Blue marks what stays fixed. Choose Fix points to replace the preset supports. Click a patch again to remove it. Adjust its size in Supports &amp; contacts.</p>' +
    '<h3>Where will you push or pull?</h3>' +
    '<p>Choose Cells to select whole cell faces. Click one or drag a rectangle across a flat surface. Start on a selected face to remove it or a block of faces. Each face shares the total force equally. Changing the grid snaps the selection to the new faces.</p>' +
    '<p>Choose Paint F1 to draw a contact. The first stroke replaces a point. Erase trims the patch. Switching to Cells replaces paint on your first pick. Undo reverses one edit. Drag outside the part or hold Shift to rotate. If a label says “back”, rotate the part to see the contact.</p>' +
    '<p>The ring marks the center of the load. Follow the arrow from the ring to see which way the force acts. Looking along the arrow, a dot means toward you and a cross means away. The label gives the total in newtons and the direction along the part’s axes. Rotating or zooming leaves the force unchanged.</p>' +
    '<p>Drag the label to adjust the force, or set X, Y and Z in Applied forces. Painting a wider area spreads the same force over more of the part. Move F1 replaces the patch with a single contact. On an imported STL, use Move F1 or Fix points to pick a spot on the original surface. Check the highlighted faces that will carry the load.</p>' +
    '<p>Use + Force for loads that act together. In the contact settings, choose One at a time to test them independently. Drag to paint a new force or click for a single contact. The optional side load tests F1 separately. Choose Done or press Escape to finish placing contacts.</p>' +
    '<h3>What matters for this part?</h3>' +
    '<p>Start with stiffness per volume if you’re exploring. If you know how far a loaded contact may move, set that limit in millimeters. If you have a volume allowance, enter the percentage you can keep.</p>' +
    '<p>Auto tests five curves at each material target. For stiffness per volume, it also checks amounts near the leading shape. A lighter design may move farther. Set a movement limit if that distance matters. Only designs within the limit and 0.1% of the best tested score can win on print quality or smoothness.</p>' +
    '<p>Surface curves turn the grid into a smooth boundary. Compliance measures the work of the forces acting through their displacements. Under identical loads, a lower value means a stiffer part.</p>' +
    '<h3>What needs to fit?</h3>' +
    '<p>In Keep solid or empty, drag a rectangle on a slice and check the depth range. For a through hole, choose the hole axis and click its center. The hole crosses the full part. The preview shows the whole cells that will be reserved. Smoothing can round solid edges. Verify the exported dimensions.</p>' +
    '<p>Changing the grid keeps the original locations of picked points in millimeters. Check where they snap. If a face disappears, return to the previous grid. Changing the part dimensions resets picked points.</p>' +
    '<h3>Could another load path help?</h3>' +
    '<p>Open Curved ribs and choose Generate curves. Forma tries Bézier paths from supports toward loads, starting at the support with the smallest reaction share. The score accounts for added volume.</p>' +
    '<p>For imported parts, Bridge open gaps keeps empty cells enclosed by material on any X, Y or Z grid slice. Open slots and holes too small for the grid can still close. Allow filling holes removes this protection. Check clearances in the exported STL.</p>' +
    '<p>Under Use CSV guide, load a saved four-point path to keep its attachment cells. To let Forma choose the contacts, supply just the two middle control points. Use one X,Y,Z row in millimeters per point, measured from the grid origin. The solver can still prefer the unbraced design.</p>' +
    '<h3>How will you make it?</h3>' +
    '<p>Choose Freestanding in Print &amp; balance to keep a base and require unloaded balance with +Z up. Set the overhang angle from vertical. Choose Filament lines to estimate a wall target from your slicer width and wall count. Check the elastic properties under Material. Save setup stores them with your print settings on this device. Choose Require a minimum to reject thin samples and narrow spans between opposing faces. Measured loss adds a whole-wall allowance in millimeters. After a run, open Print check to compare six sides. Tilt the part around bed X and Y to try another angle. The balance, overhang and island checks follow the preview. Set the layer height to look for islands. Red marks areas that start above the bed without a connection to a lower layer. Save print STL uses the preview orientation. Export keeps design coordinates. For an imported part, Intersect with STL trims excess material against the original triangles. It cannot add back missing edges or preserve ribs outside the original. Before saving, Forma rechecks the cut shape under your loads on the design grid. The export check also screens separate triangles for crossings and probes each face for thin spots. Choose 3MF to include millimeter units. Verify the layers in your slicer.</p>' +
    '<h3>Read the result.</h3>' +
    '<p>When a run finishes, watch the shape change. Pause or drag the timeline to inspect a step. Skip or press Escape to see the selected design. Replay starts it again.</p>' +
    '<p>Use the diagonal arrows next to the zoom controls for a clear view of the part. Press Escape or tap them again to bring the panels back.</p>' +
    '<p>Open Why this shape? and choose Compare designs in 3D to check other passing shapes. Use the slider to reveal each one. Each has its own solved maps and STL.</p>' +
    '<p>Grid check uses the same shape, loads and supports. Small grids and movement limits get a full check first when it fits. Other parts start with an adaptive check. Switch between checks up to 20,000 starting cells. Adaptive checks support up to 64,000 starting cells, subject to memory limits. Choose Refined regions to see where cells are half as wide. Closing stops a running check.</p>' +
    '<p>Use Energy, Stress or Strain with Compare. The original is on the left. Drag the divider to see both designs on the same scale. Red marks the high end of the display. It tells you where to look closer. Gray areas on imported parts lack nearby grid samples.</p>' +
    '<p>Choose Studies to restore a recent run. Save study includes the input geometry and settings. A report omits source triangles, so reopen its matching STL first.</p>' +
    '<p>Save a study before leaving. The export uses the grid origin and millimeters. This solid model omits infill and layer bonds. It is not certified for safety-critical use. Have a load-bearing design checked for strength, buckling and fatigue before use.</p>'
  )
loadPreset('beam', true)
recoveryControls()
if (result) {
  rememberStudy()
  if (location.hash === '#paint') selectTool('paint')
  if (location.hash === '#cells') selectTool('cells')
  if (location.hash === '#print-check') $('printCheck').click()
  if (location.hash === '#replay' && !matchMedia('(prefers-reduced-motion: reduce)').matches) startReplay()
  for (const layer of Object.keys(layers)) if (location.hash === '#' + layer + '-compare') setMode(layer, true)
}
