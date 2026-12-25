"""Check the actual STL files with Blender's independent importer and mesh tools."""
import sys, json
from pathlib import Path
import bpy, bmesh
from mathutils.bvhtree import BVHTree

def check(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.wm.stl_import(filepath=str(path),use_mesh_validate=False)
    bm=bmesh.new()
    bm.from_mesh(bpy.context.object.data)
    stats=json.loads(path.with_suffix('.json').read_text())
    assert len(bm.faces)==stats['triangles']
    assert all(e.is_manifold and e.is_contiguous for e in bm.edges)
    assert all(v.is_manifold for v in bm.verts)
    assert all(f.calc_area()>0 for f in bm.faces)
    volume=bm.calc_volume(signed=True)
    assert abs(volume-stats['volume'])/volume<1e-5
    bm.faces.ensure_lookup_table()
    tree=BVHTree.FromBMesh(bm)
    collisions=[(i,j) for i,j in tree.overlap(tree)
                if i<j and set(bm.faces[i].verts).isdisjoint(bm.faces[j].verts)]
    print(path.name, len(bm.faces),'faces, volume',volume,'mm^3, non-adjacent intersections',len(collisions))
    assert not collisions
    bm.free()

paths=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
for path in paths or sorted((Path(__file__).resolve().parents[1]/'examples').glob('*.stl')):
    check(Path(path).resolve())
