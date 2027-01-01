'use strict'

function validateTransverse(E,nu,transverse) {
  if(transverse!=null) transverseLaw(E,nu,transverse)
  return transverse
}

function transverseLaw(E,nu,{axis,E3,nu13,G13}) {
  if(![0,1,2].includes(axis)) throw Error('Choose an X, Y or Z print axis for the material.')
  if(![E,nu,E3,nu13,G13].every(Number.isFinite) || E<=0 || E3<=0 || G13<=0)
    throw Error('Enter finite material values and positive elastic and shear moduli.')
  const nu31=nu13*(E3/E), d=1-nu-2*nu13*nu31
  const G12=E/(2*(1+nu)), C11=E/(2*d)+G12, C12=E/(2*d)-G12
  const C13=nu31*E/d, C33=(1-nu)*E3/d
  if(!(nu>-1 && d>0 && C11>Math.abs(C12) && C33>0 && C11+C12>2*C13*(C13/C33)
    && [C11,C13,C33].every(Number.isFinite)))
    throw Error('Unstable material. Check the Poisson ratios and the through-layer modulus.')
  const C=[[C11,C12,C12],[C12,C11,C12],[C12,C12,C11]]
  const G=[[0,G12,G12],[G12,0,G12],[G12,G12,0]]
  C[axis][axis]=C33
  for(let i=0;i<3;i++) if(i!==axis) {
    C[i][axis]=C[axis][i]=C13
    G[i][axis]=G[axis][i]=G13
  }
  return {C,G}
}

// Corner bits select x, y and z. Coordinates are mm, forces N and E in N/mm².
function brickMatrix(h, E, nu, element, transverse) {
  const law=transverse==null ? null : transverseLaw(E,nu,transverse)
  const mu=E/(2*(1+nu)), lambda=law ? 0 : 2*mu*nu/(1-2*nu)
  const size=element==='incompatible'?33:24
  const stiffness=new Float64Array(size*size)
  const sign=(i,d)=>((i>>d)&1)*2-1
  const gradients=[]
  for(let q=0;q<8;q++) {
    const grad=Array.from({length:8},(_,i)=>[0,1,2].map(d=>{
      let x=sign(i,d)/(4*h)
      for(let k=0;k<3;k++) if(k!==d) x*=1+sign(i,k)*sign(q,k)/Math.sqrt(3)
      return x
    }))
    if(size>24) for(let d=0;d<3;d++) {
      const mode=[0,0,0]
      mode[d]=-4*sign(q,d)/(h*Math.sqrt(3))
      grad.push(mode)
    }
    gradients.push(grad)
    for(let a=0;a<size;a++) for(let b=0;b<size;b++){
      const u=grad[(a/3)|0], v=grad[(b/3)|0], i=a%3, j=b%3
      if(law) {
        const {C,G}=law
        let shear=G[i][j]*u[j]*v[i]
        if(i===j) for(let d=0;d<3;d++) shear+=G[i][d]*u[d]*v[d]
        stiffness[a*size+b]+=h**3/8*(C[i][j]*u[i]*v[j]+shear)
        continue
      }
      const dot=u[0]*v[0]+u[1]*v[1]+u[2]*v[2]
      stiffness[a*size+b]+=h**3/8*(lambda*u[i]*v[j]+mu*(u[j]*v[i]+(i===j?dot:0)))
    }
  }
  if(size===24) return {K:stiffness,gradients,mu,lambda,law}
  const modes=[]
  for(let i=24;i<size;i++) {
    const row=stiffness.subarray(i*size,i*size+24)
    modes.push(row.map(value=>-value/stiffness[i*size+i]))
  }
  const K=new Float64Array(24*24)
  for(let a=0;a<24;a++) for(let b=a;b<24;b++){
    let value=stiffness[a*size+b]
    for(let i=0;i<modes.length;i++) value+=stiffness[a*size+24+i]*modes[i][b]
    K[a*24+b]=K[b*24+a]=value
  }
  return {K,gradients,mu,lambda,modes,law}
}

