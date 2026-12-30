const fs=require('node:fs')
const vm=require('node:vm')
const assert=require('node:assert/strict')
for(const name of ['solid','geometry','build','reactions','ribs','optimize','inspect'])
  vm.runInThisContext(fs.readFileSync('src/'+name+'.js','utf8'),{filename:name})

const first=[0,0,0, 4,0,0, 0,4,0]
const pair=other=>inspectExport({positions:first.concat(other),indices:[0,1,2,3,4,5]},1)
assert.throws(()=>pair([1,1,-1, 1,1,1, 2,2,1]),/self-intersection/)
assert.throws(()=>pair([1,1,0, 1,2,0, 2,1,0]),/self-intersection/)
assert.throws(()=>pair([-1,2,0, 5,2,0, 2,-1,0]),/self-intersection/)
// Bounds overlap but the triangles are separated.
pair([1,4,0, 4,1,0, 4,4,0])
pair([1,4,1, 4,1,-1, 4,4,0])
pair([1,1,1e-7, 1,2,1e-7, 2,1,1e-7])
inspectExport({positions:first.concat([1,1,0, 1,2,0]),indices:[0,1,2,0,3,4]},1)

function panel(t) {
  return {
    positions:Float32Array.of(0,0,0, 10,0,0, 10,8,0, 0,8,0, 0,0,t, 10,0,t, 10,8,t, 0,8,t),
    indices:Uint32Array.of(0,2,1,0,3,2,0,1,5,0,5,4,1,2,6,1,6,5,2,3,7,2,7,6,3,0,4,3,4,7,4,5,6,4,6,7)
  }
}
const small=panel(.25)
small.positions=small.positions.map(x=>x+500)
assert.deepEqual(inspectExport(small,1),{probes:12,thin:4,minimum:.25})
for(const t of [.8,1.2,1.6]) {
  const scan=inspectExport(bedMesh(panel(t),'+Z',35,45),1.2)
  assert.equal(scan.thin,t<1.2 ? 4 : 0)
  if(scan.thin) assert.ok(Math.abs(scan.minimum-t)<2e-6)
  else assert.equal(scan.minimum,null)
}

// A nearer slanted exit should prevent tracing through air to the far triangle.
const blocked={
  positions:first.concat([0,0,-2.3, 0,4,-2.3, 4,0,-.3],[0,0,-2.5, 0,8,-2.5, 8,0,-2.5]),
  indices:[0,1,2,3,4,5,6,7,8]
}
assert.equal(inspectExport(blocked,3).thin,0)

function tube(t,n) {
  const positions=[],indices=[]
  for(let i=0;i<n;i++) {
    const a=2*Math.PI*i/n
    for(const [r,z] of [[5,0],[5,10],[5-t,10],[5-t,0]])
      positions.push(r*Math.cos(a),r*Math.sin(a),z)
    const x=4*i,y=4*((i+1)%n)
    for(let j=0;j<4;j++) {
      const k=(j+1)%4
      indices.push(x+j,y+j,y+k,x+j,y+k,x+k)
    }
  }
  return {positions,indices}
}
for(const t of [1.16,1.24]) {
  const n=128, mesh=bedMesh(tube(t,n),'+Z',31,17)
  const scan=inspectExport(mesh,1.2)
  assert.equal(scan.probes,8*n)
  assert.equal(scan.thin,t<1.2 ? 4*n : 0)
  if(scan.thin) assert.ok(Math.abs(scan.minimum-t*Math.cos(Math.PI/n))<2e-6)
}

const sample=JSON.parse(fs.readFileSync('src/sample.json'))
const bytes=Buffer.from(sample.density,'base64')
const density=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4)
const {mesh}=surface(problem(defaults),density,sample.curve,sample.fraction)
const start=performance.now()
assert.deepEqual(inspectExport(mesh,buildDefaults.wall),{probes:sample.triangles,thin:0,minimum:null})
console.log('Export inspection passed on synthetic cases and',sample.triangles,'sample faces in',
  Math.round(performance.now()-start),'ms for the sample')
