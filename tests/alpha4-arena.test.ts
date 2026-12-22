import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,mkdir,mkdtemp,writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
const root=resolve(import.meta.dirname,'..')
test('actual Blender arena GLB contains the semantic modules, UVs, embedded material image and bounded geometry',async()=>{
 const bytes=await readFile(resolve(root,'web/assets/arena-stone.glb'))
 assert.equal(bytes.readUInt32LE(0),0x46546c67);assert.equal(bytes.readUInt32LE(4),2)
 const doc=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)).toString('utf8'))
 assert.match(doc.asset.generator,/Blender/)
 for(const name of ['Floor_Authored','Gate_Authored','Arcades_Authored','Engravings_Authored'])assert.ok(doc.nodes.some((n:any)=>n.name===name),name)
 assert.equal(doc.meshes.length,7);assert.ok(doc.images.length>=1);assert.ok(doc.images.every((i:any)=>i.bufferView!==undefined))
 assert.ok(bytes.length<3_000_000)
 assert.ok(doc.meshes.every((m:any)=>m.primitives.every((p:any)=>p.attributes.TEXCOORD_0!==undefined&&p.attributes.NORMAL!==undefined)))
})

test('real browser loads and draws the Blender GLB once; travel and unchanged updates preserve resources',{skip:process.env.AETHERION_ARENA_BROWSER!=='1'},async t=>{
 const {createServer}=await import('node:http'),{chromium}=await import('playwright-core'),{browserExecutablePath}=await import('../scripts/browser-path.mjs')
 const base=resolve(root,'.local/alpha4/arena-browser');await mkdir(base,{recursive:true});const out=await mkdtemp(resolve(base,'run-'))
 const html=`<!doctype html><html lang="ru"><meta charset="utf-8"><style>body{margin:0;background:#0a1520}#stage{width:100vw;height:420px}</style><div id="stage"></div><script type="importmap">{"imports":{"three":"/vendor/three/build/three.module.js","three/addons/":"/vendor/three/examples/jsm/"}}</script><script type="module">import{mountSharedStage}from'/shared-stage.js';window.events=[];document.querySelector('#stage').addEventListener('stage-asset-loaded',e=>events.push(e.detail));window.stage=mountSharedStage(document.querySelector('#stage'));window.ready=true;</script></html>`
 let requests=0,servedBytes=0
 const server=createServer(async(req,res)=>{try{
  const url=(req.url||'/').split('?')[0]
  if(url==='/'){res.setHeader('Content-Type','text/html');res.end(html);return}
  if(url==='/favicon.ico'){res.writeHead(204).end();return}
  const path=['/shared-locale.js','/ui.generated.js'].includes(url)?resolve(root,'web',url.slice(1)):url==='/shared-stage.js'?resolve(root,'web/shared-stage.js'):url==='/assets/arena-stone.glb'?resolve(root,'web/assets/arena-stone.glb'):url.startsWith('/vendor/three/')?resolve(root,'node_modules',url.slice(8)):''
  if(!path||url.includes('..')){res.writeHead(404).end();return}
  const bytes=await readFile(path);if(url.endsWith('.glb')){requests++;servedBytes+=bytes.length;res.setHeader('Content-Type','model/gltf-binary')}else res.setHeader('Content-Type','text/javascript')
  res.end(bytes)
 }catch{res.writeHead(500).end('arena_harness_failed')}})
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const address=server.address();assert.ok(address&&typeof address!=='string')
 let browser;const report:Record<string,any>={boundary:'Actual Chromium WebGL and actual GLTFLoader/GLB over isolated HTTP; public shaped fixtures, no live gameplay/device or art acceptance.',status:'running'}
 try{
  browser=await chromium.launch({executablePath:await browserExecutablePath(),headless:true,args:['--no-sandbox','--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']})
  const page=await browser.newPage({viewport:{width:900,height:500}}),faults:string[]=[];page.on('pageerror',e=>faults.push(e.message))
  await page.goto('http://127.0.0.1:'+address.port);await page.waitForFunction(()=>document.querySelector<HTMLElement>('#stage')?.dataset.stageAsset==='ready')
  const seats=Array.from({length:4},(_,i)=>({player_id:'p'+i,seat_index:i+1,hero_name:'Герой '+i}))
  const room=(kind:string)=>({phase:'explore',campaign:{current:{id:kind,kind,title:'Локация '+kind,is_gate:kind==='gate'}},seats,turn_floor:'p0'})
  const inspect=()=>page.locator('#stage').evaluate(host=>({...((host as HTMLElement).dataset)}))
  await page.evaluate(value=>(window as any).stage.update(value),room('gate'));await page.waitForTimeout(160)
  report.gate=await inspect();assert.equal(report.gate.stageAssetMeshes,'7');assert.ok(Number(report.gate.stageAssetTriangles)>10000)
  await page.locator('#stage').screenshot({path:resolve(out,'gate.png')})
  const baseline=await inspect()
  for(let i=0;i<30;i++)await page.evaluate(value=>(window as any).stage.update(value),room('gate'))
  await page.waitForTimeout(200);assert.equal((await inspect()).stageRenders,baseline.stageRenders,'no perpetual render loop')
  for(const kind of ['archive','forge','sanctuary','gate']){await page.evaluate(value=>(window as any).stage.update(value),room(kind));await page.waitForTimeout(90);const state=await inspect();assert.equal(state.stageAsset,'ready');assert.equal(state.stageResources,baseline.stageResources);assert.equal(state.stageFigureSlots,'4')}
  await page.locator('#stage').screenshot({path:resolve(out,'travel-return.png')})
  report.afterTravel=await inspect();report.events=await page.evaluate(()=>(window as any).events)
  assert.equal(requests,1);assert.equal(report.events.length,1);assert.equal(report.events[0].authoring,'Blender')
  await page.setViewportSize({width:390,height:844});await page.waitForTimeout(120);await page.screenshot({path:resolve(out,'phone.png')})
  await page.evaluate(()=>(window as any).stage.dispose());assert.equal(await page.locator('#stage > *').count(),0);assert.deepEqual(await inspect(),{})
  report.activeMountRequests=requests;report.activeMountServedBytes=servedBytes
  // Force unmount before the asynchronous GLB completes, then observe actual large
  // Blender floor geometry disposal rather than only an absent DOM attachment.
  await page.evaluate(async()=>{
   const stageModule='/shared-stage.js',T=await import('three'),{mountSharedStage}=await import(stageModule)
   const original=T.BufferGeometry.prototype.dispose
   ;(window as any).lateAssetFloorDisposed=0
   T.BufferGeometry.prototype.dispose=function(){if((this.attributes.position?.count??0)>10000)(window as any).lateAssetFloorDisposed++;return original.call(this)}
   ;(window as any).restoreDispose=()=>{T.BufferGeometry.prototype.dispose=original}
   const late=mountSharedStage(document.querySelector('#stage'));late.dispose()
  })
  await page.waitForFunction(()=>(window as any).lateAssetFloorDisposed===1)
  assert.equal(await page.locator('#stage > *').count(),0);assert.deepEqual(await inspect(),{})
  await page.evaluate(()=>(window as any).restoreDispose())
  assert.deepEqual(faults,[]);report.status='pass';report.requests=requests;report.servedBytes=servedBytes;report.noPerpetualRender=true;report.disposed=true;report.lateUnmountAssetFloorDisposed=true
  t.diagnostic('Arena browser evidence: '+resolve(out,'report.json'))
 }catch(error){report.status='failed';report.failure=error instanceof Error?error.message:String(error);throw error}
 finally{await browser?.close();await new Promise<void>(r=>server.close(()=>r()));await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2)+'\n')}
})
