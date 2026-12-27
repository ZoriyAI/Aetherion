// ADR-0090: real Chromium -> isolated LAN preview -> packaged JVM -> copied SQLite.
// SCRIPTED synthetic seed and player clicks; no live AI, physical phone or human acceptance.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {networkInterfaces} from 'node:os';
import {BlockList} from 'node:net';
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {join,resolve,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {startPreview,stopPreview,unusedPort} from './campaign-probe.mjs';
import {words} from '../../../pilot-v2/mobile-shell/src/browser/campaign-words.mjs';
assert.equal(process.argv.length,8,
  'Usage from repo root: node ops/pilot-2.0/lan/verify-second-wind.mjs DIST RU_SEED EN_SEED NEW_OUTPUT NIC JAR_SHA');
assert.ok(process.env.PLAYWRIGHT_MODULE,'Set PLAYWRIGHT_MODULE to the installed Playwright module');
const [home,ruSeed,enSeed,root]=process.argv.slice(2,6).map(value=>resolve(value));
const [nic,jarSha]=process.argv.slice(6);assert.notEqual(ruSeed,enSeed,'Separate RU and EN seeds are required');
assert.match(jarSha,/^[a-f0-9]{64}$/);
const inside=(parent,child)=>{const path=relative(parent,child);return path===''||(!path.startsWith('..')&&!path.startsWith('/'));};
assert.ok([ruSeed,enSeed,home].every(parent=>!inside(parent,root)),'Evidence must be outside both seeds and distribution');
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
const seeds={};
for(const [locale,folder] of [['RU',ruSeed],['EN',enSeed]]) {
  const file=join(folder,'campaign.sqlite'),original=sqlite(file),state=original.state;
  assert.ok(state.tacticalMind&&state.base.pending&&state.base.plan,locale+': use pending seed from campaign-second-wind.py');
  assert.equal(state.base.plan.dc,30);assert.equal(state.tacticalMind.total,state.tacticalMind.roll-1);
  assert.equal(state.base.phase,'PLAY');assert.equal(state.base.story.group.heroes.length,2);
  assert.equal(state.base.story.group.heroes.find(hero=>hero.seat===state.base.active).basis,'FIGHTER');
  seeds[locale]={file,original,sha:sha(await readFile(file))};
}
assert.notEqual(seeds.RU.sha,seeds.EN.sha,'Locale fixtures must represent separate campaigns');
async function sourcesUnchanged() {
  return Object.fromEntries(await Promise.all(Object.entries(seeds).map(async([locale,seed])=>[locale,
    sha(await readFile(seed.file))===seed.sha&&JSON.stringify(sqlite(seed.file))===JSON.stringify(seed.original)])));
}
await mkdir(root,{mode:0o700});
const save=(name,value)=>writeFile(join(root,name),JSON.stringify(value,null,2)+'\n',{mode:0o600,flag:'wx'});
const results=[],sessions=[];let server,browser,current='startup',modelCalls=0;
const model=createServer((req,res)=>{modelCalls++;req.resume();res.writeHead(503).end('Unexpected model request in deterministic verification');});
model.listen(0,'127.0.0.1');await once(model,'listening');
const port=await unusedPort(address),origin=`http://${address}:${port}`;
const env={PATH:process.env.PATH,HOME:process.env.HOME,...(process.env.JAVA_HOME?{JAVA_HOME:process.env.JAVA_HOME}:{}),
  AETHERION_CAMPAIGN:'1',AETHERION_PREVIEW_PORT:String(port),AETHERION_AI_PORT:String(model.address().port),
  AETHERION_AI_MODEL:'scripted-second-wind-no-model-required',AETHERION_RECALL:'0',AETHERION_STORY_METRICS:'1'};
const launcher=fileURLToPath(new URL('./preview.mjs',import.meta.url));
const button=(s,key)=>s.page.getByRole('button',{name:s.t[key],exact:true});
const pool=view=>{const pools=view.runtime.resources.filter(row=>row.pool==='SECOND_WIND');assert.equal(pools.length,1);return pools[0];};
async function call(s,verb,action) {
  current=s.locale+':'+verb;
  const waiting=s.page.waitForResponse(response=>response.url()===origin+'/api/campaign'
    && response.request().method()==='POST'&&(response.request().postDataJSON().verb??'RESUME')===verb);
  const [,response]=await Promise.all([action(),waiting]);
  const reply=await response.json();assert.equal(response.status(),200);assert.equal(reply.status,200);assert.ok(reply.view);
  assert.equal(response.headers()['cache-control'],'no-store');
  await s.page.locator('#stage[aria-busy="false"]').waitFor();
  s.reply=reply;s.view=reply.view;
  if(verb!=='RESUME') s.commands.push(response.request().postDataJSON());
  return reply;
}
async function openingVisibility(s) {
  const selectors=s.view.tacticalMind?['#tactical-mind-summary','#tactical-mind-help']
    :s.view.windResult?['#second-wind-summary']:[];
  if(!selectors.length) return;
  const evidence=await s.page.evaluate(selectors=>{
    const viewport=window.visualViewport, left=viewport?.offsetLeft??0,top=viewport?.offsetTop??0;
    const right=left+(viewport?.width??innerWidth),bottom=top+(viewport?.height??innerHeight);
    const actions=document.getElementById('campaign-actions'),actionRect=actions?.getBoundingClientRect();
    const activeActions=actions&&getComputedStyle(actions).visibility!=='hidden'&&actionRect.width>0&&actionRect.height>0;
    return selectors.map(selector=>{
      const nodes=document.querySelectorAll(selector),node=nodes[0],rect=node?.getBoundingClientRect();
      if(!node) return {selector,count:nodes.length,visible:false};
      let clip={left,top,right,bottom},visible=rect.width>0&&rect.height>0;
      for(let parent=node;parent;parent=parent.parentElement) {
        const style=getComputedStyle(parent),box=parent.getBoundingClientRect();
        visible=visible&&style.visibility!=='hidden'&&style.visibility!=='collapse'&&style.display!=='none'&&Number(style.opacity)>0;
        if(parent!==node&&/(auto|scroll|hidden|clip)/.test(style.overflowX)) {clip.left=Math.max(clip.left,box.left);clip.right=Math.min(clip.right,box.right);}
        if(parent!==node&&/(auto|scroll|hidden|clip)/.test(style.overflowY)) {clip.top=Math.max(clip.top,box.top);clip.bottom=Math.min(clip.bottom,box.bottom);}
      }
      const covered=Boolean(activeActions&&rect.left<actionRect.right&&rect.right>actionRect.left&&rect.top<actionRect.bottom&&rect.bottom>actionRect.top);
      return {selector,count:nodes.length,visible,rect:rect.toJSON(),clip,covered,
        fullyVisible:visible&&!covered&&rect.left>=clip.left&&rect.top>=clip.top&&rect.right<=clip.right&&rect.bottom<=clip.bottom,
        sheetScrollTop:document.getElementById('campaign-sheet').scrollTop};
    });
  },selectors);
  for(const item of evidence) {
    assert.equal(item.count,1,'One opening element required: '+item.selector);
    assert.equal(item.sheetScrollTop,0,'Check the unscrolled opening after reload: '+item.selector);
    assert.equal(item.fullyVisible,true,'Opening element must fit viewport without action overlap: '+JSON.stringify(item));
  }
  (s.openingVisibility??=[]).push({revision:s.view.revision,elements:evidence});
}
async function reload(s) {
  const before=structuredClone(s.reply),stored=sqlite(s.file),calls=modelCalls,writes=s.writes.length;
  assert.deepEqual(await call(s,'RESUME',()=>s.page.reload()),before,'Reload must retain exact projection');
  await openingVisibility(s);
  assert.deepEqual(sqlite(s.file),stored,'Reload cannot append events or change saved dice');
  assert.equal(s.writes.length,writes);assert.equal(modelCalls,calls);
  assert.equal(await s.page.locator('html').getAttribute('lang'),s.locale==='RU'?'ru':'en');
  assert.equal(await s.page.evaluate(()=>JSON.parse(sessionStorage.getItem('p2campaignOperation')??'null')),null);
}
async function visibleLocaleText(s,label) {
  const chunks=await s.page.evaluate(()=>{
    const out=[],walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT),v=window.visualViewport;
    const viewport={left:v?.offsetLeft??0,top:v?.offsetTop??0,right:(v?.offsetLeft??0)+(v?.width??innerWidth),bottom:(v?.offsetTop??0)+(v?.height??innerHeight)};
    for(let node;node=walker.nextNode();) {
      const text=node.textContent.trim();if(!text||node.parentElement.closest('script,style,template,option')) continue;
      let visible=true,clip={...viewport};
      for(let parent=node.parentElement;parent;parent=parent.parentElement) {
        const style=getComputedStyle(parent),box=parent.getBoundingClientRect();
        if(style.display==='none'||style.visibility!=='visible'||Number(style.opacity)===0) {visible=false;break;}
        if(parent.tagName==='DETAILS'&&!parent.open&&!parent.querySelector(':scope > summary')?.contains(node)) {visible=false;break;}
        if(/(auto|scroll|hidden|clip)/.test(style.overflowX)) {clip.left=Math.max(clip.left,box.left);clip.right=Math.min(clip.right,box.right);}
        if(/(auto|scroll|hidden|clip)/.test(style.overflowY)) {clip.top=Math.max(clip.top,box.top);clip.bottom=Math.min(clip.bottom,box.bottom);}
      }
      const range=document.createRange();range.selectNodeContents(node);
      if(visible&&[...range.getClientRects()].some(r=>r.width>0&&r.height>0&&r.left<clip.right&&r.right>clip.left&&r.top<clip.bottom&&r.bottom>clip.top))
        out.push({text,node:node.parentElement.id?'#'+node.parentElement.id:node.parentElement.tagName.toLowerCase()});
    }
    return out;
  });
  for(const item of chunks) {
    const text=item.text.replace(/\b(?:\d+\s*)?[dD]\s*\d+\b/g,'');
    const token=s.locale==='EN'?text.match(/\p{Script=Cyrillic}+/u)?.[0]:[...text.matchAll(/[A-Za-z][A-Za-z0-9_-]*/g)].find(match=>!(match[0]==='EN'&&item.node==='#lang'&&item.text==='EN'))?.[0];
    assert.equal(token,undefined,'MIXED_LOCALE '+JSON.stringify({locale:s.locale,state:label,token,node:item.node}));
  }
  return chunks.map(item=>item.text).join('\n');
}
async function snapshot(s,label) {
  const visibleText=await visibleLocaleText(s,label);
  const layout=await s.page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,
    sheetOverflow:document.getElementById('campaign-sheet').scrollWidth>document.getElementById('campaign-sheet').clientWidth}));
  assert.equal(layout.width,s.width);assert.ok(layout.scrollWidth<=layout.width+1);assert.equal(layout.sheetOverflow,false);
  const name=s.locale+'-'+label+'.png';await s.page.screenshot({path:join(root,name),fullPage:true});s.screenshots.push(name);
  await save(s.locale+'-'+label+'.json',{view:s.view,layout,text:visibleText});
}
async function tacticalControls(s) {
  assert.deepEqual(await s.page.locator('#campaign-actions button').allTextContents(),[s.t.CONTINUE,s.t.mindUse,s.t.mindDecline]);
  assert.equal(await s.page.locator('#campaign-sheet button,#campaign-sheet textarea,#campaign-sheet input,#campaign-sheet select').count(),0);
  for(const key of ['mindUse','mindDecline']) {
    assert.equal(await button(s,key).isVisible(),true);const box=await button(s,key).boundingBox();
    assert.ok(box&&box.width>=44&&box.height>=44,'Decision needs a touch-sized target');
  }
  const text=await s.page.locator('#campaign-sheet').innerText();
  for(const value of [s.t.TACTICAL_MIND,s.t.mindPending,s.t.mindHelp,s.view.pending.words,
    String(s.view.tacticalMind.total),s.view.tacticalMind.dice.join(' · ')]) assert.ok(text.includes(value));
}
async function fresh(locale,width,height,use) {
  const source=seeds[locale],seedState=source.original.state;current=locale+':seed';const context=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true});
  assert.ok((await context.request.get(origin+'/')).ok());
  const cookie=(await context.cookies()).find(row=>row.name==='aetherionEntry');assert.ok(cookie);
  const parent=join(root,'samples','campaigns');await mkdir(parent,{recursive:true,mode:0o700});
  const folder=join(parent,sha(cookie.value));await mkdir(folder,{mode:0o700});const file=join(folder,'campaign.sqlite');
  execFileSync('python3',['-B','-c',`import sqlite3,sys,pathlib
with sqlite3.connect(pathlib.Path(sys.argv[1]).as_uri()+'?mode=ro',uri=True) as source, sqlite3.connect(sys.argv[2]) as target:
 source.backup(target)`,source.file,file]);
  assert.deepEqual(sqlite(file),source.original,'Only SQLite backup may create the isolated seed');
  const page=await context.newPage();page.setDefaultTimeout(30000);
  const s={locale,width,height,use,context,page,file,t:words[locale],commands:[],writes:[],errors:[],screenshots:[]};sessions.push(s);
  page.on('pageerror',error=>s.errors.push(error.message));
  page.on('request',request=>{if(request.url()===origin+'/api/campaign'&&request.method()==='POST') {
    const body=request.postDataJSON();if(body.verb) s.writes.push(body.verb);
  }});
  await call(s,'RESUME',()=>page.goto(origin+'/'));
  if(locale==='EN') await page.locator('#lang').click();
  assert.equal(s.view.phase,'PLAY');assert.deepEqual(s.view.tacticalMind,seedState.tacticalMind);assert.equal(s.view.plan.dc,30);assert.equal(s.view.runtime.currentHp,s.view.runtime.maxHp);
  assert.deepEqual(pool(s.view),{pool:'SECOND_WIND',left:1,maximum:2});
  assert.equal(s.view.canSecondWind,undefined);assert.equal(s.writes.length,0);await tacticalControls(s);await reload(s);await tacticalControls(s);await snapshot(s,'pending-after-reload');
  assert.deepEqual(sqlite(file),source.original,'Early reload must leave the pending campaign untouched');return s;
}
async function resolveMind(s) {
  const before=structuredClone(s.view),stored=sqlite(s.file),mind=before.tacticalMind;
  await call(s,'TACTICAL_MIND',()=>button(s,s.use?'mindUse':'mindDecline').tap());
  const view=s.view,roll=view.lastRoll,after=sqlite(s.file);
  assert.deepEqual(s.commands.at(-1).input,{use:s.use});assert.equal(view.revision,before.revision+1);
  assert.equal(view.pending,null);assert.equal(view.plan,null);assert.equal(view.tacticalMind,undefined);
  assert.equal(roll.roll,mind.roll);assert.equal(roll.dc,30);assert.equal(roll.success,false);if(s.use) {
    assert.ok(Number.isInteger(view.mindResult.face)&&view.mindResult.face>=1&&view.mindResult.face<=10);
    assert.equal(view.mindResult.spent,false);assert.deepEqual(roll.dice,[...mind.dice,view.mindResult.face]);
    assert.equal(roll.total,mind.total+view.mindResult.face);
    assert.ok((await s.page.locator('#campaign-sheet').innerText()).includes(s.t.mindKept));
  } else {assert.equal(view.mindResult,undefined);assert.deepEqual(roll.dice,mind.dice);assert.equal(roll.total,mind.total);}
  assert.deepEqual(view.runtime,before.runtime,'DC30 failed check changes neither HP nor shared charges');
  assert.deepEqual(after.state.actors,stored.state.actors);assert.equal(after.state.minute,stored.state.minute);
  assert.equal(after.state.base.story.history.length,stored.state.base.story.history.length+1);
  assert.equal(after.events.length,stored.events.length+1);assert.equal(after.events.at(-1)[3],'TACTICAL_MIND');
  assert.deepEqual(after.events.slice(0,-1),stored.events);assert.equal(view.canSecondWind,true);
  await reload(s);assert.equal(await button(s,'mindUse').count(),0);assert.equal(await button(s,'mindDecline').count(),0);
  return {original:mind,lastRoll:roll,mindResult:view.mindResult??null,newDice:roll.dice.length-mind.dice.length};
}
async function heal(s) {
  const before=structuredClone(s.view),stored=sqlite(s.file);const summary=s.page.locator('#campaign-sheet summary').filter({hasText:s.t.sheet});assert.equal(await summary.count(),1);
  await summary.tap();const control=button(s,'SECOND_WIND');await control.waitFor({state:'visible'});
  assert.ok((await s.page.locator('#campaign-sheet').innerText()).includes(s.t.windFullHp));
  const box=await control.boundingBox();assert.ok(box&&box.width>=44&&box.height>=44);
  await call(s,'SECOND_WIND',()=>control.tap());const view=s.view,result=view.windResult,after=sqlite(s.file);
  assert.deepEqual(s.commands.at(-1).input,{});assert.equal(view.revision,before.revision+1);assert.ok(Number.isInteger(result.face)&&result.face>=1&&result.face<=10);assert.equal(result.healed,0);
  assert.deepEqual(pool(view),{pool:'SECOND_WIND',left:0,maximum:2});assert.equal(view.canSecondWind,undefined);
  assert.deepEqual(view.runtime,{...before.runtime,resources:view.runtime.resources});
  assert.deepEqual(view.runtime.resources,before.runtime.resources.map(row=>row.pool==='SECOND_WIND'?{...row,left:row.left-1}:row));
  assert.equal(view.mindResult,undefined);assert.equal(view.minute,before.minute);
  assert.equal(after.state.base.story.history.length,stored.state.base.story.history.length);
  assert.equal(after.events.length,stored.events.length+1);assert.equal(after.events.at(-1)[3],'SECOND_WIND');
  assert.deepEqual(after.events.slice(0,-1),stored.events);await reload(s);
  assert.equal(await button(s,'SECOND_WIND').count(),0);await snapshot(s,'wind-result-after-reload');return result;
}
try {
  server=await startPreview(process.execPath,[launcher,home,join(root,'samples'),nic,jarSha],env,origin,join(root,'server.log'));
  const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE);
  browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--no-proxy-server']});
  for(const [locale,width,height,use] of [['RU',390,844,false],['EN',412,915,true]]) {
    const s=await fresh(locale,width,height,use),mind=await resolveMind(s),wind=await heal(s);
    assert.deepEqual(s.writes,['TACTICAL_MIND','SECOND_WIND']);assert.deepEqual(s.errors,[]);assert.equal(modelCalls,0);
    const result={locale,viewport:{width,height},use,mind,wind,commands:s.commands,writes:s.writes,screenshots:s.screenshots,
      noDoubleResolutionAfterReload:true,dc30NoHpOrChargeChange:true,openingVisibility:s.openingVisibility,sqlite:sqlite(s.file)};
    results.push(result);await save(locale+'-result.json',result);await s.context.close();console.log(locale+' PASS');
  }
  assert.equal(sha(await readFile(jar)),jarSha);const sourceUnchanged=await sourcesUnchanged();
  assert.ok(Object.values(sourceUnchanged).every(Boolean),'Both original seed databases must remain unchanged');
  await save('proof.json',{status:'PASS',jarSha,seedSha256:Object.fromEntries(Object.entries(seeds).map(([locale,seed])=>[locale,seed.sha])),sourceUnchanged,modelCalls,results,
    playerController:'SCRIPTED',provider:'NOT_CALLED',physicalPhone:false,liveAi:false,humanAcceptance:false});
} catch(error) {
  const s=sessions.at(-1);let screenshotError=null;if(s&&!s.page.isClosed()) await s.page.screenshot({path:join(root,s.locale+'-failure.png'),fullPage:true})
    .catch(error=>{screenshotError=error.message;});
  await save('failure.json',{status:'FAIL',current,error:error.message,stack:error.stack,results,modelCalls,
    lastView:s?.view,pageErrors:s?.errors,screenshotError,sourceUnchanged:await sourcesUnchanged()});
  console.error(current,error);process.exitCode=1;
} finally {
  await browser?.close();await stopPreview(server);await new Promise(resolve=>model.close(resolve));
  assert.ok(Object.values(await sourcesUnchanged()).every(Boolean),'Both original seed bytes and logical state must remain unchanged');
}
