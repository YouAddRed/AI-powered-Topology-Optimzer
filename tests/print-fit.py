"""Measure exported meshes and Bambu Studio paths. No printer or network required."""
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile, ZIP_DEFLATED
from math import cos, sin, radians, hypot
import argparse, csv, io, json, os, struct, subprocess, tempfile


def triangles(file):
    if file.suffix=='.stl':
        data=file.read_bytes()
        assert len(data)==84+50*struct.unpack_from('<I',data,80)[0]
        return [(v[:3],v[3:6],v[6:]) for v in struct.iter_unpack('<12x9f2x',data[84:])]
    with ZipFile(file) as archive:
        root=ET.fromstring(archive.read('3D/3dmodel.model'))
    item,=root.findall('.//{*}item')
    assert root.get('unit')=='millimeter' and item.get('transform') is None
    vertices=[tuple(float(v.get(k)) for k in 'xyz') for v in root.findall('.//{*}vertex')]
    return [tuple(vertices[int(t.get(k))] for k in ('v1','v2','v3'))
            for t in root.findall('.//{*}triangle')]


def through_radius(mesh):
    # Project *all* triangles onto XY. A web at any height covering the
    # bore axis closes it. Otherwise find the nearest projected edge.
    radius=float('inf')
    for face in mesh:
        cross=[]
        for a,b in zip(face,face[1:]+face[:1]):
            x,y=a[0]-32,a[1]-32
            u,v=b[0]-a[0],b[1]-a[1]
            cross.append(x*v-y*u)
            t=max(0,min(1,-(x*u+y*v)/(u*u+v*v))) if u or v else 0
            radius=min(radius,hypot(x+t*u,y+t*v))
        if min(cross)>0 or max(cross)<0:
            return 0
    return radius


def section(mesh,z):
    for face in mesh:
        points=[]
        for a,b in zip(face,face[1:]+face[:1]):
            if (a[2]>z)!=(b[2]>z):
                t=(z-a[2])/(b[2]-a[2])
                points.append((a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])))
        if len(points)==2:
            yield tuple(points)


def hit(edges,x,y,dx,dy):
    distances=[]
    for (ax,ay),(bx,by) in edges:
        u,v=bx-ax,by-ay
        det=dx*v-dy*u
        if abs(det)<1e-12:
            continue
        s=((ax-x)*dy-(ay-y)*dx)/det
        t=((ax-x)*v-(ay-y)*u)/det
        if -1e-9<=s<=1+1e-9 and t>=0:
            distances.append(t)
    return min(distances)


heights=[2.13,7.93,13.9]


def measure(file,datum=True):
    mesh=triangles(file)
    radius=through_radius(mesh)
    data={'closed':radius<1e-6,'throughDiameter':2*radius,'pinRadialClearance':radius-21.5}
    bore,plane,seat=[],[],[]
    for z in heights:
        edges=list(section(mesh,z))
        for a in range(0,180,5):
            x,y=cos(radians(a)),sin(radians(a))
            bore.append(hit(edges,32,32,x,y)+hit(edges,32,32,-x,-y))
        if datum:
            for y in [10,32,54]:
                plane.append(hit(edges,-1,y,1,0)-1)
        for a in range(-60,61,5):
            seat.append(hit(edges,96,32,-cos(radians(a)),sin(radians(a))))
    return {**data,'boreDiameter':bore,'planeX':plane,'seatRadius':seat}


def compare_fit(folder,suffix=''):
    assert through_radius([((31,31,2),(33,31,2),(32,34,2))])==0
    source=measure(folder/'source.stl')
    assert abs(source['throughDiameter']-44*cos(radians(180/96)))<.00001
    results={}
    for name in ['source','36.stl','36.3mf','60.stl','60.3mf']:
        values=source if name=='source' else measure(folder/name.replace('.',suffix+'.'))
        row={}
        for k,v in values.items():
            if isinstance(v,list):
                peak,index=max((abs(a-b),i) for i,(a,b) in enumerate(zip(v,source[k])))
                probes={'boreDiameter':range(0,180,5),'planeX':[10,32,54],'seatRadius':range(-60,61,5)}[k]
                z,probe=divmod(index,len(probes))
                row[k]={'min':min(v),'max':max(v),'maxChange':peak,'z':heights[z],'probe':probes[probe]}
            else:
                row[k]=v
        results[name]=row
    metrics=['throughDiameter','pinRadialClearance','boreDiameter','seatRadius','planeX']
    deltas={key:max(abs(row[key]-source[key]) if isinstance(row[key],float)
                    else row[key]['maxChange'] for row in results.values()) for key in metrics}
    return dict(measures=results,maxDeltaMM=deltas,worstMM=max(deltas.values()),
                closed=[k for k,row in results.items() if row['closed']])


exe=Path(os.environ.get('BAMBU_STUDIO','C:/Program Files/Bambu Studio/bambu-studio.exe'))
template=exe.parent/'resources/calib/pressure_advance/auto_pa_line_single.3mf'
profile='Metadata/project_settings.config'

