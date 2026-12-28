"""Follow the saved profile through the real form, optimizer, print view and report."""
import base64, json, tempfile, time
from pathlib import Path
from browser import main, ROOT

def check(cdp,js):
    def wait(expr,timeout=20):
        end=time.monotonic()+timeout
        while not js(expr):
            if time.monotonic()>end: raise RuntimeError(expr+' '+str(js("document.body.innerText.slice(-350)")))
            time.sleep(.1)
    def change(key,value):
        js(f"""document.getElementById('{key}').value={json.dumps(value)};
        document.getElementById('{key}').dispatchEvent(new Event('input',{{bubbles:true}}))""")

    cdp('Page.enable')
    cdp('Page.navigate',url=(ROOT/'Forma3D.html').as_uri())
    ready="document.readyState==='complete' && document.getElementById('state')?.textContent==='Solved example'"
    wait(ready)
    assert js("!config.build.filament && $('lineSetup').disabled")
    js("$('fabrication').open=true")
    change('wall',2.8)
    change('wallMode','lines')
    change('nozzle',.6)
    wait("config?.build.wall===1.8 && config.build.filament.estimatedWidth")
    change('wallLines',2.5)
    wait("$('run').disabled && $('saveSetup').disabled && !model")
    change('wallMode','manual')
    wait("config?.build.wall===2.8 && !$('run').disabled && !config.build.filament")
    change('material','Polymer')
    change('wallMode','lines')
    for key,value in [('wallLines',2),('lineWidth',.67),('printLayer',.26),('filamentDensity',1.18),('angle',37),('E',1760)]:
        change(key,value)
    wait("config?.build.wall===1.34 && config.E===1760")
    assert js("!$('saveSetup').disabled && $('wall').disabled && $('lineTarget').innerText.includes('1.34')")
    js("$('saveSetup').click()")
    assert js("!$('loadSetup').hidden && Object.keys(JSON.parse(localStorage.getItem(setupKey))).length===9")
    cdp('Page.reload')
    wait(ready+" && $('wallMode').value==='manual' && $('E').valueAsNumber===69000")
    js("$('fabrication').open=true")
    change('resolution',16)
    change('iterations',8)
    change('wallMode','lines')
    js("$('loadSetup').click()")
    wait("!$('run').disabled && config.build.wall===1.34")
    assert js("config.E===1760 && config.build.angle===37 && $('material').value==='Custom' && $('materialLabel').textContent==='Custom'")
    profile=js("config.build.filament")
    assert profile==dict(nozzleMM=.6,lineWidthMM=.67,estimatedWidth=False,wallLines=2,layerHeightMM=.26,densityGPerCM3=1.18)
    folder=Path(tempfile.gettempdir(),'FormaTests')
    folder.mkdir(exist_ok=True)
    for width in (1440,320):
        cdp('Emulation.setDeviceMetricsOverride',width=width,height=900,deviceScaleFactor=1,mobile=False)
        js("$('lineSetup').scrollIntoView({block:'center'})")
        time.sleep(.5)
        assert js("document.documentElement.scrollWidth<=innerWidth && $('study').scrollWidth<=$('study').clientWidth")
        (folder/f'filament-{width}.png').write_bytes(base64.b64decode(cdp('Page.captureScreenshot',format='png')['data']))
    js("$('run').click()")
    wait("!worker",45)
    assert js("result?.build.walls.wall===1.34"),js("$('notice').textContent")
    js("$('printCheck').click()")
    assert js("result.layerCheck.layerHeightMM===.26 && $('filamentStatus').innerText.includes(precision(result.volume*.00118)+' g')")
    js("$('closeBuild').click();$('report').click()")
    assert js("$('contents').innerText.includes('2 × 0.67 mm') && $('contents').innerText.includes('Solid mass')")
    js("$('close').click(); localStorage.setItem(setupKey,'{bad json')")
    change('wallMode','manual')
    change('wallMode','lines')
    assert js("$('loadSetup').hidden")
    print('Manual target, slicer width, saved material, layer scan and solid mass passed')
if __name__=='__main__': main(check)
