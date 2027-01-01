"""Original Hearth & Ink impressed wax turn seal, editable physical geometry.

Run with Blender --background --factory-startup --threads 2 --python-exit-code 1
--python build_turn_seal.py. No lettering or numbers are baked into the artwork.
The render is always Cycles CPU and rejects insufficient available memory.
"""
from pathlib import Path
import argparse
import itertools
import json
import math
import os
import sys

import bpy
from mathutils import Vector


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--project-root", type=Path, default=Path(__file__).resolve().parents[1])
parser.add_argument("--samples", type=int, default=64)
args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
root = args.project_root.resolve()
art, source = root / "Content" / "TableArt", root / "ArtSource"
mem_available = int(next(line.split()[1] for line in Path("/proc/meminfo").read_text().splitlines()
                         if line.startswith("MemAvailable:"))) * 1024
if mem_available <= 9 * 1024 ** 3:
    raise RuntimeError("TurnSeal render requires MemAvailable >9GiB; wait before retrying")
art.mkdir(parents=True, exist_ok=True)
source.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0
if not os.environ.get("TMPDIR"):
    raise RuntimeError("Set TMPDIR to a retained dedicated job directory before rendering")
bpy.context.preferences.filepaths.temporary_directory = os.environ["TMPDIR"]
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = args.samples
scene.cycles.use_denoising = True
scene.cycles.seed = 50
scene.render.threads_mode = "FIXED"
scene.render.threads = 2
scene.render.resolution_x = scene.render.resolution_y = 512
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.render.image_settings.color_depth = "8"
scene.render.image_settings.compression = 75
scene.render.film_transparent = True
scene.render.dither_intensity = 0
scene.render.filepath = str(art / "TurnSeal.png")
scene.render.use_file_extension = True
scene.view_settings.view_transform = "AgX"
scene.world = bpy.data.worlds.new("Hearth candle studio")
scene.world.use_nodes = True
scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.16, 0.10, 0.065, 1)
scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.42
scene["asset"] = "Original burgundy wax d20 impression with antique-gold hairline inlay"
scene["purpose"] = "Pass the phone / Hearth & Ink; runtime captions only"
scene["production"] = "Cycles CPU; FIXED 2 threads; transparent 512 RGBA; no external images"
scene["memory_available_before_build_bytes"] = str(mem_available)
scene["checkpoint"] = "Source asset; integration and owner art acceptance remain with root"


