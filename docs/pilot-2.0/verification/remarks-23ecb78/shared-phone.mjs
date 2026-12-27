import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
import {networkInterfaces} from 'node:os'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {createServer} from 'node:http'
import {once} from 'node:events'
// Run at the repository root with a fresh output folder and a synthetic 4-rumour seed only.
assert.equal(process.argv.length,7,'Usage: node phone.mjs DIST GARDEN_DIR NEW_OUTPUT NIC SERVER_JAR_SHA256')
const src=process.cwd(),lan=join(src,'ops/pilot-2.0/lan')
const [home,garden,root]=process.argv.slice(2,5).map(value=>resolve(value))
const {words}=await import(src+'/pilot-v2/mobile-shell/src/browser/campaign-words.mjs')
const {startPreview,stopPreview,unusedPort}=await import(lan+'/campaign-probe.mjs')
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE)
const nic=process.argv[5], ip=networkInterfaces()[nic].find(row=>row.family==='IPv4').address,port=await unusedPort(ip), origin='http://'+ip+':'+port
const hash=process.argv[6]
assert.match(hash,/^[a-f0-9]{64}$/)
assert.equal(createHash('sha256').update(await readFile(join(home,'lib/server-app-2.0.0-dev.jar'))).digest('hex'),hash)
await mkdir(root,{mode:0o700})
let server,browser
const env={PATH:process.env.PATH,HOME:process.env.HOME,JAVA_HOME:process.env.JAVA_HOME,AETHERION_CAMPAIGN:'1',AETHERION_PREVIEW_PORT:String(port),AETHERION_AI_PORT:process.env.AETHERION_AI_PORT||'11434',AETHERION_AI_MODEL:process.env.AETHERION_AI_MODEL||'qwen3:4b-instruct',AETHERION_RECALL:'0',AETHERION_STORY_METRICS:'1'}
const start=()=>startPreview(process.execPath,[lan+'/preview.mjs',home,root+'/samples',nic,hash],env,origin,root+'/server.log')
const read=(f)=>JSON.parse(execFileSync('python3',['-B','-c',`import json,sqlite3,sys,pathlib
with sqlite3.connect(pathlib.Path(sys.argv[1]).as_uri()+'?mode=ro',uri=True) as d:
 assert d.execute('pragma integrity_check').fetchone()==('ok',) and not d.execute('pragma foreign_key_check').fetchall()
 s=json.loads(d.execute('select payload from campaign_saves').fetchone()[0])
 print(json.dumps(dict(n=d.execute('select count(*) from campaign_event_trail').fetchone()[0],story=len(s["base"]["story"]["history"]),remarks=s.get("remarks"),hero=s["base"]["story"]["group"]["heroes"][2]["character"],answer=s["base"].get("answer"), actors=s["actors"], minute=s.get("minute"))))`,f],{encoding:'utf8'}))
