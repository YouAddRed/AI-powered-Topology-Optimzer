'use strict'

// A key identifies one exposed face. Two unsigned words store its 8 × 8 coverage samples.
function paintDimensions({nx,ny,nz}) { return [nx,ny,nz] }

function regridPoint(point, grid, label) {
  if (!point.anchorMM) return point
  const cell = nearestPointCell(point, grid)
  if (!cell) throw Error('This grid has no nearby ' + point.face + ' face for ' + label +
    '. Restore the previous grid or try a finer resolution.')
  return {...point, cell}
}

function nearestPointCell(point, grid) {
  const dims = paintDimensions(grid), d = axisOf(point.face)
  const high = Number(point.face[0] === '+'), sign = high ? 1 : -1
  const step = [1,grid.nx,grid.nx*grid.ny][d]
  const target = point.anchorMM.map((mm,k) => mm/grid.pitch - (k===d ? high : .5))
  const normal = point.sourceHit?.normal
  const reach = (normal ? 1 : (point.anchorPitchMM/grid.pitch + 1)/2) + 1e-9
  const min = target.map(v => Math.max(0,Math.ceil(v-reach)))
  const max = target.map((v,k) => Math.min(dims[k]-1,Math.floor(v+reach)))
  let cell, best = Infinity
  for (let z=min[2]; z<=max[2]; z++) for (let y=min[1]; y<=max[1]; y++) for (let x=min[0]; x<=max[0]; x++) {
    const i = x+grid.nx*(y+grid.ny*z)
    if (!grid.active[i]) continue
    const pos = [x,y,z], next = pos[d]+sign
    if (next>=0 && next<dims[d] && grid.active[i+sign*step]) continue
    if (normal) {
      const distanceToWall = normal.reduce((sum,n,k)=>sum+n*(pos[k]-target[k]),0)
      if (Math.abs(distanceToWall) > Math.abs(normal[d])/2 + 1e-9) continue
    }
    const distance = (x-target[0])**2 + (y-target[1])**2 + (z-target[2])**2
    if (distance < best) { best = distance; cell = pos }
  }
  return cell
}

function faceCell(code, [nx,ny]) {
  const i = Math.floor(code / 6)
  return [i % nx, Math.floor(i / nx) % ny, Math.floor(i / (nx*ny))]
}

function selectCellFaces(view, stroke, code) {
  if (code<0 || code===stroke.end) return false
  const {m,hit,canvas,project}=view, dims=paintDimensions(m)
  const start=stroke.anchor ??= code, side=start%6, d=side>>1
  const p=faceCell(start,dims), q=faceCell(code,dims)
  if (code%6!==side || p[d]!==q[d]) return false
  stroke.end=code
  const remove=stroke.initial.has(start)
  const masks=stroke.masks=new Map(stroke.initial)
  const a=(d+1)%3,b=(d+2)%3, pos=p.slice()
  const {width,height,clientWidth,clientHeight}=canvas
  for (let u=Math.min(p[a],q[a]);u<=Math.max(p[a],q[a]);u++) {
    for (let v=Math.min(p[b],q[b]);v<=Math.max(p[b],q[b]);v++) {
      pos[a]=u
      pos[b]=v
      const face=6*(pos[0]+m.nx*(pos[1]+m.ny*pos[2]))+side
      if (face!==start && face!==code) {
        const [x,y]=project(...pos.map((n,k)=>(n+(k===d ? side%2 : .5))*m.pitch))
        const i=Math.round(x*width/clientWidth), j=Math.round(y*height/clientHeight)
        if (i<0 || i>=width || j<0 || j>=height || hit[i+width*j]!==face+1) continue
      }
      if (remove) masks.delete(face)
      else masks.set(face,[face,0xffffffff,0xffffffff])
    }
  }
  stroke.changed=true
  stroke.samples=64*masks.size
  return true
}

function traceCells(image, hit) {
  const {data,width}=image
  for(let i=width;i<hit.length;i++) {
    if(!hit[i] || (hit[i]===hit[i-1] && hit[i]===hit[i-width])) continue
    for(let k=4*i;k<4*i+3;k++) data[k]*=.62
  }
}

function markSample(masks, code, t, erase) {
  const item = masks.get(code) || [code, 0, 0]
  const k = t < 32 ? 1 : 2
  const bit = 1 << (t % 32)
  if (!!(item[k] & bit) === !erase) return 0
  item[k] = (erase ? item[k] & ~bit : item[k] | bit) >>> 0
  if (item[1] || item[2]) masks.set(code, item)
  else masks.delete(code)
  return erase ? -1 : 1
}

// Project one eighth of a cell using the same camera as the picking buffer.
function sampleAxes(basis, cellScale) {
  const s = cellScale/8
  return [[basis[0]*s, basis[2]*s], [basis[1]*s, basis[3]*s], [0, basis[4]*s]]
}

