"""Compare the design report with grid checks and the actual Export preview."""
import json, math, os, tempfile, time
from pathlib import Path
from browser import ROOT, main

os.environ.setdefault('TEST_TIMEOUT','140')

def check(cdp,js):
    def wait(condition):
        end=time.monotonic()+40
        while not js(condition):
            if time.monotonic()>end:
                raise RuntimeError(condition+' '+str(js("document.body.innerText.slice(-500)")))
            time.sleep(.08)

    def report():
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as out:
            cdp('Browser.setDownloadBehavior',behavior='allow',downloadPath=out)
            js("$('report').click(); $('json').click()")
            text=js("$('resultChecks').innerText")
            for _ in range(100):
                path=next(Path(out).glob('*.json'),None)
                if path:
                    js("$('close').click()")
                    return text,json.loads(path.read_bytes())
                time.sleep(.08)
            raise RuntimeError('Missing report')

    cdp('Page.enable')
    cdp('Page.navigate',url=(ROOT/'Forma3D.html').as_uri())
    wait("document.getElementById('state')?.textContent==='Solved example'")
    text,data=report()
    measures=data['measures']
    assert measures['massG'] is None and measures['yieldStatus']=='missingStrength'
    assert 'factorAgainstYield' not in measures and not measures['gridChanges']
    assert all(s in text for s in ('Enter solid density','Yield strength missing','Run Grid check','No file saved'))
    assert 'designExport' not in data

    doc=cdp('DOM.getDocument')['root']['nodeId']
    node=cdp('DOM.querySelector',nodeId=doc,selector='#file')['nodeId']
    cdp('DOM.setFileInputFiles',nodeId=node,files=[str(ROOT/'examples'/'Bore.stl')])
    wait("$('preset').value==='custom' && !!model")
    js("""function edit(id,v){$(id).value=v;$(id).dispatchEvent(new Event('input',{bubbles:true}))}
      edit('resolution',16);edit('iterations',10);edit('goal','volume');edit('fraction',40);edit('patch',12)
      edit('filamentDensity',1.25);edit('yieldStrength',0.1)""")
    wait("config?.yieldMPa===.1 && config.densityGPerCM3===1.25 && !$('run').disabled")
    js("$('run').click()")
    wait("!worker && !!result")
    js("$('verify').click()")
    wait("!checkJob && !!result.verification")
    js("$('otherCheck').click()")
    wait("!checkJob && result.checks.uniform && !!result.checks.adaptive")
    js("$('closeGrid').click(); $('printCheck').click(); $('closeBuild').click(); $('export').click()")
    wait("!$('saveDesign').disabled")
    js("$('closeExport').click()")
    assert js('!result.designExport')
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as out:
        cdp('Browser.setDownloadBehavior',behavior='allow',downloadPath=out)
        js("$('export').click();edit('boundary','source');edit('exportFormat','3mf')")
        wait("!$('saveDesign').disabled")
        volume=js("validateMesh(exportPreview.mesh).volume")
        js("$('saveDesign').click()")
        text,data=report()
        measures=data['measures']
        stress=data['maps']['selected']['maxVonMisesMPa']
        assert math.isclose(measures['massG'],data['volume']*.00125)
        assert math.isclose(measures['factorAgainstYield'],.1/stress)
        for method in ('adaptive','uniform'):
            fine=data['checks'][method]
            changes=measures['gridChanges'][method]
            assert math.isclose(changes['movementPercent'],100*(fine['movement']/data['movement']-1))
            assert math.isclose(changes['peakStressPercent'],100*(fine['maxVonMisesMPa']/stress-1))
            assert math.isclose(changes['factorAgainstYield'],.1/fine['maxVonMisesMPa'])
        saved=data['designExport']
        trim=saved['trim']
        assert saved['format']=='3mf' and saved['volumeMM3']==volume and saved['closedShells']==1
        assert saved['loadsRechecked']
        assert math.isclose(measures['trimmedFactorAgainstYield'],.1/trim['maxVonMisesMPa'])
        assert math.isclose(trim['massG'],volume*.00125) and trim['contacts']['loaded']==data['paths']['loaded']
        assert trim['originalMovement']==data['movement'] and saved['probe']['probes']==saved['triangles']
        assert all(s in text for s in ('exceeds yield','Trimmed 3MF','Loads rerun','connected path','face probes'))
        cdp('Emulation.setDeviceMetricsOverride',width=320,height=700,deviceScaleFactor=1,mobile=False)
        assert js("""$('report').click(); $('modal').scrollWidth<=$('modal').clientWidth &&
          $('resultChecks').innerText.includes(precision(result.designExport.trim.movement)+' mm')""")
        cdp('Browser.setDownloadBehavior',behavior='allow',downloadPath=out)
        js("$('close').click(); $('export').click()")
        wait("!$('saveDesign').disabled")
        assert js("result.designExport.format==='3mf'")
        js("$('saveDesign').click()")
        text,data=report()
        assert 'loads were not rerun' in text and 'Trimmed shape' not in text
        assert data['designExport']['trim'] is None and data['designExport']['format']=='stl'
        assert not data['designExport']['loadsRechecked']
        assert 'trimmedFactorAgainstYield' not in data['measures']
        # A stopped save must leave the last successful check in place.
        js("config.goal='movement';config.limit=1e-10;$('export').click();edit('boundary','source')")
        wait("$('exportStatus').textContent.includes('stopped')")
        assert js("$('saveDesign').disabled && result.designExport.trim===null")
    print('Missing inputs, yield factor, both grids, preview cancellation, trimmed and unchanged reports passed')

if __name__=='__main__': main(check)
