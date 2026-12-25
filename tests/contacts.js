(() => {
  function check(test, message) {
    if (!test) throw Error(message)
  }
  const grid = rectangular([12, 8, 8], 12)
  const { nx, ny, active } = grid
  const id = (x,y,z) => x + nx * (y + ny * z)
  for (let z = 2; z < 6; z++) for (let y = 2; y < 6; y++) {
    for (let x = 6; x < nx; x++) active[id(x,y,z)] = 0
  }
  grid.total = checkConnected(grid)
  const load = { cell:[5,3,4], face:'+X' }
  const supports = [{cell:[0,1,7], face:'+Z'}, {cell:[1,7,0], face:'-Z'}]
  const c = {...defaults, dimensions:[12,8,8], resolution:12, patch:.05, force:120, secondary:.5,
    points:{ load, supports }}
  const m = applyContacts(grid,c)
  const node = (x,y,z) => x + 13 * (y + 9 * z)
  check(!m.issue && m.fixed.length === 8 && m.pinned === 3,'Expected two distinct support patches')
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    check(m.fixed.includes(node(i,1+j,8)) && m.fixed.includes(node(1+i,7+j,0)), 'Wrong fixed node')
    const n = node(6,3+i,4+j)
    check(m.forces[0][3*n+2] === -30 && m.forces[1][3*n+1] === 15,'Force left recessed face')
  }
  check(m.forces[0].reduce((a,b)=>a+b) === -120 && m.keep[id(5,3,4)], 'Force or retained cell changed')
  const nearLoad = {cell:[5,4,4],face:'+X'}
  check(applyContacts(grid,{...c, points:{load,supports:[nearLoad]}}).issue,'Shared node accepted')
  const wider = applyContacts(grid,{...c,patch:.65})
  check(wider.pinned > m.pinned && wider.pads.filter(p=>!p.clamped).every(p=>p.center[0]===6),
    'Load patch crossed the edge of a recess')
  check(Math.abs(wider.forces[0].reduce((a,b)=>a+b)+120)<1e-8,'Patch size changed total force')
  const preset = problem(defaults)
  const f1 = {...load,vector:[60,0,-80]}
  const f2 = {cell:[11,6,1],face:'+X',vector:[-60,40,80]}
  const pair = applyContacts(grid,{...c,loads:[f1,f2]})
  const xyz=(v,i) => Array.from(v.slice(3*i,3*i+3))
  check(!pair.issue && pair.pinned===4 && pair.forces.length===2,'Incorrect combined study')
  check(xyz(pair.forces[0],node(6,3,4)).join()==='15,0,-20','First vector moved')
  check(xyz(pair.forces[0],node(12,6,1)).join()==='-15,10,20','Second vector moved')
  check(xyz(pair.forces[1],node(6,3,4)).join()==='0,12.5,0','Side load must use F1 magnitude')
  const opposing={...f1,vector:[-60,0,80]}
  check(applyContacts(grid,{...c,loads:[f1,opposing]}).issue,'Cancelled loading accepted')
  const couple=applyContacts(grid,{...c,loads:[f1,{...f2,vector:opposing.vector}]})
  check(!couple.issue, 'Rejected a couple with zero resultant')
  check(applyContacts(grid,{...c,loads:[f1,{...nearLoad,cell:[0,1,7],face:'+Z',vector:[0,0,5]}]}).issue,
    'Second force overlaps support')
  check(applyContacts(grid,{...c,loads:[{...f1,vector:[0,0,0]}]}).issue,'Zero force accepted')
  const overlap=applyContacts(grid,{...c,loads:[f1,f1]})
  check(xyz(overlap.forces[0],node(6,3,4)).join()==='30,0,-40','Shared nodes must add')
  check(preset.fixed.length===299 && preset.pads.length===276, 'Default beam contacts changed')
  return 'Recessed load, support nodes, overlap, patch size and preset passed'
})()
