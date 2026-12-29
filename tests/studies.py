"""Restore edited runs in memory, then reopen imported geometry offline from a saved study."""
from pathlib import Path
import base64,json,tempfile,time,struct
from browser import main,ROOT

def studies(cdp,js):
    def wait(expr,limit=22):
        end=time.monotonic()+limit
        while not js(expr):
            if time.monotonic()>end:
                raise RuntimeError(expr+' '+str(js("[$('notice').textContent,$('studyNote').textContent,$('state').textContent]")))
            time.sleep(.05)
    def upload(id,path):
        doc=cdp('DOM.getDocument')['root']['nodeId']
        node=cdp('DOM.querySelector',nodeId=doc,selector='#'+id)['nodeId']
        cdp('DOM.setFileInputFiles',nodeId=node,files=[str(path)])
    def download(name):
        for _ in range(100):
            files=list(Path(out).glob(name))
            if files:return files[0]
            time.sleep(.06)
        raise RuntimeError('No download '+name)
    cdp('Page.enable')
    cdp('Emulation.setEmulatedMedia',features=[dict(name='prefers-reduced-motion',value='reduce')])
    cdp('Page.navigate',url=(ROOT/'Forma3D.html').as_uri())
    wait("document.getElementById('state')?.textContent==='Solved example'")
    js("""function change(id,value){$(id).value=value; $(id).dispatchEvent(new Event('input',{bubbles:true}))}
      const beam=result; change('resolution',32)""")
    wait("model?.nx===32 && !result")
    js("$('studies').click(); $('recentRuns').firstChild.click()")
    assert js("result===beam && model.nx===48 && !$('export').disabled && result.originalFields.stress.length===model.total")
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as out:
        cdp('Browser.setDownloadBehavior',behavior='allow',downloadPath=out)
        upload('file',ROOT/'examples'/'Bore.stl')
        wait("model?.total===7168")
        js("""change('resolution',16);change('iterations',9);change('patch',12);
          change('element','incompatible');change('goal','volume');change('fraction',40);
          change('wallMode','lines');change('filamentDensity',1.2);change('lineWidth',.6);
          change('ribMode','auto');change('ribSpace','expand');change('material','Polymer')""")
        wait("model?.total===896 && !$('run').disabled")
        js("""selectTool('support');view.place({face:'-X',cell:[0,3,4]});selectTool('load');
          view.place({face:'+X',cell:[15,3,4]});selectTool(null);
          regions=[{kind:'solid',min:[10,20,30],max:[20,40,50]}];refresh();$('run').click()""")
        wait("!worker")
        assert js("!!result && !model.issue"),js("$('notice').textContent")
        js("const saved=structuredClone(config), solved=result;$('studies').click();$('saveStudy').click()")
        study=download('*study.json')
        data=json.loads(study.read_text())
        assert data['coordinates64'] and data['config']['loads'][0]['anchorMM']==[160,35,45]
        cdp('Emulation.setDeviceMetricsOverride',width=320,height=740,deviceScaleFactor=1,mobile=False)
        js("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))")
        assert js("$('studyDialog').scrollWidth<=$('studyDialog').clientWidth")
        Path(tempfile.gettempdir(),'FormaTests','studies.png').write_bytes(base64.b64decode(cdp('Page.captureScreenshot',format='png')['data']))
        js("$('closeStudies').click();$('report').click();$('json').click();$('close').click()")
        report=download('Forma-custom-'+js("result.curve[0]")+'*.json')
        assert 'coordinates64' not in json.loads(report.read_text())
        js("change('preset','bridge')")
        wait("!result && !model.issue")
        js("$('studies').click();$('recentRuns').firstChild.click()")
        assert js("result===solved && JSON.stringify(config)===JSON.stringify(saved)"),js('config')
        js("$('studies').click()")
        upload('studyFile',report)
        wait("!$('studyDialog').open")
        assert js("!result && JSON.stringify(config)===JSON.stringify(saved)")
        cdp('Page.reload')
        wait("document.getElementById('state')?.textContent==='Solved example'")
        js("$('studies').click()")
        upload('studyFile',report)
        wait("$('studyNote').textContent.includes('original STL')")
        assert js("!!result && model.nx===48")
        js("$('closeStudies').click()")
        # Move the bore wall without changing the filename, bounds, triangle count or sampled cells.
        alternate=Path(out,'Bore.stl')
        data2=bytearray((ROOT/'examples'/'Bore.stl').read_bytes())
        for i in range(struct.unpack_from('<I',data2,80)[0]):
            for j in range(3):
                pos=96+i*50+12*j
                if struct.unpack_from('<f',data2,pos)[0]==60:
                    struct.pack_into('<f',data2,pos,59)
        alternate.write_bytes(data2)
        upload('file',alternate)
        wait("$('preset').value==='custom' && !!model")
        js("const different=model;$('studies').click()")
        upload('studyFile',report)
        wait("!$('studyDialog').open || $('studyNote').textContent.includes('different geometry')")
        assert js("$('studyDialog').open && model===different"),'Wrong STL accepted'
        upload('studyFile',study)
        wait("!$('studyDialog').open")
        assert js("!result && !model.issue && model.total===896 && model.reserved.solid===4")
        assert js('config')==data['config']
        data['config']['loads'][0]['cell'][0]=400
        bad=Path(out,'broken.json')
        bad.write_text(json.dumps(data))
        js("const restored=model; $('studies').click()")
        upload('studyFile',bad)
        wait("$('studyNote').textContent.includes('picked point')")
        assert js("model===restored && !$('run').disabled")
        js("$('closeStudies').click(); $('run').click()")
        wait('!worker')
        assert js("!!result")
        assert abs(js("result.movement")-json.loads(report.read_text())['movement'])<1e-11
        print('In-memory maps, JSON report, independent reload, contact anchors, print profile, blocked bad study and deterministic solve passed',flush=True)

if __name__=='__main__':main(studies)
