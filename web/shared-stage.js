import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'

// A presentation adapter: coordinates and identities come from the room;
// architecture is scenery, never a source of actions, distances, or combat state.
const SEATS=[0x4fc99a,0xedc774,0xbb91e8,0x72b8ee]
const ENEMY=0xef5550
const FLOOR=.16
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n))
const lang=()=>document.documentElement.lang.startsWith('ru')?'ru':'en'
const SCENERY={
 gate:{ru:'Затопленные каменные ворота',en:'Flooded stone gate',sky:0x9bdcdd,key:0xc0e7ec,rim:0x4a8eaa,glow:0xffa34e},
 harbor:{ru:'Площадь прибытия',en:'Arrival plaza',sky:0xa6cfdb,key:0xdce8e3,rim:0x5486aa,glow:0xc7d7dc},
 archive:{ru:'Архив',en:'Archive',sky:0xc8bfa6,key:0xffddb0,rim:0x537f83,glow:0xffba65},
 market:{ru:'Место встреч и обмена',en:'Meeting and exchange',sky:0xc3d2af,key:0xffd49c,rim:0x8a74a7,glow:0xffb957},
 forge:{ru:'Промышленный пост',en:'Industrial checkpoint',sky:0xadbbb8,key:0xffad78,rim:0x496c83,glow:0xff6428},
 observatory:{ru:'Наблюдательный узел',en:'Observation station',sky:0xa1b5de,key:0xbccfff,rim:0x6f77bd,glow:0x83c4ff},
 sanctuary:{ru:'Убежище',en:'Refuge',sky:0xc6d4ac,key:0xffdfab,rim:0x527f74,glow:0xffc96c},
 spire:{ru:'Узел управления',en:'Control tower',sky:0xb7a9ce,key:0xddc2f2,rim:0x8160b5,glow:0xc699ff},
 branch:{ru:'Обходной путь',en:'Side path',sky:0xa8cdb7,key:0xd0dec1,rim:0x497f85,glow:0xafd7ba}
}
function roomLocation(room){
 const current=room.campaign?.current
 const kind=!current||room.phase==='lobby'||current.is_gate===true?'gate':Object.hasOwn(SCENERY,current.kind)&&current.kind!=='gate'?current.kind:'branch'
 return {kind,id:current?.id||'pregame',title:current?.title||'',description:current?.description||''}
}

