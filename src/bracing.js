'use strict'

let guidePoints

function ribControls() {
  const mode = $('ribMode').value, fixed = $('goal').value === 'volume'
  const importedPart = $('preset').value === 'custom'
  const space = $('ribSpace').value
  $('ribLabel').textContent = {off:'Off',auto:'Generated',guide:'CSV guide'}[mode]
  $('ribSettings').hidden = $('ribSettings').disabled = mode === 'off'
  $('guideSettings').hidden = mode !== 'guide'
  $('extraRow').hidden = $('extraVolume').disabled = fixed
  $('ribSpaceRow').hidden = !importedPart
  $('spaceHint').hidden = !importedPart
  $('spaceHint').classList.toggle('risk',space==='all')
  $('spaceHint').textContent = {
    inside:'Keep ribs inside the original grid cells.',
    expand:'Bridge gaps inside the grid box. Holes enclosed on a grid slice stay open. Check slots and small clearances.',
    all:'Ribs can fill mounting holes and other gaps. Use only if the empty space is available.'
  }[space]
  $('ribBudget').textContent = fixed ? 'The rib uses your fixed volume. Material comes from elsewhere on the part.' :
    'Extra volume sets the maximum increase over the unbraced result. Use 0 to redistribute only.'
}

function resetRibs() {
  $('ribMode').value = 'off'
  $('ribSpace').value = 'inside'
  $('extraVolume').value = 5
  $('guideNote').textContent = 'Use a saved four-point path or two X,Y,Z control points in mm. Two points let Forma choose the contacts.'
  guidePoints = undefined
  ribControls()
}

function ribConfig(field = $) {
  const mode = field('ribMode').value
  if (mode==='off') return
  const space = field('preset').value==='custom' ? field('ribSpace').value : 'inside'
  return {
    guide:mode==='guide' ? guidePoints : undefined,
    extra:field('goal').value==='volume' ? 0 : +field('extraVolume').value/100,
    expand:space!=='inside',allowHoles:space==='all'
  }
}

function ribIssue(grid,options) {
  if ($('ribMode').value==='guide' && !guidePoints) return 'Choose a CSV guide under Curved ribs or switch to Generate curves.'
  try {
    checkRibSettings(grid,options)
  } catch (error) {
    return error.message
  }
}

async function readGuide() {
  const file = $('guideFile').files[0]
  if (!file) return
  $('guideFile').value = ''
  try {
    if (file.size>8192) throw Error('Choose a small CSV with two or four X,Y,Z rows.')
    const points = parseRibGuide(await file.text())
    if (worker || $('ribMode').value!=='guide') return
    guidePoints = points
    $('guideNote').textContent = points.length===4
      ? 'Saved path loaded. The first and last point must match fixed and loaded cells.'
      : 'Control points in mm · ' + points.map(p=>p.join(', ')).join(' and ')
  } catch (e) {
    guidePoints = undefined
    $('guideNote').textContent = e.message
  }
  refresh()
}

function supportName(patch,index) {
  const ids=[]
  points.supports.forEach(({cell:[x,y,z],face},i)=>{
    const side=2*axisOf(face)+Number(face[0]==='+')
    if(patch.codes.includes(6*(x+model.nx*(y+model.ny*z))+side)) ids.push(i+1)
  })
  if(ids.length) return 'Fixed ' + ids.join(' + ')
  return 'Support ' + (index+1) + ' at ' + patch.center.map(v=>pretty(v*model.pitch)).join(', ') + ' mm'
}

function ribReport() {
  const {reactions,ribStudy:study,rib} = result
  const before = study && result.results[study.beforeIndex]
  const output=[]
  if (study) {
    output.push('<h3>Curved ribs</h3><p>' + study.passing + ' of ' + study.attempts +
      ' rib trials passed the study checks. ' + (rib
        ? 'The selected rib runs from ' + supportName(reactions[rib.support],rib.support) + ' toward F' + (rib.load+1) + '.'
        : 'The unbraced design stayed selected.') + '</p>')
    if (rib && !before) output.push('<p>No unbraced shape passed the geometry and load checks. The rib search started from the initial density design.</p>')
    if (before && rib) {
      const delta=100*(result.volume/before.volume-1)
      if (config.goal==='movement' && before.movement>config.limit)
        output.push('<p>The unbraced shape exceeded your movement limit.</p>')
      if (config.build.requireWalls && wallFraction(before)>0)
        output.push('<p>The unbraced shape failed the required wall check.</p>')
      output.push('<p>Movement changed from ' + precision(before.movement) + ' to ' + precision(result.movement) +
        ' mm. ' + (Math.abs(delta)<.005
          ? 'Volume stayed within 0.005% of ' + pretty(before.volume/1000) + ' cm³.'
          : 'Volume changed from ' + pretty(before.volume/1000) + ' to ' + pretty(result.volume/1000) +
            ' cm³ (' + (delta>0?'+':'') + pretty(delta) + '%).') + '</p>')
    }
    if (config.ribs.expand) {
      const count=study.protectedCells
      const note=config.ribs.allowHoles ? 'You allowed ribs to fill holes.' : count
        ? 'Forma kept '+pretty(count)+' enclosed grid '+(count===1?'cell':'cells')+' empty.'
        : 'The grid detected no enclosed holes.'
      output.push('<p>' + note + ' Check slots, mounting holes and clearance in the exported part.</p>')
    }
    if (result.outsideMM3>0) output.push('<p>' + pretty(result.outsideMM3/1000) +
      ' cm³ occupies previously empty grid cells.</p>')
    if (rib) output.push('<button id="saveGuide">Save rib guide (.csv)</button>')
  }
  if (reactions?.length>1) {
    const items=reactions.map((patch,i)=>{
      const start=before && rib ? pretty(100*study.beforeReactions[i].share) + '% before, ' : ''
      return '<li>' + supportName(patch,i) + ' · ' + start + pretty(100*patch.share) + '%</li>'
    })
    output.push('<h3>Where the supports react</h3><ul class="reactions">' + items.join('') + '</ul>' +
      '<p class="note">Shares use the sum of reaction magnitudes at fixed nodes across load cases. Touching patches count together. A small share alone cannot tell you whether a support can be removed.</p>')
    if (!study) output.push('<button id="setupRibs">Set up curved ribs</button>')
  }
  return output.join('')
}

function ribActions() {
  if ($('setupRibs')) $('setupRibs').onclick = () => {
    $('modal').close()
    $('bracing').open = true
    $('bracing').scrollIntoView({block:'center'})
    $('ribMode').focus({preventScroll:true})
  }
  if ($('saveGuide')) $('saveGuide').onclick = () => {
    const rows = result.rib.pointsMM.map(p=>p.join(','))
    download(['X,Y,Z',...rows].join('\n'),'csv','text/csv','-rib')
  }
}
