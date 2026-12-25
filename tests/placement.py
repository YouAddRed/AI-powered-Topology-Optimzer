import base64, os, tempfile, time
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
    click(646,490)
    assert js("$('pointCount').textContent==='1'")
    button('undoPoint')
    assert js("$('pointCount').textContent==='2'")
    cdp('Input.dispatchKeyEvent',type='keyDown',key='Escape',code='Escape')
    assert js("$('done').hidden")
    js("""function change(id,v){$(id).value=v;$(id).dispatchEvent(new Event('input',{bubbles:true}))}
      change('force',310)""")
    wait("!$('run').disabled && model.forces[0].reduce((a,b)=>a+b,0)<-309.99")
    assert js("$('pointCount').textContent==='2'")
    js("change('resolution',16);change('fraction',45);change('iterations',10)")
    wait("!$('run').disabled && $('pointCount').hidden")
    button('placeForce')
    click(1060,412)
    button('placeSupport')
    click(655,319)
    click(655,490)
    button('done')
    assert js("!$('run').disabled && $('pointCount').textContent==='2'")
    button('run')
    wait("$('state').textContent==='Solved' || $('state').textContent==='Solve failed'",40)
    print('Picked solve',js("[$('state').textContent,$('notice').textContent,result?.compliance,config.points]"),flush=True)
    screen('picked-result')
    assert js("!$('export').disabled && $('state').textContent==='Solved'")
    button('restore')
    size(390,844)
    frame()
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
    print('Placement checks passed',flush=True)

if __name__=='__main__': main(placement)
