(() => {
  const c={...defaults,resolution:16,fraction:.4,iterations:140,settle:true}
  const m=problem(c),r=optimize(m,c)
  if(r.history.length>=c.iterations || r.frames.at(-1).iter!==r.history.length)
    throw Error('Expected the solver to end its replay at the settled shape')
  const recent=r.history.slice(-7)
  if(recent.length!==7 || recent.slice(1).some((v,i)=>Math.abs(v-recent[i])>=.001*v))
    throw Error('Stopped with unsettled compliance')
  const full=optimize(m,{...c,settle:false,iterations:r.history.length})
  if(r.compliance!==full.compliance || r.volume!==full.volume || !r.paths || !r.fields.stress.some(Boolean))
    throw Error('Early stopping skipped the final checks')
  const fixed=optimize(m,{...c,settle:false,iterations:r.history.length+10})
  if(fixed.history.length!==r.history.length+10) throw Error('Fixed run stopped early')
  return {stopped:r.history.length,limit:c.iterations,compliance:r.compliance}
})()
