"""Build the actual AETHERION d20 body from the runtime geometric authority.
Only new objects in the background scene are created; no deletion operators.
"""
import bpy, json, os
from mathutils import Vector
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
with open(os.path.join(root, 'art/dice-manifest.json')) as f:
    data = json.load(f)
vertices = [(v[0], -v[2], v[1]) for v in data['vertices']]
mesh = bpy.data.meshes.new('Aetherion_D20_exact20')
mesh.from_pydata(vertices, [], [f['ids'] for f in data['faces']]); mesh.update()
obj = bpy.data.objects.new('AETHERION_D20_BlenderBody', mesh)
bpy.context.scene.collection.objects.link(obj)
uv = mesh.uv_layers.new(name='EngravingAtlas')
for i, polygon in enumerate(mesh.polygons):
    x, y = i % 5, i // 5
    coords = [((x+.5)/5,1-y/4),(x/5,1-(y+1)/4),((x+1)/5,1-(y+1)/4)]
    for loop_index, coord in zip(polygon.loop_indices,coords): uv.data[loop_index].uv = (coord[0], 1-coord[1]) # glTF exporter flips V; preserve the runtime CanvasTexture atlas basis
    polygon.use_smooth = False
obsidian = bpy.data.materials.new('Obsidian_Polished'); obsidian.diffuse_color=(.028,.055,.08,1);obsidian.use_nodes=True
p=obsidian.node_tree.nodes.get('Principled BSDF');p.inputs['Base Color'].default_value=(.028,.055,.08,1);p.inputs['Metallic'].default_value=.62;p.inputs['Roughness'].default_value=.36
mesh.materials.append(obsidian)
obj['source']='Blender authored exact d20 from dice-manifest.json'
obj['face_values']=[f['value'] for f in data['faces']]
obj['inradius']=data['inradius'];obj['radius']=data['radius']
# Exact solid is deliberately preserved: generated-looking rounding must never add faces/numerals.
for existing in bpy.context.selected_objects: existing.select_set(False)
obj.select_set(True);bpy.context.view_layer.objects.active=obj
out=os.path.join(root,'web/assets/dice-body.glb')
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(root,'art/dice-body.blend'),copy=True)
bpy.ops.export_scene.gltf(filepath=out,export_format='GLB',use_selection=True,export_yup=True,export_extras=True,export_animations=False)
print(json.dumps({'asset':out,'vertices':len(mesh.vertices),'faces':len(mesh.polygons),'radius':data['radius'],'values':[f['value'] for f in data['faces']],'bytes':os.path.getsize(out)}))
