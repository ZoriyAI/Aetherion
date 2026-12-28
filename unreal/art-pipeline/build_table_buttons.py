"""Build editable Blender button geometry and transparent Unreal UI textures.

Run in an isolated Blender process with --factory-startup --python-exit-code 1.
The generated images contain no text. Unreal supplies localized captions.
"""
from pathlib import Path
import math

import bpy
from mathutils import Vector


ROOT = Path(__file__).resolve().parents[1]
ART = ROOT / "Content" / "TableArt"
SOURCE = ROOT / "ArtSource"
ART.mkdir(parents=True, exist_ok=True)
SOURCE.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.samples = 24
scene.cycles.use_denoising = True
scene.render.threads_mode = "FIXED"
scene.render.threads = 8
scene.render.resolution_x = 768
scene.render.resolution_y = 192
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.render.film_transparent = True
scene.world = bpy.data.worlds.new("Table studio")
scene.world.color = (0.18, 0.18, 0.18)


def material(name, color, metallic, roughness):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1)
    mat.use_nodes = True
    mat.use_fake_user = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Roughness"].default_value = roughness
    return mat, shader


wood, wood_bsdf = material("Walnut | polished grain", (0.12, 0.047, 0.018), 0, 0.38)
nodes, links = wood.node_tree.nodes, wood.node_tree.links
coord = nodes.new("ShaderNodeTexCoord")
scale = nodes.new("ShaderNodeVectorMath")
scale.operation = "MULTIPLY"
scale.inputs[1].default_value = (1.5, 19.0, 5.0)
links.new(coord.outputs["Generated"], scale.inputs[0])
grain = nodes.new("ShaderNodeTexNoise")
grain.inputs["Scale"].default_value = 3.5
grain.inputs["Detail"].default_value = 4.0
grain.inputs["Roughness"].default_value = 0.67
links.new(scale.outputs["Vector"], grain.inputs["Vector"])
ramp = nodes.new("ShaderNodeValToRGB")
ramp.color_ramp.elements[0].position = 0.22
ramp.color_ramp.elements[0].color = (0.028, 0.008, 0.003, 1)
ramp.color_ramp.elements[1].position = 0.79
ramp.color_ramp.elements[1].color = (0.24, 0.085, 0.028, 1)
links.new(grain.outputs["Fac"], ramp.inputs["Fac"])
links.new(ramp.outputs["Color"], wood_bsdf.inputs["Base Color"])
bump = nodes.new("ShaderNodeBump")
bump.inputs["Strength"].default_value = 0.16
bump.inputs["Distance"].default_value = 0.012
links.new(grain.outputs["Fac"], bump.inputs["Height"])
links.new(bump.outputs["Normal"], wood_bsdf.inputs["Normal"])
brass, brass_bsdf = material("Patinated brass | frame", (0.62, 0.34, 0.11), 0.82, 0.29)
dark, _ = material("Dark bronze | inset", (0.10, 0.043, 0.014), 0.76, 0.37)


def outline(width, height, radius, steps=12):
    points = []
    for cx, cy, start in (
        (width / 2 - radius, height / 2 - radius, 0),
        (-width / 2 + radius, height / 2 - radius, 90),
        (-width / 2 + radius, -height / 2 + radius, 180),
        (width / 2 - radius, -height / 2 + radius, 270),
    ):
        for i in range(steps + 1):
            a = math.radians(start + 90 * i / steps)
            points.append((cx + radius * math.cos(a), cy + radius * math.sin(a)))
    return points


def mesh_object(name, vertices, faces, mat, bevel):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.validate()
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    edge = obj.modifiers.new("Machined edge", "BEVEL")
    edge.width = bevel
    edge.segments = 3
    normal = obj.modifiers.new("Face normals", "WEIGHTED_NORMAL")
    normal.keep_sharp = True
    return obj


def loop(points, z):
    return [(x, y, z) for x, y in points]


