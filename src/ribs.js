'use strict'

function parseRibGuide(text) {
  const lines=text.trim().split(/\r?\n/)
  if(/^x\s*,\s*y\s*,\s*z$/i.test(lines[0])) lines.shift()
  const rows=lines.map(line=>line.split(',').map(s=>s.trim()?Number(s):NaN))
  if(rows.length!==2 || rows.some(p=>p.length!==3 || !p.every(Number.isFinite)))
    throw Error('Use a CSV with two rows of X, Y, Z control points in millimeters.')
  return rows
}

function checkRibSettings(m,{extra=0,guide,expand=false}) {
  if(!Number.isFinite(extra) || extra<0 || extra>.25 || typeof expand!=='boolean')
    throw Error('Allow 0 to 25% extra volume for curved ribs.')
  const dims=[m.nx,m.ny,m.nz]
  if(guide && (!Array.isArray(guide) || guide.length!==2 || guide.some(p=>!Array.isArray(p) || p.length!==3 ||
    p.some((v,d)=>!Number.isFinite(v) || v<0 || v>dims[d]*m.pitch))))
    throw Error('Both guide points must lie inside the design grid in millimeters.')
}

function ribRoutes(m,patches,guide) {
  const size=[m.nx,m.ny,m.nz]
  const cell=code=>{
    const i=Math.floor(code/6)
    return [i%m.nx+.5,Math.floor(i/m.nx)%m.ny+.5,Math.floor(i/m.nx/m.ny)+.5]
  }
  const nearest=(codes,point)=>{
    let best,dist=Infinity
    for(const code of codes) {
      const p=cell(code),r=p.reduce((s,v,d)=>s+(v-point[d])**2,0)
      if(r<dist) { best=p; dist=r }
    }
    return best
  }
  const supports=patches.map((p,i)=>i).sort((a,b)=>patches[a].share-patches[b].share)
  const loads=m.loads.map((load,i)=>i).sort((a,b)=>m.loads[b].magnitude-m.loads[a].magnitude)
  const routes=[]
  function connect(index,f,bends) {
    const support=patches[index], load=m.loads[f]
    const start=nearest(support.codes,support.center)
    const end=nearest(m.pads.filter(p=>p.loadIndex===f).map(p=>p.code),load.center)
    const delta=end.map((v,d)=>v-start[d]),span=Math.hypot(...delta)
    if(!span) return
    const unit=delta.map(v=>v/span)
    function transverse(v) {
      const axial=dot(unit,v)
      return v.map((n,d)=>n-axial*unit[d])
    }
    let normal=transverse(load.vector)
    if(Math.hypot(...normal)<1e-6*load.magnitude) {
      normal=size.map((v,i)=>transverse(size.map((w,d)=>i===d?v:0)))
        .sort((a,b)=>Math.hypot(...b)-Math.hypot(...a))[0]
    }
    const length=Math.hypot(...normal)
    for(const bend of bends) {
      const controls=guide ? guide.map(p=>p.map(v=>v/m.pitch)) :
        [1/3,2/3].map(t=>start.map((v,d)=>clamp(v+t*delta[d]+bend*span*normal[d]/length,.5,size[d]-.5)))
      const points=[start,...controls,end]
      routes.push({support:index,load:f,pointsMM:points.map(p=>p.map(v=>v*m.pitch))})
    }
  }
  connect(supports[0],loads[0],guide?[0]:[0,.18,-.18])
  if(!guide) {
    for(const index of supports.slice(1,3)) connect(index,loads[0],[0])
    for(const f of loads.slice(1,3)) connect(supports[0],f,[0])
  }
  return routes
}

function ribSpace({nx,ny,nz,active,pads},expand) {
  if(!expand) return active
  const allowed=new Uint8Array(active.length).fill(1)
  const size=[nx,ny,nz],stride=[1,nx,nx*ny]
  for(const {code,d,center} of pads) {
    if(center[d]===0 || center[d]===size[d]) continue
    const outsideFace=Math.floor(code/6)+(code%2?1:-1)*stride[d]
    allowed[outsideFace]=0
  }
  return allowed
}

function ribDensity(m,base,route,radius,allowed) {
  const {nx,ny,nz,pitch,keep}=m
  const points=route.pointsMM.map(p=>p.map(v=>v/pitch))
  const density=base.slice()
  const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])
  const steps=Math.ceil(4*(distance(points[0],points[1])+distance(points[1],points[2])+distance(points[2],points[3])))
  const reach=radius+.75
  for(let k=0;k<=steps;k++) {
    const t=k/steps,s=1-t,w=[s**3,3*s*s*t,3*s*t*t,t**3]
    const [x,y,z]=[0,1,2].map(d=>points.reduce((sum,p,j)=>sum+w[j]*p[d],0)-.5)
    for(let h=Math.max(0,Math.ceil(z-reach));h<=Math.min(nz-1,z+reach);h++)
      for(let j=Math.max(0,Math.ceil(y-reach));j<=Math.min(ny-1,y+reach);j++)
        for(let i=Math.max(0,Math.ceil(x-reach));i<=Math.min(nx-1,x+reach);i++) {
          const n=i+nx*(j+ny*h)
          if(!allowed[n] || keep[n]) continue
          const r2=(i-x)**2+(j-y)**2+(h-z)**2
          if(r2<reach**2) density[n]=Math.max(density[n],Math.min(1,(reach-Math.sqrt(r2))/1.25))
        }
  }
  return density
}

function ribDomain(m,density) {
  const active=Uint8Array.from(m.active,(v,i)=>v || density[i]>0)
  return {...m,active}
}

function ribTrials(m,options,baseline,patches) {
  const {score,density}=baseline
  const routes=ribRoutes(m,patches,options.guide)
  const allowed=ribSpace(m,options.expand)
  const size=Math.min(m.nx,m.ny,m.nz)
  const radius=clamp(size*.12,.85,3)
  const trials=[]
  for(const route of routes) for(const r of [radius,1.6*radius]) {
    const next=ribDensity(m,density,route,r,allowed)
    if(!next.some((v,i)=>v!==density[i])) continue
    const rib={...route,radiusMM:r*m.pitch,expand:!!options.expand}
    trials.push({density:next,rib,fraction:score.target})
  }
  return trials
}