function dot(a,b) {
  let sum=0
  for(let i=0;i<a.length;i++) sum+=a[i]*b[i]
  return sum
}

let blockModule
function blockWorkspace(nodes,blocks) {
  if(typeof blockWasm!=='string' || blockModule===null) return null
  try {
    blockModule ??= new WebAssembly.Module(Uint8Array.from(atob(blockWasm),c=>c.charCodeAt(0)))
    const {memory,__heap_base,multiply}=new WebAssembly.Instance(blockModule).exports
    const k=__heap_base.value,x=k+8*9*blocks,y=x+8*3*nodes
    const row=y+8*3*nodes,column=row+4*(nodes+1)
    const extra=column+4*blocks-memory.buffer.byteLength
    if(extra>0) memory.grow(Math.ceil(extra/65536))
    const {buffer}=memory
    let loaded
    function view(n,b) {
      const layout={rows:new Int32Array(buffer,row,n+1),columns:new Int32Array(buffer,column,b)}
      return {
        view,layout,
        values:new Float64Array(buffer,k,9*b),
        p:new Float64Array(buffer,x,3*n),Ap:new Float64Array(buffer,y,3*n),
        multiply:()=>multiply(n,row,column,k,x,y),
        load(next) {
          if(next!==layout && next!==loaded) {
            layout.rows.set(next.rows)
            layout.columns.set(next.columns)
          }
          loaded=next
        }
      }
    }
    return view(nodes,blocks)
  } catch {
    blockModule=null
    return null
  }
}

class BlockSolver {
  constructor(count,normal=null,workspace=null,owner=null) {
    this.normal=normal
    this.workspace=workspace
    // Full and mirrored solves alternate. Assembly resets inv and each
    // solve overwrites its scratch vectors before reading them.
    const vector=buffer=>buffer?.subarray(0,3*count) ?? new Float64Array(3*count)
    this.inv=vector(owner?.inv)
    this.tmp=[vector(owner?.tmp[0]),vector(owner?.tmp[1]),
      workspace?.p ?? vector(owner?.tmp[2]),workspace?.Ap ?? vector(owner?.tmp[3])]
  }

  setMatrix(layout,values) {
    this.layout=layout
    this.values=values
    const {rows}=layout, inv=this.inv, K=this.values
    inv.fill(0)
    for(let i=0;i<rows.length-1;i++) if(rows[i]<rows[i+1]) {
      const k=9*rows[i]
      for(let d=0;d<3;d++) if(K[k+4*d]>0) inv[3*i+d]=1/K[k+4*d]
    }
  }

  multiply(x,y) {
    const {rows,columns}=this.layout, K=this.values
    y.fill(0)
    for(let n=0;n<rows.length-1;n++) {
      const first=rows[n],end=rows[n+1]
      if(end===first) continue
      const i=n*3, a=x[i],b=x[i+1],c=x[i+2], k=9*first
      let p=y[i]+K[k]*a+K[k+1]*b+K[k+2]*c
      let q=y[i+1]+K[k+3]*a+K[k+4]*b+K[k+5]*c
      let r=y[i+2]+K[k+6]*a+K[k+7]*b+K[k+8]*c
      for(let t=first+1;t<end;t++){
        const j=columns[t],l=t*9, d=x[j],e=x[j+1],f=x[j+2]
        p+=K[l]*d+K[l+1]*e+K[l+2]*f
        q+=K[l+3]*d+K[l+4]*e+K[l+5]*f
        r+=K[l+6]*d+K[l+7]*e+K[l+8]*f
        y[j]+=K[l]*a+K[l+3]*b+K[l+6]*c
        y[j+1]+=K[l+1]*a+K[l+4]*b+K[l+7]*c
        y[j+2]+=K[l+2]*a+K[l+5]*b+K[l+8]*c
      }
      y[i]=p; y[i+1]=q; y[i+2]=r
    }
    if(this.normal) for(const i of this.normal) y[i]=0
  }

