"""Edit grid-based keep-outs, run the enhanced element and check both field maps."""
import base64, tempfile, time
from pathlib import Path
from browser import main, ROOT

def test(cdp,js):
    def wait(expr,timeout=25):
        end=time.monotonic()+timeout
        while not js(expr):
            if time.monotonic()>end: raise RuntimeError(expr+' '+str(js("document.body.innerText.slice(-440)")))
            time.sleep(.06)
    def frame():
        js("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))")
    def size(w,h):
        cdp('Emulation.setDeviceMetricsOverride',width=w,height=h,deviceScaleFactor=1,mobile=False)
        frame()
    def shot(name):
        out=Path(tempfile.gettempdir(),'FormaTests')
        out.mkdir(exist_ok=True)
        (out/(name+'.png')).write_bytes(base64.b64decode(cdp('Page.captureScreenshot',format='png')['data']))
    def draw(x,y,u,v):
        a,b,w,h=js("(()=>{const r=$('section').getBoundingClientRect();return [r.x,r.y,r.width,r.height]})()")
        for event,p,q in [('mousePressed',x,y),('mouseMoved',u,v),('mouseReleased',u,v)]:
            cdp('Input.dispatchMouseEvent',type=event,x=a+p*w,y=b+q*h,button='left',buttons=int(event!='mouseReleased'),clickCount=1)
        frame()
    cdp('Page.enable')
    cdp('Emulation.setEmulatedMedia',features=[dict(name='prefers-reduced-motion',value='reduce')])
    cdp('Page.navigate',url=(ROOT/'Forma3D.html').as_uri())
    wait("document.getElementById('state')?.textContent==='Solved example'")
    js("""window.edit=(id,value)=>{const el=typeof id==='string'?$(id):id;el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}))}
    window.coords=(...vv)=>document.querySelectorAll('#coordinates input').forEach((el,i)=>edit(el,vv[i]))
    $('reserved').open=true; $('addRegion').click()""")
    frame()
    draw(.2,.46,.36,.56)
    assert js("!$('applyRegion').disabled && $('coordinates').querySelector('input').value<40")
    js("$('closeRegion').click()")
    assert js("!!result && !regions.length")
    js("""edit('resolution',16);edit('x',80);edit('y',40);edit('z',40);edit('iterations',8)
      edit('element','incompatible');edit('yieldStrength',240);edit('goal','volume');edit('fraction',50);edit('patch',15);edit('curve','Cubic Bézier')""")
    wait("grid?.nx===16 && model?.ny===8 && !model.issue")
    js("$('addRegion').click();coords(0,10,10,10,30,30);$('applyRegion').click()")
    assert js("regions.length===1 && model.reserved.solid===32")
    js("$('addRegion').click();edit('kind','empty');coords(0,0,0,10,10,10)")
    assert js("$('applyRegion').disabled && $('regionStatus').textContent.includes('contact')")
    js("coords(30,0,0,40,10,40);$('applyRegion').click()")
    js("$('addRegion').click();edit('kind','bore')")
    draw(.55,.5,.55,.5)
    assert js("document.querySelector('#coordinates input').value>40")
    js("coords(55,20,8,4)")
    frame()
    shot('Regions')
    for w in [390,320]:
        size(w,760)
        assert js("$('regionDialog').scrollWidth<=$('regionDialog').clientWidth && !$('applyRegion').disabled")
    shot('Regions-small')
    js("$('applyRegion').click()")
    assert js("model.reserved.cut===64 && model.element==='incompatible' && !$('run').disabled"),js("$('notice').textContent")
    js("edit('resolution',32)")
    wait('model?.nx===32 && model.reserved?.cut>=256')
    js("edit('resolution',16)")
    wait("model?.nx===16 && !$('run').disabled")
    js("$('run').click()")
    wait('!worker')
    assert js("result?.fields.stress.some(v=>v>0) && result.originalFields.stress.some(v=>v>0)"),js("$('notice').textContent")
    js("$('report').click()")
    assert js("['Bending-enhanced','Reserved regions','infill','Peak von Mises','against first yield','connected path'].every(v=>$('contents').textContent.includes(v))")
    js("$('close').click();$('regionList').children[1].click();$('removeRegion').click()")
    assert js("!result && model.reserved.cut===32 && regions.length===2")
    print('Region drawing, cancel, conflicts, resizing, enhanced solve, report and removal passed',flush=True)

if __name__=='__main__': main(test)
