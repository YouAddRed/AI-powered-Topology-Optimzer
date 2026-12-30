'use strict'

function regionMask(grid,region) {
  const {active,nx,ny,nz,pitch}=grid
  const size=[nx,ny,nz], span=size.map(n=>n*pitch)
  const mask=new Uint8Array(active.length)
  const {kind,min,max,center,diameter,rim,axis}=region
  const inside=(v,d)=>Number.isFinite(v) && v>=0 && v<=span[d]+pitch*1e-8
  const bore=kind==='bore'
  const [a,b]=[0,1,2].filter(d=>d!==axis)
  if(bore) {
    if(![0,1,2].includes(axis) || !Array.isArray(center) || !inside(center[0],a) || !inside(center[1],b))
      throw Error('Place the hole center inside the grid.')
    if(!(Number.isFinite(diameter) && diameter>0 && Number.isFinite(rim) && rim>=0))
      throw Error('Enter a positive diameter and a wall width of zero or more.')
  } else if(!['solid','empty'].includes(kind) || !Array.isArray(min) || !Array.isArray(max) ||
            !size.every((_,d)=>inside(min[d],d) && inside(max[d],d) && min[d]<max[d]))
    throw Error('Use increasing start and end distances inside the grid.')
  const lo=bore ? [0,0,0] : min.map(v=>Math.floor(v/pitch+1e-9))
  const hi=bore ? size : max.map((v,d)=>Math.min(size[d],Math.ceil(v/pitch-1e-9)))
  for(let z=lo[2];z<hi[2];z++) for(let y=lo[1];y<hi[1];y++) for(let x=lo[0];x<hi[0];x++){
    const i=x+nx*(y+ny*z)
    if(!bore) mask[i]=kind==='empty' ? 2 : active[i]
    else {
      const pos=[x,y,z]
      const dx=Math.max(0,Math.abs((pos[a]+.5)*pitch-center[0])-pitch/2)
      const dy=Math.max(0,Math.abs((pos[b]+.5)*pitch-center[1])-pitch/2)
      const r2=dx*dx+dy*dy
      if(r2<(diameter/2)**2) mask[i]=2
      else if(r2<(diameter/2+rim)**2) mask[i]=active[i]
    }
  }
  if(!mask.some(Boolean)) throw Error('This region misses the part. Check the grid and distances.')
  if(bore && rim>0 && !mask.includes(1))
    throw Error('The hole leaves no wall cells. Increase the wall width or use a finer grid.')
  return mask
}

function reserveRegions(grid,keep,regions) {
  const stock=grid.active, active=stock.slice(), empty=new Uint8Array(stock.length)
  const solid=new Uint8Array(stock.length)
  for(const region of regions) {
    const mask=regionMask(grid,region)
    for(let i=0;i<mask.length;i++) {
      if(mask[i]===1) solid[i]=1
      if(mask[i]===2) empty[i]=1
    }
  }
  const reserved={solid:0,empty:0,cut:0}
  for(let i=0;i<stock.length;i++) {
    if(empty[i]) {
      if(grid.interfaces?.mask[i]) throw Error('An empty region cuts into a mating face. Adjust its backing or the empty region.')
      if(solid[i]) throw Error('Keep solid and keep empty overlap on this grid. Adjust the regions or use a finer grid.')
      if(keep[i]) throw Error('An empty region cuts into a contact or the fixed base. Move it away from the support or load.')
      reserved.empty++
      reserved.cut+=stock[i]
      active[i]=0
    }
    reserved.solid+=solid[i]
  }
  const available=grid.total-reserved.cut
  if(reserved.cut) {
    try {checkConnected({...grid,active})}
    catch {throw Error('An empty region separates the part. Leave a path between all supports and forces.')}
  }
  for(let i=0;i<solid.length;i++) if(solid[i]) keep[i]=1
  const maxPercent=Math.min(80,Math.floor(100*available/grid.total-1))
  return {active,stock,empty,reserved,available,maxPercent}
}
