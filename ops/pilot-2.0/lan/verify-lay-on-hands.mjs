// ADR-0094: real production Chromium -> selected LAN NIC -> packaged JVM -> SQLite backups.
// SCRIPTED synthetic seed and touch inputs; no provider, physical phone or human acceptance.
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
import {words} from '../../../pilot-v2/mobile-shell/src/browser/campaign-words.mjs';
import {listen,stock,at,prepareHands,lostHandsResponse,switchPrompts} from './verify-lay-on-hands-ui.mjs';

const languageOnly=process.argv.at(-1)==='--switch';
const english=process.argv[2]==='--en',locale=english?'EN':'RU',args=process.argv.slice(english?3:2,languageOnly?-1:undefined);
assert.equal(args.length,5,'Usage: verify-lay-on-hands.mjs [--en] DIST LOCALE_SEED NEW_OUTPUT NIC JAR_SHA [--switch]');
assert.ok(process.env.PLAYWRIGHT_MODULE,'Set PLAYWRIGHT_MODULE to the installed Playwright module');
const [home,seed,root]=args.slice(0,3).map(value=>resolve(value)),[nic,jarSha]=args.slice(3);
assert.match(jarSha,/^[a-f0-9]{64}$/);
const inside=(parent,child)=>{const path=relative(parent,child);return path===''||(!path.startsWith('..')&&!path.startsWith('/'));};
assert.ok(!inside(seed,root)&&!inside(home,root),'Evidence must be outside the seed and distribution');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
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
const seedFile=join(seed,'campaign.sqlite'),original=sqlite(seedFile),seedSha=sha(await readFile(seedFile));
const state=original.state,decisions=value=>value.battle?.decisions??value.party?.decisions;
const order=value=>value.order??value.key;
assert.equal(state.base.phase,'PLAY');
assert.equal(state.base.story.group.heroes.find(hero=>hero.seat===state.base.active).basis,'PALADIN');
assert.ok(state.battle||state.party,'Use a genuinely wounded combat save, not a manually edited state');
const sourceUnchanged=async()=>sha(await readFile(seedFile))===seedSha&&JSON.stringify(sqlite(seedFile))===JSON.stringify(original);
await mkdir(root,{mode:0o700});
const save=(name,value)=>writeFile(join(root,name),JSON.stringify(value,null,2)+'\n',{mode:0o600,flag:'wx'});
const compact=stored=>({payloadSha256:stored.payloadSha256,eventCount:stored.events.length,
  eventTrailSha256:sha(JSON.stringify(stored.events)),integrity:true,foreignKeys:true});
const results=[],sessions=[];let server,browser,current='startup',modelCalls=0;
const model=createServer((req,res)=>{modelCalls++;req.resume();res.writeHead(503).end('Unexpected provider request in deterministic verification');});
model.listen(0,'127.0.0.1');await once(model,'listening');
const port=await unusedPort(address),origin=`http://${address}:${port}`;
const env={PATH:process.env.PATH,HOME:process.env.HOME,...(process.env.JAVA_HOME?{JAVA_HOME:process.env.JAVA_HOME}:{}),
  AETHERION_CAMPAIGN:'1',AETHERION_PREVIEW_PORT:String(port),AETHERION_AI_PORT:String(model.address().port),
  AETHERION_AI_MODEL:'scripted-lay-on-hands-no-provider-required',AETHERION_RECALL:'0',AETHERION_STORY_METRICS:'1'};
