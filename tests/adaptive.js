(() => {
  const near=(a,b)=>{
    if(!(Math.abs(a-b)<1e-10*Math.max(1,Math.abs(a),Math.abs(b)))) throw Error(a+' differs from '+b)
  }
  const node=(x,y,z)=>x+5*(y+5*z),cell=(x,y,z)=>x+4*(y+4*z)
  const sample=n=>Float64Array.from({length:n},(_,i)=>Math.sin(i*.73)+.2*Math.cos(i*i*.17))
  const fill=Float64Array.from({length:64},(_,i)=>.05+.95*((i*73)%101)/100)
  fill[cell(1,1,1)]=0
  fill[cell(2,0,0)]=0
  const split=new Uint8Array(8)

  function check(fractions,fixed,expected,element,bending=false) {
    const grid={nx:4,ny:4,nz:4,pitch:1.7,E:2370,nu:.29,fill:fractions,fixed,element,
      active:Uint8Array.from(fractions,v=>v>0)}
    const matrix=adaptiveMatrix(grid,split,bending),fine=new Elasticity(grid,fixed)
    fine.assemble(fractions)
    if(expected!=null) near(matrix.masterCount,expected)
    const x=sample(3*matrix.masterCount),u=matrix.expand(x),f=sample(3*125)
    const initial=matrix.initial(u)
    for(let i=0;i<x.length;i++) near(initial[i],x[i])
    const reused=matrix.expand(initial,new Float64Array(u.length).fill(NaN))
    for(let i=0;i<u.length;i++) near(reused[i],u[i])
    near(u.length,f.length)
    for(const n of fixed) for(let d=0;d<3;d++) near(u[3*n+d],0)
    near(dot(u,f),dot(x,matrix.reduce(f)))

    // Compare every reduced force component with the uniform-grid operator.
    const y=new Float64Array(x.length),full=new Float64Array(u.length)
    const solver=new BlockSolver(matrix.masterCount)
    solver.setMatrix(matrix.layout,matrix.values)
    solver.multiply(x,y)
    fine.multiply(u,full)
    const reference=matrix.reduce(full)
    for(let i=0;i<y.length;i++) near(y[i],reference[i])
    near(dot(x,y),dot(fractions,fine.energies(u)))
    if(!fixed.length) {
      const translation=x.map((_,i)=>[2,-1,3][i%3])
      solver.multiply(translation,y)
      for(const v of y) near(v,0)
    }
    return matrix
  }

  // Exercise edge, face and center interpolation on a coarse parent, including
  // its shared face with a refined neighbor. The direction order is x, y, z.
  function interpolate(matrix) {
    const u=matrix.expand(sample(matrix.masterCount*3))
    const at=(x,y,z)=>u[3*node(x,y,z)+1]
    near(at(2,1,0),(at(2,0,0)+at(2,2,0))/2)
    near(at(2,1,1),(at(2,0,0)+at(2,2,0)+at(2,0,2)+at(2,2,2))/4)
    near(at(3,1,1),(at(2,0,0)+at(2,2,0)+at(2,0,2)+at(2,2,2)+
      at(4,0,0)+at(4,2,0)+at(4,0,2)+at(4,2,2))/8)
  }
  const coarse=check(fill,[],27)
  interpolate(coarse)
  // A quadratic displacement is determined by the 27 corners and 54 edge midpoints.
  const bent=check(new Float64Array(64).fill(1),[],81,'incompatible',true)
  const quadratic=(x,y,z)=>x*x-3*y*y+z*z+x*z-2*z*y+5
  const dofs=[]
  for(let z=0;z<5;z++) for(let y=0;y<5;y++) for(let x=0;x<5;x++)
    if((x%2)+(y%2)+(z%2)<2) dofs.push(0,quadratic(x,y,z),0)
  const field=bent.expand(dofs)
  for(let z=0;z<5;z++) for(let y=0;y<5;y++) for(let x=0;x<5;x++)
    near(field[3*node(x,y,z)+1],quadratic(x,y,z))
  split[0]=split[7]=1
  const fixed=[0,1,5,6]
  check(fill,fixed,null,'incompatible',true)
  // Each opposing refined corner adds seven independent fine nodes.
  const mixed=check(fill,fixed,27+14-fixed.length)
  check(fill,fixed,mixed.masterCount,'incompatible')
  interpolate(mixed)
  split.fill(1)
  check(fill,fixed,125-fixed.length)

  split.fill(0)
  split[1]=1
  for(const contact of [false,true]) {
    const face=new Float64Array(64)
    face[cell(contact?1:0,0,0)]=face[cell(2,0,0)]=1
    const matrix=check(face,[],8+(contact?4:7))
    const load=new Float64Array(375)
    load[3*node(2,1,1)]=1
    const force=matrix.reduce(load)
    near(dot(force,force),contact ? .25 : 1)
    const displacement=matrix.expand(force)
    near(displacement[3*node(2,1,1)],contact ? .25 : 1)
    for(const y of [0,2]) for(const z of [0,2])
      near(displacement[3*node(2,y,z)],contact ? .25 : 0)
  }

  const sparse=new Float64Array(64)
  sparse[0]=.2
  sparse[cell(2,2,0)]=.7
  sparse[cell(2,2,2)]=.4
  split.fill(0)
  split[3]=split[7]=1
  check(sparse,[],8+7+7)
  const edge=check(sparse,[0],7+7+7)
  check(sparse,[0],null,'incompatible',true)
  const u=edge.expand(new Float64Array(3*edge.masterCount).fill(1))
  near(u[3*node(1,0,0)],.5)
  near(u[3*node(1,1,0)],.75)
  near(u[3*node(1,1,1)],.875)
  near(u[3*node(4,4,4)],0)
  const f=new Float64Array(u.length)
  f[3*node(2,2,1)]=1
  near(dot(edge.reduce(f),edge.reduce(f)),1)
  sparse[cell(1,1,0)]=.2
  const touching=check(sparse,[0],7+6+7)
  near(dot(touching.reduce(f),touching.reduce(f)),.5)
  // A fixed center removes the only coupling to the opposite coarse corner.
  sparse.fill(0)
  sparse[0]=.5
  check(sparse,[node(1,1,1)],7)

  function checkLinearFieldAcrossCoarseFineInterface(element) {
    const E=3500,nu=.3,h=1.5,stretch=.001
    const fill=new Float64Array(64).fill(1)
    const grid={nx:4,ny:4,nz:4,pitch:h,E,nu,fill,fixed:[],element}
    const matrix=adaptiveMatrix(grid,Uint8Array.from({length:8},(_,i)=>i%2))
    const solver=new BlockSolver(matrix.masterCount)
    solver.setMatrix(matrix.layout,matrix.values)
    for(const axial of [false,true]) {
      const u=new Float64Array(375),independent=u.slice(),force=u.slice()
      for(let z=0;z<=4;z++) for(let y=0;y<=4;y++) for(let x=0;x<=4;x++) {
        const n=3*node(x,y,z)
        const field=axial ? [x,-nu*y,-nu*z] : [1+y-2*z,3+z-x,2+2*x-y]
        for(let k=0;k<3;k++) u[n+k]=field[k]*h*stretch
        if(x>2 || !((x|y|z)&1)) independent.set(u.subarray(n,n+3),n)
        if(axial && (x===0 || x===4)) {
          const area=(y===0 || y===4 ? .5 : 1)*(z===0 || z===4 ? .5 : 1)*h*h
          force[n]=(x===0?-1:1)*area*E*stretch
        }
      }
      const a=matrix.reduce(independent),b=new Float64Array(a.length)
      matrix.expand(a).forEach((v,i)=>near(v,u[i]))
      solver.multiply(a,b)
      matrix.reduce(force).forEach((v,i)=>near(v,b[i]))
    }
  }
  checkLinearFieldAcrossCoarseFineInterface()
  checkLinearFieldAcrossCoarseFineInterface('incompatible')
  return {coarse:coarse.masterCount,mixed:mixed.masterCount,sparse:edge.masterCount}
})()
