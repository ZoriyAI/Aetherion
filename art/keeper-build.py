import bpy, math, json, os
import numpy as np
from mathutils import Vector
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.makedirs(ROOT+'/.local',exist_ok=True)
OUT=ROOT+'/web/assets'
os.makedirs(OUT,exist_ok=True)
# Isolated candidates keep every established source/export artifact intact.
PREFIX=os.environ.get('AETHERION_KEEPER_PREFIX')
if PREFIX:
 PREFIX=os.path.abspath(PREFIX)
 os.makedirs(os.path.dirname(PREFIX),exist_ok=True)
GLB_PATH=PREFIX+'.glb' if PREFIX else OUT+'/gm_elder_head.glb'
BLEND_PATH=PREFIX+'.blend' if PREFIX else ROOT+'/.local/face7-keeper.blend'
RENDER_PATH=PREFIX+'-neutral.png' if PREFIX else ROOT+'/.local/face7-neutral.png'
REPORT_PATH=PREFIX+'-build.json' if PREFIX else ROOT+'/.local/face7-build.json'
# A reproducible, new isolated scene. No source asset is modified.
scene=bpy.data.scenes.new('Keeper_ELDER_Studio')
bpy.context.window.scene=scene
scene.unit_settings.system='METRIC'
scene.unit_settings.scale_length=1.0
# Reuse the existing owner-derived alpha texture without rewriting source assets.
tex=bpy.data.images.load(OUT+'/keeper-face.png',check_existing=True)
w,h=tex.size
arr=np.array(tex.pixels[:],dtype=np.float32).reshape(h,w,4)
ys=np.array([0,15,35,70,100,200,300,410,490,560,650,740,830,910,980,1040,1085,1110])
ls=np.array([432,300,170,130,100,70,52,48,55,62,85,108,133,176,222,284,357,426])
rs=np.array([432,580,688,740,775,807,817,815,808,800,780,755,728,688,646,584,514,438])

def gauss(x,y,cx,cy,sx,sy): return math.exp(-((x-cx)/sx)**2-((y-cy)/sy)**2)
def relief(px,py):
 x=(px-432)/400; y=(576-py)/400
 base=.12+.45*math.sqrt(max(0,1-(x/1.12)**2))
 base+=.24*gauss(px,py,432,245,290,220)
 base+=.52*gauss(px,py,435,641,68,95)+.23*gauss(px,py,432,520,48,160)
 base+=.19*gauss(px,py,218,620,95,130)+.19*gauss(px,py,650,620,95,130)
 base-=.13*gauss(px,py,280,460,83,56)+.13*gauss(px,py,582,460,83,56)
 base+=.13*gauss(px,py,280,395,100,35)+.13*gauss(px,py,582,395,100,35)
 base+=.15*gauss(px,py,432,937,190,160)
 base-=.085*gauss(px,py,432,808,125,20)
 # Fine sculpted creases are geometric, using supplied skin/hair luminance.
 iy=max(0,min(h-1,h-1-int(py)));ix=max(0,min(w-1,int(px)))
 lum=float(arr[iy,ix,:3].mean())
 base+=(lum-.45)*.016
 return base
N=80; M=100; verts=[]; uv=[]; pixels=[]; rows=[]
for j in range(M+1):
 py=1108*j/M
 left=float(np.interp(py,ys,ls));right=float(np.interp(py,ys,rs))
 # At the contour's exact top pole all 81 samples used to coincide. Preserve
 # the same position/UV/morph displacement once and connect a triangle fan.
 row=[]
 for i in range(1 if left==right else N+1):
  row.append(len(verts))
  px=left+(right-left)*i/N
  verts.append(((px-432)/400,-relief(px,py),(576-py)/400))
  uv.append((px/w,1-py/h));pixels.append((px,py))
 rows.append(row)
faces=[]
for j in range(M):
 upper,lower=rows[j],rows[j+1]
 for i in range(N):
  if len(upper)==1:faces.append((upper[0],lower[i],lower[i+1]))
  else:faces.append((upper[i],lower[i],lower[i+1],upper[i+1]))
mesh=bpy.data.meshes.new('ELDER_Sculpted_Relief_Grid');mesh.from_pydata(verts,[],faces);mesh.update()
face=bpy.data.objects.new('FaceMesh',mesh);scene.collection.objects.link(face)
layer=mesh.uv_layers.new(name='ReferenceProjection')
for poly in mesh.polygons:
 poly.use_smooth=True
 for li in poly.loop_indices:layer.data[li].uv=uv[mesh.loops[li].vertex_index]
