const fs = require('node:fs'), vm = require('node:vm')
globalThis.exampleSample=()=>JSON.parse(fs.readFileSync('src/sample.json','utf8'))
globalThis.exampleSTL=()=>{
  const data=fs.readFileSync('examples/Cantilever.stl')
  return data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength)
}
const load = path => vm.runInThisContext(fs.readFileSync(path, 'utf8'), {filename:path})
for(const name of ['solid','geometry','build','optimize','refined','adaptive','refinement','verify','paint']) {
  const path='src/'+name+'.js'
  if(fs.existsSync(path)) load(path)
}
const tests=process.argv.slice(2)
for(const name of tests.length?tests:['solid','symmetry','geometry','refined','adaptive','verify','contacts','paint','inputs','fields','optimize','goals','selection','build','walls','printing']) {
  console.log(name, load('tests/'+name+'.js'))
}
