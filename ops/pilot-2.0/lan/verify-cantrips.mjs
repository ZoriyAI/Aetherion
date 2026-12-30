// Real browser -> production LAN preview -> packaged Kotlin -> retained fictional SQLite campaigns.
// Both player and model controllers are SCRIPTED. No live-AI, physical-phone or human acceptance claim.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdir,writeFile,readFile,readdir} from 'node:fs/promises';
import {networkInterfaces} from 'node:os';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {BlockList} from 'node:net';
import {clearChecks,unusedPort} from './verify-character-controls.mjs';
import {chooseEndingHeroes,endingWorldResponse} from './verify-ending-world.mjs';
import {modelFixture} from './campaign-fixtures.mjs';
import {startPreview,stopPreview} from './campaign-probe.mjs';
import {speciesBaseSpeed} from '../../../pilot-v2/mobile-shell/src/browser/campaign-species.mjs';
import {words} from '../../../pilot-v2/mobile-shell/src/browser/campaign-words.mjs';

const [distribution,output,nic,checksum] = process.argv.slice(2);
assert.ok(distribution && output && nic && /^[a-f0-9]{64}$/.test(checksum ?? ''),
  'Usage: node verify-cantrips.mjs <distribution directory> <new evidence directory> <private NIC> <server-app JAR SHA256>');
assert.ok(process.env.PLAYWRIGHT_MODULE,'Set PLAYWRIGHT_MODULE to the installed Playwright module');
const home=resolve(distribution),root=resolve(output),launcher=fileURLToPath(new URL('./preview.mjs',import.meta.url));
const addresses=networkInterfaces()[nic]?.filter(row=>row.family==='IPv4' && !row.internal);
assert.equal(addresses?.length,1,'Select one private IPv4 NIC; no wildcard/public listener');
const address=addresses[0].address;
const privateIps=new BlockList();
for(const [network,prefix] of [['10.0.0.0',8],['172.16.0.0',12],['192.168.0.0',16]]) privateIps.addSubnet(network,prefix);
assert.ok(privateIps.check(address),'Only a private IPv4 NIC may host this isolated proof');
await mkdir(root,{mode:0o700}); // Exclusive new directory preserves all previous evidence.
const save=(name,value)=>writeFile(join(root,name),JSON.stringify(value,null,2)+'\n',{mode:0o600,flag:'wx'});
const specs=[{id:'sacred-flame',action:'SACRED_FLAME',basis:'CLERIC',skills:['MEDICINE','RELIGION']},
  {id:'eldritch-blast',action:'ELDRITCH_BLAST',basis:'WARLOCK',skills:['ARCANA','HISTORY'],die:10},
  {id:'poison-spray',action:'POISON_SPRAY',basis:'WIZARD',skills:['ARCANA','HISTORY'],die:12},
  {id:'ray-of-frost',action:'RAY_OF_FROST',basis:'WIZARD',skills:['ARCANA','HISTORY'],die:8,rider:true},
  {id:'shocking-grasp',action:'SHOCKING_GRASP',basis:'WIZARD',skills:['ARCANA','HISTORY'],die:8,rider:true,touch:true}];
const expectedScores={
  CLERIC:{strength:14,dexterity:8,constitution:14,intelligence:10,wisdom:17,charisma:12},
  WARLOCK:{strength:8,dexterity:14,constitution:13,intelligence:13,wisdom:10,charisma:17},
  WIZARD:{strength:8,dexterity:12,constitution:13,intelligence:17,wisdom:15,charisma:10},
};
const results=[],sessions=[],providerErrors=[];
let calls=0,current='startup',localeForModel='RU',server,browser,failProvider;
const providerFailure=new Promise((_,reject)=>{failProvider=reject;});providerFailure.catch(()=>{});
const model=createServer(async(req,res)=>{
  try {
    assert.equal(req.url,'/v1/chat/completions');
    const chunks=[];for await(const chunk of req) chunks.push(chunk);
    const input=JSON.parse(Buffer.concat(chunks).toString('utf8'));calls++;
    const schema=input.response_format.json_schema,context=JSON.parse(input.messages[1].content);
    const response=schema.name==='world_ideas'?endingWorldResponse(input,localeForModel):schema.name==='TACTIC' ? {order:'END_TURN'} : modelFixture(input);
    if(schema.name==='TACTIC') assert.ok(context.battle.legal.includes(response.order));
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(response)}}]}));
  } catch(error) {providerErrors.push(error.message);console.error('SCRIPTED_PROVIDER_ERROR '+error.message);failProvider(error);res.writeHead(500).end();}
});
model.listen(await unusedPort('127.0.0.1'),'127.0.0.1');await once(model,'listening');
const port=await unusedPort(address),origin=`http://${address}:${port}`;
const env={PATH:process.env.PATH,HOME:process.env.HOME,...(process.env.JAVA_HOME?{JAVA_HOME:process.env.JAVA_HOME}:{}),
  AETHERION_CAMPAIGN:'1',AETHERION_PREVIEW_PORT:String(port),AETHERION_AI_PORT:String(model.address().port),
  AETHERION_AI_MODEL:'campaign-http-contract',AETHERION_RECALL:'0'};
