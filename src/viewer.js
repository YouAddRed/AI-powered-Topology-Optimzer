'use strict'

function samePoint(a, b) {
  if (!a || !b) return !a && !b
  return a.face === b.face && a.cell.every((v, d) => v === b.cell?.[d])
}

function pointCenter({ cell, face }, pitch) {
  const axis = axisOf(face)
  return cell.map((v, k) => (v + (k === axis ? Number(face[0] === '+') : 0.5)) * pitch)
}

function sourceSTL({p,min}) {
  const positions=Float32Array.from(p,(v,i)=>v-min[i%3])
  return {positions,indices:Uint32Array.from({length:p.length/3},(_,i)=>i),flat:true}
}

// Long STL triangles need interior samples for the color map. Splits stay on the original face.
function mapSurface(mesh, pitch) {
  const p=mesh.positions, size=1.5*pitch
  const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])
  const midpoint=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2]
  const extra=[]
  let splits=250000-p.length/9
  if(splits<=0) return mesh
  function triangle(a,b,c){
    const ab=distance(a,b),bc=distance(b,c),ca=distance(c,a)
    const longest=Math.max(ab,bc,ca)
    if(longest<=size || !splits) {
      extra.push(...a,...b,...c)
      return
    }
    splits--
    if(longest===bc) [a,b,c]=[b,c,a]
    else if(longest===ca) [a,b,c]=[c,a,b]
    const mid=midpoint(a,b)
    triangle(a,mid,c)
    triangle(mid,b,c)
  }
  for(let i=0;i<p.length;i+=9) triangle(p.subarray(i,i+3),p.subarray(i+3,i+6),p.subarray(i+6,i+9))
  if(extra.length===p.length) return mesh
  return {positions:Float32Array.from(extra),indices:Uint32Array.from({length:extra.length/3},(_,i)=>i),flat:true}
}

function voxelMesh({ nx, ny, nz, active, pitch }) {
  const p = [],
    f = [],
    faces = [],
    steps = [1, nx, nx * ny],
    dims = [nx, ny, nz]
  for (let i = 0; i < active.length; i++)
    if (active[i]) {
      const v = [i % nx, Math.floor(i / nx) % ny, Math.floor(i / nx / ny)]
      for (let d = 0; d < 3; d++)
        for (const s of [-1, 1]) {
          const j = i + s * steps[d]
          if (v[d] + s >= 0 && v[d] + s < dims[d] && active[j]) continue
          faces.push(6 * i + 2 * d + Number(s > 0))
          const a = (d + 1) % 3,
            b = (d + 2) % 3,
            k = p.length / 3
          for (let l = 0; l < 4; l++) {
            const pt = v.slice()
            pt[d] += s > 0 ? 1 : 0
            pt[a] += l & 1
            pt[b] += l >> 1
            p.push(...pt.map((x) => x * pitch))
          }
          if (s > 0) f.push(k, k + 1, k + 2, k + 2, k + 1, k + 3)
          else f.push(k, k + 2, k + 1, k + 2, k + 3, k + 1)
        }
    }
  return { positions: new Float32Array(p), indices: new Uint32Array(f), voxels: true, faces }
}

function vertexNormals({ positions: p, indices: f, voxels, flat, transient }) {
  let normals = new Float32Array(p.length)
  for (let i = 0; i < f.length; i += 3) {
    const a = f[i] * 3,
      b = f[i + 1] * 3,
      c = f[i + 2] * 3
    for (let j = 0; j < 3; j++) {
      const k = (j + 1) % 3,
        l = (j + 2) % 3
      const n =
        (p[b + k] - p[a + k]) * (p[c + l] - p[a + l]) - (p[b + l] - p[a + l]) * (p[c + k] - p[a + k])
      normals[a + j] += n
      normals[b + j] += n
      normals[c + j] += n
    }
  }
  // Area-weighted neighboring normals remove triangulation seams in the lighting.
  for (let pass = 0; !voxels && !flat && pass < (transient ? 1 : 3); pass++) {
    const smooth = new Float32Array(normals.length)
    for (let i = 0; i < f.length; i += 3) {
      const a = f[i] * 3,
        b = f[i + 1] * 3,
        c = f[i + 2] * 3
      for (let d = 0; d < 3; d++) {
        const sum = normals[a + d] + normals[b + d] + normals[c + d]
        smooth[a + d] += sum
        smooth[b + d] += sum
        smooth[c + d] += sum
      }
    }
    normals = smooth
  }
  for (let i = 0; i < p.length; i += 3) {
    const len = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1
    for (let d = 0; d < 3; d++) normals[i + d] /= len
  }
  return normals
}

