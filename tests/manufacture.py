"""Exercise the print inspector and verify the downloaded binary, including the bed offset."""
from browser import main, ROOT
import time, json, base64, tempfile, struct
from pathlib import Path

def inspect(cdp,js):
    folder=Path(tempfile.gettempdir(),'FormaTests')
    folder.mkdir(exist_ok=True)
    example=json.loads((ROOT/'examples'/'Cantilever.json').read_text(encoding='utf8'))
    expected=84+50*example['triangles']

    def wait(expr, seconds=50):
        start=time.monotonic()
        while not js(expr):
            if time.monotonic()-start>seconds:
                raise RuntimeError(expr+' timed out. '+str(js("document.body.innerText.slice(-500)")))
            time.sleep(.1)

    def screen(label, width, height):
        cdp("Emulation.setDeviceMetricsOverride",width=width,height=height,deviceScaleFactor=1,mobile=False)
        time.sleep(.5)
        data=cdp("Page.captureScreenshot",format="png")["data"]
        (folder/(label+'.png')).write_bytes(base64.b64decode(data))
        assert js("document.documentElement.scrollWidth<=innerWidth && $('buildDialog').scrollWidth<=$('buildDialog').clientWidth")

    cdp('Page.enable')
    cdp('Page.navigate', url=(ROOT/'Forma3D.html').as_uri()+'#print-check')
    wait("document.readyState==='complete' && !!document.getElementById('printCheck') && !!result")
    js("""const beforePrintMesh=result.mesh
    function orient(dir) {
      $('printDirection').value=dir
      $('printDirection').dispatchEvent(new Event('change'))
    }
    """)
    wait("$('buildDialog').open && !!bedView.mesh")
    screen('print',1440,920)
    assert js("$('printDirection').length===6 && $('printDirection').value==='+X'")
    assert js("bedView.mesh.marks.includes(1) && bedView.mesh.marks.includes(2)")
    assert js("result.build.print.overhang<result.build.upright.overhang/10")
    print(js("[$('standStatus').innerText,$('overhangStatus').innerText,$('wallStatus').innerText]"),flush=True)
    assert js("$('standPlot').querySelector('circle') && $('standPlot').innerHTML!==$('bedPlot').innerHTML")
    assert js("result.layerCheck.direction==='+X' && result.layerCheck.layerHeightMM===.2")
    js("$('layerHeight').value='0.32'; $('layerHeight').dispatchEvent(new Event('change'))")
    assert js("result.layerCheck.layerHeightMM===.32 && $('islandStatus').textContent.length>10")
    js("const uprightText=$('standStatus').textContent; orient('+Z')")
    assert js("result.layerCheck.direction==='+Z' && result.layerCheck.layerHeightMM===.32")
    assert js("$('standPlot').innerHTML===$('bedPlot').innerHTML")
    assert js("$('standStatus').textContent===uprightText && $('overhangStatus').textContent.includes(pretty(result.build.upright.overhang)+' mm²')")
    js("$('flipView').click()")
    assert js("bedView.el>0 && result.mesh===beforePrintMesh && !worker")
    screen('print-mobile',390,844)
    js("orient('-Y');$('flipView').click()")
    screen('print-narrow',320,700)
    assert js("!$('fewerStarts').hidden && $('fewerStarts').value==='+X' && result.layerCheck.starts.length===3")
    js("$('fewerStarts').click()")
    assert js("$('printDirection').value==='+X' && result.layerCheck.starts.length===0 && $('fewerStarts').hidden")
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as out:
        cdp("Browser.setDownloadBehavior",behavior="allow",downloadPath=out)
        js("$('savePrint').click()")
        assert js("!$('savePrint').disabled")
        for _ in range(150):
            time.sleep(.1)
            files=list(Path(out).glob('*-print-+X.stl'))
            if files and files[0].stat().st_size==expected: break
        data=files[0].read_bytes()
        assert len(data)==84+50*struct.unpack_from('<I',data,80)[0]==expected
        lo=[float('inf')]*3
        hi=[0]*3
        for face in struct.iter_unpack('<12fH',data[84:]):
            for k in range(3):
                lo[k]=min(lo[k],*face[3+k:12:3])
                hi[k]=max(hi[k],*face[3+k:12:3])
        assert lo==[0,0,0] and hi[2]>max(hi[0],hi[1])
        (folder/'Oriented.stl').write_bytes(data)
        (folder/'Oriented.json').write_bytes((ROOT/'examples'/'Cantilever.json').read_bytes())
        print('Oriented print bounds',lo,hi,flush=True)
        js("""function tilt(x,y){
          $('tiltX').value=x; $('tiltY').value=y
          $('tiltY').dispatchEvent(new Event('change'))
        }
        tilt(181,0)""")
        assert js("$('savePrint').disabled && $('tiltNote').classList.contains('risk')")
        js("tilt(23.5,-17)")
        assert js("!$('savePrint').disabled && result.mesh===beforePrintMesh && !worker && result.printView.direction==='+X'")
        assert js("result.layerCheck.tiltX===23.5 && result.layerCheck.tiltY===-17 && result.layerCheck.layerHeightMM===.32")
        assert js("JSON.stringify(result.layerCheck.starts)===JSON.stringify(layerStarts(bedView.mesh,.32).starts)")
        assert js("result.printView.overhangMM2===buildCheck(bedView.mesh).upright.overhang && $('bedStatus').classList.contains('risk')")
        assert js("result.printView.contactMM2===0 && !$('bedPlot').querySelector('polygon')")
        screen('print-tilt',1440,920)
        screen('print-tilt-mobile',320,760)
        js("$('savePrint').click()")
        for _ in range(100):
            files=list(Path(out).glob('*-print-+X-x23.5-y-17.stl'))
            if files and files[0].stat().st_size==expected: break
            time.sleep(.1)
        data=files[0].read_bytes()
        assert len(data)==expected
        preview=js("buildBounds(bedView.mesh.positions)")
        for k in range(3):
            axis=[v for face in struct.iter_unpack('<12fH',data[84:]) for v in face[3+k:12:3]]
            assert min(axis)==preview['min'][k]==0 and max(axis)==preview['max'][k]
        (folder/'Tilted.stl').write_bytes(data)
        (folder/'Tilted.json').write_bytes((ROOT/'examples'/'Cantilever.json').read_bytes())
        js("$('closeBuild').click()")
        wait("!bedView.mesh")
        js("$('printCheck').click()")
        assert js("$('tiltX').valueAsNumber===23.5 && $('tiltY').valueAsNumber===-17")
        js("orient('+Z')")
        assert js("!result.printView.tiltX && !result.printView.tiltY && $('standPlot').innerHTML===$('bedPlot').innerHTML")
        js("tilt(0,90);$('resetTilt').click()")
        assert js("!result.printView.tiltY && result.printView.contactMM2===result.build.upright.contact")
        print('Tilt, layer scan, reset and downloaded coordinates passed',flush=True)
    js("$('closeBuild').click()")
    wait("!bedView.mesh")
    js("""function change(id,v){$(id).value=v;$(id).dispatchEvent(new Event('input',{bubbles:true}))}
    change('resolution',16);change('iterations',12);change('standing','free')
    change('wall',10);change('angle',40);change('buildAxis','+Z')""")
    wait("!$('run').disabled && !result && $('printCheck').hidden && config.build.stand")
    assert js("config.build.wall===10 && config.build.angle===40 && config.build.direction==='+Z'")
    js("$('run').click()")
    wait("!worker")
    assert js("result?.build.upright.margin>0 && result.build.walls.tested>0 && result.build.walls.thin===0"),js("$('notice').textContent")
    js("change('wall',18)")
    wait("!result && !$('run').disabled && config.build.wall===18")
    js("$('run').click()")
    wait("!worker")
    assert js("!!result && result.build.upright.margin>0 && result.build.walls.thin>0"),js("$('notice').textContent")
    js("$('printCheck').click()")
    wait("!player && $('buildDialog').open && !!bedView.mesh")
    assert js("bedView.mesh.marks.includes(3) && $('printDirection').value==='+Z'")
    js("orient('-X')")
    assert js("bedView.mesh.marks.includes(3) && $('wallStatus').classList.contains('risk')")
    screen('print-thin',1360,840)
    print('Freestanding base, changed angle, thin faces, replay and print preview passed',flush=True)
    js("$('closeBuild').click();change('wall',1.1)")
    wait("!result && $('printCheck').hidden")
    js("change('wallRule','require');change('wall',5000)")
    wait("!$('run').disabled && config.build.requireWalls && config.build.wall===5000")
    js("$('run').click()")
    wait("!worker")
    assert js("!result && $('export').disabled && $('notice').textContent.includes('wall samples')"),js("$('notice').textContent")

if __name__=='__main__': main(inspect)
