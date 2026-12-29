"""Check contact placement, arrow direction and load labels in the offline viewer."""
import base64, tempfile, time
from pathlib import Path
from browser import ROOT, main


def arrows(cdp, js):
    folder = Path(tempfile.gettempdir()) / 'FormaTests'
    folder.mkdir(exist_ok=True)

    def frame():
        js("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))")

    def size(width, height):
        cdp('Emulation.setDeviceMetricsOverride', width=width, height=height, deviceScaleFactor=1, mobile=False)
        frame()

    def shot(name):
        frame()
        data = cdp('Page.captureScreenshot', format='png')['data']
        (folder / ('forces-arrows-' + name + '.png')).write_bytes(base64.b64decode(data))

    cdp('Page.enable')
    size(1440, 920)
    cdp('Page.navigate', url=(ROOT / 'Forma3D.html').as_uri())
    for _ in range(160):
        if js("document.getElementById('state')?.textContent==='Solved example'"):
            break
        time.sleep(.05)
    else:
        raise RuntimeError('Example did not load')
    js("""document.fonts.ready.then(()=>true)""")
    js(r"""
    function loadLabels() {
      return [...document.querySelectorAll('#vectors text')].map(e=>e.textContent.replace(/\s+/g,' '))
    }
    function checkArrows() {
      const scene=$('scene').getBoundingClientRect()
      const shapes=[...document.querySelectorAll('#vectors .loadArrow')]
      const labels=[...document.querySelectorAll('#vectors rect')].map(e=>e.getBoundingClientRect())
      const tools=document.querySelector('.tools').getBoundingClientRect()
      const tabs=document.querySelector('.tabs').getBoundingClientRect()
      const overlaps=(r,s)=>r.left<s.right && r.right>s.left && r.top<s.bottom && r.bottom>s.top
      if(labels.length!==shapes.length || !shapes.length) throw Error('Missing load annotation')
      for(const r of labels) {
        if(r.left<scene.left || r.right>scene.right || r.top<scene.top || r.bottom>scene.bottom ||
           overlaps(r,tools) || overlaps(r,tabs) || labels.some(s=>s!==r && overlaps(s,r)))
          throw Error('Force label clipped or covered')
      }
      return shapes.map((shape,i)=>{
        const side=i===model.loads.length
        const load=model.loads[side ? 0 : i]
        const origin=load.center.map(n=>n*model.pitch)
        const [x,y]=view.project(...origin)
        const ring=shape.querySelector('.contact') || shapes[0].querySelector('.contact')
        const r=ring.getBoundingClientRect()
        const cx=r.left+r.width/2, cy=r.top+r.height/2
        if(Math.hypot(cx-scene.left-x,cy-scene.top-y)>.5 || labels.some(b=>overlaps(b,r)))
          throw Error('Contact ring misplaced or hidden for force '+(i+1))
        const shaft=shape.querySelector('polygon')
        if(!shaft) throw Error('Missing arrow for force '+(i+1))
        const vector=side ? [0,1,0] : load.vector
        const [u,v]=view.project(...origin.map((n,k)=>n+vector[k]))
        const points=[...shaft.points].map(p=>p.matrixTransform(shaft.getScreenCTM()))
        const distance=p=>Math.hypot(p.x-cx,p.y-cy)
        const tip=points.sort((a,b)=>distance(b)-distance(a))[0]
        const length=distance(tip)
        const alignment=((u-x)*(tip.x-cx)+(v-y)*(tip.y-cy))/(Math.hypot(u-x,v-y)*length)
        if(!(length>=39 && alignment>.9999)) throw Error('Short or misdirected arrow '+(i+1))
        return {cx,cy,length}
      })
    }
    """)
    shot('desktop')
    assert js('loadLabels()') == ['F1 200 N −Z']
    assert len(js('checkArrows()')) == 1
    js("view.setVector([60,-80,75])")
    frame()
    assert js('loadLabels()') == ['F1 125 N +X −Y +Z']
    start = js('checkArrows()[0]')
    before = js('[model.loads[0].center,model.loads[0].vector,loads[0].vector,view.yaw]')
    x, y = start['cx'], start['cy']
    cdp('Input.dispatchMouseEvent', type='mousePressed', x=x, y=y, button='left', buttons=1)
    cdp('Input.dispatchMouseEvent', type='mouseMoved', x=x+100, y=y+24, button='left', buttons=1)
    cdp('Input.dispatchMouseEvent', type='mouseReleased', x=x+100, y=y+24, button='left')
    frame()
    assert abs(js('view.yaw')-before[-1]) > .5, 'Contact intercepted camera drag'
    for action in ['', 'view.zoomBy(1.13)', 'view.reset(-1.1,.6)']:
        if action:
            js(action)
        frame()
        assert abs(js('checkArrows()[0].length')-start['length']) < .1
        assert js('loadLabels()')[0].removesuffix(' · back') == 'F1 125 N +X −Y +Z'
        assert js('[model.loads[0].center,model.loads[0].vector,loads[0].vector]') == before[:-1]
    shot('oblique')

    js("view.setVector([0,0,-200]);view.reset(0,1.55)")
    shot('away')
    assert js("!!document.querySelector('#vectors .away') && !document.querySelector('#vectors polygon')")
    assert js('loadLabels()')[0].startswith('F1 200 N −Z · away')
    js("view.reset(0,-1.55)")
    shot('toward')
    assert js("!!document.querySelector('#vectors .toward') && !document.querySelector('#vectors polygon')")
    assert js('loadLabels()')[0].startswith('F1 200 N −Z · toward you')
    assert js('model.loads[0].vector') == [0,0,-200]

    js("""view.reset()
      loads=[loads[0],{face:'-Y',u:.68,v:.35,vector:[-24,14,20]},
        {face:'+Z',u:.45,v:.35,vector:[20,0,-110]},{face:'-Y',u:.22,v:.35,vector:[3,-4,5]}]
      editLoads();refresh()""")
    for width,height in [(1440,920),(861,744),(390,844),(320,720)]:
        size(width,height)
        shot('multi-'+str(width))
        assert len(js('checkArrows()')) == 4
    js("$('secondary').value='0.5';$('secondary').dispatchEvent(new Event('input',{bubbles:true}))")
    shot('side')
    assert len(js('checkArrows()')) == 5
    assert js("loadLabels().at(-1)") == 'Side 100 N +Y'
    assert js("document.querySelectorAll('#vectors [data-force]').length") == 4

    size(861,744)
    js("""loads=[{face:'-Y',u:.68,v:.35,vector:[0,0,-200],
        paint:[[6*(32+48*12*10)+2,0xffffffff,0xffffffff]],paintGrid:[48,12,22]}]
      editLoads();refresh();view.reset(2.6,.15)""")
    shot('back')
    assert js('loadLabels()') == ['F1 200 N −Z · back','Side 100 N +Y · back']
    assert len(js('checkArrows()')) == 2
    print('Load geometry, world directions, orbit, zoom, end-on cues and label layouts passed')


if __name__ == '__main__':
    main(arrows)
