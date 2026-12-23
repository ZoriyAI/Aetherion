// A complete four-seat run through visible controls. Keep all evidence in a fresh directory.
import {spawn} from 'node:child_process'
import {createServer} from 'node:net'
import {mkdir,writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {browserExecutablePath} from './browser-path.mjs'

const root=resolve(import.meta.dirname,'..')
const out=resolve(root,'.local','shared-browser',new Date().toISOString().replace(/[:.]/g,'-')+'-'+process.pid)
await mkdir(out,{recursive:true})
const live=process.env.AETHERION_SHARED_VOICE_LIVE==='1'
const report={browser:'Chromium 390x844, mobile emulation',input:live?'local synthetic WAV via Chromium microphone → STT':'keyboard',errors:[],status:'running'}
const net=createServer()
await new Promise(r=>net.listen(0,'127.0.0.1',r))
const port=net.address().port,base='http://127.0.0.1:'+port
await new Promise(r=>net.close(r))
const env={...process.env,PORT:String(port),AETHERION_DB:resolve(out,'test.sqlite'),AETHERION_LLM_URL:'',
 AETHERION_SPEECH_URL:live?(process.env.AETHERION_SPEECH_URL||'http://127.0.0.1:18388'):''}
const server=spawn(process.execPath,['src/server.ts'],{cwd:root,env,stdio:['ignore','ignore','inherit']})
let browser,page
// Browser text ranges include the actual loaded font, unlike scrollWidth alone.
const measurePtt=()=>Array.from(document.querySelectorAll('.hero-sector [data-cmd=ptt]'),button=>{
 const box=button.getBoundingClientRect(),label=button.querySelector('span'),icon=button.querySelector('svg').getBoundingClientRect()
 const range=document.createRange();range.selectNodeContents(label)
 const text=range.getBoundingClientRect(),style=getComputedStyle(button),plateStyle=getComputedStyle(button,'::before')
 const px=value=>Number.parseFloat(value)||0
 const plate={left:box.left+px(plateStyle.left),right:box.right-px(plateStyle.right),top:box.top+px(plateStyle.top),bottom:box.bottom-px(plateStyle.bottom)}
 const controls=Array.from(button.parentElement.querySelectorAll('button,a'),control=>{
  const r=control.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)
  return {command:control.dataset.cmd??'reaction',left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height,reachable:!!hit&&control.contains(hit)}
 })
 return {seat:button.dataset.seat,label:label.textContent,fontSize:px(getComputedStyle(label).fontSize),lines:range.getClientRects().length,
  width:box.width,height:box.height,textWidth:text.width,textHeight:text.height,privateNote:!!button.parentElement.querySelector('.hero-secret'),
  direction:style.flexDirection,overflowX:button.scrollWidth-button.clientWidth,
  clearance:{left:text.left-plate.left,right:plate.right-text.right,top:Math.min(icon.top,text.top)-plate.top,bottom:plate.bottom-Math.max(icon.bottom,text.bottom)},
  controls,overlap:controls.some((a,i)=>controls.slice(i+1).some(b=>Math.min(a.right,b.right)>Math.max(a.left,b.left)&&Math.min(a.bottom,b.bottom)>Math.max(a.top,b.top)))}
})
const assertPtt=(measured,width)=>{
 assert.equal(measured.length,4)
 assert.ok(measured.some(b=>b.seat==='2'&&b.privateNote),'exercise the second seat with its private-note control')
 for(const button of measured){
  const evidence=JSON.stringify({viewport:width,...button})
  assert.equal(button.label.toLocaleUpperCase('ru-RU'),'УДЕРЖИВАТЬ',evidence)
  assert.equal(button.lines,1,evidence)
  assert.ok(button.fontSize>=12&&button.textWidth>0&&button.textHeight>0&&button.overflowX===0,evidence)
  assert.ok(Object.values(button.clearance).every(value=>value>=0),evidence)
  assert.ok(!button.overlap&&button.controls.every(b=>b.width>=44&&b.height>=44&&b.left>=0&&b.right<=width&&b.top>=0&&b.bottom<=844&&b.reachable),evidence)
  if(width<=370&&button.privateNote){
   assert.ok(button.clearance.left>=6&&button.clearance.right>=6,evidence)
   assert.ok(button.clearance.top>=4&&button.clearance.bottom>=4,evidence)
  }
 }
}
try{
 for(let i=0;i<150;i++){
  if(server.exitCode!==null)throw Error('Temporary game exited')
  if(await fetch(base+'/health').then(r=>r.ok).catch(()=>false))break
  await delay(100)
 }
 assert.equal((await fetch(base+'/health')).status,200)
 const args=['--enable-webgl','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream']
 const phrase='Осматриваю дверь и ищу следы на полу.'
 if(live){
  const file=resolve(out,'input.wav')
  const response=await fetch(base+'/audio/tts',{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({text:phrase,locale:'ru-RU',speaker:'gm'}),signal:AbortSignal.timeout(90000)})
  assert.equal(response.status,200,'Enable local TTS and STT for this opt-in proof')
  const wav=Buffer.from(await response.arrayBuffer())
  assert.equal(wav.toString('ascii',0,4),'RIFF')
  await writeFile(file,wav)
  args.push('--use-file-for-fake-audio-capture='+file)
 }
 browser=await chromium.launch({executablePath:await browserExecutablePath(),headless:true,args})
 page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'ru-RU'})
 page.setDefaultTimeout(30000)
 const sent=[];let currentRoom
 page.on('console',msg=>{if(msg.type()==='error')report.errors.push(msg.text().slice(0,200))})
 page.on('pageerror',e=>report.errors.push(e.message))
 page.on('websocket',ws=>{
  ws.on('framesent',({payload})=>{const {type,seat_index,locale}=JSON.parse(String(payload));sent.push({type,seat_index,locale})})
  ws.on('framereceived',({payload})=>{const m=JSON.parse(String(payload));if(m.type==='ROOM_SYNC')currentRoom=m;if(m.type==='ERROR')report.errors.push(m.code)})
 })
 const button=(cmd,n)=>page.locator('[data-cmd="'+cmd+'"]'+(n?'[data-seat="'+n+'"]':''))
 await page.goto(base+'/shared.html')
 await button('count',4).tap()
 if(await page.locator('#voice-toggle').getAttribute('aria-pressed')==='true')await page.locator('#voice-toggle').tap()
 await page.fill('[name=setting]','noir')
 await page.fill('[name=worldPrompt]','Ночной порт. Затопленный шлюз. За воротами слышны голоса, дозор боится впустить воду.')
 await page.selectOption('[name=startLevel]','5')
 assert.equal(await page.isChecked('[name=strictDnd2024]'),true)
 await button('world-review').tap()
 await button('world-create').tap()
 const ids=['wizard','fighter','bard','cleric']
 for(const [i,id] of ids.entries()){
  await button('ready',i+1).waitFor()
  assert.equal(await page.locator('[name=classId] option').count(),12)
  await page.fill('[name=playerRealName]',['Мира','Лена','Вера','Антон'][i])
  await page.fill('[name=heroName]',['Лира','Кассандра','Эмбер','Лан'][i])
  await page.selectOption('[name=classId]',id)
  await button('ready',i+1).tap()
 }
 await button('begin').tap()
 await page.waitForSelector('#content[data-stage=play]')
 await page.waitForSelector('#arena[data-stage-asset="ready"]')
 report.arena=await page.locator('#arena').evaluate(n=>({meshes:Number(n.dataset.stageAssetMeshes),triangles:Number(n.dataset.stageAssetTriangles)}))
 assert.ok(report.arena.meshes>0&&report.arena.triangles>0)
 await page.evaluate(()=>document.fonts.ready)
 const boxes=await page.locator('[data-seat-card] [data-cmd=ptt]').evaluateAll(els=>els.map(el=>{
  const {top,bottom,height,width}=el.getBoundingClientRect();return {top,bottom,height,width}
 }))
 assert.equal(boxes.length,4)
 assert.ok(boxes.every(b=>b.height>=44&&b.width>=44&&b.top>=0&&b.bottom<=844),JSON.stringify(boxes))
 report.buttons=boxes
 assert.match(await page.title(),/AETHERION/i)
 assert.equal(await page.locator('vite-error-overlay, nextjs-portal, #webpack-dev-server-client-overlay').count(),0)
 await page.screenshot({path:resolve(out,'four-players.jpg')})
 const pane=async name=>{
  const el=page.locator('[data-pane="'+name+'"]')
  if(!(await el.evaluate(n=>n.open)))await el.locator(':scope > summary').tap()
  await page.waitForSelector('[data-pane="'+name+'"][open] .page-inset')
 }
 const place=page.locator('.table-atlas')
 const startMap=await place.getAttribute('data-location')
 const routes=page.locator('[data-cmd=action][data-id^="travel:"]')
 assert.ok(await routes.count()>=2)
 await pane('map')
 assert.ok(await place.locator('[aria-current="location"]').isVisible())
 await place.scrollIntoViewIfNeeded()
 await page.screenshot({path:resolve(out,'map.jpg')})
 await page.locator('[data-pane=map]>summary').tap()
 const seatNames=async()=>page.locator('.hero-sector .hero-name strong').evaluateAll(els=>els.map(el=>el.firstChild.textContent.trim()))
 const names=await seatNames()
 for(const [locale,label] of [['en-US','Actions'],['ru-RU','Действия']]){
  await button('locale').tap()
  await page.waitForFunction(label=>document.querySelector('[data-pane=actions]>summary')?.textContent.trim()===label&&!document.querySelector('#content[aria-busy]'),label)
  assert.equal(sent.at(-1).locale,locale)
  assert.equal(sent.at(-1).type,'SEAT_RESUME')
  assert.deepEqual(await seatNames(),names)
  assert.equal(await place.getAttribute('data-location'),startMap)
  await page.screenshot({path:resolve(out,'switch-'+locale+'.jpg')})
 }
 report.localeSwitch=true
 const start=sent.length
 if(live){
  await page.locator('[data-seat-card="2"] [data-cmd=ptt]').focus()
  await page.keyboard.down('Space')
  await page.waitForSelector('[data-seat="2"][data-recording=true]')
  await page.waitForTimeout(3800)
  await page.keyboard.up('Space')
  await page.waitForFunction(()=>document.querySelector('[name=text]')?.value.length>0)
  assert.match(await page.inputValue('[name=text]'),/двер|след|полу/iu)
 }else{
  await page.locator('[data-seat-card="2"] [data-cmd=seat]').tap()
  await pane('text');await page.fill('[name=text]',phrase)
 }
 assert.equal(await page.locator('[data-seat-card="2"].is-selected').count(),1)
 assert.equal(sent.length,start,'a draft must not send a game action')
 const secondDraft=await page.inputValue('[name=text]')
 await page.locator('[data-seat-card="1"] [data-cmd=seat]').tap()
 assert.equal(await page.inputValue('[name=text]'),'','seat one must not inherit seat two’s draft')
 await page.fill('[name=text]','Проверяю знак над дверью.')
 await page.locator('[data-seat-card="2"] [data-cmd=seat]').tap()
 assert.equal(await page.inputValue('[name=text]'),secondDraft)
 assert.equal(sent.length,start)
 await button('propose').tap()
 await button('cancel-plan',2).waitFor()
 assert.equal(sent.at(-1).type,'TABLE_PROPOSE')
 assert.equal(sent.at(-1).seat_index,2)
 await button('cancel-plan',2).tap()
 await button('cancel-plan',2).waitFor({state:'detached'})
 await pane('text')
 await page.fill('[name=text]','Я прислушиваюсь к голосам за дверью')
 await button('propose').tap()
 await button('accept-plan',2).tap()
 const curtain=page.locator('#curtain')
 const reveals=()=>sent.filter(frame=>frame.type==='PRIVATE_REVEAL')
 await button('secret',2).tap()
 assert.equal(await curtain.locator('p').first().textContent(),'Передайте телефон. Игрок — Лена')
 assert.equal(await curtain.locator('h2').textContent(),'Личное сообщение · Кассандра')
 await button('hide-secret').tap()
 assert.equal(await curtain.textContent(),'')
 assert.equal(reveals().length,0,'handover cannot disclose the message')
 await button('secret',2).tap()
 const revealButton=button('reveal-secret')
 await revealButton.hover()
 await page.mouse.down()
 await page.waitForFunction(()=>document.querySelector('#curtain[open] h2')?.textContent==='Кассандра')
 assert.ok(await curtain.locator('[data-private-body]').count()>0)
 assert.deepEqual(reveals().map(frame=>frame.seat_index),[2])
 await page.mouse.up()
 await page.waitForFunction(()=>!document.querySelector('#curtain[open]'))
 assert.equal(await curtain.textContent(),'')
 await button('secret',2).tap()
 await button('reveal-secret').focus()
 await page.keyboard.down('Space')
 await page.waitForFunction(()=>document.querySelector('#curtain[open] h2')?.textContent==='Кассандра')
 await page.keyboard.up('Space')
 await page.waitForFunction(()=>!document.querySelector('#curtain[open]'))
 assert.equal(await curtain.textContent(),'')
 assert.deepEqual(reveals().map(frame=>frame.seat_index),[2,2])
 report.privateHandover=true
 report.pttLayoutByViewport={}
 for(const width of [320,360,390]){
  await page.setViewportSize({width,height:844})
  await page.evaluate(()=>document.fonts.ready)
  await page.evaluate(()=>scrollTo(0,0))
  const measured=await page.evaluate(measurePtt)
  report.pttLayoutByViewport[width]=measured
  await page.screenshot({path:resolve(out,'ptt-'+width+'.png')})
  assertPtt(measured,width)
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&scrollY===0))
 }
 await page.setViewportSize({width:390,height:844})
 // Listening passes the floor. Continue with the current speaker rather than
 // selecting an off-turn seat, whose action panel intentionally hides routes.
 const explorationSeat=await page.locator('.gold-handoff').getAttribute('data-active-seat')
 assert.ok(explorationSeat,'a current speaker is required after the private check')
 await page.locator('[data-seat-card="'+explorationSeat+'"] [data-cmd=seat]').tap()
 await pane('actions')
 const route=(await routes.first().getAttribute('data-id')).slice(7)
 await routes.first().tap()
 await button('accept-plan').waitFor()
 assert.equal(await place.getAttribute('data-location'),startMap)
 await button('accept-plan').tap()
 await page.waitForFunction(id=>document.querySelector('.table-atlas')?.dataset.location===id,route)
 await page.waitForFunction(id=>document.querySelector('#arena')?.dataset.stageLocation===id,route)
 await page.evaluate(()=>scrollTo(0,0))
 await page.screenshot({path:resolve(out,'arrival.jpg')})
 await page.setViewportSize({width:1366,height:940})
 await page.screenshot({path:resolve(out,'desktop.jpg')})
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 await page.setViewportSize({width:390,height:844})
 await page.reload();await button('resume').tap()
 await page.waitForFunction(id=>document.querySelector('.table-atlas')?.dataset.location===id,route)
 Object.assign(report,{travelConfirmed:true,travelRestored:true,dioramaChanged:true})
 await pane('actions')
 await page.locator('[data-cmd="action"][data-id="encounter"]').tap()
 await button('accept-plan').waitFor()
 assert.equal(await page.locator('.shared-initiative').count(),0)
 await button('accept-plan').tap()
 await page.waitForSelector('.shared-initiative')
 assert.ok(await page.locator('.shared-initiative li').count()>=5)
 assert.equal(await page.locator('#arena canvas').count(),1)
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
 await page.waitForSelector('#arena[data-stage-asset="ready"]')
 await page.screenshot({path:resolve(out,'initiative.jpg')})
 for(let i=0;i<20;i++){
  await page.waitForSelector('[data-cmd=decline-all]:enabled, [data-id="end-turn"]:enabled',{state:'attached'})
  if(!await button('decline-all').count())break
  await button('decline-all').tap()
  await page.waitForFunction(()=>!document.querySelector('#content[aria-busy]'))
 }
 assert.equal(await button('decline-all').count(),0,'unresolved reaction window after 20 decisions')
 const previousTurn=currentRoom.combat.turn,previousVersion=currentRoom.state_version
 await pane('text')
 await page.fill('#intent-form [name=text]','Завершаю ход')
 await page.locator('#intent-form [data-cmd=propose]').tap()
 for(let i=0;i<100&&currentRoom.state_version===previousVersion;i++)await delay(50)
 assert.ok(currentRoom.combat.turn>previousTurn,'Clear end-turn text executes immediately')
 assert.equal(currentRoom.plans.length,0);assert.equal(await button('accept-plan').count(),0)
 assert.equal(sent.at(-1).type,'TABLE_PROPOSE');report.directEndTurn=true
 for(let i=0;i<20;i++){
  await page.waitForSelector('[data-cmd=decline-all]:enabled, [data-id="end-turn"]:enabled',{state:'attached'})
  if(!await button('decline-all').count())break
  await button('decline-all').tap();await page.waitForFunction(()=>!document.querySelector('#content[aria-busy]'))
 }
 const activeTurn=await page.locator('[data-id="end-turn"]').getAttribute('data-seat')
 await pane('actions')
 // Movement may expose the hero to an Opportunity Attack. Keep its separate
 // risk review while an ordinary end-turn declaration above needs none.
 await page.locator('[data-cmd=action][data-id^="move:"]').first().tap()
 await button('cancel-plan').waitFor();assert.ok(await page.locator('.shared-stake').innerText())
 const measureStake=()=>{
  const stage=document.querySelector('.shared-arena-case').getBoundingClientRect()
  const plan=document.querySelector('.shared-plans').getBoundingClientRect()
  const controls=[...document.querySelectorAll('.hero-sector [data-cmd=ptt],.shared-plans button')].map(b=>{
   const {top,bottom,height,width}=b.getBoundingClientRect()
   return {command:b.dataset.cmd,seat:b.dataset.seat??null,top,bottom,height,width}
  })
  return {inside:plan.top>=stage.top&&plan.bottom<=stage.bottom,visible:controls.every(b=>b.top>=0&&b.bottom<=innerHeight&&b.height>=44&&b.width>=44),scrollY,controls}
 }
 const fit=await page.evaluate(measureStake)
 assert.ok(fit.inside&&fit.visible&&fit.scrollY===0,JSON.stringify(fit))
 assert.equal(await page.getByText('Боевые действия доступны герою, чей сейчас ход.').count(),0)
 report.stakeLayout=fit
 report.stakeLayoutByViewport={}
 for(const width of [320,360,390]){
  await page.setViewportSize({width,height:844})
  await page.evaluate(()=>document.fonts.ready)
  const layout=await page.evaluate(measureStake)
  layout.ptt=await page.evaluate(measurePtt)
  report.stakeLayoutByViewport[width]=layout
  await page.screenshot({path:resolve(out,'intent-'+width+'.jpg')})
  assert.ok(layout.inside&&layout.visible&&layout.scrollY===0,JSON.stringify({width,...layout}))
  assertPtt(layout.ptt,width)
 }
 await page.setViewportSize({width:390,height:844})
 await page.screenshot({path:resolve(out,'intent.jpg')})
 await button('cancel-plan').tap()
 await button('cancel-plan').waitFor({state:'detached'})
 assert.equal(await page.locator('[data-id="end-turn"]').getAttribute('data-seat'),activeTurn)
 report.movementRiskCancelled=true
 await page.reload()
 await button('resume').tap()
 await page.waitForSelector('.shared-initiative')
 assert.deepEqual(report.errors,[])
 Object.assign(report,{status:'pass',seats:ids,confirmedFight:true,restored:true,unsubmittedDraft:true,proposalSeat:2})
} catch(e){
 report.status='failed';report.failure=String(e)
 await page?.screenshot({path:resolve(out,'failure.jpg')}).catch(()=>{})
 throw e
} finally{
 await browser?.close()
 server.kill('SIGTERM')
 await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2))
 console.log(JSON.stringify({out,...report}))
}
