// Real browser -> isolated production HTTP -> packaged JVM -> SQLite.
// Player bots and provider are SCRIPTED; no live-AI, phone or human acceptance claim.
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
import {manualRoster,clearChecks,unusedPort} from './verify-character-controls.mjs';
import {modelFixture} from './campaign-fixtures.mjs';
import {startPreview,stopPreview} from './campaign-probe.mjs';
import {words} from '../../../pilot-v2/mobile-shell/src/browser/campaign-words.mjs';
const [distribution,output,nic,checksum]=process.argv.slice(2);
assert.ok(distribution&&output&&nic&&/^[a-f0-9]{64}$/.test(checksum??''),
  'Usage: node verify-defensive-turns.mjs <distribution> <NEW evidence directory> <private NIC> <JAR SHA256>');
assert.ok(process.env.PLAYWRIGHT_MODULE,'Set PLAYWRIGHT_MODULE');
const home=resolve(distribution),root=resolve(output),launcher=fileURLToPath(new URL('./preview.mjs',import.meta.url));
const addresses=networkInterfaces()[nic]?.filter(row=>row.family==='IPv4'&&!row.internal);
assert.equal(addresses?.length,1,'Select exactly one private IPv4 NIC');
const address=addresses[0].address,privateIps=new BlockList();
for(const [network,prefix] of [['10.0.0.0',8],['172.16.0.0',12],['192.168.0.0',16]]) privateIps.addSubnet(network,prefix);
assert.ok(privateIps.check(address),'Private NIC required');
await mkdir(root,{mode:0o700});
const save=(name,value)=>writeFile(join(root,name),JSON.stringify(value,null,2)+'\n',{mode:0o600,flag:'wx'});
const seats=['p1','p2','p3','p4'];
const scores={strength:14,dexterity:8,constitution:14,intelligence:10,wisdom:17,charisma:12};
const sessions=[],results=[],providerErrors=[];
let server,browser,calls=0,current='startup';
const model=createServer(async(req,res)=>{
  try {
    assert.equal(req.url,'/v1/chat/completions');
    const chunks=[];for await(const chunk of req) chunks.push(chunk);
    const input=JSON.parse(Buffer.concat(chunks).toString('utf8'));calls++;
    const schema=input.response_format.json_schema;
    const response=schema.name==='TACTIC'?{order:'END_TURN'}:modelFixture(input);
    if(schema.name==='TACTIC') assert.ok(JSON.parse(input.messages[1].content).battle.legal.includes(response.order));
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(response)}}]}));
  } catch(error) {providerErrors.push(error.message);res.writeHead(500).end();}
});
model.listen(await unusedPort('127.0.0.1'),'127.0.0.1');await once(model,'listening');
const port=await unusedPort(address),origin=`http://${address}:${port}`;
const env={PATH:process.env.PATH,HOME:process.env.HOME,...(process.env.JAVA_HOME?{JAVA_HOME:process.env.JAVA_HOME}:{}),
  AETHERION_CAMPAIGN:'1',AETHERION_PREVIEW_PORT:String(port),AETHERION_AI_PORT:String(model.address().port),
  AETHERION_AI_MODEL:'campaign-http-contract',AETHERION_RECALL:'0'};