  solve(f,u,tol=0.0001,limit=1400,onStep=null,cycle=null) {
    const [r,z,p,Ap]=this.tmp, inv=this.inv, workspace=this.workspace
    const norm=dot(f,f)
    if(!norm) throw Error('Move the force away from the fixed points.')
    this.multiply(u,Ap)
    let rz=0,rr=0,steps=0
    for(let i=0;i<f.length;i++){
      r[i]=f[i]-Ap[i]
      if(!cycle) {
        z[i]=p[i]=inv[i]*r[i]
        rz+=r[i]*z[i]
      }
      rr+=r[i]*r[i]
    }
    if(cycle && rr>norm*tol*tol) {
      cycle.apply(r,p)
      rz=dot(r,p)
    }
    while(rr>norm*tol*tol && steps<limit){
      if(workspace) {
        Ap.fill(0)
        workspace.multiply()
        if(this.normal) for(const i of this.normal) Ap[i]=0
      } else this.multiply(p,Ap)
      const denom=dot(p,Ap)
      if(cycle && (!(denom>0) || !(rz>0))) return null
      if(!(denom>0)) throw Error('The model is unstable. Check where the part attaches and look for gaps.')
      const alpha=rz/denom
      let next=0
      rr=0
      for(let i=0;i<f.length;i++){
        u[i]+=alpha*p[i]
        r[i]-=alpha*Ap[i]
        rr+=r[i]*r[i]
        if(!cycle) {
          z[i]=inv[i]*r[i]
          next+=r[i]*z[i]
        }
      }
      if(rr>norm*tol*tol) {
        if(cycle) {
          cycle.apply(r,z)
          next=dot(r,z)
        }
        const beta=next/rz
        for(let i=0;i<f.length;i++) p[i]=z[i]+beta*p[i]
        rz=next
      }
      steps++
      if(onStep && steps%100===0) onStep(steps)
    }
    this.multiply(u,Ap)
    for(let i=0;i<f.length;i++) r[i]=f[i]-Ap[i]
    const residual=Math.sqrt(dot(r,r)/norm), compliance=dot(f,u)
    if(!(residual<=tol*1.05 && compliance>0 && Number.isFinite(compliance))) {
      if(cycle) return null
      throw Error('The solver could not balance the forces. Try wider supports or keep more volume.')
    }
    return {compliance,residual,steps}
  }

}

// Recover energy and peak fields on the measurement grid from expanded displacements.
class GridFields {
  constructor({nx,ny,nz,pitch,E,nu,active,element,transverse},fixed) {
    const sy=nx+1, sz=sy*(ny+1)
    const {K,gradients,mu,lambda,modes,law}=brickMatrix(pitch,E,nu,element,transverse)
    this.law=law
    this.modes=modes
    this.local=K
    this.gradients=gradients
    this.mu=mu
    this.lambda=lambda
    this.active=active
    const locked=new Uint8Array(sz*(nz+1))
    for(const n of fixed) locked[n]=1
    this.elements=new Int32Array(active.length*8).fill(-1)
    const shifts=[0,1,sy,sy+1,sz,sz+1,sz+sy,sz+sy+1]
    for(let e=0;e<active.length;e++) if(active[e]) {
      const n=e%nx+sy*(Math.floor(e/nx)%ny)+sz*Math.floor(e/(nx*ny))
      for(let a=0;a<8;a++) if(!locked[n+shifts[a]]) this.elements[8*e+a]=3*(n+shifts[a])
    }
  }

  displacements(e,u,v) {
    for(let a=0;a<8;a++){
      const k=this.elements[e*8+a]
      for(let i=0;i<3;i++) v[3*a+i]=k<0?0:u[k+i]
    }
  }

