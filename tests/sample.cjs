const fs=require('node:fs'), vm=require('node:vm')
for(const name of ['solid','geometry','build','reactions','ribs','regions','optimize'])
  vm.runInThisContext(fs.readFileSync('src/'+name+'.js','utf8'),{filename:name})
const c={...defaults,goal:'efficient',build:buildDefaults,...JSON.parse(process.argv[2]||'{}')}
const m=problem(c)
c.radius=smoothingRadius(m)
console.log(m.nx,m.ny,m.nz)
const result=optimize(m,c,s=>{
  if(s.iter%6===0||s.curve) console.log(s.iter||s.curve,s.compliance||'')
})
const {mesh,fill,density,fields,originalFields,frames,alternatives,...data}=result
if(!originalFields) throw Error(result.originalError)
console.log(data.results)
const path=process.argv[3]||'examples/Cantilever'
fs.writeFileSync(path+'.stl',new Uint8Array(writeSTL(mesh)))
fs.writeFileSync(path+'.json',JSON.stringify({config:c,...data},null,2))
if(!process.argv[3]){
  const encode=arr=>Buffer.from(arr.buffer).toString('base64')
  const maps=set=>Object.fromEntries(Object.entries(set).map(([k,v])=>[k,encode(v)]))
  fs.writeFileSync('src/sample.json',JSON.stringify({...data,density:encode(density),
    alternatives:alternatives.map(d=>({...d,density:encode(d.density)})),
    fields:maps(fields),originalFields:maps(originalFields),frames:frames.map(({iter,values})=>({iter,values:encode(values)}))}))
}
