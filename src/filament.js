'use strict'

const setupKey = 'forma.filament.v1'
const setupFields = ['nozzle','lineWidth','wallLines','printLayer','filamentDensity','angle','material','E','nu']

function savedSetup() {
  try {
    const saved = JSON.parse(localStorage.getItem(setupKey))
    if (!saved) return
    for (const id of setupFields) {
      const input = $(id).cloneNode(true)
      input.value = saved[id]
      if (input.value !== saved[id] || (id === 'material' && !input.value) || !input.validity.valid) return
    }
    return saved
  } catch {
    // Browsers can deny storage for files opened from disk.
  }
}

function filamentSetup(field = $) {
  const nozzleMM = +field('nozzle').value
  return {
    nozzleMM,
    lineWidthMM: field('lineWidth').valueAsNumber || nozzleMM,
    estimatedWidth: !field('lineWidth').value,
    wallLines: +field('wallLines').value,
    layerHeightMM: +field('printLayer').value,
    densityGPerCM3: field('filamentDensity').valueAsNumber || null
  }
}

function lineThickness(setup) {
  return Number((setup.lineWidthMM * setup.wallLines).toPrecision(12))
}

function updateFilament() {
  const lines = $('wallMode').value === 'lines'
  $('manualWall').hidden = $('wall').disabled = lines
  $('lineSetup').hidden = $('lineSetup').disabled = !lines
  $('setupMessage').hidden = true
  if (!lines) return
  const setup = filamentSetup()
  $('lineWidth').placeholder = $('nozzle').value
  const valid = id => $(id).validity.valid
  $('lineTarget').textContent = ['nozzle','lineWidth','wallLines'].every(valid)
    ? setup.wallLines + ' × ' + setup.lineWidthMM + ' mm = ' + lineThickness(setup) + ' mm wall target'
    : 'Check the nozzle, line width and wall count.'
  $('saveSetup').disabled = !setupFields.every(valid)
  $('loadSetup').hidden = !savedSetup()
  const material = $('material').value === 'Custom' ? 'Custom material' : $('material').value
  $('setupHint').textContent = material + ' · ' + pretty(+$('E').value) +
    ' MPa. Check Material before solving. Saving keeps the material, print settings and overhang angle on this device.'
}

function saveFilament() {
  const values = Object.fromEntries(setupFields.map(id => [id,$(id).value]))
  try {
    localStorage.setItem(setupKey,JSON.stringify(values))
    $('loadSetup').hidden = false
    $('setupMessage').textContent = 'Setup saved for your next part.'
  } catch {
    $('setupMessage').textContent = 'This browser blocked saving. Your settings still apply to this study.'
  }
  $('setupMessage').hidden = false
}
function loadFilament() {
  const saved = savedSetup()
  if (!saved) return updateFilament()
  for (const id of setupFields) $(id).value = saved[id]
  $('wallMode').dispatchEvent(new Event('input',{bubbles:true}))
  $('setupMessage').textContent = 'Applied the saved setup and material.'
  $('setupMessage').hidden = false
}

function filamentText(build,volume) {
  const setup = build.filament
  if (!setup) return ''
  const width = setup.estimatedWidth ? ' from nozzle diameter' : ' from slicer width'
  const mass = setup.densityGPerCM3 ? ' Solid mass ≈ ' +
    precision(volume*setup.densityGPerCM3/1000) + ' g. Infill and supports will change this.' : ''
  return setup.wallLines + ' × ' + setup.lineWidthMM + ' mm' + width + '.' + mass
}
