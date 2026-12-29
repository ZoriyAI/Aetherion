import {unusedPort} from './verify-character-controls.mjs';
import {chooseEndingHeroes,endingWorldResponse} from './verify-ending-world.mjs';
// Chromium or WebKit -> isolated LAN HTTP -> packaged JVM -> SQLite, ADR-0079.
// Players and storyteller are SCRIPTED; no live-AI, physical-phone or human acceptance claim.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdir,writeFile,readFile,readdir} from 'node:fs/promises';
import {networkInterfaces} from 'node:os';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomBytes} from 'node:crypto';
import {BlockList} from 'node:net';
import {modelFixture} from './campaign-fixtures.mjs';
import {startPreview,stopPreview} from './campaign-probe.mjs';
import {words} from '../../../pilot-v2/mobile-shell/src/browser/campaign-words.mjs';
const [distribution,output,nic,checksum]=process.argv.slice(2);
const engine=process.env.PILOT_BROWSER_ENGINE??'chromium';
const locales=process.env.PILOT_ENDING_LOCALE?[process.env.PILOT_ENDING_LOCALE]:['RU','EN'];
const tableSizes=process.env.PILOT_ENDING_SEATS?[Number(process.env.PILOT_ENDING_SEATS)]:[2,1,3,4];
assert.ok(locales.every(locale=>['RU','EN'].includes(locale))&&tableSizes.every(count=>[1,2,3,4].includes(count)),'Invalid isolated ending case');
assert.ok(['chromium','webkit'].includes(engine),'Choose chromium or webkit');
assert.ok(distribution&&output&&nic&&/^[a-f0-9]{64}$/.test(checksum??''),
  'Usage: node verify-endings.mjs <distribution> <NEW evidence directory> <private NIC> <JAR SHA256>');
assert.ok(process.env.PLAYWRIGHT_MODULE,'Set PLAYWRIGHT_MODULE');
const home=resolve(distribution),root=resolve(output),launcher=fileURLToPath(new URL('./preview.mjs',import.meta.url));
const addresses=networkInterfaces()[nic]?.filter(row=>row.family==='IPv4'&&!row.internal);
assert.equal(addresses?.length,1,'Select exactly one private IPv4 NIC');
const address=addresses[0].address,privateIps=new BlockList();
for(const [network,prefix] of [['10.0.0.0',8],['172.16.0.0',12],['192.168.0.0',16]]) privateIps.addSubnet(network,prefix);
assert.ok(privateIps.check(address),'Private NIC required');await mkdir(root,{mode:0o700});
const save=(name,value)=>writeFile(join(root,name),JSON.stringify(value,null,2)+'\n',{mode:0o600,flag:'wx'});
const sessions=[],results=[],providerErrors=[],network=[];
function track(page) {
  const log=(request,status)=>{
    const url=new URL(request.url());
    if(url.origin!==origin)return;
    network.push({at:Date.now(),path:url.pathname,method:request.method(),status});
    if(network.length>90)network.shift();
  };
  page.on('request',request=>log(request,'start'));
  page.on('requestfailed',request=>log(request,request.failure()?.errorText??'failed'));
  page.on('response',response=>log(response.request(),response.status()));
}
let server,browser,calls=0,current='startup',language='RU';
const storytellers={
  RU:{names:['Ива','Борен','Лин','Рута'],place:'Пристань семи ветров',line:'Мы оставляем маяк смотрителю и отправляемся своим путём.',
    reply:'Смотритель поднял фонарь над причалом.',change:'Пока лодка уходила в туман, на берегу ещё долго горел свет.',
    quotes:['Оставляю тебе ключ.','Увидимся весной.','Нас ждёт открытое море.','За тех, кто остался на берегу.']},
  EN:{names:['Iva','Boren','Linn','Ruta'],place:'Seven Winds Pier',line:'We leave the lighthouse with its keeper and head out to sea.',
    reply:'The keeper lifted his lantern above the pier.',change:'Long after the boat slipped into the fog, a light still shone on shore.',
    quotes:['The key is yours.','See you in spring.','The open sea awaits.','To those we left on shore.']},
};
const model=createServer(async(req,res)=>{
  try {
    assert.equal(req.url,'/v1/chat/completions');const chunks=[];for await(const chunk of req) chunks.push(chunk);
    const input=JSON.parse(Buffer.concat(chunks).toString('utf8'));calls++;
    const world=input.response_format.json_schema.name==='world_ideas';
    const response=world?endingWorldResponse(input,language):modelFixture(input),story=storytellers[language];
    if (response.place) response.place=story.place;
    if(input.response_format.json_schema.name==='ARCHITECT'&&language==='EN')Object.assign(response,{person:'Keeper',need:'Keep the lighthouse open',central:'Check harbour signals',side:'Deliver a letter to the keeper'});
    if (response.kind==='SCENE') Object.assign(response,{reply:story.reply,development:story.change});
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(response)}}]}));
  } catch(error) {providerErrors.push(error.message);res.writeHead(500).end();}
});
model.listen(await unusedPort('127.0.0.1'),'127.0.0.1');await once(model,'listening');
const port=await unusedPort(address),origin=`http://${address}:${port}`;
const env={PATH:process.env.PATH,HOME:process.env.HOME,...(process.env.JAVA_HOME?{JAVA_HOME:process.env.JAVA_HOME}:{}),
  AETHERION_CAMPAIGN:'1',AETHERION_PREVIEW_PORT:String(port),AETHERION_AI_PORT:String(model.address().port),
  AETHERION_AI_MODEL:'campaign-http-contract',AETHERION_RECALL:'0',AETHERION_WORLD_SOURCES:'off'};
