(() => {
  const part=readSTL(boreSTL())
  const c={...defaults,resolution:16,iterations:15,goal:'volume',fraction:.4,patch:.12,
    support:'wall',build:buildDefaults,loads:[{cell:[15,3,4],face:'+X',vector:[0,0,-200]}],
    ribs:{expand:true,extra:0}}
  const m=problem(c,part)
  function inHole(x,y) {return x>=60 && x<100 && y>=20 && y<60}
  if(m.total!==896) throw Error('Unexpected starting volume')
  const result=optimize(m,c)
  for(const row of result.results) if(row.rib && row.outsideMM3>0)
    throw Error('A generated rib filled '+row.outsideMM3+' mm³ of the hole')
  if(result.ribStudy.protectedCells!==128) throw Error('Missing hole in the report')
  const measured=refinedGrid(m,result.mesh)
  for(let i=0;i<measured.fill.length;i++){
    const x=(i%measured.nx+.5)*measured.pitch
    const y=(Math.floor(i/measured.nx)%measured.ny+.5)*measured.pitch
    if(inHole(x,y) && measured.fill[i]) throw Error('Finished surface crosses the hole')
  }
  const guide=[[50,35,45],[110,35,45]]
  const guided=optimize(m,{...c,ribs:{...c.ribs,guide}})
  if(guided.results.some(row=>row.outsideMM3>0)) throw Error('CSV guide bypassed the clearance check')
  const open=optimize(m,{...c,ribs:{...c.ribs,allowHoles:true}})
  const trial=open.results.find(r=>r.rib && !r.error && r.outsideMM3>0)
  if(!trial || open.ribStudy.protectedCells!==0) throw Error('Explicit permission to fill holes was ignored')
  if(open.compliance>trial.compliance*1.001) throw Error('Passed over a stiffer rib')
  return {protected:result.ribStudy.protectedCells,trialMM3:trial.outsideMM3,closedMM3:result.outsideMM3||0}
})()
