'use strict'
const assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm')
vm.runInThisContext(fs.readFileSync(require.resolve('../src/solid.js'),'utf8'),{filename:'solid.js'})

const L=96, side=12, area=side**2, inertia=side**4/12, F=10, E=3500, nu=.3
const axial=F*L/(E*area), bending=F*L**3/(3*E*inertia)
const patch={x0:12,x1:48,z0:9,z1:12}
const centroidX=(patch.x0+patch.x1)/2,offsetZ=(patch.z0+patch.z1-side)/2
const patchStress=-F*(L-centroidX)*offsetZ/inertia
const uniform=(n,h)=>Array(n).fill(h)
const sum=xs=>xs.reduce((a,b)=>a+b,0)
const relative=(a,b)=>Math.abs(a/b-1)

function gradedWidths(cap) {
  let lo=0,hi=64,widths
  for(let i=0;i<55;i++) {
    const start=(lo+hi)/2
    widths=Array.from({length:64},(_,x)=>Math.min(2,Math.max(1,cap**(x-start))))
    if(sum(widths)>L) lo=start
    else hi=start
  }
  return widths
}
const cases=[
  ['uniform',uniform(64,1.5),1],
  ['abrupt',[...uniform(32,1),...uniform(32,2)],2],
  ...[1.10,1.15,1.20].map(cap=>['cap '+cap.toFixed(2),gradedWidths(cap),cap])
]

const unit=brickMatrix(1,E,nu)
function rectangularBrick(dx,h) {
  const {mu,lambda}=unit, volume=dx*h*h
  const gradients=unit.gradients.map(g=>g.map(([x,y,z])=>[x/dx,y/h,z/h]))
  const K=new Float64Array(24*24)
  for(const g of gradients) for(let a=0;a<24;a++) for(let b=0;b<24;b++) {
    const u=g[Math.floor(a/3)],v=g[Math.floor(b/3)],i=a%3,j=b%3
    K[24*a+b]+=volume/8*(lambda*u[i]*v[j]+mu*(u[j]*v[i]+(i===j?dot(u,v):0)))
  }
  if(dx===h) {
    const cube=brickMatrix(h,E,nu).K
    assert.ok(K.every((k,i)=>Math.abs(k-cube[i])<1e-9))
  }
  return {K,gradients,volume}
}

function meanPatchAxialStress(solver,sections,n,u) {
  const v=new Float64Array(24),nx=sections.length,h=side/n
  let x=0,total=0,volume=0
  for(const [i,cell] of sections.entries()) {
    const mid=x+cell.dx/2
    x+=cell.dx
    if(mid<patch.x0 || mid>patch.x1) continue
    for(let z=patch.z0/h;z<patch.z1/h;z++) for(let y=0;y<n;y++) {
      solver.cells.displacements(i+nx*(y+n*z),u,v)
      for(const g of cell.gradients) {
        let sigma=0
        for(let a=0;a<8;a++) for(let d=0;d<3;d++)
          sigma+=(unit.lambda+(d===0?2*unit.mu:0))*v[3*a+d]*g[a][d]
        total+=cell.volume*sigma/8
      }
      volume+=cell.volume
    }
  }
  assert.ok(relative(volume,(patch.x1-patch.x0)*side*(patch.z1-patch.z0))<1e-12)
  return total/volume
}

