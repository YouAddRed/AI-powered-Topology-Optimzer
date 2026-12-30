const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const {performance} = require('node:perf_hooks')
vm.runInThisContext(fs.readFileSync('src/solid.js','utf8'), {filename:'src/solid.js'})

// Solid beam clamped at x=0, unit transverse load distributed over x=16.
const nx=16, ny=6, nz=4, tol=1e-8
const size=3*(nx+1)*(ny+1)*(nz+1)
const vector=()=>new Float64Array(size)
const f=vector()
for(let i=3*nx;i<size;i+=3*(nx+1)) f[i+2]=-1/((ny+1)*(nz+1))

function beam(pitch) {
  const x=nx/pitch, y=ny/pitch, z=nz/pitch
  const active=new Uint8Array(x*y*z).fill(1)
  const fixed=Array.from({length:(y+1)*(z+1)},(_,i)=>i*(x+1))
  const fe=new Elasticity({nx:x,ny:y,nz:z,pitch,E:1000,nu:0.3,active},fixed)
  fe.assemble(Float64Array.from(active))
  return fe
}

// Dense Cholesky is viable only on this small coarse grid. Drop clamped DOFs.
function factor(coarse,free) {
  const n=free.length, a=new Float64Array(n*n)
  const e=new Float64Array(coarse.inv.length), col=e.slice()
  for(let j=0;j<n;j++) {
    e[free[j]]=1
    coarse.multiply(e,col)
    e[free[j]]=0
    for(let i=j;i<n;i++) {
      let s=col[free[i]]
      for(let k=0;k<j;k++) s-=a[i*n+k]*a[j*n+k]
      if(i===j) assert(s>0)
      a[i*n+j]=i===j?Math.sqrt(s):s/a[j*n+j]
    }
  }
  return b=>{
    for(let i=0;i<n;i++) {
      for(let j=0;j<i;j++) b[i]-=a[i*n+j]*b[j]
      b[i]/=a[i*n+i]
    }
    for(let i=n-1;i>=0;i--) {
      for(let j=i+1;j<n;j++) b[i]-=a[j*n+i]*b[j]
      b[i]/=a[i*n+i]
    }
  }
}

function twoGrid(fe) {
  const coarse=beam(2), free=[], index=new Int32Array(coarse.inv.length)
  for(let i=0;i<index.length;i++) {
    if(Math.floor(i/3)%(nx/2+1)) index[i]=free.push(i)-1
  }
  const solve=factor(coarse,free), b=new Float64Array(free.length)
  // Trilinear P. Midpoints average their two neighbors along each odd axis.
  const fine=[], parent=[], weight=[]
  for(let z=0;z<=nz;z++) for(let y=0;y<=ny;y++) for(let x=1;x<=nx;x++) {
    const i=3*(x+(nx+1)*(y+(ny+1)*z))
    for(let Z=z>>1;Z<=Math.ceil(z/2);Z++)
      for(let Y=y>>1;Y<=Math.ceil(y/2);Y++)
        for(let X=Math.max(1,x>>1);X<=Math.ceil(x/2);X++) {
          fine.push(i)
          parent.push(index[3*(X+(nx/2+1)*(Y+(ny/2+1)*Z))])
          weight.push(0.5**(x%2+y%2+z%2))
        }
  }
  // Additive SPD preconditioner D^-1 + P Kc^-1 P^T.
  return (r,out)=>{
    b.fill(0)
    for(let k=0;k<fine.length;k++) for(let d=0;d<3;d++)
      b[parent[k]+d]+=weight[k]*r[fine[k]+d]
    solve(b)
    for(let i=0;i<size;i++) out[i]=r[i]*fe.inv[i]
    for(let k=0;k<fine.length;k++) for(let d=0;d<3;d++)
      out[fine[k]+d]+=weight[k]*b[parent[k]+d]
  }
}

function pcg(fe,apply,u) {
  const r=f.slice(), z=vector(), p=vector(), ap=vector()
  const stop=tol*tol*dot(f,f)
  apply(r,z)
  p.set(z)
  let rz=dot(r,z)
  for(let step=1;step<=1400;step++) {
    fe.multiply(p,ap)
    const alpha=rz/dot(p,ap)
    for(let i=0;i<size;i++) {
      u[i]+=alpha*p[i]
      r[i]-=alpha*ap[i]
    }
    if(dot(r,r)<=stop) return step
    apply(r,z)
    const next=dot(r,z), beta=next/rz
    for(let i=0;i<size;i++) p[i]=z[i]+beta*p[i]
    rz=next
  }
  throw Error('Two-grid PCG failed to converge')
}

const fe=beam(1)
function measure(name,solve,setupMs=0) {
  const u=vector(), r=vector(), times=[]
  let steps
  for(let trial=0;trial<6;trial++) {
    u.fill(0)
    const t=performance.now()
    steps=solve(u)
    if(trial) times.push(performance.now()-t)
  }
  fe.multiply(u,r)
  for(let i=0;i<size;i++) r[i]-=f[i]
  const residual=Math.sqrt(dot(r,r)/dot(f,f)), compliance=dot(f,u)
  const medianMs=times.sort((a,b)=>a-b)[2]
  console.log(name,{steps,residual,compliance,medianMs,setupMs})
  assert(residual<=tol)
  return compliance
}
const base=measure('Jacobi',u=>fe.solve(f,u,tol).steps)
const start=performance.now(), applyGrid=twoGrid(fe)
const test=measure('Two-grid',u=>pcg(fe,applyGrid,u),performance.now()-start)
assert(Math.abs(test/base-1)<1e-7)
