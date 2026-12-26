'use strict'

const $ = (id) => document.getElementById(id)
const view = new Viewer($('scene'), $('original'), $('vectors'))
const modes = ['solid', 'energy', 'domain', 'compare']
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
  n < 0.0001 || n >= 10000 ? n.toExponential(2) : Number(n.toPrecision(4)).toString()
for (const curve of curves) $('curve').add(new Option(curve, curve))
for (const axis of 'XYZ')
  for (const sign of ['+', '-']) $('face').add(new Option((sign === '-' ? '−' : '+') + axis, sign + axis))

let config,
  model,
  grid,
  domainMesh,
  result,
  worker,
  imported,
  iterationHistory = [],
  mode = { layer: 'solid', compare: false },
  preview,
  refreshId
let points = { supports: [] }
let loads = [], selected = 0
let supportPreset, previousMode, clearedPoints
const actions = []
function solveStudy({ data }) {
  try {
    const solved = optimize(data.model, data.config, (progress) => self.postMessage(progress))
    self.postMessage({ stage: 'done', solved })
  } catch (error) {
    self.postMessage({ stage: 'error', message: error.message })
  }
}
const source = $('engine').textContent + '\nself.onmessage = ' + solveStudy.toString()
const workerURL = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))

function goalFields() {
  const goal = $('goal').value
  $('moveLimit').hidden = $('limit').disabled = goal !== 'movement'
  $('keepVolume').hidden = $('fraction').disabled = goal !== 'volume'
}