  fields(solutions,fill,work,out) {
    const tension=out && [0,0,0], shear2=out && [0,0,0]
    function traction(sx,sy,sz,xy2,xz2,yz2) {
      tension[0]=Math.max(tension[0],sx)
      tension[1]=Math.max(tension[1],sy)
      tension[2]=Math.max(tension[2],sz)
      shear2[0]=Math.max(shear2[0],xy2+xz2)
      shear2[1]=Math.max(shear2[1],xy2+yz2)
      shear2[2]=Math.max(shear2[2],xz2+yz2)
    }
    const stress=new Float32Array(fill.length), strain=new Float32Array(fill.length)
    const energy=Float32Array.from(work,v=>Math.max(0,.5*v))
    const v=new Float64Array(3*this.gradients[0].length)
    for(let e=0;e<fill.length;e++) if(fill[e]>0) {
      let peakStress=0,peakStrain=0
      for(const u of solutions) {
        this.displacements(e,u,v)
        if(this.modes) for(let i=0;i<this.modes.length;i++) v[24+i]=dot(this.modes[i],v)
        for(const gradient of this.gradients) {
          let xx=0,yy=0,zz=0,xy=0,xz=0,yz=0
          for(let a=0;a<gradient.length;a++){
            const g=gradient[a],x=v[3*a],y=v[3*a+1],z=v[3*a+2]
            xx+=x*g[0]; yy+=y*g[1]; zz+=z*g[2]
            xy+=(x*g[1]+y*g[0])*.5
            xz+=(x*g[2]+z*g[0])*.5
            yz+=(y*g[2]+z*g[1])*.5
          }
          const mean=(xx+yy+zz)/3
          if(this.law) {
            const {C,G}=this.law
            const sx=C[0][0]*xx+C[0][1]*yy+C[0][2]*zz
            const sy=C[1][0]*xx+C[1][1]*yy+C[1][2]*zz
            const sz=C[2][0]*xx+C[2][1]*yy+C[2][2]*zz
            const txy2=(2*G[0][1]*xy)**2,txz2=(2*G[0][2]*xz)**2,tyz2=(2*G[1][2]*yz)**2
            const mises2=((sx-sy)**2+(sy-sz)**2+(sz-sx)**2)/2+3*(txy2+txz2+tyz2)
            peakStress=Math.max(peakStress,Math.sqrt(mises2))
            if(out) traction(sx,sy,sz,txy2,txz2,tyz2)
          } else if(out) {
            const normal=3*this.lambda*mean, scale=2*this.mu
            traction(normal+scale*xx,normal+scale*yy,normal+scale*zz,xy*xy,xz*xz,yz*yz)
          }
          xx-=mean; yy-=mean; zz-=mean
          const norm2=xx*xx+yy*yy+zz*zz+2*(xy*xy+xz*xz+yz*yz)
          if(!this.law) peakStress=Math.max(peakStress,this.mu*Math.sqrt(6*norm2))
          // Extreme eigenvalues of the symmetric strain tensor, shifted by its mean.
          const p=Math.sqrt(norm2/6)
          const det=xx*yy*zz+2*xy*xz*yz-xx*yz*yz-yy*xz*xz-zz*xy*xy
          const angle=p ? Math.acos(clamp(det/(2*p*p*p),-1,1))/3 : 0
          const high=mean+2*p*Math.cos(angle)
          const low=mean+2*p*Math.cos(angle+2*Math.PI/3)
          peakStrain=Math.max(peakStrain,high,-low)
        }
      }
      stress[e]=peakStress
      strain[e]=peakStrain*1e6
    }
    if(out) {
      out.tensionMPa=tension
      out.shearMPa=this.law ? shear2.map(Math.sqrt) : shear2.map(value=>2*this.mu*Math.sqrt(value))
    }
    return {energy,stress,strain}
  }

  energies(u) {
    const {elements,local}=this
    const energy=new Float64Array(elements.length/8), v=new Float64Array(24)
    for(let e=0;e<energy.length;e++) if(this.active[e]){
      this.displacements(e,u,v)
      for(let a=0;a<24;a++){
        let q=0
        for(let b=0;b<24;b++) q+=local[24*a+b]*v[b]
        energy[e]+=v[a]*q
      }
    }
    return energy
  }
}