const launcher=fileURLToPath(new URL('./preview.mjs',import.meta.url));
const start=async()=>{server=await startPreview(process.execPath,[launcher,home,join(root,'samples'),nic,jarSha],env,origin,join(root,'server.log'));};
const button=(s,key)=>s.page.getByRole('button',{name:s.t[key],exact:true});
async function call(s,verb,action) {
  current=s.name+':'+verb;
  const waiting=s.page.waitForResponse(response=>response.url()===origin+'/api/campaign'
    &&response.request().method()==='POST'&&(response.request().postDataJSON().verb??'RESUME')===verb);
  const [,response]=await Promise.all([action(),waiting]);
  const reply=await response.json();assert.equal(response.status(),200);assert.equal(reply.status,200);assert.ok(reply.view);
  assert.equal(response.headers()['cache-control'],'no-store');await s.page.locator('#stage[aria-busy="false"]').waitFor();
  s.reply=reply;s.view=reply.view;s.lastCommand=response.request().postDataJSON();
  if(verb!=='RESUME') s.commands.push(structuredClone(s.lastCommand));
  return reply;
}
async function api(s,payload,status=200) {
  const response=await s.page.request.post(origin+'/api/campaign',{headers:{Origin:origin,'X-Preview':'1'},data:payload});
  const body=await response.json();assert.equal(response.status(),status);assert.equal(body.status,status);return body;
}
async function reload(s) {
  const before=structuredClone(s.reply),stored=sqlite(s.file),calls=modelCalls,writes=s.writes.length;
  assert.deepEqual(await call(s,'RESUME',()=>s.page.reload()),before,'Reload must retain the exact projection');
  assert.deepEqual(sqlite(s.file),stored,'Reload cannot append events or reroll');
  assert.equal(s.writes.length,writes);assert.equal(modelCalls,calls);
  assert.equal(await s.page.locator('html').getAttribute('lang'),s.locale==='EN'?'en':'ru');
  assert.equal(await s.page.evaluate(()=>JSON.parse(sessionStorage.getItem('p2campaignOperation')??'null')),null);
}
async function visible(s,selector) {
  const evidence=await s.page.evaluate(selector=>{
    const node=document.querySelector(selector),rect=node?.getBoundingClientRect(),actions=document.getElementById('campaign-actions')?.getBoundingClientRect();
    const viewport=window.visualViewport,clip={left:viewport?.offsetLeft??0,top:viewport?.offsetTop??0,
      right:(viewport?.offsetLeft??0)+(viewport?.width??innerWidth),bottom:(viewport?.offsetTop??0)+(viewport?.height??innerHeight)};
    if(!node) return {selector,count:0,fullyVisible:false};let shown=rect.width>0&&rect.height>0;
    for(let parent=node;parent;parent=parent.parentElement) {
      const style=getComputedStyle(parent),box=parent.getBoundingClientRect();
      shown=shown&&style.display!=='none'&&style.visibility==='visible'&&Number(style.opacity)>0;
      if(parent!==node&&/(auto|scroll|hidden|clip)/.test(style.overflowX)) {clip.left=Math.max(clip.left,box.left);clip.right=Math.min(clip.right,box.right);}
      if(parent!==node&&/(auto|scroll|hidden|clip)/.test(style.overflowY)) {clip.top=Math.max(clip.top,box.top);clip.bottom=Math.min(clip.bottom,box.bottom);}
    }
    const covered=Boolean(actions&&rect.left<actions.right&&rect.right>actions.left&&rect.top<actions.bottom&&rect.bottom>actions.top);
    return {selector,count:document.querySelectorAll(selector).length,rect:rect.toJSON(),clip,covered,
      fullyVisible:shown&&!covered&&rect.left>=clip.left&&rect.top>=clip.top&&rect.right<=clip.right&&rect.bottom<=clip.bottom};
  },selector);
  assert.equal(evidence.count,1);assert.equal(evidence.fullyVisible,true,'Hidden or clipped Lay on Hands information: '+JSON.stringify(evidence));
  return evidence;
}
async function snapshot(s,label,selectors=[]) {
  await visibleLocaleText(s,label);
  const layout=await s.page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,
    sheetOverflow:document.getElementById('campaign-sheet').scrollWidth>document.getElementById('campaign-sheet').clientWidth}));
  assert.equal(layout.width,s.width);assert.ok(layout.scrollWidth<=layout.width+1);assert.equal(layout.sheetOverflow,false);
  const visibility=[];for(const selector of selectors) visibility.push(await visible(s,selector));
  const screenshot=s.name+'-'+label+'.png';await s.page.screenshot({path:join(root,screenshot),fullPage:true});s.screenshots.push(screenshot);
  // Public summaries contain only measured facts and hashes, never raw campaign payloads or operation IDs.
  await save(s.name+'-'+label+'.json',{revision:s.view.revision,layout,visibility,locale:s.locale,mixedLocale:false,
    offer:s.view.layOnHands??null,result:s.view.handsResult??null,sqlite:compact(sqlite(s.file))});
}

