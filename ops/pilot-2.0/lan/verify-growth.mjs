// Real Chrome -> isolated LAN HTTP -> packaged JVM -> SQLite, ADR-0081.
// Players and provider are SCRIPTED. No live-AI, physical-phone or human acceptance claim.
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
import {manualRoster,createWorldButton,clearChecks,unusedPort} from './verify-character-controls.mjs';
import {modelFixture} from './campaign-fixtures.mjs';
import {startPreview,stopPreview} from './campaign-probe.mjs';
import {words} from '../../../pilot-v2/mobile-shell/src/browser/campaign-words.mjs';

// Payload-free observations only: no URLs, module names, headers, input, identity or error text.
export function observeGrowthNetwork(page, origin, clock = Date.now) {
  let trace = null, sequence = 0;
  const requests = new WeakMap();
  const record = (event, fields = {}) => {
    if (trace) trace.events.push({event,ms:clock()-trace.startedAt,...fields});
  };
  const classify = request => {
    let url;try { url = new URL(request.url()); } catch { return null; }
    const resource = url.pathname === '/api/campaign' ? 'CAMPAIGN'
      : url.pathname.startsWith('/client/') && url.pathname.endsWith('.mjs') ? 'CLIENT_MODULE'
      : request.resourceType() === 'document' ? 'DOCUMENT' : null;
    if (!resource) return null;
    return {resource,sameOrigin:url.origin === origin,exactTarget:request.url() === origin+'/api/campaign'};
  };
  page.on('request', request => {
    const target = classify(request);if (!target || !trace) return;
    const value = {id:++sequence,...target};requests.set(request,{trace,value});record('REQUEST',value);
  });
  page.on('response', response => {
    const entry = requests.get(response.request());if (!entry || entry.trace !== trace) return;
    const serverDate = Date.parse(response.headers().date ?? '');
    record('RESPONSE',{...entry.value,status:response.status(),
      serverClockDeltaMs:Number.isFinite(serverDate) ? serverDate-clock() : null});
  });
  page.on('requestfinished', request => {
    const entry = requests.get(request);if (!entry || entry.trace !== trace) return;
    const timing = request.timing();
    record('FINISHED',{...entry.value,responseStartMs:timing.responseStart,responseEndMs:timing.responseEnd});
  });
  page.on('requestfailed', request => {
    const entry = requests.get(request);if (!entry || entry.trace !== trace) return;
    const error = request.failure()?.errorText;
    const code = error === 'net::ERR_NETWORK_CHANGED' ? 'NETWORK_CHANGED'
      : error === 'net::ERR_ABORTED' ? 'ABORTED' : 'OTHER';
    record('FAILED',{...entry.value,code});
  });
  return {
    begin(verb, mode) {
      trace = {verb,mode,startedAt:clock(),phase:'LISTENER_INSTALLED',events:[]};
    },
    phase(value) { trace.phase = value;record('PHASE',{phase:value}); },
    snapshot() {
      const campaign = trace.events.filter(event => event.resource === 'CAMPAIGN' && event.exactTarget);
      const requested = campaign.some(event => event.event === 'REQUEST');
      const responded = campaign.some(event => event.event === 'RESPONSE');
      const moduleFailed = trace.events.some(event => event.resource === 'CLIENT_MODULE' && event.event === 'FAILED');
      const signal = !requested ? moduleFailed ? 'CLIENT_MODULE_FAILED_BEFORE_CAMPAIGN' : 'CAMPAIGN_REQUEST_NOT_OBSERVED'
        : campaign.some(event => event.event === 'FAILED') ? 'CAMPAIGN_REQUEST_FAILED'
        : !responded ? 'CAMPAIGN_RESPONSE_NOT_OBSERVED'
        : trace.phase === 'WAIT_UI' ? 'UI_READY_NOT_OBSERVED' : 'CAMPAIGN_RESPONSE_OBSERVED';
      return structuredClone({...trace,elapsedMs:clock()-trace.startedAt,signal});
    },
  };
}

