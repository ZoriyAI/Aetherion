// ADR-0119: WebKit -> isolated private NIC HTTP -> packaged JVM -> SQLite.
// SCRIPTED players/provider only. No live-model, physical-device or human acceptance claim.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdir,writeFile,readFile,readdir} from 'node:fs/promises';
import {networkInterfaces} from 'node:os';
import {BlockList} from 'node:net';
import {join,resolve,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomBytes} from 'node:crypto';
import {unusedPort} from './verify-character-controls.mjs';
import {modelFixture} from './campaign-fixtures.mjs';
import {startPreview,stopPreview} from './campaign-probe.mjs';
import {words} from '../../../pilot-v2/mobile-shell/src/browser/campaign-words.mjs';
import {styleWords} from '../../../pilot-v2/mobile-shell/src/browser/campaign-style-words.mjs';

assert.equal(process.argv.length,6,'Usage: verify-fighting-styles.mjs DIST NEW_OUTPUT PRIVATE_NIC JAR_SHA');
const [home,root]=process.argv.slice(2,4).map(value=>resolve(value)),[nic,checksum]=process.argv.slice(4);
assert.match(checksum,/^[a-f0-9]{64}$/);assert.ok(process.env.PLAYWRIGHT_MODULE);assert.ok(process.env.PLAYWRIGHT_EXECUTABLE_PATH);
const isInside=(parent,path)=>{const value=relative(parent,path);return !value||(!value.startsWith('..')&&!value.startsWith('/'));};
assert.ok(!isInside(home,root)&&!isInside(root,home),'Independent output required');
const addresses=networkInterfaces()[nic]?.filter(row=>row.family==='IPv4'&&!row.internal);assert.equal(addresses?.length,1);
const address=addresses[0].address,privateIps=new BlockList();
for(const [network,prefix] of [['10.0.0.0',8],['172.16.0.0',12],['192.168.0.0',16]])privateIps.addSubnet(network,prefix);
assert.ok(privateIps.check(address),'Private verification interface required');
await mkdir(root,{mode:0o700});
const save=(name,data)=>writeFile(join(root,name),JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600});
const sourceBrowser=fileURLToPath(new URL('../../../pilot-v2/mobile-shell/src/browser/',import.meta.url));
async function browserIdentity(){const out={};for(const name of (await readdir(sourceBrowser)).filter(name=>/\.(mjs|css|html)$/.test(name)).sort())out[name]=sha(await readFile(join(sourceBrowser,name)));return out;}
const sha=value=>createHash('sha256').update(value).digest('hex');
const jar=(await readdir(join(home,'lib'))).filter(name=>/^server-app-.*\.jar$/.test(name));assert.equal(jar.length,1);
assert.equal(sha(await readFile(join(home,'lib',jar[0]))),checksum);
const locales=process.env.AETHERION_QA_LOCALE?[process.env.AETHERION_QA_LOCALE]:['RU','EN'];
assert.ok(locales.every(locale=>['RU','EN'].includes(locale)),'QA locale must be RU or EN');
const stories={
 RU:{names:['Ива, воин','Борен, воин'],premise:'Два героя свободно путешествуют между городами на скалах.',line:'Мы договариваемся со смотрителем открыть маяк всем лодкам.',reply:'Смотритель передал лодочникам запасной ключ.',change:'Каждая лодка может укрыться у открытого маяка.'},
 EN:{names:['Iva the fighter','Boren the fighter'],premise:'Two heroes travel freely between cities on the cliffs.',line:'We agree with the keeper to open the lighthouse to every boat.',reply:'The keeper gave the boat crews a spare key.',change:'Every boat can find shelter at the open lighthouse.'},
};
const browserSources=await browserIdentity();
let language='RU',server,browser,current='startup';const calls=[],providerErrors=[],sessions=[],results=[];
const provider=createServer(async(req,res)=>{
 try{assert.equal(req.url,'/v1/chat/completions');const chunks=[];for await(const chunk of req)chunks.push(chunk);
 const input=JSON.parse(Buffer.concat(chunks).toString()),role=input.response_format.json_schema.name;calls.push({locale:language,role});
 let response=role==='ADVANCEMENT'?{event:1}:role==='ACTIVITY'?{kind:'NONE',reply:''}:role==='CHECK'?{skill:'NONE',ability:'',dc:'',onSuccess:'',onFailure:''}:modelFixture(input);
 if(role==='GM')response={kind:'SCENE',reply:stories[language].reply,development:stories[language].change};
 res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(response)}}]}));
 }catch(error){providerErrors.push(error.message);res.writeHead(500).end();}
});
provider.listen(0,'127.0.0.1');await once(provider,'listening');
const port=await unusedPort(address),origin=`http://${address}:${port}`;
const env={PATH:process.env.PATH,HOME:process.env.HOME,JAVA_HOME:process.env.JAVA_HOME,AETHERION_CAMPAIGN:'1',AETHERION_PREVIEW_PORT:String(port),AETHERION_AI_PORT:String(provider.address().port),AETHERION_AI_MODEL:'fighting-styles-contract',AETHERION_RECALL:'0'};
const start=async()=>{server=await startPreview(process.execPath,[fileURLToPath(new URL('./preview.mjs',import.meta.url)),home,join(root,'samples'),nic,checksum],env,origin,join(root,'server.log'));};
const button=(s,key)=>s.page.getByRole('button',{name:words[s.locale][key],exact:true});
async function command(s,verb,action){
 current=s.locale+':'+verb;const waiting=s.page.waitForResponse(r=>r.url()===origin+'/api/campaign'&&r.request().method()==='POST'&&(r.request().postDataJSON().verb??'RESUME')===verb);
 const [,response]=await Promise.all([action(),waiting]),body=await response.json();assert.equal(response.status(),200,JSON.stringify(body));assert.equal(body.status,200);
 await s.page.locator('#stage[aria-busy="false"]').waitFor();s.reply=body;s.view=body.view;s.command=response.request().postDataJSON();if(verb!=='RESUME')s.commands.push({verb,input:s.command.input,seat:s.view.seat,revision:s.view.revision});return body;
}
async function snapshot(s,label,selector){
 const focus=s.page.locator(selector);assert.equal(await focus.isVisible(),true);await focus.scrollIntoViewIfNeeded();
 const layout=await s.page.evaluate(selector=>{
  const element=document.querySelector(selector),box=element.getBoundingClientRect();
  const overflowing=[...element.querySelectorAll('p,strong,legend,select')].filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>({tag:el.tagName,id:el.id,width:el.clientWidth,scroll:el.scrollWidth}));
  const selects=[...element.querySelectorAll('select')].map(el=>{const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d'),style=getComputedStyle(el);ctx.font=style.font;const text=el.selectedOptions[0]?.textContent??'';return {id:el.id,value:el.value,text,available:el.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)-24,textWidth:ctx.measureText(text).width,height:el.getBoundingClientRect().height,width:el.getBoundingClientRect().width};});
  return {width:innerWidth,scrollWidth:document.documentElement.scrollWidth,box:{x:box.x,width:box.width},overflowing,selects};
 },selector);
 assert.equal(layout.width,s.viewport.width);assert.ok(layout.scrollWidth<=layout.width+1,JSON.stringify(layout));assert.deepEqual(layout.overflowing,[]);
 for(const row of layout.selects){assert.ok(row.textWidth<=row.available+1,'Selected option clipped: '+JSON.stringify(row));assert.ok(row.height>=44&&row.width>=44,'Select touch target');}
 const file=s.locale+'-'+label;await s.page.screenshot({path:join(root,file+'-viewport.png')});await s.page.screenshot({path:join(root,file+'-full.png'),fullPage:true});
 await save(file+'.json',{view:s.view,layout,text:await focus.innerText()});s.screenshots.push(file+'-viewport.png',file+'-full.png');
}
async function disclosureSnapshot(s,label,selector){
 const disclosure=s.page.locator(selector);assert.equal(await disclosure.getAttribute('open'),null);
 await disclosure.locator(':scope > summary').tap();assert.notEqual(await disclosure.getAttribute('open'),null);
 await snapshot(s,label,selector);await disclosure.locator(':scope > summary').tap();assert.equal(await disclosure.getAttribute('open'),null);
}
async function pass(s,next){
 const count=calls.length;await s.page.locator('[name=next]').selectOption(next);await command(s,'PASS',()=>button(s,'pass').tap());
 assert.deepEqual(Object.keys(s.view).sort(),['phase','revision','seat']);assert.equal(s.view.phase,'HANDOFF');assert.equal(s.view.seat,next);
 assert.equal(await s.page.locator('#sheet-fighting-style,#current-fighting-style,#growth-fighting-style').count(),0);
 assert.equal(await s.page.locator('#stage input,#stage textarea,#stage select').count(),0);
 const before=structuredClone(s.reply);await command(s,'RESUME',()=>s.page.reload());assert.deepEqual(s.reply,before);
 await command(s,'REVEAL',()=>button(s,'reveal').tap());assert.equal(calls.length,count);s.handoffs++;
}
async function accept(s,seat,style){
 assert.equal(s.view.seat,seat);const select=s.page.locator('#sheet-fighting-style-select');assert.equal(await select.isVisible(),true);
 assert.equal(await select.inputValue(),'DEFENSE');assert.deepEqual(await select.locator('option').evaluateAll(rows=>rows.map(r=>r.value)),['','DEFENSE','GREAT_WEAPON_FIGHTING']);
 assert.equal(await s.page.evaluate(()=>Boolean(document.querySelector('#sheet-fighting-style').compareDocumentPosition(document.querySelector('[data-accept-ready-sheet]'))&Node.DOCUMENT_POSITION_FOLLOWING)),true);
 assert.equal(await s.page.locator('[data-ready-sheet] #sheet-fighting-style').count(),1);
 const target=await s.page.locator('[data-accept-ready-sheet]').boundingBox();assert.ok(target.width>=44&&target.height>=44,'Ready confirmation touch target');
 const revision=s.view.revision,count=calls.length;await select.selectOption(style);assert.equal(s.view.revision,revision);
 await snapshot(s,'ready-'+seat,'#sheet-fighting-style');await disclosureSnapshot(s,'ready-rules-'+seat,'#sheet-fighting-style-details');await command(s,'SHEET',()=>s.page.locator('[data-accept-ready-sheet]').tap());
 assert.equal(s.command.input.fightingStyle,style);assert.equal(s.view.sheet.fightingStyle,style);assert.equal(calls.length,count);
 assert.equal(await s.page.locator('#current-fighting-style').getAttribute('data-style'),style);assert.ok((await s.page.locator('#current-fighting-style').innerText()).includes(styleWords[s.locale]['fightingStyle'+style]));
 s.initial[seat]=structuredClone(s.view);await snapshot(s,'accepted-'+seat,'#current-fighting-style');await disclosureSnapshot(s,'accepted-rules-'+seat,'#current-fighting-style');
 const before=structuredClone(s.reply);await command(s,'RESUME',()=>s.page.reload());assert.deepEqual(s.reply,before);assert.equal(await s.page.locator('#current-fighting-style').getAttribute('data-style'),style);
}
async function grow(s,style,decision){
 assert.equal(s.view.growth.mode,'CHOOSE');const before=structuredClone(s.view),count=calls.length;
 const select=s.page.locator('#growth-fighting-style-select');assert.equal(await select.isVisible(),true);assert.equal(await select.inputValue(),'');
 await select.selectOption(style);await snapshot(s,'growth-choice-'+s.view.seat,'#growth-fighting-style');await disclosureSnapshot(s,'growth-rules-'+s.view.seat,'#growth-fighting-style-details');
 await command(s,'GROWTH',()=>s.page.locator('[data-action="growth-'+decision.toLowerCase()+'"]').tap());
 assert.deepEqual(s.command.input,{decision,fightingStyle:style});assert.equal(s.view.growth.level,2);assert.equal(s.view.growth.mode,'EARNED');assert.equal(s.view.sheet.fightingStyle,style);
 assert.equal(s.view.runtime.maxHp,before.runtime.maxHp+s.view.growth.gain);assert.equal(s.view.runtime.currentHp,before.runtime.currentHp+s.view.growth.gain);
 assert.equal(s.view.stats.ac,before.stats.ac+(style==='DEFENSE'?1:-1));assert.equal(calls.length,count);
 assert.equal(await s.page.locator('#current-fighting-style').getAttribute('data-style'),style);
 const response=structuredClone(s.reply),payload=structuredClone(s.command),retry=await s.page.request.post(origin+'/api/campaign',{headers:{Origin:origin,'X-Preview':'1'},data:payload});assert.equal(retry.status(),200);assert.deepEqual(await retry.json(),response);
 await snapshot(s,'grown-'+s.view.seat,'#current-fighting-style');await command(s,'RESUME',()=>s.page.reload());assert.deepEqual(s.reply,response);s.earned[s.view.seat]=structuredClone(s.view);
}
function sqliteReadback(){return JSON.parse(execFileSync('python3',['-B','-c',`import sqlite3,pathlib,json,sys
out=[]
for path in pathlib.Path(sys.argv[1]).rglob('campaign.sqlite'):
 with sqlite3.connect(path.resolve().as_uri()+'?mode=ro',uri=True) as db:
  assert db.execute('pragma integrity_check').fetchone()==('ok',)
  assert not db.execute('pragma foreign_key_check').fetchall()
  out.append(dict(file=str(path),payloads=[json.loads(row[0]) for row in db.execute('select payload from campaign_saves')],events=list(db.execute('select revision,seat,verb from campaign_event_trail order by revision'))))
print(json.dumps(out))`,join(root,'samples')],{encoding:'utf8'}));}
try{
 await save('checkpoint.json',{state:'in_progress',acceptanceSubject:'isolated WebKit fighting styles',actor:'WebKit scripted players and localhost provider',physicalPhone:false,humanAcceptance:false,next:'RU and EN create, ready sheets, handoff, growth, persistence'});
 await save('artifact.json',{home,jar:jar[0],checksum,engine:'WebKit',nic,browserSources});await start();
 const {webkit}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE);browser=await webkit.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH});
 for(const locale of locales){
  language=locale;const viewport=locale==='RU'?{width:390,height:844}:{width:412,height:915};
  const context=await browser.newContext({viewport,isMobile:true,hasTouch:true}),page=await context.newPage();page.setDefaultTimeout(30000);
  const s={locale,viewport,context,page,commands:[],errors:[],externalRequests:[],screenshots:[],initial:{},earned:{},handoffs:0};sessions.push(s);
  await context.route('**/*',route=>{if(new URL(route.request().url()).origin!==origin){s.externalRequests.push(new URL(route.request().url()).origin);return route.abort();}return route.continue();});
  page.on('pageerror',error=>s.errors.push(error.message));await command(s,'RESUME',()=>page.goto(origin+'/'));if(locale==='EN')await page.locator('#lang').tap();assert.equal(await page.locator('html').getAttribute('lang'),locale.toLowerCase());
  // Setup is an authorized API fixture; all style choices and confirmations below use visible UI.
  const setup={operation:randomBytes(16).toString('hex'),expected:0,seat:'p1',verb:'CREATE',input:{starter:'p1',premise:stories[locale].premise,heroes:['p1','p2'].map((seat,index)=>({seat,character:stories[locale].names[index],basis:'FIGHTER',skin:null}))}};
  const created=await page.request.post(origin+'/api/campaign',{headers:{Origin:origin,'X-Preview':'1'},data:setup});assert.equal(created.status(),200,await created.text());
  await command(s,'RESUME',()=>page.reload());assert.equal(s.view.phase,'DRAFT');await command(s,'ACCEPT',()=>button(s,'accept').tap());
  await accept(s,'p1','GREAT_WEAPON_FIGHTING');await pass(s,'p2');await accept(s,'p2','DEFENSE');await pass(s,'p1');assert.deepEqual(s.view.sheet,s.initial.p1.sheet);
  await page.locator('[name=words]').fill(stories[locale].line);await button(s,'review').tap();await command(s,'SPEAK',()=>button(s,'confirm').tap());
  assert.equal(s.view.growth.mode,'REVIEW');await command(s,'GROWTH',()=>page.locator('[data-action="growth-review"]').tap());assert.deepEqual(s.command.input,{decision:'REVIEW'});
  await grow(s,'DEFENSE','FIXED');await pass(s,'p2');assert.deepEqual(s.view.sheet,s.initial.p2.sheet);await grow(s,'GREAT_WEAPON_FIGHTING','ROLL');await pass(s,'p1');assert.deepEqual(s.view.sheet,s.earned.p1.sheet);
  const before=structuredClone(s.reply),count=calls.length;await stopPreview(server);await start();await command(s,'RESUME',()=>page.reload());assert.deepEqual(s.reply,before);assert.equal(calls.length,count);
  await snapshot(s,'restart-p1','#current-fighting-style');assert.deepEqual(s.errors,[]);assert.deepEqual(s.externalRequests,[]);
  const result={locale,viewport,handoffs:s.handoffs,commands:s.commands,screenshots:s.screenshots,errors:s.errors,externalRequests:s.externalRequests,acceptedStyles:{p1:s.initial.p1.sheet.fightingStyle,p2:s.initial.p2.sheet.fightingStyle},grownStyles:{p1:s.earned.p1.sheet.fightingStyle,p2:s.earned.p2.sheet.fightingStyle},restart:true};
  results.push(result);await save(locale+'-proof.json',result);await context.close();console.log(locale+' PASS');
 }
 assert.deepEqual(await browserIdentity(),browserSources,'Browser sources must remain unchanged across restarts');assert.deepEqual(providerErrors,[]);assert.equal(sha(await readFile(join(home,'lib',jar[0]))),checksum);const stored=sqliteReadback();assert.equal(stored.length,locales.length);
 for(const game of stored){assert.equal(game.payloads.length,1);const state=game.payloads[0];
  assert.equal(state.base.sheets.p1.fightingStyle,'GREAT_WEAPON_FIGHTING');assert.equal(state.base.sheets.p2.fightingStyle,'DEFENSE');
  assert.equal(state.growth.gains.p1.fightingStyle,'DEFENSE');assert.equal(state.growth.gains.p2.fightingStyle,'GREAT_WEAPON_FIGHTING');
  assert.equal(state.growth.gains.p1.face,null);assert.ok(state.growth.gains.p2.face>=1&&state.growth.gains.p2.face<=10);
  assert.equal(game.events.filter(row=>row[2]==='SHEET').length,2);assert.equal(game.events.filter(row=>row[2]==='GROWTH').length,3);assert.equal(game.events.filter(row=>row[2]==='SPEAK').length,1);}
 await save('sqlite-final.json',stored);await save('model-calls.json',calls);
 await save('proof.json',{status:'PASS',results,engine:'WebKit',nic,ephemeralPort:port,onboarding:'API CREATE fixture then browser ACCEPT and style workflow',readySheetBeforeAccept:true,handoffPrivacy:true,growthFixedAndRoll:true,sqliteIntegrity:true,foreignKeys:true,sourceArtifactUnchanged:true,provider:'localhost scripted',liveAi:false,physicalPhone:false,humanAcceptance:false});
}catch(error){const s=sessions.at(-1);if(s&&!s.page.isClosed())await s.page.screenshot({path:join(root,'failure.png'),fullPage:true});await save('failure.json',{current,message:error.message,stack:error.stack,results,providerErrors,calls,view:s?.view});console.error(current,error);process.exitCode=1;}
finally{await browser?.close();await stopPreview(server);await new Promise(resolve=>provider.close(resolve));}
