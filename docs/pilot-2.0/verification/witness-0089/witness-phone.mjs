import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
import {networkInterfaces} from 'node:os'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
// Run at the repository root with a fresh output folder and a synthetic station seed from campaign-present-sound.py only.
assert.equal(process.argv.length,7,'Usage: node witness-phone.mjs DIST STATION_SEED NEW_OUTPUT NIC SERVER_JAR_SHA256')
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
 print(json.dumps(dict(n=d.execute('select count(*) from campaign_event_trail').fetchone()[0],story=len(s["base"]["story"]["history"]),remarks=s.get("remarks"),hearings=len(s["placeHistory"]["hearings"]),answer=s["base"].get("answer"), actors=s["actors"], minute=s.get("minute"))))`,f],{encoding:'utf8'}))
const samples=[]
try{
 server=await start()
 browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--no-proxy-server']})

 for (const [locale,width,height] of [['RU',390,844],['EN',412,915]]) {
  const begin='Над стойкой непрерывно вращается барабан: его полотняная лента ритмично шуршит.'
  const heard='Таиса — «Перед рассветом над крышей раздался один низкий гул. Затем стало тихо.»'
  const t=words[locale]
  const ctx=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true})
  assert.ok((await ctx.request.get(origin+'/')).ok())
  const cookie=(await ctx.cookies()).find(c=>c.name==='aetherionEntry')
  const folder=join(root,'samples','campaigns',createHash('sha256').update(cookie.value).digest('hex'))
  await mkdir(folder,{recursive:true,mode:0o700})
  const file=folder+'/campaign.sqlite'
  execFileSync('python3',['-B','-c',`import sqlite3,sys,pathlib
with sqlite3.connect(pathlib.Path(sys.argv[1]).as_uri()+'?mode=ro',uri=True) as a, sqlite3.connect(sys.argv[2]) as b:a.backup(b)`,garden+'/campaign.sqlite',file])
  const baseline=read(file),page=await ctx.newPage(),errors=[],writes=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>{if(r.url()===origin+'/api/campaign'&&r.method()==='POST'){let p=r.postDataJSON(); if(p.verb)writes.push(p.verb)}})
  async function call(act) {
    const res=page.waitForResponse(r=>r.url()===origin+'/api/campaign'&&r.request().method()==='POST',{timeout:520000})
    await act();const response=await res;assert.equal(response.status(),200)
    const data=await response.json();return data.view??data
  }
  const before=await call(()=>page.goto(origin+'/'))
  assert.equal(before.revision,baseline.n)
  if(locale==='EN')await page.locator('#lang').click()
  const button=name=>page.getByRole('button',{name,exact:true}).filter({visible:true}).first()
  const input=page.getByLabel(t.words,{exact:true}).first()

  assert.equal(before.seat,'p2')
  assert.equal(baseline.hearings,0)
  const restored=async()=> {
    const view=await call(()=>page.reload())
    if(locale==='EN'&&await button(words.RU.review).isVisible())await page.locator('#lang').click()
    return view
  }
  const question=async(line,expected,delta) => {
    await page.locator('[name=kind]').selectOption('QUESTION')
    await input.fill(line)
    await button(t.review).tap()
    await page.locator('blockquote').filter({hasText:line}).first().waitFor()
    const result=await call(()=>button(t.confirm).tap())
    assert.equal(result.answer.reply,expected)
    const state=read(file)
    assert.equal(state.hearings,delta)
    assert.equal(state.story,baseline.story)
    assert.deepEqual(state.actors,baseline.actors)
    assert.equal(state.minute,baseline.minute)
    assert.deepEqual((await restored()).answer,result.answer)
    assert.deepEqual(read(file),state)
    const reply=page.getByText(expected,{exact:true}).filter({visible:true}).first()
    await reply.waitFor()
    await reply.evaluate(el=>el.scrollIntoView({block:'center'}))
    await page.screenshot({path:join(root,locale+'-'+delta+'.png')})
    return state.n
  }
  const now=await question('Таиса, что сейчас шуршит над стойкой?',begin,0)
  const past=await question('Таиса, что вы лично слышали здесь двенадцать часов назад?',heard,1)
  assert.equal(now,baseline.n+1)
  assert.equal(past,now+1)
  await page.locator('[name=next]').selectOption('p1')
  const curtain=await call(()=>button(t.pass).tap())
  assert.equal(curtain.phase,'HANDOFF')
  assert.deepEqual(Object.keys(curtain).sort(),['phase','revision','seat'])
  await button(t.reveal).waitFor()
  assert.ok(!(await page.locator('body').innerText()).includes('низкий гул'))
  const next=await call(()=>button(t.reveal).tap())
  assert.equal(next.seat,'p1')
  assert.ok(!JSON.stringify(next).includes('низкий гул'))
  assert.ok(!JSON.stringify(await restored()).includes('низкий гул'))
  assert.deepEqual(writes,['SPEAK','SPEAK','PASS','REVEAL'])
  assert.deepEqual(errors,[])
  samples.push({locale,width,height,from:before.seat,to:next.seat,baseline:baseline.n,now,past,revision:next.revision,
      hears:[0,1],answersRestored:true,privateAfterHandoff:true,writes})
  console.log(locale,'PASS')
  await ctx.close()
 }
 await writeFile(root+'/proof.json',JSON.stringify({samples,hash},null,2))
}finally{await browser?.close();await stopPreview(server)}