// Geometric V-cycle. P interpolates the three displacement components at
// half steps. An odd final interval uses a parent just outside the box, so
// P still reproduces translations and rotations without stretching a cell.
class ElasticityMultigrid {
  constructor(nx,ny,nz,fine=true,shared,work) {
    const sy=nx+1,sz=sy*(ny+1),nodes=sz*(nz+1)
    const scratch=(buffer,length=3*nodes)=>buffer && buffer.length>=length ?
      buffer.subarray(0,length) : new Float64Array(length)
    if(fine) this.start=scratch(shared?.start)
    else {
      this.inv=scratch(shared?.inv)
      this.b=scratch(shared?.b)
      this.x=scratch(shared?.x)
      // PᵀAP has the same 27-point stencil. Index its upper blocks by
      // dx + 3 dy + 9 dz, which ranges from 0 to 13 for forward edges.
      this.position=new Int32Array(nodes)
      this.slot=new Int32Array(14*nodes)
      const rows=new Int32Array(nodes+1),columns=new Int32Array(14*nodes)
      let count=0
      for(let z=0,n=0;z<=nz;z++) for(let y=0;y<=ny;y++) for(let x=0;x<=nx;x++,n++){
        this.position[n]=x+3*y+9*z
        for(let k=0;k<=1 && z+k<=nz;k++)
          for(let j=Math.max(-y,-1);j<=1 && y+j<=ny;j++)
            for(let i=Math.max(-x,-1);i<=1 && x+i<=nx;i++) {
              const offset=i+3*j+9*k
              if(offset<0) continue
              this.slot[n*14+offset]=9*count
              columns[count++]=3*(n+i+sy*j+sz*k)
            }
        rows[n+1]=count
      }
      this.layout={rows,columns}
      this.values=scratch(shared?.values,9*count)
    }
    if(nodes<=125) {
      this.width=3*(2+sy+sz)
      this.factor=scratch(shared?.factor,3*nodes*this.width)
      this.levels=1
      return
    }
    this.work=work ?? scratch(shared?.work)
    const cx=Math.ceil(nx/2),cy=Math.ceil(ny/2),cz=Math.ceil(nz/2)
    this.coarse=new ElasticityMultigrid(cx,cy,cz,false,shared?.coarse)
    this.levels=1+this.coarse.levels
    const row=this.row=new Int32Array(nodes+1)
    const size=n=>n+1+Math.ceil(n/2)
    const parent=this.parent=new Int32Array(size(nx)*size(ny)*size(nz))
    let t=0
    for(let z=0,n=0;z<=nz;z++) for(let y=0;y<=ny;y++) for(let x=0;x<=nx;x++,n++){
      for(let k=z>>1;k<=(z+1)>>1;k++) for(let j=y>>1;j<=(y+1)>>1;j++)
        for(let i=x>>1;i<=(x+1)>>1;i++) parent[t++]=i+(cx+1)*(j+(cy+1)*k)
      row[n+1]=t
    }
  }

  // Reuse all geometry and vectors across assemblies, and the complete
  // hierarchy across loads. Zero diagonal entries suppress unused DOFs.
  update(layout,values,inv,normal) {
    this.layout=layout
    this.values=values
    this.normal=normal
    this.inv=inv
    if(normal) {
      this.inv=this.masked ??= new Float64Array(inv.length)
      this.inv.set(inv)
      for(const i of normal) this.inv[i]=0
    }
    return this.project()
  }

