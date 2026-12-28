// ADR-0096: SCRIPTED Chromium -> selected LAN NIC -> packaged JVM -> retained SQLite backup.
// No model response substitution, physical phone, live AI, or human acceptance.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {createHash,randomBytes} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {networkInterfaces} from 'node:os';
import {BlockList} from 'node:net';
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {join,resolve,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {startPreview,stopPreview,unusedPort} from './campaign-probe.mjs';
import {visibleLocaleText} from './verify-parley-mind.mjs';
import {listen} from './verify-lay-on-hands-ui.mjs';
import {words} from '../../../pilot-v2/mobile-shell/src/browser/campaign-words.mjs';
const english=process.argv[2]==='--en',locale=english?'EN':'RU',args=process.argv.slice(english?3:2);
assert.equal(args.length,5,'Usage: verify-bonus-movement.mjs [--en] DIST SEED_ROOT NEW_OUTPUT NIC JAR_SHA');
assert.ok(process.env.PLAYWRIGHT_MODULE,'Set PLAYWRIGHT_MODULE to installed Playwright');
const [home,seed,root]=args.slice(0,3).map(value=>resolve(value)),[nic,jarSha]=args.slice(3),t=words[locale];
const sha=value=>createHash('sha256').update(value).digest('hex');
const inside=(parent,child)=>{const path=relative(parent,child);return path===''||(!path.startsWith('..')&&!path.startsWith('/'));};
assert.ok(!inside(seed,root)&&!inside(home,root),'Evidence must be outside seeds/distribution');
assert.match(jarSha,/^[a-f0-9]{64}$/);
const jars=(await readdir(join(home,'lib'))).filter(name=>/^server-app-[^/]+\.jar$/.test(name));
assert.equal(jars.length,1);const jar=join(home,'lib',jars[0]);assert.equal(sha(await readFile(jar)),jarSha);
const addresses=networkInterfaces()[nic]?.filter(row=>row.family==='IPv4'&&!row.internal);
assert.equal(addresses?.length,1,'Select one active private IPv4 interface');
const address=addresses[0].address,privateIps=new BlockList();
for(const [network,prefix] of [['10.0.0.0',8],['172.16.0.0',12],['192.168.0.0',16]]) privateIps.addSubnet(network,prefix);
assert.ok(privateIps.check(address),'Private LAN interface required');
const sqlite=file=>JSON.parse(execFileSync('python3',['-B','-c',`import sys,json,sqlite3,pathlib,hashlib
with sqlite3.connect(pathlib.Path(sys.argv[1]).as_uri()+'?mode=ro',uri=True) as db:
 assert db.execute('PRAGMA integrity_check').fetchone()==('ok',)
 assert not db.execute('PRAGMA foreign_key_check').fetchall()
 payloads=db.execute('SELECT payload FROM campaign_saves').fetchall()
 assert len(payloads)==1
 events=db.execute('SELECT revision,operation,seat,verb FROM campaign_event_trail ORDER BY revision').fetchall()
 assert len({row[1] for row in events})==len(events)
 payload=payloads[0][0]
 print(json.dumps(dict(state=json.loads(payload),events=events,payloadSha256=hashlib.sha256(payload.encode()).hexdigest())))`,file],{encoding:'utf8'}));
const orders=['CUNNING_DASH','CUNNING_DISENGAGE','PATIENT_DEFENSE','PATIENT_DEFENSE_FOCUS','STEP_OF_WIND','STEP_OF_WIND_FOCUS'];
const sources={};
for(const actor of ['monk','rogue']) {
  const file=join(seed,actor,'campaign','campaign.sqlite');sources[actor]={file,original:sqlite(file),sha:sha(await readFile(file))};
  const state=sources[actor].original.state;assert.equal(state.base.phase,'PLAY');assert.ok(state.battle||state.party);
  assert.equal(state.base.story.group.heroes.find(hero=>hero.seat===state.base.active).basis,actor.toUpperCase());
}
const unchanged=async()=>{for(const source of Object.values(sources)) {
  assert.equal(sha(await readFile(source.file)),source.sha);assert.deepEqual(sqlite(source.file),source.original);
}};
await mkdir(root,{mode:0o700});
const save=(name,value)=>writeFile(join(root,name),JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});
const compact=stored=>({payloadSha256:stored.payloadSha256,eventCount:stored.events.length,eventTrailSha256:sha(JSON.stringify(stored.events)),integrity:true,foreignKeys:true});
const pool=(view,key)=>view.runtime.resources.find(row=>row.pool===key)?.left;
const log=state=>state.battle?.decisions??state.party?.decisions;
const results=[],sessions=[];let server,browser,current='startup',modelCalls=0;
const model=createServer((req,res)=>{modelCalls++;req.resume();res.writeHead(503).end('Unexpected provider request');});
model.listen(0,'127.0.0.1');await once(model,'listening');
const port=await unusedPort(address),origin=`http://${address}:${port}`;
const env={PATH:process.env.PATH,HOME:process.env.HOME,...(process.env.JAVA_HOME?{JAVA_HOME:process.env.JAVA_HOME}:{}),
  AETHERION_CAMPAIGN:'1',AETHERION_PREVIEW_PORT:String(port),AETHERION_AI_PORT:String(model.address().port),
  AETHERION_AI_MODEL:'scripted-bonus-movement-no-provider-required',AETHERION_RECALL:'0',AETHERION_STORY_METRICS:'1'};
