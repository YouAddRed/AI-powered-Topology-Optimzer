const fs = require('node:fs'), vm = require('node:vm')
globalThis.bracketSTL=()=>Uint8Array.from(fs.readFileSync('examples/Bracket.stl')).buffer
globalThis.boreSTL=()=>Uint8Array.from(fs.readFileSync('examples/Bore.stl')).buffer
globalThis.exampleSample=()=>JSON.parse(fs.readFileSync('src/sample.json','utf8'))
globalThis.exampleSTL=()=>{
  const data=fs.readFileSync('examples/Cantilever.stl')
  return data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength)
}
const load = path => vm.runInThisContext(fs.readFileSync(path, 'utf8'), {filename:path})
const tests=process.argv.slice(2)
if(tests[0]==='--wasm') {
  tests.shift()
  globalThis.blockWasm=fs.readFileSync('src/block.wasm').toString('base64')
}
for(const name of ['solid','geometry','build','reactions','ribs','regions','inspect','weight','coarse','optimize','refined','adaptive','refinement','verify','paint','repair']) {
  const path='src/'+name+'.js'
  if(fs.existsSync(path)) load(path)
}
for(const name of tests.length?tests:['solid','bending','symmetry','geometry','refined','adaptive','verify','contacts','coarse','cases','weight','mirror','surface-loads','transverse','reactions','paint','inputs','paths','settle','fields','filter','optimize','goals','selection','build','walls','projections','printing','ribs','voids','clearance','guides','regions','repair','recovery']) {
  console.log(name, load('tests/'+name+'.js'))
  if(globalThis.blockWasm && blockModule===null) throw Error('The WebAssembly kernel fell back to JavaScript.')
}
