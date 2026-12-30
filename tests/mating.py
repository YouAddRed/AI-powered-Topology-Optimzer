"""Exercise actual STL clicks and check all four walls after a study round trip."""
from pathlib import Path
import json, tempfile, time, struct, sys
from browser import main, ROOT
from source import bore
from export import verify_archive

def measure(data):
    areas = [0,0,0,0]
    for i in range(struct.unpack_from('<I',data,80)[0]):
        pts = [struct.unpack_from('<fff',data,96+50*i+12*j) for j in range(3)]
        for side,plane in enumerate([58,102,18,62]):
            d = side//2
            u = 1-d
            if all(abs(p[d]-plane)<.0001 and abs(p[u]-(40 if u else 80))<=22.0001 for p in pts):
                a,b,c = pts
                areas[side] += abs((b[u]-a[u])*(c[2]-a[2])-(c[u]-a[u])*(b[2]-a[2]))/2
    assert all(abs(x-3520)<.01 for x in areas),areas
    return areas

def run(cdp,js):
    def wait(expr):
        end = time.monotonic()+50
        while not js(expr):
            if time.monotonic()>end:
                raise AssertionError(expr+' '+str(js("[$('state').textContent,$('notice').textContent,$('matingStatus').textContent,$('exportStatus').textContent]")))
            time.sleep(.08)
    def click(yaw,x,y):
        js(f"view.reset({yaw},1);frame()")
        px,py = js(f"screenPoint({x},{y},41.7)")
        for kind in ['mouseMoved','mousePressed','mouseReleased']:
            cdp('Input.dispatchMouseEvent',type=kind,x=px,y=py,button='left',buttons=int(kind=='mousePressed'),clickCount=1)
        js('frame()')
    def download(ext):
        for _ in range(180):
            file = next(out.glob('*.'+ext),None)
            if file: return file
            time.sleep(.05)
        raise AssertionError(ext)
    cdp('Page.enable')
    cdp('Emulation.setEmulatedMedia',features=[dict(name='prefers-reduced-motion',value='reduce')])
    cdp('Page.navigate',url=(ROOT/'Forma3D.html').as_uri())
    wait("document.getElementById('state')?.textContent==='Solved example'")
    js("""function change(id,value){$(id).value=value;$(id).dispatchEvent(new Event('input',{bubbles:true}))}
      function frame(){return new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))}
      function screenPoint(...xyz){
        const r=$('scene').getBoundingClientRect(), [x,y]=view.project(...xyz)
        return [r.left+x,r.top+y]
      }""")
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        out = Path(folder)
        path=out/'bore-input.stl'
        path.write_bytes(bore(44))
        doc=cdp('DOM.getDocument')['root']['nodeId']
        node=cdp('DOM.querySelector',nodeId=doc,selector='#file')['nodeId']
        cdp('DOM.setFileInputFiles',nodeId=node,files=[str(path)])
        wait("model?.total===7168 && $('preset').value==='custom'")
        path.unlink()
        js("""change('resolution',16);change('iterations',10);change('goal','volume');change('fraction',40);change('patch',12)
          $('reserved').open=true;change('backingDepth',2)""")
        wait("model?.total===896 && !$('run').disabled")
        combined='--combined' in sys.argv
        if combined:
            js("""change('material','Polymer');change('E',3000);change('nu',.28)
              change('elasticModel','layers');change('materialDirection','+Z')
              change('E3',1100);change('G13',540);change('nu13',.23)
              change('pressureMPa',.3);change('torqueNmm',-500)
              change('filamentDensity',1.2);change('gravity','-Z');change('symmetry','Y')""")
            wait("model?.mirror && model.transverse && model.weight && model.forces.length>=4 && !$('run').disabled")
        js("$('pickMating').click()")
        click(0,81.3,62)
        assert js("grid.interfaces?.patches[0].areaMM2===3520 && view.mesh.marks.includes(5)")
        click(0,81.3,62)
        assert js("!matingFaces.length && !grid.interfaces")
        click(0,81.3,62)
        click('Math.PI',72.5,18)
        click('Math.PI/2',58,42)
        click('-Math.PI/2',102,42)
        assert js("matingFaces.length===4 && grid.interfaces.patches.every(p=>p.areaMM2===3520)"),js("grid.interfaces.patches.map(p=>[p.face,p.areaMM2])")
        js("$('done').click();change('resolution',32)")
        wait("model?.nx===32 && grid.interfaces.patches.length===4")
        js("change('resolution',16)")
        wait("model?.nx===16 && grid.interfaces.patches.length===4")
        assert js("""applyContacts(grid,{...config,regions:[{kind:'empty',min:[51,31,31],max:[57,39,39]}]}).issue.includes('mating')""")
        js("(async()=>restoreStudy(loadStudyData(JSON.parse(await studyFile()))))()")
        assert js("model.interfaces.patches.length===4 && !model.issue && config.interfaces.every(f=>f.depthMM===2)")
        if combined:
            assert js("model.mirror.axis===1 && model.transverse.axis===2 && model.weight && model.forces.length>=4")
        js("$('run').click()")
        wait("!worker")
        assert js("!!result"),js("$('notice').textContent")
        cdp('Browser.setDownloadBehavior',behavior='allow',downloadPath=folder)
        saved=Path(tempfile.gettempdir(),'FormaTests')
        if combined:
            saved=saved/'combined'
        saved.mkdir(exist_ok=True)
        for kind in ['stl','3mf']:
            js("$('export').click()")
            if kind=='3mf': js("change('exportFormat','3mf')")
            wait("!$('saveDesign').disabled || $('exportStatus').textContent.includes('stopped')")
            assert js("$('boundary').disabled && $('boundary').value==='source' && !$('saveDesign').disabled"),js("$('exportStatus').textContent")
            assert js("$('exportStatus').textContent.includes('Mating faces verified')")
            (saved/'Mating.json').write_text(json.dumps(js('validateMesh(exportPreview.mesh)')))
            print(js("$('exportStatus').textContent"),flush=True)
            js("$('saveDesign').click()")
            (saved/('Mating.'+kind)).write_bytes(download(kind).read_bytes())
        data=(saved/'Mating.stl').read_bytes()
        print('Restored wall areas',measure(data))
        verify_archive(saved/'Mating.3mf',data)
        js("$('matingList').children[0].click()")
        assert js("!result && matingFaces.length===3")

if __name__=='__main__':main(run)
