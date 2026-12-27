from browser import ROOT, main
from pathlib import Path
import time, tempfile, base64


def replay(cdp, js):
    def wait(expr, seconds=50):
        end = time.monotonic() + seconds
        while not js(expr):
            if time.monotonic() > end:
                raise RuntimeError(expr + ' timed out ' + str(js("document.body.innerText.slice(-450)")))
            time.sleep(.06)

    def screen(name, width=1440, height=920):
        cdp('Emulation.setDeviceMetricsOverride', width=width, height=height, deviceScaleFactor=1, mobile=False)
        js("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))")
        folder = Path(tempfile.gettempdir(), 'FormaTests')
        folder.mkdir(exist_ok=True)
        (folder/(name+'.png')).write_bytes(base64.b64decode(cdp('Page.captureScreenshot',format='png')['data']))

    cdp('Page.enable')
    url = (ROOT/'Forma3D.html').as_uri()
    cdp('Page.navigate',url=url+'#replay')
    wait("document.readyState==='complete' && !!document.getElementById('scrub') && !document.getElementById('playback').hidden")
    js("""function change(id,x){$(id).value=x;$(id).dispatchEvent(new Event('input',{bubbles:true}))}
       function snap(n){change('scrub',n)}
       function click(id){$(id).click()}
       function imageSignature() {
         const c=document.createElement('canvas')
         c.width=72;c.height=48
         const ctx=c.getContext('2d')
         ctx.drawImage($('scene'),0,0,c.width,c.height)
         return c.toDataURL()
       }
       click('play');snap(0)""")
    assert js("view.mesh===originalMesh() && $('play').getAttribute('aria-label')==='Play replay'")
    for tool in ('moveForce','addForce'):
        js(f"snap(320);click('{tool}');click('done')")
        assert js("!$('playback').hidden && !!player && $('scrub').value==='320'"), "Replay lost on cancel"
        js("click('play')")
        wait("Number($('scrub').value)>330")
        js("click('play')")
    js("snap(0)")
    screen('replay-start')
    images=set()
    for pos in [160,320,460,650,920]:
        js(f"snap({pos})")
        assert js("!view.mesh.voxels && view.mesh.positions.length>0 && view.mesh.positions.every(Number.isFinite)")
        screen('replay-'+str(pos))
        images.add(js("imageSignature()"))
        assert js("Number($('scrub').value)")==pos
    assert len(images)==5
    assert js("""(()=>{
       const m=rectangular([64,25,16],64)
       m.keep=new Uint8Array(m.active.length)
       const values=new Uint8Array(m.active.length).fill(255)
       const shape=replayGeometry(m,{frames:[{iter:1,values},{iter:300,values}]})
       const {mesh}=shape(.35)
       return mesh.transient && mesh.indices.length>0 && mesh.positions.every(Number.isFinite)
         && mesh.indices.every(i=>i*3<mesh.positions.length)
    })()""")
    js("snap(350)")
    screen('replay-phone',390,844)
    assert js("document.documentElement.scrollWidth<=innerWidth")
    js("snap(1000)")
    assert js("view.mesh===result.mesh && !$('export').disabled")
    js("snap(520);click('play')")
    wait("Number($('scrub').value)>560")
    js("click('skip')")
    assert js("$('playback').hidden && view.mesh===result.mesh")
    js("click('replay');click('compare')")
    assert js("$('playback').hidden && !$('comparison').hidden && view.mesh===result.mesh")
    maps=set()
    for kind,unit in [('stress','MPa'),('strain','µε'),('energy','N·mm')]:
        js(f"click('{kind}')")
        assert js(f"""!$('heat').hidden && $('heatMax').textContent.includes('{unit}') &&
           view.original.field===result.originalFields.{kind} && view.solid.field===result.fields.{kind} &&
           view.solid.limit===view.original.limit && view.solid.colors.every(Number.isFinite)""")
        screen(kind+'-phone',390,844)
        screen(kind+'-map')
        maps.add(js('imageSignature()'))
    assert len(maps)==3
    js("click('solid');click('compare');click('replay')")
    wait("$('playback').hidden && view.mesh===result.mesh",24)
    print('Sample replay, pause, seek, skip, full playback, and three maps passed',flush=True)
    js("change('resolution',24);change('iterations',90)")
    wait("!$('run').disabled && config.iterations===90")
    js("click('run')")
    wait("!!worker && iterationHistory.length>4")
    assert js("view.mesh===originalMesh() && $('replay').hidden")
    js("click('run');click('solid')")
    assert js("!worker && !result && view.mesh===originalMesh() && $('playback').hidden")
    doc=cdp("DOM.getDocument")["root"]["nodeId"]
    field=cdp("DOM.querySelector",nodeId=doc,selector="#file")['nodeId']
    cdp("DOM.setFileInputFiles",nodeId=field,files=[str(ROOT/'examples'/'Cantilever.stl')])
    wait("$('preset').value==='custom' && !$('run').disabled")
    facets=int.from_bytes((ROOT/'examples'/'Cantilever.stl').read_bytes()[80:84],'little')
    assert js(f"view.mesh.indices.length==={facets}*3 && !view.mesh.voxels")
    js("change('iterations',14)")
    wait("!$('run').disabled && config.iterations===14")
    js("click('run')")
    wait("!worker",85)
    assert js("!!result && !$('playback').hidden && iterationHistory.length===14")
    js("snap(0)")
    assert js(f"view.mesh.indices.length==={facets}*3")
    screen('replay-import-start')
    js("snap(440)")
    screen('replay-import-mid')
    js("snap(1000)")
    assert js("view.mesh===result.mesh && view.mesh.indices.length===3*result.triangles")
    js("click('skip');click('stress');click('compare')")
    assert js("view.original.mesh.flat && !view.original.mesh.voxels && view.original.field===result.originalFields.stress")
    screen('import-stress')
    js("click('replay');change('force',250)")
    wait("!result && $('playback').hidden && $('replay').hidden && $('export').disabled")
    cdp('Emulation.setEmulatedMedia',features=[dict(name='prefers-reduced-motion',value='reduce')])
    js("click('restore');change('resolution',16);change('iterations',15)")
    wait("!$('run').disabled && config.resolution===16")
    js("click('run')")
    wait("!worker")
    assert js("!!result && $('playback').hidden && !$('replay').hidden && view.mesh===result.mesh")
    print('Stop, original imported STL, completed replay, edit invalidation and reduced motion passed')


if __name__=='__main__': main(replay)
