"""Exercise picking whole visible faces, multi-cell edits and a two-load solve."""
from browser import ROOT, main
from pathlib import Path
import base64, tempfile, time

def check(cdp,js):
    def wait(expr,timeout=20):
        end=time.monotonic()+timeout
        while not js(expr):
            if time.monotonic()>end: raise RuntimeError(expr+' '+str(js("document.body.innerText.slice(-390)")))
            time.sleep(.1)
    def frame():
        js("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))")
    def click(id):
        js("$('"+id+"').click()")
        frame()
    def drag(*points,cancel=False):
        def event(kind,point):
            x,y=js(f"pos({point[0]},{point[1]})")
            cdp('Input.dispatchMouseEvent',type=kind,x=x,y=y,button='left',buttons=0 if kind=='mouseReleased' else 1,clickCount=1)
        event('mousePressed',points[0])
        for p in points[1:]: event('mouseMoved',p)
        if cancel: cdp('Input.dispatchKeyEvent',type='keyDown',key='Escape',code='Escape')
        event('mouseReleased',points[-1])
        frame()
    def shot(label,w,h):
        cdp("Emulation.setDeviceMetricsOverride",width=w,height=h,deviceScaleFactor=1,mobile=False)
        time.sleep(.4)
        folder=Path(tempfile.gettempdir(),'FormaTests')
        folder.mkdir(exist_ok=True)
        (folder/(label+'.png')).write_bytes(base64.b64decode(cdp("Page.captureScreenshot",format="png")["data"]))
        assert js("document.documentElement.scrollWidth<=innerWidth && document.querySelector('.pickbar').getBoundingClientRect().left>=0")
    cdp('Page.enable')
    cdp('Page.navigate',url=(ROOT/'Forma3D.html').as_uri()+'#cells')
    wait("document.getElementById('state')?.textContent==='Solved example' && !!view.hit")
    js("""function pos(x,z) {
        const r=$('scene').getBoundingClientRect(), p=view.project((x+.5)*model.pitch,0,(z+.5)*model.pitch)
        return [p[0]+r.left,p[1]+r.top]
    }
    function change(id,v){$(id).value=v;$(id).dispatchEvent(new Event('input',{bubbles:true}))}
    function total(){return model.forces[0].reduce((s,n,i)=>i%3===2?s+n:s,0)}
    """)
    drag((25,10),(31,14),cancel=True)
    assert js("!!result && !loads[0].paint")
    click('chooseCells')
    wait("!!view.hit && view.tool==='cells'")
    assert js("""(()=>{
      const stroke={initial:new Map()}, blank={...view,hit:new Uint32Array(view.hit.length)}
      const front=(x,z)=>6*(x+model.nx*model.ny*z)+2
      selectCellFaces(blank,stroke,front(25,10))
      selectCellFaces(blank,stroke,front(31,14))
      return stroke.masks.size===2 && !selectCellFaces(blank,stroke,front(31,14)+1)
    })()""")
    drag((25,10),(37,16),(31,14))
    assert js("model.loads[0].faceCount===35 && model.loads[0].areaMM2===315 && Math.abs(total()+200)<1e-9"),js("$('pickHint').textContent")
    assert js("config.loads[0].paint.every(([code,lo,hi])=>code%6===2 && lo===4294967295 && hi===lo)")
    assert js("model.loads[0].center.every((v,i)=>Math.abs(v-[28.5,0,12.5][i])<1e-8)")
    drag((27,11),(29,13))
    assert js("model.loads[0].faceCount===26")
    drag((36,15))
    assert js("model.loads[0].faceCount===27")
    click('undoPoint')
    assert js("model.loads[0].faceCount===26")
    drag((35,5),(42,10))
    shot('cells-detail',1440,900)
    click('done')
    click('brushForce')
    drag((32,6))
    assert js("!loads[0].cellFaces && loads[0].paint.some(([,lo,hi])=>lo!==hi)")
    click('chooseCells')
    drag((24,12))
    assert js("model.loads[0].faceCount===1")
    drag((24,12))
    assert js("$('run').disabled && model.issue.includes('cell face')")
    click('undoPoint')
    drag((25,12),(26,13))
    click('done')
    js("change('resolution',24)")
    wait("model?.nx===24 && !$('run').disabled")
    assert js("config.loads[0].paint.every(([,lo,hi])=>lo===hi && hi===4294967295) && Math.abs(total()+200)<1e-8")
    js("change('resolution',48)")
    wait("model?.nx===48 && !$('run').disabled")
    assert js("model.loads[0].faceCount===5")
    click('restore')
    js("change('resolution',16);change('iterations',12);change('goal','volume');change('fraction',45)")
    wait("model?.nx===16 && !$('run').disabled")
    click('cellForce')
    drag((12,2),(14,4))
    click('done')
    click('addHere')
    drag((8,4))
    click('done')
    click('cellForce')
    drag((8,4),(9,5))
    assert js("loads[0].paint.length===9 && loads[1].paint.length===4 && Math.abs(total()+400)<1e-9")
    shot('cells-phone',320,760)
    x,y=js("pos(11,3)")
    cdp("Input.dispatchTouchEvent",type="touchStart",touchPoints=[dict(x=x,y=y)])
    cdp("Input.dispatchTouchEvent",type="touchEnd",touchPoints=[])
    wait("loads[1].paint.length===5")
    click('undoPoint')
    assert js("loads[1].paint.length===4 && Math.abs(total()+400)<1e-9")
    click('done')
    shot('cells-closed',320,760)
    click('run')
    wait("!worker",60)
    assert js("result?.cases[0].motions.length===2 && result.residual<1.05e-6"),js("$('notice').textContent")
    print('Rectangle selection, full faces, cancellation, removal, undo, grid transfer, touch and two-load solve passed',flush=True)
if __name__=='__main__': main(check)
