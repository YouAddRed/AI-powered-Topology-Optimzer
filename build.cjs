const fs=require('node:fs')
const read=name=>fs.readFileSync('src/'+name,'utf8')
// Keep the offline copy self-contained, including the font licenses.
const css=read('style.css').replace(/url\(([-a-z]+\.woff2)\)/g,(_,file)=>
  'url(data:font/woff2;base64,'+fs.readFileSync('src/'+file).toString('base64')+')')
const files={
  PACKAGE:read('package.js'),
  CLIP:[read('clip.js'), 'const manifoldSource='+JSON.stringify(read('manifold.js')).replaceAll('<','\\u003c'),
    "const manifoldWasm='"+fs.readFileSync('src/manifold.wasm').toString('base64')+"'",
    '/*\n'+read('MANIFOLD-LICENSE.txt')+'*/'].join('\n'),
  STYLE:css+'\n/*\n'+read('FONTS.txt')+'*/',SAMPLE:read('sample.json'),
  ENGINE:['solid','geometry','source','build','reactions','ribs','regions','inspect','weight','coarse','optimize','refined','adaptive','refinement','verify']
    .map(name=>read(name+'.js')).concat("const blockWasm='"+fs.readFileSync('src/block.wasm').toString('base64')+"'").join('\n'),
  CONTACTS:read('paint.js')+'\n'+read('repair.js'),
  VIEWER:read('viewer.js')+'\n'+read('replay.js'),
  APP:['filament','bracing','region-editor','mating','import','export','studies','fix','app','compare'].map(name=>read(name+'.js')).join('\n')
}
const page=read('index.html').replace(/\/\* (\w+) \*\//g,(_,key)=>files[key])
fs.writeFileSync('Forma3D.html',page)
fs.mkdirSync('public',{recursive:true})
fs.writeFileSync('public/index.html',page)
fs.copyFileSync('src/robots.txt','public/robots.txt')
