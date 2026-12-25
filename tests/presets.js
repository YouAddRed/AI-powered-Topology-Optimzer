(() => {
  const cases=[
    {...defaults,resolution:16},
    {...defaults,resolution:24},
    {...defaults,dimensions:[100,80,46],support:'corners',face:'+Z',fraction:.24,patch:.34,resolution:16},
    {...defaults,dimensions:[60,36,100],support:'base',face:'+Z',direction:'+X',patch:.42,fraction:.33,resolution:16},
    {...defaults,resolution:32,fraction:.4,userSTL:true}
  ]
  const out=[]
  let rejected=false
  const body=readSTL(exampleSTL())
  try {
    problem({...defaults,resolution:16,fraction:.4},body)
  } catch(e) {rejected=e.message.includes('separate solids')}
  if(!rejected) throw Error('The coarse import must detect lost struts')
  for(const c of cases) {
    try {
      const m=problem(c,c.userSTL?body:null)
      const res=optimize(m,c)
      out.push([c.support,c.resolution,res.curve,res.results.filter(r=>!r.error).length])
    } catch(e) {out.push([c.support,c.resolution,e.message])}
  }
  if(out.some(row=>row.length<4)) throw Error(JSON.stringify(out))
  return out
})()
