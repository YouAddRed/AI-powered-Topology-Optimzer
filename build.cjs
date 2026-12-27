const fs=require('node:fs')
const read=name=>fs.readFileSync('src/'+name,'utf8')
const files={
  STYLE:read('style.css'),SAMPLE:read('sample.json'),
  ENGINE:['solid','geometry','build','optimize'].map(name=>read(name+'.js')).join('\n'),
  VIEWER:read('paint.js')+'\n'+read('viewer.js')+'\n'+read('replay.js'),APP:read('app.js')
}
const page=read('index.html').replace(/\/\* (\w+) \*\//g,(_,key)=>files[key])
fs.writeFileSync('Forma3D.html',page)
fs.mkdirSync('public',{recursive:true})
fs.writeFileSync('public/index.html',page)
