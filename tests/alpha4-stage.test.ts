import test from 'node:test'
import assert from 'node:assert/strict'
import {mountSharedStage} from '../web/shared-stage.js'

test('stage fallback follows public location and explicit gate identity, with idempotent disposal',()=>{
 const globals=globalThis as any,previousDocument=Object.getOwnPropertyDescriptor(globalThis,'document'),previousStyle=Object.getOwnPropertyDescriptor(globalThis,'getComputedStyle')
 const children:any[]=[]
 const host={style:{position:''},dataset:{} as Record<string,string>,append(node:any){children.push(node)}}
 const node=()=>({style:{cssText:'',display:''},attributes:{} as Record<string,string>,textContent:'',setAttribute(name:string,value:string){this.attributes[name]=value},remove(){const index=children.indexOf(this);if(index>=0)children.splice(index,1)}})
 globals.document={documentElement:{lang:'ru'},createElement:node,createElementNS(){throw new Error('Deliberately unavailable GPU')}}
 globals.getComputedStyle=()=>({position:'static'})
 try{
  const stage=mountSharedStage(host as any)
  stage.update({});assert.equal(host.dataset.stageScenery,'gate');assert.match(children[0].textContent,/Затопленные каменные ворота/)
  const seats=[{player_id:'one',seat_index:1,hero_name:'Ирина'}]
  for(const kind of ['harbor','archive','market','forge','observatory','sanctuary','spire','branch']){
   const current={id:kind+'-qa',kind,title:'Локация '+kind,description:'Открытые сведения о месте.',is_gate:false}
   stage.update({phase:'explore',campaign:{current},seats})
   assert.equal(host.dataset.stageScenery,kind);assert.equal(host.dataset.stageLocation,current.id)
   assert.match(children[0].attributes['aria-label'],new RegExp(current.title));assert.match(children[0].textContent,/Открытые сведения о месте/);assert.match(children[0].textContent,/Ирина/)
   assert.ok(!children[0].textContent.includes('Затопленные каменные ворота'))
  }
  stage.update({phase:'explore',campaign:{current:{id:'harbor',kind:'harbor',title:'Шлюз',is_gate:true}},seats});assert.equal(host.dataset.stageScenery,'gate')
  stage.update({phase:'lobby',campaign:{current:{id:'harbor',kind:'harbor',is_gate:false}}});assert.equal(host.dataset.stageScenery,'gate','pregame keeps original miniature')
  stage.update({phase:'explore',campaign:{current:{id:'extension',kind:'unknown-role',title:'Неизвестное место'}}});assert.equal(host.dataset.stageScenery,'branch');assert.match(children[0].textContent,/Неизвестное место/)
  stage.dispose();stage.dispose();assert.equal(children.length,0);assert.equal(host.style.position,'');assert.deepEqual(host.dataset,{})
  stage.update({});assert.equal(children.length,0)
 }finally{
  if(previousDocument)Object.defineProperty(globalThis,'document',previousDocument);else delete globals.document
  if(previousStyle)Object.defineProperty(globalThis,'getComputedStyle',previousStyle);else delete globals.getComputedStyle
 }
})

