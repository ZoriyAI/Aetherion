"""Retained material study of an existing Keeper master; never a volume repair.

blender -b SOURCE.blend --python-exit-code 1 --python art/keeper-pbr-candidate.py -- \
  --out-dir /tmp/new-keeper-study

The source mesh, UVs, shape keys and projected artwork remain unchanged. This
study explicitly retains the relief/anatomy limitations of the selected source.
"""
import argparse
import hashlib
import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector


def fingerprint(objects):
    """Hash source positions, topology, UVs and every shape-key coordinate."""
    import struct
    digest = hashlib.sha256()
    for obj in sorted(objects, key=lambda item: item.name):
        digest.update(obj.name.encode())
        for vertex in obj.data.vertices:
            digest.update(struct.pack('<3f', *vertex.co))
        for poly in obj.data.polygons:
            digest.update(struct.pack('<I', len(poly.vertices)))
            digest.update(struct.pack('<' + 'I' * len(poly.vertices), *poly.vertices))
        for layer in obj.data.uv_layers:
            for uv in layer.data:
                digest.update(struct.pack('<2f', *uv.uv))
        if obj.data.shape_keys:
            for key in obj.data.shape_keys.key_blocks:
                digest.update(key.name.encode())
                for vertex in key.data:
                    digest.update(struct.pack('<3f', *vertex.co))
    return digest.hexdigest()


def area(scene, name, location, energy, color, size, target):
    data = bpy.data.lights.new(name, type='AREA')
    data.energy, data.color, data.size = energy, color, size
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = (target - obj.location).to_track_quat('-Z', 'Y').to_euler()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out-dir', required=True, type=Path)
    parser.add_argument('--render-size', default=384, type=int)
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:])
    out = args.out_dir.resolve()
    if out.exists():
        raise FileExistsError('Choose a fresh output directory; studies are retained')
    if not 128 <= args.render_size <= 1024:
        raise ValueError('render-size must be between128 and1024')
    source = Path(bpy.data.filepath).resolve()
    if not source.is_file():
        raise ValueError('Open an existing saved Keeper source first')
    scene = bpy.context.scene
    meshes = [obj for obj in scene.objects if obj.type == 'MESH']
    face = scene.objects.get('FaceMesh')
    if face is None or not face.data.shape_keys:
        raise ValueError('Existing FaceMesh with authored shape keys required')
    before = fingerprint(meshes)
    for obj in meshes:
        if obj.data.shape_keys:
            for key in obj.data.shape_keys.key_blocks:
                if abs(key.value) > 1e-8:
                    raise ValueError(f'Non-neutral source: {obj.name}/{key.name}')
    out.mkdir(parents=True)
    edits = []
    materials = {slot.material for obj in meshes for slot in obj.material_slots if slot.material}
    for material in materials:
        if not material.use_nodes:
            continue
        for node in list(material.node_tree.nodes):
            if node.type != 'BSDF_PRINCIPLED':
                continue
            # A zero-strength linked emission texture still serializes into glTF.
            # Retain the original shader nodes for inspection, and connect a fresh
            # non-emissive surface instead of leaving that misleading texture slot.
            shader = material.node_tree.nodes.new('ShaderNodeBsdfPrincipled')
            shader.label = 'Retained PBR study; original nodes preserved'
            for name in ('Base Color', 'Alpha'):
                shader.inputs[name].default_value = node.inputs[name].default_value
                if node.inputs[name].is_linked:
                    material.node_tree.links.new(node.inputs[name].links[0].from_socket, shader.inputs[name])
            shader.inputs['Emission Strength'].default_value = 0
            shader.inputs['Emission Color'].default_value = (0, 0, 0, 1)
            shader.inputs['Roughness'].default_value = .56
            shader.inputs['Metallic'].default_value = 0
            for output in material.node_tree.nodes:
                if output.type == 'OUTPUT_MATERIAL' and output.is_active_output:
                    material.node_tree.links.new(shader.outputs['BSDF'], output.inputs['Surface'])
            edits.append({'material': material.name,
                          'previous_emission_strength': node.inputs['Emission Strength'].default_value})
    bpy.ops.object.select_all(action='DESELECT')
    for obj in meshes:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = face
    glb = out / 'keeper-pbr-study.glb'
    result = bpy.ops.export_scene.gltf(filepath=str(glb), export_format='GLB',
        use_selection=True, use_active_scene=True, export_morph=True, export_animations=False)
    if result != {'FINISHED'} or not glb.is_file():
        raise RuntimeError(f'GLB export failed: {result}')
    after = fingerprint(meshes)
    if before != after:
        raise RuntimeError('Source geometry, UVs or morph coordinates changed')
    target = Vector((0, 0, .055))
    area(scene, 'Study_WarmKey', (-3, -4, 4), 600, (1, .76, .53), 4, target)
    area(scene, 'Study_CoolFill', (3, -2, 1.5), 240, (.46, .66, 1), 4, target)
    area(scene, 'Study_MoonRim', (1, 2, 3), 850, (.48, .68, 1), 3, target)
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 12
    scene.render.threads_mode = 'FIXED'
    scene.render.threads = 8
    scene.render.resolution_x = args.render_size
    scene.render.resolution_y = args.render_size * 4 // 3
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.view_settings.view_transform = 'Standard'
    camera_data = bpy.data.cameras.new('Study_Camera')
    camera = bpy.data.objects.new('Study_Camera', camera_data)
    scene.collection.objects.link(camera)
    camera_data.type, camera_data.ortho_scale = 'ORTHO', 3.25
    scene.camera = camera
    camera.location = (0, -6, target.z)
    camera.rotation_euler = (target - camera.location).to_track_quat('-Z', 'Y').to_euler()
    bpy.ops.wm.save_as_mainfile(filepath=str(out / 'keeper-pbr-study.blend'))
    views = [('front', 0, 0), ('three-quarter', 45, 0), ('profile', 90, 0), ('jaw-open', 0, .7)]
    for label, angle, jaw in views:
        radians = math.radians(angle)
        camera.location = (6 * math.sin(radians), -6 * math.cos(radians), target.z)
        camera.rotation_euler = (target - camera.location).to_track_quat('-Z', 'Y').to_euler()
        face.data.shape_keys.key_blocks['jawOpen'].value = jaw
        scene.render.filepath = str(out / (label + '.png'))
        bpy.ops.render.render(write_still=True)
    face.data.shape_keys.key_blocks['jawOpen'].value = 0
    report = {'status': 'HOLD_material_study_only', 'blender': bpy.app.version_string,
        'source': str(source), 'source_sha256': hashlib.sha256(source.read_bytes()).hexdigest(),
        'geometry_uv_morph_sha256_before': before, 'geometry_uv_morph_sha256_after': after,
        'material_edits': edits, 'morphs': [key.name for key in face.data.shape_keys.key_blocks][1:],
        'outputs': [str(glb)] + [str(out / (label + '.png')) for label, _, _ in views],
        'limitations': ['Projected portrait retains baked lighting and hair; this is not clean skin albedo.',
            'No new anatomy, volume, morph channels, normal or roughness maps were fabricated.',
            'Original relief limitations remain; real sculpt and owner visual acceptance required.',
            'Native source renders do not prove browser/device/runtime acceptance.']}
    (out / 'study.json').write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps({'operation': 'keeper_pbr_study', 'status': report['status'], 'directory': str(out)}))


if __name__ == '__main__':
    main()
