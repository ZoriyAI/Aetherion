// ADR-0098: real Chromium -> selected LAN NIC -> packaged JVM -> SQLite backups.
// Exact articles must bypass the model entirely, including attempted requests.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {networkInterfaces} from 'node:os';
import {BlockList} from 'node:net';
import {mkdir,readFile,readdir,stat,writeFile} from 'node:fs/promises';
import {join,resolve,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {startPreview,stopPreview,unusedPort} from './campaign-probe.mjs';
import {words} from '../../../pilot-v2/mobile-shell/src/browser/campaign-words.mjs';

assert.equal(process.argv.length,8,'Usage: verify-rule-language.mjs DIST RU_SEED EN_SEED NEW_OUTPUT NIC JAR_SHA');
assert.ok(process.env.PLAYWRIGHT_MODULE,'Set PLAYWRIGHT_MODULE to the installed Playwright module');
const [home,ru,en,root]=process.argv.slice(2,6).map(value=>resolve(value)),[nic,jarSha]=process.argv.slice(6);
assert.match(jarSha,/^[a-f0-9]{64}$/);
const inside=(parent,child)=>{const path=relative(parent,child);return path===''||(!path.startsWith('..')&&!path.startsWith('/'));};
for(const parent of [home,ru,en]) assert.ok(!inside(parent,root),'Evidence must be outside the sources');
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
const sources={};
for(const [locale,folder] of [['RU',ru],['EN',en]]) {
  const file=join(folder,'campaign.sqlite'),stored=sqlite(file);
  assert.equal(stored.state.base.phase,'PLAY');assert.ok(stored.state.battle||stored.state.party,'Use a real combat save');
  sources[locale]={file,stored,sha256:sha(await readFile(file))};
}
const sourceUnchanged=async()=>{
  for(const source of Object.values(sources)) {
    if(sha(await readFile(source.file))!==source.sha256) return false;
    if(JSON.stringify(sqlite(source.file))!==JSON.stringify(source.stored)) return false;
  }
  return true;
};
await mkdir(root,{mode:0o700});
const save=(name,value)=>writeFile(join(root,name),JSON.stringify(value,null,2)+'\n',{mode:0o600,flag:'wx'});
const config={schemaVersion:1,gm:true,architect:false,operatorMcp:false,dnd5eApi:false,open5e:false};
await save('knowledge-gm.json',config);assert.equal((await stat(join(root,'knowledge-gm.json'))).mode&0o777,0o600);
const results=[],providerCalls=[],providerErrors=[];let server,browser,active,current='startup';
const model=createServer((req,res)=>{
  const attempt={locale:active?.locale,width:active?.width,method:req.method,path:req.url,current};
  providerCalls.push(attempt);providerErrors.push('Forbidden model request: '+req.method+' '+req.url);
  req.resume();res.writeHead(503,{'Content-Type':'text/plain'}).end('Exact rule questions must not call a model');
});
model.listen(0,'127.0.0.1');await once(model,'listening');
const port=await unusedPort(address),origin=`http://${address}:${port}`;
const env={PATH:process.env.PATH,HOME:process.env.HOME,...(process.env.JAVA_HOME?{JAVA_HOME:process.env.JAVA_HOME}:{}),
  AETHERION_CAMPAIGN:'1',AETHERION_PREVIEW_PORT:String(port),AETHERION_AI_PORT:String(model.address().port),
  AETHERION_AI_MODEL:'forbidden-exact-rule-model',AETHERION_RECALL:'0',AETHERION_STORY_METRICS:'1',
  AETHERION_KNOWLEDGE_CONFIG:join(root,'knowledge-gm.json')};
const launcher=fileURLToPath(new URL('./preview.mjs',import.meta.url));
async function call(s,verb,action) {
  current=s.name+':'+verb;
  const waiting=s.page.waitForResponse(response=>response.url()===origin+'/api/campaign'
    &&response.request().method()==='POST'&&(response.request().postDataJSON().verb??'RESUME')===verb);
  const [,response]=await Promise.all([action(),waiting]);const reply=await response.json();
  assert.equal(response.status(),200);assert.equal(reply.status,200);assert.ok(reply.view);
  assert.equal(response.headers()['cache-control'],'no-store');await s.page.locator('#stage[aria-busy="false"]').waitFor();
  assert.equal(providerCalls.length,0,'Even an attempted model call is forbidden');
  s.reply=reply;s.view=reply.view;s.command=response.request().postDataJSON();return reply;
}
const noForeign=(s,text,subject)=>{
  const foreign=s.locale==='EN'?/\p{Script=Cyrillic}+/u:/\p{Script=Latin}+/u;
  const token=text.match(foreign)?.[0];if(token) s.issues.push({subject,token});
};
function ruleContract(s) {
  assert.deepEqual(Object.keys(s.view.ruleAnswer??{}).sort(),['EN','RU'],'Top-level bilingual rule projection required');
  for(const locale of ['RU','EN']) assert.ok(typeof s.view.ruleAnswer[locale]==='string'&&s.view.ruleAnswer[locale].trim());
  assert.notEqual(s.view.ruleAnswer.RU,s.view.ruleAnswer.EN);
  assert.deepEqual(s.view.answer,s.originalAnswer,'Original answer must remain byte-for-byte unchanged');
  assert.equal(s.view.answer.reply,s.view.ruleAnswer[s.sourceLocale],'Original answer retains the question language');
  return s.view.ruleAnswer[s.locale];
}
async function controls(s) {
  const labels=await s.page.locator('button').allTextContents();
  const names=[...(s.view.company?.heroes??[]).map(hero=>hero.character),...(s.view.people??[]).map(person=>person.person),
    s.view.world?.person,...(s.view.battle?.members??[]).map(member=>member.name),...(s.view.layOnHands?.targets??[]).map(target=>target.name)]
    .filter(Boolean).sort((a,b)=>b.length-a.length);
  for(const label of labels) noForeign(s,names.reduce((text,name)=>text.replaceAll(name,''),label),'button');
  for(const id of ['lang','campaign-sheet','campaign-actions','hands-open','hands-cost','hands-timing'])
    assert.equal(await s.page.locator('#'+id).count(),1,'Unique stable control id: '+id);
  assert.equal(await s.page.locator('#lang').innerText(),s.t.language);
  assert.equal(await s.page.locator('#lang').getAttribute('aria-label'),s.t.switchLanguage);
  assert.equal(await s.page.locator('#hands-open').innerText(),s.t.LAY_ON_HANDS);
  const cost=await s.page.locator('#hands-cost').innerText(),timing=await s.page.locator('#hands-timing').innerText();
  assert.equal(cost,s.t.handsCost);assert.equal(timing,s.t.handsBattleCost);
  noForeign(s,cost,'cost');noForeign(s,timing,'timing');return {labels,name:s.t.LAY_ON_HANDS,cost,timing};
}
async function capture(s,label) {
  current=s.name+':'+label;const reply=ruleContract(s);
  const paragraph=s.page.locator('#campaign-sheet > p').filter({hasText:reply});assert.equal(await paragraph.count(),1);
  assert.equal(await paragraph.innerText(),reply);assert.equal(await paragraph.isVisible(),true);
  assert.equal(await paragraph.evaluate(node=>node.previousElementSibling?.textContent),s.t.ANSWER,'Current answer caption');
  await paragraph.evaluate(node=>node.scrollIntoView({block:'center'}));await s.page.waitForTimeout(230);
  const layout=await paragraph.evaluate(node=>{
    const rect=node.getBoundingClientRect(),sheet=document.getElementById('campaign-sheet'),bounds=sheet.getBoundingClientRect();
    const actions=document.getElementById('campaign-actions').getBoundingClientRect();
    const clip={left:Math.max(0,bounds.left),right:Math.min(innerWidth,bounds.right),top:Math.max(0,bounds.top),bottom:Math.min(innerHeight,bounds.bottom)};
    const covered=rect.left<actions.right&&rect.right>actions.left&&rect.top<actions.bottom&&rect.bottom>actions.top;
    const style=getComputedStyle(node),centerX=rect.left+rect.width/2;
    const hit=[rect.top+2,(rect.top+rect.bottom)/2,rect.bottom-2].every(y=>{
      const top=document.elementFromPoint(centerX,y);return top===node||node.contains(top);
    });
    return {rect:rect.toJSON(),clip,covered,hit,visible:style.visibility==='visible'&&Number(style.opacity)>0,background:getComputedStyle(sheet).backgroundImage,
      fits:rect.left>=clip.left&&rect.right<=clip.right+1&&rect.top>=clip.top&&rect.bottom<=clip.bottom+1&&!covered&&hit&&style.visibility==='visible'&&Number(style.opacity)>0,
      width:innerWidth,scrollWidth:document.documentElement.scrollWidth,sheetOverflow:sheet.scrollWidth>sheet.clientWidth};
  });
  const screenshot=s.name+'-'+label+'.png';await s.page.screenshot({path:join(root,screenshot),fullPage:true});
  assert.equal(layout.fits,true,'Rule answer must be fully readable on parchment');assert.equal(layout.width,s.width);
  assert.ok(layout.scrollWidth<=s.width+1);assert.equal(layout.sheetOverflow,false);
  noForeign(s,reply,'answer');
  if(!reply.includes(s.locale==='RU'?'Опрокидывание':'Topple')) s.issues.push({subject:'answer',missingLocalizedName:true});
  assert.ok(reply.includes(s.locale==='RU'?'Телосложения':'Constitution'));
  assert.ok(reply.includes(s.locale==='RU'?'с. 90':'p. 90'),'The selected rule must retain its source page');
  const result={label,locale:s.locale,revision:s.view.revision,answer:reply,originalAnswer:s.view.answer,ruleAnswer:s.view.ruleAnswer,controls:await controls(s),layout,screenshot};
  s.frames.push(result);await save(s.name+'-'+label+'.json',result);return result;
}
async function fresh(locale,width,height) {
  const source=sources[locale],context=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true});
  assert.ok((await context.request.get(origin+'/')).ok());const cookie=(await context.cookies()).find(row=>row.name==='aetherionEntry');assert.ok(cookie);
  const parent=join(root,'samples','campaigns');await mkdir(parent,{recursive:true,mode:0o700});
  const folder=join(parent,sha(cookie.value));await mkdir(folder,{mode:0o700});const file=join(folder,'campaign.sqlite');
  execFileSync('python3',['-B','-c',`import sqlite3,sys,pathlib
with sqlite3.connect(pathlib.Path(sys.argv[1]).as_uri()+'?mode=ro',uri=True) as source, sqlite3.connect(sys.argv[2]) as target:
 source.backup(target)`,source.file,file]);assert.deepEqual(sqlite(file),source.stored);
  const page=await context.newPage(),s={name:locale+'-'+width,sourceLocale:locale,locale,width,height,context,page,file,t:words[locale],issues:[],errors:[],writes:[],requests:[],frames:[],
    question:locale==='RU'?'Как работает Опрокидывание?':'How does Topple work?'};
  page.setDefaultTimeout(30000);page.on('pageerror',error=>s.errors.push(error.message));
  page.on('requestfailed',request=>s.errors.push({path:new URL(request.url()).pathname,error:request.failure()?.errorText}));
  page.on('request',request=>{if(request.url()===origin+'/api/campaign'&&request.method()==='POST') {
    const body=request.postDataJSON();s.requests.push(body);if(body.verb) s.writes.push(body.verb);
  }});
  await call(s,'RESUME',()=>page.goto(origin+'/'));
  if(locale==='EN') await page.locator('#lang').tap();
  assert.equal(await page.locator('html').getAttribute('lang'),locale==='EN'?'en':'ru');
  assert.deepEqual(sqlite(file),source.stored);return s;
}
async function question(s) {
  const stored=sqlite(s.file),before=structuredClone(s.view),calls=providerCalls.length;
  await s.page.locator('select[name="kind"]').selectOption('QUESTION');
  await s.page.locator('textarea[name="words"]').fill(s.question);
  await s.page.getByRole('button',{name:s.t.review,exact:true}).tap();
  assert.deepEqual(sqlite(s.file),stored,'Review cannot write or spend');
  assert.equal(providerCalls.length,calls);
  await call(s,'SPEAK',()=>s.page.getByRole('button',{name:s.t.confirm,exact:true}).tap());
  assert.equal(s.command.input.line.kind,'QUESTION');assert.equal(s.command.input.line.words,s.question);
  assert.equal(s.view.answer.kind,'ANSWER');assert.equal(s.view.answer.development,'');
  assert.equal(providerCalls.length,0);assert.deepEqual(s.writes,['SPEAK']);
  s.originalAnswer=structuredClone(s.view.answer);ruleContract(s);
  const after=sqlite(s.file);assert.deepEqual(after.state.base.answer,s.originalAnswer,'Stored answer remains the original narration');
  assert.equal(after.events.length,stored.events.length+1);
  assert.deepEqual(after.events.slice(0,-1),stored.events);assert.equal(after.events.at(-1)[3],'SPEAK');
  for(const key of ['actors','minute','battle','party']) assert.deepEqual(after.state[key],stored.state[key],'QUESTION cannot change '+key);
  assert.deepEqual(after.state.base.story.history,stored.state.base.story.history,'QUESTION cannot add authored history');
  assert.deepEqual(s.view.runtime,before.runtime);assert.equal(s.view.minute,before.minute);
  await capture(s,'answer');
}
async function restore(s,label='after-reload') {
  const before=structuredClone(s.reply),stored=sqlite(s.file),calls=providerCalls.length,controlsBefore=await controls(s);
  await call(s,'RESUME',()=>s.page.reload());assert.deepEqual(s.reply,before,'Reload retains the exact rule and revision');
  assert.deepEqual(sqlite(s.file),stored,'Reload cannot write, spend or reroll');assert.equal(providerCalls.length,calls);
  assert.deepEqual(s.writes,['SPEAK']);assert.deepEqual(await controls(s),controlsBefore,'Button name and costs survive reload');
  assert.equal(await s.page.locator('html').getAttribute('lang'),s.locale==='EN'?'en':'ru');
  assert.equal(await s.page.evaluate(()=>JSON.parse(sessionStorage.getItem('p2campaignOperation')??'null')),null);
  await capture(s,label);assert.deepEqual(s.errors,[]);assert.deepEqual(providerErrors,[]);
}
async function switchLocale(s,label) {
  const before=structuredClone(s.reply),stored=sqlite(s.file),requests=s.requests.length,oldLabels=(await controls(s)).labels;
  await s.page.locator('#lang').tap();s.locale=s.locale==='RU'?'EN':'RU';s.t=words[s.locale];
  assert.equal(await s.page.locator('html').getAttribute('lang'),s.locale.toLowerCase());
  assert.deepEqual(s.reply,before,'Locale changes preserve original answer, projection and revision');
  assert.equal(s.requests.length,requests,'Locale changes must not send any campaign command');
  assert.deepEqual(sqlite(s.file),stored,'Locale changes cannot write, spend or reroll');assert.equal(providerCalls.length,0);
  assert.deepEqual(s.writes,['SPEAK']);assert.notDeepEqual((await controls(s)).labels,oldLabels,'Button captions must switch');
  await capture(s,label);
}

