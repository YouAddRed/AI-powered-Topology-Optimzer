(() => {
  const expect = (ok,msg) => { if(!ok) throw Error(msg) }
  const c={...defaults,dimensions:[80,40,40],resolution:16,iterations:8,goal:'volume',fraction:.5,
    curve:'Cubic Bézier',patch:.15,build:buildDefaults}
  const pad={kind:'solid',min:[0,10,10],max:[10,30,30]}
  const slot={kind:'empty',min:[30,0,0],max:[40,10,40]}
  const bore={kind:'bore',axis:2,center:[55,20],diameter:8,rim:4}
  const grid=designGrid(c)
  const regions=[pad,slot,bore], study={...c,regions}
  const m=applyContacts(grid,study)
  expect(!m.issue,m.issue)
  expect(m.reserved?.empty===64 && m.reserved.cut===64,'Missing empty box or bore')
  expect(m.keep[1+16*(3+8*3)],'Pad missing behind clamp')
  expect(m.keep[9+16*3] && !m.active[10+16*3],'Bore wall or opening missing')
  expect(m.total===1024 && grid.active.every(Boolean),'Stock changed')
  const selected=optimize(m,study)
  const fine=refinedGrid(m,selected.mesh)
  for(let i=0;i<m.active.length;i++){
    if(m.keep[i]) {
      expect(selected.density[i]===1,'Protected density changed')
      for(let j=0;j<8;j++){
        const x=2*(i%m.nx)+(j&1),y=2*(Math.floor(i/m.nx)%m.ny)+(j>>1&1),z=2*Math.floor(i/m.nx/m.ny)+(j>>2)
        expect(fine.fill[x+fine.nx*(y+fine.ny*z)]>0,'A protected half-cell disappeared')
      }
    }
    if(!m.empty[i]) continue
    expect(!selected.fill[i],'Fill entered a reserved gap')
    for(let j=0;j<8;j++){
      const x=2*(i%m.nx)+(j&1),y=2*(Math.floor(i/m.nx)%m.ny)+(j>>1&1),z=2*Math.floor(i/m.nx/m.ny)+(j>>2)
      expect(!fine.fill[x+fine.nx*(y+fine.ny*z)],'Mesh entered a reserved gap')
    }
  }
  const original=optimize(applyContacts(grid,c),c)
  expect(selected.originalFields.energy.every((v,i)=>v===original.originalFields.energy[i]),'Original map used the cut stock')
  const {allowed}=ribSpace(m,{expand:true,allowHoles:true})
  expect(m.empty.every((v,i)=>!v||!allowed[i]),'A rib can enter an explicit keep-out')
  const issue=regions=>applyContacts(grid,{...c,regions}).issue
  expect(/contact|support/.test(issue([{...pad,kind:'empty'}])),'Removed a support')
  expect(/overlap/.test(issue([{...slot,kind:'solid'},slot])),'Accepted conflicting regions')
  expect(/separat|disconnect/.test(issue([{...slot,max:[40,40,40]}])),'Accepted a disconnected part')
  expect(/grid|inside/.test(issue([{...pad,min:[-1,10,10]}])),'Accepted invalid bounds')
  expect(/diameter/.test(issue([{...bore,diameter:0}])),'Accepted invalid diameter')
  const fineSetup=problem({...study,resolution:32})
  expect(fineSetup.reserved.cut>=8*32 && fineSetup.keep[3+32*(6+16*6)],'Dimensions did not survive regridding')
  return {reserved:m.reserved,percent:100*selected.volumeFraction}
})()