mat=bpy.data.materials.new('Keeper_Projected_ELDER');mat.use_nodes=True
nodes=mat.node_tree.nodes; links=mat.node_tree.links
bs=next(n for n in nodes if n.type=='BSDF_PRINCIPLED')
im=nodes.new('ShaderNodeTexImage');im.image=tex
links.new(im.outputs['Color'],bs.inputs['Base Color']);links.new(im.outputs['Color'],bs.inputs['Emission Color']);links.new(im.outputs['Alpha'],bs.inputs['Alpha'])
bs.inputs['Emission Strength'].default_value=1;bs.inputs['Roughness'].default_value=.72
mat.surface_render_method='DITHERED';face.data.materials.append(mat)
basis=face.shape_key_add(name='Basis',from_mix=False);basis.value=0
# Sculpted ARKit subset. Character left is positive local X. Every target has
# genuine nonzero vertex displacement; expression channels start neutral.
channels=['jawOpen','mouthFunnel','mouthPucker','mouthClose','browInnerUp']
for stem in ['mouthSmile','mouthStretch','mouthFrown','browDown','browOuterUp','eyeBlink','eyeSquint','eyeWide','cheekSquint','noseSneer','eyeLookIn','eyeLookOut','eyeLookUp','eyeLookDown']:
 channels.extend([stem+'Left',stem+'Right'])
for name in channels:
 key=face.shape_key_add(name=name,from_mix=False);key.value=0
 for i,(px,py) in enumerate(pixels):
  x,dep,z=verts[i];dx=dy=dz=0
  left=name.endswith('Left');cx=582 if left else 280
  eye=gauss(px,py,cx,464,73,36)
  brow=gauss(px,py,cx,395,100,36)
  corner=gauss(px,py,540 if left else 324,808,66,40)
  mouth=gauss(px,py,432,810,150,53)
  if name=='jawOpen':
   lower=max(0,min(1,(py-795)/150));central=math.exp(-((px-432)/205)**4)
   dz=-.14*lower*central-.035*mouth*max(0,(py-800)/53);dy=.035*lower*central
  elif name=='mouthFunnel':
   dx=-(px-432)/400*.24*mouth;dy=-.08*mouth;dz=-(py-810)/400*.24*mouth
  elif name=='mouthPucker':
   dx=-(px-432)/400*.36*mouth;dy=-.10*mouth;dz=-(py-810)/400*.15*mouth
  elif name=='mouthClose':dz=(py-810)/400*.4*mouth;dy=-.018*mouth
  elif name.startswith('mouthSmile'):dz=.065*corner;dx=(1 if left else -1)*.045*corner
  elif name.startswith('mouthStretch'):dx=(1 if left else -1)*.085*corner
  elif name.startswith('mouthFrown'):dz=-.055*corner;dy=-.02*corner
  elif name=='browInnerUp':dz=.075*(gauss(px,py,350,395,58,40)+gauss(px,py,510,395,58,40))
  elif name.startswith('browDown'):dz=-.075*brow;dx=(-1 if left else 1)*.028*brow
  elif name.startswith('browOuterUp'):dz=.07*gauss(px,py,630 if left else 232,395,61,40)
  elif name.startswith('eyeBlink'):dz=(py-464)/400*.63*eye;dy=-.012*eye
  elif name.startswith('eyeSquint'):dz=(py-464)/400*.33*eye;dz+=.014*gauss(px,py,cx,505,80,30)
  elif name.startswith('eyeWide'):dz=-(py-464)/400*.38*eye
  elif name.startswith('cheekSquint'):dz=.05*gauss(px,py,cx,560,85,66);dy=-.022*eye
  elif name.startswith('noseSneer'):dz=.04*gauss(px,py,494 if left else 370,655,50,65)
  elif name.startswith('eyeLookIn'):dx=(-1 if left else 1)*.035*eye
  elif name.startswith('eyeLookOut'):dx=(1 if left else -1)*.035*eye
  elif name.startswith('eyeLookUp'):dz=.028*eye
  elif name.startswith('eyeLookDown'):dz=-.028*eye
  key.data[i].co.x+=dx;key.data[i].co.y+=dy;key.data[i].co.z+=dz
face['source']='Owner supplied ELDER face; manually contoured UV projected relief. No external character model.'
face['geometry_type']='Detailed frontal sculpted relief; intended camera travel limited to 4 degrees.'
# Upper eyelid skin patches close over the fixed projected irises, rather than scaling eyes.
for side,cx in [('Left',582),('Right',280)]:
 lv=[];lu=[];lf=[];closed=[];C=32;R=8
 for j in range(R+1):
  v=j/R
  for i in range(C+1):
   u=i/C;dx=(u*2-1)*69;edge=abs(dx)/69
   top=420+35*edge*edge;op=443+20*edge*edge;cl=488-25*edge*edge
   px=cx+dx;py=top+(op-top)*v;cp=top+(cl-top)*v
   lv.append(((px-432)/400,-relief(px,py)-.009,(576-py)/400))
   lu.append((px/w,1-py/h));closed.append(((px-432)/400,-relief(px,cp)-.016,(576-cp)/400))
 for j in range(R):
  for i in range(C):
   a=j*(C+1)+i;lf.append((a,a+C+1,a+C+2,a+1))
 lm=bpy.data.meshes.new('Eyelid'+side);lm.from_pydata(lv,[],lf);lm.update()
 lo=bpy.data.objects.new('Eyelid'+side,lm);scene.collection.objects.link(lo);lm.materials.append(mat)
 ul=lm.uv_layers.new(name='ReferenceProjection')
 for p in lm.polygons:
  p.use_smooth=True
  for li in p.loop_indices:ul.data[li].uv=lu[lm.loops[li].vertex_index]
 kb=lo.shape_key_add(name='Basis',from_mix=False);kb.value=0
 key=lo.shape_key_add(name='eyeBlink'+side,from_mix=False);key.value=0
 for i,co in enumerate(closed):key.data[i].co=co