  project() {
    const {layout:{rows,columns},values:K,inv,normal,row,parent,coarse}=this
    const {position,slot,values:C}=coarse
    C.fill(0)
    for(let i=0;i<rows.length-1;i++) {
      for(let t=rows[i];t<rows[i+1];t++) {
        const j=columns[t]/3,k=9*t
        const w=1/((row[i+1]-row[i])*(row[j+1]-row[j]))
        let a=w*K[k],b=w*K[k+1],c=w*K[k+2]
        let d=w*K[k+3],e=w*K[k+4],f=w*K[k+5]
        let g=w*K[k+6],h=w*K[k+7],l=w*K[k+8]
        if(normal) {
          if(!inv[3*i]) a=b=c=0
          if(!inv[3*i+1]) d=e=f=0
          if(!inv[3*i+2]) g=h=l=0
          if(!inv[3*j]) a=d=g=0
          if(!inv[3*j+1]) b=e=h=0
          if(!inv[3*j+2]) c=f=l=0
        }
        // Each off-diagonal fine block contributes its transpose too.
        for(let u=row[i];u<row[i+1];u++) for(let v=row[j];v<row[j+1];v++) {
          const p=parent[u],q=parent[v],offset=position[q]-position[p]
          if(p<=q) {
            const s=slot[14*p+offset]
            C[s]+=a; C[s+1]+=b; C[s+2]+=c
            C[s+3]+=d; C[s+4]+=e; C[s+5]+=f
            C[s+6]+=g; C[s+7]+=h; C[s+8]+=l
          }
          if(p>=q && i!==j) {
            const s=slot[14*q-offset]
            C[s]+=a; C[s+1]+=d; C[s+2]+=g
            C[s+3]+=b; C[s+4]+=e; C[s+5]+=h
            C[s+6]+=c; C[s+7]+=f; C[s+8]+=l
          }
        }
      }
    }
    const starts=coarse.layout.rows
    for(let i=0;i<starts.length-1;i++) for(let j=0;j<3;j++) {
      const d=C[9*starts[i]+4*j]
      coarse.inv[3*i+j]=d>0?1/d:0
    }
    return coarse.coarse ? coarse.project() : coarse.factorize()
  }

  // Banded Cholesky only on the last, bounded stencil. A small relative
  // shift handles dependent interpolation columns at voids and cut edges.
  // This changes only the preconditioner, never the equilibrium matrix.
  factorize() {
    const {layout:{rows,columns},values:K,width:w,factor:L,inv}=this
    L.fill(0)
    for(let i=0;i<rows.length-1;i++) for(let t=rows[i];t<rows[i+1];t++) {
      for(let a=0;a<3;a++) for(let b=t===rows[i]?a:0;b<3;b++){
        const j=columns[t]+b
        L[j*w+j-(3*i+a)]=K[9*t+3*a+b]
      }
    }
    for(let i=0;i<inv.length;i++) {
      const start=Math.max(0,i-w+1)
      L[i*w]*=1+1e-10
      for(let j=start;j<=i;j++) {
        let v=L[i*w+i-j]
        for(let k=start;k<j;k++) v-=L[i*w+i-k]*L[j*w+j-k]
        if(i!==j) L[i*w+i-j]=v*L[j*w]
        else if(v>0) L[i*w]=1/Math.sqrt(v)
        else if(v!==0 || inv[i]) return false
      }
    }
    return true
  }

  // Forward Gauss-Seidel solve (D+L)x=b, or form b-Lx for the reverse sweep.
  lower(b,x,solve) {
    const {layout:{rows,columns},values:K,inv,work:r}=this
    r.set(b)
    for(let n=0;n<rows.length-1;n++) {
      const first=rows[n],end=rows[n+1]
      if(first===end) continue
      const i=3*n,k=9*first
      if(solve) x[i]=r[i]*inv[i]
      const a=x[i]
      r[i+1]-=K[k+1]*a
      if(solve) x[i+1]=r[i+1]*inv[i+1]
      const d=x[i+1]
      r[i+2]-=K[k+2]*a+K[k+5]*d
      if(solve) x[i+2]=r[i+2]*inv[i+2]
      const c=x[i+2]
      for(let t=first+1;t<end;t++) {
        const j=columns[t],s=9*t
        r[j]-=K[s]*a+K[s+3]*d+K[s+6]*c
        r[j+1]-=K[s+1]*a+K[s+4]*d+K[s+7]*c
        r[j+2]-=K[s+2]*a+K[s+5]*d+K[s+8]*c
      }
    }
  }

