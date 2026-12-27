(() => {
  const study=(overrides={})=>{
    const c={...defaults,resolution:16,iterations:15,goal:'efficient',...overrides}
    const m=problem(c), result=optimize(m,c)
    const score=r=>c.goal==='efficient'?r.compliance*r.volumeFraction:
      c.goal==='movement'?(r.movement<=c.limit?r.volumeFraction:Infinity):r.compliance
    const rows=result.results.filter(r=>!r.error && Number.isFinite(score(r)))
    const best=Math.min(...rows.map(score))
    for(const fraction of materialTargets(m,c)) {
      const tried=result.results.filter(r=>r.target===fraction && !r.variant)
      if(new Set(tried.map(r=>r.curve)).size!==5) throw Error('Skipped curves at '+fraction)
    }
    const eligible=rows.filter(r=>score(r)<=1.01*best)
    if(!(score(result)<=1.01*best)) throw Error('Exceeded the one percent allowance')
    if(!(result.normalVariation>0 && result.normalVariation===Math.min(...eligible.map(r=>r.normalVariation))))
      throw Error('Missed the smoothest qualifying surface')
    const {choice,results}=result
    if(score(results[choice.bestIndex])!==best || results[choice.selectedIndex].volume!==result.volume)
      throw Error('Report does not identify both designs')
    if(result.residual>1.05e-5 || Math.abs(result.fields.energy.reduce((s,e)=>s+e,0)*2/result.compliance-1)>1e-4)
      throw Error('Wrong physics on the selected surface')
    if(validateMesh(surface(m,result.density,result.curve,result.fraction).mesh).volume!==result.volume)
      throw Error('Selected STL cannot be reproduced')
    return {curve:result.curve,kept:result.volumeFraction,penalty:choice.penalty,eligible:eligible.length}
  }
  const light=study({goal:'movement',limit:.0255,iterations:12})
  if(light.kept>.301) throw Error('Missed a passing shape at 30 percent')
  const side=study({goal:'movement',limit:.03154,iterations:19,dimensions:[160,30,30],secondary:.5,
    loads:[[173,0,-100],[-173,0,-100]].map(vector=>({face:'+X',cell:[15,1,1],vector}))})
  const tight={...defaults,goal:'movement',resolution:16,iterations:15,limit:.005}
  let message=''
  try { optimize(problem(tight),tight) } catch(error) { message=error.message }
  const minimum=Number(message.match(/smallest movement was ([0-9.e+-]+)/)?.[1])
  if(!(minimum>.005 && minimum<=.005039)) throw Error('Incorrect closest movement: '+message)
  return {light,side,efficient:study(),volume:study({goal:'volume',fraction:.4})}
})()
