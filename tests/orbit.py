"""Compare the same cantilever orbit in two built HTML files. See TESTING.md."""
import argparse, json, os, statistics, time
from pathlib import Path
from browser import ROOT, main

options=argparse.ArgumentParser(description=__doc__)
options.add_argument('baseline',type=Path)
options.add_argument('candidate',type=Path,nargs='?',default=ROOT/'Forma3D.html')
options.add_argument('--profile',action='store_true')
options.add_argument('--output',type=Path)
args=options.parse_args()
os.environ.setdefault('TEST_TIMEOUT','180')
def trial(cdp,js,page):
    cdp('Page.navigate',url=page.resolve().as_uri())
    for _ in range(300):
        if js("location.href")==page.resolve().as_uri() and js("document.readyState==='complete' && document.getElementById('state')?.textContent==='Solved example'"): break
        time.sleep(.05)
    else: raise RuntimeError('Example did not load in '+str(page))
    assert js("result.triangles===result.mesh.indices.length/3 && result.triangles>0 && !$('export').disabled")
    js("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))")
    x,y=js("(()=>{const r=$('scene').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()")
    cdp('Input.dispatchMouseEvent',type='mousePressed',x=x,y=y,button='left',buttons=1,clickCount=1)
    if args.profile:
        cdp('Profiler.enable')
        cdp('Profiler.start')
    elapsed=js("""(async()=>{
        const canvas=$('scene'), yaw=view.yaw, times=[]
        const rect=canvas.getBoundingClientRect()
        const digest=()=>{
          const copy=document.createElement('canvas')
          copy.width=96;copy.height=64
          const ctx=copy.getContext('2d')
          ctx.drawImage(canvas,0,0,96,64)
          const data=ctx.getImageData(0,0,96,64).data
          if(!data.some(v=>v)) throw Error('No image')
          return data.reduce((a,b)=>Math.imul(a^b,16777619),0)
        }
        let before
        for(let i=1;i<=24;i++){
          const start=performance.now()
          canvas.dispatchEvent(new PointerEvent('pointermove',{buttons:1,pointerId:1,pointerType:'mouse',
            clientX:rect.left+rect.width/2+i*5,clientY:rect.top+rect.height/2+i*2}))
          await new Promise(requestAnimationFrame)
          if(i===4)before=digest()
          if(i>4)times.push(performance.now()-start)
        }
        if(before===digest() || Math.abs(view.yaw-yaw)<.85)throw Error('Orbit did not move')
        return times
    })()""")
    if args.profile:
        profile=cdp('Profiler.stop')['profile']
        import collections
        hits=collections.Counter()
        for node in profile['nodes']:
            hits[node['callFrame']['functionName'] or '<anonymous>']+=node['hitCount']
        print('CPU samples',hits.most_common(12),flush=True)
    cdp('Input.dispatchMouseEvent',type='mouseReleased',x=x+120,y=y+48,button='left')
    js("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))")
    return elapsed

def measure(cdp,js):
    cdp('Page.enable')
    cdp('Emulation.setDeviceMetricsOverride',width=1440,height=920,deviceScaleFactor=1,mobile=False)
    report={'browser':cdp('Browser.getVersion')['product'],'baseline':[],'candidate':[]}
    for run in range(1 if args.profile else 5):
        for key in ['baseline','candidate']:
            values=trial(cdp,js,getattr(args,key))
            report[key].append(values)
            print(key,run+1,round(statistics.median(values),2),'ms',flush=True)
            if args.profile: return
    for key in ['baseline','candidate']:
        medians=list(map(statistics.median,report[key]))
        print(key,'median and range',statistics.median(medians),min(medians),max(medians))
    if args.output: args.output.write_text(json.dumps(report,indent=2))
if __name__=='__main__': main(measure)
