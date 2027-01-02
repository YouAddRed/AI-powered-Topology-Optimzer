"""Check flat walls, a curved seat or a countersunk bore through setup, reload and export."""
from pathlib import Path
import math, json, tempfile, time, struct, subprocess, sys, runpy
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

def washer_radii(fit, path):
    mesh=fit['triangles'](path)
    radii=[fit['through_radius'](mesh)]
    for height in (2.1, 9.3, 12.1, 13.9, 15.8):
        edges=list(fit['section'](mesh,height))
        for angle in range(0,360,5):
            a=math.radians(angle)
            radii.append(fit['hit'](edges,32,32,math.cos(a),math.sin(a)))
    return radii

def run(cdp,js):
    def wait(expr):
        end = time.monotonic()+50
        while not js(expr):
            if time.monotonic()>end:
                raise AssertionError(expr+' '+str(js("[$('state').textContent,$('notice').textContent,$('matingStatus').textContent,$('exportStatus').textContent]")))
            time.sleep(.08)
    def click(yaw,x,y,z=41.7):
        js(f"view.reset({yaw},1);frame()")
        px,py = js(f"screenPoint({x},{y},{z})")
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
        washer='--countersink' in sys.argv
        curved=washer or '--curved' in sys.argv
        path=out/'source.stl'
        if curved:
            if washer:
                subprocess.run(['node',ROOT/'tests/mating-features.cjs','--source',path],check=True)
            else:
                subprocess.run(['node',ROOT/'tests/print-fit.cjs',out,'--source'],check=True)
            fit=runpy.run_path(str(ROOT/'tests/print-fit.py'))
            sample=fit['measure']
            original=washer_radii(fit,path) if washer else sample(path,datum=False)
        else:
            path.write_bytes(bore(44))
        doc=cdp('DOM.getDocument')['root']['nodeId']
        node=cdp('DOM.querySelector',nodeId=doc,selector='#file')['nodeId']
        cdp('DOM.setFileInputFiles',nodeId=node,files=[str(path)])
        wait("!!model && $('preset').value==='custom'")
        path.unlink()
        js("""change('iterations',10);change('goal','volume');change('patch',12)
          $('reserved').open=true;change('backingDepth',2)""")
        if curved:
            js("change('resolution',24);change('fraction',65);change('matingKind','curve')")
            wait("model?.nx===24 && !$('run').disabled")
        else:
            js("change('resolution',16);change('fraction',40)")
            wait("model?.total===896 && !$('run').disabled")
        combined='--combined' in sys.argv
        if combined:
            js("""change('material','Polymer');change('E',3000);change('nu',.28)
              change('elasticModel','layers');change('materialDirection','+Z')
              change('E3',1100);change('G13',540);change('nu13',.23)
              change('pressureMPa',.3);change('torqueNmm',-500)
              change('filamentDensity',1.2);change('gravity','-Z');change('symmetry','Y')""")
            wait("model?.mirror && model.transverse && model.weight && model.forces.length>=4 && !$('run').disabled")
        if washer:
            js("change('resolution',32)")
            wait("model?.nx===32 && !$('run').disabled")
            js("$('previewMating').click();frame()")
            assert js("$('matingDialog').open && $('matingChoice').options[0].text.includes('Countersink + bore')")
            js("$('acceptMating').click();frame()")
            check="grid.interfaces?.patches.map(p=>p.triangles.length).join() === '96,96'"
            assert js(check)
        else:
            js("$('pickMating').click()")
            first=(0,32.3,53.99,8.7) if curved else (0,81.3,62)
            click(*first)
            assert js("grid.interfaces?.patches.length===1 && view.mesh.marks.includes(5)"),js("$('matingStatus').textContent")
            click(*first)
            assert js("!matingFaces.length && !grid.interfaces")
            if curved:
                js("$('previewMating').click();frame()")
                assert js("""$('matingDialog').open && $('matingChoice').options[0].text.includes('Bore wall') &&
                    matingPreview.mesh.marks.filter(v=>v===1).length===192 && !grid.interfaces"""),js("$('matingStatus').textContent")
                js("change('matingChoice',1);frame()")
                assert js("!grid.interfaces && matingPreview.mesh.marks.includes(1)")
                js("$('cancelMating').click();frame()")
                assert js("!$('matingDialog').open && !matingFaces.length && !grid.interfaces")
                js("$('previewMating').click();$('acceptMating').click();frame()")
                assert js("matingFaces.length===1 && grid.interfaces.patches[0].triangles.length===192 && view.mesh.marks.includes(5)")
                click('Math.PI/2',80.01,32.3,8.7)
                check="grid.interfaces?.patches.map(p=>p.triangles.length).join() === '192,96'"
            else:
                click(*first)
                click('Math.PI',72.5,18)
                click('Math.PI/2',58,42)
                click('-Math.PI/2',102,42)
                check="matingFaces.length===4 && grid.interfaces.patches.every(p=>p.areaMM2===3520)"
            assert js(check),js("grid.interfaces.patches.map(p=>[p.face,p.areaMM2])")
            js("$('done').click();change('resolution',32)")
            wait("model?.nx===32 && "+check)
            if curved:
                js("change('resolution',24)")
                wait("model?.nx===24 && "+check)
            else:
                js("change('resolution',16)")
                wait("model?.nx===16 && "+check)
                assert js("""applyContacts(grid,{...config,regions:[{kind:'empty',min:[51,31,31],max:[57,39,39]}]}).issue.includes('mating')""")
        js("(async()=>restoreStudy(loadStudyData(JSON.parse(await studyFile()))))()")
        assert js(check+" && !model.issue && config.interfaces.every(f=>f.depthMM===2)")
        if combined:
            assert js("model.mirror.axis===1 && model.transverse.axis===2 && model.weight && model.forces.length>=4")
        js("$('run').click()")
        wait("!worker")
        assert js("!!result"),js("$('notice').textContent")
        cdp('Browser.setDownloadBehavior',behavior='allow',downloadPath=folder)
        saved=Path(tempfile.gettempdir(),'FormaTests')
        if curved:
            saved=saved/('countersink' if washer else 'curved')
        if combined:
            saved=saved/'combined'
        saved.mkdir(parents=True,exist_ok=True)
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
        verify_archive(saved/'Mating.3mf',data,curved=curved)
        if curved:
            for ext in ['stl','3mf']:
                if washer:
                    radii=washer_radii(fit,saved/('Mating.'+ext))
                    delta=max(abs(a-b) for a,b in zip(radii,original,strict=True))
                    assert delta<1e-4,delta
                    print(ext,len(radii),'bore and countersink probes, maximum change (mm)',delta)
                else:
                    captured=sample(saved/('Mating.'+ext),datum=False)
                    assert not captured['closed']
                    assert abs(captured['pinRadialClearance']-original['pinRadialClearance'])<1e-4
                    for field in ['boreDiameter','seatRadius']:
                        delta=max(abs(x-y) for x,y in zip(captured[field],original[field],strict=True))
                        print(ext,field,'maximum change (mm)',delta)
                        assert delta<.2
                if '--slice' in sys.argv:
                    work=out/ext
                    work.mkdir()
                    count=struct.unpack_from('<I',data,80)[0]
                    gcode=fit['slice_part'](saved/('Mating.'+ext),work,count)
                    assert gcode
                    print(ext,count,'triangles, no repairs or slice warnings')
        else:
            print('Restored wall areas',measure(data))
        if curved:
            js("$('previewMating').click();change('matingChoice',1);$('cancelMating').click();frame()")
            assert js("!!result && "+check)
        js("$('matingList').children[0].click()")
        assert js("!result && matingFaces.length==="+('1' if curved else '3'))

if __name__=='__main__':main(run)