async function fresh(width,height,lost) {
  const context=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true});
  assert.ok((await context.request.get(origin+'/')).ok());
  const cookie=(await context.cookies()).find(row=>row.name==='aetherionEntry');assert.ok(cookie);
  const parent=join(root,'samples','campaigns');await mkdir(parent,{recursive:true,mode:0o700});
  const folder=join(parent,sha(cookie.value));await mkdir(folder,{mode:0o700});const file=join(folder,'campaign.sqlite');
  execFileSync('python3',['-B','-c',`import sqlite3,sys,pathlib
with sqlite3.connect(pathlib.Path(sys.argv[1]).as_uri()+'?mode=ro',uri=True) as source, sqlite3.connect(sys.argv[2]) as target:
 source.backup(target)`,seedFile,file]);
  assert.deepEqual(sqlite(file),original,'Only an isolated SQLite backup may seed the browser');
  const page=await context.newPage(),s={name:locale+'-'+width+'-'+(lost?'lost-response':'normal'),locale,width,height,lost,
    context,page,file,origin,t:words[locale],proof:{original,state,sqlite,snapshot,reload,oneDecision,call,modelCount:()=>modelCalls,restart:async()=>{await stopPreview(server);await start();}},commands:[],writes:[],errors:[],expectedFailures:[],screenshots:[],recovery:[]};
  sessions.push(s);listen(s,page);await call(s,'RESUME',()=>page.goto(origin+'/'));
  if(english) {
    const before=structuredClone(s.reply);await page.locator('#lang').tap();
    assert.deepEqual(s.reply,before);assert.deepEqual(sqlite(s.file),original,'Language change cannot mutate the campaign');assert.equal(s.writes.length,0);
  }
  if (!languageOnly) await prepareHands(s);
  return s;
}

function oneDecision(s,before,after,view) {
  assert.equal(after.events.length,before.events.length+1);assert.deepEqual(after.events.slice(0,-1),before.events);
  assert.equal(after.events.at(-1)[3],'LAY_ON_HANDS');
  const steps=decisions(after.state),old=decisions(before.state);assert.equal(steps.length,old.length+1);
  // New snapshots may materialize the nullable journal field; ADR-0094 omits it from old canonical hashes.
  const materialized=rows=>rows.map(step=>({...step,hands:step.hands??null}));
  assert.deepEqual(materialized(steps.slice(0,-1)),materialized(old),'Keep all original attacks and their actual dice');
  const step=steps.at(-1);assert.equal(order(step),'LAY_ON_HANDS');assert.deepEqual(step.hands,s.choice);
  assert.deepEqual(step.rolls,[],'Lay on Hands must not roll');
  const result=view.handsResult;assert.ok(result);assert.deepEqual(Object.keys(result).sort(),['cleansed','healed','spent','target']);
  assert.equal(result.target,s.target.name);assert.equal(result.spent,s.choice.points);assert.equal(result.cleansed,false);
  const was=before.state.actors[s.choice.target],now=after.state.actors[s.choice.target];
  const healed=Math.min(s.choice.points,was.maxHp-was.currentHp);assert.ok(healed>0,'Positive healing must be visible');
  assert.equal(result.healed,healed);assert.equal(now.currentHp,was.currentHp+healed);
  assert.equal(stock(view).left,stock(s.before).left-s.choice.points);
  const active=after.state.actors[s.before.seat],prior=before.state.actors[s.before.seat];
  assert.equal(active.resources.find(row=>row.pool==='LAY_ON_HANDS').left,stock(view).left);
  assert.equal(active.resources.find(row=>row.pool==='BONUS_ACTION').left,0);
  assert.equal(view.runtime.resources.find(row=>row.pool==='BONUS_ACTION').left,0);
  assert.deepEqual(active.slots,prior.slots);assert.equal(active.concentration,prior.concentration);
  for(const [id,actor] of Object.entries(before.state.actors)) {
    const got=after.state.actors[id];
    if(id!==s.choice.target) assert.equal(got.currentHp,actor.currentHp,'Other target HP cannot change');
    if(id!==s.before.seat) assert.deepEqual(got.resources,actor.resources,'Other target resources cannot change');
  }
  assert.equal(view.layOnHands,undefined,'The spent bonus prevents a second offer this turn');
  return {spent:result.spent,healed:result.healed,cleansed:result.cleansed,bonusActionSpent:true,noDice:true};
}