const samples=[]
try{
 server=await start()
 browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--no-proxy-server']})
 for(const [locale,seed,width,height] of [['RU','4-rumour',390,844],['EN','4-rumour',412,915]]) {
  const target=garden+'/seats-'+seed
  const live=JSON.parse(await readFile(target+'/before-action.json','utf8'))
  assert.equal(live.seats,4)
  assert.equal(live.seat,'p3')
  assert.equal(live.variant,'rumour')
  assert.ok(live.expectedStatement.includes('костяной гребень'))
  assert.equal(createHash('sha256').update(await readFile(target+'/before-action.sqlite')).digest('hex'),live.sourceSha256)
  live.words = locale==='RU' ? 'Ивена, «Лазурный штихель»: я лично отказываюсь от выдачи инструмента под залог и хочу уйти отсюда. Остальные решают за себя.' : 'Ивена, «Лазурный штихель»: предлагаю встретиться для выдачи инструмента у берёзовой беседки. Пока никуда не иду. Вы согласны?'
  const t=words[locale]
  const ctx=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true})
  assert.ok((await ctx.request.get(origin+'/')).ok())
  const cookie=(await ctx.cookies()).find(c=>c.name==='aetherionEntry')
  const folder=join(root,'samples','campaigns',createHash('sha256').update(cookie.value).digest('hex'))
  await mkdir(folder,{recursive:true,mode:0o700})
  const file=folder+'/campaign.sqlite'
  execFileSync('python3',['-B','-c',`import sqlite3,sys,pathlib
with sqlite3.connect(pathlib.Path(sys.argv[1]).as_uri()+'?mode=ro',uri=True) as a, sqlite3.connect(sys.argv[2]) as b:a.backup(b)`,target+'/before-action.sqlite',file])
  const baseline=read(file),page=await ctx.newPage(),errors=[],writes=[]
  page.on("requestfailed",r=>console.log("requestfailed",new URL(r.url()).pathname,r.failure()?.errorText));page.on("response",r=>{if(!r.ok())console.log("http",r.status(),new URL(r.url()).pathname)});page.on("pageerror",e=>console.log("pageerror",e.message));
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>{if(r.url()===origin+'/api/campaign'&&r.method()==='POST'){let p=r.postDataJSON(); if(p.verb)writes.push(p.verb)}})
  async function call(act) {
    const res=page.waitForResponse(r=>r.url()===origin+'/api/campaign'&&r.request().method()==='POST',{timeout:150000})
    await act();const response=await res;assert.equal(response.status(),200)
    const data=await response.json();return data.view??data
  }
  const before=await call(()=>page.goto(origin+'/'))
  assert.equal(before.revision,baseline.n)
  if(locale==='EN')await page.locator('#lang').click()
  const button=name=>page.getByRole('button',{name,exact:true}).filter({visible:true}).first()
  const input=page.getByLabel(t.words,{exact:true}).first()
  await input.fill(live.words,{timeout:30000})
  await button(t.review).tap({timeout:30000})
  await page.locator('blockquote').filter({hasText:live.words}).first().waitFor()
  const after=await call(()=>button(t.confirm).tap({timeout:30000}))
  console.log(locale,after.revision,after.answer.kind)
  assert.equal(after.revision,before.revision+1)
  assert.equal(after.seat,live.seat)
  assert.equal(after.answer.kind,'SCENE')
  assert.ok(after.answer.development.includes(live.words))
  const spoken=read(file)
  assert.deepEqual(spoken.remarks,[{position:baseline.story,source:15}])
  assert.equal(spoken.story,baseline.story+1)
  const reopened=await call(()=>page.reload())
  assert.deepEqual(reopened.answer,after.answer)
  if(locale==='EN'&&await button(words.RU.review).isVisible())await page.locator('#lang').click()
  await call(()=>button(t.CONTINUE).tap({timeout:45000}))
  await page.locator('[name=next]').selectOption('p4',{timeout:45000})
  const curtain=await call(()=>button(t.pass).tap({timeout:45000}))
  assert.deepEqual(Object.keys(curtain).sort(),['phase','revision','seat'])
  assert.equal(curtain.phase,'HANDOFF')
  await button(t.reveal).waitFor({timeout:10000})
  const shield=await page.locator('body').innerText()
  for(const hidden of ['Лазурный',baseline.hero,'костяной гребень']) assert.ok(!shield.includes(hidden))
  await page.screenshot({path:root+'/'+locale+'-handoff.png'})
  const next=await call(()=>button(t.reveal).tap({timeout:45000}))
  assert.equal(next.seat,'p4')
  const personal = locale==='RU' ? 'От чего герой '+baseline.hero+' (p3) лично отказался? Отказ одного меняет решение остальных?' : 'Что герой '+baseline.hero+' (p3) предложил и приняли ли вы предложение?'
  const question='Ивена, «Лазурный штихель»: какие общие условия сейчас действуют? '+personal
  await page.locator('[name=kind]').selectOption('QUESTION',{timeout:45000})
  await input.fill(question,{timeout:30000})
  await button(t.review).tap({timeout:30000})
  await page.locator('blockquote').filter({hasText:question}).first().waitFor()
  const heard=await call(()=>button(t.confirm).tap({timeout:30000}))
  assert.equal(heard.answer.kind,'ANSWER')
  assert.ok(heard.answer.reply.includes('не означают согласия'))
  assert.ok(heard.answer.reply.includes(live.words) && heard.answer.reply.includes(baseline.hero) && heard.answer.reply.includes(live.expectedStatement))
  const readback=read(file)
  assert.deepEqual(readback.actors,baseline.actors)
  assert.equal(readback.minute,baseline.minute)
  assert.equal(readback.story,spoken.story)
  assert.deepEqual(readback.remarks,spoken.remarks)
  assert.equal(readback.n,baseline.n+5)
  assert.deepEqual(readback.answer,heard.answer)
  const reloaded=await call(()=>page.reload())
  assert.deepEqual(reloaded.answer,heard.answer)
  if(locale==='EN'&&await button(words.RU.review).isVisible())await page.locator('#lang').click()
  const response=page.getByText(heard.answer.reply,{exact:true}).filter({visible:true}).first()
  await response.waitFor({timeout:30000})
  await response.evaluate(el=>el.scrollIntoView({block:'center'}))
  await page.screenshot({path:root+'/'+locale+'.png'})
  assert.deepEqual(writes,['SPEAK','CONTINUE','PASS','REVEAL','SPEAK'])
  assert.deepEqual(errors,[])
  assert.deepEqual(read(file),readback)
  assert.equal(createHash('sha256').update(await readFile(target+'/before-action.sqlite')).digest('hex'),live.sourceSha256)
  samples.push({locale,width,height,seed,revision:heard.revision,from:live.seat,to:next.seat,sourceHash:live.sourceSha256,storyDelta:readback.story-baseline.story,answer:heard.answer.reply,reload:true,writes})
  await ctx.close()
 }
 await writeFile(root+'/proof.json',JSON.stringify({samples,hash},null,2))
 console.log('CHROME LOCAL PASS',samples.length)
}finally{await browser?.close();await stopPreview(server)}