const start=async()=>{server=await startPreview(process.execPath,[launcher,home,join(root,'samples'),nic,checksum],env,origin,join(root,'server.log'));};
const button=(s,key)=>s.page.getByRole('button',{name:s.t[key],exact:true});
const control=(s,name)=>s.page.locator(`[data-action="${name}"]`);
async function command(s,verb,action) {
  current=s.name+':'+verb;
  const waiting=s.page.waitForResponse(r=>r.url()===origin+'/api/campaign'&&(r.request().postDataJSON().verb??'RESUME')===verb);
  const [,response]=await Promise.all([action(),waiting]),body=await response.json();
  assert.equal(response.status(),200,JSON.stringify(body));assert.equal(body.status,200,JSON.stringify(body));
  assert.equal(response.headers()['cache-control'],'no-store');await s.page.locator('#stage[aria-busy="false"]').waitFor();
  s.reply=body;s.view=body.view;s.gameId=body.gameId;s.lastCommand=response.request().postDataJSON();
  if(verb!=='RESUME') s.commands.push({verb,input:s.lastCommand.input,revision:s.view.revision,seat:s.view.seat});
  return body;
}
const click=(s,verb,key)=>command(s,verb,()=>button(s,key).click());
async function showFinish(s) {
  const target=control(s,'finish');
  if(!await target.isVisible()) await target.locator('xpath=ancestor::details').locator('summary').click();
  await target.waitFor();return target;
}
async function vote(s,name) {
  const target=name==='finish'?await showFinish(s):control(s,name);
  return command(s,'FINALE',()=>target.click());
}
async function snapshot(s,label) {
  const layout=await s.page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,
    stageOverflow:document.getElementById('campaign-sheet').scrollWidth>document.getElementById('campaign-sheet').clientWidth}));
  assert.equal(layout.width,s.viewport.width);assert.ok(layout.scrollWidth<=layout.width+1);assert.equal(layout.stageOverflow,false);
  await s.page.screenshot({path:join(root,s.name+'-'+label+'.png'),fullPage:true});
  await save(s.name+'-'+label+'.json',{view:s.view,layout,text:await s.page.locator('#stage').innerText()});
  s.screenshots.push(s.name+'-'+label+'.png');
}
async function api(s,payload,status=200) {
  const response=await s.page.request.post(origin+'/api/campaign',{headers:{Origin:origin,'X-Preview':'1'},data:payload});
  const body=await response.json();assert.equal(response.status(),status,JSON.stringify(body));assert.equal(body.status,status);return body;
}
async function reload(s,label,restart=false) {
  const before=structuredClone(s.reply),stored=sqliteReadback(),count=calls;
  if(restart) {await stopPreview(server);await start();}
  assert.deepEqual(await command(s,'RESUME',()=>s.page.reload()),before,'Reload/restart preserves exact committed projection');
  assert.equal(calls,count);assert.deepEqual(sqliteReadback(),stored);await snapshot(s,label);
}
async function reveal(s) {
  assert.equal(s.view.phase,'HANDOFF');assert.deepEqual(Object.keys(s.view).sort(),['phase','revision','seat']);
  assert.equal(await s.page.locator('#stage input,#stage textarea,#stage select').count(),0);
  assert.equal(await s.page.locator('#campaign-actions button').count(),1);
  assert.doesNotMatch(await s.page.locator('#stage').innerText(),/Fictional-|FINAL-QUOTE|Смотритель|Тестовая пристань/);
  const story=storytellers[s.locale],rendered=await s.page.locator('#stage').innerText();
  for(const value of [...story.names,...story.quotes,story.place,story.change]) assert.ok(!rendered.includes(value));
  await reload(s,'handoff-'+s.view.revision);
  assert.equal(await s.page.evaluate(()=>JSON.parse(sessionStorage.getItem('p2campaignOperation')??'null')),null);
  await click(s,'REVEAL','reveal');s.handoffs++;
}
async function fresh(locale,count) {
  language=locale;
  const viewport=locale==='RU'?{width:390,height:844}:{width:412,height:915};
  const context=await browser.newContext({viewport,isMobile:true,hasTouch:true}),page=await context.newPage();page.setDefaultTimeout(30000);track(page);
  const seats=Array.from({length:count},(_,i)=>'p'+(i+1));
  const s={name:['solo','two','three','four'][count-1]+'-'+locale,locale,viewport,context,page,seats,t:words[locale],commands:[],errors:[],handoffs:0,screenshots:[]};
  page.on('pageerror',error=>s.errors.push(error.message));sessions.push(s);
  await command(s,'RESUME',()=>page.goto(origin+'/'));if(locale==='EN') await page.locator('#lang').click();
  const world=await chooseEndingHeroes(page,locale,seats,storytellers[locale].names,label=>snapshot(s,label));
  await save(s.name+'-architect.json',world.events.at(-1).result);s.architectStages=world.events.flatMap(event=>event.stage?[event.stage]:[]);
  await command(s,'CREATE',()=>world.submit.click());await click(s,'ACCEPT','accept');assert.notEqual(s.view.canFinish,true);
  assert.equal(await control(s,'finish').count(),0);
  await page.locator('[name=words]').fill(storytellers[locale].line);await button(s,'review').click();
  await click(s,'SPEAK','confirm');assert.equal(s.view.phase,'PLAY');assert.equal(s.view.canFinish,true);assert.ok(s.view.recent.length);
  s.publicRecent=structuredClone(s.view.recent);
  const pause=page.locator('[data-finale-pause]');await showFinish(s);
  assert.equal(await pause.innerText(),s.t.finalePause);assert.notEqual(await control(s,'finish').innerText(),s.t.finalePause);
  await snapshot(s,'public-choice-and-pause');await reload(s,'paused-reload');return s;
}
async function finale(s,stage,signed) {
  assert.equal(s.view.phase,'PLAY');assert.deepEqual(Object.keys(s.view).sort(),['finale','phase','revision','seat']);
  assert.equal(s.view.finale.stage,stage);assert.deepEqual(s.view.finale.signed,signed);
  assert.deepEqual(s.view.finale.heroes.map(h=>h.seat),s.seats);
  assert.ok(s.view.finale.memories.length,'Finale remembers a real public action');
  const memory=s.publicRecent.at(-1).gm;
  assert.ok(s.view.finale.memories.some(value=>value.reply===memory.reply&&value.development===memory.development));
  s.minute??=s.view.finale.minute;assert.equal(s.view.finale.minute,s.minute,'Votes do not advance world time');
  assert.equal(await s.page.locator('#stage [name=next],#stage [name=classGold],#stage [name=strength],#stage [data-personal-page]').count(),0);
  assert.equal(await button(s,'CONTINUE').count(),0);assert.equal(await button(s,'review').count(),0);
}
async function sign(s,text='') {
  const reopening=s.view.finale.stage==='REOPEN',form=s.page.locator('[data-form="finale-sign"]'),field=form.locator('[name=words]');
  for(const key of ['finale-sign','finale-decline']) {
    const box=await control(s,key).boundingBox();
    assert.ok(box&&box.y>=0&&box.y+box.height<=s.viewport.height+1&&box.height>=44,'Visible choice on first screen: '+key);
  }
  assert.equal(await field.count(),reopening?0:1);
  if(!reopening) {assert.equal(await field.getAttribute('maxlength'),'200');assert.equal(await field.getAttribute('required'),null);await field.fill(text);}
  await command(s,'FINALE',()=>control(s,'finale-sign').click());
  assert.deepEqual(s.lastCommand.input,{decision:'SIGN',words:reopening?'':text});
}
async function decline(s) {
  await vote(s,'finish');assert.deepEqual(s.lastCommand.input,{decision:'PROPOSE'});await finale(s,'CLOSE',[]);
  await sign(s,'FINAL-QUOTE declined chapter');await reveal(s);await finale(s,'CLOSE',['p1']);
  await snapshot(s,'decline-choice');await vote(s,'finale-decline');
  assert.equal(s.view.seat,'p2');assert.equal(s.view.canFinish,true);assert.ok(!s.view.finale);
  await snapshot(s,'declined');
}
async function round(s,stage) {
  const first=s.view.seat,offset=s.seats.indexOf(first),order=s.seats.map((_,i)=>s.seats[(offset+i)%s.seats.length]);
  const signed=[],quotes=[];
  for(const seat of order) {
    assert.equal(s.view.seat,seat);await finale(s,stage,signed);
    const text=stage==='CLOSE'&&signed.length?storytellers[s.locale].quotes[s.seats.indexOf(seat)]:'';
    await snapshot(s,stage.toLowerCase()+'-choice-'+seat);await sign(s,text);signed.push(seat);quotes.push({seat,text});
    if(signed.length<order.length) await reveal(s);
  }
  if(stage==='CLOSE') {await finale(s,'CLOSED',signed);s.closedQuotes=quotes;}
  else {assert.equal(s.view.phase,'PLAY');assert.ok(!s.view.finale);assert.deepEqual(s.view.recent,s.publicRecent,'Final quotes do not create world events');}
}
async function play(s) {
  const count=calls;
  if(s.seats.length>1) await decline(s);
  await vote(s,'finish');await finale(s,'CLOSE',[]);assert.deepEqual(s.lastCommand.input,{decision:'PROPOSE'});
  await snapshot(s,'proposed');await round(s,'CLOSE');
  const closed=structuredClone(s.reply),payload=structuredClone(s.lastCommand);
  assert.deepEqual(s.view.finale.words,s.closedQuotes);await snapshot(s,'closed');
  assert.deepEqual(await api(s,payload),closed,'Exact final signature retry cannot append a new vote');
  await api(s,{...payload,operation:randomBytes(16).toString('hex')},409);
  await reload(s,'closed-reload');await reload(s,'closed-restart',true);
  await vote(s,'finale-reopen');assert.deepEqual(s.lastCommand.input,{decision:'REOPEN'});await finale(s,'REOPEN',[]);
  assert.deepEqual(s.view.finale.words,s.closedQuotes,'Closed quotes survive reopening proposal');
  await snapshot(s,'reopen-proposed');await reload(s,'reopen-reload');await round(s,'REOPEN');
  assert.equal(calls,count,'All votes, reveals, reloads and restart use no storyteller');await snapshot(s,'reopened');
  assert.equal(s.view.canFinish,true);await showFinish(s);
}
function sqliteReadback() {
  const program=`import sys,json,sqlite3,hashlib
from pathlib import Path
out=[]
for path in sorted(Path(sys.argv[1]).rglob('campaign.sqlite')):
 with sqlite3.connect(path.resolve().as_uri()+'?mode=ro',uri=True) as db:
  assert db.execute('PRAGMA integrity_check').fetchone()==('ok',)
  assert not db.execute('PRAGMA foreign_key_check').fetchall()
  payload=db.execute('SELECT payload FROM campaign_saves').fetchall()
  rows=db.execute('SELECT revision,operation,seat,verb FROM campaign_event_trail ORDER BY revision').fetchall()
  assert len({row[1] for row in rows})==len(rows)
  out.append(dict(file=str(path.relative_to(Path(sys.argv[1]))),events=rows,payloadSha256=hashlib.sha256(json.dumps(payload).encode()).hexdigest()))
print(json.dumps(out))`;
  return JSON.parse(execFileSync('python3',['-B','-c',program,join(root,'samples')],{encoding:'utf8'}));
}
async function artifactIdentity() {
  const jar=(await readdir(join(home,'lib'))).find(name=>/^server-app-[^/]+\.jar$/.test(name));assert.ok(jar);
  const hash=createHash('sha256').update(await readFile(join(home,'lib',jar))).digest('hex');assert.equal(hash,checksum);
  return {distribution:home,serverJar:jar,serverJarSha256:hash};
}
try {
  const artifacts=await artifactIdentity();await save('artifacts.json',artifacts);await start();
  const launcherType=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE)[engine];
  const executablePath=process.env.PLAYWRIGHT_EXECUTABLE_PATH;
  browser=await launcherType.launch(engine==='webkit'?{headless:true,executablePath}:
    {headless:true,executablePath:executablePath||'/usr/bin/google-chrome',args:['--no-sandbox','--no-proxy-server']});
  for(const locale of locales) for(const count of tableSizes) {
    const s=await fresh(locale,count);await play(s);assert.deepEqual(s.errors,[]);
    results.push({locale,viewport:s.viewport,seats:count,gameId:s.gameId,commands:s.commands,handoffs:s.handoffs,screenshots:s.screenshots,errors:s.errors,architectStages:s.architectStages});
    await save(s.name+'-result.json',results.at(-1));await s.context.close();console.log('PASS '+s.name);
  }
  assert.deepEqual(providerErrors,[]);assert.deepEqual(await artifactIdentity(),artifacts);
  const stored=sqliteReadback();assert.equal(stored.length,results.length);
  for(const game of stored) assert.ok(game.events.some(event=>event[3]==='FINALE'));
  await save('sqlite-final.json',stored);
  await save('result.json',{status:'PASS',engine,boundary:'LAN HTTP JVM SQLite with SCRIPTED players and storyteller',results,modelCalls:calls,
    visibleArchitectBeforeHeroes:true,provider:'complete scripted world and storyteller',restart:true,decline:true,unanimousClose:true,unanimousReopen:true,soloSeparateConsent:true,opaqueHandoff:true,liveAi:false,physicalPhone:false,humanAcceptance:false});
} catch(error) {
  const active=sessions.at(-1);if(active&&!active.page.isClosed())await active.page.screenshot({path:join(root,'failure.png'),fullPage:true});
  await save('failure.json',{current,error:error.message,stack:error.stack,completed:results,providerErrors,network,pageErrors:sessions.at(-1)?.errors,lastView:sessions.at(-1)?.view});
  console.error(current,error);process.exitCode=1;
} finally {await browser?.close();await stopPreview(server);await new Promise(resolve=>model.close(resolve));}
