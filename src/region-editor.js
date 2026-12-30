'use strict'

let regions = []

function regionName(r) {
  if (r.kind === 'bore') return 'Ø' + pretty(r.diameter) + ' mm through ' + 'XYZ'[r.axis]
  return (r.kind === 'solid' ? 'Solid' : 'Empty') + ' · ' +
    r.max.map((v,d) => pretty(v-r.min[d])).join(' × ') + ' mm'
}

function regionSummary({solid,empty,cut}) {
  return pretty(solid) + ' solid cells · ' + pretty(empty) + ' kept empty · ' + pretty(cut) + ' cut from stock'
}

function regionReport() {
  if (!model.reserved) return ''
  return '<h3>Reserved regions</h3><p>' + regionSummary(model.reserved) +
    '.</p><ul>' + regions.map(r => '<li>' + regionName(r) + '</li>').join('') +
    '</ul><p class="note">The grid rounds clearances outward. Measure the finished opening and pad edges before use.</p>'
}

function updateRegions() {
  showMating()
  $('regionCount').textContent = regions.length + matingFaces.length || 'Off'
  $('addRegion').disabled = !grid || !config
  $('regionList').replaceChildren(...regions.map((r,i) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = (i+1) + '. ' + regionName(r)
    button.disabled = !grid || !config
    button.onclick = () => editRegion(i)
    return button
  }))
  $('regionTotals').hidden = !model?.reserved
  if (model?.reserved) $('regionTotals').textContent = regionSummary(model.reserved)
}

