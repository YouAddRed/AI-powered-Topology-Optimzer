const fs=require('node:fs')
const vm=require('node:vm')
const assert=require('node:assert/strict')
for(const name of ['solid','geometry','build','reactions','ribs','optimize','inspect'])
  vm.runInThisContext(fs.readFileSync('src/'+name+'.js','utf8'),{filename:name})

const empty={pairs:0,thin:0,minimum:null,faces:[]}
const scan=(mesh,wall=1.2)=>inspectExport(mesh,wall,true).spans
function near(value,expected,tolerance=2e-6) {
  assert.ok(value!==null && Math.abs(value-expected)<tolerance,value+' differs from '+expected)
}
function variants(mesh) {
  const indices=[],f=mesh.indices
  // Reverse face order and change the starting vertex while retaining winding.
  for(let i=f.length-3;i>=0;i-=3) indices.push(f[i+1],f[i+2],f[i])
  return [mesh,{positions:mesh.positions,indices},bedMesh(mesh,'+Z',35,45),bedMesh(mesh,'+Y',13,-70)]
}
function panel(t,rise=0) {
  const positions=[]
  for(const side of [-1,1]) for(const [x,y] of [[0,0],[10,0],[10,8],[0,8]])
    positions.push(x,y,side*(t+rise*(x+y))/2)
  return {positions,indices:[0,2,1,0,3,2,0,1,5,0,5,4,1,2,6,1,6,5,2,3,7,2,7,6,3,0,4,3,4,7,4,5,6,4,6,7]}
}

// Only x+y < .001 is under the target. Neither sampling scheme sees it.
const corner=panel(1.1999,.1)
validateMesh(corner)
assert.equal(wallCheck(corner,1.2).thin,0)
const legacy={probes:12,thin:0,minimum:null}
assert.deepEqual(inspectExport(corner,1.2),legacy)
assert.deepEqual(inspectExport(corner,1.2,false),legacy)
for(const mesh of variants(corner)) {
  const marks=new Uint8Array(mesh.indices.length/3)
  const {spans,...probes}=inspectExport(mesh,1.2,true,marks)
  assert.deepEqual([...marks],[3,3,0,0,0,0,0,0,0,0,3,3])
  assert.deepEqual(probes,legacy)
  assert.equal(spans.pairs,2)
  assert.equal(spans.thin,2)
  near(spans.minimum,1.1999)
  assert.ok(Array.isArray(spans.faces) && spans.faces.length===2)
  const [a,b]=spans.faces
  assert.ok((a===0 || a===1) && b===a+10)
}
for(const mesh of variants(panel(1.2))) assert.deepEqual(scan(mesh),{...empty,pairs:2})
assert.deepEqual(scan(panel(1.3)),empty)
const shifted=bedMesh(panel(.25),'+Z',31,17)
shifted.positions=shifted.positions.map(x=>x+500)
near(scan(shifted).minimum,.25,6e-5)

// Neither triangle has a vertex in the other projection. Their edges cross
// at (2,2), where the separation 1 + .2*x is smallest.
const crossing={
  positions:[0,0,-.5, 4,4,-.9, 4,0,-.9, 0,2,.5, 5,2,1, 0,6,.5],
  indices:[0,1,2,3,4,5]
}
for(const mesh of variants(crossing)) {
  const result=scan(mesh,1.41)
  near(result.minimum,1.4)
  assert.deepEqual(result.faces,[0,1])
  assert.deepEqual(scan(mesh,1.4),{...empty,pairs:1})
}
// Only one plane tilts. The bisector crosses the 1 mm rise obliquely.
const tilted={positions:[0,0,0, 0,10,0, 10,0,0, 0,0,1, 10,0,2.25, 0,10,1],indices:crossing.indices}
for(const mesh of variants(tilted)) near(scan(mesh).minimum,1/Math.cos(Math.atan(.125)/2))

// The broad end of an inward wedge can be thick while its shared tip is zero.
const wedge={
  positions:[0,0,0, 0,8,0, 10,0,-1.5, 10,8,-1.5, 10,0,1.5, 10,8,1.5],
  indices:[0,3,2,0,1,3,0,4,5,0,5,1,2,3,5,2,5,4,0,2,4,1,5,3]
}
validateMesh(wedge)
for(const mesh of variants(wedge)) {
  const result=scan(mesh,.1)
  assert.equal(result.thin,2)
  assert.equal(result.minimum,0)
}
const steep=wedge.positions.map((x,i)=>i%3===2 ? x*2 : x)
assert.deepEqual(scan({...wedge,positions:steep},.1),empty)
const gap={positions:wedge.positions,indices:[0,3,1,0,1,5]}
for(const mesh of variants(gap)) assert.deepEqual(scan(mesh),empty)
const touching={positions:[0,0,0, 0,4,0, 4,0,0, 0,4,1, 4,0,1, 4,4,1],indices:crossing.indices}
for(const mesh of variants(touching)) assert.deepEqual(scan(mesh),empty)
assert.throws(()=>scan({...touching,positions:[0,0,0,0,4,0,4,0,0, 1,1,-1,1,1,1,2,2,1]}),/self-intersection/)

function tube(t,n=32) {
  const positions=[],indices=[]
  for(let i=0;i<n;i++) {
    const a=2*Math.PI*i/n
    for(const [r,z] of [[5,0],[5,10],[5-t,10],[5-t,0]]) positions.push(r*Math.cos(a),r*Math.sin(a),z)
    const x=4*i,y=4*((i+1)%n)
    for(let j=0;j<4;j++) {
      const k=(j+1)%4
      indices.push(x+j,y+j,y+k,x+j,y+k,x+k)
    }
  }
  return {positions,indices}
}
// A .5 mm bore is air. The solid wall on the second tube is genuinely thin.
for(const mesh of variants(tube(4.75))) assert.deepEqual(scan(mesh),empty)
for(const mesh of variants(tube(1.16))) near(scan(mesh).minimum,1.16*Math.cos(Math.PI/32))

const sample=JSON.parse(fs.readFileSync('src/sample.json'))
const bytes=Buffer.from(sample.density,'base64')
const density=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4)
const {mesh}=surface(problem(defaults),density,sample.curve,sample.fraction)
const start=performance.now()
assert.deepEqual(scan(mesh,buildDefaults.wall),empty)
const middle=performance.now()
const result=inspectExport(mesh,2.8,true)
const end=performance.now()
assert.equal(wallCheck(mesh,2.8).thin,0)
assert.equal(result.probes,sample.triangles)
assert.equal(result.thin,0)
assert.equal(result.spans.thin,1)
near(result.spans.minimum,2.79629556)
assert.deepEqual(result.spans.faces,[104809,106743])
console.log('Continuous spans passed on synthetic cases and',sample.triangles,'sample faces in',
  Math.round(middle-start),'ms at the default target and',Math.round(end-middle),'ms at 2.8 mm')
