(() => {
  const c={...defaults,resolution:32,iterations:12,goal:'volume',fraction:.4,
    secondary:.5,coarseStart:true,build:buildDefaults}
  const m=problem(c)
  const steps=[]
  const r=optimize(m,c,p=>{if(p.stage==='density') steps.push(p)})
  if(steps.filter(p=>p.coarse).length!==6 || steps.length!==12 || r.history.length!==12 ||
    r.frames.some(f=>f.values.length!==m.total) || r.volumeFraction>.4 || !(r.residual<=1.05e-6))
    throw Error('Expected six coarse steps followed by six full steps')
  const replay=solveMeasured(m,c,{...m,fill:r.fill},()=>{},'design').summary
  if(Math.abs(replay.movement/r.movement-1)>1e-5 || replay.cases.length!==2) throw Error('Wrong grid in final solve')
  const reduced=coarseModel(m)
  const totals=(m,force)=>{
    const sums=[0,0,0,0,0,0],nx=m.nx+1,ny=m.ny+1
    for(let i=0;i<force.length/3;i++){
      const p=[i%nx,Math.floor(i/nx)%ny,Math.floor(i/nx/ny)]
      for(let k=0;k<3;k++) {
        const u=(k+1)%3,v=(k+2)%3
        sums[k]+=force[3*i+k]
        sums[k+3]+=m.pitch*(p[u]*force[3*i+v]-p[v]*force[3*i+u])
      }
    }
    return sums
  }
  for(const [index,force] of m.forces.entries()){
    const coarse=totals(reduced,reduced.forces[index])
    if(totals(m,force).some((v,k)=>Math.abs(v-coarse[k])>1e-6)) throw Error('Lost force or moment')
  }
  return {coarse:reduced.total,fine:m.total,residual:r.residual}
})()
