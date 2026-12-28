// Packaged browser proof for the pending seed produced by campaign-bardic.py.
// Usage: node verify-bardic-browser.mjs DIST SEED_FOLDER NEW_OUTPUT NIC JAR_SHA
// PLAYWRIGHT_MODULE and PLAYWRIGHT_EXECUTABLE_PATH select installed local tools.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash,randomBytes} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {networkInterfaces} from 'node:os';
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {join,resolve,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {startPreview,stopPreview,unusedPort} from '../../ops/pilot-2.0/lan/campaign-probe.mjs';
import {words} from '../mobile-shell/src/browser/campaign-words.mjs';

assert.equal(process.argv.length,7,'Usage: DIST SEED_FOLDER NEW_OUTPUT NIC JAR_SHA');
assert.ok(process.env.PLAYWRIGHT_MODULE,'Set PLAYWRIGHT_MODULE to local playwright-core');
const [home,seed,root]=process.argv.slice(2,5).map(resolvePath),[, , , , ,nic,jarSha]=process.argv;
function resolvePath(path) {return resolve(path);}
assert.match(jarSha,/^[a-f0-9]{64}$/);
const inside=(a,b)=>{const p=relative(a,b);return p===''||(!p.startsWith('..')&&!p.startsWith('/'));};
assert.ok(!inside(seed,root)&&!inside(home,root),'Use an independent output directory');
const sha=b=>createHash('sha256').update(b).digest('hex');
const jars=(await readdir(join(home,'lib'))).filter(n=>/^server-app-[^/]+\.jar$/.test(n));
assert.equal(jars.length,1);const jar=join(home,'lib',jars[0]);assert.equal(sha(await readFile(jar)),jarSha);
const address=networkInterfaces()[nic]?.find(r=>r.family==='IPv4'&&!r.internal)?.address;
assert.ok(address,'Select an active private IPv4 NIC');
const sqlite=file=>JSON.parse(execFileSync('python3',['-B','-c',`import sys,json,sqlite3,pathlib,hashlib
with sqlite3.connect(pathlib.Path(sys.argv[1]).as_uri()+'?mode=ro',uri=True) as db:
 assert db.execute('PRAGMA integrity_check').fetchone()==('ok',)
 assert not db.execute('PRAGMA foreign_key_check').fetchall()
 payload=db.execute('SELECT payload FROM campaign_saves').fetchone()[0]
 events=db.execute('SELECT revision,operation,seat,verb FROM campaign_event_trail ORDER BY revision').fetchall()
 print(json.dumps(dict(state=json.loads(payload),events=events,hash=hashlib.sha256(payload.encode()).hexdigest())))`,file],{encoding:'utf8'}));
const seedFile=join(seed,'campaign.sqlite'),original=sqlite(seedFile);
assert.ok(original.state.bardicOffer&&original.state.bardicDice,'Seed must be an actual pending Bardic decision');
assert.equal(original.state.base.active,'p2');
await mkdir(root,{mode:0o700});
const save=(name,value)=>writeFile(join(root,name),JSON.stringify(value,null,2)+'\n',{mode:0o600,flag:'wx'});
const model=createServer((req,res)=>{modelCalls++;req.resume();res.writeHead(503).end('Unexpected provider call');});
let modelCalls=0,server,browser;const results=[],sessions=[];
model.listen(0,'127.0.0.1');await once(model,'listening');
const port=await unusedPort(address),origin='http://'+address+':'+port;
const env={PATH:process.env.PATH,HOME:process.env.HOME,...(process.env.JAVA_HOME?{JAVA_HOME:process.env.JAVA_HOME}:{}),
  AETHERION_CAMPAIGN:'1',AETHERION_PREVIEW_PORT:String(port),AETHERION_AI_PORT:String(model.address().port),
  AETHERION_AI_MODEL:'scripted-bardic-no-provider-required',AETHERION_RECALL:'0'};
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
async function fresh(locale,width,height,use) {
  const context=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true});
  await context.request.get(origin+'/');
  const cookie=(await context.cookies()).find(c=>c.name==='aetherionEntry');assert.ok(cookie);
  const dir=join(root,'samples','campaigns',sha(cookie.value));await mkdir(dir,{recursive:true,mode:0o700});
  const file=join(dir,'campaign.sqlite');
  execFileSync('python3',['-B','-c',`import sqlite3,sys,pathlib
with sqlite3.connect(pathlib.Path(sys.argv[1]).as_uri()+'?mode=ro',uri=True) as src,sqlite3.connect(sys.argv[2]) as dst:
 src.backup(dst)`,seedFile,file]);
  assert.deepEqual(sqlite(file),original);
  const page=await context.newPage(),s={context,page,file,locale,width,height,use,writes:[],errors:[]};sessions.push(s);
  page.on('pageerror',e=>s.errors.push(e.message));
  page.on('console',message=>{if(message.type()==='error' && !message.location().url.endsWith('/favicon.ico')) s.errors.push(message.text()+' '+message.location().url);});
  page.on('response',r=>{if(r.status()>=400 && new URL(r.url()).pathname!=='/favicon.ico') s.errors.push(r.status()+' '+new URL(r.url()).pathname);});
  page.on('request',r=>{if(r.url()===origin+'/api/campaign'&&r.method()==='POST'&&r.postDataJSON().verb) s.writes.push(r.postDataJSON().verb);});
  await call(s,'RESUME',()=>page.goto(origin+'/'));
  if(locale==='EN') {await page.locator('#lang').tap();assert.equal(await page.locator('html').getAttribute('lang'),'en');}
  return s;
}
async function verify(s) {
  const {page,locale,use}=s,t=words[locale],before=sqlite(s.file),offer=s.view.bardicOffer;
  assert.ok(offer);assert.equal(await page.locator('#bardic-offer').count(),1);
  assert.ok((await page.locator('#bardic-total').innerText()).includes(String(offer.total)));
  assert.ok((await page.locator('#bardic-offer').innerText()).includes(t.bardicDecisionHelp));
  assert.equal(await page.locator('#bardic-use').isEnabled(),true);
  assert.equal(await page.locator('#bardic-decline').isEnabled(),true);
  assert.equal(await page.getByRole('button',{name:t.CONTINUE,exact:true}).count(),0,'An unresolved decision cannot be bypassed');
  const label=locale+'-'+s.width+'-'+(use?'use':'decline');
  await page.screenshot({path:join(root,label+'-offer.png'),fullPage:true});
  const pending=structuredClone(s.reply);
  await call(s,'RESUME',()=>page.reload());assert.deepEqual(s.reply,pending);assert.deepEqual(sqlite(s.file),before);
  await call(s,'BARDIC_DECISION',()=>page.locator(use?'#bardic-use':'#bardic-decline').tap());
  const command=structuredClone(s.last),after=sqlite(s.file),reply=structuredClone(s.reply);
  assert.deepEqual(command.input,{use});assert.equal(after.events.length,before.events.length+1);
  assert.deepEqual(after.events.slice(0,-1),before.events);
  assert.deepEqual(after.state.actors,before.state.actors);assert.equal(after.state.minute,before.state.minute);
  const roll=s.view.lastRoll;assert.equal(roll.roll,offer.roll);
  if(use) {
    const face=s.view.bardicResult.face;assert.ok(face>=1&&face<=offer.sides);
    assert.deepEqual(roll.dice,[...offer.dice,face]);assert.equal(roll.total,offer.total+face);
    assert.equal(after.state.bardicDice.p2,undefined);
  } else {
    assert.deepEqual(roll.dice,offer.dice);assert.equal(roll.total,offer.total);
    assert.deepEqual(after.state.bardicDice,before.state.bardicDice);
  }
  await stopPreview(server);await start();
  await call(s,'RESUME',()=>page.reload());assert.deepEqual(s.reply,reply);assert.deepEqual(sqlite(s.file),after);
  assert.deepEqual(s.writes,['BARDIC_DECISION']);assert.deepEqual(s.errors,[]);
  await page.screenshot({path:join(root,label+'-restored.png'),fullPage:true});
  results.push({locale,viewport:[s.width,s.height],use,originalRoll:offer.roll,originalTotal:offer.total,
    result:roll,exactRestartReadback:true,noDoubleDebit:true,screenshots:[label+'-offer.png',label+'-restored.png']});
  await s.context.close();
}
try {
  await start();const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE);
  browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||'/usr/bin/google-chrome',
    args:['--no-sandbox','--no-proxy-server']});
  for(const locale of ['RU','EN']) for(const [width,height] of [[390,844],[412,915]]) for(const use of [false,true])
    await verify(await fresh(locale,width,height,use));
  assert.deepEqual(sqlite(seedFile),original);assert.equal(sha(await readFile(jar)),jarSha);assert.equal(modelCalls,0);
  await save('proof.json',{status:'PASS',scope:'CHROMIUM_LAN_PACKAGED_JVM_SQLITE',provider:'NOT_CALLED',
    playerController:'SCRIPTED',jarSha,sourceUnchanged:true,physicalPhone:false,humanAcceptance:false,optionalFaviconMay404:true,results});
} catch(error) {
  const last=sessions.at(-1);
  if(last&&!last.page.isClosed()) await last.page.screenshot({path:join(root,'failure.png'),fullPage:true}).catch(()=>{});
  await save('failure.json',{status:'FAIL',error:error.message,results,modelCalls,pageErrors:last?.errors});throw error;
} finally {
  await browser?.close();await stopPreview(server);await new Promise(resolve=>model.close(resolve));
}