// Scan the swept circle, including the space between sparse pointer events.
// The depth buffer selects the front face. Area comes from samples on that face.
function brushSegment(view, stroke, x, y) {
  const { canvas, hit, m } = view
  const { masks, radius, erase } = stroke
  if (x===stroke.x && y===stroke.y) return 0
  const x0 = stroke.x ?? x, y0 = stroke.y ?? y
  stroke.x = x
  stroke.y = y
  const dx = x-x0, dy = y-y0
  const length2 = dx*dx + dy*dy
  const rx = canvas.width / canvas.clientWidth, ry = canvas.height / canvas.clientHeight
  const codes = new Set()
  const steps = Math.max(1, Math.ceil(Math.sqrt(length2)/radius))
  const r = radius + Math.sqrt(length2)/(2*steps)
  for (let k=0; k<steps; k++) {
    const cx = x0 + dx*(k+.5)/steps, cy = y0 + dy*(k+.5)/steps
    const left = Math.max(0, Math.floor((cx-r)*rx)), right = Math.min(canvas.width-1, Math.ceil((cx+r)*rx))
    const top = Math.max(0, Math.floor((cy-r)*ry)), bottom = Math.min(canvas.height-1, Math.ceil((cy+r)*ry))
    for (let j=top; j<=bottom; j++) {
      const row = j*canvas.width
      for (let i=left; i<=right; i++) if (hit[row+i]) codes.add(hit[row+i]-1)
    }
  }
  let delta = 0
  const dims = paintDimensions(m)
  const axes = sampleAxes(view.basis, view.cellScale)
  for (const code of codes) {
    if (erase && !masks.has(code)) continue
    const d = Math.floor(code%6/2), a = (d+1)%3, b = (d+2)%3
    const pos = faceCell(code,dims)
    pos[d] += code%2
    const [px,py] = view.project(...pos.map(v=>v*m.pitch))
    const [sx,sy] = axes[a], [tx,ty] = axes[b]
    for (let j=0; j<8; j++) for (let i=0; i<8; i++) {
      const u = px + (i+.5)*sx + (j+.5)*tx, v = py + (i+.5)*sy + (j+.5)*ty
      const t = length2 ? clamp(((u-x0)*dx+(v-y0)*dy)/length2,0,1) : 0
      if ((u-x0-dx*t)**2+(v-y0-dy*t)**2 > radius*radius) continue
      const ix = Math.round(u*rx), iy = Math.round(v*ry)
      if (ix<0 || ix>=canvas.width || iy<0 || iy>=canvas.height) continue
      const visible = hit[iy*canvas.width+ix]-1
      // Rounding to a pixel can land in a neighboring cell on the same plane.
      if (visible !== code && (visible%6 !== code%6 || faceCell(visible,dims)[d]+code%2 !== pos[d])) continue
      delta += markSample(masks,code,j*8+i,erase)
    }
  }
  stroke.samples += delta
  if (delta) stroke.changed = true
  return delta
}

// Keep the source footprint for reversible resolution changes. Resample it into
// the new grid, never transferring a mark across a gap to a remote wall.
function regridLoad(load, grid) {
  if (!load.paint) return load
  const from = load.paintGrid, to = paintDimensions(grid)
  if (from.every((n,k)=>n===to[k])) return load
  const masks = new Map(), stride = [1,to[0],to[0]*to[1]]
  const scale = to.map((n,k)=>load.paintPitchMM ? load.paintPitchMM/grid.pitch : n/from[k])
  const mapped = {...load, paintGrid:to, paintPitchMM:load.cellFaces ? undefined : grid.pitch, paint:[]}
  for (const [code,lo,hi] of load.paint) {
    const d = Math.floor(code%6/2), high = code%2, sign = high ? 1 : -1
    const a = (d+1)%3, b = (d+2)%3
    const cell = faceCell(code,from)
    const plane = cell[d]+high===from[d] ? to[d] : (cell[d]+high)*scale[d]
    const min = Math.max(0,Math.ceil(plane-high-1)), max = Math.min(to[d]-1,Math.floor(plane-high+1))
    for (let t=0; t<64; t++) {
      if (!((t<32?lo:hi) & (1 << (t%32)))) continue
      const u = cell[a]*8+t%8, v = cell[b]*8+Math.floor(t/8)
      const x0 = Math.ceil(u*scale[a]-.5), x1 = Math.ceil((u+1)*scale[a]-.5)
      const y0 = Math.ceil(v*scale[b]-.5), y1 = Math.ceil((v+1)*scale[b]-.5)
      if (x1>8*to[a] || y1>8*to[b]) return mapped
      for (let y=y0; y<y1; y++) for (let x=x0; x<x1; x++) {
        const start = Math.floor(x/8)*stride[a] + Math.floor(y/8)*stride[b]
        let best = -1, distance = Infinity
        for (let z=min; z<=max; z++) {
          const i = start+z*stride[d]
          if (!grid.active[i] || (z+sign>=0 && z+sign<to[d] && grid.active[i+sign*stride[d]])) continue
          const gap = Math.abs(z+high-plane)
          if (gap<distance) { best=i; distance=gap }
        }
        if (best<0) return mapped
        markSample(masks,6*best+code%6,x%8+8*(y%8),false)
      }
    }
  }
  mapped.paint = load.cellFaces ? Array.from(masks.keys(),code=>[code,0xffffffff,0xffffffff]) : Array.from(masks.values())
  return mapped
}