function fieldLimit(field, active) {
  if (!field) return 0
  const values = field.filter((_, i) => active[i]).sort()
  return values[Math.floor(values.length * 0.995)] || values.at(-1)
}

function fieldColors({ nx, ny, nz, pitch }, p, values, max, fill) {
  const colors = new Float32Array(p.length)
  const ramp = [
    [40, 72, 147],
    [40, 170, 220],
    [79, 216, 178],
    [230, 240, 79],
    [255, 144, 56],
    [240, 63, 48],
  ]
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i] / pitch - 0.5,
      y = p[i + 1] / pitch - 0.5,
      z = p[i + 2] / pitch - 0.5
    const a = Math.floor(x),
      b = Math.floor(y),
      c = Math.floor(z)
    let sum = 0, weight = 0
    for (let k = 0; k < 8; k++) {
      const u = a + (k & 1),
        v = b + ((k >> 1) & 1),
        w = c + (k >> 2)
      const index = clamp(u, 0, nx - 1) + nx * (clamp(v, 0, ny - 1) + ny * clamp(w, 0, nz - 1))
      const wgt = (1 - Math.abs(x - u)) * (1 - Math.abs(y - v)) * (1 - Math.abs(z - w))
        * (fill ? fill[index] : 1)
      sum += values[index] * wgt
      weight += wgt
    }
    if (!weight) {
      colors.set([157,166,166],i)
      continue
    }
    const t = 4.999 * Math.pow(clamp(sum / weight / max, 0, 1), 0.36),
      j = Math.floor(t)
    for (let d = 0; d < 3; d++) colors[i + d] = ramp[j][d] + (t - j) * (ramp[j + 1][d] - ramp[j][d])
  }
  return colors
}

function orbitMesh(mesh, normals, colors, pitch) {
  const { positions, indices } = mesh
  if (mesh.voxels || mesh.transient || indices.length < 60000) return { mesh, normals, colors }
  const bins = new Map(), ids = new Uint32Array(positions.length / 3)
  const points = new Float32Array(positions.length), light = new Float32Array(positions.length)
  const tint = colors && new Float32Array(positions.length)
  const counts = new Uint32Array(ids.length)
  const bin = v => Math.round(2 * v / pitch)
  for (let i = 0; i < positions.length; i += 3) {
    const key = bin(positions[i]) + 256 * bin(positions[i + 1]) + 65536 * bin(positions[i + 2])
    if (!bins.has(key)) bins.set(key, bins.size)
    const id = bins.get(key)
    ids[i / 3] = id
    counts[id]++
    for (let k = 0; k < 3; k++) {
      points[3 * id + k] += positions[i + k]
      light[3 * id + k] += normals[i + k]
      if (tint) tint[3 * id + k] += colors[i + k]
    }
  }
  const n = bins.size * 3
  for (let i = 0; i < n; i += 3) {
    const length = Math.hypot(light[i], light[i + 1], light[i + 2]) || 1
    for (let k = i; k < i + 3; k++) {
      points[k] /= counts[i / 3]
      light[k] /= length
      if (tint) tint[k] /= counts[i / 3]
    }
  }
  const faces = new Uint32Array(indices.length)
  const marks = mesh.marks && new Uint8Array(indices.length / 3)
  let end = 0
  for (let i = 0; i < indices.length; i += 3) {
    const a = ids[indices[i]], b = ids[indices[i + 1]], c = ids[indices[i + 2]]
    if (a === b || b === c || a === c) continue
    if (marks) marks[end / 3] = mesh.marks[i / 3]
    faces[end++] = a
    faces[end++] = b
    faces[end++] = c
  }
  return {
    mesh: { positions: points.subarray(0, n), indices: faces.subarray(0, end), marks },
    normals: light,
    colors: tint,
  }
}

