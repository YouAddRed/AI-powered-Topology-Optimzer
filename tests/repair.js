(() => {
  const check=(test,reason)=>{ if(!test) throw Error(reason) }
  const grids=[16,24,32,48,54,64,80,96]
  const load=presetForce(defaults)
  const c={...defaults,dimensions:[80,40,40],resolution:16,goal:'volume',fraction:.4,patch:.2,
    loads:[load],points:{supports:[]},build:buildDefaults}
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
  function verified(input,stl) {
    const before=structuredClone(input)
    const {config,error}=repairSetup(input,stl,grids)
    check(same(input,before),'Changed the open study')
    check(config,error)
    const grid=designGrid(config,stl)
    const m=applyContacts(grid,{...config,
      loads:config.loads.map(l=>regridLoad(regridPoint(l,grid),grid)),
      points:{supports:config.points.supports.map(p=>regridPoint(p,grid))}})
    check(!m.issue,m.issue)
    if(config.ribs) checkRibSettings(m,config.ribs)
    check(same(config.loads.map(l=>l.vector),input.loads.map(l=>l.vector)),'Changed force vectors')
    return {config,m}
  }
  check(same(verified(c).config,c),'Changed a valid study')
  const large={...c,dimensions:[80,80,80],resolution:96,fraction:.93,
    loads:[{...load,face:'-X'},{...load,face:'+Y',vector:[20,10,70]}]}
  const fixed=verified(large).config
  check(fixed.resolution===54 && fixed.fraction===.8,'Missed nearest grid or material cap')
  check(fixed.loads[0].face==='+X' && same(fixed.loads[1],large.loads[1]),'Moved a valid force')
  check(same(verified(fixed).config,fixed),'A second repair made more edits')
  const edge=verified({...c,loads:[{...load,face:'+Z',u:0,v:.33}]}).config
  const shifted=edge.loads[0]
  check(shifted.u>0 && shifted.u<.5 && shifted.v===.33 && shifted.face==='+Z','Moved an edge force too far')
  const closer={...edge,loads:[{...shifted,u:shifted.u-.01}]}
  check(applyContacts(designGrid(c),closer).issue,'A smaller move would have cleared the support')
  const thin=verified({...c,dimensions:[100,30,8]})
  check(thin.config.resolution===32,'Did not resolve thin dimension on the first available grid')
  const cut={kind:'empty',min:[20,0,0],max:[60,25,40]}
  const {m,config}=verified({...c,regions:[cut],fraction:.8})
  check(config.fraction===m.maxPercent/100 && same(config.regions,[cut]),'Ignored clearance volume')
  const near={...load,face:'+Z',cell:[2,3,7],anchorMM:[12.5,17.5,40],anchorPitchMM:5}
  const small=verified({...c,loads:[near],patch:.9,fraction:0}).config
  check(small.patch<.9 && same(small.loads,[near]),'Moved a picked force')
  check(small.fraction===applyContacts(designGrid(c),small).minPercent/100,'Missed the lower bound')
  check(applyContacts(designGrid(c),{...small,patch:small.patch+.01}).issue,'Point diameter shrank too far')
  const cancel=verified({...c,loads:[load,{...load,vector:[0,0,200]}]}).config
  check(same(cancel.loads[0],load),'Moved both opposing forces')
  const part=readSTL(boreSTL())
  const marked={...load,paint:[[6*(15+16*(3+8*4))+1,0xffffffff,0xffffffff]],paintGrid:[16,8,8],cellFaces:true}
  const support={cell:[0,4,3],face:'-X',anchorMM:[0,45,35],anchorPitchMM:10}
  const painted={...c,dimensions:part.dims,resolution:96,support:'points',points:{supports:[support]},loads:[marked],
    ribs:{extra:0,expand:true,allowHoles:false,guide:[[0,0,0],[170,0,0]]}}
  const restored=verified(painted,part).config
  check(restored.resolution===80 && same(restored.loads,[marked]) && same(restored.points,painted.points),'Lost a painted patch or pick')
  check(!restored.ribs.guide && restored.ribs.expand && !restored.ribs.allowHoles,'Rib restrictions changed')
  const onWall={...near,face:'-X',cell:[0,3,4],anchorMM:[0,17.5,22.5]}
  for (const input of [
    {...c,loads:[onWall]}, {...c,loads:[{...load,paint:[],paintGrid:[16,8,8]}]},
    {...c,loads:[{...load,vector:[0,0,0]}]}, {...c,support:'points'},
    {...c,regions:[{...cut,max:[60,40,40]}]}, {...c,dimensions:[100,1,1]}
  ]) {
    const result=repairSetup(input,null,grids)
    check(!result.config && result.error && result.field,'Accepted an impossible setup')
  }
  return {grid:fixed.resolution,diameter:small.patch,volumeCap:config.fraction}
})()
