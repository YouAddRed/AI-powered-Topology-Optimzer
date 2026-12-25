'use strict'

const $ = (id) => document.getElementById(id)
const view = new Viewer($('scene'), $('original'))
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
const ranges = ['fraction', 'u', 'v', 'patch', 'radius']
const fieldIds = [
  'support',
  'face',
  'direction',
  'resolution',
  'force',
  'secondary',
  'E',
  'nu',
  'iterations',
  'curve',
  ...ranges,
]
const percentFields = ['fraction', 'u', 'v', 'patch']
const dimIds = ['x', 'y', 'z']
const pretty = (n) => n.toLocaleString('en-US', { maximumFractionDigits: 2 })
const precision = (n) =>
  n < 0.0001 || n >= 10000 ? n.toExponential(2) : Number(n.toPrecision(4)).toString()
for (const curve of curves) $('curve').add(new Option(curve, curve))
for (const id of ['face', 'direction'])
  for (const axis of ['X', 'Y', 'Z'])
    for (const sign of ['+', '-']) $(id).add(new Option((sign === '-' ? '−' : '+') + axis, sign + axis))

let config,
  model,
  grid,
  domainMesh,
  result,
  worker,
  imported,
  iterationHistory = [],
  mode = 'solid',
  preview,
  refreshId
let points = { load: null, supports: [] }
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

function fields(c) {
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
    $(id + 'Out').textContent =
      id === 'radius' ? Number(el.value).toFixed(2) + ' cells' : el.value + '%'
    el.style.setProperty('--value', (100 * (el.value - el.min)) / (el.max - el.min) + '%')
  }
  const [a, b] = [...'XYZ'].filter((x) => x !== $('face').value[1])
  $('axisU').textContent = a + ' position'
  $('axisV').textContent = b + ' position'
  $('secondLabel').textContent = 'Side case (+' + ($('direction').value[1] === 'Y' ? 'X' : 'Y') + ')'
  $('materialLabel').textContent = $('material').value
  $('title').textContent = $('preset').selectedOptions[0].textContent
}

