// ADR-0093: real production Chromium -> selected LAN NIC -> packaged JVM -> SQLite backups.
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

const english=process.argv[2]==='--en',locale=english?'EN':'RU',args=process.argv.slice(english?3:2);
assert.equal(args.length,5,'Usage: verify-sneak-attack.mjs [--en] DIST LOCALE_SEED NEW_OUTPUT NIC JAR_SHA');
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
assert.equal(state.base.story.group.heroes.find(hero=>hero.seat===state.base.active).basis,'ROGUE');
const offered=decisions(state).at(-1);
assert.equal(offered.sneakOffer,true,'Use a real persisted pre-damage offer');
assert.ok(offered.rolls.length>0&&offered.rolls.every(die=>die.sides===20),'Only attack dice exist before the choice');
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
  AETHERION_AI_MODEL:'scripted-sneak-attack-no-provider-required',AETHERION_RECALL:'0',AETHERION_STORY_METRICS:'1'};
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
  assert.equal(evidence.count,1);assert.equal(evidence.fullyVisible,true,'Hidden or clipped Sneak Attack information: '+JSON.stringify(evidence));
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
    pendingSneak:s.view.battle?.sneak??null,hit:s.view.battle?.hit??null,damage:s.view.battle?.damage??null,dice:s.view.battle?.dice??[],sqlite:compact(sqlite(s.file))});
}
async function preserved(s,label) {
  const reply=structuredClone(s.reply),payload=structuredClone(s.lastCommand),stored=sqlite(s.file),calls=modelCalls;
  assert.deepEqual(await api(s,payload),reply,'Saved exact receipt must not spend twice');
  await api(s,{...payload,operation:randomBytes(16).toString('hex')},409);
  await reload(s);await snapshot(s,label+'-reload',s.view.battle.sneak?['#sneak-attack-help','#sneak-attack-roll','#sneak-attack-dice','#sneak-attack-target']:[]);
  await stopPreview(server);await start();
  await reload(s);assert.deepEqual(s.reply,reply,'JVM restart must preserve the exact receipt projection');
  assert.deepEqual(await api(s,payload),reply,'Committed receipt must survive JVM restart');
  assert.equal(modelCalls,calls);assert.deepEqual(sqlite(s.file),stored,'Replay/reload/restart cannot change events, payload or saved dice');
  await snapshot(s,label+'-restart',s.view.battle.sneak?['#sneak-attack-help','#sneak-attack-roll','#sneak-attack-dice','#sneak-attack-target']:[]);
  s.recovery.push({label,exactReceipt:true,reload:true,jvmRestart:true,noReroll:true,sqlite:compact(stored)});
}
function pending(view) {
  const battle=view.battle;assert.equal(view.phase,'PLAY');assert.ok(battle?.sneak);
  assert.deepEqual(Object.keys(battle.sneak).sort(),['critical','dice','opportunity','target']);
  assert.equal(typeof battle.sneak.target,'string');assert.ok(battle.sneak.target.trim());
  assert.equal(battle.sneak.dice,1,'The retained first-level Rogue uses one base d6');
  assert.equal(typeof battle.sneak.critical,'boolean');assert.equal(battle.sneak.opportunity,false);
  assert.deepEqual(battle.legal,['SNEAK_ATTACK','SKIP_SNEAK']);
  assert.equal(battle.reaction,false);assert.equal(battle.hit,true);assert.equal(battle.damage??null,null);
}
async function fresh(width,height,use) {
  const context=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true});
  assert.ok((await context.request.get(origin+'/')).ok());
  const cookie=(await context.cookies()).find(row=>row.name==='aetherionEntry');assert.ok(cookie);
  const parent=join(root,'samples','campaigns');await mkdir(parent,{recursive:true,mode:0o700});
  const folder=join(parent,sha(cookie.value));await mkdir(folder,{mode:0o700});const file=join(folder,'campaign.sqlite');
  execFileSync('python3',['-B','-c',`import sqlite3,sys,pathlib
with sqlite3.connect(pathlib.Path(sys.argv[1]).as_uri()+'?mode=ro',uri=True) as source, sqlite3.connect(sys.argv[2]) as target:
 source.backup(target)`,seedFile,file]);
  assert.deepEqual(sqlite(file),original,'Only an isolated SQLite backup may seed the browser');
  const page=await context.newPage();page.setDefaultTimeout(30000);
  const s={name:locale+'-'+width+'-'+(use?'apply':'decline'),locale,width,height,use,context,page,file,t:words[locale],
    commands:[],writes:[],errors:[],screenshots:[],recovery:[]};sessions.push(s);
  page.on('pageerror',error=>s.errors.push(error.message));
  page.on('requestfailed',req=>s.errors.push(new URL(req.url()).pathname+' '+req.failure()?.errorText));
  page.on('response',res=>{if(res.status()>=400) s.errors.push(new URL(res.url()).pathname+' '+res.status());});
  page.on('request',request=>{if(request.url()===origin+'/api/campaign'&&request.method()==='POST') {
    const body=request.postDataJSON();if(body.verb) s.writes.push(body.verb);
  }});
  await call(s,'RESUME',()=>page.goto(origin+'/'));
  if(english) {
    const reply=structuredClone(s.reply),stored=sqlite(s.file),writes=s.writes.length;
    await page.locator('#lang').tap();
    assert.equal(await page.locator('html').getAttribute('lang'),'en');
    assert.deepEqual(s.reply,reply);assert.deepEqual(sqlite(s.file),stored,'Changing display language cannot mutate the campaign');
    assert.equal(s.writes.length,writes);
  }
  pending(s.view);s.offer=structuredClone(s.view.battle.sneak);
  assert.equal(s.writes.length,0);
  for(const [key,id] of [['SNEAK_ATTACK','sneak-attack-accept'],['SKIP_SNEAK','sneak-attack-skip']]) {
    const control=button(s,key);assert.equal(await control.count(),1);assert.equal(await control.getAttribute('id'),id);
    assert.equal(await control.isVisible(),true);
    assert.equal(await control.getAttribute('aria-describedby'),'sneak-attack-help sneak-attack-target sneak-attack-dice');
    const box=await control.boundingBox();assert.ok(box&&box.width>=44&&box.height>=44,'Both choices need touch-sized targets');
  }
  const selectors=['#sneak-attack-help','#sneak-attack-roll','#sneak-attack-dice','#sneak-attack-target'];
  assert.ok((await page.locator('#sneak-attack-target').innerText()).includes(s.offer.target));
  assert.equal(await page.locator('#sneak-attack-roll p').innerText(),s.view.battle.dice.join(' · '));
  const extra=String(s.offer.dice*(s.offer.critical?2:1))+(english?'d6':'к6');
  assert.ok((await page.locator('#sneak-attack-dice').innerText()).includes(extra),'Visible extra dice must follow critical and locale');
  await snapshot(s,'pending',selectors);await reload(s);pending(s.view);await snapshot(s,'pending-reload',selectors);
  await stopPreview(server);await start();await reload(s);pending(s.view);
  assert.deepEqual(sqlite(file),original,'Opening, reload and JVM restart cannot resolve or reroll the pending attack');
  await snapshot(s,'pending-restart',selectors);
  s.recovery.push({label:'pending',reload:true,jvmRestart:true,noReroll:true,noImplicitChoice:true,sqlite:compact(sqlite(file))});
  const history=page.getByText(s.t.history,{exact:true}).locator('..');
  await page.getByText(s.t.history,{exact:true}).tap();
  assert.doesNotMatch(await history.innerText(),english?/[а-яё]/iu:/[a-z]/iu,'Mixed locale in expanded combat history');
  await history.evaluate(node=>node.scrollIntoView({block:'start'}));
  await page.waitForTimeout(230);
  await snapshot(s,'pending-history');await reload(s);return s;
}
function oneDecision(before,after,key,critical,use) {
  assert.equal(after.events.length,before.events.length+1);assert.deepEqual(after.events.slice(0,-1),before.events);
  assert.equal(after.events.at(-1)[3],'BATTLE');
  const steps=decisions(after.state),old=decisions(before.state);assert.equal(steps.length,old.length+1);
  assert.deepEqual(steps.slice(0,-1),old,'The original attack and its d20 must remain unchanged');
  const step=steps.at(-1);assert.equal(order(step),key);
  const dice=step.rolls,multiplier=critical?2:1;
  assert.equal(dice.filter(die=>die.sides===20).length,0,'Choosing extra damage cannot reroll the attack');
  assert.equal(dice.filter(die=>die.sides===4).length,multiplier,'Resolve the retained dagger damage once');
  assert.equal(dice.filter(die=>die.sides===6).length,use?multiplier:0,'Only the chosen branch rolls extra damage');
  assert.equal(dice.length,multiplier*(use?2:1),'No unexpected damage or save dice');
  for(const die of dice) assert.ok(Number.isSafeInteger(die.result)&&die.result>=1&&die.result<=die.sides);
  return dice;
}
async function finish(s) {
  const before=structuredClone(s.view),stored=sqlite(s.file),key=s.use?'SNEAK_ATTACK':'SKIP_SNEAK',calls=modelCalls;
  pending(before);await call(s,'BATTLE',()=>button(s,key).tap());
  assert.deepEqual(s.lastCommand.input,{order:key});assert.equal(s.lastCommand.expected,before.revision);
  assert.equal(s.lastCommand.seat,before.seat);assert.equal(s.view.revision,before.revision+1);
  assert.equal(s.view.battle.sneak,undefined);assert.equal(s.view.battle.reaction,false);
  assert.equal(s.view.battle.hit,true);assert.ok(Number.isSafeInteger(s.view.battle.damage)&&s.view.battle.damage>=0);
  assert.equal(await s.page.locator('#sneak-attack-choice').count(),0);
  assert.equal(await button(s,'SNEAK_ATTACK').count(),0);assert.equal(await button(s,'SKIP_SNEAK').count(),0);
  const dice=oneDecision(stored,sqlite(s.file),key,s.offer.critical,s.use);assert.equal(modelCalls,calls);
  await snapshot(s,'resolved');await preserved(s,'resolved');
  assert.deepEqual(s.writes,['BATTLE']);assert.equal(s.commands.length,1);assert.deepEqual(s.errors,[]);assert.equal(modelCalls,0);
  const result={locale:s.locale,viewport:{width:s.width,height:s.height},branch:s.use?'apply-extra-damage':'decline-extra-damage',
    commands:s.commands.map(({verb,input,expected})=>({verb,input,expected})),writes:s.writes,
    pendingBeforeDamage:true,explicitChoice:true,attackDiceRetained:true,critical:s.offer.critical,
    damageDice: dice,damage:s.view.battle.damage,choiceOmittedAfterward:true,mixedLocale:false,
    recovery:s.recovery,screenshots:s.screenshots,sqlite:compact(sqlite(s.file))};
  results.push(result);await save(s.name+'-result.json',result);await s.context.close();console.log(s.name+' PASS');
}
try {
  await start();const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE);
  browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--no-proxy-server']});
  for(const [width,height] of [[390,844],[412,915]]) for(const use of [true,false]) {const s=await fresh(width,height,use);await finish(s);}
  assert.equal(sha(await readFile(jar)),jarSha);assert.equal(await sourceUnchanged(),true);assert.equal(modelCalls,0);
  await save('proof.json',{status:'PASS',mode:'SNEAK_ATTACK',locale,jarSha,seedSha256:seedSha,sourceUnchanged:true,modelCalls,results,
    playerController:'SCRIPTED',provider:'NOT_CALLED',physicalPhone:false,liveAi:false,humanAcceptance:false});
} catch(error) {
  const s=sessions.at(-1);let screenshotError=null;
  if(s&&!s.page.isClosed()) await s.page.screenshot({path:join(root,s.name+'-failure.png'),fullPage:true}).catch(error=>{screenshotError=error.message;});
  await save('failure.json',{status:'FAIL',current,error:error.message,stack:error.stack,results,modelCalls,pageErrors:s?.errors,
    screenshotError,sourceUnchanged:await sourceUnchanged()});console.error(current,error.message);process.exitCode=1;
} finally {
  await browser?.close();await stopPreview(server);await new Promise(resolve=>model.close(resolve));
  assert.equal(await sourceUnchanged(),true,'Original seed bytes and logical state must remain unchanged');
}