// Accumulate filled runs into one path per force. Shared face edges never get a stroke.
function paintContacts(ctx, view, project, basis, scale, field) {
  const {m, stroke} = view, dims = paintDimensions(m)
  const paths = m.loads.map(()=>new Path2D())
  const tops = m.loads.map(load=>load.count ? Infinity : undefined)
  const supports = new Path2D()
  const points = m.loads.map(()=>new Set())
  for (const pad of m.pads) {
    if (!pad.clamped && pad.lo===undefined) points[pad.loadIndex].add(pad.code)
  }
  const stride = [6,6*m.nx,6*m.nx*m.ny]
  const axes = sampleAxes(basis, scale*m.pitch)
  const {image,depth} = view.scratch
  const ratio = ctx.getTransform().a
  const halfDiagonal = Math.sqrt(3)*scale*m.pitch*ratio/2
  function patch(path, p, d, lo, hi, code, index) {
    const [x,y,z] = project(...p.map(n=>n*m.pitch))
    const a = (d+1)%3, b = (d+2)%3
    const [ax,ay] = axes[a], [bx,by] = axes[b]
    if (index!==undefined) {
      const facing = basis[5+d]*(code%2 ? 1 : -1)
      if (facing<=0) return
      const u = Math.round((x+4*(ax+bx))*ratio), v = Math.round((y+4*(ay+by))*ratio)
      if (u>=0 && u<image.width && v>=0 && v<image.height) {
        const centerZ = z + .5*scale*m.pitch*(basis[5+a]+basis[5+b])
        const gap = depth[u+v*image.width] - centerZ*ratio
        if (gap*facing > halfDiagonal+1) return
      }
      tops[index] = Math.min(tops[index] ?? Infinity,y+8*(Math.min(0,ay)+Math.min(0,by)))
    }
    function rect(u,v,w,h) {
      const left = x + u*ax + v*bx, top = y + u*ay + v*by
      path.moveTo(left,top)
      path.lineTo(left+w*ax,top+w*ay)
      path.lineTo(left+w*ax+h*bx,top+w*ay+h*by)
      path.lineTo(left+h*bx,top+h*by)
      path.closePath()
    }
    // Round only the outer corners of a single-click contact.
    if (lo===undefined && index!==undefined) {
      const has = (k,dir) => p[k]+dir>=0 && p[k]+dir<dims[k] && points[index].has(code+dir*stride[k])
      const l = has(a,-1), r = has(a,1), t = has(b,-1), bottom = has(b,1)
      const tile = new Path2D()
      tile.roundRect(0,0,8,8,[l||t?0:4, r||t?0:4, r||bottom?0:4, l||bottom?0:4])
      path.addPath(tile,new DOMMatrix([ax,ay,bx,by,x,y]))
      return
    }
    if (lo===undefined || (lo===0xffffffff && hi===0xffffffff)) return rect(0,0,8,8)
    for(let j=0; j<8; j++) {
      const bits = ((j<4 ? lo : hi) >>> (8*(j%4))) & 255
      for(let i=0; i<8;) {
        if (!(bits & (1<<i))) { i++; continue }
        const start = i++
        while (i<8 && bits & (1<<i)) i++
        rect(start,j,i-start,1)
      }
    }
  }
  for(const {center,d,clamped,loadIndex,lo,hi,code} of m.pads) {
    if (!clamped && stroke?.index===loadIndex && stroke.changed) continue
    const origin = center.map((n,k)=>k===d?n:n-.5)
    patch(clamped ? supports : paths[loadIndex], origin, d, lo, hi, code, loadIndex)
  }
  if (stroke?.changed) {
    const path = paths[stroke.index] ??= new Path2D()
    for(const [code,lo,hi] of stroke.masks.values()) {
      const d = Math.floor(code%6/2), pos = faceCell(code,dims)
      pos[d] += code%2
      patch(path,pos,d,lo,hi,code,stroke.index)
    }
  }
  ctx.save()
  ctx.fillStyle = field ? '#1267db26' : '#1875ed63'
  ctx.fill(supports)
  paths.forEach((path,i)=>{
    ctx.fillStyle = loadColor(i)
    ctx.globalAlpha = field ? .38 : .85
    ctx.fill(path)
  })
  ctx.restore()
  return tops
}

const forcePalette = ['#ed5818','#c32771','#7551d2','#008478','#b76a00']
const loadColor = index => forcePalette[index%forcePalette.length]
