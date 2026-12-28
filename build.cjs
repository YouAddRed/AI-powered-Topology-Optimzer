const fs=require('node:fs')
const read=name=>fs.readFileSync('src/'+name,'utf8')
// Keep the offline copy self-contained, including the font licenses.
const css=read('style.css').replace(/url\(([-a-z]+\.woff2)\)/g,(_,file)=>
  'url(data:font/woff2;base64,'+fs.readFileSync('src/'+file).toString('base64')+')')
const files={
  STYLE:css+'\n/*\n'+read('FONTS.txt')+'*/',SAMPLE:read('sample.json'),
  ENGINE:['solid','geometry','build','reactions','ribs','optimize','refined','adaptive','refinement','verify'].map(name=>read(name+'.js')).join('\n'),
  VIEWER:read('paint.js')+'\n'+read('viewer.js')+'\n'+read('replay.js'),
  APP:['filament','bracing','app','compare'].map(name=>read(name+'.js')).join('\n')
}
const page=read('index.html').replace(/\/\* (\w+) \*\//g,(_,key)=>files[key])
fs.writeFileSync('Forma3D.html',page)
fs.mkdirSync('public',{recursive:true})
fs.writeFileSync('public/index.html',page)