const printTints = [null, [250, 130, 45], [56, 159, 202], [213, 66, 130], [196, 48, 32]]

function renderSolid(mesh, normals, colors, project, basis, w, h, fast, scratch, hit) {
  const { positions: p, indices: f } = mesh
  if (!scratch.verts || scratch.verts.length < p.length) {
    scratch.verts = new Float32Array(p.length)
    scratch.lit = new Float32Array(p.length)
  }
  const { verts, lit } = scratch
  for (let i = 0; i < p.length; i += 3) {
    const q = project(p[i], p[i + 1], p[i + 2])
    verts[i] = q[0]
    verts[i + 1] = q[1]
    verts[i + 2] = q[2]
    const nx = normals[i],
      ny = normals[i + 1],
      nz = normals[i + 2]
    const x = nx * basis[0] + ny * basis[1]
    const y = nx * basis[2] + ny * basis[3] + nz * basis[4]
    const z = nx * basis[5] + ny * basis[6] + nz * basis[7]
    const key = Math.max(0, -x * 0.42 - y * 0.76 + z * 0.48)
    const rim = Math.max(0, x * 0.7 - y * 0.5 - z * 0.5)
    const spec = Math.max(0, -x * 0.21 - y * 0.47 + z * 0.858)
    const cube = spec * spec * spec, sixth = cube * cube
    const gleam = sixth * sixth * sixth
    const tone = 66 + 139 * key + 25 * z + 67 * rim + 37 * gleam
    if (colors) {
      for (let d = 0; d < 3; d++) lit[i + d] = colors[i + d] * (0.54 + tone / 450)
    } else {
      const light = 0.73 * key + 0.4 * rim + 0.1 * z + 0.27 * gleam
      const bounce = Math.max(0, x * 0.75 + y * 0.55 - z * 0.25)
      lit[i] = 12 + 211 * light + 88 * bounce
      lit[i + 1] = 35 + 205 * light + 56 * bounce
      lit[i + 2] = 56 + 191 * light + 29 * bounce
    }
  }
  if (scratch.image?.width !== w || scratch.image.height !== h) {
    scratch.image = new ImageData(w, h)
    scratch.depth = new Float32Array(w * h)
  } else scratch.image.data.fill(0)
  const { image, depth } = scratch, rgba = image.data
  depth.fill(-Infinity)
  for (let i = 0; i < f.length; i += 3) {
    const a = f[i] * 3,
      b = f[i + 1] * 3,
      c = f[i + 2] * 3
    const x = verts[a],
      y = verts[a + 1],
      bx = verts[b] - x,
      by = verts[b + 1] - y,
      cx = verts[c] - x,
      cy = verts[c + 1] - y
    const det = bx * cy - by * cx
    if (det >= -1e-8) continue
    const inv = 1 / det
    const tint = mesh.marks && printTints[mesh.marks[i / 3]]
    const x0 = Math.max(0, Math.ceil(Math.min(x, x + bx, x + cx))),
      x1 = Math.min(w - 1, Math.floor(Math.max(x, x + bx, x + cx)))
    const y0 = Math.max(0, Math.ceil(Math.min(y, y + by, y + cy))),
      y1 = Math.min(h - 1, Math.floor(Math.max(y, y + by, y + cy)))
    for (let v = y0; v <= y1; v++)
      for (let u = x0; u <= x1; u++) {
        const j = ((u - x) * cy - (v - y) * cx) * inv,
          k = ((v - y) * bx - (u - x) * by) * inv,
          l = 1 - j - k
        if (j < -0.000001 || k < -0.000001 || l < -0.000001) continue
        const index = u + v * w,
          z = l * verts[a + 2] + j * verts[b + 2] + k * verts[c + 2]
        if (z < depth[index]) continue
        depth[index] = z
        if (hit) hit[index] = mesh.faces[Math.floor(i / 6)] + 1
        if (tint) {
          const light = 0.68 + (lit[a + 1] * l + lit[b + 1] * j + lit[c + 1] * k) / 430
          for (let d = 0; d < 3; d++) rgba[4 * index + d] = tint[d] * light
        } else {
          for (let d = 0; d < 3; d++) rgba[4 * index + d] = lit[a + d] * l + lit[b + d] * j + lit[c + d] * k
        }
        rgba[index * 4 + 3] = 255
      }
  }
  if (!fast && !mesh.voxels) {
    const samples = []
    for (let j = 0; j < 24; j++) {
      const r = ((1 + j * j * 0.082) * h) / 580
      samples.push([Math.round(Math.cos(j * 2.4) * r) + w * Math.round(Math.sin(j * 2.4) * r), r])
    }
    for (let i = 0; i < depth.length; i++)
      if (depth[i] > -Infinity) {
        let occlusion = 0
        for (let k = 0; k < samples.length; k++) {
          const offset = samples[k][0],
            dist = samples[k][1]
          const dz = depth[i + offset] - depth[i]
          if (dz > dist * 0.6)
            occlusion += Math.min(1, (dz / dist - 0.6) * 0.8) * Math.max(0, 1 - dz / (h * 0.22))
        }
        for (let d = 0; d < 3; d++) rgba[4 * i + d] *= 1 - occlusion * 0.031
      }
  }
  return image
}

