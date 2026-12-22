import {browserExecutablePath} from './browser-path.mjs';
import {chromium} from 'playwright-core';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {prepareWorld,chooseHero,confirmForge} from './world-ui-setup.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),out=resolve(root,'.local/v15-browser-ui','combat-'+new Date().toISOString().replace(/[:.]/g,'-'));
await mkdir(out,{recursive:true});
const report={out,boundary:'Real mobile-emulated Chromium taps and observed WebSocket replies on fresh retained SQLite; no state/RNG injection. Not physical device, voice, balance or owner acceptance.',cases:[],errors:[]};
const sources=['web/app.js','web/roster.js','web/roster.css','web/play.js','web/play.css','src/store.ts','src/session.ts','src/class-actions.ts','src/roster-context.ts'];
const hashes=async()=>Object.fromEntries(await Promise.all(sources.map(async p=>[p,createHash('sha256').update(await readFile(resolve(root,p))).digest('hex')])));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const wait=async(fn,label,timeout=30000)=>{const end=Date.now()+timeout;while(Date.now()<end){if(await fn())return;await sleep(50)}throw new Error('Timeout '+label)};
const net=createServer();await new Promise(r=>net.listen(0,'127.0.0.1',r));const port=net.address().port;await new Promise(r=>net.close(r));
report.url='http://127.0.0.1:'+port;report.sourcesBefore=await hashes();
const server=spawn(process.execPath,['src/server.ts'],{cwd:root,env:{...process.env,PORT:String(port),AETHERION_DB:resolve(out,'qa.sqlite')},stdio:['ignore','pipe','pipe']});let logs='',browser;for(const s of [server.stdout,server.stderr])s.on('data',d=>logs+=d);
try{
 await wait(async()=>{if(server.exitCode!==null)throw new Error(logs);try{return(await fetch(report.url+'/health')).ok}catch{return false}},'server');
 browser=await chromium.launch({executablePath:await browserExecutablePath(),headless:true,args:['--no-sandbox','--enable-webgl']});
 for(const [locale,classId]of [['ru-RU','bard'],['en-US','monk']]){
  const test={locale,classId,errors:[],turns:[],captures:[],assertions:[]};report.cases.push(test);
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale,deviceScaleFactor:1});const page=await context.newPage();page.setDefaultTimeout(20000);let view,draft,sync=0,drafts=0,sent=[];
  page.on('pageerror',e=>test.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')test.errors.push(m.text())});
  page.on('websocket',ws=>{ws.on('framesent',f=>sent.push(JSON.parse(f.payload.toString())));ws.on('framereceived',f=>{const m=JSON.parse(f.payload.toString());if(m.type==='ERROR')test.errors.push('server:'+m.code);if(m.view){view=m.view;sync++}if(m.config){draft=m.config;drafts++}})});
  const press=x=>x.tap();
  const capture=async name=>{await page.evaluate(()=>document.fonts.ready);const file=locale+'-'+name+'.png';await page.screenshot({path:resolve(out,file)});const geometry=await page.evaluate(()=>{const rect=q=>{const e=document.querySelector(q);if(!e)return null;const r=e.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,bottom:r.bottom}};return{width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth,dock:rect('.ae-dock'),input:rect('.ae-say'),actions:[...document.querySelectorAll('[data-action^="class:"]')].map(e=>({id:e.dataset.action,text:e.innerText,rect:rect(`[data-action="${e.dataset.action}"]`)}))}});assert.equal(geometry.width,page.viewportSize().width);assert.ok(geometry.scrollWidth<=geometry.width+1,'no overflow');if(geometry.dock){assert.ok(geometry.dock.y>=0&&geometry.dock.bottom<=geometry.height+1,'dock on screen');assert.ok(geometry.input.y>=0&&geometry.input.bottom<=geometry.height+1,'text entry on screen')}test.captures.push({name,file,geometry})};
  const action=async id=>{const before=sync,errors=test.errors.length,old=await page.locator('.ae-play').elementHandle();await press(page.locator(`[data-action="${id}"]`).first());await wait(()=>{assert.equal(test.errors.length,errors,'action errors '+id);return sync>before},id);await wait(()=>old.evaluate(e=>!e.isConnected),'render');await old.dispose();test.turns.push({id,level:view.hero.level,hp:view.hero.hp,phase:view.phase,round:view.enemy?.round,pending:view.pendingRoll?.label})};
  const travel=async destination=>{const start=view.nodes.find(n=>n.current).id,queue=[[start]],seen=new Set([start]);while(queue.length){const path=queue.shift(),id=path.at(-1);if(id===destination){for(const next of path.slice(1))await action('travel:'+next);return}for(const next of view.nodes.find(n=>n.id===id)?.links??[]){if(!seen.has(next)){seen.add(next);queue.push([...path,next])}}}throw new Error('No map route '+destination)};
  try{
   await page.goto(report.url);if(locale==='en-US')await page.getByTestId('locale').selectOption(locale);await press(page.getByTestId('world-new'));
   await prepareWorld(page,{prompt:locale==='ru-RU'?'Приземлённый технократический город исследователей, нейропротоколы, керамические корпуса и электрические инструменты.':'A grounded technocratic city of researchers, neural protocols, ceramic hulls and electric tools.',press});
   await chooseHero(page,{name:locale==='ru-RU'?'Кассандра':'Cassandra',classId,speciesId:'orc',backgroundId:'sage',culture:'defy',press});
   // The final standard-array DOM swap must be the persisted draft, not its pre-swap input event.
   const originalStr=Number(await page.locator('[data-stat=str]').inputValue());const original15=await page.locator('[data-stat]').evaluateAll(xs=>xs.find(x=>x.value==='15').dataset.stat);await page.locator('[data-stat=str]').selectOption('15');await wait(()=>draft?.baseScores?.str===15&&draft?.baseScores?.[original15]===originalStr,'standard swap persisted');
   await page.locator('[name=abilityMode]').selectOption('pointBuy');await sleep(1000);const beforeInvalid=sent.filter(m=>m.type==='DRAFT_ANSWER').length;
   const startStr=Number(await page.locator('[data-stat=str]').inputValue());await page.locator('[data-stat=str]').selectOption('15');await sleep(1000);
   assert.equal(sent.filter(m=>m.type==='DRAFT_ANSWER').length,beforeInvalid,'transient over-budget point buy is not sent');
   await page.locator('[data-stat=str]').selectOption(String(startStr));await wait(()=>draft?.abilityMode==='pointBuy','valid point buy saved');test.assertions.push('Standard-array swap persisted; over-budget point-buy not sent; valid point-buy saved');
   await confirmForge(page,press);assert.equal(view.hero.level,1);
   await travel('market');if(view.actions.some(a=>a.id==='talk'))await action('talk');await travel('forge');await action('fight');assert.equal(view.hero.level,1,'fight starts L1');assert.ok(view.enemy);
   let classActions=view.actions.filter(a=>a.id.startsWith('class:'));if(!classActions.length&&view.actions.some(a=>a.id==='move')){await action('move');classActions=view.actions.filter(a=>a.id.startsWith('class:'))}assert.ok(classActions.length,'real class actions present after valid range movement');test.classActions=classActions;
   for(const a of classActions){assert.ok(!/class:/.test(a.label),'no raw ID in class action');if(locale==='ru-RU')assert.match(a.label,/[А-Яа-яЁё]/,'RU class label');else assert.doesNotMatch(a.label,/[А-Яа-яЁё]/,'EN class label');const button=page.locator(`[data-action="${a.id}"]`).first();assert.equal(await button.isVisible(),true);const visibleText=await button.innerText();assert.ok(visibleText.includes(a.label),'rendered label matches localized server card');if(locale==='ru-RU')assert.doesNotMatch(visibleText,/\b(?:Action|Bonus|Reaction|Save|Spell|Short Rest|Long Rest)\b/,'RU card details localized')}
   await page.locator(`[data-action="${classActions[0].id}"]`).first().scrollIntoViewIfNeeded();await capture('L1-class-cards');
   const initialRound=view.enemy.round;let classUsed=false,rollResolved=false;
   for(let i=0;i<18&&view.enemy&&view.hero.hp>0;i++){
    let id;
    if(view.actions.some(a=>['accept-roll','roll'].includes(a.id))){id=view.actions.some(a=>a.id==='accept-roll')?'accept-roll':view.actions.some(a=>a.id==='reveal-roll')?'reveal-roll':'roll';if(id==='accept-roll'||id==='roll')rollResolved=true}
    else if(!classUsed){id=view.actions.find(a=>a.id.endsWith(':vicious-mockery')||a.id==='class:monk:unarmed')?.id;if(id)classUsed=true;else id=view.actions.find(a=>a.id==='move')?.id||'attack'}
    else id=view.actions.find(a=>a.id==='attack')?.id||view.actions.find(a=>a.id==='class:end-turn')?.id||view.actions.find(a=>a.id==='guard')?.id;
    assert.ok(id,'available real combat action');await action(id);if(classUsed&&rollResolved&&(view.enemy?.round??initialRound+1)>initialRound)break;
   }
   assert.ok(classUsed,'class-specific action performed');assert.ok(rollResolved,'class roll resolved');await capture('combat-portrait');await page.setViewportSize({width:667,height:375});await capture('combat-short-landscape');
   await page.setViewportSize({width:390,height:844});await capture('combat-returned-portrait');
   test.final={level:view.hero.level,phase:view.phase,hp:view.hero.hp,round:view.enemy?.round};assert.deepEqual(test.errors,[]);test.status='pass';
  }catch(e){test.status='failed';test.failure=e.stack;report.errors.push(locale+': '+e.message);await page.screenshot({path:resolve(out,locale+'-failure.png')})}
  await writeFile(resolve(out,locale+'.json'),JSON.stringify(test,null,2));console.log(JSON.stringify({locale,status:test.status,failure:test.failure?.split('\n')[0]}));await context.close();
 }
 report.sourcesAfter=await hashes();report.sourceChanges=sources.filter(s=>report.sourcesBefore[s]!==report.sourcesAfter[s]);
}catch(e){report.errors.push(e.stack)}finally{if(browser)await browser.close();if(server.exitCode===null){const done=new Promise(r=>server.once('exit',r));server.kill('SIGTERM');await done}report.status=report.errors.length?'failed':'pass';await writeFile(resolve(out,'server.log'),logs);await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({status:report.status,out,errors:report.errors,sourceChanges:report.sourceChanges}));if(report.errors.length)process.exitCode=1}
