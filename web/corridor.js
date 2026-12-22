import * as T from 'three'
export function corridor(container){
 const reduce=matchMedia('(prefers-reduced-motion: reduce)')
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(53,1,.05,70)
 let renderer
 try{renderer=new T.WebGLRenderer({alpha:true,antialias:false,powerPreference:'low-power'})}catch{return}
 renderer.setPixelRatio(Math.min(1.5,devicePixelRatio))
 container.append(renderer.domElement)
 let seed=9
 const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
 const xyz=[],hues=[],sizes=[]
 function point(x,y,z,gold=false,k=1){
  xyz.push(x,y,z)
  const c=new T.Color(gold?0xfac46f:(rand()<.21?0x8dfaff:0x22b5e4))
  c.multiplyScalar(k*(.25+.75*rand()));hues.push(c.r,c.g,c.b);sizes.push(rand()*2.5+.55)
 }
 for(let i=0;i<3300;i++){
  const wall=rand()<.84,side=rand()<.5?1:-1
  point(wall?side*(3+rand()*.75):rand()*10-5,wall?rand()*10-5:side*3,-rand()*24,rand()<.12)
 }
 for(let i=0;i<650;i++)point((rand()-.5)*17,(rand()-.5)*12,-rand()*21,rand()<.55,1.7)
 const geometry=new T.BufferGeometry()
 for(const [name,values,n] of [['position',xyz,3],['tone',hues,3],['size',sizes,1]])geometry.setAttribute(name,new T.Float32BufferAttribute(values,n))
 const tick={value:0}
 const dots=new T.Points(geometry,new T.ShaderMaterial({transparent:true,blending:T.AdditiveBlending,depthWrite:false,uniforms:{tick},vertexShader:`
 uniform float tick;attribute vec3 tone;attribute float size;varying vec3 color;
 void main(){vec3 p=position;p.z=-mod(-p.z+24.-mod(tick*.42,24.),24.)-.35;
 float a=1.-smoothstep(14.,24.,-p.z);color=tone*1.55*a*(.64+.36*sin(p.x*58.+tick+size*8.));
 gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
 gl_PointSize=clamp(size*16./(-p.z),1.,6.); }`,fragmentShader:`
 varying vec3 color;void main(){float r=length(gl_PointCoord-.5);gl_FragColor=vec4(color,(1.-smoothstep(0.,.5,r))*.92);}`}))
 dots.frustumCulled=false;scene.add(dots)
 const lines=[]
 for(let side of [-1,1]){
  for(let i=-22;i<=22;i++) lines.push(side*3,i*.21,0,side*3,i*.21,-22)
  for(let i=0;i<60;i++)lines.push(side*3,-5,-i*.38,side*3,5,-i*.38)
  for(let i=0;i<120;i++){
   const z=-rand()*17,y=rand()*8-4,x=side*(3-rand()*.05)
   lines.push(x,y,z,x,y,z-.3-rand()*2,x,y,z,x,y+.12,z-.12)
  }
 }
 scene.add(new T.LineSegments(new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(lines,3)),new T.LineBasicMaterial({transparent:true,color:0x42bbd9,opacity:.115,blending:T.AdditiveBlending})))
 const resize=()=>{let w=innerWidth,h=innerHeight;renderer.setSize(w,h);camera.aspect=w/h;camera.fov=w<h?77:57;camera.updateProjectionMatrix();camera.setViewOffset(w,h,0,h*.19,w,h);paint(performance.now())}
 let dx=0,dy=0,last=0
 function paint(t){tick.value=reduce.matches?1:t/1000;camera.position.x+=(dx-camera.position.x)*.018;camera.position.y+=(dy-camera.position.y)*.018;renderer.render(scene,camera)}
 function frame(t){if(!reduce.matches&&!document.hidden&&t-last>(document.body.dataset.screen==='play'?80:30)){paint(t);last=t}requestAnimationFrame(frame)}
 addEventListener('pointermove',e=>{dx=(e.clientX/innerWidth-.5)*.52;dy=(.5-e.clientY/innerHeight)*.22},{passive:true})
 addEventListener('resize',resize);resize();requestAnimationFrame(frame)
}
