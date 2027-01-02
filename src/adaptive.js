'use strict'

// The shape functions of a 20-node brick at its face and body centers.
// Edge midpoints stay independent. Never interpolate through an empty corner.
function bendingConstraints(type,master,offsets,weights) {
  const corners=offsets.slice()
  for(const mask of [3,5,6,7]){
    const edges=[]
    for(const bit of [1,2,4]) if(mask&bit) edges.push(...corners[mask^bit])
    offsets[mask]=corners[mask].concat(edges)
    weights[mask]=corners[mask].map(()=>-.25).concat(edges.map(()=>mask===7 ? .25 : .5))
  }
  for(let n=0;n<type.length;n++) if(type[n]>0) {
    const t=type[n]
    if(t===1 || t===2 || t===4 || offsets[t].some(d=>master[n+d]<0)) type[n]=0
  }
}

// Every occupied half-pitch brick contributes its measured stiffness.
function adaptiveMatrix({nx,ny,nz,pitch,E,nu,fill,fixed,element,transverse},split,bending=false) {
  const sy=nx+1,sz=sy*(ny+1),count=sz*(nz+1)
  if(nx%2 || ny%2 || nz%2 || fill.length!==nx*ny*nz || split.length*8!==fill.length)
    throw Error('Invalid adaptive grid. Choose a coarser design grid.')
  const corners=[0,1,sy,sy+1,sz,sz+1,sz+sy,sz+sy+1]
  const origin=e=>e%nx+sy*(Math.floor(e/nx)%ny)+sz*Math.floor(e/(nx*ny))
  // -1 means unused, 0 independent, 1..7 the midpoint axes, and 8 fixed.
  const type=new Int8Array(count).fill(-1),master=new Int32Array(count).fill(-1)
  for(let e=0;e<fill.length;e++) if(fill[e]>0) {
    const n=origin(e)
    for(const d of corners) type[n+d]=master[n+d]=0
  }
  const children=[0,1,nx,nx+1,nx*ny,nx*ny+1,nx*ny+nx,nx*ny+nx+1]
  for(let p=0;p<split.length;p++) if(!split[p]) {
    const x=p%(nx/2),y=Math.floor(p/(nx/2))%(ny/2),z=Math.floor(p/(nx*ny/4))
    const n=2*(x+sy*y+sz*z)
    // Only children of this parent touch its center, and all eight do.
    if(type[n+1+sy+sz]<0) continue
    if(!bending) for(const d of corners) type[n+2*d]=0
    const e=2*(x+nx*y+nx*ny*z)
    for(let c=0;c<8;c++) if(fill[e+children[c]]>0) {
      for(let a=0;a<8;a++) type[n+corners[c]+corners[a]]=c^a
    }
  }
  // The set bits select axes to average. A fixed corner still counts in
  // the divisor when its prescribed displacement is zero.
  const offsets=[[0]]
  for(const d of [1,sy,sz]) for(let i=0,end=offsets.length;i<end;i++)
    offsets.push(offsets[i].flatMap(k=>[k-d,k+d]))
  offsets.push([])
  const weights=offsets.map(row=>row.map(()=>1/row.length))
  if(bending) {
    bendingConstraints(type,master,offsets,weights)
    // Keep high local strains in thin cuts independent of the parent.
    for(let e=0;e<fill.length;e++) if(fill[e]>0 && fill[e]<.2) {
      const n=origin(e)
      for(const d of corners) type[n+d]=0
    }
  }
  for(const n of fixed) type[n]=8
  // Replace each active midpoint with just the corners it needs. A fixed
  // center in a partially filled parent can leave a far corner unused.
  for(let n=0;n<count;n++) if(master[n]===0 && type[n]>0) {
    master[n]=-1
    for(const d of offsets[type[n]]) if(type[n+d]===0) master[n+d]=0
  }
  let masterCount=0
  for(let n=0;n<count;n++) if(master[n]===0) master[n]=masterCount++
  if(masterCount>180000) throw Error('Too many independent nodes for this check. Choose a coarser design grid.')

  // Displacements are sampled at the new independent nodes. Only forces
  // use the transpose, which sums the contributions of tied neighbors.
  function initial(u) {
    const x=new Float64Array(3*masterCount)
    if(u) for(let n=0;n<count;n++) if(master[n]>=0){
      const j=3*master[n]
      for(let k=0;k<3;k++) x[j+k]=u[3*n+k]
    }
    return x
  }
  function transfer(input,transpose,target) {
    const output=target ? target.fill(0) : new Float64Array(3*(transpose?masterCount:count))
    for(let n=0;n<count;n++) if(type[n]>=0) {
      const row=offsets[type[n]]
      for(let a=0;a<row.length;a++) {
        const m=master[n+row[a]]
        if(m<0) continue
        const i=3*(transpose?n:m),j=3*(transpose?m:n)
        const weight=weights[type[n]][a]
        for(let k=0;k<3;k++) output[j+k]+=input[i+k]*weight
      }
    }
    return output
  }

  // Project the local brick once per distinct arrangement of hanging nodes.
  const {K}=brickMatrix(pitch,E,nu,element,transverse),cache=new Map()
  function project(n) {
    let key=0
    for(const d of corners) key=(key<<4)|type[n+d]
    if(cache.has(key)) return cache.get(key)
    const support=corners.map(d=>offsets[type[n+d]].map(i=>i+d))
    const shape=corners.map(d=>weights[type[n+d]])
    const nodes=[...new Set(support.flat())].sort((a,b)=>a-b)
    const size=nodes.length,blocks=new Float64Array(9*size*size)
    for(let a=0;a<8;a++) for(let b=0;b<8;b++) {
      for(let r=0;r<support[a].length;r++) for(let s=0;s<support[b].length;s++) {
        const u=support[a][r],v=support[b][s]
        if(u>v) continue
        const target=9*(nodes.indexOf(u)*size+nodes.indexOf(v))
        const weight=shape[a][r]*shape[b][s]
        for(let i=0;i<3;i++) for(let j=0;j<3;j++)
          blocks[target+3*i+j]+=K[(3*a+i)*24+3*b+j]*weight
      }
    }
    const projected={nodes,blocks}
    cache.set(key,projected)
    return projected
  }

  // Coupled masters lie in the same parent. Their coordinate differences
  // span [-2,2]³, so dx + 5*dy + 25*dz uniquely indexes 63 forward slots.
  const position=new Int32Array(masterCount),slots=new Uint8Array(63*masterCount)
  for(let n=0;n<count;n++) if(master[n]>=0)
    position[master[n]]=n%sy+5*(Math.floor(n/sy)%(ny+1))+25*Math.floor(n/sz)
  const rows=new Int32Array(masterCount+1)
  function assemble(columns,values) {
    for(let e=0;e<fill.length;e++) if(fill[e]>0) {
      const n=origin(e),{nodes,blocks}=project(n)
      for(let a=0;a<nodes.length;a++) {
        const i=master[n+nodes[a]]
        if(i<0) continue
        for(let b=a;b<nodes.length;b++) {
          const j=master[n+nodes[b]]
          if(j<0) continue
          const slot=63*i+position[j]-position[i]
          if(!columns) {
            slots[slot]=1
            continue
          }
          const block=rows[i]+slots[slot],local=9*(a*nodes.length+b)
          columns[block]=3*j
          for(let k=0;k<9;k++) values[9*block+k]+=fill[e]*blocks[local+k]
        }
      }
    }
  }
  assemble()
  for(let i=0;i<masterCount;i++) {
    let length=0
    for(let j=63*i;j<63*(i+1);j++) if(slots[j]) slots[j]=length++
    rows[i+1]=rows[i]+length
  }
  const total=rows[masterCount]
  if(total>2400000) throw Error('Too many stiffness blocks for this check. Choose a coarser design grid.')
  const workspace=blockWorkspace(masterCount,total)
  const layout=workspace?.layout ?? {rows,columns:new Int32Array(total)}
  if(workspace) layout.rows.set(rows)
  const values=workspace?.values ?? new Float64Array(9*total)
  assemble(layout.columns,values)
  return {layout,values,workspace,masterCount,initial,expand:(x,target)=>transfer(x,false,target),reduce:f=>transfer(f,true)}
}

function adaptiveSolver({masterCount,layout,values,workspace}) {
  const solver=new BlockSolver(masterCount,null,workspace)
  solver.setMatrix(layout,values)
  return solver
}
