"""Round-trip the exports from export.py in Bambu Studio without connecting to a printer."""
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile, ZIP_DEFLATED
import json, os, subprocess, tempfile

folder=Path(tempfile.gettempdir(),'FormaTests')
exe=Path(os.environ.get('BAMBU_STUDIO','C:/Program Files/Bambu Studio/bambu-studio.exe'))
template=exe.parent/'resources/calib/pressure_advance/auto_pa_line_single.3mf'
profile='Metadata/project_settings.config'
with tempfile.TemporaryDirectory() as work:
    def run(*args):
        subprocess.run([str(exe),*args],cwd=work,check=True,timeout=240,
            creationflags=subprocess.CREATE_NO_WINDOW if os.name=='nt' else 0)
        result=json.loads(Path(work,'result.json').read_text())
        assert result['return_code']==0, result['error_string']
        return result

    with ZipFile(folder/'Trimmed.3mf') as archive:
        model=ET.fromstring(archive.read('3D/3dmodel.model'))
        triangles=len(model.findall('.//{*}triangle'))
        vertices=model.findall('.//{*}vertex')
        def spans(vs):
            return [max(col)-min(col) for col in zip(*[[float(v.get(k)) for k in 'xyz'] for v in vs])]
        bounds=spans(vertices)
    for kind in ('stl','3mf'):
        target=Path(work,'roundtrip-'+kind+'.3mf')
        run('--info','--export-3mf',str(target),str(folder/('Trimmed.'+kind)))
        with ZipFile(target) as archive:
            stats=ET.fromstring(archive.read('Metadata/model_settings.config')).findall('.//mesh_stat')
            assert len(stats)==1 and int(stats[0].get('face_count'))==triangles
            assert all(int(stats[0].get(k))==0 for k in
                ('edges_fixed','degenerate_facets','facets_removed','facets_reversed','backwards_edges'))
            coords=ET.fromstring(archive.read('3D/Objects/object_1.model')).findall('.//{*}vertex')
            assert all(abs(a-b)<.001 for a,b in zip(spans(coords),bounds))
            print(kind,triangles,'triangles, zero reported repairs, bounds',spans(coords))

    configured=Path(work,'test.3mf')
    with ZipFile(template) as settings,ZipFile(target) as part,ZipFile(configured,'w',ZIP_DEFLATED) as out:
        options=json.loads(settings.read(profile))
        for name in part.namelist():
            out.writestr(name,settings.read(name) if name==profile else part.read(name))
    job=run('--arrange','1','--slice','0','--export-3mf',str(Path(work,'slice.3mf')),str(configured))
    plate,=job['sliced_plates']
    assert len(plate['objects'])==1 and plate['triangle_count']==triangles
    assert not plate['warning_message'],plate['warning_message']
    print(options['printer_settings_id'],job['sparse_infill_density'],'% infill,',job['wall_loops'],'walls, no slicing warnings.')
