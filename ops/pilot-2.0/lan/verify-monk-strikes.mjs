// ADR-0097: SCRIPTED Chromium -> selected LAN NIC -> packaged JVM -> retained SQLite backup.
// No model response substitution, physical phone, live AI, or human acceptance.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {createHash,randomBytes} from 'node:crypto';
import {createServer} from 'node:http';
import {networkInterfaces} from 'node:os';
import {BlockList} from 'node:net';
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {join,resolve,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {startPreview,stopPreview,unusedPort} from './campaign-probe.mjs';
import {visibleLocaleText} from './verify-parley-mind.mjs';
import {verifyMartialLabels} from './verify-monk-labels.mjs';
import {listen} from './verify-lay-on-hands-ui.mjs';
import {words} from '../../../pilot-v2/mobile-shell/src/browser/campaign-words.mjs';
const english=process.argv[2]==='--en',locale=english?'EN':'RU',args=process.argv.slice(english?3:2);
assert.equal(args.length,5,'Usage: verify-monk-strikes.mjs [--en] DIST SEED_ROOT NEW_OUTPUT NIC JAR_SHA');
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
const orders=['ART_DEX_DIE','BONUS_DEX_DIE','FLURRY_DEX_DIE'];
const sourceFile=join(seed,'monk','campaign','campaign.sqlite');
const source={file:sourceFile,original:sqlite(sourceFile),sha:sha(await readFile(sourceFile))};
const seedState=source.original.state,actor=seedState.base.active;
assert.equal(seedState.base.phase,'PLAY');assert.ok(seedState.battle&&!seedState.party,'Use the saved solo duel');
assert.equal(seedState.base.story.group.heroes.find(hero=>hero.seat===actor).basis,'MONK');
assert.equal(seedState.actors[actor].availableHitDice.length,2,'The live seed must be level 2');
const target='resident:'+seedState.battle.opponent.toLowerCase();
assert.ok(seedState.residents.memories[seedState.battle.opponent].health.hp>0,'Live opponent required');
const unchanged=async()=>{assert.equal(sha(await readFile(source.file)),source.sha);assert.deepEqual(sqlite(source.file),source.original);};
await mkdir(root,{mode:0o700});
const save=(name,value)=>writeFile(join(root,name),JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});
const compact=stored=>({payloadSha256:stored.payloadSha256,eventCount:stored.events.length,eventTrailSha256:sha(JSON.stringify(stored.events)),integrity:true,foreignKeys:true});
const pool=(view,key)=>view.runtime.resources.find(row=>row.pool===key)?.left;
const log=state=>state.battle?.decisions??state.party?.decisions;
const results=[],sessions=[];let server,browser,current='startup',modelCalls=0;
const model=createServer((req,res)=>{modelCalls++;req.resume();res.writeHead(503).end('Unexpected provider request');});
await new Promise(resolve=>model.listen(0,'127.0.0.1',resolve));
const port=await unusedPort(address),origin=`http://${address}:${port}`;
const env={PATH:process.env.PATH,HOME:process.env.HOME,...(process.env.JAVA_HOME?{JAVA_HOME:process.env.JAVA_HOME}:{}),
  AETHERION_CAMPAIGN:'1',AETHERION_PREVIEW_PORT:String(port),AETHERION_AI_PORT:String(model.address().port),
  AETHERION_AI_MODEL:'scripted-monk-strikes-no-provider-required',AETHERION_RECALL:'0',AETHERION_STORY_METRICS:'1'};
