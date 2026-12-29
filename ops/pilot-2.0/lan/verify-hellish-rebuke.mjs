// ADR-0117: isolated WebKit -> virtual LAN -> packaged JVM -> SQLite backup.
// Synthetic retained campaign; no model, physical device or human acceptance.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {networkInterfaces} from 'node:os';
import {BlockList} from 'node:net';
import {mkdir,readFile,readdir,writeFile,stat} from 'node:fs/promises';
import {join,resolve,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {startPreview,stopPreview,unusedPort} from './campaign-probe.mjs';
import {words} from '../../../pilot-v2/mobile-shell/src/browser/campaign-words.mjs';

assert.equal(process.argv.length,7,'Usage: verify-hellish-rebuke.mjs DIST SEED NEW_OUTPUT VIRTUAL_NIC JAR_SHA');
const [home,seed,root]=process.argv.slice(2,5).map(value=>resolve(value)),[nic,jarSha]=process.argv.slice(5);
assert.match(jarSha,/^[a-f0-9]{64}$/);
assert.ok(process.env.PLAYWRIGHT_MODULE);assert.ok(process.env.PLAYWRIGHT_EXECUTABLE_PATH);
const inside=(parent,path)=>{const r=relative(parent,path);return !r||(!r.startsWith('..')&&!r.startsWith('/'));};
assert.ok(!inside(seed,root)&&!inside(home,root));
const sha=value=>createHash('sha256').update(value).digest('hex');
const jars=(await readdir(join(home,'lib'))).filter(name=>/^server-app-.*\.jar$/.test(name));assert.equal(jars.length,1);
const jar=join(home,'lib',jars[0]);assert.equal(sha(await readFile(jar)),jarSha);
const ips=networkInterfaces()[nic]?.filter(row=>row.family==='IPv4'&&!row.internal);assert.equal(ips?.length,1);
const privateIps=new BlockList();for(const [network,prefix] of [['10.0.0.0',8],['172.16.0.0',12],['192.168.0.0',16]])privateIps.addSubnet(network,prefix);assert.ok(privateIps.check(ips[0].address),'Private test network required');
const source=join(seed,'campaign.sqlite'),sourceStat=await stat(source),sourceSha=sha(await readFile(source));
const sqlite=file=>JSON.parse(execFileSync('python3',['-B','-c',`import sqlite3,json,pathlib,sys,hashlib
with sqlite3.connect(pathlib.Path(sys.argv[1]).as_uri()+'?mode=ro',uri=True) as db:
 assert db.execute('pragma integrity_check').fetchone()==('ok',)
 assert not db.execute('pragma foreign_key_check').fetchall()
 payload=db.execute('select payload from campaign_saves').fetchone()[0]
 events=db.execute('select revision,operation,seat,verb from campaign_event_trail order by revision').fetchall()
 logical='\\n'.join(db.iterdump())
 print(json.dumps(dict(state=json.loads(payload),events=events,logicalSha256=hashlib.sha256(logical.encode()).hexdigest())))`,file],{encoding:'utf8'}));
const original=sqlite(source),decisions=s=>s.party?.decisions??s.battle?.decisions;
const sourceUnchanged=async()=>sha(await readFile(source))===sourceSha&&(await stat(source)).mode===sourceStat.mode&&JSON.stringify(sqlite(source))===JSON.stringify(original);
await mkdir(root,{mode:0o700});
const save=(name,value)=>writeFile(join(root,name),JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});
const compact=s=>({logicalSha256:s.logicalSha256,eventCount:s.events.length,integrity:true,foreignKeys:true});
let server,browser,modelCalls=0,current='startup';const results=[];
const model=createServer((req,res)=>{modelCalls++;req.resume();res.writeHead(503).end('Unexpected model request');});
model.listen(0,'127.0.0.1');await once(model,'listening');
const port=await unusedPort(ips[0].address),origin=`http://${ips[0].address}:${port}`;
const narration=process.env.AETHERION_NARRATION_PORT;
const env={PATH:process.env.PATH,HOME:process.env.HOME,JAVA_HOME:process.env.JAVA_HOME,
 AETHERION_CAMPAIGN:'1',AETHERION_PREVIEW_PORT:String(port),AETHERION_AI_PORT:String(model.address().port),
 AETHERION_AI_MODEL:'rebuke-verification-no-provider',AETHERION_RECALL:'0',...(narration?{AETHERION_NARRATION_PORT:narration}:{})};