function beam(name,widths,cap,n=8) {
  const nx=widths.length,h=side/n,active=new Uint8Array(nx*n*n).fill(1)
  const ratios=widths.slice(1).map((w,i)=>w/widths[i]),maxRatio=Math.max(...ratios)
  assert.ok(ratios.every(r=>r>=1 && r<=cap+1e-12))
  if(cap>1) assert.ok(widths[0]===1 && widths.at(-1)===2 && Math.abs(maxRatio-cap)<1e-12)
  if(n===8) assert.equal(active.length,4096)
  const bricks=new Map(Array.from(new Set(widths),dx=>[dx,{dx,...rectangularBrick(dx,h)}]))
  const sections=widths.map(dx=>bricks.get(dx))
  const volume=sum(sections.map(cell=>cell.volume))*n*n
  assert.ok(relative(volume,L*area)<1e-12)

  const solver=new Elasticity({nx,ny:n,nz:n,pitch:h,E,nu,active,multigrid:true},[])
  const {block,slots,values,full}=solver, {elements}=solver.cells
  for(let e=0;e<active.length;e++) {
    const {K}=sections[e%nx]
    for(let a=0;a<8;a++) for(let b=a;b<8;b++) {
      const k=block[14*(elements[8*e+a]/3)+slots[8*a+b]]
      for(let i=0;i<3;i++) for(let j=0;j<3;j++)
        values[k+3*i+j]+=K[(3*a+i)*24+3*b+j]
    }
  }
  solver.setMatrix(full,values)
  const node=(x,y,z)=>3*(x+(nx+1)*(y+(n+1)*z))
  function solve(axis) {
    const f=new Float64Array(solver.inv.length),u=new Float64Array(f.length),fixed=[]
    for(let z=0;z<=n;z++) for(let y=0;y<=n;y++) {
      const root=node(0,y,z)
      fixed.push(root)
      if(axis===2) fixed.push(root+1,root+2)
      if(y<n && z<n) for(let a=0;a<4;a++)
        f[node(nx,y+(a&1),z+(a>>1))+axis]+=F*h*h/(4*area)
    }
    assert.ok(Math.abs(sum(f)-F)<1e-11)
    if(axis===0) {
      const center=node(0,n/2,n/2)
      fixed.push(center+1,center+2,node(0,n,n/2)+2)
    }
    solver.normal=fixed
    solver.cycleReady=solver.gridCycle.update(full,values,solver.inv,fixed)
    const {residual,compliance}=solver.solve(f,u,1e-8,3000)
    assert.ok(residual<=1.05e-8)
    solver.normal=null
    const forces=new Float64Array(f.length)
    solver.multiply(u,forces)
    const force=[0,0,0],moment=[0,0,0]
    for(let z=0;z<=n;z++) for(let y=0;y<=n;y++) {
      const i=node(0,y,z),dy=y*h-side/2,dz=z*h-side/2
      for(let d=0;d<3;d++) force[d]+=forces[i+d]
      moment[0]+=dy*forces[i+2]-dz*forces[i+1]
      moment[1]+=dz*forces[i]
      moment[2]-=dy*forces[i]
    }
    force[axis]+=F
    if(axis===2) moment[1]-=F*L
    assert.ok(Math.hypot(...force)<1e-6*F && Math.hypot(...moment)<1e-6*F*L)
    return {tip:compliance/F,stress:meanPatchAxialStress(solver,sections,n,u),residual}
  }
  const stretch=solve(0),bend=solve(2)
  const axialError=relative(stretch.tip,axial)
  assert.ok(axialError<1e-7 && relative(stretch.stress,F/area)<1e-7)
  assert.ok(relative(bend.tip,bending)<.01)
  assert.ok(relative(bend.stress,patchStress)<.02)
  return {name,elements:active.length,maxRatio,transitions:ratios.filter(r=>r>1).length,
    volume,axialError,tip:bend.tip,stress:bend.stress,residual:Math.max(stretch.residual,bend.residual)}
}

const fine=beam('fine',uniform(128,.75),1,16)
const results=cases.map(args=>beam(...args))
for(const r of results) {
  assert.ok(relative(r.tip,fine.tip)<.01 && relative(r.stress,fine.stress)<.01)
}
console.log('Euler-Bernoulli bending (mm)',bending,'axial (mm)',axial)
console.table([...results,fine].map(r=>({
  mesh:r.name,cells:r.elements,mm3:Math.round(r.volume),ratio:r.maxRatio.toFixed(4),transitions:r.transitions,
  axialRelError:r.axialError.toExponential(2),bendMm:r.tip.toFixed(8),
  'fine%':(100*relative(r.tip,fine.tip)).toFixed(4),'EB%':(100*relative(r.tip,bending)).toFixed(4),
  sigmaXMPa:r.stress.toFixed(6),'sigmaFine%':(100*relative(r.stress,fine.stress)).toFixed(4),
  residual:r.residual.toExponential(2)
})))
