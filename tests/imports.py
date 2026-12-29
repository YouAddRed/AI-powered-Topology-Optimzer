"""STL units, reversible face correction, oversize and invalid geometry handling."""
from pathlib import Path
from browser import main,ROOT
import struct, tempfile, time

def test(cdp,js):
    def wait(expr):
        end=time.monotonic()+12
        while not js(expr):
            if time.monotonic()>end: raise RuntimeError(expr+' '+str(js("[$('notice').textContent,$('repairNote').textContent]")))
            time.sleep(.04)
    cdp('Page.enable')
    cdp('Page.navigate',url=(ROOT/'Forma3D.html').as_uri())
    wait("document.getElementById('state')?.textContent==='Solved example'")
    doc=cdp('DOM.getDocument')['root']['nodeId']
    node=cdp('DOM.querySelector',nodeId=doc,selector='#file')['nodeId']
    src=(ROOT/'examples'/'Bore.stl').read_bytes()
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as root:
        def send(name,data):
            path=Path(root,name+'.stl')
            if data: path.write_bytes(data)
            else:
                with path.open('wb') as out: out.truncate(41*1024*1024)
            cdp('DOM.setFileInputFiles',nodeId=node,files=[str(path)])
        send('huge',None)
        wait("$('notice').textContent.includes('40 MB')")
        assert js('!!result')
        hole=bytearray(src[:-50])
        struct.pack_into('<I',hole,80,31)
        send('missing',hole)
        wait("$('repairDialog').open")
        assert js("$('orientFaces').hidden && $('repairNote').textContent.includes('Open') && repairView.mesh.marks.includes(4)")
        js("$('cancelRepair').click()")
        send('flipped',src[:96]+src[108:120]+src[96:108]+src[120:])
        wait("$('repairDialog').open && !$('orientFaces').hidden")
        assert js("$('repairNote').textContent.includes('1 affected')")
        js("$('orientFaces').click()")
        wait("model?.total===7168 && config?.stlUnits==='mm'")
        assert js("imported.p[0]===0 || imported.p[0]===160")
        inch=bytearray(src)
        pair=bytearray(src+src[84:])
        struct.pack_into('<I',pair,80,64)
        for i in range(32):
            for j in range(9):
                index=96+50*i+4*j
                value=struct.unpack_from('<f',src,index)[0]
                struct.pack_into('<f',inch,index,value/25.4)
                if j%3==0:struct.pack_into('<f',pair,1600+index,240+value)
        send('inch',inch)
        wait("config?.dimensions[0]<7 && $('title').textContent==='inch.stl'")
        js("""function units(v){$('stlUnits').value=v;$('stlUnits').dispatchEvent(new Event('input',{bubbles:true}))}
            units('in')""")
        wait("config.stlUnits==='in' && model?.total===7168")
        assert js("Math.abs(+$('x').value-160)<.0001 && Math.abs(imported.dims[2]-80)<.0001")
        js("units('mm')")
        wait("config?.stlUnits==='mm' && config.dimensions[0]<7")
        send('two',pair)
        wait("$('notice').textContent.includes('separate solids')")
        assert js("$('run').disabled && !$('repairDialog').open")
    print('Oversize, open mesh, flipped face repair, through-hole, inch scaling and separate bodies passed',flush=True)

if __name__=='__main__':main(test)