def slice_part(file,work,triangles):
    def run(*args):
        (work/'result.json').unlink(missing_ok=True)
        subprocess.run([exe,*args],cwd=work,check=True,timeout=240,stdout=subprocess.DEVNULL,
            creationflags=subprocess.CREATE_NO_WINDOW if os.name=='nt' else 0)
        result=json.loads((work/'result.json').read_text())
        assert result['return_code']==0, result['error_string']
        return result

    target=work/'part.3mf'
    run('--info','--export-3mf',target,file)
    configured=work/'configured.3mf'
    with ZipFile(template) as settings,ZipFile(target) as part,ZipFile(configured,'w',ZIP_DEFLATED) as out:
        stats,=ET.fromstring(part.read('Metadata/model_settings.config')).findall('.//mesh_stat')
        assert all(int(stats.get(k))==0 for k in ('edges_fixed','degenerate_facets','facets_removed',
                                                   'facets_reversed','backwards_edges'))
        for name in part.namelist():
            out.writestr(name,settings.read(name) if name==profile else part.read(name))
    sliced=work/'slice.3mf'
    job=run('--arrange','1','--slice','0','--export-3mf',sliced,configured)
    plate,=job['sliced_plates']
    assert len(plate['objects'])==1 and plate['triangle_count']==triangles
    assert not plate['warning_message'],plate['warning_message']
    with ZipFile(sliced) as archive:
        return archive.read('Metadata/plate_1.gcode').decode()


# Bambu A1 profile, absolute XY, relative E. Keep only material moves on
# layers clear of the base and top. Store arcs with the original I/J.
layers=range(6,14)

def extrusion(gcode):
    relative=absolute=False
    x=y=layer=None
    segments={n:[] for n in layers}
    count=None
    for line in gcode.splitlines():
        if line.startswith('; total layer number:'):
            count=int(line.split(':')[1])
        if line.startswith('; Z_HEIGHT:'):
            layer=round(float(line.split(':')[1])/.2)
            x=y=None
        if line.startswith(';====================='):
            layer=None
        parts=line.split(';')[0].split()
        if not parts:
            continue
        op=parts[0]
        if op in ('M82','M83'):
            relative=op=='M83'
        if op in ('G90','G91'):
            absolute=op=='G90'
        if layer not in layers or op not in ('G0','G1','G2','G3'):
            continue
        args={p[0]:float(p[1:]) for p in parts[1:] if p[0] in 'XYIJE'}
        if 'X' not in args and 'Y' not in args:
            continue
        a,b=x,y
        x,y=args.get('X',x),args.get('Y',y)
        if args.get('E',0)>0 and (x,y)!=(a,b):
            assert absolute and relative and None not in (a,b,x,y)
            arc=[args['I'],args['J']] if op in ('G2','G3') else []
            segments[layer].append([op,a,b,x,y,args['E'],*arc])
    assert count is not None and count>=4
    return count,list(segments.values())


def missing(intervals):
    # Union the projections. Exclude 0.5 mm at each end to allow for turns.
    end=-2.5
    gap=0
    for start,stop in sorted(intervals):
        gap+=max(0,min(2.5,start)-end)
        end=max(end,stop)
        if end>=2.5:
            break
    return gap+max(0,2.5-end)


def coverage(rib,stl,paths):
    angle=rib['angle']
    c,s=cos(angle),sin(angle)
    def project(x,y):
        return x*c+y*s
    def interval(segment):
        op,x,y,u,v,e,*arc=segment
        # Reject arcs that turn back in their axial projection.
        if arc:
            i,j=arc
            p,q=x+i-u,y+j-v
            assert i*p+j*q>0 and (j*c-i*s)*(q*c-p*s)>0
            assert (i*q-j*p>0)==(op=='G3')
        assert all(abs((a-128)*s-(b-128)*c)<.4 for a,b in [(x,y),(u,v)])
        return sorted([project(x-128,y-128),project(u-128,v-128)])
    mesh=triangles(stl)
    mesh_gaps,path_gaps,losses=[],[],[]
    assert len(paths)==len(layers)
    for layer,moves in zip(layers,paths):
        edges=section(mesh,layer*.2-.1)
        intervals=[sorted(project(x-4.5,y-1.875) for x,y in edge) for edge in edges]
        projected=[interval(move) for move in moves]
        mesh_gaps.append(round(missing(intervals),5))
        path_gaps.append(round(missing(projected),5))
        # Exclude gaps present before slicing from the length lost to slicing.
        losses.append(round(missing(projected)-missing(intervals+projected),5))
    lost=max(losses)>.01
    return dict(meshGapMM=max(mesh_gaps),pathGapMM=max(path_gaps),slicerLossMM=max(losses),
                lost=lost,missedTargets=[k for k,v in rib['checks'].items() if lost and v['pass']])


here=Path(__file__).resolve().parent