# Independent eye energy surfaces, retain constant dimensions during blinks.
em=bpy.data.materials.new('Keeper_Iris_Energy');em.use_nodes=True
p=next(n for n in em.node_tree.nodes if n.type=='BSDF_PRINCIPLED');p.inputs['Base Color'].default_value=(.02,.7,1,1);p.inputs['Emission Color'].default_value=(.02,.65,1,1);p.inputs['Emission Strength'].default_value=2.5
for name,px in [('EyeEnergyLeft',582),('EyeEnergyRight',280)]:
 py=464;bpy.ops.mesh.primitive_uv_sphere_add(segments=24,ring_count=12,radius=.042,location=((px-432)/400,-relief(px,py)-.012,(576-py)/400))
 eye=bpy.context.object;eye.hide_render=True;eye.name=name;eye.scale=(1,.3,1);eye.data.materials.append(em)
 for c in list(eye.users_collection):c.objects.unlink(eye)
 scene.collection.objects.link(eye)
 for p in eye.data.polygons:p.use_smooth=True
# Posterior cranium gives the asset physical thickness without inventing visible face features.
bpy.ops.mesh.primitive_uv_sphere_add(segments=32,ring_count=20,radius=1,location=(0,.21,.27))
skull=bpy.context.object;skull.name='PosteriorCranium';skull.scale=(.86,.53,1.11)
for c in list(skull.users_collection):c.objects.unlink(skull)
scene.collection.objects.link(skull)
backmat=bpy.data.materials.new('Keeper_Back_Cyan');backmat.diffuse_color=(.015,.065,.08,1);backmat.use_nodes=True
bs=next(n for n in backmat.node_tree.nodes if n.type=='BSDF_PRINCIPLED');bs.inputs['Base Color'].default_value=(.01,.04,.06,1);skull.data.materials.append(backmat)
for p in skull.data.polygons:p.use_smooth=True
# Orthographic native fallback preserves projected likeness and alpha.
camd=bpy.data.cameras.new('KeeperPortraitCamera');cam=bpy.data.objects.new('KeeperPortraitCamera',camd);scene.collection.objects.link(cam)
cam.location=(0,-6,.055);cam.rotation_euler=(Vector((0,0,.055))-cam.location).to_track_quat('-Z','Y').to_euler();camd.type='ORTHO';camd.ortho_scale=3.12;scene.camera=cam
scene.render.engine='CYCLES';scene.cycles.samples=12
scene.render.resolution_x=768;scene.render.resolution_y=1024;scene.render.resolution_percentage=100
scene.render.film_transparent=True;scene.render.image_settings.file_format='PNG';scene.render.image_settings.color_mode='RGBA';scene.render.filepath=RENDER_PATH
scene.world=bpy.data.worlds.new('KeeperVoid');scene.world.use_nodes=True;scene.world.node_tree.nodes.get('Background').inputs[1].default_value=.06
scene.view_settings.view_transform='Standard'
# Export only owned character meshes, not default scene objects.
bpy.ops.object.select_all(action='DESELECT')
for ob in scene.objects:
 if ob.type=='MESH':ob.select_set(True)
bpy.context.view_layer.objects.active=face
bpy.ops.export_scene.gltf(filepath=GLB_PATH,export_format='GLB',use_selection=True,use_active_scene=True,export_morph=True,export_animations=False)
bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)
if os.environ.get('AETHERION_KEEPER_RENDER')=='1':bpy.ops.render.render(write_still=True)
report={'blender':bpy.app.version_string,'vertices':len(mesh.vertices),'faces':len(mesh.polygons),'quads':sum(len(p.vertices)==4 for p in mesh.polygons),'morphs':[k.name for k in face.data.shape_keys.key_blocks], 'maxOffsets':{k.name:max((v.co-basis.data[i].co).length for i,v in enumerate(k.data)) for k in face.data.shape_keys.key_blocks if k.name!='Basis'}, 'triangles':sum(len(p.vertices)-2 for o in scene.objects if o.type=='MESH' for p in o.data.polygons), 'fallback':[768,1024], 'projection':'Frontal UV relief with posterior cranial volume; designed for subtle frontal parallax, not free orbit.'}
open(REPORT_PATH,'w').write(json.dumps(report,indent=2))
print('KEEPER_EXPORT',json.dumps(report))
