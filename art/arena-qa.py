"""Independent retained GLB reimport; does not clear or remove source/default objects."""
import bpy,json
from pathlib import Path
from mathutils import Vector
root=Path(__file__).resolve().parents[1]
before=set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=str(root/'web/assets/arena-stone.glb'))
objects=[o for o in bpy.data.objects if o not in before]
meshes=[o for o in objects if o.type=='MESH']
points=[o.matrix_world@Vector(c)for o in meshes for c in o.bound_box]
report={'blender':bpy.app.version_string,'imported_meshes':len(meshes),'triangles':sum(len(o.data.loop_triangles)for o in meshes),'vertices':sum(len(o.data.vertices)for o in meshes),'uv_meshes':sum(bool(o.data.uv_layers)for o in meshes),'materials':sorted({m.name for o in meshes for m in o.data.materials}),'bounds_blender_z_up':{'min':[min(p[i]for p in points)for i in range(3)],'max':[max(p[i]for p in points)for i in range(3)]},'images':[{'name':im.name,'size':list(im.size)}for im in bpy.data.images if im.size[0]>=512]}
assert len(meshes)==7 and report['uv_meshes']==7
assert report['vertices']<60000
assert report['bounds_blender_z_up']['max'][2]>3
(root/'.local/alpha4/arena-build/reimport.json').write_text(json.dumps(report,indent=2)+'\n')
print('ARENA_REIMPORT '+json.dumps(report))
