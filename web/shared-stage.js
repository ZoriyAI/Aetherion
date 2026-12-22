import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'

// A presentation adapter: coordinates and identities come from the room;
// architecture is scenery, never a source of actions, distances, or combat state.
const SEATS=[0x4fc99a,0xedc774,0xbb91e8,0x72b8ee]
const ENEMY=0xc87666
const FLOOR=.16
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n))
const lang=()=>document.documentElement.lang.startsWith('ru')?'ru':'en'

export function mountSharedStage(host){
 if(!host||typeof host.append!=='function')throw new TypeError('Shared stage requires a host element')
 let disposed=false,lost=false,frame=0,lastKey='',room={},renders=0,renderer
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
  const names=actors.map(a=>a.name).filter(Boolean).join(', ')
  return lang()==='ru'?`Затопленные каменные ворота. ${names||'Пустой игровой стол.'}`:`Flooded stone gate. ${names||'The tabletop is empty.'}`
 }
 function fallbackUpdate(actors){fallback.setAttribute('aria-label',describe(actors));fallback.textContent=(lang()==='ru'?'Визуальная сцена недоступна.':'The visual scene is unavailable.')+(actors.length?' '+actors.map(a=>a.name).filter(Boolean).join(' · '):'')}
 try{renderer=new T.WebGLRenderer({alpha:true,antialias:true,powerPreference:'low-power'})}
 catch(error){
  host.dataset.stageRenderer='fallback';fallback.style.display='flex'
  return {update(value){if(disposed)return;room=value||{};const actors=roomActors(room);fallbackUpdate(actors);host.dataset.stageFigures=String(actors.length)},dispose(){if(disposed)return;disposed=true;fallback.remove();if(ownsPosition&&host.style.position==='relative')host.style.position=previousPosition;delete host.dataset.stageRenderer;delete host.dataset.stageFigures}}
 }
 const canvas=renderer.domElement
 canvas.style.cssText='position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;border-radius:inherit'
 canvas.setAttribute('role','img');host.append(canvas)
 renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.5))
 renderer.setClearColor(0x071016,0)
 renderer.outputColorSpace=T.SRGBColorSpace
 renderer.toneMapping=T.ACESFilmicToneMapping
 renderer.toneMappingExposure=1.04
 renderer.shadowMap.enabled=true
 renderer.shadowMap.type=T.PCFSoftShadowMap
 renderer.shadowMap.autoUpdate=false
 host.dataset.stageRenderer='webgl'
 const scene=new T.Scene()
 scene.fog=new T.FogExp2(0x08151b,.024)
 const camera=new T.OrthographicCamera(-7,7,3,-3,.1,65)
 camera.position.set(10,10.3,13)
 camera.lookAt(0,1.13,0)
 scene.add(new T.HemisphereLight(0x9bdcdd,0x101316,.83))
 const moon=new T.DirectionalLight(0xc0e7ec,2.25)
 moon.position.set(-3,8,3);moon.castShadow=true
 moon.shadow.mapSize.set(512,512)
 moon.shadow.camera.left=-5;moon.shadow.camera.right=5;moon.shadow.camera.top=5;moon.shadow.camera.bottom=-5
 moon.shadow.camera.near=.5;moon.shadow.camera.far=22
 moon.shadow.normalBias=.035;moon.shadow.bias=-.00025
 scene.add(moon)
 const rim=new T.DirectionalLight(0x4a8eaa,1.55);rim.position.set(3,3,-5);scene.add(rim)
 const surface=document.createElement('canvas');surface.width=surface.height=128
 const ctx=surface.getContext('2d'),pixels=ctx.createImageData(128,128)
 let grain=193
 for(let i=0;i<pixels.data.length;i+=4){grain=(Math.imul(grain,1664525)+1013904223)>>>0;const value=195+(grain%43);pixels.data.set([value,value,value,255],i)}
 ctx.putImageData(pixels,0,0);ctx.strokeStyle='rgba(45,57,53,.28)';ctx.lineWidth=1
 for(let i=0;i<7;i++){ctx.beginPath();ctx.moveTo(i*21,0);ctx.lineTo(i*18+8,31);ctx.lineTo(i*20+2,43);ctx.stroke()}
 const stoneTexture=new T.CanvasTexture(surface);stoneTexture.colorSpace=T.SRGBColorSpace;textures.add(stoneTexture)
 const stone=material(new T.MeshStandardMaterial({color:0xc2cec7,map:stoneTexture,roughness:.98,metalness:.03}))
 const archStone=material(new T.MeshStandardMaterial({color:0x667e78,map:stoneTexture,roughness:.98}))
 const darkStone=material(new T.MeshStandardMaterial({color:0x263c3d,roughness:.94}))
 const bronze=material(new T.MeshStandardMaterial({color:0x80623b,metalness:.75,roughness:.45}))
 const iron=material(new T.MeshStandardMaterial({color:0x4e6468,metalness:.72,roughness:.43}))
 const warm=material(new T.MeshStandardMaterial({color:0xffb551,emissive:0xff771b,emissiveIntensity:2.4,roughness:1}))
 const ember=material(new T.MeshBasicMaterial({color:0xffedb0}))
 const black=material(new T.MeshStandardMaterial({color:0x0d171a,roughness:1}))
 const cube=geometry(new RoundedBoxGeometry(1,1,1,1,.025))
 const scratch=new T.Object3D(),color=new T.Color()
 const blocks=[]
 function block(x,y,z,sx,sy,sz,shade=0,ry=0){blocks.push({x,y,z,sx,sy,sz,shade,ry})}
 function mesh(g,m,x=0,y=0,z=0,parent=scene){const o=new T.Mesh(g,m);o.position.set(x,y,z);o.castShadow=true;o.receiveShadow=true;parent.add(o);return o}
 function box(m,x,y,z,sx,sy,sz,parent=scene){const o=mesh(cube,m,x,y,z,parent);o.scale.set(sx,sy,sz);return o}
 // A cut-away island makes this read as a tabletop miniature, not a landscape.
 box(darkStone,0,-.20,0,7.55,.55,5.05)
 box(bronze,0,-.41,0,7.65,.045,5.15)
 box(black,0,-.47,0,7.8,.08,5.28)
 for(let x=0;x<10;x++)for(let z=0;z<7;z++){
  const n=(x*17+z*23)%19
  if((x===0&&z>4)||(x===9&&z<2)||(x===8&&z===6))continue
  block((x-4.5)*.73,FLOOR-.055+(n===3?.025:0),(z-3)*.69,.704,.13,.659,n,((n%3)-1)*.008)
 }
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
 mesh(geometry(arch),archStone)
 // An old iron portcullis, lifted into the darkness of the gate.
 for(let i=-4;i<=4;i++)box(iron,i*.22,FLOOR+2.25,-1.86,.025,.57,.025)
 box(bronze,0,FLOOR+2.05,-1.83,1.95,.045,.045)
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
  color.setHSL(.46+(b.shade%4)*.013,.055+(b.shade%3)*.018,.30+(b.shade%7)*.031);masonry.setColorAt(i,color)
 })
 masonry.instanceMatrix.needsUpdate=true;masonry.instanceColor.needsUpdate=true;masonry.computeBoundingSphere();masonry.castShadow=true;masonry.receiveShadow=true;scene.add(masonry)
 // Shallow water with static, narrow glints: no continuous shader or render loop.
 const water=mesh(geometry(new T.PlaneGeometry(8.65,5.65)),material(new T.MeshStandardMaterial({color:0x1f6773,roughness:.24,metalness:.48,transparent:true,opacity:.54,depthWrite:false})),0,.108,.07)
 water.rotation.x=-Math.PI/2;water.castShadow=false
 const glint=material(new T.MeshBasicMaterial({color:0x79b6ba,transparent:true,opacity:.21,depthWrite:false}))
 for(let i=0;i<7;i++){
  const ring=mesh(geometry(new T.RingGeometry(.24+i*.065,.25+i*.065,32)),glint,(i%2?1:-1)*(3.65+(i%3)*.13),.116,-1.25+i*.59)
  ring.rotation.x=-Math.PI/2;ring.scale.y=.48;ring.castShadow=false;ring.receiveShadow=false
 }
 const candleGeometry=geometry(new T.CylinderGeometry(.055,.07,.17,6))
 const flameGeometry=geometry(new T.OctahedronGeometry(.10,0))
 const wickMaterial=material(new T.MeshStandardMaterial({color:0xc3a97b,roughness:1}))
 for(const [x,z]of [[-1.53,-1.18],[1.53,-1.18],[-3.02,.46],[2.95,.81]]){
  const y=z<0?1.13:.26
  box(bronze,x,y-.15,z,.17,.06,.29)
  box(iron,x,y-.24,z-.09,.065,.27,.065)
  mesh(candleGeometry,wickMaterial,x,y-.025,z)
  const flame=mesh(flameGeometry,warm,x,y+.14,z);flame.scale.set(.65,1.9,.65);flame.castShadow=false
  const core=mesh(flameGeometry,ember,x,y+.12,z+.01);core.scale.set(.28,1.05,.28);core.castShadow=false
  const light=new T.PointLight(0xffa34e,5.0,2.65,2);light.position.set(x,y+.28,z+.16);scene.add(light)
 }
 // Each participant uses shared small geometries, with persistent seat-colored materials.
 const baseGeometry=geometry(new T.CylinderGeometry(.24,.27,.055,16))
 const ringGeometry=geometry(new T.TorusGeometry(.235,.018,4,24))
 const cloakGeometry=geometry(new T.CylinderGeometry(.075,.19,.39,8))
 const hoodGeometry=geometry(new T.SphereGeometry(.115,10,7))
 const faceGeometry=geometry(new T.SphereGeometry(.065,8,6))
 const staffGeometry=geometry(new T.CylinderGeometry(.014,.018,.65,5))
 const shieldGeometry=geometry(new T.CylinderGeometry(.115,.115,.035,8))
 const spearGeometry=geometry(new T.ConeGeometry(.045,.14,4))
 const auraGeometry=geometry(new T.RingGeometry(.28,.34,32))
 const metalBase=material(new T.MeshStandardMaterial({color:0x35494a,metalness:.6,roughness:.5}))
 const skin=material(new T.MeshStandardMaterial({color:0xc0a387,roughness:.9}))
 const palette=[...SEATS,ENEMY].map(c=>({cloth:material(new T.MeshStandardMaterial({color:c,roughness:.9,metalness:.02})),ring:material(new T.MeshBasicMaterial({color:c})),active:material(new T.MeshStandardMaterial({color:c,emissive:c,emissiveIntensity:.7,roughness:.6}))}))
 let figures=new T.Group(),numericOrigin=15,numericScale=.135;scene.add(figures)
 function miniature(actor,index){
  const enemy=actor.side!=='party',shade=enemy?palette[4]:palette[actor.seat%4]
  const group=new T.Group();group.name=actor.id
  const pos=displayPosition(actor,index,numericOrigin,numericScale)
  group.position.set(pos.x,FLOOR+.025,pos.z)
  group.rotation.y=enemy?-.35:.32
  const base=mesh(baseGeometry,metalBase,0,.027,0,group);base.castShadow=false
  const ring=mesh(ringGeometry,actor.active?shade.active:shade.ring,0,.059,0,group);ring.rotation.x=-Math.PI/2;ring.castShadow=false
  mesh(cloakGeometry,shade.cloth,0,.27,0,group)
  mesh(hoodGeometry,shade.cloth,0,.54,0,group)
  const face=mesh(faceGeometry,black,0,.535,.080,group);face.scale.set(1,1.08,.5)
  const chin=mesh(faceGeometry,skin,0,.505,.100,group);chin.scale.set(.60,.45,.25)
  const staff=mesh(staffGeometry,enemy?iron:bronze,.20,.37,.015,group);staff.rotation.z=-.12
  if(enemy){const shield=mesh(shieldGeometry,iron,-.17,.30,.07,group);shield.rotation.x=Math.PI/2;mesh(spearGeometry,iron,.235,.75,.015,group)}
  else{const clasp=mesh(faceGeometry,bronze,0,.40,.105,group);clasp.scale.set(.34,.34,.28)}
  if(actor.dead||actor.hp===0){group.rotation.z=-Math.PI/2;group.position.y=FLOOR+.22}
  if(actor.active){const aura=mesh(auraGeometry,shade.ring,0,.01,0,group);aura.rotation.x=-Math.PI/2;aura.castShadow=false}
  figures.add(group)
 }
 function paint(){frame=0;if(disposed||lost||!host.isConnected)return;renderer.shadowMap.needsUpdate=true;renderer.render(scene,camera);renders++;host.dataset.stageRenders=String(renders);host.dataset.stageDrawCalls=String(renderer.info.render.calls)}
 function requestPaint(){if(!frame&&!disposed&&!lost)frame=requestAnimationFrame(paint)}
 function resize(){
  if(disposed)return
  const width=host.clientWidth,height=host.clientHeight;if(width<1||height<1)return
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.5));renderer.setSize(Math.round(width),Math.round(height),false)
  const halfHeight=3.27,halfWidth=halfHeight*width/height
  // Leave room for the independently mounted dice tray at the right edge.
  const shift=halfWidth*.20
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
  if(key===lastKey)return;lastKey=key
  const coordinates=actors.map(a=>a.position).filter(p=>typeof p==='number'&&Number.isFinite(p))
  if(coordinates.length){const lo=Math.min(...coordinates),hi=Math.max(...coordinates);numericOrigin=(lo+hi)/2;numericScale=5.4/Math.max(40,hi-lo)}
  scene.remove(figures);figures=new T.Group();scene.add(figures)
  actors.forEach(miniature);host.dataset.stageFigures=String(actors.length);requestPaint()
 }
 function dispose(){
  if(disposed)return;disposed=true;observer.disconnect();if(frame)cancelAnimationFrame(frame)
  canvas.removeEventListener('webglcontextlost',onLost);canvas.removeEventListener('webglcontextrestored',onRestored)
  scene.traverse(o=>{if(o.isInstancedMesh)o.dispose();if(o.isLight&&o.shadow)o.shadow.dispose()})
  for(const g of geometries)g.dispose();for(const m of materials)m.dispose();for(const t of textures)t.dispose()
  renderer.dispose();renderer.forceContextLoss();canvas.remove();fallback.remove()
  if(ownsPosition&&host.style.position==='relative')host.style.position=previousPosition
  for(const name of ['stageRenderer','stageFigures','stageRenders','stageDrawCalls'])delete host.dataset[name]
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
  return {id:String(p.id),name:String(p.name||seat?.hero_name||''),side:p.side,seat:Number.isFinite(seatIndex)?Math.max(0,seatIndex-1):i%4,position:p.position,hp:p.hp,dead:p.dead===true,active:p.id===active}
 })
 return seats.filter(s=>s.player_id).map((s,i)=>({id:String(s.player_id),name:String(s.hero_name||s.actor?.hero_name||''),side:'party',seat:Number.isFinite(Number(s.seat_index))?Math.max(0,Number(s.seat_index)-1):i%4,active:s.player_id===active}))
}
function displayPosition(actor,index,origin,scale){
 const p=actor.position
 if(typeof p==='number'&&Number.isFinite(p))return {x:(p-origin)*scale,z:actor.side==='party'?.70+(actor.seat%2)*.38:-.15-(index%2)*.30}
 if(p&&typeof p==='object'&&Number.isFinite(p.x)&&Number.isFinite(p.z??p.y))return {x:clamp(p.x/5*.67,-2.7,2.7),z:clamp((p.z??p.y)/5*.67,-.3,1.65)}
 const spots=[[-1.55,1.30],[-.48,.62],[.55,1.28],[1.55,.65]]
 const [x,z]=spots[actor.seat%4];return {x,z}
}
