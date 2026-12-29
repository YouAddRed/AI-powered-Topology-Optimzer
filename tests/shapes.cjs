'use strict'
const fs=require('node:fs'), vm=require('node:vm'), path=require('node:path')
for(const name of ['solid','geometry','build','reactions','ribs','regions','optimize','refined'])
  vm.runInThisContext(fs.readFileSync('src/'+name+'.js','utf8'),{filename:name})
const example=name=>readSTL(Uint8Array.from(fs.readFileSync('examples/'+name+'.stl')).buffer)
const sweep=process.argv[2]==='--beam-sweep'
const folder=process.argv[sweep?3:2]
if(folder) fs.mkdirSync(folder)

const base={...defaults,resolution:16,iterations:10,goal:'volume',fraction:.4,patch:.12,build:buildDefaults}
const cases=sweep?[16,24,32].flatMap(resolution=>
  [.12,.50,.75].map(patch=>['beam',{resolution,patch}])):[
  ['beam',{}],
  ['two-load',{dimensions:[80,40,40],loads:[
    {face:'+X',u:.5,v:.75,vector:[0,-50,-200]},
    {face:'+Z',u:.62,v:.25,vector:[30,0,-70]}]}],
  ['clearance',{dimensions:[80,40,40],fraction:.5,regions:[
    {kind:'solid',min:[0,10,10],max:[10,30,30]},
    {kind:'empty',min:[30,0,0],max:[40,10,40]},
    {kind:'bore',axis:2,center:[55,20],diameter:8,rim:4}]}],
  ['opening',{},example('Bore')],
  ['bracket',{iterations:15,support:'base',loads:[{cell:[15,2,10],face:'+X',vector:[0,0,-200]}],
    ribs:{expand:true,extra:0}},example('Bracket')]
]
const totals={tested:0,worstVolumeError:0,worstCellError:0}
const choices=sweep?['Catmull-Rom','Gaussian']:[...curves,'Auto']
if(sweep) console.log('cells patch curve loadedFaces result shortfallPct movementMM')
for(const [name,changes,part] of cases) for(const curve of choices) {
  const c={...base,...changes,curve},m=problem(c,part)
  const prefix=sweep?[name,c.resolution,c.patch*100].join('-'):name
  const id=prefix+'-'+(curve==='Auto'?'auto':curves.indexOf(curve))
  const check=(ok,reason)=>{if(!ok) throw Error(prefix+' '+curve+' '+reason)}
  const label=sweep?[c.resolution,c.patch,curve,m.loads[0].count].join(' '):id+' '+curve
  let r
  try { r=optimize(m,c) }
  catch(e) {
    const known=name==='beam' && c.resolution===16 &&
      (curve==='Gaussian' || (curve==='Catmull-Rom' && c.patch===.12))
    if(e.recovery?.kind!=='shape' || !known) throw e
    console.log(label,'REJECT',e.recovery.reasons[0])
    continue
  }
  const stats=validateMesh(r.mesh)
  const target=c.fraction*m.total*m.pitch**3
  const error=(target-stats.volume)/target
  check(error>=0 && error<=.0002,'volume outside budget')
  check(r.movement>0 && r.residual<=1.05e-6,'invalid equilibrium')
  const fine=refinedGrid(m,r.mesh)
  checkConnected(fine)
  const {nx,ny}=m, plane=fine.nx*fine.ny
  const occupied=new Uint8Array(m.active.length)
  for(let i=0;i<occupied.length;i++) {
    const start=2*(i%nx+fine.nx*(Math.floor(i/nx)%ny)+plane*Math.floor(i/(nx*ny)))
    let sum=0
    for(let j=0;j<8;j++) sum+=fine.fill[start+(j&1)+fine.nx*(j>>1&1)+plane*(j>>2)]
    const delta=Math.abs(sum/8-r.fill[i])
    check(delta<.00002,'mesh differs from solved fill at cell '+i+' by '+delta)
    totals.worstCellError=Math.max(totals.worstCellError,delta)
    occupied[i]=sum>0
    if(m.keep[i]) check(occupied[i],'lost reserved material')
    if(m.empty?.[i] || (!m.active[i] && !r.rib?.expand)) check(!occupied[i],'entered a void')
  }
  traceContacts(m,occupied)
  const stl=writeSTL(r.mesh)
  check(readSTL(stl).p.length===9*stats.triangles,'STL triangle count changed')
  if(folder) {
    const file=path.join(folder,id)
    fs.writeFileSync(file+'.stl',new Uint8Array(stl),{flag:'wx'})
    fs.writeFileSync(file+'.json',JSON.stringify(stats),{flag:'wx'})
  }
  totals.tested++
  totals.worstVolumeError=Math.max(totals.worstVolumeError,error)
  if(sweep) console.log(label,'PASS',(100*error).toFixed(8),r.movement.toFixed(8))
  else console.log(id,r.curve,stats.triangles)
}
console.log(totals)
