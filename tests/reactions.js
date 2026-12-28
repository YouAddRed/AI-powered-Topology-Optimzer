(() => {
  function near(a,b) {
    if(!(Math.abs(a-b)<1e-6*Math.max(1,Math.abs(b)))) throw Error(a+' expected '+b)
  }
  function vector(actual,expected) {
    for(let d=0;d<3;d++) near(actual[d],expected[d])
  }

  const bars={nx:1,ny:3,nz:1,pitch:2,E:1000,nu:0,active:Uint8Array.of(1,0,1),
    fixed:[0,2,4,6,8,10,12,14],pads:[
      {center:[0,2.5,.5],d:0,clamped:true,code:12},
      {center:[0,.5,.5],d:0,clamped:true,code:0}]}
  const pull=new Float64Array(48),second=new Float64Array(48)
  for(const n of bars.fixed) {
    pull[3*(n+1)]=.02
    if(n&4) second[3*(n+1)]=.01
  }
  const [strong,weak]=supportReactions(bars,[1,0,.01],[pull,second])
  vector(strong.cases[0].force,[-40,0,0])
  vector(strong.cases[0].moment,[0,-40,40])
  near(strong.cases[0].effort,40)
  near(strong.cases[1].effort,0)
  vector(weak.cases[0].force,[-.4,0,0])
  vector(weak.cases[0].moment,[0,-.4,2])
  near(weak.cases[1].effort,.2)
  near(strong.share,40/40.6)
  near(weak.share,.6/40.6)
  for(const p of supportReactions(bars,[1,0,0],[pull])) near(p.share,p.codes[0]===0?1:0)

  const wall=(y,z)=>({cell:[0,y,z],face:'-X'})
  const end=(y,f)=>({cell:[7,y,1],face:'+X',vector:[0,0,f]})
  const supports=[wall(2,2),wall(4,0),wall(0,0),wall(1,1),wall(0,0),{cell:[0,0,0],face:'-Z'}]
  const m=problem({...defaults,dimensions:[16,10,8],resolution:8,patch:.02,
    points:{supports},loads:[end(1,80),end(3,-80)],secondary:.5})
  const fill=Float32Array.from(m.active,(_,i)=>i===1?0:.25+(i%4)/4)
  const fe=new Elasticity(m,m.fixed)
  fe.assemble(fill)
  const solutions=m.forces.map(f=>{
    const u=new Float64Array(f.length)
    fe.solve(f,u,1e-11)
    return u
  })
  const patches=supportReactions(m,fill,solutions)
  if(patches.length!==2 || patches[0].codes.join()!=='0,4,288,576' || patches[1].codes.join()!=='192')
    throw Error('Incorrect groups of fixed faces')
  vector(patches[0].center,[.125,1.25,1.125])
  vector(patches[1].center,[0,4.5,.5])
  near(patches[0].share+patches[1].share,1)
  const sum=(k,field)=>patches[0].cases[k][field].map((v,d)=>v+patches[1].cases[k][field][d])
  vector(sum(0,'force'),[0,0,0])
  vector(sum(0,'moment'),[320,0,0])
  vector(sum(1,'force'),[0,-40,0])
  vector(sum(1,'moment'),[120,0,-640])
  if(!patches.every(p=>p.cases[0].effort>Math.hypot(...p.cases[0].force)))
    throw Error('Opposing nodal forces lost from support effort')
  return 'Partial stiffness, weak supports, shared nodes, force and moment balance passed'
})()
