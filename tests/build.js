(() => {
  function near(actual,expected){
    if(!Number.isFinite(actual) || Math.abs(actual-expected)>1e-8) throw Error(actual+' instead of '+expected)
  }
  // Extrude a counterclockwise XZ outline along Y.
  function prism(outline,cap,depth=2){
    const n=outline.length,p=[],f=[]
    for(const y of [0,depth]) for(const [x,z] of outline) p.push(x,y,z)
    for(const [a,b,c] of cap) f.push(a,b,c,n+a,n+c,n+b)
    for(let i=0;i<n;i++){
      const j=(i+1)%n
      f.push(i,n+i,j,j,n+i,n+j)
    }
    const mesh={positions:new Float32Array(p),indices:new Uint32Array(f)}
    validateMesh(mesh)
    return mesh
  }
  const bracket=prism([[0,0],[1,0],[1,2],[5,2],[5,3],[0,3]],[[0,1,2],[0,2,5],[5,2,4],[2,3,4]])
  const {center,upright,print,options}=buildCheck(bracket)
  center.forEach((v,k)=>near(v,[27/14,1,29/14][k]))
  near(upright.margin,-13/14)
  near(upright.contact,2)
  near(upright.overhang,8)
  near(upright.area,46)
  if(print.direction!=='-Z' || print.overhang!==0 || print.margin!==1) throw Error('Auto missed the broad base')
  const shift=[1000000,-2000000,3000000],before=bracket.positions.slice()
  const moved={positions:before.map((v,i)=>v+shift[i%3]),indices:bracket.indices}
  buildCheck(moved).center.forEach((v,k)=>near(v,center[k]+shift[k]))
  if(options.length!==6) throw Error('Missing orientation')
  for(const direction of ['+Z','-Z','+Y','-Y','+X','-X']){
    const selected=buildCheck(moved,{direction}).print
    if(selected.direction!==direction) throw Error('Manual direction ignored')
    const rotated=bedMesh(moved,direction),after=buildCheck(rotated)
    near(validateMesh(rotated).volume,14)
    const k='XYZ'.indexOf(direction[1])
    near(after.center[2],direction[0]==='+'?center[k]:[5,2,3][k]-center[k])
    for(let j=0;j<3;j++) near(Math.min(...rotated.positions.filter((v,i)=>i%3===j)),0)
    for(const key of ['margin','area','contact','overhang']){
      near(selected[key],options.find(o=>o.direction===direction)[key])
      near(after.upright[key],selected[key])
    }
    const colors=buildFaces(moved,direction)
    if(colors.join()!==buildFaces(rotated,'+Z').join()) throw Error('Preview differs from export')
    if(colors.filter(c=>c===1).length!==(selected.overhang?2:0)) throw Error('Wrong overhang faces')
  }
  if(moved.positions.some((v,i)=>v!==before[i]+shift[i%3])) throw Error('Part moved in place')

  // Tilt a right triangular prism so its sloping side sits flat on the bed.
  const sloped=prism([[0,0],[4,0],[4,4]],[[0,1,2]])
  const aligned=bedMesh(sloped,'+Z',0,-135)
  const check=buildCheck(aligned).upright
  if(Math.abs(check.contact-8*Math.SQRT2)>1e-5 || !(check.margin>0))
    throw Error('The sloping face did not land on the bed')
  if(Math.abs(validateMesh(aligned).volume-16)>1e-5) throw Error('Tilt changed volume')
  const pivot=bedMesh(bracket,'-Y',27,-13)
  if(Math.abs(validateMesh(pivot).volume-14)>1e-5) throw Error('Two-axis tilt changed volume')
  for(const axis of buildBounds(pivot.positions).min) near(axis,0)
  const xOnly=buildCheck(bedMesh(bracket,'+Z',90,0)).upright
  const yOnly=buildCheck(bedMesh(bracket,'+Z',0,90)).upright
  for(const key of ['margin','area','contact','overhang']){
    near(xOnly[key],options.find(o=>o.direction==='+Y')[key])
    near(yOnly[key],options.find(o=>o.direction==='-X')[key])
  }
  if(bracket.positions.some((v,i)=>v!==before[i])) throw Error('Tilt moved the original')

  const bridge=prism([[0,0],[1,0],[1,2],[5,2],[5,0],[6,0],[6,3],[0,3]],
    [[0,1,2],[0,2,7],[7,2,3],[7,3,6],[3,4,5],[3,5,6]],8)
  if(layerStarts(bridge,.2).starts.length || layerStarts(bracket,.2).starts.length)
    throw Error('Connected overhang or bed foot flagged as a separate island')
  const raised={...bridge,positions:bridge.positions.map((v,i)=>
    i%3===2 && !v && bridge.positions[i-2]>=5 ? 1.1 : v)}
  const marks=new Uint8Array(raised.indices.length/3)
  if(layerStarts(raised,.2,marks).starts.join()!=='6' || !marks.includes(4) ||
     layerStarts(raised,.5).starts.join()!=='3' || layerStarts(raised,1.5).starts.length ||
     layerStarts(bedMesh(raised,'-Z'),.2).starts.length)
    throw Error('Missed the raised foot, layer height or print direction')
  const feet=buildCheck(bridge).upright
  near(feet.margin,3)
  near(feet.contact,16)
  near(feet.overhang,32)

  const cap=[[0,1,2],[0,2,3]]
  const wedge=prism([[0,0],[1,0],[3,2],[0,2]],cap)
  const side=buildCheck(wedge,{direction:'-X'}).print
  if(side.margin!==null || side.contact!==0) throw Error('A single edge cannot form a base')
  near(buildCheck(wedge,{angle:44}).upright.overhang,4*Math.SQRT2)
  near(buildCheck(wedge,{angle:45}).upright.overhang,0)
  near(buildCheck(prism([[0,0],[15.7,0],[16.7,1],[0,1]],cap)).upright.overhang,0)
  const faces=buildFaces(wedge,'+Z',44)
  if(faces.filter(c=>c===1).length!==2 || faces.filter(c=>c===2).length!==2) throw Error('Wrong wedge colors')
  near(buildCheck(prism([[0,0],[1,0],[2,2],[1,2]],cap)).upright.margin,0)
  near(buildCheck(prism([[0,0],[1,0],[3,.00001],[0,2]],cap)).upright.contact,2)
  const pyramid={positions:Float32Array.of(0,0,0,1,0,0,0,1,0,-4,-5,2),
    indices:Uint32Array.of(0,2,1,0,1,3,1,2,3,2,0,3)}
  const corner=buildCheck(pyramid,{direction:'-Z'})
  near(corner.upright.margin,-1.25)
  if(corner.print.margin!==null) throw Error('A single point cannot form a base')
  return {tip:upright.margin,auto:print.direction,feet:feet.contact}
})()
