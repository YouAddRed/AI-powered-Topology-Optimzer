'use strict'

const trialViewer = new Viewer($('trialView'),$('chosenView'))
let trialJob, shownTrial, trialExport
const trialCache = new WeakMap()

function openAlternatives() {
  const pick = $('trialPick')
  pick.replaceChildren()
  const labels = {score:'Next best score', overhang:'Less overhang', smooth:'Smoother surface',
    rib:'Curved rib', unbraced:'Without ribs'}
  const names = result.choice.names
  $('trialSelected').textContent = names?.length ? 'Compare the selected shape (' + names.join(' · ') + ') with' :
    'Compare the selected shape with'
  $('trialCriteria').hidden = !names
  for (const d of result.alternatives) {
    const row = result.results[d.index]
    const label = [d.index===result.choice.bestIndex ? 'Best score' : labels[d.reason], ...(d.names || [])]
      .filter(Boolean).join(' · ')
    pick.add(new Option(label + ' · ' + row.curve + ' · ' + pretty(100*row.volumeFraction) + '% kept',d.index))
  }
  $('trialBoundary').hidden = $('preset').value!=='custom'
  $('trialBoundary').disabled = !!model.interfaces
  $('trialBoundary').value = model.interfaces ? 'source' : 'solved'
  $('trialFormat').value = 'stl'
  $('trialDialog').showModal()
  $('trialDialog').scrollTop = 0
  $('trialLayer').value = 'solid'
  $('trialSplit').value = 50
  $('trialSplit').oninput()
  trialViewer.reset(view.yaw,view.el)
  trialViewer.fitPending = true
  loadTrial()
}

function drawTrial() {
  const key = $('trialLayer').value
  const {fields,fill,mesh} = shownTrial
  $('trialScale').hidden = key==='solid'
  $('trialHint').textContent = key==='material'
    ? 'Each side highlights where it has more material than the other. Warm colors show the largest gains per grid cell.'
    : 'Drag the slider to compare. Both maps use the same scale. Saving this alternative leaves your selected shape unchanged.'
  if ($('trialBoundary').value==='source')
    $('trialHint').textContent += ' Saving trims the shape to the source STL and rechecks the loads. The maps show the untrimmed shape.'
  let map
  if (key==='material') {
    const cell = model.pitch**3
    const before = result.fill.map((v,i)=>Math.max(0,v-fill[i])*cell)
    const after = fill.map((v,i)=>Math.max(0,v-result.fill[i])*cell)
    const limit = before.reduce((max,v,i)=>Math.max(max,v,after[i]),0)
    map = {before,after,limit:limit || 1,fill,beforeFill:result.fill}
    $('trialHigh').textContent = precision(limit) + ' mm³/cell'
  } else if (layers[key]) {
    const before = result.fields[key], after = fields[key]
    const limit = Math.max(fieldLimit(before,result.fill),fieldLimit(after,fill))
    map = {before,after,limit:limit || 1,fill:key==='energy' ? null : fill,
      beforeFill:key==='energy' ? null : result.fill}
    $('trialHigh').textContent = (limit ? '≥ ' + precision(limit) : '0') + ' ' + layers[key].unit
  }
  trialViewer.set(model,config,mesh,map,result.mesh)
}