export function mountSharedStage(host){
 if(!host||typeof host.append!=='function')throw new TypeError('Shared stage requires a host element')
 let disposed=false,lost=false,frame=0,lastKey='',lastLocation='',room={},renders=0,renderer
 const geometries=new Set(),materials=new Set(),textures=new Set()
 const geometry=g=>(geometries.add(g),g)
 const material=m=>(materials.add(m),m)
 const previousPosition=host.style.position,ownsPosition=getComputedStyle(host).position==='static'
 if(ownsPosition)host.style.position='relative'
 const fallback=document.createElement('div')
 fallback.setAttribute('role','img')
 fallback.style.cssText='position:absolute;inset:0;display:none;align-items:center;justify-content:center;padding:18px 28%;font:12px/1.55 Georgia,serif;text-align:center;color:#c5d3d0;background:radial-gradient(ellipse at 27% 30%,#27474670,transparent 60%),linear-gradient(160deg,#12262b,#070e14);pointer-events:none;border-radius:inherit'
 host.append(fallback)
 function describe(actors){
  const place=roomLocation(room),title=place.title||SCENERY[place.kind][lang()]
  const names=actors.map(a=>a.name).filter(Boolean).join(', ')
  return `${title}. ${place.description?place.description+' ':''}${names||(lang()==='ru'?'Пустой игровой стол.':'The tabletop is empty.')}`
 }
 function locationData(){const place=roomLocation(room);host.dataset.stageLocation=place.id;host.dataset.stageScenery=place.kind;return place}
 function fallbackUpdate(actors){const description=describe(actors);fallback.setAttribute('aria-label',description);fallback.textContent=(lang()==='ru'?'Визуальная сцена недоступна. ':'The visual scene is unavailable. ')+description}
 try{renderer=new T.WebGLRenderer({alpha:true,antialias:true,powerPreference:'low-power'})}
 catch(error){
  host.dataset.stageRenderer='fallback';fallback.style.display='flex'
  return {update(value){if(disposed)return;room=value||{};locationData();const actors=roomActors(room);fallbackUpdate(actors);host.dataset.stageFigures=String(actors.length)},dispose(){if(disposed)return;disposed=true;fallback.remove();if(ownsPosition&&host.style.position==='relative')host.style.position=previousPosition;for(const name of ['stageRenderer','stageFigures','stageLocation','stageScenery'])delete host.dataset[name]}}
 }
 const canvas=renderer.domElement
 canvas.style.cssText='position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;border-radius:inherit'
 canvas.setAttribute('role','img');host.append(canvas)
 renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.5))
 renderer.setClearColor(0x08121d,1)
 renderer.outputColorSpace=T.SRGBColorSpace
 renderer.toneMapping=T.ACESFilmicToneMapping
 renderer.toneMappingExposure=1.12
 renderer.shadowMap.enabled=true
 renderer.shadowMap.type=T.PCFSoftShadowMap
 renderer.shadowMap.autoUpdate=false
 host.dataset.stageRenderer='webgl'
 const scene=new T.Scene()
 scene.fog=new T.FogExp2(0x08121d,.039)
 const camera=new T.OrthographicCamera(-7,7,3,-3,.1,65)
 camera.position.set(8,7.4,12)
 camera.lookAt(-.1,.94,-.42)
 const ambient=new T.HemisphereLight(0xa2bed5,0x0a111b,.52);scene.add(ambient)
 const moon=new T.DirectionalLight(0xc0e7ec,2.05)
 moon.position.set(-3,8,3);moon.castShadow=true
 moon.shadow.mapSize.set(512,512)
 moon.shadow.camera.left=-5;moon.shadow.camera.right=5;moon.shadow.camera.top=5;moon.shadow.camera.bottom=-5
 moon.shadow.camera.near=.5;moon.shadow.camera.far=22
 moon.shadow.normalBias=.035;moon.shadow.bias=-.00025
 scene.add(moon)
 const rim=new T.DirectionalLight(0x72b3d9,1.95);rim.position.set(3,3,-5);scene.add(rim)
 const heroKey=new T.DirectionalLight(0xffe6bd,1.35);heroKey.position.set(-1,5,8);scene.add(heroKey)
 const surface=document.createElement('canvas');surface.width=surface.height=256
 const ctx=surface.getContext('2d'),pixels=ctx.createImageData(256,256)
 let grain=193
 for(let i=0;i<pixels.data.length;i+=4){grain=(Math.imul(grain,1664525)+1013904223)>>>0;const x=(i/4)%256,y=Math.floor(i/1024),weather=Math.sin(x*.069+Math.sin(y*.053)*2)*Math.cos(y*.045)*15;const value=173+(grain%47)+weather;pixels.data.set([value,value,value,255],i)}
 ctx.putImageData(pixels,0,0);ctx.strokeStyle='rgba(33,49,54,.36)';ctx.lineWidth=1.3
 for(let i=0;i<11;i++){ctx.beginPath();ctx.moveTo(i*25,0);ctx.lineTo(i*21+14,28);ctx.lineTo(i*23+4,47);ctx.stroke()}
 ctx.fillStyle='rgba(15,34,39,.09)';for(let i=0;i<50;i++)ctx.fillRect((i*73)%256,(i*41)%256,2+i%4,1+i%2)
 const stoneTexture=new T.CanvasTexture(surface);stoneTexture.colorSpace=T.SRGBColorSpace;textures.add(stoneTexture)
 const stone=material(new T.MeshStandardMaterial({color:0xa5b7bc,map:stoneTexture,bumpMap:stoneTexture,bumpScale:.09,roughness:.89,metalness:.04}))
 const archStone=material(new T.MeshStandardMaterial({color:0x677c80,map:stoneTexture,bumpMap:stoneTexture,bumpScale:.11,roughness:.92}))
 const darkStone=material(new T.MeshStandardMaterial({color:0x263c3d,roughness:.94}))
 const bronze=material(new T.MeshStandardMaterial({color:0x80623b,metalness:.75,roughness:.45}))
 const iron=material(new T.MeshStandardMaterial({color:0x4e6468,metalness:.72,roughness:.43}))
 const warm=material(new T.MeshStandardMaterial({color:0xffb551,emissive:0xff771b,emissiveIntensity:2.4,roughness:1}))
 const ember=material(new T.MeshBasicMaterial({color:0xffedb0}))
 const black=material(new T.MeshStandardMaterial({color:0x0d171a,roughness:1}))
 const cube=geometry(new RoundedBoxGeometry(1,1,1,2,.045))
 const scratch=new T.Object3D(),color=new T.Color()
 const blocks=[]
 function block(x,y,z,sx,sy,sz,shade=0,ry=0){blocks.push({x,y,z,sx,sy,sz,shade,ry})}
 function mesh(g,m,x=0,y=0,z=0,parent=scene){const o=new T.Mesh(g,m);o.position.set(x,y,z);o.castShadow=true;o.receiveShadow=true;parent.add(o);return o}
 function box(m,x,y,z,sx,sy,sz,parent=scene){const o=mesh(cube,m,x,y,z,parent);o.scale.set(sx,sy,sz);return o}
 const gateArchitecture=new T.Group(),gateWater=new T.Group();scene.add(gateArchitecture,gateWater)
 // The tactical floor continues beyond the framing, so the arena fills the panel.
 box(darkStone,0,-.20,0,13.5,.55,10.65)
 box(bronze,0,-.41,0,13.6,.045,10.75)
 box(black,0,-.47,0,13.75,.08,10.88)
 for(let x=-4;x<14;x++)for(let z=-4;z<11;z++){
  const n=(x*17+z*23)%19
  if((x===0&&z>4)||(x===9&&z<2)||(x===8&&z===6))continue
  block((x-4.5)*.73,FLOOR-.055+(n===3?.025:0),(z-3)*.69,.704,.13,.659,n,((n%3)-1)*.008)
 }
 const floorBlockCount=blocks.length
 // Tall back piers, staggered courses and individual voussoirs leave a real open arch.
 for(const side of [-1,1]){
  for(let row=0;row<6;row++){
   block(side*1.40,FLOOR+.17+row*.31,-1.72,.60,.29,.68,row+2)
   if(row<5)block(side*2.09,FLOOR+.17+row*.31,-1.72,.69,.29,.62,row+6)
   if(row<3||side<0&&row<5)block(side*2.78,FLOOR+.17+row*.31,-1.72,.63,.29,.60,row+10)
  }
  block(side*1.40,FLOOR+.05,-1.72,.82,.16,.92,2)
  block(side*1.40,FLOOR+1.99,-1.72,.80,.15,.86,7)
  block(side*2.08,FLOOR+1.66,-1.72,.82,.13,.78,4)
 }
 const wedges=[]
 for(let i=0;i<13;i++){
  const a=i*Math.PI/13+.009,b=(i+1)*Math.PI/13-.009,shape=new T.Shape()
  const point=(r,t)=>[Math.cos(t)*r,Math.sin(t)*r+FLOOR+1.90]
  const pts=[point(1.10,a),point(1.68,a),point(1.68,b),point(1.10,b)]
  shape.moveTo(...pts[0]);for(const p of pts.slice(1))shape.lineTo(...p);shape.closePath()
  const g=new T.ExtrudeGeometry(shape,{depth:.72,steps:1,bevelEnabled:true,bevelSize:.025,bevelThickness:.025,bevelSegments:1,curveSegments:1})
  g.translate(0,0,-2.08);wedges.push(g)
 }
 const arch=mergeGeometries(wedges,false)
 for(const g of wedges)g.dispose()
 const proceduralGateArch=mesh(geometry(arch),archStone,0,0,0,gateArchitecture)
 // An old iron portcullis, lifted into the darkness of the gate.
 for(let i=-4;i<=4;i++)box(iron,i*.22,FLOOR+2.25,-1.86,.025,.57,.025,gateArchitecture)
 box(bronze,0,FLOOR+2.05,-1.83,1.95,.045,.045,gateArchitecture)
 for(let step=0;step<3;step++)block(0,FLOOR+.035+step*.07,-.80-step*.26,2.16,.12+step*.10,.27,step+8)
 // Broken side colonnade and tumbled masonry: a silhouette open toward the players.
 for(let row=0;row<5;row++)block(-3.32,FLOOR+.17+row*.31,-.53,.55,.29,.57,row+5)
 block(-3.32,FLOOR+1.76,-.53,.74,.15,.76,3)
 for(let row=0;row<3;row++)block(3.22,FLOOR+.17+row*.31,-1.42,.55,.29,.57,row+11)
 for(let i=0;i<12;i++){
  const side=i<6?-1:1,n=i%6
  block(side*(2.55+(n%2)*.38+Math.sin(i*7)*.12),FLOOR+.08+(n===2?.14:0),.32+Math.floor(n/2)*.52+Math.cos(i*3)*.12,.32+(n%3)*.08,.15+(n%2)*.11,.27,30+i,(n-.9)*.28)
 }
 for(let i=0;i<3;i++){block(-2.95+i*.42,FLOOR+.16,2.05,.40,.30,.45,9+i);if(i<2)block(-2.95+i*.42,FLOOR+.44,2.05,.39,.23,.43,11+i)}
 const masonry=new T.InstancedMesh(cube,stone,blocks.length)
 blocks.forEach((b,i)=>{
  scratch.position.set(b.x,b.y,b.z);scratch.rotation.set(b.shade>=30?(b.shade%3-1)*.13:0,b.ry,b.shade>=30?(b.shade%4-1.5)*.10:0);scratch.scale.set(b.sx,b.sy,b.sz);scratch.updateMatrix();masonry.setMatrixAt(i,scratch.matrix)
  color.setHSL(.50+(b.shade%4)*.009,.045+(b.shade%3)*.013,.31+(b.shade%7)*.022);masonry.setColorAt(i,color)
 })
 masonry.instanceMatrix.needsUpdate=true;masonry.instanceColor.needsUpdate=true;masonry.computeBoundingSphere();masonry.castShadow=true;masonry.receiveShadow=true;scene.add(masonry)
 // Broken arcades give every dynamic location an inhabited architectural envelope.
 const arcade=new T.Group(),arcadeBlocks=[];scene.add(arcade)
 const arcadeBox=(x,y,z,sx,sy,sz)=>arcadeBlocks.push({x,y,z,sx,sy,sz})
 for(const side of [-1,1]){
  const opening=mesh(arch,archStone,side*3.8,-.28,-1.35,arcade);opening.scale.set(.78,.78,.78)
  for(let row=0;row<7;row++)for(const x of [side*2.68,side*4.9])arcadeBox(x,.30+row*.27,-2.72,.48,.25,.58)
  for(let row=0;row<5;row++)for(let i=0;i<4;i++)if(row<3||i%2===0)arcadeBox(side*4.95,.30+row*.28,-1.95+i*.58,.48,.25,.56)
  arcadeBox(side*4.95,1.82,-1.05,.65,.14,2.6)
 }
 const arcadeBatch=new T.InstancedMesh(cube,archStone,arcadeBlocks.length)
 for(let i=0;i<arcadeBlocks.length;i++){const b=arcadeBlocks[i];scratch.position.set(b.x,b.y,b.z);scratch.rotation.set(0,0,0);scratch.scale.set(b.sx,b.sy,b.sz);scratch.updateMatrix();arcadeBatch.setMatrixAt(i,scratch.matrix)}
 arcadeBatch.instanceMatrix.needsUpdate=true;arcadeBatch.computeBoundingSphere();arcadeBatch.castShadow=arcadeBatch.receiveShadow=true;arcade.add(arcadeBatch)
 // Blender owns the architectural mesh. Keep the existing scenery until a complete
 // asset is validated; lights, camera, water, dressing and actor pools remain here.
 let authoredArena=null,authoredGate=null
 const arenaUrl=new URL('./assets/arena-stone.glb',import.meta.url).href
 host.dataset.stageAsset='loading';host.dataset.stageAssetUrl=arenaUrl
 const assetResources=root=>{
  const gs=new Set(),ms=new Set(),ts=new Set();let meshes=0,triangles=0
  root.traverse(o=>{if(!o.isMesh)return;meshes++;gs.add(o.geometry);triangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3
   for(const m of Array.isArray(o.material)?o.material:[o.material]){ms.add(m);for(const value of Object.values(m))if(value?.isTexture)ts.add(value)}
  });return {gs,ms,ts,meshes,triangles}
 }
 new GLTFLoader().load(arenaUrl,gltf=>{
  const root=gltf.scene,resources=assetResources(root)
  const release=()=>{for(const g of resources.gs)g.dispose();for(const m of resources.ms)m.dispose();for(const t of resources.ts){t.dispose();t.image?.close?.()}}
  if(disposed){release();return}
  const gate=root.getObjectByName('Gate_Authored'),floor=root.getObjectByName('Floor_Authored'),arcades=root.getObjectByName('Arcades_Authored')
  if(!gate||!floor||!arcades||!resources.meshes){release();host.dataset.stageAsset='invalid';return}
  for(const g of resources.gs)geometries.add(g);for(const m of resources.ms)materials.add(m);for(const t of resources.ts)textures.add(t)
  root.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true}})
  authoredArena=root;authoredGate=gate;root.name='Blender_authored_arena';scene.add(root)
  gate.visible=roomLocation(room).kind==='gate'
  masonry.visible=false;arcade.visible=false;proceduralGateArch.visible=false
  host.dataset.stageAsset='ready';host.dataset.stageAssetMeshes=String(resources.meshes);host.dataset.stageAssetTriangles=String(resources.triangles)
  host.dataset.stageResources=`${geometries.size}/${materials.size}/${textures.size}`
  host.dispatchEvent(new CustomEvent('stage-asset-loaded',{detail:{url:arenaUrl,meshes:resources.meshes,triangles:resources.triangles,authoring:'Blender'}}))
  requestPaint()
 },undefined,()=>{if(!disposed){host.dataset.stageAsset='failed';host.dataset.stageAssetError='arena_glb_unavailable'}})
 // Reuse one radial texture for real light-catching haze, torch bloom and ground glow.
 const glowCanvas=document.createElement('canvas');glowCanvas.width=glowCanvas.height=128
 const glowContext=glowCanvas.getContext('2d'),gradient=glowContext.createRadialGradient(64,64,0,64,64,64)
 gradient.addColorStop(0,'rgba(255,255,255,.65)');gradient.addColorStop(.18,'rgba(255,255,255,.26)');gradient.addColorStop(.55,'rgba(255,255,255,.07)');gradient.addColorStop(1,'rgba(255,255,255,0)')
 glowContext.fillStyle=gradient;glowContext.fillRect(0,0,128,128)
 const glowTexture=new T.CanvasTexture(glowCanvas);textures.add(glowTexture)
 const torchGlow=material(new T.SpriteMaterial({map:glowTexture,color:0xffb65d,blending:T.AdditiveBlending,depthWrite:false,opacity:.48,toneMapped:false}))
 for(const [x,z]of [[-3.8,-2.1],[3.8,-2.1],[-2.75,.7]]){
  const glow=new T.Sprite(torchGlow);glow.position.set(x,1.34,z);glow.scale.set(1.35,1.75,1);scene.add(glow)
  box(bronze,x,.96,z,.17,.36,.18)
  const fire=mesh(geometry(new T.OctahedronGeometry(.09)),warm,x,1.24,z);fire.scale.y=2;fire.castShadow=false
  const torch=new T.PointLight(0xffb05f,5.2,3.6,2);torch.position.set(x,1.3,z);scene.add(torch)
 }
 const hazeMaterial=material(new T.MeshBasicMaterial({map:glowTexture,color:0x9fc3d2,transparent:true,opacity:.12,blending:T.AdditiveBlending,depthWrite:false,side:T.DoubleSide}))
 const hazeGeometry=geometry(new T.PlaneGeometry(1,1))
 for(let i=0;i<3;i++){
  const haze=mesh(hazeGeometry,hazeMaterial,-3+i*2.7,2.8,-1.9-i*.35);haze.scale.set(1.3,6,1);haze.rotation.set(0,-.42,-.4);haze.castShadow=false;haze.receiveShadow=false
 }
 // Shallow water with static, narrow glints: no continuous shader or render loop.
 const water=mesh(geometry(new T.PlaneGeometry(8.65,5.65)),material(new T.MeshStandardMaterial({color:0x1f6773,roughness:.24,metalness:.48,transparent:true,opacity:.54,depthWrite:false})),0,.108,.07,gateWater)
 water.rotation.x=-Math.PI/2;water.castShadow=false
 const glint=material(new T.MeshBasicMaterial({color:0x79b6ba,transparent:true,opacity:.21,depthWrite:false}))
 for(let i=0;i<7;i++){
  const ring=mesh(geometry(new T.RingGeometry(.24+i*.065,.25+i*.065,32)),glint,(i%2?1:-1)*(3.65+(i%3)*.13),.116,-1.25+i*.59,gateWater)
  ring.rotation.x=-Math.PI/2;ring.scale.y=.48;ring.castShadow=false;ring.receiveShadow=false
 }
 const candleGeometry=geometry(new T.CylinderGeometry(.055,.07,.17,6))
 const flameGeometry=geometry(new T.OctahedronGeometry(.10,0))
 const wickMaterial=material(new T.MeshStandardMaterial({color:0xc3a97b,roughness:1}))
 for(const [x,z]of [[-1.53,-1.18],[1.53,-1.18],[-3.02,.46],[2.95,.81]]){
  const y=z<0?1.13:.26
  box(bronze,x,y-.15,z,.17,.06,.29,gateArchitecture)
  box(iron,x,y-.24,z-.09,.065,.27,.065,gateArchitecture)
  mesh(candleGeometry,wickMaterial,x,y-.025,z,gateArchitecture)
  const flame=mesh(flameGeometry,warm,x,y+.14,z,gateArchitecture);flame.scale.set(.65,1.9,.65);flame.castShadow=false
  const core=mesh(flameGeometry,ember,x,y+.12,z+.01,gateArchitecture);core.scale.set(.28,1.05,.28);core.castShadow=false
  const light=new T.PointLight(0xffa34e,5.0,2.65,2);light.position.set(x,y+.28,z+.16);gateArchitecture.add(light)
 }
 // Authored role silhouettes are built once. Travel only toggles groups and colors;
 // each role's repeated box topology is one instanced draw, with shared materials.
 const sceneryGroups={},sceneryMaterial=material(new T.MeshStandardMaterial({color:0xffffff,roughness:.88,metalness:.06}))
 const signal=material(new T.MeshStandardMaterial({color:0x94cfff,emissive:0x69b6ff,emissiveIntensity:1.7,roughness:.4,metalness:.25}))
 const rod=geometry(new T.CylinderGeometry(1,1,1,12))
 const orbit=geometry(new T.TorusGeometry(1,.045,5,32))
 const cap=geometry(new T.ConeGeometry(1,1,4))
 const locationLight=new T.PointLight(0xffba65,6,5,2);locationLight.position.set(-1.5,1.7,-.8);scene.add(locationLight)
 function dressing(kind,build){
  const group=new T.Group(),parts=[];group.name='scenery:'+kind;group.visible=false;scene.add(group);sceneryGroups[kind]=group
  const prop=(x,y,z,sx,sy,sz,tint,ry=0,rz=0)=>parts.push({x,y,z,sx,sy,sz,tint,ry,rz})
  build(group,prop)
  const batch=new T.InstancedMesh(cube,sceneryMaterial,parts.length)
  for(let i=0;i<parts.length;i++){
   const p=parts[i];scratch.position.set(p.x,p.y,p.z);scratch.scale.set(p.sx,p.sy,p.sz);scratch.rotation.set(0,p.ry,p.rz);scratch.updateMatrix()
   batch.setMatrixAt(i,scratch.matrix);batch.setColorAt(i,color.set(p.tint))
  }
  batch.instanceMatrix.needsUpdate=true;batch.instanceColor.needsUpdate=true;batch.computeBoundingSphere();batch.castShadow=true;batch.receiveShadow=true;group.add(batch)
 }
 dressing('harbor',(group,p)=>{
  p(0,.39,-1.65,5.6,.4,1.15,0x637c7c)
  for(const side of [-1,1]){
   p(side*2.4,1.26,-1.65,.18,1.65,.18,0x9c8e73)
   p(side*2.4,2.16,-1.65,.42,.16,.42,0xb5aa8e)
   for(let i=0;i<2;i++)p(side*(2.3-i*.55),.4+i*.19,-.55,.49,.48,.48,i?0x907d58:0x616e63,.04*side)
  }
  p(0,.23,-.8,2.2,.14,.35,0x96a3a0);p(0,.18,-.48,2.6,.1,.3,0x7b8d89)
  p(0,1.77,-1.85,3.4,.11,.11,0xc5b68f)
 })
 dressing('archive',(group,p)=>{
  for(const side of [-1,1]){
   const x=side*1.64
   for(const edge of [-1,1])p(x+edge*.57,1.33,-1.55,.13,2.3,.47,0x64513e)
   for(let row=0;row<4;row++){
    const y=.39+row*.55;p(x,y,-1.55,1.28,.09,.5,0x92764e)
    for(let i=0;i<6;i++)p(x-.45+i*.18,y+.22,-1.47,.125,.29+(i%3)*.035,.28,[0x668383,0x9f7765,0xc1ad79][(i+row)%3],0,(i%3-1)*.025)
   }
  }
  p(0,.70,-.68,1.6,.14,.78,0x9f8159)
  for(const side of [-1,1])p(side*.6,.42,-.68,.12,.48,.52,0x65533c)
  for(const side of [-1,1])p(side*.16,.81,-.64,.32,.04,.43,0xd1c9a8,0,side*.12)
 })
 dressing('market',(group,p)=>{
  for(const side of [-1,1]){
   const x=side*1.92
   for(const edge of [-1,1])p(x+edge*.61,1.07,-1.3,.09,1.8,.1,0xa18b5d)
   p(x,.66,-1.1,1.4,.12,.72,0xb49b6a)
   for(const edge of [-1,1])p(x+edge*.38,1.99,-1.3,.9,.1,.98,side<0?0xa55c54:0x6c9687,0,edge*-.18)
   for(let i=0;i<3;i++)p(x-.39+i*.4,.82,-1.04,.28,.19,.3,[0xc3a26d,0x818c58,0xabc2a0][i])
  }
  p(-2.8,.4,.35,.55,.47,.55,0x8e7750);p(2.9,.4,.22,.5,.47,.65,0xb19a65)
 })
 dressing('forge',(group,p)=>{
  p(-1.66,.98,-1.55,1.6,1.65,.92,0x4f5556)
  p(-1.66,2.36,-1.7,.65,1.2,.55,0x3a4549);p(-1.66,3,-1.7,.9,.13,.79,0x66716e)
  p(-1.66,.83,-1.07,.87,.73,.07,0x161e23)
  box(warm,-1.66,.72,-1.01,.61,.32,.045,group)
  p(1.25,.64,-.94,.32,.88,.34,0x5c6264);p(1.25,1.08,-.94,1.1,.2,.52,0xa2a9a1)
  p(1.74,1.04,-.94,.36,.1,.34,0x8d9793);p(1.25,.25,-.94,.85,.12,.67,0x6c7471)
  p(2.73,.55,-1.72,.59,.73,.6,0x8b7256)
 })
 dressing('observatory',(group,p)=>{
  p(-1.9,.36,-1.38,1.1,.35,1.05,0x727d8e);p(-1.9,.83,-1.38,.24,.64,.24,0x9c946d)
  for(let i=0;i<3;i++){
   const ring=mesh(orbit,bronze,-1.9,1.75,-1.38,group);ring.scale.setScalar(.68);ring.rotation.set(i*.65,.3+i*.6,.2)
  }
  const core=mesh(flameGeometry,signal,-1.9,1.75,-1.38,group);core.scale.setScalar(1.6)
  p(1.1,.9,-1.4,.16,1.4,.2,0xa39874)
  for(const side of [-1,1])p(1.1+side*.3,.49,-1.4,.11,.69,.16,0x9a9579,0,side*-.45)
  const telescope=mesh(rod,iron,1.1,1.68,-1.4,group);telescope.scale.set(.17,1.9,.17);telescope.rotation.z=-1.03
  const lens=mesh(rod,signal,1.94,2.18,-1.4,group);lens.scale.set(.177,.05,.177);lens.rotation.z=-1.03
  p(0,.24,-.48,1.6,.09,.8,0x435b80)
 })
 dressing('sanctuary',(group,p)=>{
  for(const side of [-1,1]){
   p(side*1.95,1.15,-1.55,.15,1.98,.15,0x83917c)
   p(side*.95,2.26,-1.55,2.05,.1,1.5,0x91a388,0,side*-.18)
   p(side*2,.44,-.25,.55,.3,1.05,0xa79a79)
  }
  p(0,.37,-1.62,1.55,.4,.7,0xaa9c83);p(0,.61,-1.58,1.48,.09,.66,0xd2c1a0)
  p(0,.77,-.45,.68,.13,.56,0xa59167)
  const lantern=mesh(flameGeometry,warm,0,1.64,-1.35,group);lantern.scale.set(1.35,2.3,1.35)
 })
 dressing('spire',(group,p)=>{
  p(0,.39,-1.62,2.1,.4,1.3,0x6b677d);p(0,1.56,-1.62,1.35,1.95,.94,0x535b72)
  p(0,2.78,-1.62,.91,.66,.66,0x8c819a)
  const crown=mesh(cap,bronze,0,3.37,-1.62,group);crown.scale.set(.7,.7,.7);crown.rotation.y=Math.PI/4
  box(signal,0,1.72,-1.12,.10,1.95,.04,group)
  for(const side of [-1,1]){p(side*1.8,.55,-1.3,.52,.75,.55,0x817d90);p(side*1.8,1.03,-1.3,.75,.13,.71,0xa698aa)}
  p(0,.22,-.65,2.5,.14,.32,0x89849a);p(0,.17,-.34,2.9,.09,.3,0x777a8c)
 })
 dressing('branch',(group,p)=>{
  for(let i=0;i<4;i++)p(-2.4+i*1.55,.18,-1.5+(i%2)*.55,.9,.1,.55,0x879b8c,(i%2-.5)*.28)
  for(const side of [-1,1]){
   p(side*2.62,.87,-1.64,.4,1.4,.43,0x5b7d73,0,side*.08)
   p(side*2.62,1.64,-1.64,.65,.15,.65,0x8c9d86)
   for(let i=0;i<3;i++)p(side*(2.7-i*.23),.25+i*.05,-.6+i*.3,.36,.18,.29,0x637c70,i*.3)
  }
  p(0,.82,-1.75,.11,1.3,.13,0x9f9b79);p(.3,1.34,-1.75,.79,.24,.12,0xbbba92,0,.12)
 })
 function updateScenery(place){
  const key=place.kind+':'+place.id
  if(key===lastLocation)return false
  lastLocation=key
  const gate=place.kind==='gate',palette=SCENERY[place.kind]
  gateArchitecture.visible=gate;gateWater.visible=gate;masonry.count=gate?blocks.length:floorBlockCount
  if(authoredGate)authoredGate.visible=gate
  for(const [kind,group]of Object.entries(sceneryGroups))group.visible=kind===place.kind
  ambient.color.set(palette.sky);moon.color.set(palette.key);rim.color.set(palette.rim)
  locationLight.visible=!gate;locationLight.color.set(palette.glow);locationLight.intensity=place.kind==='forge'?9:5
  locationLight.position.set(place.kind==='forge'?-1.66:0,place.kind==='spire'?2.2:1.7,-.8)
  signal.color.set(palette.glow);signal.emissive.set(palette.glow)
  return true
 }
 // Each participant uses shared small geometries, with persistent seat-colored materials.
 const baseGeometry=geometry(new T.CylinderGeometry(.27,.29,.045,24))
 const ringGeometry=geometry(new T.TorusGeometry(.29,.025,6,32))
 const cloakGeometry=geometry(new T.CylinderGeometry(.13,.25,.47,12,1,true,Math.PI/2,Math.PI))
 const hoodGeometry=geometry(new T.SphereGeometry(.108,16,12))
 const faceGeometry=geometry(new T.SphereGeometry(.055,10,8))
 const staffGeometry=geometry(new T.CylinderGeometry(.014,.021,.92,7))
 const shieldGeometry=geometry(new T.CylinderGeometry(.115,.115,.035,8))
 const spearGeometry=geometry(new T.ConeGeometry(.045,.14,4))
 const auraGeometry=geometry(new T.RingGeometry(.35,.40,48))
 const limbGeometry=geometry(new T.CylinderGeometry(.045,.052,.29,8))
 const shoulderGeometry=geometry(new T.SphereGeometry(.086,10,7))
 const torsoGeometry=geometry(new T.SphereGeometry(.155,14,10))
 const metalBase=material(new T.MeshStandardMaterial({color:0x35494a,metalness:.6,roughness:.5}))
 const skin=material(new T.MeshStandardMaterial({color:0xd2b898,roughness:.76}))
 const activeGold=material(new T.MeshBasicMaterial({color:0xffd68a,toneMapped:false}))
 const palette=[...SEATS,ENEMY].map(c=>({cloth:material(new T.MeshStandardMaterial({color:c,emissive:c,emissiveIntensity:.025,roughness:.81,metalness:.025})),ring:material(new T.MeshBasicMaterial({color:c,toneMapped:false})),halo:material(new T.MeshBasicMaterial({map:glowTexture,color:c,transparent:true,blending:T.AdditiveBlending,opacity:.46,depthWrite:false,toneMapped:false})),active:activeGold}))
 const figures=new T.Group(),figurePool=[];let numericOrigin=15,numericScale=.135;scene.add(figures)
 function makeMiniature(){
  const group=new T.Group(),shade=palette[0]
  const base=mesh(baseGeometry,metalBase,0,.027,0,group);base.castShadow=false
  const ring=mesh(ringGeometry,shade.ring,0,.059,0,group);ring.rotation.x=-Math.PI/2;ring.castShadow=false
  const cloak=mesh(cloakGeometry,shade.cloth,0,.42,-.04,group);cloak.scale.set(1,.95,.68)
  const torso=mesh(torsoGeometry,iron,0,.58,.025,group);torso.scale.set(1,1.1,.82)
  const hood=mesh(hoodGeometry,shade.cloth,0,.85,0,group)
  const face=mesh(faceGeometry,skin,0,.84,.102,group);face.scale.set(.9,1.15,.48)
  const hair=mesh(hoodGeometry,black,0,.925,-.005,group);hair.scale.set(.97,.33,.97)
  const chin=mesh(faceGeometry,skin,0,.795,.113,group);chin.scale.set(.62,.55,.28)
  for(const side of [-1,1]){
   const leg=mesh(limbGeometry,iron,side*.082,.2,.02+side*.035,group);leg.scale.set(.82,.86,.82);leg.rotation.x=side*.19
   const boot=box(black,side*.084,.092,.065+side*.06,.10,.09,.16,group)
   const shoulder=mesh(shoulderGeometry,bronze,side*.17,.67,.015,group);shoulder.scale.set(1,.8,1)
   const arm=mesh(limbGeometry,shade.cloth,side*.195,.52,.02,group);arm.rotation.z=side*(side<0?.32:.12);arm.rotation.x=side*.14
   const hand=mesh(faceGeometry,skin,side*.22,.37,.025,group);hand.scale.set(.60,.65,.60)
  }
  const belt=mesh(torsoGeometry,bronze,0,.46,.025,group);belt.scale.set(1.03,.18,.84)
  const staff=mesh(staffGeometry,bronze,.27,.53,.035,group);staff.rotation.z=-.12
  const shield=mesh(shieldGeometry,iron,-.23,.52,.11,group);shield.rotation.x=Math.PI/2;shield.scale.set(1.3,1,1.3)
  const spear=mesh(spearGeometry,iron,.32,1.05,.035,group)
  const blade=box(iron,.245,.65,.11,.045,.53,.025,group);blade.rotation.z=-.1
  const guard=box(bronze,.22,.39,.11,.17,.027,.045,group)
  const clasp=mesh(faceGeometry,bronze,0,.68,.135,group);clasp.scale.set(.37,.37,.28)
  const aura=mesh(auraGeometry,shade.ring,0,.01,0,group);aura.rotation.x=-Math.PI/2;aura.castShadow=false
  const halo=mesh(hazeGeometry,shade.halo,0,.006,0,group);halo.rotation.x=-Math.PI/2;halo.scale.setScalar(1.5);halo.castShadow=halo.receiveShadow=false
  // The cloak and body carry the figure's contact shadow; small gear need no shadow draw.
  for(const part of group.children)if(part.isMesh)part.castShadow=false
  cloak.castShadow=torso.castShadow=true
  figures.add(group);return {group,ring,cloak,hood,hair,torso,staff,shield,spear,blade,guard,clasp,aura,halo}
 }
 function miniature(actor,index){
  const figure=figurePool[index]??(figurePool[index]=makeMiniature()),enemy=actor.side!=='party',shade=enemy?palette[4]:palette[actor.seat%4]
  const {group,ring,cloak,hood,hair,torso,staff,shield,spear,blade,guard,clasp,aura,halo}=figure,pos=displayPosition(actor,index,numericOrigin,numericScale)
  group.visible=true;group.name=actor.id;group.position.set(pos.x,FLOOR+.025,pos.z);group.rotation.set(0,enemy?-.35:.32,0);group.scale.setScalar(1.12)
  ring.material=actor.active?shade.active:shade.ring;cloak.material=shade.cloth;hood.material=enemy?iron:actor.seat===1?skin:shade.cloth;hair.visible=!enemy&&actor.seat===1;staff.material=enemy?iron:bronze
  torso.material=enemy?iron:metalBase;halo.material=shade.halo
  const martial=enemy||['fighter','paladin','barbarian','rogue','ranger','monk'].includes(actor.classId)||(!actor.classId&&actor.seat<2)
  staff.visible=!martial;spear.visible=false;blade.visible=guard.visible=martial
  shield.visible=enemy||actor.seat===1;clasp.visible=!enemy;aura.visible=actor.active;aura.material=activeGold
  if(actor.dead||actor.hp===0){group.rotation.z=-Math.PI/2;group.position.y=FLOOR+.22}
 }
 function paint(){frame=0;if(disposed||lost||!host.isConnected)return;renderer.shadowMap.needsUpdate=true;renderer.render(scene,camera);renders++;host.dataset.stageRenders=String(renders);host.dataset.stageDrawCalls=String(renderer.info.render.calls);host.dataset.stageGpuGeometries=String(renderer.info.memory.geometries)}
 function requestPaint(){if(!frame&&!disposed&&!lost)frame=requestAnimationFrame(paint)}
 function resize(){
  if(disposed)return
  const width=host.clientWidth,height=host.clientHeight;if(width<1||height<1)return
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.5));renderer.setSize(Math.round(width),Math.round(height),false)
  const halfHeight=Math.max(2.45,2.45*height/Math.max(width*.70,1)),halfWidth=halfHeight*width/height
  // Keep the living figures in the left tactical field, clear of the 86px dice overlay.
  const shift=halfWidth*(width<540?.27:.18)
  camera.left=-halfWidth+shift;camera.right=halfWidth+shift;camera.top=halfHeight;camera.bottom=-halfHeight;camera.updateProjectionMatrix();requestPaint()
 }
 const observer=new ResizeObserver(resize);observer.observe(host)
 function onLost(event){event.preventDefault();lost=true;if(frame){cancelAnimationFrame(frame);frame=0}host.dataset.stageRenderer='context-lost';fallback.style.display='flex';canvas.style.visibility='hidden';fallbackUpdate(roomActors(room))}
 function onRestored(){if(disposed)return;lost=false;host.dataset.stageRenderer='webgl';fallback.style.display='none';canvas.style.visibility='visible';resize()}
 canvas.addEventListener('webglcontextlost',onLost)
 canvas.addEventListener('webglcontextrestored',onRestored)
 function update(value){
  if(disposed)return
  room=value||{};const actors=roomActors(room),key=JSON.stringify(actors)
  canvas.setAttribute('aria-label',describe(actors));fallbackUpdate(actors)
  const sceneryChanged=updateScenery(locationData())
  if(key===lastKey){if(sceneryChanged)requestPaint();return}lastKey=key
  const coordinates=actors.map(a=>a.position).filter(p=>typeof p==='number'&&Number.isFinite(p))
  if(coordinates.length){const lo=Math.min(...coordinates),hi=Math.max(...coordinates);numericOrigin=(lo+hi)/2;numericScale=5.4/Math.max(40,hi-lo)}
  for(let i=actors.length;i<figurePool.length;i++)figurePool[i].group.visible=false
  actors.forEach(miniature);host.dataset.stageFigures=String(actors.length);host.dataset.stageFigureSlots=String(figurePool.length)
  host.dataset.stageResources=`${geometries.size}/${materials.size}/${textures.size}`;requestPaint()
 }
 function dispose(){
  if(disposed)return;disposed=true;observer.disconnect();if(frame)cancelAnimationFrame(frame)
  canvas.removeEventListener('webglcontextlost',onLost);canvas.removeEventListener('webglcontextrestored',onRestored)
  scene.traverse(o=>{if(o.isInstancedMesh)o.dispose();if(o.isLight&&o.shadow)o.shadow.dispose()})
  for(const g of geometries)g.dispose();for(const m of materials)m.dispose();for(const t of textures){t.dispose();t.image?.close?.()}
  renderer.dispose();renderer.forceContextLoss();canvas.remove();fallback.remove()
  if(ownsPosition&&host.style.position==='relative')host.style.position=previousPosition
  authoredArena=null;authoredGate=null
  for(const name of ['stageRenderer','stageFigures','stageRenders','stageDrawCalls','stageLocation','stageScenery','stageFigureSlots','stageResources','stageGpuGeometries','stageAsset','stageAssetUrl','stageAssetMeshes','stageAssetTriangles','stageAssetError'])delete host.dataset[name]
 }
 resize();update({})
 return {update,dispose}
}

