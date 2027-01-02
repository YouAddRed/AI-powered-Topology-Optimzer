"""Check the independent worker, the displayed maps and report invalidation."""
from browser import ROOT, main
from pathlib import Path
import base64, json, os, tempfile, time

os.environ.setdefault('TEST_TIMEOUT','300')

def check(cdp, js):
    def wait(condition, timeout=100):
        end=time.monotonic()+timeout
        while not js(condition):
            if time.monotonic()>end:
                raise RuntimeError(condition+' '+str(js("document.body.innerText.slice(-390)")))
            time.sleep(.1)

    def view(width,height,name):
        cdp('Emulation.setDeviceMetricsOverride',width=width,height=height,deviceScaleFactor=1,mobile=False)
        js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))')
        folder=Path(tempfile.gettempdir(),'FormaTests')
        folder.mkdir(exist_ok=True)
        (folder/(name+'.png')).write_bytes(base64.b64decode(cdp('Page.captureScreenshot',format='png')['data']))
        assert js("document.documentElement.scrollWidth<=innerWidth && $('gridDialog').scrollWidth<=$('gridDialog').clientWidth+1")
    cdp('Page.enable')
    cdp('Page.navigate',url=(ROOT/'Forma3D.html').as_uri())
    wait("document.getElementById('state')?.textContent==='Solved example'")
    js("const saved=result; $('verify').click()")
    wait("!!checkJob && $('gridDialog').open && !$('gridResults').offsetWidth",5)
    assert js("$('otherCheck').value==='uniform' && $('gridChoice').innerText.includes('Adaptive first')")
    js("const stopped=checkJob; $('otherCheck').click()")
    assert js("checkJob && checkJob!==stopped && $('otherCheck').value==='adaptive'")
    js("$('gridDone').click()")
    wait("!checkJob && !$('gridDialog').open && result===saved && !result.verification")
    js("$('verify').click()")
    assert js("$('otherCheck').value==='uniform'")
    # The saved beam lies below 5 MPa on the design grid and above it on the finer grids.
    js("config.yieldMPa=5")
    js("$('otherCheck').click()")
    wait("!checkJob")
    assert js("!!result.verification && result.verification.residual<=1.05e-6 && $('gridRows').rows.length===5"),js("$('gridStatus').textContent")
    assert js("Math.abs(result.verification.volumeMM3/result.volume-1)<1e-5 && gridView.mesh===result.mesh && result===saved")
    print(js("$('gridStatus').textContent"),flush=True)
    assert js("!$('gridLimit').hidden && $('gridLimit').textContent.includes('exceeds yield') && $('verify').classList.contains('risk')")
    assert js("$('gridAgreement').hidden && $('otherCheck').value==='adaptive' && !$('otherCheck').hidden")
    view(1440,900,'finer')
    js("const peaks=result.verification.stressComparison; $('locatePeak').click()")
    assert js("""peaks.checked.centerMM.join()==='0.75,35.25,65.25' && peaks.design.centerMM.join()==='79.5,28.5,55.5'
      && gridView.markerMM===peaks.checked.centerMM && $('gridLayer').value==='stress'
      && Math.abs(peaks.checked.region.designMeanMPa-2.71384)<.0001
      && Math.abs(peaks.checked.region.checkedMeanMPa-2.72587)<.0001
      && $('gridLegend').innerText.includes('6 × 6 × 6') && peaks.distanceMM>79""")
    view(1440,900,'stress-location')
    js("const peakLimit=$('gridHigh').textContent; $('locatePeak').click();gridView.reset(-.8,.5)")
    assert js("""$('gridLayer').value==='designStress' && gridView.markerMM===peaks.design.centerMM &&
      $('gridHigh').textContent===peakLimit && peaks.design.fillFraction<.01 && $('gridLegend').innerText.includes('0.7446%')""")
    view(320,710,'stress-location-mobile')
    for key in ['stress','strain','difference']:
        js("$('gridLayer').value='"+key+"'; $('gridLayer').dispatchEvent(new Event('change'))")
        assert js("gridView.solid.colors.some(Boolean) && !$('gridHigh').textContent.includes('NaN')")
        view(320,710,'finer-'+key)
        assert js('!!gridView.markerMM') == (key=='stress')
    js("$('closeGrid').click()")
    wait("!gridView.mesh")
    js("$('verify').click()")
    assert js("!checkJob && $('gridDialog').open && !$('gridResults').hidden && result.verification.method==='uniform'")
    js("$('otherCheck').click()")
    wait("!checkJob",150)
    assert js("result.verification.method==='adaptive' && result.checks.uniform && !$('gridAgreement').hidden"),js("$('gridStatus').textContent")
    assert js("Math.abs(result.checks.adaptive.movement/result.checks.uniform.movement-1)<.002 && $('gridAgreement').innerText.includes('%')")
    js("$('gridLayer').value='refinement';$('gridLayer').dispatchEvent(new Event('change'))")
    assert js("gridView.mesh.marks.includes(2) && gridView.mesh.marks.includes(0) && $('gridScale').hidden")
    view(1440,900,'adaptive')
    view(320,710,'adaptive-mobile')
    js("$('detailCheck').click()")
    wait("!checkJob",150)
    assert js("result.verification===result.checks.detail && result.checks.detail.elements>result.checks.adaptive.elements && result.gridMaps.detail.refinement && $('gridAgreement').innerText.includes('High detail')"),js("$('gridStatus').textContent")
    view(320,710,'detail-mobile')
    js("$('detailCheck').click()")
    assert js("!checkJob && result.verification===result.checks.adaptive && $('gridAgreement').innerText.includes('Adaptive')")
    js("$('bendingCheck').click()")
    wait("!checkJob",150)
    assert js("""result.verification===result.checks.bending && $('gridAgreement').innerText.includes('Bending')
      && result.checks.bending.freeNodes<result.checks.uniform.freeNodes &&
      Math.abs(result.checks.bending.movement/result.checks.uniform.movement-1)<.001 &&
      $('gridDetail').innerText.includes('independent nodes')"""),js("$('gridStatus').innerText")
    js("$('locatePeak').click()")
    view(1440,900,'bending-grid')
    view(320,710,'bending-grid-mobile')
    js("$('bendingCheck').click()")
    assert js("!checkJob && result.verification===result.checks.adaptive && !gridView.markerMM")
    js("$('otherCheck').click()")
    assert js("!checkJob && result.verification.method==='uniform' && $('refinementLayer').hidden && !$('gridScale').hidden")
    js("$('closeGrid').click(); $('report').click()")
    assert js("['Finer','Adaptive','High-detail','Bending'].every(label=>$('contents').innerText.includes(label+' grid check'))")
    assert js("$('resultChecks').innerText.includes('Material-weighted mean')")
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        cdp('Browser.setDownloadBehavior',behavior='allow',downloadPath=folder)
        js("$('json').click()")
        for _ in range(80):
            files=list(Path(folder).glob('*.json'))
            if files: break
            time.sleep(.1)
        report=json.loads(files[0].read_bytes())
        assert report['measures']['factorAgainstYield']>1
        for method, check in report['checks'].items():
            assert check['stressComparison']['checked']['stressMPa']==check['maxVonMisesMPa']
            factor=report['measures']['gridChanges'][method]['factorAgainstYield']
            assert factor==5/check['maxVonMisesMPa'] and factor<1
        assert js("$('resultChecks').innerText.split('exceeds yield').length===5")
        assert report['checks']==js('result.checks')
        assert report['verification']==js('result.verification') and 'gridMaps' not in report
    js("$('close').click();$('force').value=280;$('force').dispatchEvent(new Event('input',{bubbles:true}))")
    wait("!result && $('verify').hidden")
    print('Stop, fine-grid solve, maps, cache, report and invalidation passed',flush=True)
if __name__=='__main__': main(check)
