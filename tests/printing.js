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
  if(!(r.build.walls.tested>0 && r.build.options.length===6 && r.residual<=1.05e-6)) throw Error('Incomplete inspection')
  const chosen=r.results[r.choice.selectedIndex]
  if(r.volumeFraction>.4 || r.volumeFraction<.4*.9998 || r.choice.penalty>.001) throw Error('Print preference changed the goal')
  const oriented=bedMesh(r.mesh,r.build.print.direction)
  if(Math.abs(validateMesh(oriented).volume/r.volume-1)>1e-5) throw Error('Print STL changed volume')
  if(buildCheck(oriented,build).upright.margin<=0) throw Error('Bed orientation is unstable')
  const other={...c,curve:'Cubic Bézier',build:{...build,direction:'-X'}}
  const single=optimize(problem(other),other)
  if(single.build.print.direction!=='-X' || single.results.length!==1 || single.choice.allowance!==0) throw Error('Ignored manual selection')
  if(chosen.build.print.direction!==r.build.print.direction) throw Error('Report mismatch')
  const limit={...defaults,goal:'movement',limit:.0255,resolution:16,iterations:12,build:{...build,stand:false}}
  const beam=optimize(problem(limit),limit)
  if(beam.movement>limit.limit || beam.build.upright.margin>=0 || !(beam.build.print.margin>0))
    throw Error('Upright risk, printed balance and mounted response must stay separate')
  const passing=beam.results.filter(x=>x.movement<=limit.limit)
  const min=Math.min(...passing.map(x=>x.volumeFraction))
  if(beam.volumeFraction>min*1.001) throw Error('Build choice exceeded the volume allowance')
  const best=beam.results[beam.choice.bestIndex]
  if(!(beam.build.print.overhang<best.build.print.overhang)) throw Error('Missed lower-support option')
  const stand={...limit,build}
  const gridStand=problem(stand), targets=materialTargets(gridStand,stand)
  const standing=optimize(gridStand,stand)
  const initial=standing.results.filter(s=>!s.variant && targets.includes(s.target) &&
    s.movement<=stand.limit)
  if(!initial.length || standing.volumeFraction>=Math.min(...initial.map(s=>s.volumeFraction)) ||
    standing.movement>stand.limit || standing.build.upright.margin<=0 || standing.choice.penalty>.001)
    throw Error('Missed a lighter freestanding design between passing and failing targets')
  const tower={...c,build:{...build,wall:8,stand:false}}
  const reinforced=optimize(problem(tower),tower)
  const leader=reinforced.results[reinforced.choice.bestIndex]
  if(reinforced.variant!=='wall' || reinforced.choice.penalty>.001 ||
     reinforced.build.walls.thin>=leader.build.walls.thin || reinforced.volumeFraction>.4)
    throw Error('Failed to reinforce thin walls inside the score band')
  const required={...tower,build:{...tower.build,requireWalls:true}}
  const qualified=optimize(problem(required),required)
  if(!qualified.build.walls.tested || qualified.build.walls.thin || !qualified.results.some(r=>r.build?.walls.thin))
    throw Error('Wall requirement failed to filter thin shapes')
  for(const d of qualified.alternatives) {
    const {walls}=qualified.results[d.index].build
    if(!walls.tested || walls.thin) throw Error('Alternative violates the required wall checks')
  }
  if(!beam.alternatives.some(d=>d.index===beam.choice.bestIndex && d.withinBand))
    throw Error('Lost the strict best score when a more printable trial won')
  const impossible={...required,build:{...required.build,wall:10}}
  let refusal=''
  try { optimize(problem(impossible),impossible) } catch(e) { refusal=e.message }
  if(!refusal.includes('wall samples')) throw Error('Returned a design despite failing wall samples')
  const offset={...defaults,resolution:16,iterations:12,goal:'volume',fraction:.4,build:buildDefaults,
    support:'bridge',u:.35,face:'+Z',direction:'+X'}
  const two=optimize(problem(offset),offset)
  const printPicks=[{index:two.choice.selectedIndex,names:two.choice.names},...two.alternatives]
    .filter(d=>d.names.includes('Print-friendly'))
  const sampled=two.results.filter(r=>r.build?.walls?.tested && r.build.print.margin>0 && r.build.print.contact>0)
  if(printPicks.length!==1 || two.results[printPicks[0].index]!==sampled.sort(printOrder)[0])
    throw Error('Print comparison needs a stable base and the best measured print ranking')
  for(const d of two.alternatives) {
    const row=two.results[d.index]
    if(d.reason==='overhang' && (row.movement>two.movement ||
      row.build.print.overhang>=two.build.print.overhang || !row.build.print.contact || !(row.build.print.margin>0)))
      throw Error('Print alternative trades away load performance or contact')
  }
  const attempts=two.results.filter(s=>s.trialDirection)
  const earlier=two.results.slice(0,-1).filter(s=>!s.error)
  const top=Math.min(...earlier.map(s=>s.compliance))
  const alternative=earlier.filter(s=>s.compliance<=top*1.001 && s.build.walls).sort(printOrder)[0]
  if(attempts.length!==2 || attempts[0].trialDirection===attempts[1].trialDirection ||
     two.trialDirection!==attempts[1].trialDirection || two.build.print.overhang>=alternative.build.print.overhang ||
     two.choice.penalty>.001 || two.residual>1.05e-6 || two.volumeFraction>.4)
    throw Error('Missed a qualifying second print direction')
  if(Math.abs(two.fields.energy.reduce((a,b)=>a+b)*2/two.compliance-1)>1e-4)
    throw Error('Selected print maps came from a different solve')
  const manual={...offset,build:{...buildDefaults,direction:'-Y'}}
  const one=optimize(problem(manual),manual)
  if(one.results.filter(s=>s.trialDirection).map(s=>s.trialDirection).join()!=='-Y' ||
     one.build.print.direction!=='-Y') throw Error('Manual print direction changed')
  return {axis:r.build.print.direction,margin:r.build.upright.margin,overhang:r.build.print.overhang}
})()
