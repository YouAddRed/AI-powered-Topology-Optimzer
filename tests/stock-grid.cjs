'use strict'
const {readFileSync}=require('node:fs')
const assert=require('node:assert/strict')
const vm=require('node:vm')
vm.runInThisContext(readFileSync('Forma3D.html','utf8').split('<script id="engine">')[1].split('</script>')[0])

function faceWeights(n,pitch,center) {
  const weights=new Float64Array(n+1)
  for(let i=0;i<n;i++) {
    const lo=Math.max(i*pitch,center-6),hi=Math.min((i+1)*pitch,center+6)
    if(hi<=lo) continue
    const t=(lo+hi)/(2*pitch)-i
    weights[i]+=(1-t)*(hi-lo)/12
    weights[i+1]+=t*(hi-lo)/12
  }
  return weights
}

function measure(name,stl,resolution) {
  const config={...defaults,dimensions:stl.dims,resolution,largeGrid:'workstation',multigrid:true}
  const m=problem(config,stl)
  const {nx,ny,nz,active,pitch}=m
  const bore=name==='Bore'
  const yLoad=faceWeights(ny,pitch,bore?40:30),zLoad=faceWeights(nz,pitch,bore?40:100)
  const f=new Float64Array(3*(nx+1)*(ny+1)*(nz+1))
  for(let z=0;z<=nz;z++) for(let y=0;y<=ny;y++) {
    const force=-200*yLoad[y]*zLoad[z]
    if(!force) continue
    assert.equal(active[nx-1+nx*(y+ny*z)],1)
    f[3*(nx+(nx+1)*(y+(ny+1)*z))+2]=force
  }
  assert.ok(Math.abs(f.reduce((a,b)=>a+b)+200)<1e-9)
  const mid=Math.floor(ny/2)
  let featureMM=Infinity
  if(bore) {
    for(let z=0;z<nz;z++) {
      const offset=nx*(mid+ny*z)
      let left=nx/2,right=left
      while(left>0 && !active[offset+left-1]) left--
      while(right<nx && !active[offset+right]) right++
      assert.ok(left>0 && left<right && right<nx,'Through-bore lost')
      featureMM=Math.min(featureMM,(right-left)*pitch)
    }
  } else {
    let count=0
    for(let z=0;z<nz;z++) count+=active[nx-1+nx*(mid+ny*z)]
    featureMM=count*pitch
  }
  const fe=new Elasticity(m,m.fixed)
  fe.assemble(active)
  const {residual,compliance}=fe.solve(f,new Float64Array(f.length),1e-7,4800)
  assert.ok(residual<=1.05e-7 && compliance>0)
  return {name,resolution,featureMM,errorMM:Math.abs(featureMM-40),movement:compliance/200,residual}
}

for(const name of ['Bracket','Bore']) {
  const stl=readSTL(Uint8Array.from(readFileSync('examples/'+name+'.stl')).buffer)
  const rows=[84,88,96,128].map(n=>measure(name,stl,n))
  for(const row of rows) console.log(JSON.stringify({...row,relativeError:Math.abs(row.movement/rows.at(-1).movement-1)}))
}
