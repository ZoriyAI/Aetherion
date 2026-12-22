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
 const sent=[]
 page.on('pageerror',e=>report.errors.push(e.message))
 page.on('websocket',ws=>{
  ws.on('framesent',({payload})=>{const {type,seat_index}=JSON.parse(String(payload));sent.push({type,seat_index})})
  ws.on('framereceived',({payload})=>{const m=JSON.parse(String(payload));if(m.type==='ERROR')report.errors.push(m.code)})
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
  await page.fill('[name=playerRealName]',['Мира','Клим','Вера','Антон'][i])
  await page.fill('[name=heroName]',['Лира','Бран','Эмбер','Лан'][i])
  await page.selectOption('[name=classId]',id)
  await button('ready',i+1).tap()
 }
 await button('begin').tap()
 await page.waitForSelector('#content[data-stage=play]')
 const boxes=await page.locator('[data-seat-card] [data-cmd=ptt]').evaluateAll(els=>els.map(el=>{
  const {top,bottom,height,width}=el.getBoundingClientRect();return {top,bottom,height,width}
 }))
 assert.equal(boxes.length,4)
 assert.ok(boxes.every(b=>b.height>=44&&b.width>=44&&b.top>=0&&b.bottom<=844),JSON.stringify(boxes))
 report.buttons=boxes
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
  await page.fill('[name=text]',phrase)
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
 await page.locator('[data-seat-card="1"] [data-cmd=seat]').tap()
 await page.locator('[data-cmd="action"][data-id="encounter"]').tap()
 await button('accept-plan',1).waitFor()
 assert.equal(await page.locator('.shared-initiative').count(),0)
 await button('accept-plan',1).tap()
 await page.waitForSelector('.shared-initiative')
 assert.ok(await page.locator('.shared-initiative li').count()>=5)
 assert.equal(await page.locator('#arena canvas').count(),1)
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
 await page.screenshot({path:resolve(out,'initiative.jpg')})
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
