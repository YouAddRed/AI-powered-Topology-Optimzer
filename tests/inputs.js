(() => {
  const cube=(x,y,z)=>{
    const positions=Float32Array.of(0,0,0,x,0,0,x,y,0,0,y,0,0,0,z,x,0,z,x,y,z,0,y,z)
    const indices=Uint32Array.of(0,2,1,0,3,2,0,1,5,0,5,4,1,2,6,1,6,5,2,3,7,2,7,6,3,0,4,3,4,7,4,5,6,4,6,7)
    return {positions,indices}
  }
  const failures=[]
  const check=(ok,why)=>{if(!ok) failures.push(why)}
  const box=cube(10,10,10)
  const file=readSTL(writeSTL(box))
  check(designGrid({...defaults,resolution:16},file).total===4096,'closed cube rejected')
  for(const stl of [null,file]){
    const settings={...defaults,resolution:64,dimensions:[100,100,100]}
    check(designGrid({...settings,largeGrid:true},stl).total===262144,'large grid count')
    check(designGrid({...settings,largeGrid:'workstation',resolution:80},stl).total===512000,'workstation cube count')
    check(designGrid({...settings,largeGrid:'workstation',resolution:84},stl).total===592704,'84 cell cube rejected')
    for(const extra of [{},{largeGrid:1},{largeGrid:true,resolution:65},{largeGrid:'512000',resolution:80},
                         {largeGrid:'workstation',resolution:85}]){
      let rejected=false
      try { designGrid({...settings,...extra},stl) } catch(e) { rejected=/exceeds/.test(e.message) }
      check(rejected,'grid budget bypass')
    }
  }
  for(const [size,mode] of [[160000,undefined],[262144,true],[592704,'workstation']]){
    checkDesignSize(size,mode)
    let rejected=false
    try {checkDesignSize(size+1,mode)} catch(e){rejected=/exceeds/.test(e.message)}
    check(rejected,'budget exceeded by one cell')
  }
  function proposal(indices) {
    try { readSTL(writeSTL({...box,indices}),true) }
    catch(error) {
      check(!!error.bad,'missing STL diagnosis')
      return error.patched
    }
    check(false,'imported a broken mesh without confirmation')
  }
  const open=box.indices.slice(0,-3)
  const patch=proposal(open)
  check(patch && !checkSTLEdges(patch.p,true) && patch.p.length===file.p.length,'missing triangle not recovered')
  check(!proposal(open.slice(0,-3)),'offered to cap a missing wall')
  check(!proposal(open.slice(3)),'offered to patch two gaps')
  check(!proposal(Uint32Array.from([...open,0,2,1])),'offered to patch a duplicate face')
  check(!proposal(open.slice().reverse()),'offered to patch an inverted shell')
  const flipped=open.slice()
  flipped.set([0,1,2])
  check(!proposal(flipped),'offered to patch inconsistent winding')
  box.positions[3*5+2]=9
  check(!proposal(open),'offered to patch a sloped crease')
  box.positions[3*5+2]=10
  for(const indices of [box.indices.slice(0,-6),new Uint32Array([...box.indices,0,2,1])]){
    let rejected=false
    try { readSTL(writeSTL({...box,indices})) } catch { rejected=true }
    check(rejected,'accepted missing or duplicate face')
  }
  function pair(outer,other,shift,reverse=false) {
    const indices=other.indices.map(i=>i+8)
    if(reverse) indices.reverse()
    return readSTL(writeSTL({
      positions:Float32Array.from([...outer.positions,...other.positions.map((x,i)=>x+shift[i%3])]),
      indices:Uint32Array.from([...outer.indices,...indices])
    }))
  }
  let pinched=false
  try { pair(box,box,[10,10,10]) }
  catch(error) { pinched=error.message.includes('Non-manifold vertex') }
  check(pinched,'accepted a corner-only contact')
  const left=cube(7.8,8,8)
  let disconnected=false
  try { designGrid({...defaults,resolution:16},pair(left,left,[8.2,0,0])) }
  catch(error) { disconnected=error.message.includes('separate solids') }
  check(disconnected,'a sub-cell gap connected two bodies')
  const hollow=pair(box,cube(5,5,5),[2.5,2.5,2.5],true)
  check(designGrid({...defaults,resolution:16},hollow).total===4096-512,'lost the enclosed void')
  const prism=cube(32,5.51,5.51)
  const ascii=offset=>{
    const lines=Array.from(prism.indices,i=>'vertex '+Array.from(prism.positions.slice(3*i,3*i+3),v=>v+offset).join(' '))
    return readSTL(new TextEncoder().encode(lines.join('\n')).buffer)
  }
  const near=voxelize(ascii(0),32),far=voxelize(ascii(1000000),32)
  check(near.ny===far.ny && near.nz===far.nz && near.active.every((x,i)=>x===far.active[i]),'translation changed the grid')
  for(const [dims,support,axis] of [[[10.25,16,8],'right',0],[[16,10.25,8],'back',1]]){
    const c={...defaults,resolution:32,support,face:'-X'}
    const grid=designGrid(c,readSTL(writeSTL(cube(...dims))))
    const m=applyContacts(grid,c)
    check(!m.issue && m.fixed.length && m.pads.filter(p=>p.clamped).every(p=>p.center[axis]===20),'lost '+support+' support')
  }
  const g=rectangular([16,8,8],16)
  for(let z=0;z<8;z++)for(let y=3;y<5;y++)for(let x=8;x<16;x++)g.active[x+16*(y+8*z)]=0
  g.total=checkConnected(g)
  const slot=applyContacts(g,{...defaults,patch:.05})
  const faces=slot.pads.filter(p=>!p.clamped)
  check(!slot.issue && faces.length===2 && faces.every(p=>p.center[1]===faces[0].center[1]),'load crossed slot')
  const c={...defaults,resolution:16,patch:.5}
  const load=z=>({vector:[0,0,z],face:'+X',cell:[15,2,3]})
  for(const z of [[1,2,-3],[1,-3,2]]) {
    const m=applyContacts(designGrid(c),{...c,loads:z.map(load)})
    check(m.issue && !m.forces[0].some(Boolean),'cancelled force accepted')
  }
  const issue=extra=>applyContacts(designGrid(c),{...c,...extra}).issue
  check(issue({support:'points',points:{supports:[]}}),'no fixed faces accepted')
  check(issue({loads:[{...load(-10),face:'-X',cell:[0,2,3]}]}),'force on a fixed face accepted')
  check(issue({loads:[load(0)]}),'zero force accepted')
  for(const fraction of [0,1]) check(issue({goal:'volume',fraction}),'invalid material target accepted')
  const real=applyContacts(designGrid(c),{...c,loads:[1,2,-2.999999].map(load)})
  check(!real.issue && real.forces[0].some(Boolean),'small actual load lost')
  if(failures.length) throw Error(failures.join(', '))
  return 'Openings, extra faces, supports, gaps, roundoff and real residual forces passed'
})()
