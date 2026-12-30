'use strict'

function fixedPatches(m,caseCount) {
  const {nx,ny}=m
  const sy=nx+1,sz=sy*(ny+1),stride=[1,sy,sz]
  const faces=m.pads.filter(p=>p.clamped).sort((a,b)=>a.code-b.code)
  const {root,join}=components(faces.length), owner=new Map()
  for(let i=0;i<faces.length;i++) {
    const {center,d}=faces[i]
    const base=Math.floor(center[0])+sy*Math.floor(center[1])+sz*Math.floor(center[2])
    const a=stride[(d+1)%3],b=stride[(d+2)%3]
    for(let j=0;j<4;j++) {
      const node=base+(j&1)*a+(j>>1)*b
      if(owner.has(node)) join(i,owner.get(node))
      else owner.set(node,i)
    }
  }
  const groups=new Map()
  for(let i=0;i<faces.length;i++) {
    const {code,center}=faces[i],id=root(i)
    if(i && faces[i-1].code===code) continue
    if(!groups.has(id)) groups.set(id,{center:[0,0,0],codes:[],share:0,
      cases:Array.from({length:caseCount},()=>({force:[0,0,0],moment:[0,0,0],effort:0}))})
    const patch=groups.get(id)
    patch.codes.push(code)
    for(let d=0;d<3;d++) patch.center[d]+=center[d]
  }

  const patches=[...groups.values()]
  for(const patch of patches)
    for(let d=0;d<3;d++) patch.center[d]/=patch.codes.length
  for(const [node,face] of owner) owner.set(node,groups.get(root(face)))
  return {patches,owner}
}

function supportReactions(m,fill,solutions) {
  const {nx,ny,nz,pitch,E,nu,active,element}=m
  const {patches,owner}=fixedPatches(m,solutions.length)
  const sy=nx+1,sz=sy*(ny+1)
  const {K}=brickMatrix(pitch,E,nu,element,m.transverse)
  const shift=[0,1,sy,sy+1,sz,sz+1,sz+sy,sz+sy+1]
  const dof=Int32Array.from({length:24},(_,i)=>3*shift[Math.floor(i/3)]+i%3)
  let total=0
  for(const [node,patch] of owner) {
    const x=node%sy,y=Math.floor(node/sy)%(ny+1),z=Math.floor(node/sz)
    for(let k=0;k<solutions.length;k++) {
      const u=solutions[k],result=patch.cases[k]
      let fx=0,fy=0,fz=0
      for(let a=0;a<8;a++) {
        const i=x-(a&1),j=y-((a>>1)&1),l=z-(a>>2)
        if(i<0 || i>=nx || j<0 || j>=ny || l<0 || l>=nz) continue
        const cell=i+nx*(j+ny*l)
        if(!active[cell] || !fill[cell]) continue
        if(m.weight && k===solutions.length-1) {
          const share=fill[cell]*m.weight.perCellN/8
          if(m.weight.axis===0) fx-=share
          if(m.weight.axis===1) fy-=share
          if(m.weight.axis===2) fz-=share
        }
        const base=3*(node-shift[a])
        for(let b=0;b<24;b++) {
          const v=fill[cell]*u[base+dof[b]],row=72*a+b
          fx+=K[row]*v
          fy+=K[row+24]*v
          fz+=K[row+48]*v
        }
      }
      const {force,moment}=result
      force[0]+=fx; force[1]+=fy; force[2]+=fz
      moment[0]+=pitch*(y*fz-z*fy)
      moment[1]+=pitch*(z*fx-x*fz)
      moment[2]+=pitch*(x*fy-y*fx)
      const effort=Math.hypot(fx,fy,fz)
      result.effort+=effort
      patch.share+=effort
      total+=effort
    }
  }
  if(total) for(const patch of patches) patch.share/=total
  return patches
}