const start=async()=>{server=await startPreview(process.execPath,[launcher,home,join(root,'samples'),nic,checksum],env,origin,join(root,'server.log'));};

async function command(session,verb,action) {
  current=session.name+':'+verb;console.log('STEP '+current);
  const [reply]=await Promise.race([providerFailure,Promise.all([session.page.waitForResponse(r=>r.url()===origin+'/api/campaign'
    && (r.request().postDataJSON().verb ?? 'RESUME')===verb),action()])]);
  const body=await Promise.race([providerFailure,reply.json()]);
  assert.equal(reply.status(),200,JSON.stringify(body));assert.equal(body.status,200,JSON.stringify(body));
  await session.page.locator('#stage[aria-busy="false"]').waitFor();
  session.view=body.view;session.gameId=body.gameId;
  if(verb!=='RESUME') session.commands.push({verb,input:reply.request().postDataJSON().input,revision:body.view.revision});
  return body;
}
const button=(session,key)=>session.page.getByRole('button',{name:session.t[key],exact:true});
const choose=(session,key)=>command(session,key==='NPC_STEP'?'NPC_STEP':'BATTLE',()=>button(session,key).click());

async function fresh(spec,locale) {
  const viewport=locale==='RU'?{width:390,height:844}:{width:412,height:915};
  const context=await browser.newContext({viewport,isMobile:true,hasTouch:true});
  const page=await context.newPage();page.setDefaultTimeout(30000);
  const session={spec,locale,viewport,context,page,t:words[locale],name:spec.id+'-'+locale,commands:[],errors:[]};
  page.on('pageerror',error=>session.errors.push(error.message));sessions.push(session);
  await command(session,'RESUME',()=>page.goto(origin+'/'));
  if(locale==='EN') await page.locator('#lang').click();
  localeForModel=locale;current=session.name+':WORLD';
  const {submit}=await chooseEndingHeroes(page,locale,['p1'],[locale==='RU'?'Испытатель':'Tester'],async()=>{},[spec.basis]);
  await command(session,'CREATE',()=>submit.click());
  await command(session,'ACCEPT',()=>button(session,'accept').click());
  return session;
}

async function sheet(session) {
  const {page,spec}=session;
  await page.locator('[name=background]').selectOption(spec.basis==='CLERIC'?'SAGE':'ACOLYTE');
  await clearChecks(page,'classSkills');
  for(const skill of spec.skills) await page.locator(`[name=classSkills][value=${skill}]`).check();
  // The ready Cleric kit wears heavy armor; Thaumaturge casting requires trained armor.
  await page.locator('[name=armor]').selectOption('');
  await page.locator('[name=weapon]').selectOption('');
  await page.locator('[name=defense]').selectOption('STANDARD');
  await page.locator('[name=order]').selectOption(spec.basis==='CLERIC'?'THAUMATURGE':'NONE');
  await clearChecks(page,'spells');
  await page.locator(`[name=spells][value="spell:${spec.id}"]`).check();
  await command(session,'SHEET',()=>button(session,'saveSheet').click());
  for(const [key,value] of Object.entries(expectedScores[spec.basis])) assert.equal(session.view.sheet[key],value,key);
  assert.deepEqual(session.view.selectedSpells,['spell:'+spec.id]);
  await page.locator('[name=words]').fill('DUEL');
  await button(session,'review').click();
  await command(session,'SPEAK',()=>button(session,'confirm').click());
  assert.equal(session.view.activity.kind,'DUEL');
  const speed=page.locator('[name=speed]');
  if(await speed.count())await speed.selectOption('30');
  else assert.notEqual(speciesBaseSpeed(session.view.company.heroes.find(hero=>hero.seat===session.view.seat)),null,'Current species exposes its automatic Speed');
  await command(session,'CONFIRM',()=>button(session,'confirmActivity').click());
  if(session.view.battle.next==='npc') await choose(session,'NPC_STEP');
  assert.equal(session.view.battle.next,'p1');
  assert.ok(session.view.battle.members,'Selected spells must use the shared battle');
  if(spec.touch) {
    // Walk through the normal controls; never alter encounter geometry or the random source.
    for(let step=0;!session.view.battle.legal.some(order=>order.startsWith(spec.action+':'));step++) {
      assert.ok(step<6,'Touch target must be reachable within ordinary movement');
      assert.ok(session.view.battle.legal.includes('APPROACH'),'Touch is unavailable outside legal reach');
      await choose(session,'APPROACH');
    }
    assert.ok(session.view.battle.distance<=5,'Shocking Grasp requires touch reach');
  }
}