function roomActors(room){
 const seats=Array.isArray(room.seats)?room.seats:[]
 const combat=room.combat,participants=Array.isArray(combat?.participants)?combat.participants:null
 const active=participants?combat.active:room.turn_floor
 if(participants)return participants.map((p,i)=>{
  const seat=seats.find(s=>s.player_id===p.id||s.actor_id===p.id),seatIndex=Number(seat?.seat_index)
  return {id:String(p.id),name:String(p.name||seat?.hero_name||''),side:p.side,classId:seat?.class_id,seat:Number.isFinite(seatIndex)?Math.max(0,seatIndex-1):i%4,position:p.position,hp:p.hp,dead:p.dead===true,active:p.id===active}
 })
 return seats.filter(s=>s.player_id).map((s,i)=>({id:String(s.player_id),name:String(s.hero_name||s.actor?.hero_name||''),side:'party',classId:s.class_id,seat:Number.isFinite(Number(s.seat_index))?Math.max(0,Number(s.seat_index)-1):i%4,active:s.player_id===active}))
}
function displayPosition(actor,index,origin,scale){
 const p=actor.position
 if(typeof p==='number'&&Number.isFinite(p))return {x:(p-origin)*scale,z:actor.side==='party'?.70+(actor.seat%2)*.38:-.15-(index%2)*.30}
 if(p&&typeof p==='object'&&Number.isFinite(p.x)&&Number.isFinite(p.z??p.y))return {x:clamp(p.x/5*.67,-2.7,2.7),z:clamp((p.z??p.y)/5*.67,-.3,1.65)}
 const spots=[[-1.55,1.30],[-.48,.62],[.55,1.28],[1.55,.65]]
 const [x,z]=spots[actor.seat%4];return {x,z}
}
