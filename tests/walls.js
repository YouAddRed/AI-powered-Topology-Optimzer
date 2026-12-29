(() => {
  const indices=Uint32Array.of(0,2,1,0,3,2,0,1,5,0,5,4,1,2,6,1,6,5,2,3,7,2,7,6,3,0,4,3,4,7,4,5,6,4,6,7)
  function sheet(t,end=t) {
    return {indices,positions:Float32Array.of(0,0,0,10,0,0,10,8,0,0,8,0,0,0,t,10,0,end,10,8,end,0,8,t)}
  }
  function tube(t) {
    const p=[],f=[],n=512
    for(let i=0;i<n;i++) {
      const a=2*Math.PI*i/n
      for(const [r,z] of [[5,0],[5,10],[5-t,10],[5-t,0]]) p.push(r*Math.cos(a),r*Math.sin(a),z)
      const x=4*i,y=4*((i+1)%n)
      for(let j=0;j<4;j++) {
        const k=(j+1)%4
        f.push(x+j,y+j,y+k,x+j,y+k,x+k)
      }
    }
    return {positions:Float32Array.from(p),indices:Uint32Array.from(f)}
  }
  const thin=sheet(.8), marks=new Uint8Array(12)
  const result=wallCheck(thin,1.2,marks)
  if(!result.thin || Math.abs(result.minimum-.8)>1e-6 || marks.filter(Boolean).length!==4)
    throw Error('Missed the two thin faces')
  if(wallCheck(sheet(1.5),1.2).thin) throw Error('Reported a thick panel as thin')
  for(const [x,y] of [[45,0],[35.26439,45],[0,-65]]) {
    for(const thickness of [.8,1,1.2,1.5]) {
      const plate=bedMesh(sheet(thickness),'+Z',x,y)
      const marked=new Uint8Array(12)
      const scan=wallCheck(plate,1.2,marked)
      if(!scan.tested || Math.abs(scan.minimum-thickness)>2e-6 ||
         !!scan.thin!==(thickness<1.2) || marked.includes(3)!==(thickness<1.2))
        throw Error('Tilt '+x+','+y+' changed '+thickness+' mm to '+scan.minimum+' mm')
    }
  }
  for(const direction of ['+X','-Y','+Z']) {
    const sample=wallCheck(bedMesh(thin,direction),1.2)
    if(!sample.thin || Math.abs(sample.minimum-.8)>1e-6) throw Error('Wall check changed after rotation')
  }
  const small=sheet(.25)
  small.positions=small.positions.map(x=>x+500)
  if(wallCheck(small,1).minimum!==.25) throw Error('Lost a thin translated panel')
  for(const [x,y] of [[0,0],[35.26439,45]]) {
    for(const thickness of [1.24,1.16]) {
      const mesh=bedMesh(tube(thickness),'+Z',x,y)
      const marked=new Uint8Array(mesh.indices.length/3)
      const scan=wallCheck(mesh,1.2,marked)
      const under=thickness<1.2
      if(!scan.tested || Math.abs(scan.minimum-thickness)>.01 || !!scan.thin!==under)
        throw Error('Tube at '+x+','+y+' changed '+thickness+' mm to '+scan.minimum+' mm with '+scan.thin+' thin samples')
      const outer=marked.some((m,i)=>m===3 && i%8<2)
      const inner=marked.some((m,i)=>m===3 && i%8>=4 && i%8<6)
      const rim=marked.some((m,i)=>m===3 && i%4>=2)
      if(outer!==under || inner!==under || rim) throw Error('Wrong highlights on '+thickness+' mm tube')
    }
  }
  const wedge=wallCheck(sheet(1.12,2.8),1.2)
  if(!wedge.thin || wedge.thin===wedge.tested) throw Error('Expected a warning only near the thin end of the wedge')
  return 'Thin and thick panels, curved walls, taper, rotations and highlighting passed'
})()