class Viewer {
  bindVectors(vectors) {
    this.vectors = vectors
    vectors.onpointerdown = e => {
      const target = e.target.closest('[data-force]')
      if (!target || !e.isPrimary || e.button !== 0 || this.drag || vectors.hasAttribute('inert')) return
      const index = +target.dataset.force
      const vector = this.m.loads[index].vector
      vectors.setPointerCapture(e.pointerId)
      this.drag = { id:e.pointerId, index, start:vector, vector, x:e.clientX, y:e.clientY, scale:+target.dataset.scale }
      this.selectForce(index)
    }
    vectors.onpointermove = e => {
      const { drag, basis } = this
      if (drag?.id !== e.pointerId) return
      const dx = drag.x-e.clientX, dy = drag.y-e.clientY
      if (!drag.moved && Math.hypot(dx,dy) < 3) return
      drag.moved = true
      drag.vector = drag.start.map((n,i) => {
        const delta = (dx*(i === 2 ? 0 : basis[i]) + dy*basis[2+i])/drag.scale
        return +((n+delta).toPrecision(5))
      })
      this.arrows()
    }
    vectors.onpointerup = e => {
      const { drag } = this
      if (drag?.id !== e.pointerId) return
      this.drag = null
      const magnitude = Math.hypot(...drag.vector)
      if (drag.moved && magnitude >= .01 && magnitude <= 1e8) this.setVector(drag.vector)
      else this.arrows()
    }
    vectors.onlostpointercapture = () => {
      if (!this.drag) return
      this.drag = null
      this.arrows()
    }
  }
  constructor(canvas, reference, vectors) {
    this.reference = reference
    this.canvas = canvas
    if (vectors) this.bindVectors(vectors)
    this.buffer = document.createElement('canvas')
    this.scratch = {}
    this.surfaces = new WeakMap()
    this.overlays = !!vectors
    this.reset()
    let held
    canvas.onpointerdown = (e) => {
      if (!e.isPrimary || e.button !== 0) return
      const brush = this.tool === 'paint' || this.tool === 'erase'
      const dab = (brush || this.tool === 'add' || this.tool === 'cells') && !e.shiftKey && this.pick(e)
      held = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, dab }
      canvas.setPointerCapture(e.pointerId)
      if (dab) {
        this.stroke = this.beginStroke()
        this.brushAt(e)
      }
    }
    canvas.onpointermove = (e) => {
      if (!held) {
        if (this.tool && e.pointerType !== 'touch') {
          if (this.tool === 'paint' || this.tool === 'erase') this.brushAt(e)
          else this.hover(this.pick(e))
        }
        return
      }
      if (e.pointerId !== held.id) return
      const dx = e.clientX - held.x, dy = e.clientY - held.y
      if (held.dab) {
        if (Math.hypot(dx,dy) >= 4) held.moved = true
        if (this.stroke) this.brushAt(e)
        return
      }
      if (!held.moved && Math.hypot(dx, dy) < 4) return
      held.moved = true
      this.yaw -= dx * 0.008
      this.el = clamp(this.el + dy * 0.008, -1.56, 1.56)
      held.x = e.clientX
      held.y = e.clientY
      this.draw(true)
    }
    canvas.onpointerleave = () => {
      this.hover(null)
      this.brushAt?.(null)
    }
    canvas.onpointerup = (e) => {
      if (held?.id !== e.pointerId || !this.tool) return
      if (held.dab) {
        if (!this.stroke) return
        this.brushAt(e)
        const stroke = this.stroke
        this.stroke = null
        this.brushAt(null)
        if (this.tool === 'add' && !held.moved) this.place(held.dab)
        else if (stroke.changed) this.commitStroke(stroke)
        return
      }
      if (held.moved || this.tool === 'paint' || this.tool === 'erase' || this.tool === 'cells') return
      const point = this.pick(e)
      if (point) this.place(point)
    }
    canvas.onlostpointercapture = (e) => {
      if (held?.id !== e.pointerId) return
      if (this.stroke) {
        this.stroke = null
        this.brushAt(null)
        this.showPatch(null)
        this.draw()
      } else if (held.moved && !held.dab) this.draw()
      held = null
    }
    canvas.onwheel = (e) => {
      e.preventDefault()
      if (!held) this.zoomBy(Math.exp(-e.deltaY * 0.001))
    }
    canvas.ondblclick = () => { if (!this.tool) this.reset() }
    new ResizeObserver(() => this.draw()).observe(canvas)
  }
  faceCode(e) {
    if (!this.hit) return -1
    const rect = this.canvas.getBoundingClientRect()
    const { width, height } = this.canvas
    const x = Math.round((e.clientX - rect.left) * width / rect.width)
    const y = Math.round((e.clientY - rect.top) * height / rect.height)
    if (x < 0 || x >= width || y < 0 || y >= height) return -1
    return this.hit[x + y * width] - 1
  }
  pick(e) {
    const code = this.faceCode(e)
    if (code < 0) return null
    const cell = faceCell(code, paintDimensions(this.m))
    return { cell, face: (code % 2 ? '+' : '-') + 'XYZ'[Math.floor(code % 6 / 2)] }
  }
  hover(point) {
    if (samePoint(point, this.hovered)) return
    this.hovered = point
    this.showPatch(point)
  }
  arrows() {
    if (!this.vectors) return
    if (!this.basis || !this.mesh || !this.overlays || this.playback || this.focused) {
      this.vectors.replaceChildren()
      return
    }
    const { m, basis, canvas, drag } = this
    const w = canvas.clientWidth, h = canvas.clientHeight
    const labels = []
    const arrow = (center, vector, index) => {
      const [x,y] = this.project(...center.map(v => v*m.pitch))
      const force = Math.hypot(...vector)
      if (!force || !Number.isFinite(force)) return ''
      const scale = drag?.index === index ? drag.scale : Math.min(80,h*.135)*clamp(Math.sqrt(force/200),.55,1.6)/force
      const dx = scale*(vector[0]*basis[0] + vector[1]*basis[1])
      const dy = scale*(vector[0]*basis[2] + vector[1]*basis[3] + vector[2]*basis[4])
      const length = Math.hypot(dx,dy)
      const top = this.paintTops?.[index]
      const text = (index === -1 ? 'Side' : 'F'+(index+1)) + '  ' + (+force.toPrecision(4)) + ' N' +
        (top===Infinity ? ' · back' : '')
      const width = text.length*6.7 + 38
      const rightInset = innerWidth>860 ? 74 : 5
      const tx = clamp(x+(x<w/2?-24:24),width/2+5,w-width/2-rightInset)
      const above = Math.min(y-44,(top ?? Infinity)-25)
      let ty = clamp(above<60 ? y+44 : above,18,h-18)
      for (const label of labels) if (Math.abs(label.x-tx)<width && Math.abs(label.y-ty)<30)
        ty = clamp(label.y+(ty>h/2?-32:32),18,h-18)
      labels.push({x:tx,y:ty})
      const color = index === -1 ? '#815226' : loadColor(index)
      const left = tx-width/2, iconX = left+14
      const direction = length < 3
        ? vector[0]*basis[5]+vector[1]*basis[6]+vector[2]*basis[7] > 0 ? 'M0 -1V1' : 'M-3 -3L3 3M3 -3L-3 3'
        : 'M-5 0H5M1 -4L5 0 1 4'
      return '<g '+(index===-1?'':'data-force="'+index+'" data-scale="'+scale+'"')+'>' +
        '<path d="M'+x+' '+y+'L'+tx+' '+ty+'" stroke="#334862" stroke-width="1.4" pointer-events="none"/>'+
        '<circle cx="'+x+'" cy="'+y+'" r="5" fill="'+color+'" stroke="white" stroke-width="2"/>'+
        '<rect x="'+left+'" y="'+(ty-13)+'" width="'+width+'" height="26" rx="7" fill="#16253c" stroke="white"/>'+
        '<circle cx="'+iconX+'" cy="'+ty+'" r="9" fill="'+color+'"/>'+
        '<path transform="translate('+iconX+' '+ty+') rotate('+Math.atan2(dy,dx)*180/Math.PI+')" d="'+direction+
          '" stroke="white" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" fill="none" pointer-events="none"/>'+
        '<text x="'+(left+28)+'" y="'+(ty+4)+'" fill="white">'+text+'</text></g>'
    }
    const items = m.loads.map((load,i) => load.count && !(this.stroke?.changed && this.stroke.index===i) ?
      arrow(load.center, drag?.index === i ? drag.vector : load.vector, i) : '')
    if (this.c.secondary && m.loads[0].count) {
      const side = [0,0,0]
      side[m.side] = this.c.secondary*m.loads[0].magnitude
      items.push(arrow(m.loads[0].center,side,-1))
    }
    this.vectors.innerHTML = items.join('')
  }
  reset(yaw = 0.53, el = 0.32) {
    this.yaw = yaw
    this.el = el
    this.zoom = 1
    this.draw()
  }
  zoomBy(n) {
    this.zoom = clamp(this.zoom * n, 0.48, 4)
    this.draw(true)
    clearTimeout(this.t)
    this.t = setTimeout(() => this.draw(), 115)
  }
  surface(mesh, field, limit, fill) {
    let data = this.surfaces.get(mesh)
    if (!data) {
      data = { mesh, normals: vertexNormals(mesh) }
      if (!mesh.transient) this.surfaces.set(mesh, data)
    }
    if (!field) return data
    if (data.map?.field !== field || data.map.limit !== limit) {
      const colors = fieldColors(this.m, mesh.positions, field, limit, fill)
      data.map = { mesh, normals: data.normals, field, limit, colors }
    }
    return data.map
  }
  set(m, config, mesh, map, original) {
    if (this.mesh !== mesh) this.hit = null
    this.paintTops = null
    this.m = m
    this.c = config
    this.mesh = mesh
    this.solid = this.surface(mesh, map?.after, map?.limit, map?.fill)
    this.original = original && this.surface(original, map?.before, map?.limit, map?.beforeFill === undefined ? m.active : map.beforeFill)
    this.draw(!!mesh.transient)
  }
  draw(fast = false) {
    this.hover(null)
    cancelAnimationFrame(this.frame)
    this.frame = requestAnimationFrame(() => {
      if (!this.mesh) return
      this.paint(this.canvas, this.solid, fast)
      if (this.original) this.paint(this.reference, this.original, fast)
    })
  }
  paint(canvas, surface, fast) {
    const { buffer, m, c, scratch } = this
    const W = canvas.clientWidth,
      H = canvas.clientHeight
    if (!W || !H) return
    if (fast && !surface.preview) surface.preview = orbitMesh(surface.mesh, surface.normals, surface.colors, m.pitch)
    const { mesh, normals, colors } = fast ? surface.preview : surface
    const ratio = fast
      ? Math.min(0.72, Math.sqrt(520000 / (W * H)))
      : Math.min(2, Math.max(1.5, devicePixelRatio), Math.sqrt(3100000 / (W * H)))
    const w = Math.round(W * ratio), h = Math.round(H * ratio)
    if (canvas.width !== w) canvas.width = w
    if (canvas.height !== h) canvas.height = h
    const ctx = canvas.getContext('2d')
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, w, h)
    const dims = [m.nx, m.ny, m.nz].map((v) => v * m.pitch)
    const [sx, sy, sz] = dims
    const co = Math.cos(this.yaw),
      si = Math.sin(this.yaw),
      s = Math.sin(this.el),
      t = Math.cos(this.el)
    const basis = [co, si, si * s, -co * s, -t, si * t, -co * t, s]
    const baseScale = Math.min(
      (0.77 * W) / (0.86 * sx + 0.51 * sy),
      (0.675 * H) / (0.95 * sz + 0.16 * sx + 0.27 * sy),
      (0.92 * W) / Math.max(...dims)
    )
    const centerY = H * 0.5 + (W < 600 && !mesh.marks ? 28 : 9)
    if (this.fitPending) {
      const width = Math.abs(co) * sx + Math.abs(si) * sy
      const height = Math.abs(si * s) * sx + Math.abs(co * s) * sy + Math.abs(t) * sz
      const fit = mesh.marks ? 1.72 : 1.5
      this.zoom = Math.min(0.8 * W / width, fit * (H - centerY) / height) / baseScale
      this.fitPending = false
    }
    const scale = this.zoom * baseScale
    const project = (x, y, z) => {
      x -= sx / 2
      y -= sy / 2
      z -= sz / 2
      const r = ratio * scale
      return [
        w * 0.5 + (x * co + y * si) * r,
        centerY * ratio + (x * basis[2] + y * basis[3] - z * t) * r,
        (x * basis[5] + y * basis[6] + z * s) * r,
      ]
    }
    const at = (x, y, z) => project(x, y, z).map((a) => a / ratio)
    ctx.scale(ratio, ratio)
    function line(a, b, color, width = 1) {
      ctx.strokeStyle = color
      ctx.lineWidth = width
      ctx.beginPath()
      ctx.moveTo(a[0], a[1])
      ctx.lineTo(b[0], b[1])
      ctx.stroke()
    }
    const grid = 10 ** Math.floor(Math.log10(Math.max(...dims) / 8))
    const step = grid * scale < 15 ? grid * 5 : grid
    const radius = Math.min(90, Math.ceil((W + H) / (scale * step)))
    const gradient = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H) * 0.59)
    gradient.addColorStop(0, '#567d9f29')
    gradient.addColorStop(1, '#627fa800')
    for (let i = -radius; i <= radius; i++) {
      const k = i * step,
        R = radius * step
      line(at(k, -R, 0), at(k, R, 0), gradient, i % 5 ? 0.58 : 1.04)
      line(at(-R, k, 0), at(R, k, 0), gradient, i % 5 ? 0.58 : 1.04)
    }
    ctx.save()
    const ctr = at(sx / 2, sy / 2, 0)
    ctx.translate(ctr[0], ctr[1])
    ctx.transform(co, si * s, si, -co * s, 0, 0)
    ctx.scale(sx * scale * 0.8, sy * scale * 1.15)
    const shadow = ctx.createRadialGradient(0, 0, 0.12, 0, 0, 1)
    shadow.addColorStop(0, '#162e4954')
    shadow.addColorStop(1, '#263a5c00')
    ctx.fillStyle = shadow
    ctx.fillRect(-1, -1, 2, 2)
    ctx.restore()
    if (this.overlays && !this.playback && !this.focused) {
      ctx.setLineDash([4, 5])
      for (let corner = 0; corner < 8; corner++)
        for (let d = 0; d < 3; d++)
          if (!((corner >> d) & 1)) {
            const a = dims.map((v, k) => v * ((corner >> k) & 1)),
              b = a.slice()
            b[d] = dims[d]
            line(at(...a), at(...b), '#637d9a75', 0.9)
          }
      ctx.setLineDash([])
    }
    const stillDomain = mesh.faces && canvas === this.canvas && !fast
    const camera = [W, H, w, h, this.yaw, this.el, this.zoom, this.tool==='cells']
    const reuse = stillDomain && this.lastDomain === mesh && (!this.tool || this.hit) &&
      camera.every((n, i) => n === this.lastCamera[i])
    if (canvas === this.canvas) this.project = at
    if (!reuse) {
      if (buffer.width !== w) buffer.width = w
      if (buffer.height !== h) buffer.height = h
      this.lastDomain = stillDomain ? mesh : null
      this.lastCamera = camera
      this.hit = this.tool && mesh.faces
        ? this.hit?.length === w * h ? this.hit.fill(0) : new Uint32Array(w * h)
        : null
      const image = renderSolid(mesh, normals, colors, project, basis, w, h, fast, scratch, this.hit)
      if (this.tool==='cells' && this.hit && !fast) traceCells(image,this.hit)
      buffer.getContext('2d').putImageData(image,0,0)
    }
    ctx.drawImage(buffer, 0, 0, W, H)
    if (this.overlays && !this.playback && !this.focused) {
      const tops = paintContacts(ctx, this, at, basis, scale, colors)
      if (canvas === this.canvas) this.paintTops = tops
      for (const [index, point] of (c.points?.supports || []).entries()) {
        const [x, y] = at(...pointCenter(point, m.pitch))
        ctx.beginPath()
        ctx.arc(x, y, 9, 0, 2 * Math.PI)
        ctx.fillStyle = '#1263cf'
        ctx.fill()
        ctx.strokeStyle = '#fff'
        ctx.lineWidth = 1.5
        ctx.stroke()
        ctx.fillStyle = 'white'
        ctx.textAlign = 'center'
        ctx.font = '600 11px "IBM Plex Sans", sans-serif'
        ctx.fillText(index + 1, x, y + 4)
      }
    }
    if (canvas === this.canvas) {
      this.cellScale = scale * m.pitch
      this.basis = basis
      this.arrows()
    }
    ctx.font = '700 10px "IBM Plex Sans", sans-serif'
    ctx.textAlign = 'center'
    if (this.playback && W < 630) return
    const compact = W < 540 && this.vectors
    const inset = W < 540 || H < 300
    const axisX = inset ? 34 : 53, axisY = H - (compact ? 82 : inset ? 33 : 54)
    const arm = inset ? 16 : 26, label = arm + 9
    for (const d of [0, 1, 2]) {
      const x = d === 2 ? 0 : basis[d],
        y = basis[d + 2],
        color = ['#ce4447', '#218450', '#2767d0'][d]
      line([axisX, axisY], [axisX + x * arm, axisY + y * arm], color, 1.8)
      ctx.fillStyle = color
      ctx.fillText('XYZ'[d], axisX + x * label, axisY + 4 + y * label)
    }
  }
}