const launcher=fileURLToPath(new URL('./preview.mjs',import.meta.url));
const start=async()=>{server=await startPreview(process.execPath,[launcher,home,join(root,'samples'),nic,jarSha],env,origin,join(root,'server.log'));};
async function call(s,verb,action) {
  current=s.name+':'+verb+':'+s.order;
  const pending=s.page.waitForResponse(response=>response.url()===origin+'/api/campaign'
    &&response.request().method()==='POST'&&(response.request().postDataJSON().verb??'RESUME')===verb);
  const [,response]=await Promise.all([action(),pending]);const reply=await response.json();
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
  const text=await visibleLocaleText(s,label);assert.equal(await s.page.locator('#focus-stock').innerText(),(locale==='RU'?'Очки сосредоточенности':'Focus Points')+' · '+pool(s.view,'FOCUS')+' / 2');
  for(const code of [...orders,'FOLLOW_STR_FIXED','FOCUS','BONUS_ACTION','flurryRemaining']) assert.equal(text.includes(code),false,'Raw rule code');
  const labels=await s.page.locator('#martial-strikes option').allTextContents();
  for(const label of labels) assert.equal(/(?:ART|BONUS|FLURRY|FOLLOW)_[A-Z_]+/.test(label),false,'Raw visible option');
  const layout=await s.page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,
    sheetOverflow:document.getElementById('campaign-sheet').scrollWidth>document.getElementById('campaign-sheet').clientWidth}));
  assert.equal(layout.width,s.width);assert.ok(layout.scrollWidth<=layout.width+1);assert.equal(layout.sheetOverflow,false);
  const file=s.name+'-'+label+'.png';await s.page.screenshot({path:join(root,file),fullPage:true});s.screenshots.push(file);
  await save(s.name+'-'+label+'.json',{locale,actor,target,order:s.order,revision:s.view.revision,layout,mixedLocale:false,rawCodes:false,sqlite:compact(sqlite(s.file))});
}
async function readable(s,selector,label) {
  const control=s.page.locator(selector);await control.evaluate(node=>node.scrollIntoView({block:'center'}));
  await s.page.waitForTimeout(230);
  const measured=await control.evaluate(node=>{
    const r=node.getBoundingClientRect(),v=window.visualViewport,c={left:v?.offsetLeft??0,top:v?.offsetTop??0,
      right:(v?.offsetLeft??0)+(v?.width??innerWidth),bottom:(v?.offsetTop??0)+(v?.height??innerHeight)};
    for(let p=node.parentElement;p;p=p.parentElement) {
      const style=getComputedStyle(p),b=p.getBoundingClientRect();
      if(/(auto|scroll|hidden|clip)/.test(style.overflowX)){c.left=Math.max(c.left,b.left);c.right=Math.min(c.right,b.right);}
      if(/(auto|scroll|hidden|clip)/.test(style.overflowY)){c.top=Math.max(c.top,b.top);c.bottom=Math.min(c.bottom,b.bottom);}
    }
    return {rect:r.toJSON(),fullyVisible:r.width>0&&r.height>0&&r.left>=c.left&&r.top>=c.top&&r.right<=c.right&&r.bottom<=c.bottom};
  });
  assert.equal(measured.fullyVisible,true,'Clipped monk control: '+label+' '+JSON.stringify(measured));
  await snapshot(s,label);return measured;
}
async function fresh(order,width,height,attempt,branch) {
  const context=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true});
  assert.ok((await context.request.get(origin+'/')).ok());
  const cookie=(await context.cookies()).find(row=>row.name==='aetherionEntry');assert.ok(cookie);
  const parent=join(root,'samples','campaigns');await mkdir(parent,{recursive:true,mode:0o700});
  const folder=join(parent,sha(cookie.value));await mkdir(folder,{mode:0o700});const file=join(folder,'campaign.sqlite');
  execFileSync('python3',['-B','-c',`import sqlite3,sys,pathlib
with sqlite3.connect(pathlib.Path(sys.argv[1]).as_uri()+'?mode=ro',uri=True) as source, sqlite3.connect(sys.argv[2]) as target:
 source.backup(target)`,source.file,file]);assert.deepEqual(sqlite(file),source.original);
  const page=await context.newPage(),s={name:locale+'-'+width+'-'+order.toLowerCase()+'-'+branch+'-'+attempt,locale,width,height,order,branch,
    context,page,file,origin,t,errors:[],writes:[],expectedFailures:[],screenshots:[]};sessions.push(s);listen(s,page);
  await call(s,'RESUME',()=>page.goto(origin+'/'));if(english) await page.locator('#lang').tap();return s;
}
async function choose(s,order) {
  s.order=order;const stored=sqlite(s.file),writes=s.writes.length;
  assert.equal(s.view.seat,actor);assert.equal(s.view.growth.level,2);assert.equal(s.view.battle.person??s.view.world.person,seedState.base.story.world.person);assert.equal(s.view.battle.next,actor);assert.ok(s.view.battle.legal.includes(order),'Missing legal '+order);
  assert.equal(await s.page.locator('#martial-strikes').count(),1,'Monk choice form required');
  await s.page.locator('#martial-action').selectOption(order.split('_')[0]);
  await s.page.locator('#martial-variant').selectOption(order);assert.equal(await s.page.locator('#martial-variant').inputValue(),order);
  assert.equal(await s.page.locator('#martial-target').count(),0,'Solo target is the exact existing opponent');
  assert.equal(await s.page.locator('#martial-submit').isEnabled(),true);
  const cost=await s.page.locator('#martial-cost').innerText(),help=await s.page.locator('#martial-help').innerText();
  assert.ok(cost.trim()&&help.trim());await verifyMartialLabels(s.page,order,t);
  if(order.startsWith('FLURRY')) assert.ok(cost.includes(locale==='RU'?'сосредоточенности':'Focus'),'Focus cost must be explicit');
  const described=await s.page.locator('#martial-submit').getAttribute('aria-describedby');
  assert.ok(described?.includes('martial-cost')&&described.includes('martial-help'));
  assert.deepEqual(sqlite(s.file),stored,'Selection must not mutate');assert.equal(s.writes.length,writes,'Selection must not send');
  const measured=await readable(s,'#martial-submit','choice-'+order.toLowerCase());assert.ok(measured.rect.width>=44&&measured.rect.height>=44);
  await readable(s,'#martial-cost','cost-'+order.toLowerCase());await readable(s,'#martial-help','help-'+order.toLowerCase());
  await readable(s,'#martial-detail','detail-'+order.toLowerCase());return {cost,help};
}
function oneDecision(s,before,after,prior,order) {
  assert.equal(after.events.length,before.events.length+1);assert.deepEqual(after.events.slice(0,-1),before.events);
  assert.equal(after.events.at(-1)[3],'BATTLE');assert.equal(after.events.at(-1)[2],actor);
  const steps=log(after.state),old=log(before.state);assert.equal(steps.length,old.length+1);assert.deepEqual(steps.slice(0,-1),old);
  const step=steps.at(-1);assert.equal(step.order??step.key,order);assert.equal(s.lastCommand.input.order,order);
  assert.equal(s.lastCommand.expected,prior.revision);assert.equal(s.view.revision,prior.revision+1);
  assert.equal(step.rolls[0].sides,20);for(const die of step.rolls) assert.ok(die.result>=1&&die.result<=die.sides);
  const damageDice=step.rolls.filter(die=>die.sides!==20);assert.ok(step.rolls.every(die=>[20,6].includes(die.sides)));
  assert.equal(pool(s.view,'ACTION'),pool(prior,'ACTION')-(order.startsWith('ART_')?1:0));
  assert.equal(pool(s.view,'BONUS_ACTION'),pool(prior,'BONUS_ACTION')-(/^(BONUS|FLURRY)_/.test(order)?1:0));
  assert.equal(pool(s.view,'FOCUS'),pool(prior,'FOCUS')-(order.startsWith('FLURRY_')?1:0));
  assert.equal(pool(s.view,'REACTION'),pool(prior,'REACTION'));
  assert.equal(s.view.runtime.currentHp,prior.runtime.currentHp);assert.deepEqual(s.view.runtime.point,prior.runtime.point);
  assert.equal(s.view.runtime.movementLeft,prior.runtime.movementLeft);assert.deepEqual(s.view.runtime.slots,prior.runtime.slots);
  const hit=s.view.battle.hit,damage=s.view.battle.damage;
  if(hit) {
    if(order.endsWith('_DIE')) {assert.ok(damageDice.length>=1);assert.equal(damage,damageDice.reduce((total,die)=>total+die.result,0)+2);}
    else {assert.deepEqual(damageDice,[]);assert.equal(damage,1);}
  } else {assert.deepEqual(damageDice,[]);assert.ok(damage===0||damage===null);}
  assert.equal(after.state.battle.opponent,seedState.battle.opponent,'Exact opponent must be retained');
  return {order,actor,target,hit,damage,rolls:step.rolls,focusBefore:pool(prior,'FOCUS'),focusAfter:pool(s.view,'FOCUS'),
    bonusBefore:pool(prior,'BONUS_ACTION'),bonusAfter:pool(s.view,'BONUS_ACTION'),actionBefore:pool(prior,'ACTION'),actionAfter:pool(s.view,'ACTION')};
}
async function doubleTap(s) {
  const control=s.page.locator('#martial-submit');await control.scrollIntoViewIfNeeded();const box=await control.boundingBox();assert.ok(box);
  const count=s.writes.length;let release,arrived;
  const held=new Promise(resolve=>{release=resolve;}),hit=new Promise(resolve=>{arrived=resolve;});
  const handler=async route=>{if(route.request().method()==='POST'&&route.request().postDataJSON().verb==='BATTLE') {arrived();await held;}await route.continue();};
  await s.context.route(origin+'/api/campaign',handler);
  try {await call(s,'BATTLE',async()=>{
    await s.page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);await hit;
    await s.page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);release();
  });} finally {release();await s.context.unroute(origin+'/api/campaign',handler);}
  assert.deepEqual(s.writes.slice(count),['BATTLE'],'Two taps must produce one write');
}
async function receipt(s) {
  const command=structuredClone(s.lastCommand),reply=structuredClone(s.reply),stored=sqlite(s.file);
  assert.deepEqual(await api(s,command),reply);assert.deepEqual(sqlite(s.file),stored);
  await api(s,{...command,operation:randomBytes(16).toString('hex')},409);await api(s,{...command,expected:s.view.revision,operation:randomBytes(16).toString('hex')},400);assert.deepEqual(sqlite(s.file),stored);
  await reload(s);await snapshot(s,'reloaded-'+s.order.toLowerCase());
}
async function ordinary(s,order) {
  assert.ok(s.view.battle.legal.includes(order));const before=sqlite(s.file),prior=structuredClone(s.view);
  await call(s,'BATTLE',()=>s.page.getByRole('button',{name:t[order],exact:true}).tap());
  const after=sqlite(s.file);assert.equal(after.events.length,before.events.length+1);assert.deepEqual(log(after.state).at(-1).rolls,[]);
  assert.equal(s.lastCommand.input.order,order);assert.equal(s.view.revision,prior.revision+1);
  return {order,movementBefore:prior.runtime.movementLeft,movementAfter:s.view.runtime.movementLeft};
}
async function scenario(s) {
  const order=s.order;assert.equal(s.view.phase,'PLAY');assert.equal(pool(s.view,'BONUS_ACTION'),1);assert.equal(pool(s.view,'FOCUS'),2);
  assert.equal(Object.hasOwn(s.view.battle,'flurryRemaining'),false);await reload(s);if(s.branch==='decline') await ordinary(s,'DISENGAGE');
  const labels=await choose(s,order),prior=structuredClone(s.view),before=sqlite(s.file);await doubleTap(s);
  const effects=oneDecision(s,before,sqlite(s.file),prior,order);await snapshot(s,'result');await receipt(s);
  const ended=s.view.battle.ended;let follow=null,decline=null;
  if(order.startsWith('FLURRY')) {
    if(ended) {
      assert.equal(s.view.battle.legal.some(key=>key.startsWith('FOLLOW_')),false);
      assert.equal(Object.hasOwn(s.view.battle,'flurryRemaining'),false);
    } else {
      assert.equal(s.view.battle.flurryRemaining,1);assert.ok(s.view.battle.legal.includes('FOLLOW_STR_FIXED'));
      assert.equal(await s.page.locator('#flurry-remaining').count(),1);await readable(s,'#flurry-remaining','second-hit-remaining');
      if(s.branch==='decline') {
        const steps=[await ordinary(s,'RETREAT')];assert.equal(Object.hasOwn(s.view.battle,'flurryRemaining'),false);
        steps.push(await ordinary(s,'APPROACH'));assert.equal(s.view.battle.legal.some(key=>key.startsWith('FOLLOW_')),false);
        await reload(s);await snapshot(s,'after-movement-before-decline');steps.push(await ordinary(s,'END_TURN'));
        assert.equal(Object.hasOwn(s.view.battle,'flurryRemaining'),false);assert.equal(s.view.battle.legal.some(key=>key.startsWith('FOLLOW_')),false);
        assert.equal(pool(s.view,'FOCUS'),1);assert.equal(pool(s.view,'BONUS_ACTION'),0);await reload(s);
        decline={disengagedBeforeFlurry:true,steps,expiredAfterMovement:true,expiredAfterEnd:true,noAutomaticSecondRoll:true};
      } else {
        await stopPreview(server);await start();await reload(s);assert.equal(await s.page.locator('#martial-action').inputValue(),'FOLLOW');
        await choose(s,'FOLLOW_STR_FIXED');const followBefore=sqlite(s.file),followPrior=structuredClone(s.view);await doubleTap(s);
        follow=oneDecision(s,followBefore,sqlite(s.file),followPrior,'FOLLOW_STR_FIXED');
        assert.equal(Object.hasOwn(s.view.battle,'flurryRemaining'),false);assert.equal(s.view.battle.legal.some(key=>key.startsWith('FOLLOW_')),false);
        assert.equal(pool(s.view,'FOCUS'),1);assert.equal(pool(s.view,'BONUS_ACTION'),0);await snapshot(s,'second-hit-result');await receipt(s);
      }
    }
  } else assert.equal(Object.hasOwn(s.view.battle,'flurryRemaining'),false);
  const stored=sqlite(s.file),reply=structuredClone(s.reply);await s.page.close();if(order==='ART_DEX_DIE') {await stopPreview(server);await start();}s.page=await s.context.newPage();listen(s,s.page);
  await call(s,'RESUME',()=>s.page.goto(origin+'/'));assert.deepEqual(s.reply,reply);assert.deepEqual(sqlite(s.file),stored);
  await snapshot(s,'reopened');assert.deepEqual(s.errors,[]);assert.equal(modelCalls,0);
  const result={locale,order,width:s.width,height:s.height,actor,target,branch:s.branch,knockout:ended,labels,effects,follow,decline,
    doubleTap:true,exactReceipt:true,reload:true,reopened:true,serverRestart:order==='ART_DEX_DIE'||Boolean(follow),modelCalls,mixedLocale:false,rawCodes:false,screenshots:s.screenshots,sqlite:compact(stored)};
  results.push(result);await save(s.name+'-summary.json',result);await s.context.close();console.log(s.name+' PASS '+(ended?'natural-knockout':effects.hit?'hit':'miss'));
  return result;
}
try {
  await start();const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE);
  browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--no-proxy-server']});
  for(const [width,height] of [[390,844],[412,915]]) for(const order of orders) {
    let damage=false,follow=!order.startsWith('FLURRY');
    for(let attempt=1;attempt<=24&&(!damage||!follow);attempt++) {
      const result=await scenario(await fresh(order,width,height,attempt,'complete'));damage||=result.effects.hit;follow||=Boolean(result.follow);
    }
    assert.ok(damage,'No real hit after 24 retained copies: '+order);assert.ok(follow,'No surviving Flurry after 24 retained copies');
    if(order.startsWith('FLURRY')) {
      let declined=false;
      for(let attempt=1;attempt<=24&&!declined;attempt++) declined=Boolean((await scenario(await fresh(order,width,height,attempt,'decline'))).decline);
      assert.ok(declined,'No surviving Flurry to decline after 24 retained copies');
    }
  }
  await unchanged();assert.equal(sha(await readFile(jar)),jarSha);assert.equal(modelCalls,0);
  await save('proof.json',{status:'PASS',mode:'MONK_STRIKES',locale,jarSha,sourceUnchanged:true,modelCalls,results,
    playerController:'SCRIPTED',provider:'NOT_CALLED',physicalPhone:false,liveAi:false,humanAcceptance:false});
} catch(error) {
  const s=sessions.at(-1);let screenshotError=null;if(s&&!s.page.isClosed()) await s.page.screenshot({path:join(root,s.name+'-failure.png'),fullPage:true}).catch(error=>{screenshotError=error.message;});
  await save('failure.json',{status:'FAIL',current,actor,target,error:error.message,results,modelCalls,pageErrors:s?.errors,screenshotError});console.error(current,error.message);process.exitCode=1;
} finally {await browser?.close();await stopPreview(server);await new Promise(resolve=>model.close(resolve));await unchanged();}