function editRegion(index) {
  const dialog = $('regionDialog'), canvas = $('section'), kind = $('kind'), axis = $('sectionAxis')
  const slice = $('slice'), saved = regions[index], pitch = grid.pitch
  const size = paintDimensions(grid), span = size.map(n => n*pitch)
  let d, a, b, unit, left, bottom, start, draft
  kind.value = saved?.kind || 'solid'
  axis.selectedIndex = saved?.axis ?? 2
  $('removeRegion').hidden = !saved
  $('regionTitle').textContent = saved ? 'Edit region ' + (index+1) : 'Add region'
  dialog.showModal()
  const inputs = () => Array.from($('coordinates').querySelectorAll('input'))
  const mm = n => Number(n.toPrecision(11))
  function changePlane(reset) {
    d = axis.selectedIndex
    ;[a,b] = [0,1,2].filter(k => k!==d)
    slice.max = size[d]-1
    slice.value = Math.floor(size[d]/2)
    const bore = kind.value === 'bore'
    if (reset || bore) {
      const same = saved && (saved.kind==='bore')===bore
      const values = bore
        ? same && saved.axis===d ? [...saved.center,saved.diameter,saved.rim] : [span[a]/2,span[b]/2,pitch*2,0]
        : same ? [...saved.min,...saved.max] : [...size.map(n=>Math.floor(n/3)*pitch),...size.map(n=>Math.ceil(2*n/3)*pitch)]
      const labels = bore ? ['XYZ'[a]+' center','XYZ'[b]+' center','Diameter','Wall to keep'] :
        ['From X','From Y','From Z','To X','To Y','To Z']
      $('coordinates').classList.toggle('boxFields',!bore)
      $('coordinates').replaceChildren(...labels.map((name,i) => {
        const label = document.createElement('label'), input = document.createElement('input')
        input.type = 'number'
        input.step = 'any'
        input.required = true
        input.min = 0
        input.value = mm(values[i])
        label.append(name + ' (mm)',input)
        return label
      }))
    }
    $('drawHint').textContent = (bore ? 'Click the center. The hole crosses every ' + axis.value + ' slice.' :
      'Drag a rectangle. Check its depth along ' + axis.value + ' below.') + ' Each cell is ' + precision(pitch) + ' mm. The grid rounds out to whole cells.'
    preview()
  }

  function preview() {
    const z = +slice.value
    $('sliceLabel').textContent = axis.value + ' = ' + pretty((z+.5)*pitch) + ' mm'
    const values = inputs().map(i=>i.valueAsNumber)
    draft = kind.value==='bore' ? {kind:'bore',axis:d,center:values.slice(0,2),diameter:values[2],rim:values[3]} :
      {kind:kind.value,min:values.slice(0,3),max:values.slice(3)}
    const next = regions.slice()
    next[index] = draft
    const paint = new Uint8Array(grid.active.length)
    $('applyRegion').disabled = true
    try {
      for (const r of next) {
        const mask = regionMask(grid,r)
        for (let i=0;i<mask.length;i++) if (mask[i]) paint[i] = mask[i]
      }
      const space = reserveRegions(grid,new Uint8Array(paint.length),next)
      const contacts = applyContacts(grid,{...config,regions:next})
      if (!contacts.reserved) throw Error(contacts.issue)
      $('regionStatus').textContent = regionSummary(space.reserved) + '. Solid cells stay dense, but smoothing can round their edges.'
      $('applyRegion').disabled = false
    } catch (err) {
      $('regionStatus').textContent = err.message
    }
    const w = canvas.clientWidth, h = canvas.clientHeight
    canvas.width = 2*w
    canvas.height = 2*h
    const ctx = canvas.getContext('2d')
    ctx.scale(2,2)
    unit = Math.min((w-42)/size[a],(h-38)/size[b])
    left = (w-size[a]*unit)/2
    bottom = (h+size[b]*unit)/2
    const stride = [1,grid.nx,grid.nx*grid.ny]
    const colors = ['#b3c3d1','#087565','#bf4530']
    const gap = unit>5 ? 1 : 0
    for (let y=0;y<size[b];y++) for (let x=0;x<size[a];x++) {
      const i=x*stride[a]+y*stride[b]+z*stride[d]
      ctx.fillStyle = paint[i] || grid.active[i] ? colors[paint[i]] : '#e2e9ef'
      ctx.fillRect(left+x*unit,bottom-(y+1)*unit,unit-gap,unit-gap)
    }
    ctx.fillStyle = '#223853'
    ctx.font = '600 12px "IBM Plex Sans",sans-serif'
    ctx.fillText('0',left-12,bottom+11)
    ctx.fillText('XYZ'[a]+' →',left+unit*size[a]-20,bottom+14)
    ctx.fillText('↑ '+ 'XYZ'[b],left-3,bottom-unit*size[b]-5)
  }

  function draw(e) {
    const bounds = canvas.getBoundingClientRect()
    const x = (e.clientX-bounds.left-left)/unit, y = (bottom-e.clientY+bounds.top)/unit
    if (!start && (x<0 || y<0 || x>=size[a] || y>=size[b])) return
    const coords = [x,y].map((v,i)=>clamp(v,0,size[i?b:a]-1e-8))
    if (!start) {
      start = coords
      canvas.setPointerCapture(e.pointerId)
    }
    const fields = inputs()
    for (const [i,k] of [a,b].entries()) {
      if (kind.value==='bore') fields[i].value = mm(coords[i]*pitch)
      else {
        fields[k].value = mm(Math.floor(Math.min(coords[i],start[i]))*pitch)
        fields[k+3].value = mm((Math.floor(Math.max(coords[i],start[i]))+1)*pitch)
      }
    }
    preview()
  }
  canvas.onpointerdown = e => { if (e.isPrimary && e.button===0) draw(e) }
  canvas.onpointermove = e => { if (start && canvas.hasPointerCapture(e.pointerId)) draw(e) }
  canvas.onlostpointercapture = () => { start = null }
  $('regionForm').oninput = e => {
    if (e.target===kind || e.target===axis) changePlane(e.target===kind)
    else preview()
  }
  function apply(remove) {
    regions = regions.slice()
    if (remove) regions.splice(index,1)
    else regions[index] = draft
    dialog.close()
    refresh()
  }
  $('regionForm').onsubmit = e => {
    e.preventDefault()
    if (!$('applyRegion').disabled) apply(false)
  }
  $('removeRegion').onclick = () => apply(true)
  $('closeRegion').onclick = () => dialog.close()
  const resize = new ResizeObserver(preview)
  resize.observe(canvas)
  dialog.addEventListener('close',() => resize.disconnect(),{once:true})
  changePlane(true)
}
