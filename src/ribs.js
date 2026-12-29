'use strict'

function parseRibGuide(text) {
  const lines=text.trim().split(/\r?\n/)
  if(/^x\s*,\s*y\s*,\s*z$/i.test(lines[0])) lines.shift()
  const rows=lines.map(line=>line.split(',').map(s=>s.trim()?Number(s):NaN))
  if(![2,4].includes(rows.length) || rows.some(p=>p.length!==3 || !p.every(Number.isFinite)))
    throw Error('Use two or four rows of X, Y, Z points in millimeters.')
  return rows
}

function ribCell(m,code) {
  const i=Math.floor(code/6)
  return [i%m.nx+.5,Math.floor(i/m.nx)%m.ny+.5,Math.floor(i/m.nx/m.ny)+.5]
}

function guideContacts(m,guide) {
  const matches=(pad,point)=>ribCell(m,pad.code).every((v,d)=>Math.abs(v-point[d]/m.pitch)<=1e-9)
  const fixed=m.pads.find(p=>p.clamped && matches(p,guide[0]))
  const loaded=m.pads.find(p=>!p.clamped && matches(p,guide[3]))
  if(!fixed) throw Error('The first guide point must be at the center of a fixed support cell. Restore the support or update the guide.')
  if(!loaded) throw Error('The last guide point must be at the center of a loaded cell. Restore the load or update the guide.')
  if(Math.floor(fixed.code/6)===Math.floor(loaded.code/6))
    throw Error('Choose different cells for the guide support and load.')
  return {fixed,loaded}
}

function checkRibSettings(m,{extra=0,guide,expand=false,allowHoles=false}) {
  if(typeof allowHoles!=='boolean' || (allowHoles && !expand))
    throw Error('Choose a valid space for the rib.')
  if(!Number.isFinite(extra) || extra<0 || extra>.25 || typeof expand!=='boolean')
    throw Error('Allow 0 to 25% extra volume for curved ribs.')
  const dims=[m.nx,m.ny,m.nz]
  if(guide && (!Array.isArray(guide) || ![2,4].includes(guide.length) || guide.some(p=>!Array.isArray(p) || p.length!==3 ||
    p.some((v,d)=>!Number.isFinite(v) || v<0 || v>dims[d]*m.pitch))))
    throw Error('All guide points must lie inside the design grid in millimeters.')
  if(guide?.length===4) guideContacts(m,guide)
}

function ribRoutes(m,patches,guide) {
  if(guide?.length===4) {
    const {fixed,loaded}=guideContacts(m,guide)
    const support=patches.findIndex(p=>p.codes.includes(fixed.code))
    return [{support,load:loaded.loadIndex,pointsMM:guide}]
  }
  const size=[m.nx,m.ny,m.nz]
  const nearest=(codes,point)=>{
    let best,dist=Infinity
    for(const code of codes) {
      const p=ribCell(m,code),r=p.reduce((s,v,d)=>s+(v-point[d])**2,0)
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

function enclosedVoids({nx,ny,nz,active}) {
  const mask=new Uint8Array(active.length)
  const size=[nx,ny,nz],stride=[1,nx,nx*ny]
  for(const [u,v,d] of [[0,1,2],[0,2,1],[1,2,0]]) {
    const width=size[u],height=size[v]
    if(width<3 || height<3) continue
    const open=new Uint8Array(width*height),queue=new Uint32Array(width*height)
    for(let layer=0;layer<size[d];layer++) {
      const index=(x,y)=>layer*stride[d]+x*stride[u]+y*stride[v]
      open.fill(0)
      let end=0
      function visit(x,y) {
        const i=x+width*y
        if(open[i] || active[index(x,y)]) return
        open[i]=1
        queue[end++]=i
      }
      for(let x=0;x<width;x++) { visit(x,0); visit(x,height-1) }
      for(let y=1;y<height-1;y++) { visit(0,y); visit(width-1,y) }
      for(let head=0;head<end;head++) {
        const i=queue[head],x=i%width,y=Math.floor(i/width)
        if(x>0) visit(x-1,y)
        if(x<width-1) visit(x+1,y)
        if(y>0) visit(x,y-1)
        if(y<height-1) visit(x,y+1)
      }
      for(let y=1;y<height-1;y++) for(let x=1;x<width-1;x++) {
        const i=index(x,y)
        if(!open[x+width*y] && !active[i]) mask[i]=1
      }
    }
  }
  return mask
}

function ribSpace(m,{expand,allowHoles}) {
  const {nx,ny,nz,active,pads}=m
  if(!expand) return {allowed:active,protectedCells:0}
  const allowed=allowHoles ? new Uint8Array(active.length) : enclosedVoids(m)
  let protectedCells=0
  for(let i=0;i<allowed.length;i++) {
    if(m.empty?.[i]) allowed[i]=1
    protectedCells+=allowed[i]
    allowed[i]=1-allowed[i]
  }
  const size=[nx,ny,nz],stride=[1,nx,nx*ny]
  for(const {code,d,center} of pads) {
    if(center[d]===0 || center[d]===size[d]) continue
    const outsideFace=Math.floor(code/6)+(code%2?1:-1)*stride[d]
    allowed[outsideFace]=0
  }
  return {allowed,protectedCells}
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
  const {allowed,protectedCells}=ribSpace(m,options)
  const size=Math.min(m.nx,m.ny,m.nz)
  const radius=clamp(size*.12,.85,3)
  const trials=[]
  for(const route of routes) for(const r of [radius,1.6*radius]) {
    const next=ribDensity(m,density,route,r,allowed)
    if(!next.some((v,i)=>v!==density[i])) continue
    const rib={...route,radiusMM:r*m.pitch,expand:!!options.expand}
    trials.push({density:next,rib,fraction:score.target})
  }
  return {trials,protectedCells}
}
