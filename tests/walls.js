(() => {
  const indices=Uint32Array.of(0,2,1,0,3,2,0,1,5,0,5,4,1,2,6,1,6,5,2,3,7,2,7,6,3,0,4,3,4,7,4,5,6,4,6,7)
  function sheet(t) {
    return {indices,positions:Float32Array.of(0,0,0,10,0,0,10,8,0,0,8,0,0,0,t,10,0,t,10,8,t,0,8,t)}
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
  return 'Thin wall, thick wall, axis rotations and highlighting passed'
})()
