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
  for(const indices of [box.indices.slice(0,-6),new Uint32Array([...box.indices,0,2,1])]){
    let rejected=false
    try { readSTL(writeSTL({...box,indices})) } catch { rejected=true }
    check(rejected,'accepted missing or duplicate face')
  }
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
  const real=applyContacts(designGrid(c),{...c,loads:[1,2,-2.999999].map(load)})
  check(!real.issue && real.forces[0].some(Boolean),'small actual load lost')
  if(failures.length) throw Error(failures.join(', '))
  return 'Openings, extra faces, supports, gaps, roundoff and real residual forces passed'
})()
