import test from 'node:test'
import assert from 'node:assert/strict'
import {monitorServer} from '../scripts/server-readiness.mjs'
test('actual shared game creates four heroes, loads Blender arena and travels without replacing the canvas',{skip:process.env.AETHERION_ARENA_LIVE!=='1',timeout:120_000},async t=>{
 const {mkdir,mkdtemp,writeFile}=await import('node:fs/promises'),{resolve}=await import('node:path'),{spawn}=await import('node:child_process'),{createServer}=await import('node:net')
 const {chromium}=await import('playwright-core'),{browserExecutablePath}=await import('../scripts/browser-path.mjs')
 const root=resolve(import.meta.dirname,'..'),base=resolve(root,'.local/alpha4/arena-live');await mkdir(base,{recursive:true});const out=await mkdtemp(resolve(base,'run-'))
 const net=createServer();await new Promise<void>(r=>net.listen(0,'127.0.0.1',r));const address=net.address();assert.ok(address&&typeof address!=='string');const port=address.port;await new Promise<void>(r=>net.close(()=>r()))
 const child=spawn(process.execPath,['src/server.ts'],{cwd:root,env:{...process.env,PORT:String(port),AETHERION_DB:resolve(out,'retained.sqlite'),AETHERION_LLM_URL:'',AETHERION_SPEECH_URL:''},stdio:['ignore','pipe','pipe']})
 const monitor=monitorServer(child)
 t.after(()=>monitor.stop())
 const report:Record<string,any>={boundary:'Actual src/server.ts, isolated retained SQLite, actual /shared.html and WebGL loading Blender GLB; no deployment/physical phone/art acceptance.',status:'running'}
 let browser
 try{
  const {readFile}=await import('node:fs/promises'),version=JSON.parse(await readFile(resolve(root,'package.json'),'utf8')).version
  await monitor.ready('http://127.0.0.1:'+port+'/health',{signal:t.signal,validate:health=>assert.equal(health.version,version)})
  browser=await chromium.launch({executablePath:await browserExecutablePath(),headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']})
  const page=await browser.newPage({viewport:{width:1366,height:1000}}),faults:string[]=[],assets:{status:number;bytes:number}[]=[]
  page.on('pageerror',e=>faults.push(e.message));page.on('response',async r=>{if(r.url().endsWith('/assets/arena-stone.glb'))assets.push({status:r.status(),bytes:(await r.body()).length})})
  await page.addInitScript(()=>localStorage.setItem('aetherion.shared.sound','false'))
  await page.goto('http://127.0.0.1:'+port+'/shared.html')
  const button=(cmd:string,n?:number)=>page.locator('[data-cmd="'+cmd+'"]'+(n?'[data-seat="'+n+'"]':''))
  await button('count',4).click();await page.fill('[name=setting]','fantasy');await page.fill('[name=worldPrompt]','Каменный порт. Разрушенные арки, свечи и затопленный шлюз.');await button('world-review').click();await button('world-create').click()
  for(const [i,classId] of ['wizard','fighter','bard','cleric'].entries()){
   await button('ready',i+1).waitFor();await page.fill('[name=playerRealName]','Проверка '+(i+1));await page.fill('[name=heroName]',['Лира','Бран','Эмбер','Лан'][i]);await page.selectOption('[name=classId]',classId);await button('ready',i+1).click()
  }
  await button('begin').click();await page.waitForSelector('#content[data-stage=play]');await page.waitForFunction(()=>document.querySelector<HTMLElement>('#arena')?.dataset.stageAsset==='ready')
  report.initial=await page.locator('#arena').evaluate(host=>({...((host as HTMLElement).dataset)}));assert.equal(report.initial.stageFigures,'4')
  await page.locator('#arena').scrollIntoViewIfNeeded();await page.screenshot({path:resolve(out,'shared-desktop.png')});await page.locator('#arena').screenshot({path:resolve(out,'arena-gate.png')})
  await page.locator('#arena canvas').evaluate(canvas=>canvas.setAttribute('data-retained-proof','same-canvas'))
  const routes=page.locator('[data-cmd=action][data-id^="travel:"]');assert.ok(await routes.count()>0)
  if(!await routes.first().isVisible())await page.locator('.grimoire > details[data-pane="actions"] > summary').click()
  const destination=(await routes.first().getAttribute('data-id'))!.slice(7);await routes.first().click();await button('accept-plan').waitFor();await button('accept-plan').click()
  await page.waitForFunction(id=>document.querySelector<HTMLElement>('#arena')?.dataset.stageLocation===id,destination)
  assert.equal(await page.locator('#arena canvas').getAttribute('data-retained-proof'),'same-canvas')
  report.travel=await page.locator('#arena').evaluate(host=>({...((host as HTMLElement).dataset)}));assert.equal(report.travel.stageResources,report.initial.stageResources);assert.equal(report.travel.stageAsset,'ready')
  await page.locator('#arena').screenshot({path:resolve(out,'arena-travel.png')});await page.setViewportSize({width:390,height:844});await page.locator('#arena').scrollIntoViewIfNeeded();await page.screenshot({path:resolve(out,'shared-phone.png')})
  assert.deepEqual(faults,[]);assert.equal(assets.length,1);assert.equal(assets[0].status,200);assert.ok(assets[0].bytes>1_000_000)
  report.assets=assets;report.canvasPreserved=true;report.status='pass';t.diagnostic('Actual game arena proof: '+resolve(out,'report.json'))
 }catch(error){report.status='failed';report.failure=error instanceof Error?error.message:String(error);throw error}
 finally{report.server=monitor.diagnostics();try{await browser?.close()}finally{try{await monitor.stop()}finally{await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2)+'\n')}}}
})
