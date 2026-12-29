"""Exercise reinforcement from an imported bracket through contacts, CSV and STL export."""
import base64, json, tempfile, time, os, shutil
from pathlib import Path
from browser import main, ROOT

os.environ.setdefault("TEST_TIMEOUT","240")

def check(cdp,js):
    folder=Path(tempfile.gettempdir(),'FormaTests')
    folder.mkdir(exist_ok=True)

    def wait(expr,timeout=25):
        end=time.monotonic()+timeout
        while not js(expr):
            if time.monotonic()>end: raise RuntimeError(expr+' '+str(js("document.body.innerText.slice(-580)")))
            time.sleep(.1)
    def frame():
        js("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))")
    def click(id):
        js("$('"+id+"').click()")
        frame()
    def shot(name,w=1440,h=920):
        cdp('Emulation.setDeviceMetricsOverride',width=w,height=h,deviceScaleFactor=1,mobile=False)
        time.sleep(.4)
        assert js("document.documentElement.scrollWidth<=innerWidth && $('study').scrollWidth<=$('study').clientWidth")
        (folder/(name+'.png')).write_bytes(base64.b64decode(cdp('Page.captureScreenshot',format='png')['data']))
    def send(id,path):
        doc=cdp('DOM.getDocument')['root']['nodeId']
        field=cdp('DOM.querySelector',nodeId=doc,selector='#'+id)['nodeId']
        cdp('DOM.setFileInputFiles',nodeId=field,files=[str(path)])
    def pick(x,y,z):
        a,b=js(f"pos({x},{y},{z})")
        for event in ['mousePressed','mouseReleased']:
            cdp('Input.dispatchMouseEvent',type=event,x=a,y=b,button='left',buttons=int(event=='mousePressed'),clickCount=1)
        frame()
    def start():
        wait("!$('run').disabled")
        click('run')
        wait("!worker",80)
        assert js("!!result"),js("$('notice').textContent")
        click('solid')
    cdp('Page.enable')
    cdp('Page.navigate',url=(ROOT/'Forma3D.html').as_uri())
    wait("document.getElementById('state')?.textContent==='Solved example'")
    send('file',ROOT/'examples'/'Bracket.stl')
    wait("$('preset').value==='custom' && !!model")
    js("""function change(id,v){$(id).value=v;$(id).dispatchEvent(new Event('input',{bubbles:true}))}
    function pos(...p){const rect=$('scene').getBoundingClientRect(),[a,b]=view.project(...p);return [rect.left+a,rect.top+b]}
    change('resolution',16);change('iterations',15);change('goal','volume');change('fraction',40);change('patch',12)
    """)
    wait("model?.nx===16 && model.total===576")
    click('chooseCells')
    wait('!!view.hit')
    pick(160,25,105)
    assert js("loads[0].cellFaces && loads[0].paint.length===1 && loads[0].paint[0][0]%6===1")
    click('done')
    click('placeSupport')
    pick(65,25,120)
    js("view.reset(.85,-.6)")
    frame()
    pick(15,35,0)
    assert js("points.supports.length===2 && points.supports[1].face==='-Z'"),js("points")
    click('done')
    js("view.reset(.65,.38)")
    start()
    js("const baseline=result; $('report').click()")
    assert js("result.reactions.length===2 && !!$('setupRibs') && $('contents').innerText.includes('Fixed 2')")
    click('setupRibs')
    assert js("$('bracing').open && result===baseline")
    js("change('ribMode','auto')")
    wait("config?.ribs?.extra===0 && !$('run').disabled")
    assert js("!config.ribs.expand && !$('ribSpaceRow').hidden && $('extraRow').hidden")
    js("change('ribSpace','all')")
    wait("config?.ribs?.allowHoles && config.ribs.expand && $('spaceHint').classList.contains('risk')")
    js("change('ribSpace','expand')")
    wait("config?.ribs?.expand && !config.ribs.allowHoles && !$('run').disabled")
    js("$('bracing').scrollIntoView({block:'center'})")
    shot('rib-setup')
    shot('rib-phone',320,840)
    shot('rib-wide')
    start()
    assert js("result.rib && result.outsideMM3>0 && result.movement<baseline.movement && result.volumeFraction<=.4"),js("result.ribStudy")
    assert js("result.results[result.ribStudy.beforeIndex].movement===baseline.movement")
    print('Bracket before and after',js("[baseline.movement,result.movement,result.volumeFraction,result.outsideMM3]"),flush=True)
    shot('rib-solved')
    click('report')
    assert js("$('contents').innerText.includes('previously empty') && $('contents').innerText.includes('before,') && !!$('saveGuide')")
    shot('rib-report')
    click('compareTrials')
    wait("!trialJob")
    assert js("shownTrial && shownTrial.summary.movement===baseline.movement && $('trialPick').selectedOptions[0].textContent.includes('Without ribs')")
    shot('rib-compare')
    js("$('trialLayer').value='material';$('trialLayer').onchange();$('trialSplit').value=72;$('trialSplit').oninput()")
    assert js("""trialViewer.original.field.some(v=>v>0) && trialViewer.solid.field.some(v=>v>0) &&
        result.fill.every((v,i)=>Math.abs((v-shownTrial.fill[i])*model.pitch**3-
        (trialViewer.original.field[i]-trialViewer.solid.field[i]))<.001)""")
    shot('rib-change')
    click('closeTrial')
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as out:
        cdp('Browser.setDownloadBehavior',behavior='allow',downloadPath=out)
        click('saveGuide')
        click('json')
        click('close')
        click('export')
        wait("!$('saveDesign').disabled")
        click('saveDesign')
        for _ in range(100):
            paths={f.suffix:f for f in Path(out).iterdir()}
            if all(ext in paths for ext in ['.csv','.json','.stl']):break
            time.sleep(.1)
        report=json.loads(paths['.json'].read_bytes())
        assert report['ribStudy']==js("result.ribStudy") and len(report['reactions'])==2
        assert report['config']['ribs']['expand'] and not report['config']['ribs']['allowHoles']
        assert report['config']['loads'][0]['cellFaces'] and report['ribStudy']['protectedCells']==0
        assert paths['.stl'].stat().st_size==84+50*report['triangles']
        for ext in ['.stl','.json','.csv']:
            shutil.copyfile(paths[ext],folder/('Braced'+ext))
        js("change('ribMode','guide')")
        wait("$('run').disabled && !!model && !!model.issue")
        bad=Path(out)/'invalid.csv'
        bad.write_text('0,0,0\n300,0,0')
        send('guideFile',bad)
        wait("$('run').disabled && $('notice').textContent.includes('inside the design grid')")
        send('guideFile',paths['.csv'])
        wait("!$('run').disabled && !!config.ribs.guide")
        assert js('config.ribs.guide')==report['rib']['pointsMM']
        start()
        assert js('result.rib.pointsMM')==report['rib']['pointsMM']
        assert abs(js('result.movement')-report['movement'])<1e-9
        bad.write_text('5,5,5\n44,28,40\n99,25,62\n155,25,105')
        send('guideFile',bad)
        wait("$('run').disabled && !!model.issue")
        send('guideFile',ROOT/'examples'/'Rib-guide.csv')
        wait("config?.ribs?.guide?.[0][0]===44")
        start()
        assert js("result.ribStudy.attempts===2 && result.results.filter(r=>r.rib).every(r=>r.rib.pointsMM[2].join()==='99,25,62')")
        click('restore')
        assert js("!config.ribs && !guidePoints && $('ribMode').value==='off'")
    print('STL import, support reaction shares, added rib, CSV round trip, independent comparison and export passed',flush=True)
    send('file',ROOT/'examples'/'Bore.stl')
    wait("$('preset').value==='custom' && !!model")
    js("""change('resolution',16);change('iterations',15);change('goal','volume');change('fraction',40)
    change('patch',12);change('ribMode','auto');change('ribSpace','expand')""")
    wait("model?.total===896 && config.ribs.expand && !config.ribs.allowHoles")
    click('chooseCells')
    wait('!!view.hit')
    pick(160,35,45)
    click('done')
    start()
    assert js("result.ribStudy.protectedCells===128 && !result.results.some(row=>row.outsideMM3)")
    click('report')
    assert js("$('contents').innerText.includes('128 enclosed grid cells')")
    click('close')
    js("change('ribSpace','all')")
    wait("config.ribs.allowHoles && !$('run').disabled")
    start()
    assert js("result.ribStudy.protectedCells===0 && result.results.some(r=>r.rib && !r.error && r.outsideMM3>0)")
    click('report')
    assert js("$('contents').innerText.includes('allowed ribs to fill holes')")
    assert js("result.results.filter(r=>r.rib && !r.error && r.outsideMM3>0).every(r=>result.compliance<=1.001*r.compliance)")
    print('Bore protected across all trials until explicitly opened',flush=True)
if __name__=='__main__': main(check)
