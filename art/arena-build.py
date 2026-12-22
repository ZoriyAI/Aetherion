"""Aetherion retained, reproducible Blender 5.3 arena. All coordinates below are Three Y-up metres.
Run in an isolated --background --factory-startup process; no source or default objects are removed.
"""
import bpy, math, random, json
from pathlib import Path
from mathutils import Vector

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'.local/alpha4/arena-build'
OUT.mkdir(parents=True,exist_ok=True)
random.seed(43129)
scene=bpy.context.scene
scene.unit_settings.system='METRIC'
scene.unit_settings.scale_length=1
for obj in list(scene.objects):
    obj.hide_render=True
    obj.hide_set(True)
root=bpy.data.objects.new('Aetherion_Arena_Blender',None)
scene.collection.objects.link(root)
root['authoring']='Blender 5.3.1; stone voussoirs, bevels, floor relief and engraved channels'
root['units']='metres; glTF +Y up; gameplay floor Y=0.16'
root['unreal_review']='Import GLB in metres via Interchange; 1 metre=100 UE centimetres. Origin at arena centre.'

def material(name,color,roughness=.92,metallic=0):
    m=bpy.data.materials.new(name);m.use_nodes=True
    bs=m.node_tree.nodes.get('Principled BSDF')
    bs.inputs['Base Color'].default_value=(*color,1)
    bs.inputs['Roughness'].default_value=roughness
    bs.inputs['Metallic'].default_value=metallic
    return m
stone=material('Arena_Weathered_Limestone',(.25,.31,.32))
edge=material('Arena_Cut_Archstone',(.34,.39,.39))
dark=material('Arena_Engraved_Channel',(.055,.075,.075))
bronze=material('Arena_Worn_Inlay',(.34,.25,.10),.73,.45)
floor=material('Arena_Floor_Grain',(.42,.46,.46))
image=bpy.data.images.new('Arena_Authored_Stone_512',width=512,height=512)
pixels=[]
for y in range(512):
    for x in range(512):
        grain=random.random()*.065
        seam=math.sin(x*.091+math.sin(y*.037)*2)*math.sin(y*.053)*.027
        fleck=.045 if ((x*113+y*47)%997)<7 else 0
        v=.38+grain+seam-fleck
        pixels.extend((v*.92,v,v*1.025,1))
image.pixels.foreach_set(pixels);image.pack()
tex=floor.node_tree.nodes.new('ShaderNodeTexImage');tex.image=image
floor.node_tree.links.new(tex.outputs['Color'],floor.node_tree.nodes.get('Principled BSDF').inputs['Base Color'])

groups={}
def group(name):
    ob=bpy.data.objects.new(name,None);scene.collection.objects.link(ob);ob.parent=root
    groups[name]=ob;return ob
base=group('Floor_Authored');gate=group('Gate_Authored');arcade=group('Arcades_Authored');engraving=group('Engravings_Authored')
buckets={}
def addpart(parent,mat,verts,faces):
    key=(parent.name,mat.name)
    if key not in buckets:buckets[key]=[parent,mat,[],[]]
    data=buckets[key];offset=len(data[2]);data[2].extend([(x,-z,y)for x,y,z in verts]);data[3].extend([tuple(offset+i for i in face)for face in faces])
def box(parent,mat,x,y,z,sx,sy,sz,ry=0):
    verts=[]
    for dx,dy,dz in [(-1,-1,-1),(1,-1,-1),(1,1,-1),(-1,1,-1),(-1,-1,1),(1,-1,1),(1,1,1),(-1,1,1)]:
        px,pz=dx*sx/2,dz*sz/2
        verts.append((x+px*math.cos(ry)+pz*math.sin(ry),y+dy*sy/2,z-px*math.sin(ry)+pz*math.cos(ry)))
    addpart(parent,mat,verts,[(0,3,2,1),(4,5,6,7),(0,1,5,4),(3,7,6,2),(0,4,7,3),(1,2,6,5)])
def arch(parent,x,z,r=1.1,thickness=.44,height=1.98,depth=.65,broken=0):
    for side in [-1,1]:
        for row in range(6):
            box(parent,stone,x+side*(r+thickness/2),.32+row*.29,z,.55,.276,depth)
        box(parent,edge,x+side*(r+thickness/2),.20,z,.76,.18,depth+.2)
        box(parent,edge,x+side*(r+thickness/2),1.98,z,.74,.14,depth+.15)
    for i in range(15-broken):
        a=i*math.pi/15+.009;b=(i+1)*math.pi/15-.009
        ring=[(x+math.cos(t)*rad,height+math.sin(t)*rad,zz)for zz in [z-depth/2,z+depth/2]for rad,t in [(r,a),(r+thickness,a),(r+thickness,b),(r,b)]]
        addpart(parent,edge,ring,[(0,3,2,1),(4,5,6,7),(0,1,5,4),(3,7,6,2),(0,4,7,3),(1,2,6,5)])