async function main() {
const [distribution,output,nic,checksum]=process.argv.slice(2);
assert.ok(distribution&&output&&nic&&/^[a-f0-9]{64}$/.test(checksum??''),
  'Usage: node verify-growth.mjs <distribution> <NEW evidence directory> <private NIC> <JAR SHA256>');
assert.ok(process.env.PLAYWRIGHT_MODULE,'Set PLAYWRIGHT_MODULE');
const home=resolve(distribution),root=resolve(output),launcher=fileURLToPath(new URL('./preview.mjs',import.meta.url));
const addresses=networkInterfaces()[nic]?.filter(row=>row.family==='IPv4'&&!row.internal);
assert.equal(addresses?.length,1,'Select exactly one private IPv4 NIC');
const address=addresses[0].address,privateIps=new BlockList();
for(const [network,prefix] of [['10.0.0.0',8],['172.16.0.0',12],['192.168.0.0',16]]) privateIps.addSubnet(network,prefix);
assert.ok(privateIps.check(address),'Private NIC required');
await mkdir(root,{mode:0o700});
const save=(name,value)=>writeFile(join(root,name),JSON.stringify(value,null,2)+'\n',{mode:0o600,flag:'wx'});
const sessions=[],results=[],providerErrors=[],modelCalls=[],table=[];
const heroes={
  p1:{basis:'FIGHTER',die:10,scores:{strength:17,dexterity:14,constitution:14,intelligence:8,wisdom:10,charisma:12},
    skills:['PERCEPTION','SURVIVAL'],background:'SOLDIER'},
  p2:{basis:'WIZARD',die:6,scores:{strength:8,dexterity:12,constitution:13,intelligence:17,wisdom:15,charisma:10},
    skills:['INVESTIGATION','MEDICINE'],background:'SAGE'},
};
const stories={
  RU:{names:['Ива, воин','Борен, волшебник'],place:'Пристань семи ветров',
    premise:'Два вымышленных героя сохраняют свободный путь через море.',
    line:'Мы договариваемся со смотрителем и оставляем маяк открытым для всех лодок.',
    reply:'Смотритель передал лодочникам запасной ключ.',change:'Отныне каждая лодка может укрыться у открытого маяка.'},
  EN:{names:['Iva the fighter','Boren the wizard'],place:'Seven Winds Pier',
    premise:'Two fictional heroes preserve a free route across the sea.',
    line:'We agree with the keeper to leave the lighthouse open to every boat.',
    reply:'The keeper gave the boat crews a spare key.',change:'Every boat can now find shelter at the open lighthouse.'},
};
let server,browser,current='startup',language='RU',spoken=false,tableWritten=false;
const model=createServer(async(req,res)=>{
  try {
    assert.equal(req.url,'/v1/chat/completions');
    const chunks=[];for await(const chunk of req) chunks.push(chunk);
    const input=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const schema=input.response_format.json_schema,context=JSON.parse(input.messages[1].content),story=stories[language];
    const call={locale:language,role:schema.name,contextKeys:Object.keys(context).sort()};modelCalls.push(call);
    let response;
    if(schema.name==='ADVANCEMENT') {
      assert.equal(spoken,true,'No advancement assessment before a committed SPEAK');
      assert.deepEqual(Object.keys(schema.schema.properties),['event']);
      assert.deepEqual(context.events,[{id:1,reply:story.reply,development:story.change}],
        'The only admissible event is the actual committed public consequence');
      assert.ok(JSON.stringify(context).includes(story.change),'Assessment must receive the real public consequence');
      assert.ok(!JSON.stringify(context).includes('classSkills'),'No private sheet in advancement context');
      response={event:1};call.context=context;
    } else if(schema.name==='CHECK') {
      // The same no-check response as CampaignRuntimeFixture; a peaceful SCENE stays free play.
      response={skill:'NONE',ability:'',dc:'',onSuccess:'',onFailure:''};
    } else if(schema.name==='ACTIVITY') response={kind:'NONE',reply:''};
    else {
      response=modelFixture(input);
      if(response.place) response.place=story.place;
      if(schema.name==='GM') {
        assert.equal(context.current.kind,'FREE');assert.equal(context.current.words,story.line);
        response={kind:'SCENE',reply:story.reply,development:story.change};
      }
    }
    call.response=response;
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
const control=(s,name)=>s.page.locator(`[data-action="${name}"]`);
const click=(s,verb,key)=>command(s,verb,()=>button(s,key).click());
async function command(s,verb,action) {
  current=s.name+':'+verb;
  s.trace.begin(verb,s.recoveryMode??'ACTION');
  try {
    const waiting=s.page.waitForResponse(r=>r.url()===origin+'/api/campaign'&&(r.request().postDataJSON().verb??'RESUME')===verb);
    // Attach both rejection handlers immediately; never retry a missing response.
    const [,response]=await Promise.all([action(),waiting]);
    s.trace.phase('RESPONSE_HEADERS');const body=await response.json();s.trace.phase('RESPONSE_JSON');
    assert.equal(response.status(),200,JSON.stringify(body));assert.equal(body.status,200,JSON.stringify(body));
    assert.equal(response.headers()['cache-control'],'no-store');
    s.trace.phase('WAIT_UI');await s.page.locator('#stage[aria-busy="false"]').waitFor();s.trace.phase('UI_READY');
    s.reply=body;s.view=body.view;s.gameId=body.gameId;s.lastCommand=response.request().postDataJSON();
    if(verb!=='RESUME') s.commands.push({verb,input:s.lastCommand.input,revision:s.view.revision,seat:s.view.seat});
    return body;
  } finally { s.diagnostics.push({...s.trace.snapshot(),recoveryReadyMs:s.recoveryReadyMs??null});s.recoveryReadyMs=null; }
}
async function api(s,payload,status=200) {
  const response=await s.page.request.post(origin+'/api/campaign',{headers:{Origin:origin,'X-Preview':'1'},data:payload});
  const body=await response.json();assert.equal(response.status(),status,JSON.stringify(body));assert.equal(body.status,status);return body;
}
async function snapshot(s,label) {
  const layout=await s.page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,
    stageOverflow:document.getElementById('campaign-sheet').scrollWidth>document.getElementById('campaign-sheet').clientWidth}));
  assert.equal(layout.width,s.viewport.width);assert.ok(layout.scrollWidth<=layout.width+1);assert.equal(layout.stageOverflow,false);
  const filename=s.name+'-'+label;
  await s.page.screenshot({path:join(root,filename+'.png'),fullPage:true});
  await save(filename+'.json',{view:s.view,layout,text:await s.page.locator('#stage').innerText()});
  s.screenshots.push(filename+'.png');
  table.push({locale:s.locale,viewport:`${s.viewport.width}×${s.viewport.height}`,step:label,seat:s.view.seat,
    revision:s.view.revision,level:s.view.growth?.level??null,mode:s.view.growth?.mode??null,
    die:s.view.growth?.die??null,face:s.view.growth?.face??null,gain:s.view.growth?.gain??null,
    hp:s.view.runtime?.currentHp??null,maxHp:s.view.runtime?.maxHp??null,modelCalls:modelCalls.length,png:filename+'.png'});
}
async function reload(s,label,restart=false) {
  const before=structuredClone(s.reply),stored=sqliteReadback(),count=modelCalls.length;
  const started=Date.now();
  if(restart) {await stopPreview(server);await start();s.restarts++;}
  s.recoveryMode=restart?'RESTART':'RELOAD';
  s.recoveryReadyMs=Date.now()-started;
  try { assert.deepEqual(await command(s,'RESUME',()=>s.page.reload()),before,'Exact projection survives reload/restart'); }
  finally { s.recoveryMode=null; }
  assert.equal(modelCalls.length,count,'Recovery never invokes the model');assert.deepEqual(sqliteReadback(),stored);
  await snapshot(s,label);
}
async function pass(s,next) {
  const count=modelCalls.length;
  await s.page.locator('[name=next]').selectOption(next);await click(s,'PASS','pass');
  assert.equal(s.view.phase,'HANDOFF');assert.equal(s.view.seat,next);
  assert.deepEqual(Object.keys(s.view).sort(),['phase','revision','seat']);
  assert.equal(await s.page.locator('#stage input,#stage textarea,#stage select,#growth-record').count(),0);
  assert.equal(await s.page.locator('#campaign-actions button').count(),1);
  const rendered=await s.page.locator('#stage').innerText();
  for(const value of [...stories[s.locale].names,stories[s.locale].change,stories[s.locale].place]) assert.ok(!rendered.includes(value));
  await reload(s,'handoff-'+s.view.revision);
  assert.equal(await s.page.evaluate(()=>JSON.parse(sessionStorage.getItem('p2campaignOperation')??'null')),null);
  await click(s,'REVEAL','reveal');assert.equal(s.view.seat,next);s.handoffs++;
  assert.equal(modelCalls.length,count,'Phone handoff never invokes the model');
}
async function sheet(s,seat) {
  const spec=heroes[seat];assert.equal(s.view.seat,seat);assert.equal(s.view.growth,undefined);
  await s.page.locator('[name=background]').selectOption(spec.background);
  if(seat==='p1') await s.page.locator('[name=abilityBonussecondary]').selectOption('constitution');
  else await s.page.locator('[name=abilityBonussecondary]').selectOption('wisdom');
  await clearChecks(s.page,'classSkills');
  for(const skill of spec.skills) await s.page.locator(`[name=classSkills][value=${skill}]`).check();
  await s.page.locator('[name=defense]').selectOption('STANDARD');await s.page.locator('[name=order]').selectOption('NONE');
  await clearChecks(s.page,'spells');
  if(seat==='p2') await s.page.locator('[name=spells][value="spell:fire-bolt"]').check();
  const count=modelCalls.length;await click(s,'SHEET','saveSheet');assert.equal(modelCalls.length,count);
  assert.equal(s.view.growth.level,1);assert.equal(s.view.growth.die,spec.die);
  for(const [key,value] of Object.entries(spec.scores)) assert.equal(s.view.sheet[key],value,key);
  s.initial[seat]=structuredClone(s.view);await snapshot(s,'level1-'+seat);
}
async function fresh(locale) {
  language=locale;spoken=false;
  const viewport=locale==='RU'?{width:390,height:844}:{width:412,height:915};
  const context=await browser.newContext({viewport,isMobile:true,hasTouch:true}),page=await context.newPage();page.setDefaultTimeout(30000);
  const s={name:'growth-'+locale,locale,viewport,context,page,t:words[locale],commands:[],errors:[],handoffs:0,restarts:0,
    initial:{},earned:{},screenshots:[],outcomes:[],diagnostics:[],trace:observeGrowthNetwork(page,origin),callsStart:modelCalls.length};sessions.push(s);
  page.on('pageerror',error=>s.errors.push(error.message));
  s.recoveryMode='NAVIGATE';await command(s,'RESUME',()=>page.goto(origin+'/'));s.recoveryMode=null;if(locale==='EN') await page.locator('#lang').click();
  await page.locator('[name=premise]').fill(stories[locale].premise);
  await manualRoster(page,locale,Object.entries(heroes).map(([seat,spec])=>({seat,basis:spec.basis,
    character:stories[locale].names[Number(seat.slice(1))-1]})));
  await command(s,'CREATE',()=>createWorldButton(page,locale).click());await click(s,'ACCEPT','accept');
  await sheet(s,'p1');await pass(s,'p2');await sheet(s,'p2');await pass(s,'p1');
  assert.deepEqual(s.view.sheet,s.initial.p1.sheet,'Returning to fighter never opens wizard sheet');
  return s;
}
async function growthMode(s,mode,level) {
  const g=s.view.growth;assert.equal(g.mode,mode);assert.equal(g.level,level);assert.equal(g.die,heroes[s.view.seat].die);
  assert.equal(g.fixedGain,Math.max(1,g.die/2+1+g.modifier));
  assert.equal(await s.page.locator('#growth-record').getAttribute('data-mode'),mode);
  assert.ok((await s.page.locator('#growth-hero').innerText()).includes(stories[s.locale].names[Number(s.view.seat.slice(1))-1]));
  const actions={REVIEW:['growth-review'],CHOOSE:['growth-fixed','growth-roll']}[mode]??[];
  for(const name of ['growth-review','growth-fixed','growth-roll']) {
    const action=control(s,name);assert.equal(await action.count(),actions.includes(name)?1:0);
    if(actions.includes(name)) {
      assert.equal(await action.isVisible(),true);const box=await action.boundingBox();
      assert.ok(box&&box.width>=44&&box.height>=44,'Touch target: '+name);
    }
  }
  if(mode==='CHOOSE'||mode==='EARNED') {
    assert.ok(g.evidence.includes(stories[s.locale].change),'Existing public consequence remains the reason');
    assert.ok((await s.page.locator('#growth-evidence').innerText()).includes(stories[s.locale].change));
  }
}
async function assess(s) {
  const before=structuredClone(s.view),count=modelCalls.length;
  await s.page.locator('[name=words]').fill(stories[s.locale].line);await button(s,'review').click();
  await click(s,'SPEAK','confirm');spoken=true;
  assert.equal(s.view.phase,'PLAY');assert.equal(s.view.pending,null);assert.equal(s.view.activity,null);assert.equal(s.view.battle,null);
  assert.equal(s.view.recent.length,1);assert.equal(s.view.recent[0].gm.development,stories[s.locale].change);
  assert.deepEqual(s.view.runtime,before.runtime,'Peaceful consequence spends no personal resource');
  assert.deepEqual(modelCalls.slice(count).map(call=>call.role),['ACTIVITY','GM']);
  await growthMode(s,'REVIEW',1);await snapshot(s,'public-consequence');
  const baseline=structuredClone(s.view),calls=modelCalls.length;
  await command(s,'GROWTH',()=>control(s,'growth-review').click());
  assert.deepEqual(s.lastCommand.input,{decision:'REVIEW'});await growthMode(s,'CHOOSE',1);
  assert.deepEqual(s.view.runtime,baseline.runtime);assert.deepEqual(s.view.sheet,baseline.sheet);
  assert.equal(s.view.minute,baseline.minute,'Assessment does not advance world time');
  assert.deepEqual(s.view.recent,baseline.recent,'Assessment refers to history, never appends invented consequence');
  assert.deepEqual(modelCalls.slice(calls).map(call=>call.role),['ADVANCEMENT']);
  const response=structuredClone(s.reply),stored=sqliteReadback();
  assert.deepEqual(await api(s,s.lastCommand),response,'Assessment exact retry is a receipt');
  assert.equal(modelCalls.length,calls+1);assert.deepEqual(sqliteReadback(),stored);
  await snapshot(s,'reviewed');await reload(s,'reviewed-reload');
  s.choiceBaseline=structuredClone(s.view);
}
async function earn(s,decision) {
  const seat=s.view.seat,before=structuredClone(s.view),g=before.growth,count=modelCalls.length;
  await growthMode(s,'CHOOSE',1);
  await command(s,'GROWTH',()=>control(s,'growth-'+decision.toLowerCase()).click());
  assert.deepEqual(s.lastCommand.input,{decision});await growthMode(s,'EARNED',2);
  const after=s.view,gain=after.growth.gain,face=after.growth.face;
  if(decision==='FIXED') {assert.equal(face,null);assert.equal(gain,g.fixedGain);}
  else {assert.ok(Number.isInteger(face)&&face>=1&&face<=g.die);assert.equal(gain,Math.max(1,face+g.modifier));}
  assert.equal(after.runtime.maxHp,before.runtime.maxHp+gain);assert.equal(after.runtime.currentHp,before.runtime.currentHp+gain);
  assert.equal(after.stats.hp,after.runtime.maxHp);assert.equal(after.runtime.availableHitDice.length,before.runtime.availableHitDice.length+1);
  assert.deepEqual(after.runtime.availableHitDice,[...before.runtime.availableHitDice,g.die]);
  const expectedRuntime=structuredClone(before.runtime);
  expectedRuntime.maxHp+=gain;expectedRuntime.currentHp+=gain;expectedRuntime.availableHitDice.push(g.die);
  expectedRuntime.slots=expectedRuntime.slots.map(slot=>({...slot,maximum:seat==='p2'&&slot.circle===1?3:slot.maximum}));
  if(seat==='p1') expectedRuntime.resources.push({pool:'ACTION_SURGE',left:1,maximum:1});
  assert.deepEqual(after.runtime,expectedRuntime,'Only level-derived HP, Hit Die, slot maximum and newly earned fighter Action Surge may change');
  if(seat==='p2') {assert.equal(after.runtime.slots.find(slot=>slot.circle===1).maximum,3);assert.deepEqual(after.selectedSpells,['spell:fire-bolt']);}
  assert.deepEqual(after.sheet,before.sheet);assert.deepEqual(after.recent,before.recent);
  assert.equal(after.minute,before.minute,'A personal level decision does not advance world time');
  assert.equal(after.purseCp,before.purseCp);assert.deepEqual(after.pack,before.pack);
  const response=structuredClone(s.reply),payload=structuredClone(s.lastCommand),stored=sqliteReadback();
  assert.deepEqual(await api(s,payload),response,'Exact level choice retry never rolls or levels twice');
  current=s.name+':stale-level-choice-'+seat;
  await api(s,{...payload,operation:randomBytes(16).toString('hex')},409);
  current=s.name+':current-revision-earned-choice-'+seat;
  await api(s,{...payload,operation:randomBytes(16).toString('hex'),expected:after.revision},400);
  assert.equal(modelCalls.length,count,'Level choice, retry and rejection never invoke a model');assert.deepEqual(sqliteReadback(),stored);
  await snapshot(s,'earned-'+seat+'-'+decision.toLowerCase());
  await reload(s,'earned-'+seat+'-reload');await reload(s,'earned-'+seat+'-restart',true);
  s.earned[seat]=structuredClone(s.view);
  s.outcomes.push({seat,basis:heroes[seat].basis,decision,die:g.die,modifier:g.modifier,face,gain,
    before:before.runtime,after:s.view.runtime,exactRetry:true,staleRejected:409,earnedChoiceRejected:400,reload:true,restart:true});
}
async function play(s) {
  await assess(s);await earn(s,s.locale==='RU'?'FIXED':'ROLL');
  const calls=modelCalls.length;await pass(s,'p2');
  await growthMode(s,'CHOOSE',1);assert.deepEqual(s.view.sheet,s.initial.p2.sheet);assert.deepEqual(s.view.runtime,s.initial.p2.runtime);
  assert.equal(s.view.growth.face,null);assert.equal(s.view.growth.gain,null);
  assert.notDeepEqual(s.view.sheet,s.earned.p1.sheet,'Wizard receives own distinct sheet');
  await snapshot(s,'own-wizard-choice');await reload(s,'own-wizard-choice-reload');
  await earn(s,s.locale==='RU'?'ROLL':'FIXED');await pass(s,'p1');
  await growthMode(s,'EARNED',2);assert.deepEqual(s.view.sheet,s.earned.p1.sheet);assert.deepEqual(s.view.runtime,s.earned.p1.runtime);
  assert.deepEqual(s.view.growth,s.earned.p1.growth,'Returning preserves only fighter personal result');
  assert.equal(modelCalls.length,calls,'Other hero choice, handoff and restart need no further assessment');
  await snapshot(s,'returned-fighter');assert.deepEqual(s.errors,[]);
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
  out.append(dict(file=str(path.relative_to(Path(sys.argv[1]))),events=rows,payloads=[json.loads(row[0]) for row in payload],payloadSha256=hashlib.sha256(json.dumps(payload).encode()).hexdigest()))
print(json.dumps(out))`;
  return JSON.parse(execFileSync('python3',['-B','-c',program,join(root,'samples')],{encoding:'utf8'}));
}
async function artifactIdentity() {
  const jar=(await readdir(join(home,'lib'))).find(name=>/^server-app-[^/]+\.jar$/.test(name));assert.ok(jar);
  const hash=createHash('sha256').update(await readFile(join(home,'lib',jar))).digest('hex');assert.equal(hash,checksum);
  return {distribution:home,serverJar:jar,serverJarSha256:hash};
}
async function evidenceTable() {
  if(tableWritten) return;
  await save('table.json',table);
  const columns=['locale','viewport','step','seat','revision','level','mode','die','face','gain','hp','maxHp','modelCalls','png'];
  await writeFile(join(root,'table.md'),'| '+columns.join(' | ')+' |\n| '+columns.map(()=>'---').join(' | ')+' |\n'
    +table.map(row=>'| '+columns.map(key=>row[key]??'—').join(' | ')+' |').join('\n')+'\n',{mode:0o600,flag:'wx'});
  tableWritten=true;
}
try {
  const artifacts=await artifactIdentity();await save('artifacts.json',artifacts);await start();
  const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE);
  browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--no-proxy-server']});
  for(const locale of ['RU','EN']) {
    const s=await fresh(locale);await play(s);
    const calls=modelCalls.slice(s.callsStart);assert.equal(calls.filter(call=>call.role==='ADVANCEMENT').length,1);assert.equal(s.restarts,2);
    const result={locale,viewport:s.viewport,seats:2,gameId:s.gameId,commands:s.commands,handoffs:s.handoffs,restarts:s.restarts,
      outcomes:s.outcomes,screenshots:s.screenshots,modelCalls:calls.length,errors:s.errors};
    results.push(result);await save(s.name+'-result.json',result);await s.context.close();console.log('PASS '+s.name);
  }
  assert.deepEqual(providerErrors,[]);assert.deepEqual(await artifactIdentity(),artifacts);
  const stored=sqliteReadback();assert.equal(stored.length,2);
  for(const game of stored) {assert.equal(game.events.filter(event=>event[3]==='GROWTH').length,3);assert.equal(game.events.filter(event=>event[3]==='SPEAK').length,1);}
  await save('command-diagnostics.json',sessions.map(s=>({locale:s.locale,commands:s.diagnostics})));
  await save('sqlite-final.json',stored);await save('model-calls.json',modelCalls);await evidenceTable();
  await save('result.json',{status:'PASS',boundary:'Real Chrome LAN HTTP packaged JVM SQLite; SCRIPTED players and provider',
    results,modelCalls:modelCalls.length,opaqueHandoff:true,individualChoices:true,duplicateChoiceReceipt:true,staleChoiceRejected:409,earnedChoiceRejected:400,
    fixedAndRollBothClasses:true,resourcePreservation:true,previouslySpentWizardSlot:false,
    liveAi:false,physicalPhone:false,humanAcceptance:false});
} catch(error) {
  const s=sessions.at(-1);
  if(s&&!s.page.isClosed()) await s.page.screenshot({path:join(root,s.name+'-failure.png'),fullPage:true}).catch(failure=>providerErrors.push('Failure screenshot: '+failure.message));
  await save('failure.json',{current,error:error.message,stack:error.stack,completed:results,providerErrors,pageErrors:s?.errors,lastView:s?.view});
  await save('command-diagnostics.json',sessions.map(s=>({locale:s.locale,commands:s.diagnostics})));
  await save('model-calls-failure.json',modelCalls);await evidenceTable();
  console.error(current,error);process.exitCode=1;
} finally {await browser?.close();await stopPreview(server);await new Promise(resolve=>model.close(resolve));}

}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