async function snapshot(session,suffix) {
  const {page,name,viewport}=session;
  const layout=await page.evaluate(()=>({innerWidth,scrollWidth:document.documentElement.scrollWidth}));
  assert.equal(layout.innerWidth,viewport.width);assert.ok(layout.scrollWidth<=viewport.width+1);
  await page.screenshot({path:join(root,name+'-'+suffix+'.png'),fullPage:true});
  const text=await page.locator('#campaign-sheet').innerText();
  await writeFile(join(root,name+'-'+suffix+'.txt'),text,{mode:0o600,flag:'wx'});
  return {layout,text,labels:await page.locator('#campaign-sheet strong').allTextContents()};
}

function resultRules(session,before) {
  const {spec,view}=session,battle=view.battle;
  assert.equal(view.revision,before.revision+1);
  assert.deepEqual(view.runtime.slots,before.runtime.slots,'Cantrips never spend spell slots');
  assert.equal(battle.canAct,false,'Casting spends the action');
  assert.ok(!battle.legal.some(order=>order.startsWith(spec.action+':')));
  assert.ok(battle.dice.every(face=>Number.isInteger(face)&&face>=1));
  if(spec.action==='SACRED_FLAME') return sacredRules(session);
  assert.equal(typeof battle.hit,'boolean');assert.equal(battle.spellSave,undefined);
  assert.ok(battle.dice.length>=1 && battle.dice[0]<=20);
  assert.ok(Number.isInteger(battle.damage)&&battle.damage>=0&&battle.damage<=spec.die*2);
  assert.equal(battle.hit,battle.damage>0);
  if(spec.rider) {
    if(battle.hit && !battle.ended) {
      assert.deepEqual(battle.spellRiders,[{source:'p1',target:'resident:opening',spell:'spell:'+spec.id}]);
    } else assert.equal(battle.spellRiders,undefined,'A miss or ended battle exposes no active effect');
  }
}

function sacredRules({view}) {
  const battle=view.battle,save=battle.spellSave;
  assert.ok(save);assert.equal(save.ability,'DEX');assert.equal(save.automaticFailure,false);
  assert.ok(battle.members.some(member=>member.id===save.target));
  assert.equal(save.dc,8+view.stats.proficiency+Math.floor((expectedScores.CLERIC.wisdom-10)/2));
  assert.equal(battle.hit,null);assert.ok(battle.dice[0]<=20);
  assert.equal(save.success,battle.dice[0]>=save.dc,'Reviewed Commoner has DEX save modifier 0');
  assert.equal(battle.dice.length,save.success?1:2);
  assert.equal(battle.damage,save.success?0:battle.dice[1]);
  if(!save.success) assert.ok(battle.damage>=1&&battle.damage<=8);
}

async function cast(session) {
  const {page,spec,t}=session,before=structuredClone(session.view);
  const orders=before.battle.legal.filter(order=>order.startsWith(spec.action+':'));
  assert.equal(orders.length,1);
  const target=before.battle.members.find(member=>member.id===orders[0].slice(spec.action.length+1));
  const control=page.locator('[data-spell='+spec.action+']');
  assert.equal(await control.count(),1);assert.ok((await control.textContent()).includes(t.target+': '+target.name));
  await control.scrollIntoViewIfNeeded();
  assert.ok(await control.evaluate(node=>{const r=node.getBoundingClientRect();return r.height>=48
    &&node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}));
  await snapshot(session,'choice');const callsBefore=calls;
  const reply=await command(session,'BATTLE',()=>control.click());
  resultRules(session,before);assert.equal(calls,callsBefore,'Explicit casting needs no model judgement');
  await save(session.name+'-result.json',reply);session.result=structuredClone(reply);
  let visibleRider=false;
  if(session.view.battle.spellRiders?.length) {
    const summary=page.getByText(t.spellRiders,{exact:true});await summary.click();
    const detail=summary.locator('..');
    assert.ok((await detail.innerText()).includes(t[spec.action+'Rider']));
    assert.ok((await detail.innerText()).includes(target.name));
    visibleRider=true;
  }
  const shown=await snapshot(session,'result');assert.ok(shown.labels.includes(t.damage));
  if(spec.action==='SACRED_FLAME') assert.ok(shown.labels.includes(t.spellSave));
  const resumed=await command(session,'RESUME',()=>page.reload());
  assert.deepEqual(resumed,reply,'Reload must preserve the exact result without rerolling');
  assert.equal(calls,callsBefore);await snapshot(session,'reload');assert.deepEqual(session.errors,[]);
  results.push({name:session.name,locale:session.locale,spell:spec.id,viewport:session.viewport,
    commands:session.commands,result:battleSummary(session.view.battle),reload:true,slotsUnchanged:true,...(spec.rider?{visibleRider,riderObservation:!session.view.battle.hit?'miss':session.view.battle.ended?'battle-ended':'active'}:{}),errors:session.errors});
}
function battleSummary(battle) {return {hit:battle.hit,damage:battle.damage,dice:battle.dice,spellSave:battle.spellSave??null,...(battle.spellRiders?{spellRiders:battle.spellRiders}:{})};}