def record(folder,ribs):
    with ZipFile(template) as settings:
        options=json.loads(settings.read(profile))
    keys=['printer_settings_id','layer_height','nozzle_diameter','outer_wall_line_width',
          'wall_generator','wall_loops','min_feature_size','min_bead_width','printable_area']
    assert options['layer_height']==options['initial_layer_print_height']=='0.2'
    assert options['outer_wall_line_width']=='0.42' and options['enable_support']=='0'
    data=dict(profile={key:options[key] for key in keys},layers=list(layers),coupons={})
    for rib in ribs:
        name=rib['name']
        print('Slicing',name,flush=True)
        work=folder/name
        work.mkdir()
        gcode=slice_part(folder/(name+'.stl'),work,rib['triangles'])
        data['version']=next(s[2:] for s in gcode.splitlines() if s.startswith('; BambuStudio '))
        count,paths=extrusion(gcode)
        assert count<min(layers) or any(paths),'No extrusion commands recognized'
        data['coupons'][name]=dict(layerCount=count,paths=paths)
    return data


def coupon_kit(path,folder,ribs):
    rows=io.StringIO()
    sheet=csv.writer(rows)
    sheet.writerow(['File','Root mm','Tip mm','Mesh gap mm','Reference path gap mm',
                    'Printer','Nozzle mm','Filament','Line width mm','Layer mm',
                    'Actual gap mm','Measured width mm','Notes'])
    with ZipFile(path,'w',ZIP_DEFLATED) as out:
        for r in ribs:
            name=r['name']+'.stl'
            out.write(folder/name,name)
            sheet.writerow([name,r['width'],r['tip'],round(r['meshGapMM'],4),
                            round(r['pathGapMM'],4)]+['']*8)
        out.writestr('measurements.csv',rows.getvalue())
        out.writestr('README.txt','''Forma thin rib coupons

Each file holds one 9 x 3.75 x 3 mm coupon. Keep the scale at 100%.
The last number in its name is the grid resolution, either 36 or 60.
Keep the two sets separate so the measurements stay with the right file.

The reference used a Bambu A1, 0.4 mm nozzle, 0.42 mm outer line,
0.2 mm layers, Arachne and two walls. Check each slice for missing ribs.
Use your printer's own profile. The archive contains geometry only.

For each coupon, fill in your settings in measurements.csv. Inspect the
middle 5 mm along the rib, ignoring the last 0.5 mm at either end.
Record the longest missing length in that window (5 mm for a missing rib,
0 for continuous). Measure width at the midpoint if possible. Leave
unknown values blank. Note any lift, merged lines or incomplete layers.

The two reference columns describe the mesh and the extrusion centerline.
No measurements from physical parts have been filled in.
''')


def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--replay',action='store_true',help='Check the saved paths without Bambu Studio')
    cli.add_argument('--kit',type=Path,help='Write the ten STLs and a blank measurement sheet to a ZIP')
    args=cli.parse_args()
    pathfile=here/'PRINT-PATHS.json'
    report=here/'PRINT-FIT.json'
    with tempfile.TemporaryDirectory(dir=here) as tmp:
        folder=Path(tmp)
        subprocess.run(['node',here/'print-fit.cjs',folder],check=True)
        ribs=json.loads((folder/'ribs.json').read_text())
        fit=compare_fit(folder)
        protected=compare_fit(folder,'-protected')
        assert not protected['closed'] and protected['worstMM']<.2,protected['maxDeltaMM']
        for grid in [36,60]:
            assert protected['measures'][f'{grid}.stl']==protected['measures'][f'{grid}.3mf']
        print('With curved walls, largest changes (mm)',protected['maxDeltaMM'])
        paths=json.loads(pathfile.read_text()) if args.replay else record(folder,ribs)
        assert paths['layers']==list(layers)
        for rib in ribs:
            name=rib['name']
            rib.update(coverage(rib,folder/(name+'.stl'),paths['coupons'][name]['paths']))
        result={'fit':fit,'ribs':ribs,'misses':{r['name']:r['missedTargets'] for r in ribs if r['missedTargets']}}
        if args.kit:
            coupon_kit(args.kit,folder,ribs)
    if args.replay:
        assert result==json.loads(report.read_text()),'Measured geometry or path coverage changed'
    else:
        pathfile.write_text(json.dumps(paths,separators=(',',':'))+'\n')
        report.write_text(json.dumps(result,indent=2)+'\n')
    print('Missed targets',result['misses'],'Closed',fit['closed'],'Largest change (mm)',fit['worstMM'])
    for grid in [36,60]:
        assert fit['measures'][f'{grid}.stl']==fit['measures'][f'{grid}.3mf']
    assert not fit['closed'] and fit['maxDeltaMM']['planeX']<1e-6
    assert all('0.42' not in r['missedTargets'] for r in ribs)
    assert all(not r['lost'] for r in ribs if r['tip']==.52)


if __name__=='__main__':
    main()