async function apply(s) {
  s.before=structuredClone(s.view);const before=sqlite(s.file);current=s.name+':apply';
  if(!s.lost) await call(s,'LAY_ON_HANDS',()=>s.page.locator('#hands-submit').tap());
  else {
    await lostHandsResponse(s,before);
  }
  assert.deepEqual(s.lastCommand.input,s.choice);assert.equal(s.lastCommand.expected,s.before.revision);
  assert.equal(s.lastCommand.seat,s.before.seat);assert.equal(s.view.revision,s.before.revision+1);
  assert.equal(s.view.seat,s.before.seat);assert.equal(s.view.minute,s.before.minute);
  s.effects=oneDecision(s,before,sqlite(s.file),s.view);assert.equal(modelCalls,0);
  assert.deepEqual(s.writes,s.lost?['LAY_ON_HANDS','LAY_ON_HANDS']:['LAY_ON_HANDS'],
    'Only the explicit submission and exact user retry may post the operation');
  assert.equal(s.commands.length,1);
  assert.equal(await s.page.locator('#hands-form,#hands-open').count(),0);
  const resultText=await s.page.locator('#hands-result').innerText();
  for(const token of [s.t.LAY_ON_HANDS,s.target.name,s.t.healed,s.t.handsSpent,s.t.handsNotCleansed]) assert.ok(resultText.includes(token));
  await at(s,'#hands-result','healed-result');
}
async function preserved(s) {
  const reply=structuredClone(s.reply),payload=structuredClone(s.lastCommand),stored=sqlite(s.file),writes=s.writes.length;
  current=s.name+':recovery';assert.deepEqual(await api(s,payload),reply,'Exact operation replay returns its saved receipt');
  await api(s,{...payload,operation:randomBytes(16).toString('hex')},409);
  await api(s,{...payload,expected:s.view.revision,operation:randomBytes(16).toString('hex')},400);
  await reload(s);await at(s,'#hands-result','result-after-reload');
  await s.page.close();s.page=await s.context.newPage();listen(s,s.page);
  await call(s,'RESUME',()=>s.page.goto(origin+'/'));
  assert.deepEqual(s.reply,reply,'Opening a new page retains saved healing');
  assert.equal(await s.page.locator('html').getAttribute('lang'),english?'en':'ru');
  await at(s,'#hands-result','result-reopened');assert.equal(s.writes.length,writes);
  await stopPreview(server);await start();await reload(s);
  assert.deepEqual(s.reply,reply,'JVM restart retains the result');assert.deepEqual(await api(s,payload),reply);
  assert.deepEqual(sqlite(s.file),stored,'Replay, rejected repeat, reopening and JVM restart cannot change campaign events');
  await at(s,'#hands-result','result-after-jvm-restart');assert.equal(s.writes.length,writes);
  assert.equal(await s.page.evaluate(()=>JSON.parse(sessionStorage.getItem('p2campaignOperation')??'null')),null);
  assert.equal(modelCalls,0);assert.deepEqual(s.errors,[]);
  const result={locale:s.locale,viewport:{width:s.width,height:s.height},branch:s.lost?'lost-committed-response-retry':'normal',
    explicitTarget:true,explicitPoints:true,cancelDoesNotSpend:true,renderDoesNotPost:true,positiveHealing:s.effects,
    writes:s.writes,logicalWrites:1,sameOperationRetry:s.lost,staleRevisionRejected:true,currentSpentBonusRejected:true,
    reload:true,reopened:true,jvmRestart:true,exactReceipt:true,noDoubleDebit:true,mixedLocale:false,
    expectedNetworkFailures:s.expectedFailures,screenshots:s.screenshots,sqlite:compact(stored)};
  results.push(result);await save(s.name+'-result.json',result);await s.context.close();console.log(s.name+' PASS');
}
try {
  await start();const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE);
  browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--no-proxy-server']});
  for(const [width,height] of [[390,844],[412,915]]) for(const lost of (languageOnly?[false]:[false,true])) {
    const s=await fresh(width,height,lost);
    if (languageOnly) results.push(await switchPrompts(s,words));
    else {await apply(s);await preserved(s);}
  }
  assert.equal(sha(await readFile(jar)),jarSha);assert.equal(await sourceUnchanged(),true);assert.equal(modelCalls,0);
  await save('proof.json',{status:'PASS',mode:languageOnly?'SWITCH_PROMPTS':'LAY_ON_HANDS',locale,jarSha,seedSha256:seedSha,sourceUnchanged:true,modelCalls,results,
    playerController:'SCRIPTED',provider:'NOT_CALLED',physicalPhone:false,liveAi:false,humanAcceptance:false});
} catch(error) {
  const s=sessions.at(-1);let screenshotError=null;
  if(s&&!s.page.isClosed()) await s.page.screenshot({path:join(root,s.name+'-failure.png'),fullPage:true}).catch(error=>{screenshotError=error.message;});
  await save('failure.json',{status:'FAIL',current,error:error.message,results,modelCalls,pageErrors:s?.errors,
    screenshotError,sourceUnchanged:await sourceUnchanged()});console.error(current,error.message);process.exitCode=1;
} finally {
  await browser?.close();await stopPreview(server);await new Promise(resolve=>model.close(resolve));
  assert.equal(await sourceUnchanged(),true,'Original seed bytes and logical state must remain unchanged');
}
