"""Reload a large STL after stopping the next run. Check both local copies."""
import os, struct, tempfile, time
from pathlib import Path
from browser import main, ROOT

def large_bore(path):
    # Subdivide the original triangles without changing the geometry.
    data = (ROOT/'examples'/'Bore.stl').read_bytes()
    n = struct.unpack_from('<I',data,80)[0]
    levels = 7
    with path.open('wb') as out:
        def split(a,b,c,level):
            if not level:
                out.write(struct.pack('<12x9f2x',*a,*b,*c))
                return
            ab,bc,ca = [tuple((x+y)/2 for x,y in zip(p,q)) for p,q in ((a,b),(b,c),(c,a))]
            split(a,ab,ca,level-1)
            split(ab,b,bc,level-1)
            split(ca,bc,c,level-1)
            split(ab,bc,ca,level-1)
        out.write(struct.pack('<80xI',n*4**levels))
        for triangle in struct.iter_unpack('<12x9f2x',data[84:]):
            split(triangle[:3],triangle[3:6],triangle[6:],levels)

def recovery(cdp,js):
    def wait(expr,limit=35):
        end = time.monotonic()+limit
        while not js(expr):
            if time.monotonic()>end:
                raise RuntimeError(expr+' '+str(js("['state','recoveryNote','notice'].map(id=>$(id).textContent)")))
            time.sleep(.04)
    def loaded():
        wait("document.getElementById('state')?.textContent==='Solved example'")
    def studies():
        js("$('studies').click()")
        wait("!$('enableRecovery').disabled")
    def restore(button):
        js("$('"+button+"').click()")
        wait("!$('studyDialog').open || $('recoveryNote').textContent.startsWith('Cannot')")
        assert js("!$('studyDialog').open"),js("$('recoveryNote').textContent")
    cdp('Page.enable')
    cdp('Emulation.setEmulatedMedia',features=[dict(name='prefers-reduced-motion',value='reduce')])
    cdp('Page.navigate',url=(ROOT/'Forma3D.html').as_uri())
    loaded()
    studies()
    assert js("!$('enableRecovery').hidden && $('recoverResult').hidden && $('recoverSetup').hidden")
    js("$('enableRecovery').click()")
    wait("!$('forgetRecovery').hidden && !$('forgetRecovery').disabled")
    js("$('closeStudies').click()")
    node = cdp('DOM.querySelector',nodeId=cdp('DOM.getDocument')['root']['nodeId'],selector='#file')['nodeId']
    cdp('DOM.setFileInputFiles',nodeId=node,files=[str(part)])
    wait("model?.total===7168")
    js("""function change(id,value){$(id).value=value; $(id).dispatchEvent(new Event('input',{bubbles:true}))}
      change('resolution',16); change('iterations',9); change('patch',12);
      change('goal','volume'); change('fraction',40)""")
    wait("model?.total===896 && !$('run').disabled")
    js("""selectTool('support');view.place({face:'-X',cell:[0,3,4]});selectTool('load');
      view.place({face:'+X',cell:[15,3,4]});selectTool(null); $('run').click()""")
    wait('!worker')
    assert js("!!result"),js("$('notice').textContent")
    contacts = "[config.points.supports[0].anchorMM,config.loads[0].anchorMM,config.loads[0].vector]"
    locations = js(contacts)
    assert locations[:2]==[[0,35,45],[160,35,45]],locations
    score = "[result.movement,result.volume,result.triangles,result.history,result.fields.stress[40]]"
    solved = js(score)
    js("change('iterations',200)")
    wait('!result && config.iterations===200')
    js("$('run').click()")
    wait('!!worker && iterationHistory.length>0')
    js("$('run').click()")
    assert js("$('state').textContent==='Stopped'")
    studies()
    assert js("!$('recoverSetup').hidden && !$('recoverResult').hidden"),js("$('recoveryNote').textContent")
    cdp('Page.reload')
    loaded()
    assert js("$('preset').value==='beam'")
    studies()
    restore('recoverSetup')
    assert js("!result && config.iterations===200 && stlSource.p instanceof Float32Array && stlSource.p.length===9*524288")
    assert js(contacts)==locations
    studies()
    restore('recoverResult')
    assert js("config.iterations===9 && !$('export').disabled && result.originalFields.stress.length===model.active.length")
    assert js(contacts)==locations and js(score)==solved
    js("$('report').click();$('close').click()")
    # Abort after writing the new payload, before the index commits.
    js("""const put=IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put=function(value,key) {
        if (key==='index') throw new DOMException('Full','QuotaExceededError')
        return put.call(this,value,key)
      }
      $('run').click(); worker.onerror({message:'Test failure'})""")
    assert js("$('state').textContent==='Solve failed'")
    studies()
    assert js("$('recoveryNote').textContent.includes('full') && !$('recoverResult').hidden")
    js("IDBObjectStore.prototype.put=put")
    restore('recoverSetup')
    assert js("config.iterations===200")
    assert js(contacts)==locations
    js("recoveryTransaction('readwrite',store=>store.put({},'setup'))")
    studies()
    js("$('recoverSetup').click()")
    wait("$('recoveryNote').textContent.startsWith('Cannot')")
    assert js("config.iterations===200 && $('studyDialog').open")
    restore('recoverResult')
    assert js(score)==solved
    js("recoveryTransaction('readwrite',store=>store.put({version:999},'index'))")
    studies()
    assert js("$('recoverResult').hidden && $('recoveryNote').textContent.includes('incompatible')")
    js("$('forgetRecovery').click()")
    wait("!$('enableRecovery').hidden && !$('enableRecovery').disabled")
    cdp('Page.reload')
    loaded()
    studies()
    assert js("!$('enableRecovery').hidden && $('recoverResult').hidden && $('recoverSetup').hidden")
    assert js("recoveryTransaction('readonly',store=>store.count())") == 0
    print('Recovered 524,288 triangles, contacts in mm, stopped setup, completed result and maps. Forget cleared storage.')

if __name__=='__main__':
    os.environ.setdefault('TEST_TIMEOUT','120')
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        part = Path(folder,'Large bore.stl')
        large_bore(part)
        main(recovery)