function fields(c) {
  $('goal').value = 'efficient'
  $('limit').value = ''
  goalFields()
  for (const id of fieldIds) $(id).value = percentFields.includes(id) ? Math.round(100 * c[id]) : c[id]
  $('material').value = 'Aluminum'
  const fromSTL = $('preset').value === 'custom'
  dimIds.forEach((id, k) => {
    $(id).value = fromSTL ? +imported.dims[k].toPrecision(5) : c.dimensions[k]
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
  $('materialLabel').textContent = $('material').value
  $('title').textContent = $('preset').selectedOptions[0].textContent
}

function readConfig() {
  if ($('study').querySelector('input:invalid:not(#fraction), select:invalid'))
    throw Error('Check the outlined field. Enter a number within its range.')
  const c = { dimensions: dimIds.map((id) => +$(id).value), points, loads, goal: $('goal').value }
  for (const id of fieldIds) {
    const v = $(id).value
    if (id === 'support' || id === 'curve') c[id] = v
    else c[id] = percentFields.includes(id) ? v / 100 : Number(v)
  }
  if (searchMaterial(c)) c.fraction = presets[$('preset').value].fraction
  if (c.goal === 'movement') c.limit = Number($('limit').value)
  return c
}

function message(text = '') {
  $('notice').hidden = !text
  $('notice').textContent = text
}
function pointLabel(point) {
  const mm = pointCenter(point, grid.pitch)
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
  loads = loads.map((load, i) => i === selected ? { ...load, ...change } : load)
}
view.selectForce = selectForce
view.setVector = vector => {
  if (worker) return
  saveEdit()
  updateLoad({vector})
  editLoads()
  refresh()
}
function placementControls() {
  const tool = view.tool, count = points.supports.length
  const inspecting = mode.layer === 'energy' || mode.compare
  $('placement').hidden = !!worker || !model || inspecting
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
  if (tool) $('viewport').dataset.place = tool
  else delete $('viewport').dataset.place
  const placed = loads.filter(f => f.cell)
  $('contactInfo').hidden = !grid || (!placed.length && !count)
  if (!$('contactInfo').hidden) {
    const lines = loads.flatMap((f,i) => f.cell ? ['Force on ' + pointLabel(f) + ' · F' + (i+1)] : [])
    points.supports.forEach((p, i) => lines.push('Fixed ' + (i + 1) + ' on ' + pointLabel(p)))
    $('contactInfo').textContent = lines.join('\n')
  }
  view.showPatch(null)
}
function selectTool(tool) {
  if (view.tool === tool) tool = null
  if (!view.tool) previousMode = mode
  view.tool = tool
  if (tool) {
    view.overlays = true
    $('fixtures').setAttribute('aria-pressed', 'true')
    if (innerWidth <= 860) $('viewport').scrollIntoView({block:'center'})
    else if (tool !== 'support') {
      const editor = $('forceEditor'), study = $('study')
      if (editor.offsetTop < study.scrollTop || editor.offsetTop + editor.offsetHeight > study.scrollTop + study.clientHeight)
        study.scrollTop = editor.offsetTop
    }
  }
  if (tool || !result) setMode('domain')
  else setMode(previousMode.layer, previousMode.compare)
}
$('placeForce').onclick = $('moveForce').onclick = () => selectTool('load')
$('addForce').onclick = $('addHere').onclick = () => selectTool('add')
$('placeSupport').onclick = () => selectTool('support')
$('done').onclick = () => selectTool(null)
document.addEventListener('keydown', (e) => {
  if (view.tool && e.key === 'Escape' && !$('modal').open) selectTool(null)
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
  if (!point) {
    $('patchOutline').removeAttribute('d')
    $('pickHint').textContent = view.tool === 'load' ? 'Pick a face for F' + (selected+1) + ' · Drag to rotate'
      : view.tool === 'add' ? 'Choose a spot for F' + (loads.length+1) + ' · Drag to rotate'
      : points.supports.length ? 'Pick a spot to fix it. Pick it again to undo.'
        : 'Pick the first point to hold in place.'
    return
  }
  const cells = patchCells(grid, point, config.patch)
  const index = view.tool === 'support' ? supportIndex(point, cells) : -1
  $('pickHint').textContent = index < 0 ? pointLabel(point) : 'Remove fixed point ' + (index + 1)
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
  if (view.tool === 'load' && samePoint(point, loads[selected])) return
  saveEdit()
  if (view.tool !== 'support') {
    const dims = [grid.nx, grid.ny, grid.nz]
    const [u, v] = point.cell.map((n, i) => (n + 0.5) / dims[i])
      .filter((_, i) => i !== axisOf(point.face))
    const load = { ...point, u, v, vector: loads[selected].vector }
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

function setMode(id, compare = false) {
  if (id === 'domain') compare = false
  if (result?.originalError) {
    const unavailable = compare && id === 'energy'
    if (unavailable) compare = false
    message(unavailable ? 'Original energy unavailable. ' + result.originalError : '')
  }
  mode = { layer: id, compare }
  if (id !== 'domain') view.tool = null
  for (const tab of modes) {
    const active = tab === 'compare' ? compare : tab === id
    $(tab).classList.toggle('active', active)
    $(tab).setAttribute('aria-pressed', String(active))
  }
  $('heat').hidden = id !== 'energy'
  $('heatLabel').textContent = compare ? 'Shared strain energy scale' : 'Relative strain energy'
  $('comparison').hidden = !compare
  placementControls()
  if (!model) return
  if (id === 'domain' || (!result && !preview)) {
    domainMesh ??= voxelMesh(model, model.active, 0.5)
    view.set(model, config, domainMesh)
    return
  }
  if (!result) {
    const threshold = Math.min(materialTargets(model, config)[0] * 0.96, 0.47)
    view.set(model, config, voxelMesh(model, preview, threshold))
    return
  }
  if (compare) domainMesh ??= voxelMesh(model, model.active, 0.5)
  view.set(model, config, result.mesh, id === 'energy' ? result : null, compare ? domainMesh : null)
}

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
  plot.toggleAttribute('hidden', history.length < 2)
  plot.parentNode.title = ''
  if (history.length < 2) return
  const max = Math.max(...history),
    range = max - Math.min(...history) || 1
  const points = history.map((c, i) => [
    (i * 238) / (config.iterations - 1) + 1,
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
  for (const id of ['energy', 'compare', 'export', 'report']) $(id).disabled = !available
}
function metrics() {
  toggleResultActions(!!result)
  const automatic = config && searchMaterial(config)
  const fraction = result?.volumeFraction ?? (automatic ? null : config?.fraction)
  const targets = model ? materialTargets(model, config) : []
  $('materialTitle').textContent = result ? 'Volume kept' : 'Volume to keep'
  $('used').textContent = fraction ? (100 * fraction).toFixed(1) + '%' : automatic ? 'Auto' : '—'
  $('volume').textContent = result ? pretty(result.volume / 1000) + ' cm³' :
    automatic && targets.length ? targets.length + (targets.length === 1 ? ' amount' : ' amounts to try') : 'Of original volume'
  $('deflect').textContent = result ? precision(result.movement) :
    config?.limit > 0 ? '≤ ' + precision(config.limit) : '—'
  $('deflectUnit').hidden = !result && !(config?.limit > 0)
  $('defText').textContent = loads.length > 1 || config?.secondary ? 'Largest at any load' : 'Along the force'
  $('winner').textContent = result?.curve ?? (config?.curve === 'Auto' ? 'Auto' : config?.curve || '—')
  $('triangles').textContent = result ? pretty(result.triangles) + ' triangles' :
    config?.curve === 'Auto' ? 'Five curves to try' : 'One curve'
  $('resultTitle').textContent = worker ? 'Finding a shape' : result ? (100 * (1 - fraction)).toFixed(1) + '% less material' : 'Study settings'
  $('gain').textContent = result && automatic ? 'Chosen from ' + result.results.filter(r => !r.error).length + ' shapes' : ''
  $('smoothing').textContent = model ? pretty(config.radius * model.pitch) + ' mm · auto' : 'Auto'
  const goal = $('goal').value
  $('fraction').min = model?.minPercent ?? 12
  $('goalHint').classList.toggle('prompt', !!model?.goalIssue)
  $('goalHint').textContent = model?.goalIssue || (goal === 'movement'
    ? 'Keep the lightest shape that meets your limit. We check movement along each force.'
    : goal === 'volume'
      ? 'Keep ' + (model?.minPercent ?? 12) + '–80% of the starting volume. The contacts need room to stay solid.'
      : 'Try several amounts of material. Keep the shape that gives you the most stiffness per cm³.')
  $('state').classList.toggle('solved', !!result)
  plotCompliance(iterationHistory)
}

function busy(running) {
  for (const id of ['import', 'settings', 'restore']) $(id).disabled = running
  $('vectors').toggleAttribute('inert', running)
  $('runLabel').textContent = running ? 'Stop optimization' : 'Run optimization'
  $('run').classList.toggle('running', running)
  $('progress').style.width = '0%'
}
function refresh(sample = false) {
  clearTimeout(refreshId)
  labels()
  message()
  preview = result = model = config = null
  setSplit(50)
  iterationHistory = []
  $('state').textContent = 'Ready to solve'
  $('cells').textContent = ''
  try {
    config = readConfig()
    grid ??= designGrid(config, $('preset').value === 'custom' ? imported : null)
    config.radius = smoothingRadius(grid)
    model = applyContacts(grid, config)
    if (model.issue) {
      if (!model.goalIssue) message(model.issue)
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
      const decode = (s) => new Float32Array(Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0)).buffer)
      const density = decode(data.density)
      const { mesh } = surface(model, density, data.curve, data.fraction ?? config.fraction)
      const stats = validateMesh(mesh)
      result = { ...data, ...stats, mesh, work: decode(data.work), originalWork: decode(data.originalWork) }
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
    view.mesh = null
    view.arrows()
    $('scene').width = $('scene').width
  }
  $('run').disabled = !model || !!model.issue
  metrics()
}

function clearGrid() {
  grid = domainMesh = null
  actions.length = 0
  setPoints({supports: []})
  view.tool = null
  view.hit = null
}
function loadPreset(name, sample = false) {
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
  const id = e.target.id
  if (id === 'preset') {
    loadPreset(e.target.value)
    return
  }
  if (id === 'goal') goalFields()
  if (e.target.dataset.axis !== undefined) {
    const vector = loads[selected].vector.slice()
    vector[+e.target.dataset.axis] = Number(e.target.value)
    updateLoad({vector})
    $('force').value = +Math.hypot(...vector).toPrecision(7)
    actions.length = 0
  } else if (id === 'force') {
    if (e.target.validity.valid) {
      const current = loads[selected].vector
      const n = Math.hypot(...current)
      const vector = n ? current.map(v => v*Number(e.target.value)/n) : [0,0,-Number(e.target.value)]
      updateLoad({vector})
      const row = $('forceList').children[selected]
      vector.forEach((v,i) => row.children[i+1].value = +v.toPrecision(7))
      actions.length = 0
    }
  } else if (dimIds.includes(id) || id === 'resolution') {
    if (loads.some(f => f.cell) || points.supports.length) clearedPoints = true
    loads = loads.map(({vector,face,u,v}) => ({vector,face,u,v}))
    clearGrid()
  } else if (id === 'support') {
    supportPreset = $('support').value
    setPoints({ ...points, supports: [] })
    actions.length = 0
  } else if (id === 'face' || id === 'u' || id === 'v') {
    updateLoad({cell:undefined,face:$('face').value,u:+$('u').value/100,v:+$('v').value/100})
    actions.length = 0
  }
  if (id === 'material' && materials[e.target.value]) {
    const [E, nu] = materials[e.target.value]
    $('E').value = E
    $('nu').value = nu
  }
  if (id === 'nu' || id === 'E') $('material').value = 'Custom'
  labels()
  result = null
  $('run').disabled = true
  toggleResultActions(false)
  clearTimeout(refreshId)
  const delay = e.target.type === 'range' ? 65 : e.target.validity.valid ? 0 : 500
  refreshId = setTimeout(() => refresh(), delay)
}
$('force').onblur = () => {
  if (!$('force').validity.valid) {
    $('force').value = +Math.hypot(...loads[selected].vector).toPrecision(7)
    refresh()
  }
}
$('study').onsubmit = (e) => e.preventDefault()
$('restore').onclick = () => loadPreset('beam', true)

function finish(solved, error) {
  worker.terminate()
  worker = null
  busy(false)
  result = solved
  if (solved) iterationHistory = solved.history
  $('state').textContent = solved ? 'Solved' : error ? 'Solve failed' : 'Stopped'
  if (error) message(error)
  setMode(solved ? 'solid' : 'domain')
  metrics()
}
$('run').onclick = () => {
  if (worker) {
    finish(null)
    return
  }
  if (!model || model.issue) return
  message()
  iterationHistory = []
  result = preview = null
  worker = new Worker(workerURL)
  busy(true)
  metrics()
  setMode('solid')
  if (innerWidth <= 860) $('viewport').scrollIntoView({ block: 'start' })
  $('state').textContent = 'Setting up the grid'
  worker.onmessage = ({ data: p }) => {
    if (p.stage === 'equilibrium') {
      $('state').textContent = p.phase + ' · case ' + p.load + ' · step ' + p.steps
    }
    if (p.stage === 'density') {
      iterationHistory.push(p.compliance)
      $('state').textContent = 'Iteration ' + p.iter + ' of ' + config.iterations
      $('progress').style.width = (85 * p.iter) / config.iterations + '%'
      if (p.density) {
        preview = p.density
        if (mode.layer === 'solid') setMode('solid')
      }
      plotCompliance(iterationHistory)
    }
    if (p.stage === 'curve') {
      $('state').textContent = 'Trying ' + Math.round(100 * p.fraction) + '% · ' + p.curve
      $('progress').style.width = 85 + (14 * p.index) / p.count + '%'
    }
    if (p.stage === 'refine') {
      $('state').textContent = 'Checking one last adjustment'
      $('progress').style.width = '99%'
    }
    if (p.stage === 'original') $('state').textContent = 'Checking the original under the same loads'
    if (p.stage === 'done') finish(p.solved)
    if (p.stage === 'error') finish(null, p.message)
  }
  worker.onerror = (e) => finish(null, e.message || 'The calculation stopped. Try a coarser grid.')
  worker.postMessage({ model, config })
}
for (const id of modes) $(id).onclick = () => {
  if (id === 'compare') setMode(mode.layer === 'domain' ? 'solid' : mode.layer, !mode.compare)
  else setMode(id, mode.compare)
}
$('iso').onclick = () => view.reset()
$('plus').onclick = () => view.zoomBy(1.18)
$('minus').onclick = () => view.zoomBy(1 / 1.18)
$('fitView').onclick = () => {
  view.zoom = 1
  view.draw()
}
$('fixtures').onclick = () => {
  view.overlays = !view.overlays
  placementControls()
  $('fixtures').setAttribute('aria-pressed', view.overlays)
  view.draw()
}

$('import').onclick = () => $('file').click()
$('file').onchange = async () => {
  const file = $('file').files[0]
  if (!file) return
  $('file').value = ''
  try {
    if (file.size > 40 * 1024 * 1024) throw Error('Choose an STL under 40 MB.')
    const data = readSTL(await file.arrayBuffer())
    if (worker) return
    imported = data
    const option = $('preset').querySelector('[value=custom]')
    option.textContent = file.name
    option.hidden = false
    loadPreset('custom')
  } catch (e) {
    message(e.message)
  }
}

function download(data, extension, mime) {
  const url = URL.createObjectURL(new Blob([data], { type: mime })),
    link = document.createElement('a')
  link.href = url
  link.download =
    'Forma-' + $('preset').value + '-' + result.curve.replaceAll(' ', '-') + '.' + extension
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}
$('export').onclick = () => {
  if (result) download(writeSTL(result.mesh), 'stl', 'model/stl')
}
function modal(title, body) {
  $('dialogTitle').textContent = title
  $('contents').innerHTML = body
  $('modal').showModal()
  $('modal').scrollTop = 0
}
$('close').onclick = () => $('modal').close()
$('report').onclick = () => {
  if (!result) return
  const trials = result.results.filter(r => !r.error).sort((a,b) => a.volumeFraction-b.volumeFraction)
  const lightest = trials[0]
  const efficiency = r => 1 / (r.compliance * r.volumeFraction)
  const gain = Math.round(100 * (efficiency(result) / efficiency(lightest) - 1))
  const reason = config.goal === 'movement'
    ? 'This is the lightest shape we found that stayed within ' + config.limit + ' mm at the loaded contacts.'
    : config.goal === 'volume'
      ? 'You asked to keep ' + Math.round(100 * config.fraction) + '%. This shape had the lowest compliance at that target.'
      : gain > 0 && lightest.target !== result.target
        ? 'Keeping ' + (100 * result.volumeFraction).toFixed(1) + '% gave you ' + gain +
          '% more stiffness per cm³ than the lightest shape we checked, which kept ' + (100 * lightest.volumeFraction).toFixed(1) + '%.'
        : 'This shape gave you the most stiffness per cm³ among the options we checked.'
  const rows = trials.map(r => {
    const chosen = r.curve === result.curve && r.volume === result.volume
    return '<tr' + (chosen ? ' class="best"' : '') + '><td>' + (chosen ? '✓ ' : '') + r.curve +
      '</td><td>' + (100 * r.volumeFraction).toFixed(2) + '%</td><td>' + precision(r.movement) +
      '</td><td>' + precision(r.compliance) + '</td></tr>'
  })
  const check = result.refinement
  const refinement = !check ? '' : check.accepted
    ? 'Refinement lowered compliance from ' + precision(check.before) + ' to ' + precision(check.after) +
      ' N·mm without using more material.'
    : 'Refinement kept the previous shape. The adjustment ' + (check.error
      ? 'didn’t pass the mesh or solver checks.' : 'didn’t improve stiffness within the design limits.')
  const forces = result.cases[0].motions.map((v,i) =>
    '<li>F' + (i+1) + ' · ' + pretty(Math.hypot(...loads[i].vector)) + ' N · ' +
      Number(v.toPrecision(5)) + ' mm along the force</li>')
  if (result.cases[1]) forces.push('<li>Separate side load · ' + precision(result.cases[1].deflection) + ' mm</li>')
  modal(
    'Why this shape?',
    '<p>' + reason + '</p><p>Lower compliance means a stiffer part under the same forces.' +
    (config.goal === 'efficient' ? ' To compare stiffness per cm³, we multiply compliance by volume. The smallest product wins.' : '') + '</p>' +
    '<table><thead><tr><th>Surface</th><th>Kept</th><th>Movement<br>mm</th><th>Compliance<br>N·mm</th></tr></thead><tbody>' +
    rows.join('') + '</tbody></table>' +
    '<p class="note">✓ Selected shape. We average movement across each contact along its force and show the largest absolute value.</p>' +
    '<h3>Under your loads</h3><ul>' + forces.join('') + '</ul>' +
    '<p>' + refinement + '</p>' +
    '<p class="note">The smoothing radius was ' + pretty(config.radius * model.pitch) +
      ' mm. The largest relative residual was ' + result.residual.toExponential(2) + '.</p>' +
    '<p>Small differences can change on a finer grid. Check strength, fatigue and buckling separately before building a load-bearing part.</p>' +
    '<button id="json">Save report (.json)</button>'
  )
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
  $('json').onclick = () => {
    const { mesh, fill, work, originalWork, density, ...scores } = result
    download(
      JSON.stringify(
        { config, grid: [model.nx, model.ny, model.nz], cellSizeMM: model.pitch, ...scores },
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
    '<h3>Start with the space you have.</h3>' +
    '<p>Pick a shape or import one closed STL in millimeters. Your file stays in this browser. Choose Original to check which details the grid captured. If a thin connection disappears, try more cells.</p>' +
    '<h3>Where does the part attach?</h3>' +
    '<p>Blue marks what stays fixed. Choose Fix points to replace the preset supports. Click a patch again to remove it. Adjust its size in Supports &amp; contacts.</p>' +
    '<h3>Where will you push or pull?</h3>' +
    '<p>Choose Move F1, then click a face. Drag its orange dot to change the direction and size. Rotate the part to adjust a different axis, or type X, Y and Z in newtons.</p>' +
    '<p>Use + Force for loads that act together. The optional side load tests F1 separately. Choose Done or press Escape to finish placing contacts.</p>' +
    '<h3>What matters for this part?</h3>' +
    '<p>Start with stiffness per volume if you’re exploring. If you know how far a loaded contact may move, set that limit in millimeters. If you have a volume allowance, enter the percentage you can keep.</p>' +
    '<p>The search tests a limited set of shapes. Smoothing follows the grid and part size. Check thin features again at a finer setting and measure the finished mesh before manufacturing.</p>' +
    '<h3>Read the result.</h3>' +
    '<p>Choose Energy and Compare together. Drag the divider to compare the original on the left with the lighter shape on the right. Red marks high strain energy. The colors share a scale.</p>' +
    '<p>Save the STL before editing. The export uses the grid origin and millimeters. This model estimates stiffness under steady loads. Have a load-bearing design checked for strength, buckling and fatigue before use.</p>'
  )
loadPreset('beam', true)
if (location.hash === '#energy-compare' && result) setMode('energy', true)