function readConfig() {
  if (!$('study').checkValidity())
    throw Error('Check the highlighted settings and enter values within range.')
  const c = { dimensions: dimIds.map((id) => +$(id).value), points }
  for (const id of fieldIds) {
    const v = $(id).value
    if (['support', 'face', 'direction', 'curve'].includes(id)) c[id] = v
    else c[id] = percentFields.includes(id) ? v / 100 : Number(v)
  }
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
function placementControls() {
  const tool = view.tool, count = points.supports.length
  $('placement').hidden = !!worker || !model || mode === 'energy' || mode === 'compare'
  $('placeForce').setAttribute('aria-pressed', tool === 'load')
  $('placeSupport').setAttribute('aria-pressed', tool === 'support')
  $('pointCount').hidden = !count
  $('pointCount').textContent = count
  $('undoPoint').hidden = !actions.length
  $('done').hidden = !tool
  $('pickHint').hidden = !tool || !!model?.issue
  $('hint').hidden = !!tool || mode === 'energy' || mode === 'compare'
  $('fixtures').disabled = !!tool
  if (tool) $('viewport').dataset.place = tool
  else delete $('viewport').dataset.place
  $('contactInfo').hidden = !grid || (!points.load && !count)
  if (!$('contactInfo').hidden) {
    const lines = points.load ? ['Force on ' + pointLabel(points.load)] : []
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
    $('loads').open = true
    if (innerWidth > 860) $('study').scrollTop = $('loads').offsetTop
  }
  setMode(tool || !result ? 'domain' : previousMode)
}
$('placeForce').onclick = () => selectTool('load')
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
    $('pickHint').textContent = view.tool === 'load' ? 'Click a face to move the force · Drag to orbit'
      : points.supports.length ? 'Click to add or remove a fixed point · Drag to orbit'
        : 'Click a face to replace the preset support'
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
  if (view.tool === 'load' && samePoint(point, points.load)) return
  actions.push({ points, face: $('face').value, u: $('u').value, v: $('v').value })
  if (view.tool === 'load') {
    const dims = [grid.nx, grid.ny, grid.nz]
    const [u, v] = point.cell.map((n, i) => Math.round((n + 0.5) * 100 / dims[i]))
      .filter((_, i) => i !== axisOf(point.face))
    $('face').value = point.face
    $('u').value = u
    $('v').value = v
    setPoints({ ...points, load: point })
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
  for (const id of ['face', 'u', 'v']) $(id).value = previous[id]
  refresh()
}

function setMode(id) {
  mode = id
  if (id !== 'domain') view.tool = null
  for (const tab of modes) {
    $(tab).classList.toggle('active', tab === mode)
    $(tab).setAttribute('aria-pressed', String(tab === mode))
  }
  $('heat').hidden = id !== 'energy'
  $('comparison').hidden = id !== 'compare'
  placementControls()
  if (!model) return
  if (id === 'domain' || (!result && !preview)) {
    domainMesh ??= voxelMesh(model, model.active, 0.5)
    view.set(model, config, domainMesh)
    return
  }
  if (!result) {
    const threshold = Math.min(config.fraction * 0.96, 0.47)
    view.set(model, config, voxelMesh(model, preview, threshold))
    return
  }
  if (id === 'compare') domainMesh ??= voxelMesh(model, model.active, 0.5)
  const original = id === 'compare' ? domainMesh : null
  const energy = id === 'energy' ? result.work : null
  view.set(model, config, result.mesh, energy, original)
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
  const fraction = result?.volumeFraction ?? config?.fraction
  $('materialTitle').textContent = result ? 'Material used' : 'Material target'
  $('used').textContent = fraction ? (100 * fraction).toFixed(1) + '%' : '—'
  $('ring').style.setProperty('--used', 100 * (fraction ?? 0) + '%')
  $('volume').textContent = result ? pretty(result.volume / 1000) + ' cm³' : 'Of design space'
  $('saved').textContent = result ? pretty(100 * (1 - fraction)) + '% less material' : ''
  $('deflect').textContent = result ? precision(result.cases[0].deflection) : '—'
  $('deflectUnit').hidden = !result
  $('defText').textContent = result?.cases.length > 1 ? 'Primary load patch' : 'At load patch'
  $('winner').textContent = result?.curve ?? '—'
  $('triangles').textContent = result ? pretty(result.triangles) + ' triangles' : 'Awaiting solve'
  $('resultTitle').textContent = worker ? 'Optimizing' : result ? 'Study results' : 'Study targets'
  $('state').classList.toggle('solved', !!result)
  plotCompliance(iterationHistory)
}

function busy(running) {
  for (const id of ['import', 'settings', 'restore']) $(id).disabled = running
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
    model = applyContacts(grid, config)
    if (model.issue) {
      message(model.issue)
      $('state').textContent = 'Check setup'
    } else if (clearedPoints) {
      message('The grid changed. Pick the force and support positions again.')
    }
    clearedPoints = false
    const { nx, ny, nz, total, pitch } = model
    $('cells').textContent = pretty(total) + ' cells · ' + pretty(pitch) + ' mm grid'
    $('cells').title = [nx, ny, nz].map((n) => pretty(n * pitch)).join(' × ') + ' mm'
    if (sample) {
      const data = JSON.parse($('sample').textContent)
      const decode = (s) => new Float32Array(Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0)).buffer)
      const density = decode(data.density)
      const { mesh } = surface(model, density, data.curve, config.fraction)
      const stats = validateMesh(mesh)
      result = { ...data, ...stats, mesh, work: decode(data.work) }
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
    $('scene').width = $('scene').width
  }
  $('run').disabled = !model || !!model.issue
  metrics()
}

