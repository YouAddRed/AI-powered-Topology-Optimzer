(() => {
  function check(ok,msg){ if(!ok) throw Error(msg) }
  function fail(grid,expected){
    let error=''
    try {checkConnected(grid)} catch(e) {error=e.message}
    check(error.includes(expected),expected+' was not diagnosed: '+error)
  }
  for (const [index,label] of [[4,'edge'],[13,'corner'],[26,'separate solids']]) {
    const active=new Uint8Array(27)
    active[0]=active[index]=1
    fail({nx:3,ny:3,nz:3,active},label)
  }
  const c={...defaults,dimensions:[20,8,8],resolution:20,patch:.1,face:'-X',support:'base'}
  const m=problem(c)
  const density=Float32Array.from(m.active,(_,i)=>{
    const x=i%20,y=Math.floor(i/20)%8,z=Math.floor(i/160)
    return x<5 ? 1-.08*x : x>=14 && x<=16 && y>=2 && y<=5 && z>=4 && z<=6 ? 1 : 0
  })
  const noPads={...m,pads:[]}
  const raw=surface(noPads,density,'Gaussian',.26)
  let disconnected=false
  try { validateMesh(raw.mesh) } catch(error){ disconnected=error.message.includes('separate shells') }
  check(disconnected,'The unfiltered fixture must have an island')
  const {mesh,fill,trimmed}=surface(m,density,'Gaussian',.26)
  const stats=validateMesh(mesh)
  check(trimmed && fitsVolume(stats.volume/m.total,.26),'Removing the island changed the target volume')
  check(fill.every((v,i)=>i%20<13 || Math.floor(i/160)<3 || !v),'Floating cells reached the mesh')
  const paths=traceContacts(m,fill)
  check(paths.fixed>0 && paths.loaded>0,'Missing contact path')
  const pad=m.pads.find(p=>!p.clamped)
  fill[Math.floor(pad.code/6)]=0
  let reason=''
  try {traceContacts(m,fill)} catch(error) {reason=error.message}
  check(reason.includes('contact'),'Lost force did not stop the solve')
  return {paths,volume:stats.volume}
})()
