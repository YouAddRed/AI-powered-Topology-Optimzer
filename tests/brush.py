"""Drive real brush strokes through the standalone page, then solve and export."""
import base64, json, math, os, shutil, tempfile, time
from pathlib import Path
from browser import main, ROOT

def paint(cdp,js):
    def wait(expr,seconds=12):
        start=time.monotonic()
        while not js(expr):
            if time.monotonic()-start>seconds:
                raise RuntimeError(expr+' '+str(js("document.body.innerText.slice(-550)")))
            time.sleep(.06)
    def frame():
        js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))')

    def click(id):
        js("$('"+id+"').click()")
        frame()
    def shot(name):
        frame()
        data=cdp('Page.captureScreenshot',format='png')['data']
        out=Path(tempfile.gettempdir())/'FormaTests'
        out.mkdir(exist_ok=True)
        (out/(name+'.png')).write_bytes(base64.b64decode(data))
    def point(x,y,z):
        return js(f"screenPoint({x},{y},{z})")
    def stroke(*pts, cancel=False):
        def event(kind,p):
            cdp('Input.dispatchMouseEvent',type=kind,x=p[0],y=p[1],button='left',
                buttons=0 if kind=='mouseReleased' else 1,clickCount=1)
        event('mousePressed',pts[0])
        for p in pts[1:]: event('mouseMoved',p)
        if cancel: cdp('Input.dispatchKeyEvent',type='keyDown',key='Escape',code='Escape')
        event('mouseReleased',pts[-1])
        frame()
    def size(w,h):
        cdp('Emulation.setDeviceMetricsOverride',width=w,height=h,deviceScaleFactor=1,mobile=False)
        frame()

    cdp('Page.enable')
    size(1440,920)
    cdp('Page.navigate',url=(ROOT/'Forma3D.html').as_uri())
    wait("document.getElementById('state')?.textContent==='Solved example'")
    js("""function screenPoint(...xyz) {
        const r=$('scene').getBoundingClientRect(),p=view.project(...xyz)
        return [p[0]+r.left,p[1]+r.top]
    }
    function change(id,v){$(id).value=v;$(id).dispatchEvent(new Event('input',{bubbles:true}))}
    function total(d=2){return model.forces[0].reduce((s,n,i)=>i%3===d?s+n:s,0)}
    """)
    click('paintForce')
    wait('!!view.hit')
    x,y=point(100,0,32)
    stroke((x-28,y+20),(x+28,y-20),cancel=True)
    assert js("!!result && !loads[0].paint && !$('export').disabled"),'Escape committed a stroke'
    click('paintForce')
    wait('!!view.hit')
    stroke(point(80,0,34),point(98,0,46),point(119,0,29))
    assert js("!result && $('export').disabled && !model.issue && model.loads[0].faceCount>8")
    assert js("loads[0].paint.every(([code])=>code%6===2) && Math.abs(total()+200)<1e-8"),'Paint crossed through the part'
    shot('brush')
    first=js('model.loads[0].areaMM2')
    assert js('loads[0].paintPitchMM===grid.pitch')
    js("view.reset(Math.PI,0)")
    frame()
    assert js("$('vectors').textContent.includes('back')")
    click('erase')
    stroke(point(98,36,46))
    assert js('model.loads[0].areaMM2')==first, 'Erasing cut through the part'
    click('paintForce')
    js('view.reset()')
    frame()
    before=js('actions.length')
    stroke(point(80,0,34),point(98,0,46),point(119,0,29))
    assert first==js('model.loads[0].areaMM2') and before==js('actions.length')
    click('erase')
    stroke(point(98,0,46))
    assert js('model.loads[0].areaMM2')<first and abs(js('total()')+200)<1e-8
    click('undoPoint')
    assert js('model.loads[0].areaMM2')==first
    click('done')
    click('addHere')
    js("change('brushSize',24)")
    stroke(point(64,18,66),point(89,18,66))
    shot('brush-detail')
    click('undoPoint')
    click('done')
    js("change('resolution',16);change('iterations',12);change('goal','volume');change('fraction',50)")
    wait("model?.nx===16 && !$('run').disabled")
    assert abs(js('model.loads[0].areaMM2')/first-1)<.09
    assert abs(js('total()')+200)<1e-8
    js("change('resolution',48)")
    wait("model?.nx===48 && !$('run').disabled")
    assert js('model.loads[0].areaMM2')==first
    js("change('resolution',16)")
    wait("model?.nx===16 && !$('run').disabled")
    click('addHere')
    js("change('brushSize',26)")
    stroke(point(60,18,63),point(90,18,63))
    assert js("model.loads.length===2 && loads[1].paint.length && selected===1 && Math.abs(total()+400)<1e-7")
    assert js("loads[1].paint.every(([code])=>code%6===5)"), 'Unexpected back-face paint'
    click('done')
    js("change('force',75)")
    wait("!!model && !model.issue && Math.abs(total()+275)<1e-8")
    shot('brush-two')
    click('run')
    wait("!worker",75)
    assert js("!!result && result.cases[0].motions.length===2"),js("$('notice').textContent")
    click('solid')
    shot('brush-solved')
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as out:
        cdp('Browser.setDownloadBehavior',behavior='allow',downloadPath=out)
        click('export')
        wait("!$('saveDesign').disabled")
        click('saveDesign')
        for _ in range(100):
            stls=list(Path(out).glob('*.stl'))
            if stls: break
            time.sleep(.05)
        click('report')
        assert js("$('contents').innerText.includes('faces')")
        click('json')
        for _ in range(100):
            files=list(Path(out).glob('*.json'))
            if files: break
            time.sleep(.05)
        report=json.loads(files[0].read_bytes())
        assert stls[0].stat().st_size==84+50*report['triangles']
        saved=Path(tempfile.gettempdir())/'FormaTests'/'Painted'
        shutil.copyfile(stls[0],saved.with_suffix('.stl'))
        shutil.copyfile(files[0],saved.with_suffix('.json'))
        assert report['config']['loads']==js("config.loads")
        assert [area['force'] for area in report['paintedAreas']]==['F1','F2']
        assert [area['areaMM2'] for area in report['paintedAreas']]==js("model.loads.map(l=>l.areaMM2)")
        assert all(l['paint'] and l['paintGrid'][0]==16 for l in report['config']['loads'])
    print('Stroke, union, erase, undo, grid change, second load and solved report passed',flush=True)
    click('close')
    click('restore')
    js("view.reset(0,0);change('brushSize',64)")
    click('paintForce')
    p=point(100,0,30)
    stroke(p)
    area=js("model.loads[0].areaMM2")
    radius=32*js("model.pitch/view.cellScale")
    assert abs(area/math.pi/radius**2-1)<.04, 'Area of a head-on circle differs from the footprint'
    assert js("model.loads[0].center.map(n=>n*model.pitch).every((n,k)=>Math.abs(n-[100,0,30][k])<.2)")
    click('erase')
    assert p==point(100,0,30), 'Part moved after the first stroke'
    stroke(p)
    assert js("!model.loads[0].count && $('run').disabled && !$('notice').hidden")
    click('undoPoint')
    assert js("!$('run').disabled && Math.abs(total()+200)<1e-8")
    click('done')
    click('placeForce')
    stroke(point(112,0,32))
    assert js("!!loads[0].cell && !loads[0].paint && !model.issue")
    click('done')
    click('restore')
    size(390,844)
    click('paintForce')
    wait('!!view.hit')
    start=point(82,0,32)
    end=point(106,0,32)
    def touch(kind,p=None):
        cdp('Input.dispatchTouchEvent',type=kind,touchPoints=[dict(x=p[0],y=p[1])] if p else [])
    touch('touchStart',start)
    touch('touchMove',end)
    touch('touchEnd')
    wait('!!loads[0].paint?.length')
    assert js("!model.issue && Math.abs(total()+200)<1e-7")
    assert js("""(()=>{
        const cells=loads[0].paint.filter(([code])=>{
          const [x,y,z]=faceCell(code,paintDimensions(model))
          return x>=28 && x<=34 && z>=9 && z<=11 && code%6===2
        })
        return cells.length===21 && cells.every(([_,lo,hi])=>lo===0xffffffff&&hi===lo)
    })()"""),'Gaps between coplanar faces'
    shot('brush-phone')
    size(320,760)
    assert js("document.documentElement.scrollWidth<=innerWidth && $('placement').getBoundingClientRect().left>=0")
    shot('brush-narrow')
    print('Known circular area, empty patch, return to point and touch painting passed',flush=True)

    size(1440,920)
    click('restore')
    doc=cdp('DOM.getDocument')['root']['nodeId']
    file=cdp('DOM.querySelector',nodeId=doc,selector='#file')['nodeId']
    cdp('DOM.setFileInputFiles',nodeId=file,files=[str(ROOT/'examples'/'Cantilever.stl')])
    wait("$('preset').value==='custom' && !$('run').disabled")
    click('paintForce')
    wait('!!view.hit')
    stroke((1114,406),(1100,414))
    assert js("loads[0].paint.length>1 && !model.issue && Math.abs(total()+200)<1e-7")
    shot('brush-import')
    print('Imported STL accepted the brush',flush=True)
    cdp('Page.navigate',url=(ROOT/'Forma3D.html').as_uri()+'?example#paint')
    wait("document.getElementById('viewport')?.dataset.place==='paint' && !!view.hit")
    click('done')
    assert js("!!result && !$('export').disabled"),'Opening the brush discarded the solved example'

if __name__=='__main__':
    os.environ.setdefault('TEST_TIMEOUT','150')
    main(paint)
