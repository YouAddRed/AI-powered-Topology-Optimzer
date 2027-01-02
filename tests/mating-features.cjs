'use strict'
const fs=require('node:fs'),assert=require('node:assert/strict')
const engine=['geometry','source'].map(name=>fs.readFileSync(__dirname+'/../src/'+name+'.js','utf8')).join('\n')
const {sourceTriangles,sourceSTL,voxelize,matingCandidates,interfacePlan,writeSTL}=new Function(engine+
  '\nreturn {sourceTriangles,sourceSTL,voxelize,matingCandidates,interfacePlan,writeSTL}')()

// Revolve a closed profile. The last band is the underside of the pad.
function washer(profile,n=48){
  const points=[]
  const rings=profile.map(([r,z])=>Array.from({length:n},(_,i)=>{
    const angle=2*Math.PI*i/n
    return [r*Math.cos(angle),r*Math.sin(angle),z]
  }))
  for(let i=0;i<rings.length;i++){
    const a=rings[i],b=rings[(i+1)%rings.length]
    for(let j=0;j<n;j++){
      const k=(j+1)%n
      points.push(...a[j],...b[j],...b[k],...a[j],...b[k],...a[k])
    }
  }
  return sourceTriangles(new Float32Array(points))
}
const profile=[[8,0],[8,12],[12,16],[32,16],[32,0]]
const part=washer(profile),mesh=sourceSTL(part),grid=voxelize(part,32)
if(process.argv[2]==='--source') fs.writeFileSync(process.argv[3],Buffer.from(writeSTL(mesh)),{flag:'wx'})
const choices=matingCandidates(mesh,2)
assert.equal(choices.length,3) // Do not offer the convex outside wall.
const pair=choices.find(p=>p.label.includes('Countersink'))
const pad=choices.find(p=>p.label==='Flat pad +Z')
assert.equal(pair.selections.length,2)
assert.equal(pad.selections.length,1)
assert.equal(grid.interfaces,undefined)
const plan=interfacePlan(mesh,grid,[...pair.selections,...pad.selections])
assert.deepEqual(plan.patches.map(p=>p.triangles.length),[96,96,96])
assert.deepEqual(new Set(pair.triangles),new Set(plan.patches.slice(0,2).flatMap(p=>p.triangles)))
assert.deepEqual(new Set(pad.triangles),new Set(plan.patches[2].triangles))
assert.equal(matingCandidates(mesh,2,plan.patches).length,1)

// A rounded lip runs into the top plane. No smooth candidate may include it.
const blend=washer([[8,0],[8,12],[8.14,13],[8.55,14],[9.2,14.8],[10,15.45],[11,15.86],...profile.slice(2)])
assert.deepEqual(matingCandidates(sourceSTL(blend),2).map(p=>p.label),['Flat pad -Z'])
const dense=sourceSTL(washer(profile,1024))
assert.equal(matingCandidates(dense,2).some(c=>c.selections.some(s=>s.curved)),false)
assert.throws(()=>matingCandidates(sourceSTL(washer(profile,5001)),2),/50,000/)
console.log('Countersink and adjoining pad matched the accepted triangles. Fillet and dense limits passed.')