test('real isolated stage renders each location, reuses resources/figures and handles context loss',{skip:process.env.AETHERION_STAGE_BROWSER!=='1'},async t=>{
 const {createServer}=await import('node:http'),{readFile,mkdir,mkdtemp,writeFile}=await import('node:fs/promises'),{resolve}=await import('node:path')
 const {createHash}=await import('node:crypto'),{chromium}=await import('playwright-core'),{browserExecutablePath}=await import('../scripts/browser-path.mjs')
 const root=resolve(import.meta.dirname,'..'),base=resolve(root,'.local/alpha4/stage-tests');await mkdir(base,{recursive:true,mode:0o700});const out=await mkdtemp(resolve(base,'run-'))
 const html=`<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;background:#172324}#stage{width:100vw;height:300px}</style><div id="stage"></div><script type="importmap">{"imports":{"three":"/vendor/three/build/three.module.js","three/addons/":"/vendor/three/examples/jsm/"}}</script><script type="module">import{mountSharedStage}from'/stage.js';window.mount=mountSharedStage;window.stage=mountSharedStage(document.querySelector('#stage'));window.setRoom=room=>stage.update(room);window.ready=true;</script></html>`
 const server=createServer(async(req,res)=>{try{
  const url=req.url||'/'
  if(url==='/favicon.ico'){res.writeHead(204).end();return}
  if(url==='/'){res.setHeader('Content-Type','text/html;charset=utf-8');res.end(html);return}
  const file=['/shared-locale.js','/ui.generated.js'].includes(url)?resolve(root,'web',url.slice(1)):url==='/stage.js'?resolve(root,'web/shared-stage.js'):url.startsWith('/vendor/three/')?resolve(root,'node_modules',url.slice(8)):''
  if(!file||!file.startsWith(root+'/')||url.includes('..')){res.writeHead(404).end();return}
  res.setHeader('Content-Type','text/javascript;charset=utf-8');res.end(await readFile(file))
 }catch{res.writeHead(500).end('stage_harness_failed')}})
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const address=server.address();assert.ok(address&&typeof address!=='string')
 let browser
 const report:Record<string,any>={boundary:'Isolated actual WebGL stage with public-room-shaped fixture inputs. No game, gameplay, physical device or owner acceptance.',views:[],status:'running'}
 try{
  browser=await chromium.launch({executablePath:await browserExecutablePath(),headless:true,args:['--no-sandbox','--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']})
  const page=await browser.newPage({viewport:{width:760,height:420},locale:'ru-RU'}),faults:string[]=[];page.on('pageerror',e=>faults.push(e.message))
  await page.goto('http://127.0.0.1:'+address.port);await page.waitForFunction(()=>(globalThis as any).ready&&document.querySelector<HTMLElement>('#stage')?.dataset.stageRenders)
  assert.equal(await page.locator('#stage').getAttribute('data-stage-renderer'),'webgl')
  const seats=Array.from({length:4},(_,i)=>({player_id:'qa-'+i,seat_index:i+1,hero_name:'Герой '+(i+1)}))
  const room=(kind:string,is_gate=false)=>({phase:'explore',campaign:{current:{id:kind,kind,title:'Место '+kind,description:'Описание '+kind,is_gate}},seats,turn_floor:'qa-0'})
  const inspect=()=>page.evaluate(()=>{const host=document.querySelector<HTMLElement>('#stage')!;return{stageScenery:host.dataset.stageScenery,stageLocation:host.dataset.stageLocation,stageFigures:host.dataset.stageFigures,stageFigureSlots:host.dataset.stageFigureSlots,stageResources:host.dataset.stageResources,stageGpuGeometries:host.dataset.stageGpuGeometries,stageRenders:host.dataset.stageRenders,stageDrawCalls:host.dataset.stageDrawCalls,label:host.querySelector('canvas')!.getAttribute('aria-label')}})
  for(const kind of ['harbor','archive','market','forge','observatory','sanctuary','spire','branch','gate']){
   const value=room(kind==='gate'?'harbor':kind,kind==='gate'),before=Number(await page.locator('#stage').getAttribute('data-stage-renders'))
   await page.evaluate(value=>(globalThis as any).setRoom(value),value);await page.waitForFunction(previous=>Number(document.querySelector<HTMLElement>('#stage')?.dataset.stageRenders)>previous,before)
   const state=await inspect();assert.equal(state.stageScenery,kind);assert.match(state.label!,new RegExp(value.campaign.current.title));assert.equal(state.stageFigures,'4');assert.equal(state.stageFigureSlots,'4')
   const screenshot=await page.locator('#stage').screenshot({path:resolve(out,kind+'.png')})
   report.views.push({...state,pixelHash:createHash('sha256').update(screenshot).digest('hex')})
  }
  assert.equal(new Set(report.views.map((v:any)=>v.pixelHash)).size,9,'every role has a different actual rendered frame')
  assert.equal(new Set(report.views.map((v:any)=>v.stageResources)).size,1,'travel allocates no new geometry/material/texture')
  await page.evaluate(value=>(globalThis as any).setRoom(value),room('archive'));await page.waitForTimeout(80)
  const baseline=await inspect()
  for(let i=0;i<20;i++)await page.evaluate(value=>(globalThis as any).setRoom(value),room('archive'))
  await page.waitForTimeout(80);const repeated=await inspect();assert.equal(repeated.stageRenders,baseline.stageRenders,'unchanged room does not render continuously');assert.equal(repeated.stageFigureSlots,'4')
  for(let i=0;i<10;i++)await page.evaluate(value=>(globalThis as any).setRoom(value),{...room(i%2?'sanctuary':'spire'),turn_floor:'qa-'+i%4})
  await page.waitForTimeout(80);const cycled=await inspect();assert.equal(cycled.stageResources,baseline.stageResources);assert.equal(cycled.stageFigureSlots,'4');assert.equal(cycled.stageGpuGeometries,baseline.stageGpuGeometries)
  await page.setViewportSize({width:390,height:844});await page.waitForTimeout(80);await page.screenshot({path:resolve(out,'phone.png')})
  const lost=await page.evaluate(()=>{const canvas=document.querySelector('canvas')!,gl=canvas.getContext('webgl2'),extension=gl?.getExtension('WEBGL_lose_context');if(!extension)return false;extension.loseContext();return true})
  assert.equal(lost,true,'actual WebGL context-loss extension available');await page.waitForFunction(()=>document.querySelector<HTMLElement>('#stage')?.dataset.stageRenderer==='context-lost')
  await page.evaluate(value=>(globalThis as any).setRoom(value),room('sanctuary'));const fallback=page.locator('#stage > div');assert.match((await fallback.textContent())!,/Место sanctuary/);assert.match((await fallback.getAttribute('aria-label'))!,/Описание sanctuary/)
  await page.screenshot({path:resolve(out,'context-lost.png')})
  await page.evaluate(()=>(globalThis as any).stage.dispose());assert.equal(await page.locator('#stage > *').count(),0);assert.deepEqual(await page.locator('#stage').evaluate(host=>({...((host as HTMLElement).dataset)})),{})
  // Simulate a first-frame exception after WebGL has allocated its canvas.
  const recovered=await page.evaluate(()=>{
   const host=document.querySelector<HTMLElement>('#stage')!
   let interrupted=true
   Object.defineProperty(host,'clientWidth',{configurable:true,get(){
    if(interrupted)throw new Error('initial-layout-interrupted')
    return host.getBoundingClientRect().width
   }})
   let caught=false
   try{(globalThis as any).mount(host)}catch(error){caught=error instanceof Error&&error.message==='initial-layout-interrupted'}
   finally{interrupted=false}
   const leftover=host.children.length
   const stage=(globalThis as any).mount(host)
   const count=host.querySelectorAll('canvas').length
   stage.dispose()
   return {caught,leftover,count}
  })
  assert.deepEqual(recovered,{caught:true,leftover:0,count:1});report.recovered=recovered
  assert.deepEqual(faults,[]);report.status='pass';report.repeat={resources:baseline.stageResources,gpuGeometries:cycled.stageGpuGeometries,figureSlots:cycled.stageFigureSlots,unchangedRenders:baseline.stageRenders===repeated.stageRenders};report.actualContextLoss=true
  t.diagnostic('Retained stage evidence: '+resolve(out,'report.json'))
 }catch(error){report.status='failed';report.failure=error instanceof Error?error.message:String(error);throw error}
 finally{await browser?.close();await new Promise<void>(r=>server.close(()=>r()));await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2)+'\n',{mode:0o600})}
})