  // After the forward solve b-Ax = -U x. After the coarse correction,
  // solve (D+U)x = b-Lx. Paired sweeps keep the V-cycle symmetric and SPD.
  upper(x,solve) {
    const {layout:{rows,columns},values:K,inv,work:r}=this
    for(let n=rows.length-2;n>=0;n--) {
      const first=rows[n],end=rows[n+1]
      const i=3*n,k=9*first
      if(first===end) {
        const out=solve?x:r
        out[i]=out[i+1]=out[i+2]=0
        continue
      }
      let p=0,q=0,h=0
      for(let t=first+1;t<end;t++) {
        const j=columns[t],s=9*t,a=x[j],d=x[j+1],c=x[j+2]
        p-=K[s]*a+K[s+1]*d+K[s+2]*c
        q-=K[s+3]*a+K[s+4]*d+K[s+5]*c
        h-=K[s+6]*a+K[s+7]*d+K[s+8]*c
      }
      if(solve) {
        x[i+2]=(r[i+2]+h)*inv[i+2]
        x[i+1]=(r[i+1]+q-K[k+5]*x[i+2])*inv[i+1]
        x[i]=(r[i]+p-K[k+1]*x[i+1]-K[k+2]*x[i+2])*inv[i]
      } else {
        r[i+2]=h
        r[i+1]=q-K[k+5]*x[i+2]
        r[i]=p-K[k+1]*x[i+1]-K[k+2]*x[i+2]
      }
    }
  }

  apply(b,x) {
    const {coarse,work:r,normal,row,parent}=this
    if(!coarse) {
      const {factor:L,width:w}=this
      for(let i=0;i<b.length;i++) {
        let v=b[i]
        for(let j=Math.max(0,i-w+1);j<i;j++) v-=L[i*w+i-j]*x[j]
        x[i]=v*L[i*w]
      }
      for(let i=b.length-1;i>=0;i--) {
        x[i]*=L[i*w]
        for(let j=Math.max(0,i-w+1);j<i;j++) x[j]-=L[i*w+i-j]*x[i]
      }
      return
    }
    x.fill(0)
    this.lower(b,x,true)
    this.upper(x,false)
    if(normal) for(const i of normal) r[i]=0
    const {b:rhs,x:correction}=coarse
    rhs.fill(0)
    for(let n=0;n<row.length-1;n++) {
      const i=3*n,w=1/(row[n+1]-row[n])
      for(let t=row[n];t<row[n+1];t++) {
        const j=3*parent[t]
        rhs[j]+=w*r[i]
        rhs[j+1]+=w*r[i+1]
        rhs[j+2]+=w*r[i+2]
      }
    }
    coarse.apply(rhs,correction)
    for(let n=0;n<row.length-1;n++) {
      const i=3*n,w=1/(row[n+1]-row[n])
      for(let t=row[n];t<row[n+1];t++) {
        const j=3*parent[t]
        x[i]+=w*correction[j]
        x[i+1]+=w*correction[j+1]
        x[i+2]+=w*correction[j+2]
      }
    }
    if(normal) for(const i of normal) x[i]=0
    this.lower(b,x,false)
    this.upper(x,true)
  }
}

class Elasticity extends BlockSolver {
  constructor(grid,fixed,normal=null,owner=null) {
    const {nx,ny,nz,active}=grid
    const sy=nx+1, sz=sy*(ny+1), count=sz*(nz+1)
    const cells=new GridFields(grid,fixed)
    const {elements}=cells
    const shifts=[0,1,sy,sy+1,sz,sz+1,sz+sy,sz+sy+1]
    const offsets=[0,1,sy-1,sy,sy+1]
    for(let y=-1;y<=1;y++) for(let x=-1;x<=1;x++) offsets.push(sz+sy*y+x)
    // Store the upper triangle in 3x3 blocks. Each node has <=13 forward neighbors.
    const slots=new Int32Array(64)
    for(let a=0;a<8;a++) for(let b=a;b<8;b++)
      slots[a*8+b]=offsets.indexOf(shifts[b]-shifts[a])
    // A row has at most 14 blocks. Store the offset within the row
    // (0..117 doubles) in one byte, reserving -1 for missing blocks.
    const neighbors=new Int8Array(count*14).fill(-1)
    for(let e=0;e<active.length;e++) if(active[e]) {
      for(let a=0;a<8;a++) {
        const i=elements[8*e+a]
        if(i<0) continue
        for(let b=a;b<8;b++) {
          const j=elements[8*e+b]
          if(j>=0) neighbors[14*(i/3)+slots[8*a+b]]=0
        }
      }
    }
    const rows=new Int32Array(count+1)
    let total=0
    for(let i=0;i<count;i++) {
      rows[i]=total
      for(let s=0;s<14;s++) if(neighbors[14*i+s]>=0) total++
    }
    rows[count]=total
    const columns=new Int32Array(total)
    total=0
    for(let i=0;i<count;i++) for(let s=0;s<14;s++) if(neighbors[14*i+s]>=0) {
      neighbors[14*i+s]=9*(total-rows[i])
      columns[total++]=3*(i+offsets[s])
    }
    if(owner && (count+1>owner.full.rows.length || total>owner.full.columns.length))
      throw Error('The mirrored grid exceeds the full solver workspace.')
    const workspace=owner ? owner.workspace?.view(count,total) : blockWorkspace(count,total)
    super(count,normal,workspace,owner)
    this.cells=cells
    this.slots=slots
    this.full={rows,columns}
    this.indexBuffer=workspace?.layout
    this.indices=owner?.indices ?? {nodes:count,blocks:total}
    this.block=neighbors
    this.values=workspace?.values ?? owner?.values.subarray(0,9*total) ?? new Float64Array(9*total)
    // Ap is dead between the residual update and the next multiply.
    if(grid.multigrid===true && count>125) this.gridCycle=new ElasticityMultigrid(nx,ny,nz,true,owner?.gridCycle,this.tmp[3])
  }

