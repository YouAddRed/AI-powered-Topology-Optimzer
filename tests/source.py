"""Pick both walls of a translated STL bore through the offline viewer."""
import json, struct, tempfile, time
from pathlib import Path
from browser import main, ROOT


def bore(width):
    data = bytearray((ROOT/'examples'/'Bore.stl').read_bytes())
    for i in range(struct.unpack_from('<I',data,80)[0]):
        for j in range(3):
            offset = 96 + i*50 + j*12
            x,y,z = struct.unpack_from('<fff',data,offset)
            if x in (60,100) and y in (20,60):
                x,y = 80+(x-80)*width/40, 40+(y-40)*width/40
            struct.pack_into('<fff',data,offset,x+350,y-80,z+68)
    return data


def source(cdp,js):
    def wait(expr):
        end = time.monotonic()+10
        while not js(expr):
            if time.monotonic()>end:
                raise RuntimeError(expr+' '+str(js("[$('notice').textContent,$('pickHint').textContent,$('studyNote').textContent]")))
            time.sleep(.04)

    def upload(field,path):
        doc = cdp('DOM.getDocument')['root']['nodeId']
        node = cdp('DOM.querySelector',nodeId=doc,selector='#'+field)['nodeId']
        cdp('DOM.setFileInputFiles',nodeId=node,files=[str(path)])

    def click(x,y,z):
        js('frame()')
        px,py = js(f"screenPoint({x},{y},{z})")
        for kind in ['mouseMoved','mousePressed','mouseReleased']:
            cdp('Input.dispatchMouseEvent',type=kind,x=px,y=py,button='left',
                buttons=int(kind=='mousePressed'),clickCount=1)
        js('frame()')

    cdp('Page.enable')
    cdp('Page.navigate',url=(ROOT/'Forma3D.html').as_uri())
    wait("document.getElementById('state')?.textContent==='Solved example'")
    js("""function change(id,value){$(id).value=value; $(id).dispatchEvent(new Event('input',{bubbles:true}))}
        function frame(){return new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))}
        function screenPoint(...xyz){
          const r=$('scene').getBoundingClientRect(), [x,y]=view.project(...xyz)
          return [r.left+x,r.top+y]
        }""")
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        path = Path(folder,'Bore.stl')
        path.write_bytes(bore(44))
        upload('file',path)
        wait("model?.total===7168 && $('preset').value==='custom'")
        js("change('resolution',16); change('patch',26)")
        wait('model?.nx===16 && !$("run").disabled')
        js("$('placeForce').click(); view.reset(0,1)")
        click(81.3,62,41.7)
        load = js('loads[0]')
        assert load['sourceHit']==dict(triangle=18,normal=[0,-1,0]),load
        assert max(abs(a-b) for a,b in zip(load['anchorMM'],[81.3,62,41.7])) < .3,load
        assert js("""model.loads[0].count===5 && model.loads[0].center.join()==='8.5,6,4.5' &&
            $('pickHint').textContent.includes('STL') && $('contactInfo').textContent.includes('-Y cell (85, 60, 45)')""")
        click(88.5,62,41.7)
        assert js('loads[0].anchorMM[0]>88 && loads[0].cell.join()==="8,6,4"')
        js("$('undoPoint').click(); $('placeSupport').click(); view.reset(Math.PI,1)")
        assert js('loads[0]')==load
        click(72.5,18,37.8)
        support = js('points.supports[0]')
        assert support['sourceHit']==dict(triangle=2,normal=[0,1,0]),support
        assert abs(support['anchorMM'][1]-18)<1e-10
        assert js("!$('run').disabled && model.pads.filter(p=>p.clamped).every(p=>p.center[1]===2)")
        js("$('done').click(); change('resolution',64)")
        wait("model?.nx===64 && !$('run').disabled")
        assert js("""model.loads[0].count>5 && model.loads[0].center[1]*grid.pitch===62.5 &&
            model.pads.filter(p=>p.clamped).every(p=>p.center[1]*grid.pitch===17.5)""")
        for pick,original in zip(js('[loads[0],points.supports[0]]'),[load,support]):
            for key in ['sourceHit','anchorMM','anchorPitchMM']:
                assert pick[key]==original[key]
        js("change('stlUnits','in')")
        wait("config?.stlUnits==='in' && !$('run').disabled")
        assert js("Math.abs(loads[0].anchorMM[1]-62*25.4)<1e-8 && points.supports[0].anchorPitchMM===254")
        js("change('stlUnits','mm');change('resolution',16)")
        wait("model?.nx===16 && config.stlUnits==='mm' && !$('run').disabled")
        assert js("[loads[0],points.supports[0]].map(p=>p.cell)")==[load['cell'],support['cell']]
        study = json.loads(js("studyFile()"))
        assert len(study['sourceSHA256'])==64
        saved = Path(folder,'study.json')
        saved.write_text(json.dumps(study))
        js("change('preset','beam');$('studies').click()")
        upload('studyFile',saved)
        wait("!$('studyDialog').open && model?.nx===16")
        assert js('config')==study['config']
        js("$('studies').click()")
        broken = Path(folder,'broken.json')
        for key,value in [('normal',[0,1,0]),('triangle',19)]:
            damaged = json.loads(saved.read_text())
            damaged['config']['loads'][0]['sourceHit'][key] = value
            broken.write_text(json.dumps(damaged))
            js("$('studyNote').textContent=''")
            upload('studyFile',broken)
            wait("$('studyNote').textContent.includes('STL triangle')")
            assert js("$('studyDialog').open && config.loads[0].sourceHit.triangle===18")
        broken.write_text(json.dumps({**study,'sourceSHA256':'0'*64}))
        upload('studyFile',broken)
        wait("$('studyNote').textContent.includes('different geometry')")
        js("""$('closeStudies').click()
            regions=[{kind:'empty',min:[80,60,40],max:[90,70,50]}];refresh()""")
        assert js("$('run').disabled && $('notice').textContent.includes('cuts into a contact')")
        js("regions=[];refresh();$('addHere').click();view.reset(0,0)")
        click(135,0,45)
        assert js("loads.length===2 && !loads[1].sourceHit && loads[1].anchorMM.join()==='135,0,45'")
        js("$('undoPoint').click();selectTool('paint')")
        click(135,0,45)
        assert js("loads[0].paint.length>0 && !loads[0].sourceHit && !loads[0].anchorMM")
        js("$('undoPoint').click();$('done').click();change('u',35)")
        wait("!loads[0].sourceHit && !loads[0].anchorMM && !$('run').disabled")

        reversed_bore = bore(8)
        for i in range(96,len(reversed_bore),50):
            reversed_bore[i:i+24] = reversed_bore[i+12:i+24]+reversed_bore[i:i+12]
        path.write_bytes(reversed_bore)
        upload('file',path)
        wait("$('repairDialog').open && !$('orientFaces').hidden")
        js("$('orientFaces').click()")
        wait("model?.nx===32 && imported.p.includes(434)")
        js("$('placeForce').click(); view.reset(0,1.48)")
        click(78.2,44,48)
        assert js("loads[0].face==='-Y' && Math.abs(loads[0].anchorMM[1]-44)<1e-8 && !$('run').disabled")
        js("change('resolution',16)")
        wait("$('run').disabled && $('notice').textContent.includes('no nearby -Y face for F1')")
        wait("fixState?.kind==='ready'")
        js("$('autoFix').click()")
        wait("model?.nx===24 && !$('run').disabled")
        assert js("Math.abs(loads[0].anchorMM[1]-44)<1e-8 && model.loads[0].center[1]===7")
        print('STL force and support clicks, 44 mm bore on two grids, units, save, undo, conflicts and vanished wall passed')


if __name__=='__main__': main(source)
