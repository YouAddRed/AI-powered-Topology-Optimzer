const fs = require('node:fs'), vm = require('node:vm')
globalThis.bracketSTL=()=>Uint8Array.from(fs.readFileSync('examples/Bracket.stl')).buffer
globalThis.boreSTL=()=>Uint8Array.from(fs.readFileSync('examples/Bore.stl')).buffer
globalThis.exampleSample=()=>JSON.parse(fs.readFileSync('src/sample.json','utf8'))
globalThis.exampleSTL=()=>{
  const data=fs.readFileSync('examples/Cantilever.stl')
  return data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength)
}
const load = path => vm.runInThisContext(fs.readFileSync(path, 'utf8'), {filename:path})
for(const name of ['solid','geometry','build','reactions','ribs','regions','optimize','refined','adaptive','refinement','verify','paint','repair']) {
  const path='src/'+name+'.js'
  if(fs.existsSync(path)) load(path)
}
const tests=process.argv.slice(2)
for(const name of tests.length?tests:['solid','bending','symmetry','geometry','refined','adaptive','verify','contacts','reactions','paint','inputs','paths','settle','fields','optimize','goals','selection','build','walls','printing','ribs','voids','clearance','guides','regions','repair','recovery']) {
  console.log(name, load('tests/'+name+'.js'))
}
