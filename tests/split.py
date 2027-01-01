"""Check the failed Braced study, temporary material trial and explicit acceptance."""
import base64
import os
import tempfile
import time
from pathlib import Path
from browser import ROOT, main


def run(cdp, js):
    def wait(test, seconds=40):
        end=time.monotonic()+seconds
        while not js(test):
            if time.monotonic()>end:
                raise AssertionError((test,js("[$('state').textContent,$('notice').textContent,$('fixReason').textContent]")))
            time.sleep(.1)

    cdp('Emulation.setEmulatedMedia',features=[dict(name='prefers-reduced-motion',value='reduce')])
    cdp('Page.navigate',url=(ROOT/'Forma3D.html').as_uri())
    wait("document.getElementById('state')?.textContent==='Solved example'")
    doc=cdp('DOM.getDocument')['root']['nodeId']
    node=cdp('DOM.querySelector',nodeId=doc,selector='#file')['nodeId']
    cdp('DOM.setFileInputFiles',nodeId=node,files=[str(ROOT/'examples'/'Braced.stl')])
    wait("$('preset').value==='custom' && !!model")
    js("""function change(id,v){$(id).value=v;$(id).dispatchEvent(new Event('input',{bubbles:true}))}
          change('resolution',48);change('iterations',10);change('goal','volume')
          change('fraction',40);change('secondary',.35);change('curve','Cubic B-spline')""")
    wait("model?.total===6255 && model.forces.length===2 && !$('run').disabled")
    js("""const contacts=()=>JSON.stringify([model.fixed,model.loads,config.points,config.loads,config.secondary])
          const before=contacts(), countBefore=recentRuns.length
          $('run').click()""")
    wait("!worker",180)
    assert js("!result && !$('testMaterial').hidden && view.gap?.length===2"),js("[$('notice').textContent,$('fixReason').textContent,result?.triangles]")
    assert js("view.gap.every(p=>p.length===3 && p.every(Number.isFinite)) && $('export').disabled")
    for width,height in [(1280,820),(390,844)]:
        cdp('Emulation.setDeviceMetricsOverride',width=width,height=height,deviceScaleFactor=1,mobile=False)
        js("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))")
        assert js("$('fixPanel').scrollWidth<=$('fixPanel').clientWidth && document.documentElement.scrollWidth<=innerWidth")
        path=Path(tempfile.gettempdir(),'FormaTests',f'split-{width}.png')
        path.parent.mkdir(exist_ok=True)
        path.write_bytes(base64.b64decode(cdp('Page.captureScreenshot',format='png')['data']))
    js("$('testMaterial').click()")
    wait("!worker",300)
    assert js("fixState?.solved?.paths.loaded && !result && config.fraction===.4 && !view.gap && $('export').disabled")
    assert js("contacts()===before && recentRuns.length===countBefore && fixState.values.fraction===60")
    js("$('autoFix').click()")
    assert js("result?.cases.length===2 && result.originalFields && config.fraction===.6 && contacts()===before && !$('export').disabled")
    assert js("recentRuns.length===countBefore+1 && result.setupChanges.length===1")
    js("$('undoFix').click()")
    assert js("config.fraction===.4 && contacts()===before && !result && $('export').disabled && !view.gap")
    print('Braced gap, 60% trial, preserved contacts, acceptance and undo passed')


if __name__=='__main__':
    os.environ.setdefault('TEST_TIMEOUT','600')
    main(run)
