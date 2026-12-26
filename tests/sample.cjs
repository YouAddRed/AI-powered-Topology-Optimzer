const fs=require('node:fs'), vm=require('node:vm')
for(const name of ['solid','geometry','optimize'])
  vm.runInThisContext(fs.readFileSync('src/'+name+'.js','utf8'),{filename:name})
const c={...defaults,goal:'efficient',...JSON.parse(process.argv[2]||'{}')}
const m=problem(c)
c.radius=smoothingRadius(m)
console.log(m.nx,m.ny,m.nz)
const result=optimize(m,c,s=>{
  if(s.iter%6===0||s.curve) console.log(s.iter||s.curve,s.compliance||'')
})
const {mesh,fill,density,work,originalWork,...data}=result
if(!originalWork) throw Error(result.originalError)
console.log(data.results)
const path=process.argv[3]||'examples/Cantilever'
fs.writeFileSync(path+'.stl',new Uint8Array(writeSTL(mesh)))
fs.writeFileSync(path+'.json',JSON.stringify({config:c,...data},null,2))
if(!process.argv[3]){
  const encode=arr=>Buffer.from(arr.buffer).toString('base64')
  fs.writeFileSync('src/sample.json',JSON.stringify({...data,density:encode(density),work:encode(work),originalWork:encode(originalWork)}))
}