const start=async()=>{server=await startPreview(process.execPath,[launcher,home,join(root,'samples'),nic,checksum],env,origin,join(root,'server.log'));};
const button=(s,key)=>s.page.getByRole('button',{name:s.t[key],exact:true});
async function command(s,verb,action) {
  current=s.name+':'+verb;
  const waiting=s.page.waitForResponse(r=>r.url()===origin+'/api/campaign'&&(r.request().postDataJSON().verb??'RESUME')===verb);
  await action();const response=await waiting,body=await response.json();
  assert.equal(response.status(),200,JSON.stringify(body));assert.equal(body.status,200,JSON.stringify(body));
  await s.page.locator('#stage[aria-busy="false"]').waitFor();
  s.reply=body;s.view=body.view;s.gameId=body.gameId;s.lastCommand=response.request().postDataJSON();
  if(verb!=='RESUME') s.commands.push({verb,input:s.lastCommand.input,revision:s.view.revision});
  return body;
}
const click=(s,verb,key=verb)=>command(s,verb,()=>button(s,key).click());
async function snapshot(s,label) {
  const layout=await s.page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth}));
  assert.equal(layout.width,s.viewport.width);assert.ok(layout.scrollWidth<=layout.width+1);
  if (/^(DASH|DODGE)-(result|reload|restart)$/.test(label)) {
    const key=label.startsWith('DASH')?'battleMovementLeft':'dodging';
    const fact=s.page.locator('#stage .fact').filter({has:s.page.getByText(s.t[key],{exact:true})});
    const box=await fact.boundingBox();
    const controls=await s.page.locator('#campaign-actions').boundingBox();
    assert.ok(box&&controls&&box.y>=0&&box.y+box.height<=controls.y,'Defense result hidden behind controls');
    const value=label.startsWith('DASH')?String(s.view.battle.movementLeft):'Fictional-p2';
    assert.ok((await fact.innerText()).includes(value),'Missing value for '+key);
    layout.visibleResult=key;
  }
  await s.page.screenshot({path:join(root,s.name+'-'+label+'.png'),fullPage:true});
  await save(s.name+'-'+label+'.json',{view:s.view,layout,text:await s.page.locator('#stage').innerText()});
}
async function api(s,payload,status=200) {
  const response=await s.page.request.post(origin+'/api/campaign',{headers:{Origin:origin,'X-Preview':'1'},data:payload});
  const body=await response.json();assert.equal(response.status(),status,JSON.stringify(body));assert.equal(body.status,status);
  return body;
}
async function reveal(s) {
  if(s.view.phase!=='HANDOFF') return;
  const opaque=structuredClone(s.reply),label='handoff-'+s.view.revision;
  assert.deepEqual(Object.keys(s.view).sort(),['phase','revision','seat']);
  assert.equal(await s.page.locator('#stage input,#stage textarea').count(),0);
  assert.doesNotMatch(await s.page.locator('#stage').innerText(),/Fictional-|SCRIPTED-PRIVATE|DUEL|Тестовая пристань/);
  assert.equal(await s.page.locator('#campaign-actions button').count(),1);
  await snapshot(s,label);
  assert.deepEqual(await command(s,'RESUME',()=>s.page.reload()),opaque,'Pending handoff reload stays opaque');
  assert.equal(await s.page.evaluate(()=>JSON.parse(sessionStorage.getItem('p2campaignOperation')??'null')),null);
  await click(s,'REVEAL','reveal');s.handoffs++;
}
async function pass(s,next) {
  await s.page.locator('[name=next]').selectOption(next);await click(s,'PASS','pass');await reveal(s);
}
async function fresh(locale) {
  const viewport=locale==='RU'?{width:390,height:844}:{width:412,height:915};
  const context=await browser.newContext({viewport,isMobile:true,hasTouch:true}),page=await context.newPage();
  page.setDefaultTimeout(30000);
  const s={name:'four-'+locale,locale,viewport,context,page,t:words[locale],commands:[],errors:[],handoffs:0,done:new Set(),visited:new Set()};
  page.on('pageerror',error=>s.errors.push(error.message));sessions.push(s);
  await command(s,'RESUME',()=>page.goto(origin+'/'));if(locale==='EN') await page.locator('#lang').click();
  await page.locator('[name=count]').selectOption('4');
  await page.locator('[name=premise]').fill('SCRIPTED-PRIVATE Four fictional clerics test defensive turns');
  await manualRoster(page,locale,seats.map(seat=>({seat,character:'Fictional-'+seat,basis:'CLERIC'})));
  await click(s,'CREATE','create');await click(s,'ACCEPT','accept');
  for(const seat of seats) {
    if(s.view.seat!==seat) await pass(s,seat);
    await page.locator('[name=background]').selectOption('SAGE');
    await clearChecks(page,'classSkills');
    for(const skill of ['MEDICINE','RELIGION']) await page.locator(`[name=classSkills][value=${skill}]`).check();
    await page.locator('[name=defense]').selectOption('STANDARD');await page.locator('[name=order]').selectOption('THAUMATURGE');
    await clearChecks(page,'spells');
    await page.locator('[name=spells][value="spell:sacred-flame"]').check();await click(s,'SHEET','saveSheet');
    for(const [key,value] of Object.entries(scores)) assert.equal(s.view.sheet[key],value,key);
  }
  await pass(s,'p1');await page.locator('[name=words]').fill('DUEL');await button(s,'review').click();
  await click(s,'SPEAK','confirm');await page.locator('[name=speed]').selectOption('30');await click(s,'CONFIRM','confirmGroup');
  for(let i=0;i<3;i++) {await reveal(s);assert.ok(s.view.rally);await page.locator('[name=speed]').selectOption('30');await click(s,'CONFIRM','joinCombat');}
  await reveal(s);assert.deepEqual(s.view.battle.members.filter(m=>seats.includes(m.id)).map(m=>m.id).sort(),seats);
  return s;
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
  out.append(dict(file=str(path.relative_to(Path(sys.argv[1]))),rows=len(rows),events=rows,payloadSha256=hashlib.sha256(json.dumps(payload).encode()).hexdigest()))
print(json.dumps(out))`;
  return JSON.parse(execFileSync('python3',['-B','-c',program,join(root,'samples')],{encoding:'utf8'}));
}
async function replayAndPersist(s,reply,payload,label) {
  const before=calls,stored=sqliteReadback();
  assert.deepEqual(await api(s,payload),reply,'Exact retry must not spend twice');
  await api(s,{...payload,operation:randomBytes(16).toString('hex')},409);
  assert.deepEqual(await command(s,'RESUME',()=>s.page.reload()),reply,'Reload must preserve movement, dodge and action');
  assert.equal(calls,before,'Replay/reload must not invoke provider');
  await snapshot(s,label+'-reload');await stopPreview(server);await start();
  assert.deepEqual(await command(s,'RESUME',()=>s.page.reload()),reply,'Restart must preserve exact result');
  assert.equal(calls,before);await snapshot(s,label+'-restart');
  assert.deepEqual(sqliteReadback(),stored,'Replay/reload/restart must not append events or alter stored payload');
  await save(s.name+'-'+label+'-sqlite.json',stored);
}
async function defensive(s,order) {
  const before=structuredClone(s.view),callsBefore=calls;
  assert.ok(before.battle.legal.includes(order),order+' must be standalone legal command');
  assert.ok(before.battle.canAct);assert.ok(Number.isFinite(before.battle.movementLeft));assert.ok(before.battle.dodging===undefined||Array.isArray(before.battle.dodging));
  await snapshot(s,order+'-choice');await click(s,'BATTLE',order);
  const after=s.view,battle=after.battle,reply=structuredClone(s.reply),payload=structuredClone(s.lastCommand);
  assert.equal(after.revision,before.revision+1);assert.equal(battle.canAct,false);
  assert.equal(battle.acting,before.battle.acting);assert.equal(calls,callsBefore,'Explicit defensive action uses no model');
  assert.deepEqual(after.runtime.slots,before.runtime.slots,'Defensive action must not spend spell slots');
  assert.deepEqual(battle.members,before.battle.members,'Defensive action must not attack/move other members');
  assert.deepEqual(battle.dice,[],'Defensive action must not roll attack dice');
  assert.ok(!battle.legal.includes('DASH')&&!battle.legal.includes('DODGE'));
  assert.ok(!battle.legal.some(o=>/^(STRIKE|WEAPON|SACRED_FLAME)(:|$)/.test(o)),'Action already spent');
  assert.equal(battle.movementLeft,before.battle.movementLeft+(order==='DASH'?30:0));
  assert.deepEqual([...(battle.dodging??[])].sort(),[...new Set([...(before.battle.dodging??[]),...(order==='DODGE'?[before.seat]:[])])].sort());
  await snapshot(s,order+'-result');await replayAndPersist(s,reply,payload,order);
  s.done.add(order);s.outcomes.push({seat:before.seat,order,movementBefore:before.battle.movementLeft,movementAfter:battle.movementLeft,dodging:battle.dodging,slots:after.runtime.slots});
}
async function play(s) {
  s.outcomes=[];
  for(let i=0;i<40;i++) {
    await reveal(s);const battle=s.view.battle;
    assert.ok(battle&&!battle.ended,'Scripted END_TURN opponent keeps encounter active');
    if(battle.next==='npc') {await click(s,'NPC_STEP');continue;}
    assert.equal(battle.next,s.view.seat);assert.equal(battle.acting,s.view.seat);s.visited.add(s.view.seat);
    const order=s.view.seat==='p1'?'DASH':s.view.seat==='p2'?'DODGE':null;
    if(order&&!s.done.has(order)) await defensive(s,order);
    await click(s,'BATTLE','END_TURN');
    if(s.done.size===2&&s.visited.size===4&&s.view.phase==='HANDOFF') {
      const pending=structuredClone(s.reply);await stopPreview(server);await start();
      assert.deepEqual(await command(s,'RESUME',()=>s.page.reload()),pending,'Pending handoff survives restart');
      await reveal(s);await snapshot(s,'final');return;
    }
  }
  assert.fail('All four seats and both explicit defenses must complete within two rounds');
}
async function artifactIdentity() {
  const jar=(await readdir(join(home,'lib'))).find(name=>/^server-app-[^/]+\.jar$/.test(name));assert.ok(jar);
  const hash=createHash('sha256').update(await readFile(join(home,'lib',jar))).digest('hex');assert.equal(hash,checksum);
  return {distribution:home,serverJar:jar,serverJarSha256:hash};
}
try {
  const artifacts=await artifactIdentity();await save('artifacts.json',artifacts);await start();
  const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE);
  browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--no-proxy-server']});
  for(const locale of ['RU','EN']) {
    const s=await fresh(locale);await play(s);assert.deepEqual(s.errors,[]);
    results.push({locale,viewport:s.viewport,gameId:s.gameId,commands:s.commands,outcomes:s.outcomes,handoffs:s.handoffs,visited:[...s.visited].sort(),errors:s.errors});
    await save(s.name+'-result.json',results.at(-1));await s.context.close();console.log('PASS '+s.name);
  }
  assert.deepEqual(providerErrors,[]);assert.deepEqual(await artifactIdentity(),artifacts);
  await save('sqlite-final.json',sqliteReadback());
  await save('result.json',{status:'PASS',boundary:'Real browser HTTP JVM SQLite; SCRIPTED players and provider',results,modelCalls:calls,restart:true,liveAi:false,physicalPhone:false,humanAcceptance:false});
} catch(error) {
  await save('failure.json',{current,error:error.message,stack:error.stack,completed:results,providerErrors,lastView:sessions.at(-1)?.view});
  console.error(current,error);process.exitCode=1;
} finally {await browser?.close();await stopPreview(server);await new Promise(resolve=>model.close(resolve));}
