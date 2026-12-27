(() => {
  const build={direction:'Auto',angle:45,wall:1.2,stand:true}
  const strip={nx:4,ny:1,nz:1,active:Uint8Array.of(0,1,1,0),keep:new Uint8Array(4)}
  for(const side of ['+X','-X']){
    const rho=Float64Array.of(0,.2,1,0)
    if(side==='-X') rho.reverse()
    const adjusted=supportTrial(strip,rho,side,45)
    if(side==='-X') adjusted.reverse()
    if(adjusted[1]!==.2 || adjusted[2]!==.76) throw Error('The first occupied layer must sit on the bed')
  }
  const c={...defaults,dimensions:[60,36,100],resolution:16,iterations:12,support:'base',face:'+Z',
    direction:'+X',patch:.42,goal:'volume',fraction:.4,build}
  const grid=designGrid(c)
  const mounted=applyContacts(grid,{...c,support:'wall',build:{...build,stand:false}})
  const free=applyContacts(grid,{...c,support:'wall'})
  if(free.fixed.join()!==mounted.fixed.join() || free.pinned<=mounted.pinned)
    throw Error('A freestanding base must preserve material without adding fixed nodes')
  const m=problem(c),r=optimize(m,c)
  if(!r.results.some(x=>x.variant==='support')) throw Error('No build-direction trial')
  if(!(r.build.upright.margin>0 && r.build.upright.contact>0)) throw Error('Standing result would tip')
  if(!(r.build.walls.tested>0 && r.build.options.length===6 && r.residual<=1.05e-5)) throw Error('Incomplete inspection')
  const chosen=r.results[r.choice.selectedIndex]
  if(Math.abs(r.volumeFraction-.4)>.4*.006 || r.choice.penalty>.0100001) throw Error('Print preference changed the goal')
  const oriented=bedMesh(r.mesh,r.build.print.direction)
  if(Math.abs(validateMesh(oriented).volume/r.volume-1)>1e-5) throw Error('Print STL changed volume')
  if(buildCheck(oriented,build).upright.margin<=0) throw Error('Bed orientation is unstable')
  const other={...c,curve:'Cubic Bézier',build:{...build,direction:'-X'}}
  const single=optimize(problem(other),other)
  if(single.build.print.direction!=='-X' || single.results.length!==1) throw Error('Ignored manual selection')
  if(chosen.build.print.direction!==r.build.print.direction) throw Error('Report mismatch')
  const limit={...defaults,goal:'movement',limit:.0255,resolution:16,iterations:12,build:{...build,stand:false}}
  const beam=optimize(problem(limit),limit)
  if(beam.movement>limit.limit || beam.build.upright.margin>=0 || !(beam.build.print.margin>0))
    throw Error('Upright risk, printed balance and mounted response must stay separate')
  const passing=beam.results.filter(x=>x.movement<=limit.limit)
  const min=Math.min(...passing.map(x=>x.volumeFraction))
  if(beam.volumeFraction>min*1.01) throw Error('Build choice exceeded the volume allowance')
  const best=beam.results[beam.choice.bestIndex]
  if(!(beam.build.print.overhang<best.build.print.overhang)) throw Error('Missed lower-support option')
  return {axis:r.build.print.direction,margin:r.build.upright.margin,overhang:r.build.print.overhang}
})()
