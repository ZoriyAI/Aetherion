import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
import {networkInterfaces} from 'node:os'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
// Run at the repository root with a fresh output folder and a synthetic 4-rumour seed only.
assert.equal(process.argv.length,7,'Usage: node speech-recovery.mjs DIST GARDEN_DIR NEW_OUTPUT NIC SERVER_JAR_SHA256')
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
 browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--no-proxy-server']})
 for (const [mode,locale,kind,width,height] of [
   ['retry','RU','FREE',390,844],
   ['sleep','EN','FREE',412,915],
   ['question','RU','QUESTION',390,844],
   ['before','EN','FREE',412,915],
   ['reload','RU','QUESTION',390,844],
 ]) {
  server=await start()
  const seed='4-rumour'
  const target=garden+'/seats-'+seed
  const live=JSON.parse(await readFile(target+'/before-action.json','utf8'))
  assert.equal(live.seats,4)
  assert.equal(live.seat,'p3')
  assert.equal(live.variant,'rumour')
  assert.ok(live.expectedStatement.includes('костяной гребень'))
  assert.equal(createHash('sha256').update(await readFile(target+'/before-action.sqlite')).digest('hex'),live.sourceSha256)
  live.words = locale==='RU' ? 'Ивена, «Лазурный штихель»: я лично отказываюсь от выдачи инструмента под залог и хочу уйти отсюда. Остальные решают за себя.' : 'Ивена, «Лазурный штихель»: предлагаю встретиться для выдачи инструмента у берёзовой беседки. Пока никуда не иду. Вы согласны?'
  if(kind==='QUESTION')live.words='Ивена, «Лазурный штихель»: какие общие условия сейчас действуют?'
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
  if(kind==='QUESTION')await page.locator('[name=kind]').selectOption(kind)
  await input.fill(live.words,{timeout:30000})
  await button(t.review).tap({timeout:30000})
  await page.locator('blockquote').filter({hasText:live.words}).first().waitFor()
  const api=origin+'/api/campaign'
  const metrics=async()=>[...(await readFile(root+'/server.log','utf8')).matchAll(/^STORY_METRICS role=(\w+) calls=1 transportRetries=0 ms=(\d+) completed=true/gm)]
    .map(([,role,ms])=>({role,ms:Number(ms)}))
  const startAt=(await metrics()).length
  let original, lost, wireFailure
  const checks=[]
  await page.route(api,async route=>{
    try{
      const request=route.request(), body=request.postDataJSON()
      if(body.checkSpeech) {
        assert.deepEqual(Object.keys(body).sort(),['checkSpeech','gameId'])
        const {gameId,...sent}=JSON.parse(original)
        assert.equal(gameId,body.gameId)
        assert.equal(JSON.stringify(sent),JSON.stringify(body.checkSpeech))
        checks.push('read')
      }
      if(body.verb!=='SPEAK')return route.continue()
      if(original) {
        assert.equal(request.postData(),original)
        return route.continue()
      }
      original=request.postData()
      assert.equal(body.input.line.words,live.words)
      assert.equal(body.input.line.kind,kind)
      if(mode!=='before'){
        const upstream=await route.fetch({headers:{...request.headers(),connection:'close'},timeout:510000,maxRedirects:0,maxRetries:0})
        assert.equal(upstream.status(),200)
        lost=(await upstream.json()).view
      }
      await route.abort('failed')
    }catch(e){wireFailure=e; await route.abort('failed')}
  })
  await button(t.confirm).tap({timeout:30000})
  await button(t.retry).waitFor({timeout:520000})
  if(wireFailure)throw Error('Could not deliver test request to preview in '+mode+' ('+wireFailure.name+')')
  const snapshot=read(file)
  assert.equal(snapshot.n,baseline.n+(mode==='before'?0:1))
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('p2campaignOperation')),original)
  const preRetryCalls=(await metrics()).length
  if(mode==='question'||mode==='reload'){
    await stopPreview(server)
    server=await start()
  }
  const resume=()=>call(()=>page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange'))))
  let after
  if(mode==='before'){
    const restored=await resume()
    assert.deepEqual(restored,before)
    assert.equal((await metrics()).length,startAt)
    await button(t.retry).waitFor()
    assert.deepEqual(writes,['SPEAK'])
    after=await call(()=>button(t.retry).tap())
  } else if(mode==='retry')after=await call(()=>button(t.retry).tap())
  else if(mode==='reload')after=await call(()=>page.reload())
  else after=await resume()
  if(wireFailure)throw Error('Could not deliver test request to preview in '+mode+' ('+wireFailure.name+')')
  const explicit=mode==='retry'||mode==='before'
  assert.equal(checks.length,mode==='retry'?0:1)
  assert.equal(after.speechReceived,explicit?undefined:true)
  const {speechReceived,...current}=after
  if(lost)assert.deepEqual(current,lost)
  assert.equal(current.revision,before.revision+1)
  assert.equal(current.seat,live.seat)
  assert.equal(current.answer.kind,kind==='QUESTION'?'ANSWER':'SCENE')
  if(kind==='FREE')assert.ok(current.answer.development.includes(live.words))
  const spoken=read(file)
  assert.equal(spoken.story,baseline.story+(kind==='FREE'?1:0))
  assert.equal(spoken.n,baseline.n+1)
  assert.equal(spoken.minute,baseline.minute)
  assert.deepEqual(spoken.actors,baseline.actors)
  if(lost){
    assert.deepEqual(spoken,snapshot)
    assert.equal((await metrics()).length,preRetryCalls)
  }
  await input.waitFor()
  assert.equal((await input.inputValue()).length,0,'The already accepted draft is still in the input')
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('p2campaignOperation')),'null')
  assert.deepEqual(writes,explicit?['SPEAK','SPEAK']:['SPEAK'])
  const restored=await call(()=>page.reload())
  assert.deepEqual(restored,current)
  assert.deepEqual(read(file),spoken)
  assert.deepEqual(errors,[])
  assert.equal(createHash('sha256').update(await readFile(target+'/before-action.sqlite')).digest('hex'),live.sourceSha256)
  const calls=(await metrics()).slice(startAt)
  assert.ok(calls.length>0)
  samples.push({mode,locale,kind,width,height,serverRestart:mode==='question'||mode==='reload',from:baseline.n,to:spoken.n,historyDelta:spoken.story-baseline.story,
    calls,recoveryCalls:mode==='before'?null:startAt+calls.length-preRetryCalls,writes,receiptRead:checks.length,cleared:true,reload:true})
  await writeFile(root+'/proof.json',JSON.stringify({samples,hash},null,2))
  console.log(mode,locale,kind,spoken.n,calls.length,'PASS')
  await ctx.close()
  await stopPreview(server)
 }
}finally{await browser?.close();await stopPreview(server)}