const start=async()=>{server=await startPreview(process.execPath,[fileURLToPath(new URL('./preview.mjs',import.meta.url)),home,join(root,'samples'),nic,jarSha],env,origin,join(root,'server.log'));};
const resource=(actor,pool)=>{const rows=actor.resources.filter(r=>r.pool===pool);assert.equal(rows.length,1);return rows[0].left;};
async function receive(page,verb,action){
 const waiting=page.waitForResponse(r=>r.url()===origin+'/api/campaign'&&r.request().method()==='POST'&&(r.request().postDataJSON().verb??'RESUME')===verb);
 const [,r]=await Promise.all([action(),waiting]);assert.equal(r.status(),200);const reply=await r.json();assert.equal(reply.status,200);
 await page.locator('#stage[aria-busy="false"]').waitFor();return {reply,command:r.request().postDataJSON()};
}
try{
 await start();const {webkit}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE);
 browser=await webkit.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH});
 for(const [locale,width,height,accept] of [['RU',390,844,true],['EN',412,915,false]]){
  current=locale;const context=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true});
  assert.ok((await context.request.get(origin+'/')).ok());
  const cookie=(await context.cookies()).find(c=>c.name===(narration?'aetherionDictation':'aetherionEntry'));assert.ok(cookie);
  const folder=join(root,'samples','campaigns',sha(cookie.value));await mkdir(folder,{recursive:true,mode:0o700});const file=join(folder,'campaign.sqlite');
  execFileSync('python3',['-B','-c',`import sqlite3,pathlib,sys
with sqlite3.connect(pathlib.Path(sys.argv[1]).as_uri()+'?mode=ro',uri=True) as source,sqlite3.connect(sys.argv[2]) as target:
 source.backup(target)`,source,file]);assert.deepEqual(sqlite(file),original);
  const page=await context.newPage();page.setDefaultTimeout(30000);const writes=[],errors=[],externalRequests=[];
  await context.route('**/*',route=>{if(new URL(route.request().url()).origin!==origin){externalRequests.push(new URL(route.request().url()).origin);return route.abort();}return route.continue();});
  page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.url()===origin+'/api/campaign'&&r.method()==='POST'&&r.postDataJSON().verb)writes.push(r.postDataJSON().verb);});
  let {reply}=await receive(page,'RESUME',()=>page.goto(origin+'/'));
  if(locale==='EN')await page.locator('#lang').tap();
  assert.equal(await page.locator('html').getAttribute('lang'),locale.toLowerCase());
  const before=sqlite(file),view=reply.view;assert.equal(view.phase,'PLAY');assert.equal(view.battle.reaction,true);assert.ok(view.battle.rebuke.damage>0);
  assert.deepEqual([...view.battle.legal].sort(),['DECLINE_REBUKE','HELLISH_REBUKE']);
  for(const key of ['castRebuke','declineRebuke']){
   const button=page.getByRole('button',{name:words[locale][key],exact:true});assert.equal(await button.count(),1);assert.equal(await button.isVisible(),true);
   const box=await button.boundingBox();assert.ok(box.width>=44&&box.height>=44);
  }
  assert.equal(await page.locator('#rebuke-offer').isVisible(),true);
  assert.ok(await page.locator('#rebuke-decision').innerText());assert.ok(await page.locator('#rebuke-effect').innerText());
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.screenshot({path:join(root,locale+'-offer.png'),fullPage:true});assert.deepEqual(sqlite(file),before);
  const result=await receive(page,'REACT',()=>page.getByRole('button',{name:words[locale][accept?'castRebuke':'declineRebuke'],exact:true}).tap());reply=result.reply;
  assert.deepEqual(result.command.input,{accept,spell:'spell:hellish-rebuke'});assert.equal(reply.view.revision,view.revision+1);
  const after=sqlite(file),seat=view.seat,oldActor=before.state.actors[seat],actor=after.state.actors[seat];
  assert.equal(after.events.length,before.events.length+1);assert.deepEqual(after.events.slice(0,-1),before.events);assert.equal(after.events.at(-1)[3],'REACT');
  assert.equal(resource(actor,'REACTION'),resource(oldActor,'REACTION')-(accept?1:0));
  assert.equal(actor.slots[0].used,oldActor.slots[0].used+(accept?1:0));assert.equal(actor.currentHp,oldActor.currentHp);
  const added=decisions(after.state).slice(decisions(before.state).length);assert.ok(added.length>=1);
  assert.equal(added[0].key??added[0].order,accept?'HELLISH_REBUKE':'DECLINE_REBUKE');
  if(accept){const dice=added[0].rolls;assert.equal(dice.filter(d=>d.sides===10).length,2);assert.equal(dice.filter(d=>d.sides===20).length,1);assert.ok(dice.every(d=>d.result>=1&&d.result<=d.sides));
   if(reply.view.phase==='PLAY'){assert.ok(reply.view.battle.rebukeResult);const savedResult=reply.view.battle.rebukeResult;assert.equal(savedResult.target,view.battle.rebuke.attacker);assert.equal(savedResult.dc,view.battle.rebuke.dc);
    const total=dice.filter(d=>d.sides===10).reduce((sum,d)=>sum+d.result,0);assert.equal(savedResult.damage,savedResult.success?Math.floor(total/2):total);
    const memory=Object.values(after.state.residents.memories).find(row=>row.health.instanceId===savedResult.target);
    const oldMemory=Object.values(before.state.residents.memories).find(row=>row.health.instanceId===savedResult.target);
    assert.ok(memory&&oldMemory);assert.equal(memory.health.hp,Math.max(0,oldMemory.health.hp-savedResult.damage));assert.equal(await page.locator('#rebuke-result').isVisible(),true);}
  }else {assert.deepEqual(added[0].rolls,[]);assert.equal(reply.view.battle?.rebukeResult,undefined);assert.deepEqual(after.state.residents.memories,before.state.residents.memories);}
  assert.equal(await page.getByRole('button',{name:words[locale].castRebuke,exact:true}).count(),0);
  let audio=null;
  if(narration&&accept&&reply.view.phase==='PLAY'){
   const wait=page.waitForResponse(r=>r.url()===origin+'/api/voice/tts'&&r.status()===200);
   await page.locator('[data-voice-action="play"]').tap();const response=await wait,bytes=await response.body();
   assert.equal(bytes.subarray(0,4).toString(),'RIFF');assert.equal(bytes.subarray(8,12).toString(),'WAVE');assert.ok(bytes.length>44);
   await writeFile(join(root,locale+'-result.wav'),bytes,{flag:'wx',mode:0o600});audio={bytes:bytes.length,sha256:sha(bytes)};
  }
  await page.screenshot({path:join(root,locale+'-result.png'),fullPage:true});
  const replay=async()=>{const r=await context.request.post(origin+'/api/campaign',{headers:{Origin:origin,'X-Preview':'1'},data:result.command});assert.equal(r.status(),200);assert.deepEqual(await r.json(),reply);assert.deepEqual(sqlite(file),after);};
  await replay();assert.deepEqual((await receive(page,'RESUME',()=>page.reload())).reply,reply);assert.deepEqual(sqlite(file),after);
  await stopPreview(server);await start();assert.deepEqual((await receive(page,'RESUME',()=>page.reload())).reply,reply);await replay();
  assert.deepEqual(writes,['REACT']);assert.deepEqual(errors,[]);assert.deepEqual(externalRequests,[]);assert.equal(modelCalls,0);
  const evidence={locale,width,height,accept,phase:reply.view.phase,explicitControls:true,oneReact:true,reactionBefore:resource(oldActor,'REACTION'),reactionAfter:resource(actor,'REACTION'),slotsUsedBefore:oldActor.slots[0].used,slotsUsedAfter:actor.slots[0].used,
   decision:added[0].key??added[0].order,rolls:added[0].rolls,result:reply.view.battle?.rebukeResult??null,opaqueHandoff:reply.view.phase==='HANDOFF',sameCookieRestart:true,exactReceiptReplay:true,noReroll:true,audio,sqlite:compact(after)};
  results.push(evidence);await save(locale+'-proof.json',evidence);await context.close();console.log(locale+' '+(accept?'accept':'decline')+' PASS');
 }
 assert.equal(await sourceUnchanged(),true);assert.equal(sha(await readFile(jar)),jarSha);
 await save('proof.json',{status:'PASS',results,sourceUnchanged:true,modelCalls,engine:'WebKit',nic,ephemeralPort:port,audioRequested:Boolean(narration),physicalPhone:false,humanAcceptance:false});
}catch(error){await save('failure.json',{status:'FAIL',current,message:error.message,stack:error.stack,results,modelCalls});console.error(current,error.message);process.exitCode=1;}
finally{await browser?.close();await stopPreview(server);await new Promise(resolve=>model.close(resolve));assert.equal(await sourceUnchanged(),true);}