def slab(name, points, bottom, top, mat, bevel):
    n = len(points)
    faces = [tuple(reversed(range(n))), tuple(range(n, 2 * n))]
    faces += [(i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n)]
    return mesh_object(name, loop(points, bottom) + loop(points, top), faces, mat, bevel)


def rim(name, outer, inner, bottom, top, mat, bevel):
    n = len(outer)
    vertices = loop(outer, bottom) + loop(outer, top) + loop(inner, top) + loop(inner, bottom)
    faces = []
    for layer in range(4):
        for i in range(n):
            j = (i + 1) % n
            a, b = layer * n, ((layer + 1) % 4) * n
            faces.append((a + i, a + j, b + j, b + i))
    return mesh_object(name, vertices, faces, mat, bevel)


panel = slab("Walnut face", outline(4.66, 1.02, 0.18), 0.0, 0.105, wood, 0.025)
rim("Outer brass frame", outline(4.72, 1.08, 0.20), outline(4.48, 0.84, 0.12),
    0.07, 0.18, brass, 0.022)
rim("Recessed inner line", outline(4.45, 0.81, 0.11), outline(4.40, 0.76, 0.09),
    0.103, 0.12, dark, 0.008)

for x in (-2.04, 2.04):
    for y in (-0.23, 0.23):
        points = [(x + 0.038 * math.cos(i * math.tau / 32),
                   y + 0.038 * math.sin(i * math.tau / 32)) for i in range(32)]
        slab("Brass rivet", points, 0.105, 0.145, brass, 0.012)

camera_data = bpy.data.cameras.new("Orthographic UI")
camera_data.type = "ORTHO"
camera_data.ortho_scale = 5.0
camera = bpy.data.objects.new("Orthographic UI", camera_data)
scene.collection.objects.link(camera)
camera.location = (0, 0, 8)
camera.rotation_euler = (0, 0, 0)
scene.camera = camera


def area(name, position, color, energy, size):
    data = bpy.data.lights.new(name, "AREA")
    data.energy, data.color, data.shape, data.size = energy, color, "DISK", size
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    obj.location = position
    obj.rotation_euler = (Vector((0, 0, 0)) - obj.location).to_track_quat("-Z", "Y").to_euler()
    return obj


area("Warm key", (-2, 3, 5), (1.0, 0.78, 0.50), 700, 4)
area("Cool fill", (3, -1, 4), (0.65, 0.79, 1.0), 330, 3)
area("Rim", (0, -3, 4), (1.0, 0.86, 0.65), 220, 2)

states = {
    "Normal": (1.0, 1.0, 0.29),
    "Hover": (1.35, 1.25, 0.23),
    "Pressed": (0.68, 0.78, 0.36),
    "Disabled": (0.45, 0.55, 0.55),
}
scene["asset"] = "Aetherion Table UI button, editable geometry and procedural PBR"
scene["localization"] = "No baked text. Captions are supplied by Unreal UMG."
bpy.ops.wm.save_as_mainfile(filepath=str(SOURCE / "TableButtons.blend"))
base_colors = [tuple(e.color) for e in ramp.color_ramp.elements]
for name, (wood_gain, metal_gain, roughness) in states.items():
    for e, base in zip(ramp.color_ramp.elements, base_colors):
        e.color = (*(min(1, c * wood_gain) for c in base[:3]), 1)
    brass_bsdf.inputs["Base Color"].default_value = (
        min(1, 0.62 * metal_gain), min(1, 0.34 * metal_gain), min(1, 0.11 * metal_gain), 1)
    brass_bsdf.inputs["Roughness"].default_value = roughness
    scene.render.filepath = str(ART / ("Button" + name + ".png"))
    bpy.ops.render.render(write_still=True)
    assert (ART / ("Button" + name + ".png")).is_file()
print("RESULT Aetherion table buttons: 4 PNG states and editable TableButtons.blend")