def material(name, color, metallic, roughness, noise_scale=0, bump_distance=0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.diffuse_color = (*color, 1)
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Roughness"].default_value = roughness
    if noise_scale:
        nodes, links = mat.node_tree.nodes, mat.node_tree.links
        tex = nodes.new("ShaderNodeTexNoise")
        tex.inputs["Scale"].default_value = noise_scale
        tex.inputs["Detail"].default_value = 2.5
        bump = nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = 0.24
        bump.inputs["Distance"].default_value = bump_distance
        links.new(tex.outputs["Fac"], bump.inputs["Height"])
        links.new(bump.outputs["Normal"], shader.inputs["Normal"])
        rough = nodes.new("ShaderNodeMapRange")
        rough.inputs["To Min"].default_value = roughness - 0.035
        rough.inputs["To Max"].default_value = roughness + 0.035
        links.new(tex.outputs["Fac"], rough.inputs["Value"])
        links.new(rough.outputs["Result"], shader.inputs["Roughness"])
    return mat, shader


wax, wax_shader = material("Burgundy wax | poured soft irregular skin", (0.10, 0.0045, 0.012), 0, 0.31, 42, 0.003)
wax_shader.inputs["Coat Weight"].default_value = 0.27
wax_shader.inputs["Coat Roughness"].default_value = 0.24
wax_shader.inputs["Subsurface Weight"].default_value = 0.035
gold, _ = material("Antique brass | restrained hairline inlay", (0.34, 0.175, 0.061), 0.80, 0.40, 145, 0.0007)
dark, _ = material("Stamp channels | deep burgundy wax", (0.028, 0.0018, 0.004), 0, 0.40, 62, 0.0014)
facet_mats = []
for i, gain in enumerate((0.68, 0.83, 0.96, 1.10)):
    mat, bsdf = material("Recessed wax facet | " + str(i),
                        (0.070*gain, 0.0032*gain, 0.0085*gain), 0, 0.35, 70, 0.0013)
    bsdf.inputs["Coat Weight"].default_value = 0.19
    bsdf.inputs["Coat Roughness"].default_value = 0.27
    facet_mats.append(mat)


def mesh_object(name, vertices, faces, mat, bevel=0, smooth=False):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.validate()
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    if bevel:
        edge = obj.modifiers.new("Crafted edge softness", "BEVEL")
        edge.width, edge.segments = bevel, 3
        normal = obj.modifiers.new("Face normals", "WEIGHTED_NORMAL")
        normal.keep_sharp = True
    for face in mesh.polygons:
        face.use_smooth = smooth
    return obj


def line(name, points, radius, mat, closed=False):
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "3D"
    curve.resolution_u = 1
    curve.bevel_depth, curve.bevel_resolution = radius, 3
    spline = curve.splines.new("POLY")
    spline.points.add(len(points) - 1)
    for point, co in zip(spline.points, points):
        point.co = (*co, 1)
    spline.use_cyclic_u = closed
    obj = bpy.data.objects.new(name, curve)
    scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def ring(name, radius, z, thickness, mat, segments=128):
    return line(name, [(radius * math.cos(i * math.tau / segments),
                        radius * math.sin(i * math.tau / segments), z)
                       for i in range(segments)], thickness, mat, True)


# The exact golden-ratio icosahedron projects to the recognizable d20 hexagon.
phi = (1 + math.sqrt(5)) / 2
ico = [Vector(v) for v in [(0,a,b*phi) for a in (-1,1) for b in (-1,1)]
       + [(a,b*phi,0) for a in (-1,1) for b in (-1,1)]
       + [(a*phi,0,b) for a in (-1,1) for b in (-1,1)]]
triangles = []
for ids in itertools.combinations(range(12), 3):
    a,b,c = (ico[j] for j in ids)
    if all(abs((u-v).length - 2) < 1e-5 for u,v in ((a,b),(a,c),(b,c))):
        ids = list(ids)
        normal = (b-a).cross(c-a)
        if normal.dot((a+b+c)/3) < 0:
            ids[1], ids[2] = ids[2], ids[1]
            normal = -normal
        if normal.z > 1e-5:
            triangles.append(ids)


def projected(v):
    return Vector((-v.y*0.367, v.x*0.367, 0.146))


# Annular wax body has a genuine hexagonal stamp mouth, rather than a disc
# overlaid on its face. The separate solid pockets meet this mouth exactly.
hexagon = [(0, phi*0.367), (-phi*0.367,0.367), (-phi*0.367,-0.367),
           (0,-phi*0.367), (phi*0.367,-0.367), (phi*0.367,0.367)]


def hex_radius(angle):
    direction = Vector((math.cos(angle), math.sin(angle)))
    for i in range(6):
        a, b = Vector(hexagon[i]), Vector(hexagon[(i+1)%6])
        edge = b-a
        cross = direction.x*edge.y-direction.y*edge.x
        if abs(cross) < 1e-10:
            continue
        t = (a.x*edge.y-a.y*edge.x)/cross
        u = (a.x*direction.y-a.y*direction.x)/cross
        if t > 0 and -1e-7 <= u <= 1+1e-7:
            return t
    raise RuntimeError("Could not intersect the d20 impression mouth")


count = 240
# Profiles: stamp mouth, compressed shoulder, rolled lip, outward liquid flow,
# underside and the hidden inner wall of the impression cavity.
profile = [("hex",0.146),(0.75,0.153),(0.84,0.167),(0.915,0.187),
           (0.972,0.217),(1.035,0.208),(1.105,0.151),(1.17,0.070),
           (1.175,0.037),(1.11,0.021),("hex",0.021)]
vertices = []
for radius,z in profile:
    for i in range(count):
        a = i*math.tau/count
        r = hex_radius(a) if radius == "hex" else radius
        influence = max(0.0, (r-0.73)/0.44) if radius != "hex" else 0
        wave = 0.043*math.sin(5*a+0.3)+0.023*math.sin(9*a-0.6)+0.011*math.cos(15*a)
        lobe = 0.071*max(0,math.cos(a-0.35))**16+0.055*max(0,math.cos(a+1.9))**20
        r += influence*(wave+lobe)
        z_wave = influence*(0.011*math.sin(7*a)+0.004*math.cos(13*a))
        vertices.append((r*math.cos(a),r*math.sin(a),z+z_wave))
faces=[]
for layer in range(len(profile)):
    nxt=(layer+1)%len(profile)
    for i in range(count):
        j=(i+1)%count
        faces.append((layer*count+i,nxt*count+i,nxt*count+j,layer*count+j))
wax_obj=mesh_object("Wax | hand poured body and compressed stamp shoulder",vertices,faces,wax,smooth=True)


# Each triangular stamp is a solid wax basin. Its actual rounded chamfer drops
# clearly below the compressed ridges at this miniature presentation scale.
# Thus facet shading comes from bevel depth and lighting, never a flat gold tile.
for index,ids in enumerate(triangles):
    outer=[projected(ico[j]) for j in ids]
    center=sum(outer,Vector())/3
    depth=(0.092,0.099,0.107,0.100)[index%4]
    rings=[(1.0,0.146),(0.985,0.145),(0.961,0.139),(0.93,0.124),
           (0.90,depth+0.006),(0.875,depth),(0.875,0.024),(1.0,0.024)]
    vs=[]
    for scale,z in rings:
        for v in outer:
            q=center+(v-center)*scale
            vs.append((q.x,q.y,z))
    fs=[]
    for j in range(len(rings)-1):
        for k in range(3):
            n=(k+1)%3
            fs.append((j*3+k,j*3+n,(j+1)*3+n,(j+1)*3+k))
    # The floor is the recessed triangle; the lower rings close each wax prism.
    fs.append((15,16,17))
    fs.append((23,22,21))
    fs += [(21+k,21+(k+1)%3,(k+1)%3,k) for k in range(3)]
    obj=mesh_object("D20 | beveled wax impression %02d"%index,vs,fs,wax)
    obj.data.materials.append(facet_mats[index%4])
    for face in obj.data.polygons:
        if 12 <= face.index <= 14 or face.index == 21:
            face.material_index=1
        face.use_smooth=face.index < 15

edges=set()
for ids in triangles:
    for a,b in ((ids[0],ids[1]),(ids[1],ids[2]),(ids[2],ids[0])):
        edges.add(tuple(sorted((a,b))))
for index,(a,b) in enumerate(sorted(edges)):
    pa,pb=projected(ico[a]),projected(ico[b])
    # A dark recess seats each fine uneven antique-gold inlay, not a gold face.
    line("D20 | recessed channel %02d"%index,
         [(v.x,v.y,v.z-0.008) for v in (pa,pb)],0.014,dark)
    mid=(pa+pb)/2
    mid.z-=0.0006
    pa.z+=0.004
    pb.z+=0.004
    mid.z+=0.004
    line("D20 | muted warm gold hairline %02d"%index,[pa,mid,pb],0.009,gold)

# Broken, imperfect maker's border remains impressed in wax. Warm gold catches
# only a few short passages rather than surrounding the seal with a metal plate.
for index,(start,end) in enumerate(((0.05,1.18),(1.24,2.41),(2.49,3.55),(3.66,4.78),(4.86,6.22))):
    pts=[]
    for i in range(49):
        a=start+(end-start)*i/48
        r=0.827+0.0035*math.sin(9*a)+0.002*math.cos(17*a)
        pts.append((r*math.cos(a),r*math.sin(a),0.168+0.0015*math.sin(7*a)))
    line("Wax | impressed border arc %d"%index,pts,0.009,dark)
    if index in (0,2,4):
        line("Brass | fine worn border glint %d"%index,[(x,y,z+0.004) for x,y,z in pts[10:33]],0.0038,gold)

# Small soft score marks live on the shoulder. Keep them off the legible emblem.
for index,angle in enumerate((0.18,1.31,2.73,3.91,5.40)):
    pts=[]
    for i in range(7):
        r=0.872+0.017*i/6
        a=angle+0.025*i/6
        pts.append((r*math.cos(a),r*math.sin(a),0.178+0.003*i/6))
    line("Wax | subtle pressed shoulder crease %d"%index,pts,0.0032,dark)

camera_data = bpy.data.cameras.new("Turn seal | near overhead orthographic")
camera_data.type = "ORTHO"
camera_data.ortho_scale = 2.98
camera = bpy.data.objects.new(camera_data.name, camera_data)
scene.collection.objects.link(camera)
camera.location = (0,-1.2,8)
target = Vector((0,0,0.10))
camera.rotation_euler = (target-Vector(camera.location)).to_track_quat("-Z","Y").to_euler()
scene.camera = camera


def area(name, position, color, energy, size):
    data = bpy.data.lights.new(name, "AREA")
    data.energy, data.color, data.shape, data.size = energy, color, "DISK", size
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    obj.location = position
    obj.rotation_euler = (Vector((0,0,0.12))-obj.location).to_track_quat("-Z","Y").to_euler()


area("Candle | broad warm key", (-2.5,3.0,4.5), (1.0,0.72,0.43), 245, 3.3)
area("Parchment | soft fill", (3.0,0.4,4.0), (0.89,0.91,1.0), 95, 3.5)
area("Amber | lower wax rim", (-0.8,-3.2,3.8), (1.0,0.42,0.19), 65, 2.6)
scene["geometry"] = json.dumps({"ico_visible_faces":len(triangles),"ico_visible_edges":len(edges),
                                    "wax_radial_segments":count,"impressed_border_arcs":5,"metal_disc":False})
scene["native_scene_objects"] = len(scene.objects)
bpy.ops.wm.save_as_mainfile(filepath=str(source / "TurnSeal.blend"), compress=True)
bpy.ops.render.render(write_still=True)
if not (art / "TurnSeal.png").is_file():
    raise RuntimeError("TurnSeal native render did not produce its PNG")
if (source / "TurnSeal.blend").stat().st_size >= 6*1024*1024:
    raise RuntimeError("TurnSeal source exceeds 6MiB budget")
if (art / "TurnSeal.png").stat().st_size >= 500*1024:
    raise RuntimeError("TurnSeal PNG exceeds 500KiB budget")
print("RESULT " + json.dumps({"blend":str(source/"TurnSeal.blend"),"png":str(art/"TurnSeal.png"),
    "device":scene.cycles.device,"threads":scene.render.threads,"objects":len(scene.objects),
    "faces":len(triangles),"edges":len(edges),"mem_available_bytes":str(mem_available)}))
