(() => {
  const c={...defaults,dimensions:[96,36,42],goal:'volume',fraction:.45,
    curve:'Cubic B-spline',resolution:16,iterations:10,patch:.12,
    loads:[{face:'+X',u:.25,v:.64,vector:[9,-15,-160]}],symmetry:'Y'}
  const original=problem({...c,symmetry:undefined})
  const m=problem(c)
  if(!m.mirror) throw Error('No mirror plane')
  if(m.forces[0].some((v,i)=>v!==original.forces[0][i])) throw Error('Mirrored a force')
  for(const [a,b] of [['Y',1],['Z',2],['X',0]]) {
    const study={...c,symmetry:a}
    const setup=problem(study),r=optimize(setup,study),{positions,indices}=r.mesh
    const {pairs}=setup.mirror
    if(r.density.some((v,i)=>v!==r.density[pairs[i]]) || r.fill.some((v,i)=>Math.abs(v-r.fill[pairs[i]])>1e-6))
      throw Error('Uneven material on axis '+a)
    const span=[m.nx,m.ny,m.nz][b]*m.pitch
    const signature=(i,flip)=>[0,1,2].map(d=>Math.round((flip && b===d ? span-positions[3*i+d]:positions[3*i+d])*1000)).join(',')
    const verts=new Set(Array.from(indices,i=>signature(i,false)))
    for(const i of indices) if(!verts.has(signature(i,true))) {
      const p=positions.slice(3*i,3*i+3)
      if(!positions.some((_,k)=>k%3===0 && p.every((v,d)=>Math.abs((b===d ? span-v : v)-positions[k+d])<.0001)))
        throw Error('Missing mirrored vertex on '+a)
    }
    if(!r.paths || !(r.residual<1.05e-6) || r.volumeFraction>study.fraction) throw Error('Invalid mirrored design')
  }
  const conflicting={...c,build:{...buildDefaults,direction:'-Y',layerFilter:true}}
  if(!/layer filter/i.test(applyContacts(designGrid(conflicting),conflicting).issue))
    throw Error('One-way filter accepted along the mirror axis')
  const center=2+5*2+25*2
  for(const [bit,stride] of [[1,1],[2,5],[4,25]]) {
    const seed=new Uint8Array(125)
    seed[center]=1
    for(const sign of [-1,1]) {
      const field=new Float64Array(125).fill(-1)
      const low=center+sign*31,high=low-sign*2*stride
      field[center]=field[low]=field[high]=1
      trimIslands(field,seed,5,25,{bit,stride,mid:2,size:5})
      if((field[low]>0)!==(sign<0) || field[high]!==field[low])
        throw Error('Invalid center-plane diagonal on axis bit '+bit)
    }
  }
  const uneven={...c,regions:[{kind:'empty',min:[30,0,12],max:[36,6,18]}]}
  if(!/symmetr/i.test(applyContacts(designGrid(uneven),uneven).issue)) throw Error('Asymmetric clearance was accepted')
  return 'Even and odd grids, original force, matched vertices and cell volume, conflict detection passed'
})()