try {
  server=await startPreview(process.execPath,[launcher,home,join(root,'samples'),nic,jarSha],env,origin,join(root,'server.log'));
  const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE);
  browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--no-proxy-server']});
  for(const locale of ['RU','EN']) for(const [width,height] of [[390,844],[412,915]]) {
    let s;try {
      active=s=await fresh(locale,width,height);await controls(s);await question(s);await restore(s);
      await switchLocale(s,'opposite');await restore(s,'opposite-after-reload');await switchLocale(s,'back');
      assert.deepEqual(s.issues,[],'MIXED_LOCALE: answer, buttons and costs must use the selected language');
      results.push({name:s.name,status:'PASS',locale,width,height,question:s.question,revision:s.view.revision,reload:true,oppositeReload:true,switchedBack:true,modelCalls:0,
        noSpend:true,buttonNameAndCostPreserved:true,sqliteUnchangedAfterReload:true,frames:s.frames});
    } catch(error) {
      if(s&&!s.page.isClosed()) await s.page.screenshot({path:join(root,s.name+'-failure.png'),fullPage:true});
      results.push({name:locale+'-'+width,status:'FAIL',current,error:error.message,issues:s?.issues??[],frames:s?.frames??[]});
    } finally {await s?.context.close();}
    console.log(locale+'-'+width+' '+results.at(-1).status);
  }
  assert.equal(sha(await readFile(jar)),jarSha);assert.equal(await sourceUnchanged(),true);
  const status=results.every(result=>result.status==='PASS')&&providerCalls.length===0?'PASS':'FAIL';
  await save('proof.json',{status,jarSha,sources:Object.fromEntries(Object.entries(sources).map(([key,s])=>[key,s.sha256])),
    sourceUnchanged:true,providerCalls,providerErrors,results,playerController:'SCRIPTED',provider:'FORBIDDEN_REQUEST_SPY',modelCalls:providerCalls.length,
    realBrowser:true,realPackagedJvm:true,physicalPhone:false,liveAi:false,humanAcceptance:false});
  if(status!=='PASS') process.exitCode=1;
} finally {
  await browser?.close();await stopPreview(server);await new Promise(resolve=>model.close(resolve));
  assert.equal(await sourceUnchanged(),true,'Original localized saves must remain unchanged');
}
