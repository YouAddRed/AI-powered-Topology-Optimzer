// Each extraction has its own process so peak RSS is independent of earlier runs.
const assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm')
const {execFileSync}=require('node:child_process')
const {createHash}=require('node:crypto')

function measure(name) {
  const source=['solid','geometry','build','reactions','ribs','optimize'].map(file=>
    fs.readFileSync(file==='geometry'?0:'src/'+file+'.js','utf8')).join('\n')
  const {surface,problem,defaults,validateMesh}=vm.compileFunction(source+'\nreturn {surface,problem,defaults,validateMesh}')()
  const sample=JSON.parse(fs.readFileSync('src/sample.json','utf8'))
  const density=new Float32Array(Uint8Array.from(Buffer.from(sample.density,'base64')).buffer)
  const beam=name==='beam',symmetry='XYZ'.includes(name) ? name : undefined
  const m=problem({...defaults,resolution:defaults.resolution*(beam?2:1),symmetry})
  const {nx,ny,nz}=m
  const field=beam ? Float32Array.from(m.active,(_,i)=>{
    const x=i%nx,y=Math.floor(i/nx)%ny,z=Math.floor(i/(nx*ny))
    return density[(x>>1)+nx/2*((y>>1)+ny/2*(z>>1))]
  }) : density
  const projection={eroded:sample.level+.05,dilated:sample.level-.05}[name]
  global.gc()
  const before=process.memoryUsage().rss/1024,start=performance.now()
  const {mesh,fill,level,trimmed}=surface(m,field,sample.curve,sample.fraction,false,projection)
  const stats=validateMesh(mesh)
  const ms=Math.round(performance.now()-start),peakKiB=process.resourceUsage().maxRSS
  const {positions,indices}=mesh
  const digest=createHash('sha256').update(positions).update(indices).update(fill).digest('hex')
  return {ms,peakKiB,extraKiB:peakKiB-before,
    result:{nx,ny,nz,vertices:positions.length/3,triangles:indices.length/3,level,trimmed,digest,stats}}
}

if(process.argv[2]) console.log(JSON.stringify(measure(process.argv[2])))
else {
  const baseline='6ca172f'
  const old=execFileSync('git',['show',baseline+':src/geometry.js'])
  const current=fs.readFileSync('src/geometry.js')
  console.log(process.version,baseline,'vs current')
  for(const name of ['sample','beam','X','Y','Z','eroded','dilated']) {
    const [a,b]=[old,current].map(input=>
      JSON.parse(execFileSync(process.execPath,['--expose-gc',__filename,name],{input})))
    assert.deepEqual(b.result,a.result,name)
    console.log(name,b.result.triangles,'triangles, peak KiB',a.peakKiB,b.peakKiB,
      'extra KiB',a.extraKiB,b.extraKiB,'ms',a.ms,b.ms)
  }
  console.log('Identical positions, indices, fill, level and trim')
}