function showTrial(design,trial) {
  shownTrial = trial
  const score = result.results[design.index], a = fieldSummary(result.fields), b = trial.summary
  const gap = 100*design.penalty
  const rank = gap===0 ? 'This trial had the best score.' :
    'This trial scored ' + precision(gap) + '% behind the best.'
  $('trialStatus').textContent = rank + (!result.choice.allowance ? '' : design.withinBand ?
    ' It was within Auto’s 0.1% range.' : ' It falls outside Auto’s 0.1% range. You can still inspect it.')
  if (score.outsideMM3>0 || result.outsideMM3>0) $('trialStatus').textContent += ' A rib uses previously empty space. Check clearance.'
  const rows = [
    ['Kept · %',100*result.volumeFraction,100*score.volumeFraction],
    ['Move · mm',result.movement,b.movement],
    ['Work · N·mm',result.compliance,b.compliance],
    ['Energy · N·mm',a.energyNmm,b.energyNmm],
    ['Stress · MPa',a.maxVonMisesMPa,b.maxVonMisesMPa],
    ['Strain · µε',a.maxAbsolutePrincipalMicrostrain,b.maxAbsolutePrincipalMicrostrain],
    ['Overhang · mm²',result.build.print.overhang,score.build.print.overhang]
  ]
  $('trialRows').innerHTML = rows.map(([name,u,v]) =>
    '<tr><td>' + name + '</td><td>' + precision(u) + '</td><td>' + precision(v) + '</td></tr>').join('')
  const changes = [['material',result.volume,score.volume],['movement',result.movement,b.movement],
    ['work',result.compliance,b.compliance]].map(([label,u,v])=>{
      if (u===v) return 'same ' + label
      if (!u) return label + ' 0 → ' + precision(v)
      const change = 100*Math.abs(v/u-1)
      return (change<.01 ? '<0.01' : pretty(change)) + '% ' + (v<u ? 'less ' : 'more ') + label
    })
  $('trialDelta').textContent = 'Compared with selected · ' + changes.join(' · ')
  const {walls} = trial
  $('trialPrint').textContent = 'Overhang uses ' + result.build.print.direction + ' up for the selected shape and ' +
    score.build.print.direction + ' up for the alternative. ' + (walls.tested ?
      pretty(walls.thin) + ' of ' + pretty(walls.tested) + ' wall samples on the alternative fell below ' +
        walls.wall + ' mm.' : 'No wall samples on the alternative.') + ' Check the layers in your slicer.'
  $('trialResults').hidden = false
  $('saveTrial').disabled = false
  drawTrial()
}

function stopTrial() {
  trialJob?.terminate()
  trialJob = null
  shownTrial = null
  resetTrialExport()
  trialViewer.mesh = trialViewer.solid = trialViewer.original = trialViewer.m = null
  $('trialResults').hidden = true
}

function resetTrialExport() {
  trialExport?.terminate()
  trialExport = null
  $('trialExportStatus').textContent = ''
  $('saveTrial').disabled = !shownTrial
}

function loadTrial() {
  stopTrial()
  const study = result
  const design = study.alternatives[$('trialPick').selectedIndex]
  if (trialCache.has(design)) return showTrial(design,trialCache.get(design))
  $('trialStatus').textContent = 'Rebuilding this surface and checking it under your loads…'
  const job = trialJob = new Worker(workerURL)
  job.onmessage = ({data}) => {
    if (job!==trialJob || study!==result) return
    if (data.stage==='checking') {
      $('trialStatus').textContent = 'Balancing load case ' + data.load + ' · step ' + pretty(data.steps)
      return
    }
    stopTrial()
    if (data.stage==='error') {
      $('trialStatus').textContent = data.message
      return
    }
    trialCache.set(design,data.trial)
    showTrial(design,data.trial)
  }
  job.onerror = () => {
    if (job!==trialJob) return
    stopTrial()
    $('trialStatus').textContent = 'The comparison stopped. Try a smaller study.'
  }
  job.postMessage({model,config,design,score:study.results[design.index]})
}

$('trialPick').onchange = loadTrial
$('trialLayer').onchange = drawTrial
$('trialSplit').oninput = () => $('trialPane').style.setProperty('--split',$('trialSplit').value + '%')
$('trialFormat').oninput = resetTrialExport
$('trialBoundary').oninput = () => {
  resetTrialExport()
  if (shownTrial) drawTrial()
}
$('saveTrial').onclick = () => {
  if (!shownTrial || trialExport) return
  const index = +$('trialPick').value
  const score = result.results[index], format = $('trialFormat').value
  const intersect = $('trialBoundary').value==='source'
  const suffix = '-trial-' + (index+1) + (intersect ? '-trimmed' : '')
  const status = $('trialExportStatus')
  $('saveTrial').disabled = true
  trialExport = saveCheckedSTL(shownTrial.mesh, () => shownTrial?.mesh, status, suffix, score.curve, score,
    {format,intersect,done() { trialExport = null; $('saveTrial').disabled = false }})
}
$('closeTrial').onclick = () => $('trialDialog').close()
$('trialDialog').onclose = stopTrial
