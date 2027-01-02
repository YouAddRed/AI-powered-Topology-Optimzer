"""Compare independently solved surfaces and verify the alternative download."""
from browser import main, ROOT
from pathlib import Path
from export import verify_archive
from source import bore
import base64, json, os, time, tempfile, struct

os.environ.setdefault('TEST_TIMEOUT','180')

def check(cdp,js):
    def wait(condition):
        end=time.monotonic()+60
        while not js(condition):
            if time.monotonic()>end: raise RuntimeError(condition+' '+str(js("document.body.innerText.slice(-360)")))
            time.sleep(.1)

    folder=Path(tempfile.gettempdir(),'FormaTests')
    folder.mkdir(exist_ok=True)
    def shot(width,height):
        cdp('Emulation.setDeviceMetricsOverride',width=width,height=height,deviceScaleFactor=1,mobile=False)
        time.sleep(.6)
        (folder/f'trials-{width}.png').write_bytes(base64.b64decode(cdp('Page.captureScreenshot',format='png')['data']))
        assert js("document.documentElement.scrollWidth<=innerWidth && $('trialDialog').scrollWidth<=$('trialDialog').clientWidth")

    cdp('Page.enable')
    cdp('Page.navigate',url=(ROOT/'Forma3D.html').as_uri())
    wait("document.getElementById('state')?.textContent==='Solved example'")
    js("const saved=result, selectedMesh=result.mesh; $('report').click();$('compareTrials').click()")
    assert js("!!trialJob && $('saveTrial').disabled && $('trialPick').length===2")
    js("$('closeTrial').click()")
    wait("!trialJob && !shownTrial")
    js("$('compareTrials').click()")
    wait("!trialJob")
    assert js("!!shownTrial && trialViewer.original.mesh===selectedMesh && trialViewer.mesh!==selectedMesh"),js("$('trialStatus').innerText")
    js("""const firstTrial=shownTrial
      function choose(id,n) {$(id).selectedIndex=n; $(id).dispatchEvent(new Event('change'))}
      $('trialSplit').value='36';$('trialSplit').dispatchEvent(new Event('input'))""")
    for i,layer in enumerate(['energy','stress','strain'],1):
        js(f"choose('trialLayer',{i})")
        assert js(f"trialViewer.solid.field===shownTrial.fields.{layer} && trialViewer.original.field===result.fields.{layer}")
        assert js("trialViewer.original.limit===trialViewer.solid.limit && trialViewer.original.limit>0 && !$('trialScale').hidden")
        assert js("trialViewer.solid.field.some((v,i)=>v!==trialViewer.original.field[i])")
    assert js("getComputedStyle($('chosenView')).clipPath.includes('64%')")
    js("choose('trialPick',1)")
    wait("!trialJob")
    assert js("shownTrial && shownTrial!==firstTrial && shownTrial.summary.residual<=1.05e-6"),js("$('trialStatus').innerText")
    assert js("result.alternatives[1].reason==='overhang' && shownTrial.summary.movement<=result.movement")
    assert js("result.results[+$('trialPick').value].build.print.overhang<result.build.print.overhang")
    assert js("$('trialStatus').innerText.includes('outside')===!result.alternatives[1].withinBand")
    assert js("!$('saveTrial').disabled && trialViewer.solid.field===shownTrial.fields.strain")
    shot(1440,900)
    shot(320,760)
    js("choose('trialLayer',0)")
    assert js("$('trialScale').hidden && !trialViewer.solid.colors")
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as out:
        cdp('Browser.setDownloadBehavior',behavior='allow',downloadPath=out)
        expected=js("result.results[+$('trialPick').value]")
        js("$('saveTrial').click()")
        for _ in range(100):
            paths=list(Path(out).glob('*-trial-*.stl'))
            if paths and paths[0].stat().st_size==84+50*expected['triangles']: break
            time.sleep(.1)
        data=paths[0].read_bytes()
        assert len(data)==84+50*expected['triangles'] and struct.unpack_from('<I',data,80)[0]==expected['triangles']
        (folder/'Alternative.stl').write_bytes(data)
        (folder/'Alternative.json').write_text(json.dumps(expected))
        js("choose('trialPick',0)")
        assert js("!trialJob && shownTrial===firstTrial && result===saved && result.mesh===selectedMesh")
        js("$('closeTrial').click()")
        wait("!shownTrial && $('modal').open")
        js("$('json').click()")
        for _ in range(100):
            files=list(Path(out).glob('*.json'))
            if files: break
            time.sleep(.1)
        report=json.loads(files[0].read_bytes())
        assert len(report['alternatives'])==2 and all('density' not in d for d in report['alternatives'])
        assert report['choice']==js("result.choice")
    print('Trial cancel, independent fields, shared scale, cached selection, STL and report passed',flush=True)
    js("if ($('modal').open) $('modal').close()")
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as out:
        folder=Path(out)
        source=folder/'Bore.stl'
        source.write_bytes(bore(44))
        cdp('Browser.setDownloadBehavior',behavior='allow',downloadPath=out)
        doc=cdp('DOM.getDocument')['root']['nodeId']
        node=cdp('DOM.querySelector',nodeId=doc,selector='#file')['nodeId']
        cdp('DOM.setFileInputFiles',nodeId=node,files=[str(source)])
        wait("$('preset').value==='custom' && !!model")
        js("""function change(id,value){$(id).value=value; $(id).dispatchEvent(new Event('input',{bubbles:true}))}
          change('resolution',16);change('iterations',10);change('goal','volume');change('fraction',40);change('patch',12)""")
        wait("model?.total===896 && !$('run').disabled")
        js("$('run').click()")
        wait("!worker")
        js("const kept=result.mesh; $('report').click();$('compareTrials').click()")
        wait("!trialJob")
        assert js("""shownTrial && !$('trialCriteria').hidden && !$('trialBoundary').hidden &&
          ['Lightest','Stiffest','Balanced','Print-friendly'].every(name=>
          ($('trialSelected').textContent+$('trialPick').textContent).includes(name))""")
        assert js("$('trialDialog').scrollWidth<=$('trialDialog').clientWidth")
        js("change('trialBoundary','source');$('saveTrial').click();change('trialFormat','3mf')")
        assert js("!trialExport && !$('saveTrial').disabled")
        def save(ext):
            js(f"change('trialFormat','{ext}');$('saveTrial').click()")
            wait('!trialExport')
            status=js("$('trialExportStatus').textContent")
            assert 'after trimming' in status and js("result.mesh===kept"),status
            for _ in range(80):
                path=next(folder.glob('*-trial-*-trimmed.'+ext),None)
                if path: return path
                time.sleep(.05)
            raise AssertionError(status)
        stl=save('stl').read_bytes()
        print('Named choices and matching trimmed trial triangles',verify_archive(save('3mf'),stl),flush=True)
        js("config.goal='movement';config.limit=1e-9;$('saveTrial').click()")
        wait('!trialExport')
        assert js("$('trialExportStatus').textContent.includes('exceeds') && result.mesh===kept")
        assert len(list(folder.glob('*-trial-*')))==2

if __name__=='__main__': main(check)