# Shared ground module is intentionally broad; actors remain at the existing Y=.16.
for row in range(14):
    for col in range(18):
        x=(col-8.5)*.73;z=(row-6.5)*.69
        lift=random.uniform(-.006,.006)
        box(base,floor,x,.078+lift,z,.707,.14,.665,random.uniform(-.008,.008))
        if (row*19+col)%13==0:
            # A real shallow groove, with a chipped stone split either side.
            box(engraving,dark,x-.07,.151+lift,z,.012,.002,.37,.24)
            box(engraving,dark,x-.045,.151+lift,z+.13,.01,.002,.16,-.41)

arch(gate,0,-1.72)
for side in [-1,1]:
    for row in range(6):
        for col in range(2):
            if row>3 and col==1:continue
            box(gate,stone,side*(2.02+col*.63),.32+row*.29,-1.72,.61,.276,.60)
    for step in range(3):box(gate,edge,0,.13+step*.075,-.72-step*.26,2.12,.14+step*.12,.29)
    # Side modules are lower and fractured so they retain the original camera sightlines.
    arch(arcade,side*3.70,-2.45,.83,.34,1.60,.57,3 if side>0 else 1)
    for row in range(4):
        for col in range(4):
            if row>1 and (row+col)%3==0:continue
            box(arcade,stone,side*4.95,.30+row*.29,-2.05+col*.57,.48,.276,.54)
    for i in range(9):
        box(arcade,edge,side*(2.75+random.random()*.66),.19+random.random()*.05,.2+random.random()*1.65,.25+random.random()*.21,.15+random.random()*.15,.28+random.random()*.18,random.random()*2)

# Measured narrow geometric inlay circles and broken runes, not texture-only decals.
for i in range(48):
    a=i*2*math.pi/48
    if i%9==0:continue
    box(engraving,bronze,math.cos(a)*1.68,.155,.30+math.sin(a)*1.68,.105,.004,.017,-a+math.pi/2)
for i in range(8):
    x=-.7+i*.20
    box(engraving,dark,x,.157,1.96,.014,.003,.14,.15)
    box(engraving,bronze,x+.032,.158,1.94,.07,.003,.014,.3)

stats=[]
for (name,material_name),(parent,mat,verts,faces) in buckets.items():
    me=bpy.data.meshes.new(name+'_'+material_name);me.from_pydata(verts,[],faces);me.update()
    obj=bpy.data.objects.new(me.name,me);scene.collection.objects.link(obj);obj.parent=parent;me.materials.append(mat)
    uv=me.uv_layers.new(name='UV0')
    for poly in me.polygons:
        axis=max(range(3),key=lambda a:abs(poly.normal[a]));axes=[i for i in range(3)if i!=axis]
        for loop in poly.loop_indices:
            co=me.vertices[me.loops[loop].vertex_index].co
            uv.data[loop].uv=(co[axes[0]]*.7,co[axes[1]]*.7)
    if mat not in [dark,bronze]:
        bevel=obj.modifiers.new('Hand_cut_18mm_bevel','BEVEL');bevel.width=.018;bevel.segments=1
        bevel.affect='EDGES'
        normals=obj.modifiers.new('Stone_weighted_normals','WEIGHTED_NORMAL');normals.keep_sharp=True
    stats.append({'mesh':obj.name,'source_vertices':len(verts),'source_faces':len(faces)})

bpy.ops.object.select_all(action='DESELECT')
for obj in root.children_recursive:
    obj.select_set(True)
root.select_set(True);bpy.context.view_layer.objects.active=root
blend=ROOT/'art/arena-stone.blend';glb=ROOT/'web/assets/arena-stone.glb'
bpy.ops.wm.save_as_mainfile(filepath=str(blend),copy=True)
bpy.ops.export_scene.gltf(filepath=str(glb),export_format='GLB',use_selection=True,export_apply=True,export_yup=True,export_extras=True,export_materials='EXPORT',export_animations=False)
manifest={'blender':bpy.app.version_string,'blend':str(blend),'glb':str(glb),'bytes':glb.stat().st_size,'units':'metres','three_floor_y':.16,'three_origin':[0,0,0],'three_bounds_design':[-6.6,6.6,-5,5],'ue_import':'GLB via Interchange; metre -> 100cm; origin arena centre; Blender source Z-up, GLB Y-up','groups':list(groups),'meshes':stats}
(OUT/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
print('ARENA_BUILD '+json.dumps(manifest))