function clearGrid() {
  grid = domainMesh = null
  actions.length = 0
  setPoints({load: null, supports: []})
  view.tool = null
  view.hit = null
}
function loadPreset(name, sample = false) {
  $('preset').value = name
  supportPreset = presets[name].support
  clearedPoints = false
  clearGrid()
  fields(presets[name])
  if (sample) {
    $('loads').open = false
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
  if (dimIds.includes(id) || id === 'resolution') {
    if (points.load || points.supports.length) clearedPoints = true
    clearGrid()
  } else if (id === 'support') {
    supportPreset = $('support').value
    setPoints({ ...points, supports: [] })
    actions.length = 0
  } else if (id === 'face' || id === 'u' || id === 'v') {
    setPoints({ ...points, load: null })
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
  refreshId = setTimeout(() => refresh(), e.target.type === 'range' ? 65 : 0)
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
  $('state').textContent = 'Assembling model'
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
        if (mode === 'solid') setMode('solid')
      }
      plotCompliance(iterationHistory)
    }
    if (p.stage === 'curve') {
      $('state').textContent = 'Checking ' + p.curve
      $('progress').style.width = 85 + (14 * p.index) / p.count + '%'
    }
    if (p.stage === 'done') finish(p.solved)
    if (p.stage === 'error') finish(null, p.message)
  }
  worker.onerror = (e) => finish(null, e.message || 'The worker stopped. Try a coarser resolution.')
  worker.postMessage({ model, config })
}
for (const id of modes) $(id).onclick = () => setMode(id)
$('iso').onclick = () => view.reset()
$('plus').onclick = () => view.zoomBy(1.18)
$('minus').onclick = () => view.zoomBy(1 / 1.18)
$('fitView').onclick = () => {
  view.zoom = 1
  view.draw()
}
$('fixtures').onclick = () => {
  view.overlays = !view.overlays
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
}
$('close').onclick = () => $('modal').close()
$('report').onclick = () => {
  if (!result) return
  const rows = result.results.map(
    (r) =>
      '<tr class="' +
      (r.curve === result.curve ? 'best' : '') +
      '"><td>' +
      r.curve +
      '</td>' +
      (r.error
        ? '<td colspan="2">Rejected</td>'
        : '<td>' +
          (100 * r.volumeFraction).toFixed(3) +
          '%</td><td>' +
          r.compliance.toPrecision(7) +
          '</td>') +
      '</tr>'
  )
  modal(
    'Curve comparison',
    '<p>Lower compliance means less movement under the specified loads. Each candidate gets a new elasticity solve on the same grid.</p>' +
      '<table><tr><th>Curve</th><th>Material</th><th>Compliance (N·mm)</th></tr>' +
      rows.join('') +
      '</table>' +
      result.cases
        .map(
          (r, k) =>
            '<p>' +
            (k ? 'Side' : 'Primary') +
            ' load deflection &nbsp; ' +
            precision(r.deflection) +
            ' mm</p>'
        )
        .join('') +
      '<p>Maximum relative residual &nbsp; ' +
      result.residual.toExponential(2) +
      '</p>' +
      '<p>The chart tracks the density search. This table uses the reconstructed solids. Small differences may change with grid resolution.</p><button id="json">Save study report</button>'
  )
  for (const row of result.results.filter((r) => r.error)) {
    const note = document.createElement('p')
    note.textContent = row.curve + ' · ' + row.error
    $('contents').insertBefore(note, $('json'))
  }
  $('json').onclick = () => {
    const { mesh, fill, work, density, ...scores } = result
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
    'Run a study',
    '<p>Choose a design space or import a single closed STL in millimeters. Grid resolution sets the number of cells along its longest side. Thin details may disappear.</p>' +
      '<p>Choose Place force or Fix points. Click the original shape to place a patch. Drag to rotate it. The first fixed point replaces the preset support. Click the same cell again to remove it. Select Done or press Escape to exit.</p>' +
      '<p>Use Loads &amp; supports to change force, direction and patch diameter. Blue patches stay fixed. Orange shows the load. Changing the grid clears picked points. The optional side force runs as a separate load case.</p>' +
      '<p>Set the material budget and filter radius. A wider radius favors thicker members. Auto compares five curved surfaces after the density search. Fine grids and extra load cases take longer.</p>' +
      '<p>After a run, select Compare and drag the divider to reveal the original grid on the left and the result on the right. Use the arrow keys for smaller steps. Energy shows relative strain energy per cell.</p>' +
      '<p>Export STL saves a closed triangular mesh. Dimensions round to the grid and the original STL origin resets.</p>' +
      '<p>This linear elastic model estimates stiffness. It does not check failure, buckling, fatigue or printability. Validate any load-bearing part independently.</p>'
  )
loadPreset('beam', true)
