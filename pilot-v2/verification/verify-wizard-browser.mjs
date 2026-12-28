// Usage: node verify-wizard-browser.mjs DIST SEED_ROOT NEW_OUTPUT NIC JAR_SHA
// Generate SEED_ROOT with seed-wizard-browser.py. Select local Playwright via environment.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {networkInterfaces} from 'node:os';
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {join,resolve,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {startPreview,stopPreview,unusedPort} from '../../ops/pilot-2.0/lan/campaign-probe.mjs';
import {words} from '../mobile-shell/src/browser/campaign-words.mjs';

assert.equal(process.argv.length,7,'Usage: DIST SEED_ROOT NEW_OUTPUT NIC JAR_SHA');
assert.ok(process.env.PLAYWRIGHT_MODULE,'Set PLAYWRIGHT_MODULE to local playwright-core');
const [home,seed,root]=process.argv.slice(2,5).map(p=>resolve(p)),[, , , , ,nic,jarSha]=process.argv;
const inside=(a,b)=>{const p=relative(a,b);return p===''||(!p.startsWith('..')&&!p.startsWith('/'));};
assert.ok(!inside(seed,root)&&!inside(home,root),'Use an independent output directory');
const sha=b=>createHash('sha256').update(b).digest('hex');
const jars=(await readdir(join(home,'lib'))).filter(n=>/^server-app-[^/]+\.jar$/.test(n));
assert.equal(jars.length,1);const jar=join(home,'lib',jars[0]);assert.equal(sha(await readFile(jar)),jarSha);
const address=networkInterfaces()[nic]?.find(r=>r.family==='IPv4'&&!r.internal)?.address;
assert.ok(address,'Select an active IPv4 NIC');
const sqlite=file=>JSON.parse(execFileSync('python3',['-B','-c',`import sys,json,sqlite3,pathlib,hashlib
with sqlite3.connect(pathlib.Path(sys.argv[1]).as_uri()+'?mode=ro',uri=True) as db:
 assert db.execute('PRAGMA integrity_check').fetchone()==('ok',)
 assert not db.execute('PRAGMA foreign_key_check').fetchall()
 payload=db.execute('SELECT payload FROM campaign_saves').fetchone()[0]
 events=db.execute('SELECT revision,operation,seat,verb FROM campaign_event_trail ORDER BY revision').fetchall()
 print(json.dumps(dict(state=json.loads(payload),events=events)))`,file],{encoding:'utf8'}));
const names=['scholar','missile','arcane'];
const originals=Object.fromEntries(names.map(n=>[n,sqlite(join(seed,n,'campaign.sqlite'))]));
await mkdir(root,{mode:0o700});
const save=(name,value)=>writeFile(join(root,name),JSON.stringify(value,null,2)+'\n',{mode:0o600,flag:'wx'});
let modelCalls=0,server,browser;const results=[],sessions=[];
const model=createServer((req,res)=>{modelCalls++;req.resume();res.writeHead(503).end('Unexpected provider call');});
model.listen(0,'127.0.0.1');await once(model,'listening');
const port=await unusedPort(address),origin='http://'+address+':'+port;
const env={PATH:process.env.PATH,HOME:process.env.HOME,...(process.env.JAVA_HOME?{JAVA_HOME:process.env.JAVA_HOME}:{}),
  AETHERION_CAMPAIGN:'1',AETHERION_PREVIEW_PORT:String(port),AETHERION_AI_PORT:String(model.address().port),
  AETHERION_AI_MODEL:'scripted-wizard-no-provider-required',AETHERION_RECALL:'0'};
const launcher=fileURLToPath(new URL('../../ops/pilot-2.0/lan/preview.mjs',import.meta.url));
const start=async()=>{server=await startPreview(process.execPath,[launcher,home,join(root,'samples'),nic,jarSha],env,origin,join(root,'server.log'));};
async function call(s,verb,action) {
  const waiting=s.page.waitForResponse(r=>r.url()===origin+'/api/campaign'&&r.request().method()==='POST'
    &&(r.request().postDataJSON().verb??'RESUME')===verb);
  const [,response]=await Promise.all([action(),waiting]);assert.equal(response.status(),200);
  const reply=await response.json();assert.equal(reply.status,200);assert.ok(reply.view);
  await s.page.locator('#stage[aria-busy="false"]').waitFor();
  s.reply=reply;s.view=reply.view;s.last=response.request().postDataJSON();return reply;
}
async function fresh(name,locale) {
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await context.request.get(origin+'/');
  const cookie=(await context.cookies()).find(c=>c.name==='aetherionEntry');assert.ok(cookie);
  const dir=join(root,'samples','campaigns',sha(cookie.value));await mkdir(dir,{recursive:true,mode:0o700});
  const file=join(dir,'campaign.sqlite');
  execFileSync('python3',['-B','-c',`import sqlite3,sys,pathlib
with sqlite3.connect(pathlib.Path(sys.argv[1]).as_uri()+'?mode=ro',uri=True) as src,sqlite3.connect(sys.argv[2]) as dst:
 src.backup(dst)`,join(seed,name,'campaign.sqlite'),file]);
  assert.deepEqual(sqlite(file),originals[name]);
  const page=await context.newPage(),s={name,locale,context,page,file,writes:[],errors:[]};sessions.push(s);
  page.on('pageerror',e=>s.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error'&&!m.location().url.endsWith('/favicon.ico')) s.errors.push(m.text()+' '+m.location().url);});
  page.on('response',r=>{if(r.status()>=400&&new URL(r.url()).pathname!=='/favicon.ico') s.errors.push(r.status()+' '+new URL(r.url()).pathname);});
  page.on('request',r=>{if(r.url()===origin+'/api/campaign'&&r.method()==='POST'&&r.postDataJSON().verb) s.writes.push(r.postDataJSON().verb);});
  await call(s,'RESUME',()=>page.goto(origin+'/'));
  if(locale==='EN') {await page.locator('#lang').tap();assert.equal(await page.locator('html').getAttribute('lang'),'en');}
  return s;
}
async function verify(s) {
  const {page,name,locale}=s,t=words[locale],before=sqlite(s.file);
  await page.screenshot({path:join(root,name+'-'+locale+'-before.png'),fullPage:true});
  let verb,input;
  if(name==='scholar') {
    assert.ok(s.view.growth.scholarOptions.length);
    const skill=s.view.growth.scholarOptions[0];verb='GROWTH';input={decision:'SCHOLAR',skill};
    assert.equal(await page.locator('#scholar-form button[type=submit]').isEnabled(),false);
    await page.locator('#scholar-form input[value="'+skill+'"]').check();
    assert.deepEqual(s.writes,[]);
    await call(s,verb,()=>page.locator('#scholar-form button[type=submit]').tap());
    assert.equal(s.view.growth.scholarChosen,skill);
    assert.ok((await page.locator('#growth-result').innerText()).includes(t[skill]));
  } else if(name==='missile') {
    verb='BATTLE';
    const offered=s.view.battle.legal.filter(k=>k.startsWith('MAGIC_MISSILE:'));
    assert.ok(offered.length);const circle=offered[0].split(':',3)[1];
    await page.locator('#missile-circle').selectOption(circle);
    const targets=[];
    for(let i=1;i<=Number(circle)+2;i++) {
      const select=page.locator('#missile-dart-'+i);
      const options=await select.locator('option').evaluateAll(nodes=>nodes.map(n=>n.value).filter(Boolean));
      assert.ok(options.length);const target=options.find(id=>id==='resident:opening')??options[0];
      targets.push(target);await select.selectOption(target);
    }
    const order='MAGIC_MISSILE:'+circle+':'+targets.sort().join(',');
    assert.ok(offered.includes(order));input={order};assert.deepEqual(s.writes,[]);
    await call(s,verb,()=>page.locator('#missile-submit').tap());
    const decision=sqlite(s.file).state.party.decisions.at(-1);
    assert.equal(decision.key,order);assert.equal(decision.rolls.length,targets.length);
  } else {
    verb='REST_FINISH';const offer=s.view.rest.arcane;assert.ok(offer);
    const slot=offer.slots[0];input={recover:{[slot.circle]:1}};
    assert.equal(await page.locator('#arcane-apply').isEnabled(),false);
    await page.locator('#arcane-circle-'+slot.circle).selectOption('1');
    assert.deepEqual(s.writes,[]);
    await call(s,verb,()=>page.locator('#arcane-apply').tap());
    assert.ok(s.view.rest == null);
    const old=before.state.actors[s.view.seat].slots.find(r=>r.circle===slot.circle);
    const now=sqlite(s.file).state.actors[s.view.seat].slots.find(r=>r.circle===slot.circle);
    assert.equal(now.used,old.used-1);
  }
  assert.deepEqual(s.last.input,input);
  const after=sqlite(s.file),reply=structuredClone(s.reply);
  assert.equal(after.events.length,before.events.length+1);assert.deepEqual(after.events.slice(0,-1),before.events);
  await stopPreview(server);await start();
  await call(s,'RESUME',()=>page.reload());assert.deepEqual(s.reply,reply);assert.deepEqual(sqlite(s.file),after);
  assert.deepEqual(s.writes,[verb]);assert.deepEqual(s.errors,[]);
  await page.screenshot({path:join(root,name+'-'+locale+'-after.png'),fullPage:true});
  results.push({name,locale,verb,input,exactRestartReadback:true,oneWrite:true});
  await s.context.close();
}
try {
  await start();const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE);
  browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||'/usr/bin/google-chrome',
    args:['--no-sandbox','--no-proxy-server']});
  for(const locale of ['RU','EN']) for(const name of names) await verify(await fresh(name,locale));
  for(const name of names) assert.deepEqual(sqlite(join(seed,name,'campaign.sqlite')),originals[name]);
  assert.equal(sha(await readFile(jar)),jarSha);assert.equal(modelCalls,0);
  await save('proof.json',{status:'PASS',scope:'CHROMIUM_LAN_PACKAGED_JVM_SQLITE',provider:'NOT_CALLED',
    playerController:'SCRIPTED',jarSha,sourceUnchanged:true,physicalPhone:false,humanAcceptance:false,results});
} catch(error) {
  const last=sessions.at(-1);
  if(last&&!last.page.isClosed()) await last.page.screenshot({path:join(root,'failure.png'),fullPage:true}).catch(()=>{});
  await save('failure.json',{status:'FAIL',error:error.message,results,modelCalls,pageErrors:last?.errors});throw error;
} finally {
  await browser?.close();await stopPreview(server);await new Promise(resolve=>model.close(resolve));
}
