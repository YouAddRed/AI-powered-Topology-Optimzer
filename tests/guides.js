(() => {
  const m1={cell:[5,2,8],face:'-Z'},m2={cell:[1,3,0],face:'-Z'}
  const loadFace=6*(15+16*(2+6*10))+1
  const config={...defaults,resolution:16,iterations:15,goal:'volume',fraction:.4,patch:.12,
    curve:'Catmull-Rom',build:buildDefaults,ribs:{expand:true,extra:0},
    points:{supports:[m1,m2]},loads:[{cellFaces:true,paintGrid:[16,6,12],
      paint:[[loadFace,0xffffffff,0xffffffff]],vector:[0,200,0]}]}
  const bracket=readSTL(bracketSTL())
  const m=problem(config,bracket)
  const expected=optimize(m,config)
  if(expected.rib?.support!==1) throw Error('Expected a rib on the second reaction group')
  const csv=['X,Y,Z',...expected.rib.pointsMM.map(p=>p.join(','))].join('\n')
  const guide=parseRibGuide(csv)
  const c={...config,ribs:{...config.ribs,guide}}
  const actual=optimize(m,c)
  if(actual.rib?.pointsMM.join()!==expected.rib.pointsMM.join() || actual.movement!==expected.movement)
    throw Error('Reopened rib changed load paths')
  for(const changed of [
    {...c,points:{supports:[m2]}},
    {...c,loads:[{cell:[15,1,9],face:'+X',vector:[0,200,0]}]}
  ]) {
    const grid=problem(changed,bracket)
    let rejected=false
    try { checkRibSettings(grid,c.ribs) } catch { rejected=true }
    if(!rejected) throw Error('Silently reattached a guide after changing the contacts')
  }
  return {support:actual.rib.support,movement:actual.movement}
})()