  solve(f,u,tol,limit,onStep) {
    if(this.cycleReady) {
      const cycle=this.gridCycle
      cycle.start.set(u)
      const result=super.solve(f,u,tol,limit,onStep,cycle)
      if(result) {
        if(result.steps) result.multigridLevels=cycle.levels
        return result
      }
      // A failed numerical check retries Jacobi from the original warm start.
      u.set(cycle.start)
    }
    return super.solve(f,u,tol,limit,onStep)
  }

  energies(u) { return this.cells.energies(u) }
  fields(solutions,fill,work,out) { return this.cells.fields(solutions,fill,work,out) }

  // Pack the occupied blocks in place. Assembly always starts from the full grid layout.
  compact() {
    const {rows,columns}=this.full, K=this.values
    if(!this.indexBuffer) {
      // Lazily reserve one compact layout for both JavaScript solves.
      const store=this.indices
      store.rows ??= new Int32Array(store.nodes+1)
      store.columns ??= new Int32Array(store.blocks)
      this.indexBuffer={rows:store.rows.subarray(0,rows.length),columns:store.columns.subarray(0,columns.length)}
    }
    const layout=this.indexBuffer
    let next=0
    for(let i=0;i<rows.length-1;i++) {
      for(let j=rows[i];j<rows[i+1];j++) {
        const start=9*j
        let k=0
        while(k<9 && K[start+k]===0) k++
        if(k===9) continue
        layout.columns[next]=columns[j]
        for(let d=0;d<9;d++) K[9*next+d]=K[start+d]
        next++
      }
      layout.rows[i+1]=next
    }
    return layout
  }

  assemble(stiffness) {
    const {elements,local}=this.cells
    const {block,slots,values:K,full:{rows}}=this
    K.fill(0)
    for(let e=0;e<stiffness.length;e++) {
      const scale=stiffness[e]
      if(scale===0) continue
      for(let a=0;a<8;a++){
        const i=elements[e*8+a]
        if(i<0) continue
        const base=9*rows[i/3]
        for(let b=a;b<8;b++){
          const offset=block[14*(i/3)+slots[8*a+b]]
          if(offset<0) continue
          const k=base+offset
          for(let p=0;p<3;p++){
            const u=k+3*p,v=72*a+3*b+24*p
            K[u]+=scale*local[v]
            K[u+1]+=scale*local[v+1]
            K[u+2]+=scale*local[v+2]
          }
        }
      }
    }
    const layout=stiffness.includes(0) ? this.compact() : this.full
    this.workspace?.load(layout)
    this.setMatrix(layout,K)
    if(this.gridCycle) this.cycleReady=this.gridCycle.update(layout,K,this.inv,this.normal)
  }
}
