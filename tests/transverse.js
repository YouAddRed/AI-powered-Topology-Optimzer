(() => {
  const near=(a,b,tol=1e-9)=>{
    if(!(Math.abs(a-b)<tol*Math.max(1,Math.abs(b)))) throw Error(a+' expected '+b)
  }
  const E=2400,nu=.28,E3=900,nu13=.21,G13=310,G12=E/(2*(1+nu))
  const material={axis:2,E3,nu13,G13}
  for(const bad of [{axis:3},{axis:'2'},{axis:.5},{E3:0},{G13:-1},{G13:NaN},
    {nu13:Infinity},{nu13:null},{nu13:1},{nu13:-1},{E3:E,nu13:.6}]) {
    let rejected=false
    try { validateTransverse(E,nu,{...material,...bad}) } catch { rejected=true }
    if(!rejected) throw Error('Accepted invalid transverse input '+JSON.stringify(bad))
  }
  for(const element of ['full','incompatible']) for(const axis of [0,1,2]) {
    const pitch=2,grid={nx:1,ny:1,nz:1,pitch,E,nu,element,active:[1]}
    const fe=new Elasticity({...grid,transverse:{...material,axis}},[])
    fe.assemble([1])
    const axes=[(axis+1)%3,(axis+2)%3,axis]
    const stress=[[2,3,-4],[3,-1,5],[-4,5,4]]
    const gradient=[
      [(2+nu-4*nu13)/E,3/G12,-4/G13],
      [0,(-1-2*nu-4*nu13)/E,5/G13],
      [0,0,4/E3-nu13/E]
    ]
    const u=new Float64Array(24),force=new Float64Array(24)
    for(let n=0;n<8;n++) {
      const xyz=axes.map(d=>pitch*((n>>d)&1))
      axes.forEach((d,i)=>u[3*n+d]=dot(gradient[i],xyz))
    }
    fe.multiply(u,force)
    for(let n=0;n<8;n++) {
      const normal=axes.map(d=>2*((n>>d)&1)-1)
      axes.forEach((d,i)=>near(force[3*n+d],dot(stress[i],normal)*pitch**2/4))
    }
    const work=fe.energies(u),out={}
    near(work[0],pitch**3*gradient.reduce((sum,row,i)=>sum+dot(row,stress[i]),0))
    near(fe.fields([u],[1],work,out).stress[0],13)
    axes.forEach((d,i)=>{
      near(out.tensionMPa[d],[2,0,4][i])
      near(out.shearMPa[d],[5,Math.sqrt(34),Math.sqrt(41)][i])
    })

    const probe=u.map((_,i)=>Math.sin(i)*.001)
    function measure(model) {
      const solver=new Elasticity(model,[]),out={}
      solver.assemble([1])
      solver.multiply(probe,force)
      const fields=solver.fields([probe],[1],solver.energies(probe),out)
      return [...force,...fields.stress,...fields.strain,...out.tensionMPa,...out.shearMPa]
    }
    const reference=measure(grid)
    measure({...grid,transverse:{axis,E3:E,G13:G12,nu13:nu}}).forEach((v,i)=>near(v,reference[i]))
  }

  const active=new Uint8Array(6**3).fill(1),fixed=[],pads=[],f=new Float64Array(3*7**3)
  for(let x=0;x<=6;x++) for(let y=0;y<=6;y++) {
    fixed.push(x+7*y)
    if(x<6 && y<6) pads.push({clamped:true,code:x+6*y,d:2,center:[x+.5,y+.5,0]})
    f[3*(x+7*y+49*6)+2]=(x%6?1:.5)*(y%6?1:.5)
  }
  const cube={nx:6,ny:6,nz:6,pitch:1,active,keep:active,fill:active,pads,fixed,forces:[f],
    E,nu,element:'incompatible',transverse:{...material,nu13:0}}
  const coarse=coarseModel(cube),solver=new Elasticity(coarse,coarse.fixed)
  solver.assemble(coarse.active)
  near(solver.solve(coarse.forces[0],new Float64Array(3*4**3),1e-10).compliance,216/E3)
  const matrix=adaptiveMatrix(cube,new Uint8Array(27).fill(1,9))
  const adaptive=new BlockSolver(matrix.masterCount),v=new Float64Array(3*matrix.masterCount)
  adaptive.setMatrix(matrix.layout,matrix.values)
  near(adaptive.solve(matrix.reduce(f),v,1e-10).compliance,216/E3)
  near(supportReactions(cube,active,[matrix.expand(v)])[0].cases[0].force[2],-36)
  return 'Transverse tractions, rotated bricks, isotropic limit, reduced grids and reactions passed'
})()
