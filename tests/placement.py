import base64, json, os, struct, tempfile, time
from pathlib import Path
from browser import ROOT, main

os.environ.setdefault("TEST_TIMEOUT", "100")
def placement(cdp, js):
    def wait(expr, timeout=8):
        start = time.monotonic()
        while not js(expr):
            if time.monotonic()-start > timeout:
                raise RuntimeError(expr + " timed out " + str(js("document.body.innerText.slice(-650)")))
            time.sleep(.05)

    def frame():
        js("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))")

    def screen(name):
        frame()
        folder=Path(tempfile.gettempdir())/'FormaTests'
        folder.mkdir(exist_ok=True)
        data=cdp("Page.captureScreenshot",format="png")["data"]
        (folder/(name+'.png')).write_bytes(base64.b64decode(data))

    def mouse(kind, x, y, down=False):
        cdp('Input.dispatchMouseEvent', type=kind,x=x,y=y,
            button='left' if down or kind=='mouseReleased' else 'none',buttons=int(down),clickCount=1)

    def click(x,y):
        mouse('mouseMoved',x,y)
        mouse('mousePressed',x,y,True)
        mouse('mouseReleased',x,y)
        frame()

    def button(name):
        x,y=js("(()=>{const r=$('"+name+"').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()")
        click(x,y)

    def size(w,h):
        cdp('Emulation.setDeviceMetricsOverride',width=w,height=h,deviceScaleFactor=1,mobile=False)

    cdp('Page.enable')
    size(1440,920)
    cdp('Page.navigate',url=(ROOT/'Forma3D.html').as_uri())
    wait("document.getElementById('state')?.textContent==='Solved example'")
    frame()
    def drag_force(index):
        x,y=js("""(()=>{const r=$('vectors').querySelector('[data-force="%d"] circle').getBoundingClientRect()
            return [r.left+r.width/2,r.top+r.height/2]})()""" % index)
        mouse('mousePressed',x,y,True)
        mouse('mouseMoved',x+34,y-18,True)
        mouse('mouseReleased',x+34,y-18)
        frame()

    js("""function change(id,v){$(id).value=v;$(id).dispatchEvent(new Event('input',{bubbles:true}))}
        change('preset','stand');change('force',0);change('force',.5)""")
    wait("!$('run').disabled && model.loads[0].magnitude===.5")
    assert js("model.loads[0].vector.join()==='0.5,0,0'"), "Decimal input redirected F1"
    js("change('preset','bridge');view.reset(Math.PI/2,1.55)")
    frame()
    button('fitView')
    assert js("""[0,160].every(x=>[0,55].every(z=>{
        const y=view.project(x,0,z)[1]
        return y>=0 && y<=$('scene').clientHeight
    }))"""), "Fit clipped the bridge"
    button('placeForce')
    js("change('iterations','')")
    wait("!model")
    assert js("$('moveForce').disabled && $('addForce').disabled && !view.hit")
    button('restore')
    button('placeForce')
    for yaw, behind in ((-0.53, True), (0.53, False)):
        js(f"view.reset({yaw},.32)")
        frame()
        label = js("$('vectors').textContent")
        assert ('back' in label) == behind, (yaw, label)
        assert js("model.loads[0].vector.join()==='0,0,-200'")
    assert js("$('contactInfo').textContent.includes('mm² on the grid')")
    drag_force(0)
    assert js("model.loads[0].vector[0]<0 && model.loads[0].vector[2]<-200 && $('export').disabled")
    button('undoPoint')
    button('done')
    assert js("model.loads[0].vector.join()==='0,0,-200'")
    js("change('force',0)")
    wait("!!model?.issue && $('run').disabled && !!view.mesh")
    js("change('force',200);change('resolution',16);change('iterations',15)")
    wait("!$('run').disabled && config.resolution===16")
    button('addHere')
    click(900,266)
    assert js("model.loads.length===2 && selected===1 && loads[1].cell && !model.issue")
    button('done')
    drag_force(1)
    assert js("model.loads[1].vector[0]<0 && model.loads[0].vector.join()==='0,0,-200'")
    js("""const f2x=document.querySelector('[aria-label="F2 X in newtons"]')
        f2x.focus();f2x.value=-50;f2x.dispatchEvent(new Event('input',{bubbles:true}))""")
    wait("!$('run').disabled && model.loads[1].vector[0]===-50")
    js("""document.querySelector('[aria-label="Remove F2"]').click()""")
    assert js("model.loads.length===1 && selected===0")
    button('undoPoint')
    assert js("model.loads[1].vector[0]===-50 && selected===1")
    button('fixtures')
    assert js("!$('vectors').children.length")
    button('fixtures')
    screen('forces')
    button('run')
    wait("$('state').textContent==='Solved' || $('state').textContent==='Solve failed'",40)
    print('Multi-force solve',js("[$('state').textContent,$('notice').textContent,result?.compliance,config.loads]"),flush=True)
    assert js("!$('export').disabled && result.cases[0].motions.length===2 && !!result.refinement")
    screen('forces-result')
    button('energy')
    button('compare')
    screen('forces-energy')
    assert js("!$('comparison').hidden && !$('heat').hidden && result.originalFields.energy.length===model.active.length")
    # Chrome can still hold its download history open until the test profile closes.
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as out:
        cdp('Browser.setDownloadBehavior',behavior='allow',downloadPath=out)
        button('export')
        wait("!$('saveDesign').disabled")
        button('saveDesign')
        button('report')
        assert js("$('contents').innerText.includes('F2') && $('contents').innerText.includes('Refinement')")
        js("$('json').click()")
        for _ in range(150):
            files={f.suffix:f for f in Path(out).iterdir()}
            if '.stl' in files and '.json' in files: break
            time.sleep(.1)
        report=json.loads(files['.json'].read_bytes())
        assert not set(report).intersection({'originalFields','fields','frames','mesh','fill','density'})
        assert report['maps']['selected']['maxVonMisesMPa']>0 and report['maps']['original']['energyNmm']>0
        assert report['config']['loads']==js("config.loads")
        assert [a['areaMM2'] for a in report['loadAreas']]==js("model.loads.map(l=>l.count*grid.pitch**2)")
        assert report['paintedAreas']==[]
        assert report['config']['loads'][1]['anchorMM']==js("pointCenter(loads[1],grid.pitch)")
        assert report['cases'][0]['motions']==js("result.cases[0].motions")
        stl=files['.stl'].read_bytes()
        assert struct.unpack_from('<I',stl,80)[0]==report['triangles'] and len(stl)==84+50*report['triangles']
    button('close')
    button('restore')
    assert js("model.loads.length===1 && !$('export').disabled")
    button('placeForce')
    assert js("!$('export').disabled && $('domain').getAttribute('aria-pressed')==='true'")
    click(454,255)
    assert js("!$('export').disabled")
    mouse('mousePressed',790,410,True)
    mouse('mouseMoved',902,428,True)
    mouse('mouseReleased',902,428)
    frame()
    assert js("!$('export').disabled")
    button('iso')
    mouse('mouseMoved',970,413)
    wait("!!$('patchOutline').getAttribute('d')")
    screen('aim')
    click(970,413)
    assert js("$('export').disabled && $('face').value==='-Y' && $('contactInfo').textContent.includes('Y 0 ')")
    assert js("model.forces[0].reduce((a,b)=>a+b,0) < -199.99 && !model.issue")
    button('placeSupport')
    click(970,413)
    assert js("$('run').disabled && !$('notice').hidden && !$('undoPoint').hidden")
    button('undoPoint')
    assert js("!$('run').disabled && $('notice').hidden")
    click(646,322)
    click(646,490)
    assert js("$('pointCount').textContent==='2' && !$('run').disabled && $('support').value==='points'")
    screen('picked')
    js("""const initialResolution=config.resolution, initialPicks=[loads[0],...points.supports]
        const inPlace=()=>[config.loads[0],...config.points.supports].every((p,i)=>{
            const src=initialPicks[i]
            return src.face===p.face && src.anchorMM.join()===p.anchorMM.join() &&
                pointCenter(p,grid.pitch).every((v,k)=>Math.abs(v-src.anchorMM[k])<=
                    (grid.pitch+src.anchorPitchMM)/2+1e-7)
        })""")
    assert js("initialPicks.every(p=>p.anchorMM.join()===pointCenter(p,grid.pitch).join())")
    click(646,490)
    assert js("$('pointCount').textContent==='1'")
    js("change('resolution',24)")
    wait("!$('run').disabled && config.resolution===24")
    button('undoPoint')
    assert js("$('pointCount').textContent==='2' && inPlace()")
    for res in [16, 24, js("initialResolution")]:
        js(f"change('resolution',{res})")
        wait(f"!$('run').disabled && config.resolution==={res}")
        assert js("inPlace() && config.points.supports.length===2 && config.support==='points'")
    assert js("[loads[0],...points.supports].every((p,i)=>samePoint(p,initialPicks[i]))")
    cdp('Input.dispatchKeyEvent',type='keyDown',key='Escape',code='Escape')
    assert js("$('done').hidden")
    js("change('force',310)")
    wait("!$('run').disabled && model.forces[0].reduce((a,b)=>a+b,0)<-309.99")
    assert js("$('pointCount').textContent==='2'")
    js("change('resolution',16);change('goal','volume');change('fraction',45);change('iterations',10)")
    wait("!$('run').disabled && config.resolution===16")
    assert js("inPlace() && model.forces[0].reduce((a,b)=>a+b,0)<-309.99")
    assert js("!$('run').disabled && $('pointCount').textContent==='2'")
    button('run')
    wait("$('state').textContent==='Solved' || $('state').textContent==='Solve failed'",40)
    print('Picked solve',js("[$('state').textContent,$('notice').textContent,result?.compliance,config.points]"),flush=True)
    screen('picked-result')
    assert js("!$('export').disabled && $('state').textContent==='Solved'")
    button('restore')
    size(390,844)
    frame()
    button('addHere')
    click(224,300)
    assert js("model.loads.length===2 && selected===1 && !$('run').disabled")
    drag_force(1)
    assert js("model.loads[1].vector[0]<0 && model.loads.length===2")
    button('done')
    screen('forces-phone')
    assert js("document.documentElement.scrollWidth<=innerWidth")
    button('restore')
    button('placeForce')
    screen('picker-phone')
    click(224,300)
    assert js("$('export').disabled && document.documentElement.scrollWidth<=innerWidth")
    button('placeSupport')
    click(114,286)
    screen('picked-phone')
    assert js("$('pointCount').textContent==='1' && !$('run').disabled")
    size(1440,920)
    button('restore')
    button('placeForce')
    mouse('mousePressed',890,408,True)
    mouse('mouseMoved',760,408,True)
    mouse('mouseReleased',760,408)
    frame()
    assert js("!$('export').disabled")
    width=js("$('scene').width")
    button('plus')
    wait("$('scene').width==="+str(width))
    click(890,410)
    assert js("$('face').value==='+X' && $('contactInfo').textContent.includes('X 144 ')")
    doc=cdp("DOM.getDocument")["root"]["nodeId"]
    file=cdp("DOM.querySelector",nodeId=doc,selector="#file")["nodeId"]
    cdp("DOM.setFileInputFiles",nodeId=file,files=[str(ROOT/'examples'/'Cantilever.stl')])
    wait("$('preset').value==='custom' && !$('run').disabled")
    button('placeForce')
    frame()
    screen('import-domain')
    click(1114,406)
    assert js("!$('contactInfo').hidden && !$('run').disabled")
    button('placeSupport')
    click(604,320)
    screen('import-points')
    assert js("$('pointCount').textContent==='1' && !$('run').disabled")
    js("change('force',570)")
    wait("!$('run').disabled && model.forces[0].reduce((a,b)=>a+b,0)<-569.99")
    assert js("model.pads.every(p=>p.center.every(Number.isFinite)) && $('pointCount').textContent==='1'")
    js("""const importedPicks=[loads[0],points.supports[0]]
        change('resolution',24)""")
    wait("!$('run').disabled && config.resolution===24")
    assert js("""[config.loads[0],config.points.supports[0]].every((p,i)=>
        p.anchorMM.join()===importedPicks[i].anchorMM.join() &&
        patchCells(grid,p,config.patch).length>0)""")
    js("""const originalFaces=grid.active.slice()
        grid.active.fill(0)
        refresh()""")
    assert js("""$('run').disabled && $('support').value==='points' &&
        $('notice').textContent.includes('fixed point 1') && $('notice').textContent.includes('Restore')""")
    js("grid.active.set(originalFaces);refresh()")
    assert js("!$('run').disabled && config.points.supports.length===1")
    cdp("DOM.setFileInputFiles",nodeId=file,files=[str(ROOT/'examples'/'Bore.stl')])
    wait("imported.dims.join()==='160,80,80' && !$('run').disabled")
    button('placeForce')
    js("view.reset(0,1.15)")
    frame()
    click(*js("""(()=>{const r=$('scene').getBoundingClientRect()
        const [x,y]=view.project(80,60,40)
        return [r.left+x,r.top+y]})()"""))
    assert js("loads[0].face==='-Y' && Math.abs(loads[0].anchorMM[1]-60)<1e-6")
    for elevation, hidden in ((1.15, False), (0, True), (1.15, False)):
        js(f"view.reset(0,{elevation})")
        frame()
        label = js("$('vectors').textContent")
        assert ('back' in label) == hidden, (elevation, label)
    print('Placement checks passed',flush=True)

if __name__=='__main__': main(placement)
