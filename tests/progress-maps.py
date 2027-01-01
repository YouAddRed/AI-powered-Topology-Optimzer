"""Check map scales, stage timing and cancellation in the standalone app."""
from browser import main, ROOT
import time

def check(cdp, js):
    def wait(expr):
        end = time.monotonic() + 45
        while not js(expr):
            assert time.monotonic() < end, expr
            time.sleep(.1)

    def resize(width):
        cdp('Emulation.setDeviceMetricsOverride', width=width, height=844, deviceScaleFactor=1, mobile=False)
        time.sleep(.25)

    cdp('Page.enable')
    cdp('Page.navigate',url=(ROOT/'Forma3D.html').as_uri())
    wait("document.getElementById('state')?.textContent==='Solved example'")
    assert js("""(()=>{
      const f=Float32Array.of(2,3,10), a=Uint8Array.of(1,1,0), b=Uint8Array.of(0,0,1)
      return fieldLimit(f,a)===3 && fieldLimit(f,a)===3 && fieldLimit(f,b)===10 &&
        fieldLimit(f,a)===3 && fieldLimit(Float32Array.of(7,5,2),a)===7 &&
        fieldLimit(f,new Uint8Array(3))===0
    })()""")
    js("""function fits(id) {
      const r=$(id).getBoundingClientRect(), b=$('viewport').getBoundingClientRect()
      return r.left>=b.left && r.right<=b.right && r.top>=b.top && r.bottom<=b.bottom
    }
    function clearOf(a,b) {
      const u=$(a).getBoundingClientRect(), v=document.querySelector(b).getBoundingClientRect()
      return !v.width || u.left>=v.right || u.right<=v.left || u.top>=v.bottom || u.bottom<=v.top
    }""")
    for width in (1440,861,750,390,320):
        resize(width)
        for layer, key in [('stress','maxVonMisesMPa'),('strain','maxAbsolutePrincipalMicrostrain'),('energy','energyNmm')]:
            js(f"setMode('{layer}',true)")
            assert js("view.original.limit===view.solid.limit && view.solid.limit>0")
            assert js(f"""[result.fields,result.originalFields].every(fields=>
              $('heatReadout').innerText.includes(precision(fieldSummary(fields).{key})))
              && $('heatReadout').innerText.includes(layers.{layer}.unit)""")
            assert js("fits('heat') && clearOf('heat','#fixtures') && clearOf('heat','.tools')"),(width,layer,js("['heat','fixtures'].map(id=>$(id).getBoundingClientRect().toJSON())"))
        js("setMode('stress',false)")
        assert js("!$('heatReadout').innerText.includes('Original')")

    # Replay long-running steps without a large solve.
    js("""const post=Worker.prototype.postMessage
      Worker.prototype.postMessage=()=>{}
      let now=0
      performance.now=()=>now
      $('run').click()
      const send=data=>worker.onmessage({data})
      const density=(iter,coarse=false)=>send({stage:'density',iter,coarse,compliance:10/iter})
      density(1,true); now+=1000; density(2,true); now+=1000; density(3,true)""")
    assert js("$('eta').textContent.includes('coarse iterations left')")
    js("send({stage:'restart'});density(1)")
    assert js("!$('eta').textContent.includes('left') && parseFloat($('progress').style.width)>=60*3/config.iterations-0.001")
    js("now+=1200;density(2);now+=1200;density(3);send({stage:'equilibrium',phase:'Iteration 4',load:2,steps:160})")
    assert js("$('eta').textContent.includes('iterations left') && $('state').textContent.includes('case 2')")
    js("""function surface(index) { send({stage:'curve',curve:'Test',fraction:.5,index,count:5}) }
       surface(0); now+=3000; surface(1)""")
    assert js("!$('eta').textContent.includes('left')")
    js("now+=3000; surface(2)")
    assert js("$('eta').textContent.includes('9 s of shape tests left') && fits('eta')")
    js("send({stage:'original'}); $('run').click(); Worker.prototype.postMessage=post; delete performance.now")
    assert js("!worker && $('eta').hidden && $('state').innerText==='Stopped'")
    resize(1440)
    js("""function change(id,v){$(id).value=v; $(id).dispatchEvent(new Event('input',{bubbles:true}))}
      change('preset','bridge'); change('iterations',14); change('resolution',16)""")
    for curve in ('Auto',js("$('curve').options[1].value")):
        js(f"change('curve','{curve}')")
        wait(f"!$('run').disabled && config.resolution===16 && config.curve==='{curve}'")
        js("$('run').click()")
        wait('!worker')
        assert js("!!result && $('eta').hidden && config.resolution===16"),js("[$('state').textContent,$('notice').textContent,config.curve]")
    print("Comparison maps, timed stages, restart, stop and Auto/manual solves passed")

if __name__ == '__main__': main(check)
