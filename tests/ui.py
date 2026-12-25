from browser import main, ROOT
import time, base64, tempfile, struct, sys
from pathlib import Path

def ui(cdp,js):
    def wait(expr, timeout=32):
        start=time.monotonic()
        while not js(expr):
            if time.monotonic()-start>timeout:
                raise RuntimeError(expr+' timed out. '+str(js("document.body.innerText.slice(-550)")))
            time.sleep(.1)

    def screen(label, width=1440,height=920):
        cdp("Emulation.setDeviceMetricsOverride",width=width,height=height,deviceScaleFactor=1,mobile=False)
        time.sleep(.45)
        data=cdp("Page.captureScreenshot",format="png")["data"]
        folder=Path(tempfile.gettempdir(),'FormaTests')
        folder.mkdir(exist_ok=True)
        (folder/(label+'.png')).write_bytes(base64.b64decode(data))

    cdp('Page.enable')
    cdp('Page.navigate', url=(ROOT/'Forma3D.html').as_uri())
    wait("!!document.getElementById('run') && document.readyState==='complete'",6)
    print(js("[$('state').textContent,$('notice').textContent]"),flush=True)
    screen("main")
    assert js("!!result && !$('export').disabled")
    if 'screen' in sys.argv: return
    js("$('compare').click()")
    wait("!$('comparison').hidden && $('original').width === $('scene').width")
    screen('compare')
    x,y=js("(()=>{const r=$('divider').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()")
    cdp('Input.dispatchMouseEvent',type='mousePressed',x=x,y=y,button='left',buttons=1,clickCount=1)
    cdp('Input.dispatchMouseEvent',type='mouseMoved',x=x-165,y=y,button='left',buttons=1)
    cdp('Input.dispatchMouseEvent',type='mouseReleased',x=x-165,y=y,button='left')
    assert js("Number($('divider').getAttribute('aria-valuenow'))") in range(34,36)
    js("$('divider').focus()")
    cdp('Input.dispatchKeyEvent',type='keyDown',key='ArrowRight',code='ArrowRight')
    assert js("Number($('divider').getAttribute('aria-valuenow'))") in range(39,41)
    screen('compare-mobile',390,844)
    assert js("document.documentElement.scrollWidth <= innerWidth")
    js("$('energy').click()")
    assert js("!$('comparison').hidden && !$('heat').hidden")
    assert js("Number($('divider').getAttribute('aria-valuenow'))") in range(39,41)
    screen("energy-compare-mobile",390,844)
    assert js("document.documentElement.scrollWidth<=innerWidth")
    js("$('compare').click()")
    assert js("$('comparison').hidden && !$('heat').hidden")
    screen("energy",1240,780)
    js("$('compare').click()")
    screen("energy-compare")
    assert js("['energy','compare'].every(id=>$(id).getAttribute('aria-pressed')==='true')")
    js("""function hasHeat(id) {
      const canvas=$(id)
      const rgba=canvas.getContext('2d').getImageData(canvas.width*.12,0,canvas.width*.76,canvas.height).data
      let count=0
      for(let i=0;i<rgba.length;i+=4) if(rgba[i+1]>rgba[i]+65 && rgba[i+1]>rgba[i+2]+10) count++
      return count>rgba.length/4000
    }""")
    assert js("hasHeat('original') && hasHeat('scene')")
    js("$('solid').click()")
    screen("solid-again")
    assert js("!$('comparison').hidden && $('heat').hidden && !hasHeat('original') && !hasHeat('scene')")
    js("$('compare').click()")
    js("$('report').click()")
    assert js("$('modal').open && document.querySelectorAll('tr').length===6")
    js("$('close').click();$('solid').click()")
    screen("phone",390,844)
    cdp("Emulation.setDeviceMetricsOverride",width=1380,height=880,deviceScaleFactor=1,mobile=False)
    with tempfile.TemporaryDirectory() as out:
        cdp("Browser.setDownloadBehavior",behavior="allow",downloadPath=out)
        js("$('export').click()")
        expected=(ROOT/'examples'/'Cantilever.stl').read_bytes()
        for _ in range(180):
            time.sleep(.1)
            downloads=list(Path(out).glob('*.stl'))
            if downloads and downloads[0].stat().st_size==len(expected): break
        if not downloads: raise RuntimeError('Chrome did not finish the download. Files '+str(list(Path(out).iterdir())))
        data=downloads[0].read_bytes()
        assert struct.unpack_from('<I',data,80)[0]==js('result.triangles')
        assert data==expected
        print('Downloaded',len(data),'bytes',flush=True)
        doc=cdp("DOM.getDocument")["root"]["nodeId"]
        file=cdp("DOM.querySelector", nodeId=doc,selector="#file")['nodeId']
        cdp("DOM.setFileInputFiles",nodeId=file,files=[str(downloads[0])])
        wait("$('preset').value==='custom'",4)
        print('Re-import',js("[model?.total,$('notice').innerText]"),flush=True)
        assert js("!!model && $('export').disabled")
    js("$('restore').click();$('run').click()")
    wait('!!worker')
    js("$('run').click()")
    assert js("!worker && $('state').textContent==='Stopped' && $('compare').disabled")
    js("""function change(id,v){$(id).value=v; $(id).dispatchEvent(new Event('input',{bubbles:true}))}
    change('preset','bridge');change('iterations',14);change('resolution',16);""")
    wait("!$('run').disabled && config.resolution===16")
    assert js("$('export').disabled")
    js("$('run').click()")
    wait("!worker")
    print('After solve',js("[$('state').textContent,$('notice').textContent,result?.compliance]"),flush=True)
    screen("bridge",1360,850)
    assert js("!!result && !$('export').disabled && iterationHistory.length===14")
    js("$('compare').click()")
    assert js("!$('comparison').hidden && $('saved').textContent.includes('less material')")
    js("$('energy').click()")
    screen("bridge-energy",1360,850)
    assert js("!$('comparison').hidden && hasHeat('original') && hasHeat('scene')")
    js("change('force',310)")
    wait("!result && $('export').disabled && $('compare').disabled && $('comparison').hidden && $('heat').hidden")
    cdp('Page.navigate',url="about:blank")
    cdp('Page.navigate',url=(ROOT/'Forma3D.html').as_uri()+'#energy-compare')
    wait("document.getElementById('state')?.textContent==='Solved example'")
    screen('energy-link')
    assert js("!$('comparison').hidden && !$('heat').hidden && !$('export').disabled")
    js("$('domain').click()")
    assert js("$('comparison').hidden && $('heat').hidden")
    print("UI checks passed")

if __name__=='__main__': main(ui)
