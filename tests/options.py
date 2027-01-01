"""Check opt-in grid and print settings through the offline form and saved study."""
from browser import ROOT, main
import time

def run(cdp, js):
    def wait(expr):
        end = time.monotonic() + 60
        while not js(expr):
            if time.monotonic() > end:
                raise AssertionError(expr + str(js("[$('state').textContent,$('notice').textContent]")))
            time.sleep(.1)
    cdp('Page.navigate',url=(ROOT/'Forma3D.html').as_uri())
    wait("document.getElementById('state')?.textContent==='Solved example'")
    js("""function setOption(id,value){
      $(id).value=value
      $(id).dispatchEvent(new Event('input',{bubbles:true}))
    }
    setOption('y',144);setOption('z',144);setOption('resolution',64)""")
    wait("!model && !$('gridBudget').hidden && $('run').disabled")
    js("setOption('wall',.06)")
    wait("!$('narrowWall').hidden && $('narrowWall').textContent.includes('slicer')")
    js("setOption('wall',1.2)")
    wait("$('narrowWall').hidden")
    js("setOption('largeGrid','on')")
    wait("model?.total===262144 && !$('run').disabled")
    js("setOption('largeGrid','off')")
    wait("!model && $('run').disabled")
    js("""loadPreset('beam');setOption('resolution',16);setOption('iterations',10)
      setOption('goal','volume');setOption('fraction',40);setOption('buildAxis','+X')
      setOption('layerTensionMPa',18);setOption('layerShearMPa',12)
      setOption('layerFilter','on');setOption('wall',.4);setOption('wallRule','robust')""")
    wait("config?.build.layerFilter && !$('run').disabled")
    js('(async()=>restoreStudy(loadStudyData(JSON.parse(await studyFile()))))()')
    assert js("config.build.robust && config.build.layerFilter && $('layerFilter').value==='on' && !$('layerFilter').disabled")
    js("$('run').click()")
    wait("!!result && !worker")
    assert js("result.build.projections.eroded.volume < result.volume && result.build.print.direction==='+X' && result.residual<1.05e-6")
    assert js("studyMeasures().layerChecks.every(a=>a.shearRatio*a.shearMPa>11.9999 && Math.abs(a.tensionRatio*a.tensionMPa-18)<1e-6)")
    js("setOption('buildAxis','Auto')")
    wait("!config?.build.layerFilter && $('layerFilter').disabled")
    js("""setOption('coarseStart','on');setOption('loadMode','separate');setOption('sweep',10);setOption('wallRule','prefer')
      loads=[...loads,{...loads[0],vector:[0,-20,0]}];refresh()
      """)
    js('(async()=>restoreStudy(loadStudyData(JSON.parse(await studyFile()))))()')
    assert js("config.coarseStart && config.sweep===10 && config.separate && model.forces.length===4")
    js("$('run').click()")
    wait("!!result && !worker")
    assert js("!result.coarse.steps && result.coarse.reason.includes('three cells')")
    js("setOption('resolution',24)")
    wait("config?.resolution===24 && !$('run').disabled")
    js("$('run').click()")
    wait("!!result && !worker")
    assert js("result.coarse.steps===5"), js("result.coarse")
    js("$('report').click()")
    assert js("['F1 10° toward','F1 10° away','all 4 cases','Stress across printed layers'].every(t=>$('contents').textContent.includes(t))")
    print("Grid budget, layer support, saved settings and worker solve passed")

main(run)