const launcher=fileURLToPath(new URL('./preview.mjs',import.meta.url));
const start=async()=>{server=await startPreview(process.execPath,[launcher,home,join(root,'samples'),nic,jarSha],env,origin,join(root,'server.log'));};
const button=(s,order)=>s.page.locator('#campaign-actions button[aria-describedby~="'+order+'-help"]');
async function call(s,verb,action) {
  current=s.name+':'+verb;
  const responsePromise=s.page.waitForResponse(response=>response.url()===origin+'/api/campaign'
    &&response.request().method()==='POST'&&(response.request().postDataJSON().verb??'RESUME')===verb);
  const [,response]=await Promise.all([action(),responsePromise]);const reply=await response.json();
  assert.equal(response.status(),200);assert.equal(reply.status,200);assert.ok(reply.view);
  assert.equal(response.headers()['cache-control'],'no-store');await s.page.locator('#stage[aria-busy="false"]').waitFor();
  s.reply=reply;s.view=reply.view;s.lastCommand=response.request().postDataJSON();return reply;
}
async function api(s,payload,status=200) {
  const response=await s.context.request.post(origin+'/api/campaign',{headers:{Origin:origin,'X-Preview':'1'},data:payload});
  const reply=await response.json();assert.equal(response.status(),status);assert.equal(reply.status,status);return reply;
}
async function reload(s) {
  const reply=structuredClone(s.reply),stored=sqlite(s.file),writes=s.writes.length;
  assert.deepEqual(await call(s,'RESUME',()=>s.page.reload()),reply);assert.deepEqual(sqlite(s.file),stored);
  assert.equal(s.writes.length,writes);assert.equal(await s.page.locator('html').getAttribute('lang'),locale.toLowerCase());
  assert.equal(await s.page.evaluate(()=>JSON.parse(sessionStorage.getItem('p2campaignOperation')??'null')),null);
}
async function snapshot(s,label) {
  const text=await visibleLocaleText(s,label);for(const code of [...orders,'FOCUS','jumpDoubled','disengaged']) assert.equal(text.includes(code),false,'Raw rule code');
  const layout=await s.page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,
    sheetOverflow:document.getElementById('campaign-sheet').scrollWidth>document.getElementById('campaign-sheet').clientWidth}));
  assert.equal(layout.width,s.width);assert.ok(layout.scrollWidth<=layout.width+1);assert.equal(layout.sheetOverflow,false);
  const file=s.name+'-'+label+'.png';await s.page.screenshot({path:join(root,file),fullPage:true});s.screenshots.push(file);
  await save(s.name+'-'+label+'.json',{locale,revision:s.view.revision,layout,mixedLocale:false,rawCodes:false,sqlite:compact(sqlite(s.file))});
}
async function readable(s,locator,label) {
  if(label==='choice-help') await s.page.locator('#'+s.order+'-title').evaluate(node=>node.scrollIntoView({block:'start'}));
  else await locator.evaluate(node=>node.scrollIntoView({block:'center'}));await s.page.waitForTimeout(230);
  const measured=await locator.evaluate(node=>{
    const r=node.getBoundingClientRect(),v=window.visualViewport,c={left:v?.offsetLeft??0,top:v?.offsetTop??0,
      right:(v?.offsetLeft??0)+(v?.width??innerWidth),bottom:(v?.offsetTop??0)+(v?.height??innerHeight)};
    for(let p=node.parentElement;p;p=p.parentElement) {
      const style=getComputedStyle(p),b=p.getBoundingClientRect();
      if(/(auto|scroll|hidden|clip)/.test(style.overflowX)){c.left=Math.max(c.left,b.left);c.right=Math.min(c.right,b.right);}
      if(/(auto|scroll|hidden|clip)/.test(style.overflowY)){c.top=Math.max(c.top,b.top);c.bottom=Math.min(c.bottom,b.bottom);}
    }
    return {rect:r.toJSON(),fullyVisible:r.width>0&&r.height>0&&r.left>=c.left&&r.top>=c.top&&r.right<=c.right&&r.bottom<=c.bottom};
  });
  assert.equal(measured.fullyVisible,true,'Clipped bonus movement information: '+label+' '+JSON.stringify(measured));
  await snapshot(s,label);return measured;
}
async function fresh(order,width,height) {
  const context=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true});
  assert.ok((await context.request.get(origin+'/')).ok());
  const cookie=(await context.cookies()).find(row=>row.name==='aetherionEntry');assert.ok(cookie);
  const parent=join(root,'samples','campaigns');await mkdir(parent,{recursive:true,mode:0o700});
  const folder=join(parent,sha(cookie.value));await mkdir(folder,{mode:0o700});const file=join(folder,'campaign.sqlite');
  const source=sources[order.startsWith('CUNNING')?'rogue':'monk'];
  execFileSync('python3',['-B','-c',`import sqlite3,sys,pathlib
with sqlite3.connect(pathlib.Path(sys.argv[1]).as_uri()+'?mode=ro',uri=True) as source, sqlite3.connect(sys.argv[2]) as target:
 source.backup(target)`,source.file,file]);assert.deepEqual(sqlite(file),source.original);
  const page=await context.newPage(),s={name:locale+'-'+width+'-'+order.toLowerCase(),locale,width,height,order,source,
    context,page,file,origin,t,errors:[],writes:[],expectedFailures:[],screenshots:[]};sessions.push(s);listen(s,page);
  await call(s,'RESUME',()=>page.goto(origin+'/'));if(english) await page.locator('#lang').tap();return s;
}
async function controls(s) {
  const before=sqlite(s.file);assert.equal(s.view.phase,'PLAY');assert.equal(s.view.battle.next,s.view.seat);
  assert.ok(s.view.battle.legal.includes(s.order),'Selected action must be legal');assert.equal(pool(s.view,'BONUS_ACTION'),1);
  for(const flag of ['disengaged','jumpDoubled']) assert.equal(Object.hasOwn(s.view.battle,flag),false,'Inactive flags omitted');
  for(const order of s.view.battle.legal.filter(order=>orders.includes(order))) {
    assert.ok(t[order]&&t[order+'Cost']&&t[order+'Help']);const control=button(s,order);
    assert.equal(await control.count(),1);assert.equal(await control.isEnabled(),true);assert.ok((await control.innerText()).startsWith(t[order]));
    assert.equal(await control.locator('.order-cost').innerText(),t[order+'Cost']);
    assert.equal(await control.locator('.order-cost').evaluate(node=>getComputedStyle(node).display),'block');
    assert.equal(await s.page.locator('#'+order+'-title').textContent(),t[order]);
    const described=(await control.getAttribute('aria-describedby')).split(/\s+/);
    assert.ok(described.includes(order+'-help'));
    assert.equal(await s.page.locator('#'+order+'-help').innerText(),t[order+'Help']);
  }
  const measured=await readable(s,button(s,s.order),'choice-cost');assert.ok(measured.rect.width>=44&&measured.rect.height>=44);
  await readable(s,s.page.locator('#'+s.order+'-help'),'choice-help');
  const sheet=await s.page.locator('#campaign-sheet').textContent();assert.ok(sheet.includes(t.battleMovementLeft));
  if(!s.order.startsWith('CUNNING')) {assert.ok(sheet.includes(t.FOCUS));assert.equal(pool(s.view,'FOCUS'),2);await readable(s,s.page.locator('#focus-stock'),'focus-stock');}
  assert.deepEqual(sqlite(s.file),before);assert.equal(s.writes.length,0);await reload(s);
}
function oneDecision(s,before,after,view) {
  assert.equal(after.events.length,before.events.length+1);assert.deepEqual(after.events.slice(0,-1),before.events);assert.equal(after.events.at(-1)[3],'BATTLE');
  const steps=log(after.state),old=log(before.state);assert.equal(steps.length,old.length+1);assert.deepEqual(steps.slice(0,-1),old);
  assert.equal(steps.at(-1).order??steps.at(-1).key,s.order);assert.deepEqual(steps.at(-1).rolls,[],'No dice');
  const focus=s.order.endsWith('_FOCUS')?1:0,dash=s.order.includes('DASH')||s.order.startsWith('STEP_OF_WIND');
  assert.equal(pool(view,'BONUS_ACTION'),0);assert.equal(pool(view,'ACTION'),pool(s.before,'ACTION'));
  assert.equal(pool(view,'REACTION'),pool(s.before,'REACTION'));assert.equal(pool(view,'FOCUS'),pool(s.before,'FOCUS')===undefined?undefined:pool(s.before,'FOCUS')-focus);
  assert.equal(view.runtime.currentHp,s.before.runtime.currentHp);assert.deepEqual(view.runtime.point,s.before.runtime.point);
  assert.deepEqual(view.runtime.slots,s.before.runtime.slots);assert.equal(view.runtime.concentration,s.before.runtime.concentration);
  assert.equal(view.battle.movementLeft,view.runtime.movementLeft);
  assert.equal(view.battle.movementLeft,s.before.battle.movementLeft*(dash?2:1),'Fresh full-speed turn gains exactly one Speed on Dash');
  const disengaged=s.order==='CUNNING_DISENGAGE'||s.order.startsWith('PATIENT_DEFENSE')||s.order==='STEP_OF_WIND_FOCUS';
  for(const [key,active] of [['disengaged',disengaged],['jumpDoubled',s.order==='STEP_OF_WIND_FOCUS']]) {
    assert.equal(Object.hasOwn(view.battle,key),active);if(active) assert.equal(view.battle[key],true);
  }
  assert.equal(Boolean(view.battle.dodging?.includes(view.seat)),s.order==='PATIENT_DEFENSE_FOCUS');
  assert.equal(view.battle.legal.some(order=>orders.includes(order)),false);assert.equal(view.minute,s.before.minute);
  const actor=after.state.actors[view.seat],unmaterialized=!focus&&!before.state.actors[view.seat].resources.some(row=>row.pool==='FOCUS');
  // ADR-0096: an unspent legacy focus entitlement is projected until its first actual spend.
  assert.deepEqual(actor.resources,view.runtime.resources.filter(row=>!unmaterialized||row.pool!=='FOCUS'));assert.equal(actor.movementLeft,view.runtime.movementLeft);
  for(const [id,actor] of Object.entries(before.state.actors)) if(id!==view.seat) assert.deepEqual(after.state.actors[id],actor);
  return {focusSpent:focus,bonusSpent:1,actionPreserved:true,reactionPreserved:true,movementBefore:s.before.battle.movementLeft,
    movementAfter:view.battle.movementLeft,disengaged,jumpDoubled:s.order==='STEP_OF_WIND_FOCUS',noDice:true};
}
async function doubleTap(s) {
  const control=button(s,s.order);await control.scrollIntoViewIfNeeded();const box=await control.boundingBox();assert.ok(box);
  let release,arrived;const held=new Promise(resolve=>{release=resolve;}),hit=new Promise(resolve=>{arrived=resolve;});
  const handler=async route=>{if(route.request().method()==='POST'&&route.request().postDataJSON().verb==='BATTLE') {arrived();await held;}await route.continue();};
  await s.context.route(origin+'/api/campaign',handler);
  try {
    await call(s,'BATTLE',async()=>{await s.page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);await hit;
      await s.page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);release();});
  } finally {release();await s.context.unroute(origin+'/api/campaign',handler);}
  assert.deepEqual(s.writes,['BATTLE'],'Double tap must post one operation');
}
async function lostReply(s,before) {
  let resolveCommit,rejectCommit;const committed=new Promise((resolve,reject)=>{resolveCommit=resolve;rejectCommit=reject;});
  const handler=async route=>{
    if(route.request().method()!=='POST'||route.request().postDataJSON().verb!=='BATTLE') return route.continue();
    try {s.lostCommand=route.request().postDataJSON();const response=await route.fetch();assert.equal(response.status(),200);
      s.committedReply=await response.json();s.committedState=sqlite(s.file);oneDecision(s,before,s.committedState,s.committedReply.view);
      await route.abort('connectionreset');resolveCommit();} catch(error) {rejectCommit(error);await route.abort('failed');}
  };
  s.dropping=true;await s.context.route(origin+'/api/campaign',handler);
  await Promise.all([button(s,s.order).tap(),committed]);await s.page.locator('#stage[aria-busy="false"]').waitFor();
  assert.deepEqual(await s.page.evaluate(()=>JSON.parse(sessionStorage.getItem('p2campaignOperation'))),s.lostCommand);
  assert.equal(await s.page.getByRole('button',{name:t.retry,exact:true}).isVisible(),true);await snapshot(s,'lost-committed-response');
  await s.context.unroute(origin+'/api/campaign',handler);s.dropping=false;
  await call(s,'BATTLE',()=>s.page.getByRole('button',{name:t.retry,exact:true}).tap());
  assert.deepEqual(s.lastCommand,s.lostCommand);assert.deepEqual(s.reply,s.committedReply);assert.deepEqual(sqlite(s.file),s.committedState);
  assert.deepEqual(s.writes,['BATTLE','BATTLE']);assert.equal(s.expectedFailures.length,1);
}
async function scenario(s) {
  await controls(s);s.before=structuredClone(s.view);const before=sqlite(s.file),lost=s.order==='STEP_OF_WIND_FOCUS'||s.order==='CUNNING_DISENGAGE';
  if(lost) await lostReply(s,before);else await doubleTap(s);
  assert.deepEqual(s.lastCommand.input,{order:s.order});assert.equal(s.lastCommand.expected,s.before.revision);assert.equal(s.view.revision,s.before.revision+1);
  const effects=oneDecision(s,before,sqlite(s.file),s.view),reply=structuredClone(s.reply),stored=sqlite(s.file),command=structuredClone(s.lastCommand);
  await snapshot(s,'result');assert.deepEqual(await api(s,command),reply);
  await api(s,{...command,operation:randomBytes(16).toString('hex')},409);
  await api(s,{...command,expected:s.view.revision,operation:randomBytes(16).toString('hex')},400);await reload(s);
  await snapshot(s,'result-reloaded');await s.page.close();s.page=await s.context.newPage();listen(s,s.page);
  await call(s,'RESUME',()=>s.page.goto(origin+'/'));assert.deepEqual(s.reply,reply);assert.deepEqual(sqlite(s.file),stored);
  for(const key of ['disengaged','jumpDoubled']) if(s.view.battle[key]) {
    assert.equal(await s.page.locator('#battle-'+key).innerText(),t[key]);await readable(s,s.page.locator('#battle-'+key),key+'-active');}
  await snapshot(s,'result-reopened');assert.deepEqual(s.errors,[]);assert.equal(modelCalls,0);
  const result={locale,order:s.order,width:s.width,height:s.height,lostCommittedReply:lost,doubleTap:!lost,exactReceipt:true,reload:true,reopened:true,
    effects,modelCalls,mixedLocale:false,screenshots:s.screenshots,sqlite:compact(stored)};results.push(result);await save(s.name+'-summary.json',result);
  await s.context.close();console.log(s.name+' PASS');
}
try {
  await start();const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE);
  browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--no-proxy-server']});
  for(const [width,height] of [[390,844],[412,915]]) for(const order of orders) await scenario(await fresh(order,width,height));
  await unchanged();assert.equal(sha(await readFile(jar)),jarSha);assert.equal(modelCalls,0);
  await save('proof.json',{status:'PASS',mode:'BONUS_MOVEMENT',locale,jarSha,sourceUnchanged:true,modelCalls,results,
    playerController:'SCRIPTED',provider:'NOT_CALLED',physicalPhone:false,liveAi:false,humanAcceptance:false});
} catch(error) {
  const s=sessions.at(-1);let screenshotError=null;
  if(s&&!s.page.isClosed()) await s.page.screenshot({path:join(root,s.name+'-failure.png'),fullPage:true}).catch(error=>{screenshotError=error.message;});
  await save('failure.json',{status:'FAIL',current,error:error.message,results,modelCalls,pageErrors:s?.errors,screenshotError});console.error(current,error.message);process.exitCode=1;
} finally {await browser?.close();await stopPreview(server);await new Promise(resolve=>model.close(resolve));await unchanged();}
