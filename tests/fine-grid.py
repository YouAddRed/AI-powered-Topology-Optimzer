"""Exercise the export gate, grid budgets and saved solver choices in Chrome."""
import argparse, os, time, tempfile
from pathlib import Path
from browser import ROOT, main

def run(cdp,js):
    def wait(expr):
        end=time.monotonic()+(300 if expr=="!worker" or 'saveDesign' in expr or 'cancelImport' in expr else 30)
        while not js(expr):
            if time.monotonic()>end:
                raise AssertionError(expr+str(js("[$('state').textContent,$('notice').textContent,$('exportStatus').textContent]")))
            time.sleep(.15)
    cdp('Page.navigate',url=(ROOT/'Forma3D.html').as_uri())
    wait("document.getElementById('state')?.textContent==='Solved example'")
    js("""function setGrid(id,v){$(id).value=v;$(id).dispatchEvent(new Event('input',{bubbles:true}))}
      async function reopen(){restoreStudy(loadStudyData(JSON.parse(await studyFile())))}
      config.build.requireWalls=true;config.build.wall=2.7;config.build.wallLossMM=.1
      $('export').click()""")
    wait("$('exportStatus').textContent.includes('stopped') || !$('saveDesign').disabled")
    assert js("$('saveDesign').disabled && $('exportStatus').textContent.includes('2.7963')"),js("$('exportStatus').textContent")
    js("""$('closeExport').click();loadPreset('beam')
        setGrid('y',144);setGrid('z',144);setGrid('resolution',80);setGrid('largeGrid','on')""")
    wait("!model && $('run').disabled && $('gridEstimate').textContent.includes('512,000')")
    assert js("$('gridMemory').textContent.includes('64 cells')")
    js("""setGrid('largeGrid','workstation');setGrid('iterations',10);setGrid('goal','volume')
      setGrid('fraction',40);setGrid('curve','Cubic B-spline')""")
    wait("model?.total===512000 && model.multigrid && !$('run').disabled")
    js("reopen()")
    assert js("model.total===512000 && config.largeGrid==='workstation' && $('multigrid').value==='auto'")
    assert js("$('gridMemory').textContent.includes('499 MiB')")
    js("setGrid('resolution',84)")
    wait("model?.total===592704 && !$('run').disabled")
    assert js("$('gridMemory').textContent.includes('578 MiB')")
    js("reopen()")
    assert js("model.total===592704 && config.resolution===84")
    if args.size==80:
        js("setGrid('resolution',80)")
        wait("model?.total===512000 && !$('run').disabled")
    print("Export blocked at 2.7963 mm and large study reopened",flush=True)
    if args.solve:
        start=time.monotonic()
        js("$('run').click()")
        wait("!worker")
        assert js("result?.multigrid?.solves && result.originalFields && result.residual<=1.05e-6 && fitsVolume(result.volumeFraction,.4)"),js("$('notice').textContent")
        print('Full cube',round(time.monotonic()-start,2),'s',js("[result.triangles,result.volumeFraction,result.movement,result.residual,result.multigrid]"),flush=True)
        if js("!!player"):js("$('skip').click()")
        out=Path(tempfile.mkdtemp(prefix='Forma-cube-'))
        (out/'Cube-study.json').write_text(js('studyFile()'),encoding='utf8')
        cdp('Browser.setDownloadBehavior',behavior='allow',downloadPath=str(out))
        js("$('export').click()")
        wait("!$('saveDesign').disabled || $('exportStatus').textContent.includes('stopped')")
        print(js("$('exportStatus').textContent"),flush=True)
        assert js("!$('saveDesign').disabled")
        size=84+50*js('result.triangles')
        js("$('saveDesign').click()")
        for _ in range(300):
            files=list(out.glob('*.stl'))
            if files and files[0].stat().st_size==size: break
            time.sleep(.1)
        assert size>40*1024*1024 and files[0].stat().st_size==size
        print(out,size,flush=True)
        doc=cdp('DOM.getDocument')['root']['nodeId']
        node=cdp('DOM.querySelector',nodeId=doc,selector='#file')['nodeId']
        cdp('DOM.setFileInputFiles',nodeId=node,files=[str(files[0])])
        wait("!cancelImport && $('preset').value==='custom'")
        assert js("84+50*imported.p.length/9") == size
        assert js("""(async()=>{
          const data=JSON.parse(await studyFile())
          const study=loadStudyData(data)
          return !!data.coordinates32 && data.sourceSHA256===await sourceHash(study.raw)
        })()""")
        print('Reopened binary STL and matched the saved coordinates',flush=True)
        js("loadPreset('beam');setGrid('y',144);setGrid('z',144);setGrid('largeGrid','workstation')")
    js("setGrid('resolution',112)")
    wait("!model && $('run').disabled")
    assert js("$('gridMemory').textContent.includes('84 cells')")
    js("setGrid('resolution',64);setGrid('y',5)")
    wait("!model && $('gridMemory').textContent.includes('Choose 72 cells')")
    js("setGrid('largeGrid','off');setGrid('resolution',32)")
    wait("!model && !$('gridBudget').hidden && $('gridMemory').textContent.includes('Choose 72 cells')")
    js("setGrid('y',1)")
    wait("!model && $('gridMemory').textContent.includes('No grid')")
    js("""loadPreset('beam');setGrid('resolution',128)""")
    wait("!model && $('run').disabled")
    js("setGrid('largeGrid','on')")
    wait("model?.nx===128 && model.multigrid && !$('run').disabled")
    js("""setGrid('resolution',24);setGrid('iterations',8);setGrid('goal','volume')
       setGrid('fraction',40);setGrid('wallRule','require');setGrid('wall',.4)
       setGrid('wallLoss',.1);setGrid('multigrid','on')""")
    wait("model?.multigrid && config.build.wallLossMM===.1 && !$('run').disabled")
    js("reopen()")
    assert js("model.multigrid && $('wallLoss').valueAsNumber===.1 && $('wallGrid').textContent.includes('0.5 mm')")
    js("$('run').click()")
    wait("!worker")
    assert js("result?.multigrid?.solves && result.build.walls.wall===.5 && result.build.walls.spans.thin===0"),js("$('notice').textContent")
    js("if(player) $('skip').click();$('report').click()")
    assert js("['Multigrid used','measured print loss','continuous span'].every(s=>$('contents').textContent.includes(s))")
    js("$('close').click();setGrid('wallRule','prefer');setGrid('multigrid','off')")
    wait("model && !model.multigrid && $('wallLoss').disabled && !config.build.wallLossMM")
    print('Export gate, 80 and 84 cubes, 128 beam, saved wall loss and solver options passed')

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--solve',action='store_true')
    parser.add_argument('--size',type=int,choices=(80,84),default=80)
    args=parser.parse_args()
    os.environ.setdefault('TEST_TIMEOUT','380')
    main(run)
