"""Check the offline typefaces, model view and narrow layouts in Chrome."""
import base64, tempfile, time
from pathlib import Path
from browser import main, ROOT

def workspace(cdp, js):
    cdp('Page.enable')
    cdp('Emulation.setEmulatedMedia',features=[dict(name='prefers-reduced-motion',value='reduce')])
    cdp('Page.navigate',url=(ROOT/'Forma3D.html').as_uri())
    for _ in range(120):
        if js("document.getElementById('state')?.textContent==='Solved example'"): break
        time.sleep(.05)
    assert js("document.fonts.ready.then(()=>[...document.fonts].length===2 && [...document.fonts].every(f=>f.status==='loaded'))")
    assert js("getComputedStyle($('scene')).animationName==='none'")
    def frame():
        js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))')
    def shot(name):
        out=Path(tempfile.gettempdir())/'FormaTests'
        out.mkdir(exist_ok=True)
        (out/(name+'.png')).write_bytes(base64.b64decode(cdp('Page.captureScreenshot',format='png')['data']))
    for width,height in [(1440,920),(1101,768),(1050,768),(861,744),(768,1024),(681,860),(390,844),(320,720)]:
        cdp('Emulation.setDeviceMetricsOverride',width=width,height=height,deviceScaleFactor=1,mobile=False)
        frame()
        shot('work-'+str(width))
        assert js("document.documentElement.scrollWidth<=innerWidth && $('export').getBoundingClientRect().right<=innerWidth"),width
        assert js("""['import','export','run','paintForce','compare','fitView','focusModel'].every(id=>{
          const r=$(id).getBoundingClientRect()
          return r.width && r.left>=0 && r.right<=innerWidth && $(id).scrollWidth<=$(id).clientWidth+1
        })"""),width
        assert js("['import','export'].every(id=>$(id).lastElementChild.offsetHeight<25)"),width
        assert js("""['paintForce','cellForce','moveLabel','addHere','placeSupport'].every(id=>{
          const r=$(id).getBoundingClientRect(), v=$('viewport').getBoundingClientRect()
          return r.width && r.left>=v.left && r.right<=v.right
        })"""),width
        assert js("""['.tools','#fixtures','#hint'].every(selector=>{
          const r=document.querySelector(selector).getBoundingClientRect()
          const bar=document.querySelector('.pickbar').getBoundingClientRect()
          return r.right<=bar.left || r.left>=bar.right || r.bottom<=bar.top || r.top>=bar.bottom
        })"""),width
        if width>860:
            assert js("""document.querySelector('#vectors rect').getBoundingClientRect().right <
                document.querySelector('.tools').getBoundingClientRect().left"""),width
        before=js("$('scene').clientWidth*$('scene').clientHeight")
        js("$('focusModel').click()")
        frame()
        assert js("!$('study').clientWidth && !$('results').clientWidth && !$('vectors').children.length")
        assert js("$('scene').clientWidth*$('scene').clientHeight")>before,width
        if width in (1440,390): shot('focus-'+str(width))
        cdp('Input.dispatchKeyEvent',type='keyDown',key='Escape',code='Escape')
        frame()
        assert js("$('study').clientWidth>0 && $('results').clientWidth>0 && !!$('vectors').children.length && !$('export').disabled")
    js("$('fixtures').click();$('focusModel').click();$('energy').click();$('compare').click()")
    frame()
    assert js("!$('comparison').hidden && !$('heat').hidden")
    js("$('focusModel').click()")
    frame()
    assert js("!$('comparison').hidden && $('fixtures').getAttribute('aria-pressed')==='false'")
    print('Embedded fonts, layout, reduced motion, focus and comparison passed',flush=True)

if __name__=='__main__': main(workspace)
