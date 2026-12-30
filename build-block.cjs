const {execFileSync}=require('node:child_process')
execFileSync(process.argv[2] || 'zig', [
  'cc','-target','wasm32-freestanding','-nostdlib','-O3','-fno-fast-math','-ffp-contract=off',
  '-Wl,--no-entry','-Wl,-z,stack-size=65536','-Wl,--strip-all',
  '-Wl,--export=multiply','-Wl,--export=__heap_base','-Wl,--export-memory',
  'src/block.c','-o','src/block.wasm'
],{cwd:__dirname,stdio:'inherit'})
