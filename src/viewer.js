'use strict'

// Exposed cell faces for the design domain and the live density preview.
function voxelMesh({ nx, ny, nz, active, pitch }, rho, level) {
  const p = [],
    f = [],
    steps = [1, nx, nx * ny],
    dims = [nx, ny, nz]
  for (let i = 0; i < active.length; i++)
    if (active[i] && rho[i] >= level) {
      const v = [i % nx, Math.floor(i / nx) % ny, Math.floor(i / nx / ny)]
      for (let d = 0; d < 3; d++)
        for (const s of [-1, 1]) {
          const j = i + s * steps[d]
          if (v[d] + s >= 0 && v[d] + s < dims[d] && active[j] && rho[j] >= level) continue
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
  return { positions: new Float32Array(p), indices: new Uint32Array(f) }
}

function vertexNormals({ positions: p, indices: f }) {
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
  for (let pass = 0; pass < 3; pass++) {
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

function energyColors({ nx, ny, nz, pitch }, p, work) {
  const max = work.slice().sort()[Math.floor(work.length * 0.995)] || 1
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
    let sum = 0
    for (let k = 0; k < 8; k++) {
      const u = a + (k & 1),
        v = b + ((k >> 1) & 1),
        w = c + (k >> 2)
      const index = clamp(u, 0, nx - 1) + nx * (clamp(v, 0, ny - 1) + ny * clamp(w, 0, nz - 1))
      sum += work[index] * (1 - Math.abs(x - u)) * (1 - Math.abs(y - v)) * (1 - Math.abs(z - w))
    }
    const t = 4.999 * Math.pow(clamp(sum / max, 0, 1), 0.36),
      j = Math.floor(t)
    for (let d = 0; d < 3; d++) colors[i + d] = ramp[j][d] + (t - j) * (ramp[j + 1][d] - ramp[j][d])
  }
  return colors
}

// Orthographic software rasterizer. The same renderer works with GPU acceleration off.
function renderSolid(mesh, normals, colors, project, basis, w, h, fast) {
  const { positions: p, indices: f } = mesh
  const verts = new Float32Array(p.length),
    lit = new Float32Array(p.length)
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
    const gleam = Math.max(0, -x * 0.21 - y * 0.47 + z * 0.858) ** 18
    const tone = 66 + 139 * key + 25 * z + 67 * rim + 37 * gleam
    if (colors) {
      for (let d = 0; d < 3; d++) lit[i + d] = colors[i + d] * (0.54 + tone / 450)
    } else {
      const light = 0.59 * key + 0.28 * rim + 0.14 * z + 0.28 * gleam
      lit[i] = 24 + 155 * light
      lit[i + 1] = 40 + 167 * light
      lit[i + 2] = 66 + 166 * light
    }
  }
  const image = new ImageData(w, h),
    rgba = image.data,
    depth = new Float32Array(w * h).fill(-Infinity)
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
    const x0 = Math.max(0, Math.ceil(Math.min(x, x + bx, x + cx))),
      x1 = Math.min(w - 1, Math.floor(Math.max(x, x + bx, x + cx)))
    const y0 = Math.max(0, Math.ceil(Math.min(y, y + by, y + cy))),
      y1 = Math.min(h - 1, Math.floor(Math.max(y, y + by, y + cy)))
    for (let v = y0; v <= y1; v++)
      for (let u = x0; u <= x1; u++) {
        const j = ((u - x) * cy - (v - y) * cx) / det,
          k = ((v - y) * bx - (u - x) * by) / det,
          l = 1 - j - k
        if (j < -0.000001 || k < -0.000001 || l < -0.000001) continue
        const index = u + v * w,
          z = l * verts[a + 2] + j * verts[b + 2] + k * verts[c + 2]
        if (z < depth[index]) continue
        depth[index] = z
        for (let d = 0; d < 3; d++)
          rgba[4 * index + d] = lit[a + d] * l + lit[b + d] * j + lit[c + d] * k
        rgba[index * 4 + 3] = 255
      }
  }
  if (!fast) {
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
  constructor(canvas, reference) {
    this.reference = reference
    this.canvas = canvas
    this.buffer = document.createElement('canvas')
    this.overlays = true
    this.reset()
    let held
    canvas.onpointerdown = (e) => {
      held = [e.clientX, e.clientY]
      canvas.setPointerCapture(e.pointerId)
    }
    canvas.onpointermove = (e) => {
      if (!held) return
      this.yaw -= (e.clientX - held[0]) * 0.008
      this.el = clamp(this.el + (e.clientY - held[1]) * 0.008, -1.56, 1.56)
      held = [e.clientX, e.clientY]
      this.draw(true)
    }
    canvas.onlostpointercapture = () => {
      held = null
      this.draw()
    }
    canvas.onwheel = (e) => {
      e.preventDefault()
      this.zoomBy(Math.exp(-e.deltaY * 0.001))
    }
    canvas.ondblclick = () => this.reset()
    new ResizeObserver(() => this.draw()).observe(canvas)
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
  set(m, config, mesh, work, original) {
    this.original = original
    this.originalNormals = original ? vertexNormals(original) : null
    this.m = m
    this.c = config
    this.mesh = mesh
    this.normals = vertexNormals(mesh)
    this.colors = work ? energyColors(m, mesh.positions, work) : null
    this.draw()
  }
  draw(fast = false) {
    cancelAnimationFrame(this.frame)
    this.frame = requestAnimationFrame(() => {
      if (!this.mesh) return
      this.paint(this.canvas, this.mesh, this.normals, this.colors, fast)
      if (this.original) this.paint(this.reference, this.original, this.originalNormals, null, fast)
    })
  }
  paint(canvas, mesh, normals, colors, fast) {
    const { buffer, m, c } = this
    const W = canvas.clientWidth,
      H = canvas.clientHeight
    if (!W || !H) return
    const ratio = fast
      ? 0.85
      : Math.min(2, Math.max(1.5, devicePixelRatio), Math.sqrt(3100000 / (W * H)))
    const w = (canvas.width = Math.round(W * ratio)),
      h = (canvas.height = Math.round(H * ratio))
    const ctx = canvas.getContext('2d')
    const dims = [m.nx, m.ny, m.nz].map((v) => v * m.pitch)
    const [sx, sy, sz] = dims
    const co = Math.cos(this.yaw),
      si = Math.sin(this.yaw),
      s = Math.sin(this.el),
      t = Math.cos(this.el)
    const basis = [co, si, si * s, -co * s, -t, si * t, -co * t, s]
    const scale =
      this.zoom *
      Math.min(
        (0.77 * W) / (0.86 * sx + 0.51 * sy),
        (0.675 * H) / (0.95 * sz + 0.16 * sx + 0.27 * sy),
        (0.92 * W) / Math.max(...dims)
      )
    const centerY = H * 0.5 + (W < 600 ? 28 : 9)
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
    gradient.addColorStop(0, '#6386a84d')
    gradient.addColorStop(1, '#6386a800')
    for (let i = -radius; i <= radius; i++) {
      const k = i * step,
        R = radius * step
      line(at(k, -R, 0), at(k, R, 0), gradient, 0.72)
      line(at(-R, k, 0), at(R, k, 0), gradient, 0.72)
    }
    ctx.save()
    const ctr = at(sx / 2, sy / 2, 0)
    ctx.translate(ctr[0], ctr[1])
    ctx.transform(co, si * s, si, -co * s, 0, 0)
    ctx.scale(sx * scale * 0.8, sy * scale * 1.15)
    const shadow = ctx.createRadialGradient(0, 0, 0.12, 0, 0, 1)
    shadow.addColorStop(0, '#172d4b6e')
    shadow.addColorStop(1, '#172d4b00')
    ctx.fillStyle = shadow
    ctx.fillRect(-1, -1, 2, 2)
    ctx.restore()
    if (this.overlays) {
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
    buffer.width = w
    buffer.height = h
    buffer
      .getContext('2d')
      .putImageData(renderSolid(mesh, normals, colors, project, basis, w, h, fast), 0, 0)
    ctx.drawImage(buffer, 0, 0, W, H)
    if (this.overlays) {
      const load = [0, 0, 0]
      let total = 0
      for (const { center, d, clamped } of m.pads) {
        const a = (d + 1) % 3,
          b = (d + 2) % 3
        if (!clamped) {
          total++
          for (let k = 0; k < 3; k++) load[k] += center[k] * m.pitch
        }
        ctx.beginPath()
        for (let i = 0; i < 4; i++) {
          const p = center.slice()
          p[a] += i === 0 || i === 3 ? -0.5 : 0.5
          p[b] += i < 2 ? -0.5 : 0.5
          const [x, y] = at(...p.map((q) => q * m.pitch))
          if (!i) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
        ctx.closePath()
        ctx.fillStyle = clamped ? '#177cf04a' : '#ff79298a'
        ctx.fill()
        ctx.strokeStyle = clamped ? '#3396fa88' : '#ff9c4bcc'
        ctx.lineWidth = 0.65
        ctx.stroke()
      }
      const base = at(...load.map((x) => x / total))
      const arrow = (d, sign, amount) => {
        const dx = d === 2 ? 0 : basis[d],
          dy = basis[d + 2],
          len = Math.hypot(dx, dy)
        const ux = (sign * dx) / (len || 1),
          uy = (sign * dy) / (len || 1)
        const color = '#ff761c'
        const x = base[0],
          y = base[1],
          r = Math.min(78, H * 0.145)
        const tip = [x - r * ux, y - r * uy]
        if (len > 0.04) {
          line(tip, [x, y], color, 3)
          ctx.beginPath()
          ctx.moveTo(x, y)
          ctx.lineTo(x - 15 * ux + 6 * uy, y - 15 * uy - 6 * ux)
          ctx.lineTo(x - 15 * ux - 6 * uy, y - 15 * uy + 6 * ux)
          ctx.fillStyle = color
          ctx.fill()
        } else {
          ctx.beginPath()
          ctx.arc(x, y, 6, 0, Math.PI * 2)
          ctx.strokeStyle = color
          ctx.stroke()
        }
        ctx.font = '600 13px Segoe UI, sans-serif'
        ctx.textAlign = 'center'
        ctx.fillStyle = color
        const label = amount + ' N'
        const tx = clamp(tip[0] - ux * 22, 32, W - 32),
          ty = clamp(tip[1] - uy * 16 + 4, 26, H - 26)
        const width = ctx.measureText(label).width + 16
        ctx.fillStyle = '#fff3e9'
        ctx.beginPath()
        ctx.roundRect(tx - width / 2, ty - 16, width, 23, 6)
        ctx.fill()
        ctx.strokeStyle = '#ffc49e'
        ctx.lineWidth = 1
        ctx.stroke()
        ctx.fillStyle = '#ad4108'
        ctx.fillText(label, tx, ty)
      }
      arrow('XYZ'.indexOf(c.direction[1]), c.direction[0] === '+' ? 1 : -1, c.force)
      if (c.secondary) arrow(m.side, 1, +(c.force * c.secondary).toFixed(2))
    }
    ctx.font = 'bold 10px Consolas, monospace'
    ctx.textAlign = 'center'
    for (const d of [0, 1, 2]) {
      const x = d === 2 ? 0 : basis[d],
        y = basis[d + 2],
        color = ['#ce4447', '#218450', '#2767d0'][d]
      line([53, H - 54], [53 + x * 26, H - 54 + y * 26], color, 1.8)
      ctx.fillStyle = color
      ctx.fillText('XYZ'[d], 53 + x * 35, H - 50 + y * 35)
    }
  }
}
