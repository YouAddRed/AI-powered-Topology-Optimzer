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
  result,
  worker,
  imported,
  iterationHistory = [],
  mode = 'solid',
  preview,
  refreshId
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
  const c = { dimensions: dimIds.map((id) => +$(id).value) }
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
function setMode(id) {
  mode = id
  for (const tab of modes) {
    $(tab).classList.toggle('active', tab === mode)
    $(tab).setAttribute('aria-pressed', String(tab === mode))
  }
  $('heat').hidden = id !== 'energy'
  $('comparison').hidden = id !== 'compare'
  $('hint').hidden = id === 'energy' || id === 'compare'
  if (!model) return
  if (id === 'domain' || (!result && !preview)) {
    view.set(model, config, voxelMesh(model, model.active, 0.5))
    return
  }
  if (!result) {
    const threshold = Math.min(config.fraction * 0.96, 0.47)
    view.set(model, config, voxelMesh(model, preview, threshold))
    return
  }
  const original = id === 'compare' ? voxelMesh(model, model.active, 0.5) : null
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
    model = problem(config, $('preset').value === 'custom' ? imported : null)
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
    setMode('domain')
    view.mesh = null
    $('scene').width = $('scene').width
  }
  $('run').disabled = !model
  metrics()
}

function loadPreset(name, sample = false) {
  $('preset').value = name
  fields(presets[name])
  view.reset()
  refresh(sample)
}
$('study').oninput = (e) => {
  const id = e.target.id
  if (id === 'preset') {
    loadPreset(e.target.value)
    return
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
  if (!model) return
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
      '<p>Open Loads &amp; supports. Blue patches stay fixed. Orange marks show the force on the nearest exposed patch. The optional side force runs as a separate load case.</p>' +
      '<p>Set the material budget and filter radius. A wider radius favors thicker members. Auto compares five curved surfaces after the density search. Fine grids and extra load cases take longer.</p>' +
      '<p>After a run, select Compare and drag the divider to reveal the original grid on the left and the result on the right. Use the arrow keys for smaller steps. Energy shows relative strain energy per cell.</p>' +
      '<p>Export STL saves a closed triangular mesh. Dimensions round to the grid and the original STL origin resets.</p>' +
      '<p>This linear elastic model estimates stiffness. It does not check failure, buckling, fatigue or printability. Validate any load-bearing part independently.</p>'
  )
loadPreset('beam', true)