async function artifactIdentity() {
  const paths=['bin/server-app',...(await readdir(join(home,'lib'))).filter(name=>name.endsWith('.jar')).map(name=>'lib/'+name)];
  const files=[];for(const path of paths) files.push({path,sha256:createHash('sha256').update(await readFile(join(home,path))).digest('hex')});
  assert.equal(files.find(file=>/^lib\/server-app-[^/]+\.jar$/.test(file.path))?.sha256,checksum,'Trusted server-app JAR must match');
  const client=fileURLToPath(new URL('../../../pilot-v2/mobile-shell/src/browser/',import.meta.url));
  const sourceFiles=[];
  for(const name of (await readdir(client)).filter(name=>name.startsWith('campaign'))) {
    sourceFiles.push({name,sha256:createHash('sha256').update(await readFile(join(client,name))).digest('hex')});
  }
  return {serverJarSha256:checksum,files,sourceFiles};
}

try {
  const artifacts=await artifactIdentity();await save('artifacts.json',artifacts);await start();
  await save('health.json',await(await fetch(origin+'/health')).json());
  const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE);
  browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||'/usr/bin/google-chrome',
    args:['--no-sandbox','--no-proxy-server']});
  for(const spec of specs) for(const locale of ['RU','EN']) {
    const session=await fresh(spec,locale);await sheet(session);await cast(session);
    console.log('PASS '+session.name+' '+JSON.stringify(battleSummary(session.view.battle)));
    session.storageState=await session.context.storageState();await session.context.close();
  }
  await stopPreview(server);await start();
  for(const session of sessions) {
    session.context=await browser.newContext({viewport:session.viewport,isMobile:true,hasTouch:true,storageState:session.storageState});
    session.page=await session.context.newPage();session.page.setDefaultTimeout(30000);
    session.page.on('pageerror',error=>session.errors.push(error.message));
    const resumed=await command(session,'RESUME',()=>session.page.goto(origin+'/'));
    assert.deepEqual(resumed,session.result,'Fresh server must replay the persisted result');
    await save(session.name+'-restart.json',resumed);await snapshot(session,'restart');
    assert.deepEqual(session.errors,[]);await session.context.close();
  }
  assert.deepEqual(providerErrors,[]);
  assert.deepEqual(await artifactIdentity(),artifacts,'Distribution and browser sources must remain unchanged during proof');
  await save('result.json',{status:'PASS',boundary:'Production browser + real HTTP/JVM/SQLite; SCRIPTED player and provider',
    cases:results,modelCalls:calls,serverRestart:true,riderCasesVisible:results.filter(result=>result.visibleRider).length,physicalPhone:false,liveAi:false,humanAcceptance:false});
} catch(error) {
  const page=sessions.at(-1)?.page;
  await save('failure.json',{current,error:error.message,stack:error.stack,completed:results,providerErrors,lastView:sessions.at(-1)?.view});
  if(page && !page.isClosed()) {
    await writeFile(join(root,'failure-page.html'),await page.content(),{mode:0o600,flag:'wx'});
    await page.screenshot({path:join(root,'failure-page.png'),fullPage:true,timeout:10000}).catch(failure=>console.error('DIAGNOSTIC_SCREENSHOT '+failure.message));
  }
  console.error(current,error);process.exitCode=1;
} finally {await browser?.close();await stopPreview(server);await new Promise(resolve=>model.close(resolve));}
