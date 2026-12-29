(() => {
  function check(ok,why) {
    if(!ok) throw Error(why)
  }
  function close(actual,expected,why) {
    check(Math.abs(actual-expected)<1e-10,why+' '+actual+' != '+expected)
  }
  const c={...defaults,dimensions:[16,12,8],resolution:8,patch:.05,secondary:.5,fraction:.6,iterations:5}
  const grid=designGrid(c), {nx,ny,nz}=grid
  {
    const picked={face:'+X',cell:[7,4,6],anchorMM:[8,4.5,6.5],anchorPitchMM:1}
    const ledge={...grid,active:grid.active.slice()}
    const at=(x,y,z)=>x+nx*(y+ny*z)
    ledge.active[at(4,2,3)]=0
    const coarse=regridPoint(picked,ledge,'fixed point 1')
    check(coarse.cell.join()==='3,2,3','Missed nearby exposed face')
    const fine=designGrid({...c,resolution:16})
    fine.active[8+16*(4+12*6)]=0
    check(regridPoint(coarse,fine,'fixed point 1').cell.join()===picked.cell.join(),'Point anchor drifted')
    for(const label of ['fixed point 1','F1']) {
      let blocked=false
      try { regridPoint(picked,grid,label) }
      catch(e) { blocked=e.message.includes(label) && e.message.includes('Restore') }
      check(blocked,'Buried contact moved to another wall')
    }
  }
  const cell=(x,y,z)=>x+nx*(y+ny*z)
  const node=(x,y,z)=>x+(nx+1)*(y+(ny+1)*z)
  const hole=cell(6,3,1)
  grid.active[hole]=grid.active[hole+1]=0
  grid.total=checkConnected(grid)
  const model=(...loads)=>applyContacts(grid,{...c,loads})
  const x=6*cell(7,2,1)+1, z=6*cell(5,4,3)+5, y=6*cell(6,4,1)+2
  const bit=0x80000000, full=0xffffffff
  const f1={cell:[1,1,3],face:'+Z',vector:[36,-48,144],paint:[[x,bit,0],[z,0,bit],[z,0,bit+1]]}
  const f2={vector:[-11,50,0],paint:[[y,128,0]]}
  const m=model(f1), load=m.loads[0]
  check(!m.issue && load.faceCount===2 && load.areaMM2===3/16,'Wrong area after overlapping strokes')
  check(m.pinned===ny*nz+2 && m.keep[cell(7,2,1)] && m.keep[cell(5,4,3)],'Lost a painted cell')
  const pads=m.pads.filter(p=>!p.clamped), a=pads.find(p=>p.code===x), b=pads.find(p=>p.code===z)
  check(pads.length===2 && a.d===0 && a.center.join()==='8,2.5,1.5' && a.lo===bit && a.hi===0 &&
    b.d===2 && b.center.join()==='5.5,4.5,4' && b.lo===0 && b.hi===bit+1 && pads.every(p=>p.loadIndex===0),
    'Preview did not retain the painted faces and unsigned masks')

  // Bit 31 on +X is at (15/16,7/16). Two more samples lie on +Z at bits 32 and 63.
  const center=[19/3,199/48,151/48]
  for(let j=0;j<4;j++) {
    const n=node(8,2+(j&1),1+(j>>1))
    close(m.forces[0][3*n+2],48*[9,135,7,105][j]/256,'Wrong bilinear corner load')
  }
  function resultants(force,vector,center) {
    for(let d=0;d<3;d++) {
      let total=0
      const first=[0,0,0]
      for(let k=0;k<=nz;k++) for(let j=0;j<=ny;j++) for(let i=0;i<=nx;i++) {
        const value=force[3*node(i,j,k)+d]
        total+=value
        first[0]+=i*value
        first[1]+=j*value
        first[2]+=k*value
      }
      close(total,vector[d],'Total force changed')
      first.forEach((v,i)=>close(v,center[i]*vector[d],'Force moment changed'))
    }
  }
  load.center.forEach((v,i)=>close(v,center[i],'Wrong painted centroid'))
  resultants(m.forces[0],f1.vector,center)
  resultants(m.forces[1],[0,78,0],center)
  const other=model(f2), pair=model(f1,f2)
  check(!pair.issue && pair.keep[cell(6,4,1)] && pair.pads.some(p=>p.code===y && p.loadIndex===1),
    'Lost the recessed -Y face of F2')
  resultants(other.forces[0],f2.vector,[97/16,4,31/16])
  check(pair.forces[0].every((v,i)=>v===m.forces[0][i]+other.forces[0][i]) &&
    pair.forces[1].every((v,i)=>v===m.forces[1][i]),'Mixed simultaneous and separate loads')
  check(model(f1,{...f1,vector:f1.vector.map(v=>-v)}).issue?.includes('cancel'),'Missed cancellation')
  const u=Float64Array.from(pair.forces[0],(_,i)=>Math.sin(i))
  const work=(loads,motions)=>loads.reduce((sum,l,i)=>sum+l.magnitude*motions[i],0)
  close(work(pair.loads,pair.loads.map(l=>patchMotion(l,u))),dot(u,pair.forces[0]),'Wrong contact work')

  const point={vector:f1.vector,cell:[7,2,1],face:'+X'}
  const picked=model(point), painted=model({...point,paint:[[x,full,full]]})
  check(picked.pads.some(p=>p.code===x && p.loadIndex===0) &&
    picked.forces.every((f,k)=>f.every((v,i)=>v===painted.forces[k][i])),'Full face and pick differ')
  const mixed=model(f2,{face:'+Y',u:.5,v:.5,vector:f1.vector})
  check(!mixed.issue && mixed.pads.some(p=>p.loadIndex===1 && p.code%6===3),'Missing projected load pad')
  for(const paint of [null,[],[null],[[x,0,0]],[[x,-1,0]],[[x,0,full+1]],[[x,.5,0]],
    [[x+.5,1,0]],[[6*hole,1,0]],[[6*grid.active.length,1,0]],[[x,1,0],[x-1,1,0]]]) {
    const bad=model({...point,paint})
    check(bad.issue?.includes('F1') && !bad.forces.some(f=>f.some(Boolean)) &&
      !bad.pads.some(p=>!p.clamped),'Invalid paint was partially applied or redirected')
  }
  check(model({...f1,paint:[[6*cell(0,2,3)+5,0,bit]]}).issue?.includes('fixed'),
    'A painted corner shared a fixed node')
  const fine=designGrid({...c,resolution:16})
  const from=paintDimensions(grid)
  for(let side=0;side<6;side++) {
    const d=side>>1, pos=[3,2,2]
    pos[d]=side%2 ? from[d]-1 : 0
    const face=6*cell(...pos)+side
    const initial={...f2,paintGrid:from,paint:[[face,bit,3]]}
    const mapped=regridLoad(initial,fine)
    const original=model(initial).loads[0], scaled=applyContacts(fine,{...c,loads:[mapped]}).loads[0]
    close(scaled.areaMM2,original.areaMM2,'Refining face '+side+' changed area')
    for(let i=0;i<3;i++) close(scaled.center[i],2*original.center[i],'Contact center moved')
    const restored=regridLoad(mapped,grid)
    check(JSON.stringify(restored.paint)===JSON.stringify(initial.paint),'Grid round trip changed the brush')
  }
  {
    const beam={...defaults,resolution:16}, coarse=designGrid(beam)
    const id=6*(10+16*4*4)+2
    const spot={vector:[0,-200,0],paintGrid:paintDimensions(coarse),paintPitchMM:9,paint:[[id,full,full]]}
    for(const resolution of [16,32,48]) {
      const grid=designGrid({...beam,resolution})
      const mapped=regridLoad(spot,grid)
      const m=applyContacts(grid,{...beam,loads:[mapped]})
      check(!m.issue,'Lost a flat painted patch')
      const load=m.loads[0]
      close(load.areaMM2,81,'Rounding the beam height stretched the load at '+resolution)
      close(load.center[0]*m.pitch,94.5,'Paint moved in X')
      close(load.center[2]*m.pitch,40.5,'Paint moved in Z')
      close(m.forces[0].reduce((s,v)=>s+v,0),-200,'Grid changed total load')
    }
    const fine=designGrid({...beam,resolution:32})
    const edge={...spot,paintGrid:paintDimensions(fine),paintPitchMM:fine.pitch,
      paint:[[6*(20+32*8*14)+2,full,full]]}
    check(!regridLoad(edge,coarse).paint.length,'A trimmed edge wrapped onto a different face')
  }
  const recessed={...f2,paintGrid:from,paint:[[x,full,full],[y,full,full]]}
  check(!regridLoad(recessed,fine).paint.length,'A missing recess transferred paint to a remote face')
  const solved=optimize(pair,{...c,loads:[f1,f2]})
  close(work(pair.loads,solved.cases[0].motions),solved.cases[0].compliance,'Solved contact work')
  return 'Painted areas, nodal forces, moments, side load, work and invalid contacts passed'
})()
