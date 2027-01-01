"""Check the offline intersection worker and unpack both the STL and the unit-bearing 3MF."""
import base64, json, os, struct, tempfile, time, zipfile
from pathlib import Path
from xml.etree import ElementTree as ET
from browser import main, ROOT

os.environ.setdefault("TEST_TIMEOUT","150")

def verify_archive(path,stl,*,curved=False):
    with zipfile.ZipFile(path) as archive:
        assert archive.testzip() is None
        assert set(archive.namelist())=={'[Content_Types].xml','_rels/.rels','3D/3dmodel.model'}
        assert ET.fromstring(archive.read('_rels/.rels'))[0].attrib['Target']=='/3D/3dmodel.model'
        root=ET.fromstring(archive.read('3D/3dmodel.model'))
    assert root.attrib['unit']=='millimeter'
    ns={'m':'http://schemas.microsoft.com/3dmanufacturing/core/2015/02'}
    vertices=root.findall('.//m:vertex',ns)
    triangles=root.findall('.//m:triangle',ns)
    assert len(root.findall('m:build/m:item',ns))==1
    assert len(triangles)==struct.unpack_from('<I',stl,80)[0]
    coords=[tuple(float(v.attrib[k]) for k in 'xyz') for v in vertices]
    for i,t in enumerate(triangles):
        pts=[coords[int(t.attrib[k])] for k in ['v1','v2','v3']]
        assert tuple(v for p in pts for v in p)==struct.unpack_from('<9f',stl,96+50*i)
        if not curved:
            assert not any(58<x<102 and 18<y<62 for x,y,z in pts)
    return len(triangles)

def test(cdp,js):
    def wait(expr,timeout=40):
        end=time.monotonic()+timeout
        while not js(expr):
            if time.monotonic()>end: raise RuntimeError(expr+' '+str(js("[$('notice').textContent,$('exportStatus').textContent]")))
            time.sleep(.08)
    def file(ext):
        for _ in range(140):
            path=next(Path(out).glob('*.'+ext),None)
            if path: return path
            time.sleep(.05)
        raise RuntimeError('No '+ext+' download')
    cdp('Page.enable')
    cdp('Emulation.setEmulatedMedia',features=[dict(name='prefers-reduced-motion',value='reduce')])
    cdp('Page.navigate',url=(ROOT/'Forma3D.html').as_uri())
    wait("document.getElementById('state')?.textContent==='Solved example'")
    cdp('Network.enable')
    cdp('Network.emulateNetworkConditions',offline=True,latency=0,downloadThroughput=0,uploadThroughput=0)
    doc=cdp('DOM.getDocument')['root']['nodeId']
    node=cdp('DOM.querySelector',nodeId=doc,selector='#file')['nodeId']
    data=bytearray((ROOT/'examples'/'Bore.stl').read_bytes())
    for i in range(struct.unpack_from('<I',data,80)[0]):
        for j in range(3):
            pos=96+i*50+12*j
            x,y=struct.unpack_from('<ff',data,pos)
            if x in (60,100) and y in (20,60):
                struct.pack_into('<ff',data,pos,80+(x-80)*1.1,40+(y-40)*1.1)
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        source=Path(folder,'Wide opening.stl')
        source.write_bytes(data)
        cdp('DOM.setFileInputFiles',nodeId=node,files=[str(source)])
        wait("$('preset').value==='custom' && !!model")
    wait("$('preset').value==='custom' && !!model")
    js("""function change(id,value){$(id).value=value; $(id).dispatchEvent(new Event('input',{bubbles:true}))}
      change('resolution',16);change('iterations',10);change('goal','volume');change('fraction',40);change('patch',12);
      change('wallMode','lines');change('filamentDensity',1.25)""")
    wait("model?.total===896 && !$('run').disabled")
    js("$('run').click()")
    wait("!worker")
    assert js('!!result'),js("$('notice').textContent")
    js("const original=result.mesh; $('export').click();change('boundary','source')")
    wait("!$('saveDesign').disabled || $('exportStatus').textContent.includes('stopped')")
    status=js("$('exportStatus').textContent")
    print(status,flush=True)
    assert "Movement 0.00372 to 0.003819 mm" in status and "1.604 MPa" in status
    assert js("""const cutVolume=validateMesh(exportPreview.mesh).volume, removed=result.volume-cutVolume;
      $('exportStatus').textContent.includes(precision(removed)+' mm³ removed ('+precision(removed*.00125)+' g)') &&
      $('exportStatus').textContent.includes('Solid mass '+precision(cutVolume*.00125)+' g')""")
    assert js("!$('saveDesign').disabled && validateMesh(exportPreview.mesh).volume<result.volume-1")
    assert js("!$('saveDesign').disabled && exportPreview.mesh!==original && result.mesh===original")
    folder=Path(tempfile.gettempdir(),'FormaTests')
    folder.mkdir(exist_ok=True)
    (folder/'Trimmed.json').write_text(json.dumps(js("validateMesh(exportPreview.mesh)")))
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as out:
        cdp('Browser.setDownloadBehavior',behavior='allow',downloadPath=out)
        js("$('saveDesign').click()")
        stl=file('stl').read_bytes()
        (folder/'Trimmed.stl').write_bytes(stl)
        js("$('export').click();change('boundary','source');change('exportFormat','3mf')")
        wait("!$('saveDesign').disabled")
        assert js("$('exportStatus').textContent")==status
        cdp('Emulation.setDeviceMetricsOverride',width=320,height=738,deviceScaleFactor=1,mobile=False)
        js("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))")
        assert js("$('exportDialog').scrollWidth<=$('exportDialog').clientWidth")
        (folder/'export-small.png').write_bytes(base64.b64decode(cdp('Page.captureScreenshot',format='png')['data']))
        js("$('saveDesign').click()")
        archive=file('3mf')
        (folder/'Trimmed.3mf').write_bytes(archive.read_bytes())
        print('Identical triangles:',verify_archive(archive,stl),flush=True)
        assert js("result.mesh===original && !$('exportDialog').open")
    # Hold the same design fixed while testing an intermediate movement limit.
    js("config.goal='movement'; config.limit=.00375; $('export').click();change('boundary','source')")
    wait("$('exportStatus').textContent.includes('stopped') || !$('saveDesign').disabled")
    assert js("$('saveDesign').disabled && $('exportStatus').textContent.includes('exceeds')")
    js("change('boundary','solved')")
    wait("!$('saveDesign').disabled")
    assert js("exportPreview.mesh===original && !$('exportStatus').textContent.includes('removed')")
    # Shorten the source across the loaded end. Re-centering the mesh or moving
    # the load to the nearest surviving face would mask the missing contact.
    js("""config.goal='volume'
      imported.p=imported.p.map((v,i)=>i%3===0 && v===160 ? 145 : v)
      change('boundary','source')""")
    wait("$('exportStatus').textContent.includes('stopped') || !$('saveDesign').disabled")
    assert js("$('saveDesign').disabled && $('exportStatus').textContent.includes('lost a load or support')"),js("$('exportStatus').textContent")
if __name__=='__main__':main(test)
