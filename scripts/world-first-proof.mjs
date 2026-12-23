import {browserExecutablePath} from './browser-path.mjs';
import {chromium} from 'playwright-core';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {prepareWorld,chooseHero,confirmForge} from './world-ui-setup.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const out=resolve(root,'.local',`world-first-proof-${new Date().toISOString().replace(/[:.]/g,'-')}-${process.pid}`);
await mkdir(out,{recursive:true});
const report={out,started:new Date().toISOString(),boundary:'Real Chromium browser actions and WebSocket observations with fresh retained SQLite; no state, storage, RNG or response injection. Mobile emulation; physical device and owner acceptance remain separate.',cases:[],errors:[]};
const sources=['web/app.js','web/app.css','web/index.html','web/roster.css','web/play.js','web/play.css','src/server.ts','src/store.ts','src/session.ts','src/personal-arcs.ts','src/classes.ts','src/class-actions.ts','src/interview.ts','src/world-contract.ts','web/roster.js','src/roster-content.ts','src/roster-context.ts'];
const hashes=async()=>Object.fromEntries(await Promise.all(sources.map(async f=>[f,createHash('sha256').update(await readFile(resolve(root,f))).digest('hex')])));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function wait(fn,label,timeout=30000){const until=Date.now()+timeout;while(Date.now()<until){if(await fn())return;await sleep(60);}throw new Error('Timeout: '+label);}
const listener=createServer();await new Promise(r=>listener.listen(0,'127.0.0.1',r));const port=listener.address().port;await new Promise(r=>listener.close(r));
report.url=`http://127.0.0.1:${port}`;report.database=resolve(out,'qa.sqlite');report.sourcesBefore=await hashes();
const server=spawn(process.execPath,['src/server.ts'],{cwd:root,env:{...process.env,PORT:String(port),AETHERION_DB:report.database},stdio:['ignore','pipe','pipe']});
let logs='',browser;for(const stream of [server.stdout,server.stderr])stream.on('data',d=>logs+=d.toString());
try{
 await wait(async()=>{if(server.exitCode!==null)throw new Error('Server exited: '+logs);try{return(await fetch(report.url+'/health')).ok;}catch{return false;}},'server readiness');
 browser=await chromium.launch({executablePath:await browserExecutablePath(),headless:true,args:['--no-sandbox','--enable-webgl']});
 report.browser=browser.version();
 for(const locale of ['ru-RU','en-US'])for(const [mode,size]of [['portrait',{width:390,height:844}],['short-landscape',{width:667,height:375}],['desktop',{width:1440,height:1000}]]){
  const test={locale,mode,size,status:'in_progress',captures:[],requests:[],errors:[],assertions:[]};report.cases.push(test);
  const mobile=mode!=='desktop',context=await browser.newContext({viewport:size,isMobile:mobile,hasTouch:mobile,deviceScaleFactor:1,locale});
  const page=await context.newPage();page.setDefaultTimeout(20000);
  const press=x=>mobile?x.tap():x.click();let draft,view,sync=0,draftSync=0;
  page.on('pageerror',e=>test.errors.push('page: '+e.message));
  page.on('console',m=>{if(m.type()==='error')test.errors.push('console: '+m.text());});
  page.on('requestfailed',req=>{if(!/ERR_ABORTED/.test(req.failure()?.errorText||''))test.errors.push('network: '+req.url()+' '+req.failure()?.errorText);});
  page.on('response',res=>{if(res.status()>=400)test.errors.push(`HTTP ${res.status()} ${res.url()}`);});
  page.on('websocket',ws=>{
   ws.on('framesent',f=>{const m=JSON.parse(f.payload.toString());test.requests.push({type:m.type,action:m.action,config:m.config});});
   ws.on('framereceived',f=>{const m=JSON.parse(f.payload.toString());if(m.type==='ERROR')test.errors.push('server: '+m.code);if(m.config){draft=m.config;draftSync++;}if(m.view){view=m.view;sync++;}});
  });
  const leaks=async label=>{
   const text=await page.locator('body').innerText();const taboo=draft?.worldRoster?.ontology?.tabooLexicon??[];
   const found=taboo.filter(word=>new RegExp('(?<![\\p{L}])'+word.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?![\\p{L}])','iu').test(text));
   test.leakChecks??=[];test.leakChecks.push({label,tabooCount:taboo.length,found});assert.deepEqual(found,[],label+': no taboo labels in visible UI');
  };
  const capture=async name=>{
   await page.evaluate(()=>document.fonts.ready);await sleep(180);
   const geometry=await page.evaluate(()=>({width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth,pointerCoarse:matchMedia('(pointer:coarse)').matches,buttons:[...document.querySelectorAll('button')].filter(e=>{const r=e.getBoundingClientRect();return r.width&&r.height;}).map(e=>{const r=e.getBoundingClientRect();return{id:e.dataset.testid??e.dataset.action??e.id,width:r.width,height:r.height,x:r.x,y:r.y,right:r.right,bottom:r.bottom};})}));
   const file=`${locale}-${mode}-${name}.png`;await page.screenshot({path:resolve(out,file)});test.captures.push({name,file,geometry});
   assert.equal(geometry.width,size.width,name+': no layout autoscaling');assert.ok(geometry.scrollWidth<=size.width+1,name+': no horizontal overflow');
  };
  const turn=async (id,selector='data-action')=>{const before=sync,errors=test.errors.length,old=await page.locator('.ae-play').elementHandle();await press(page.locator(`[${selector}="${id}"]`).first());await wait(()=>{assert.equal(test.errors.length,errors,'action '+id+' errors');return sync>before;},'state sync '+id);await wait(()=>old.evaluate(e=>!e.isConnected),'render '+id);await old.dispose();test.assertions.push('Real action: '+id);};
  try{
   await page.goto(report.url);if(locale==='en-US')await page.getByTestId('locale').selectOption(locale);await press(page.getByTestId('world-new'));
   await page.getByTestId('world-prompt').waitFor();await capture('world-only');
   const prompt=locale==='ru-RU'?'Приземлённый технократический город подводных исследователей. Нейропротоколы, глубоководные станции, керамические корпуса и электрические инструменты.':'A grounded technocratic city of underwater researchers. Neural protocols, deep-sea stations, ceramic hulls and electric tools.';
   await prepareWorld(page,{prompt,press});assert.ok(draft?.worldRoster,'PREPARE_WORLD returned persisted world roster');
   assert.equal(draft.heroName,'','no server-invented hero name');
   test.roster={classes:draft.worldRoster.classes.length,species:draft.worldRoster.species.length,backgrounds:draft.worldRoster.backgrounds.length,worldId:draft.worldRoster.ontology.worldId};
   await capture('catalogue');await leaks('catalogue');
   for(const [tab,kind,total] of [['classes','class',12],['species','species',10],['backgrounds','background',16]]){
    await press(page.getByTestId(`roster-tab-${tab}`));
    const cards=page.locator(`[data-testid^="roster-card-${kind}-"]`);assert.equal(await cards.count(),total,'catalogue '+tab+' card count');
    const selectedBefore=await page.locator(`[name=${kind}Id]`).inputValue();
    await press(cards.last());
    assert.equal(await page.locator(`[name=${kind}Id]`).inputValue(),selectedBefore,'browsing does not silently choose '+kind);
    const detail=page.getByTestId('roster-detail');assert.ok((await detail.innerText()).length>180,'substantial player-facing '+kind+' explanation');
    if(kind==='class')assert.equal(await detail.locator('.subclass-previews li').count(),4,'all four subclass previews shown');
    if(kind==='species')assert.equal(await detail.locator('meter').count(),2,'both cultural axes shown');
    if(kind==='background')assert.equal(await detail.locator('.roster-detail-section').count(),4,'background bonuses, skills, feat and gear shown');
    await capture('card-'+tab);await leaks('card '+tab);
    const expectedChoice=(await cards.last().getAttribute('data-testid')).slice(`roster-card-${kind}-`.length);
    await press(page.getByTestId('roster-select'));
    assert.equal(await page.locator(`[name=${kind}Id]`).inputValue(),expectedChoice,'explicit rich card chooses '+kind);
   }
   await chooseHero(page,{name:locale==='ru-RU'?'Лада Глубинная':'Lada Deepwater',classId:'fighter',speciesId:'human',backgroundId:'guard',culture:'follow',press});
   const selected=await chooseHero(page,{name:locale==='ru-RU'?'Лада Глубинная':'Lada Deepwater',classId:'wizard',speciesId:'orc',backgroundId:'sage',culture:'defy',press});
   const bonuses=page.locator('[data-testid^="origin-bonus-"]');
   for(let i=0;i<3;i++)await bonuses.nth(i).selectOption('1');
   await capture('three-bonuses');
   await bonuses.nth(0).selectOption('2');await bonuses.nth(1).selectOption('1');await bonuses.nth(2).selectOption('0');
   await press(page.getByTestId('hero-review'));await page.getByTestId('forge').waitFor();await capture('review');await leaks('review');
   await wait(()=>draft?.classId===selected.classId&&draft?.speciesId===selected.speciesId&&draft?.backgroundId===selected.backgroundId,'draft selections persisted');
   const persisted=structuredClone(draft),beforeReload=draftSync;await page.reload();await wait(()=>draftSync>beforeReload,'draft reload');
   await page.getByTestId('hero-name').waitFor();
   assert.equal(draft.worldRoster.ontology.worldId,persisted.worldRoster.ontology.worldId,'world identity survives reload');
   for(const key of ['heroName','classId','speciesId','backgroundId','culturePath','originBonuses'])assert.deepEqual(draft[key],persisted[key],key+' survives draft reload');
   await capture('draft-reloaded');test.assertions.push('World and selected identity/bonuses/culture restored from real draft after reload');
   // EDIT_WORLD is a user-facing transition and must invalidate the old roster before another preparation.
   await press(page.getByTestId('world-edit'));await page.getByTestId('world-prepare').waitFor();
   assert.equal(await page.getByTestId('hero-name').count(),0,'editing world hides identity again');
   assert.equal(draft.worldRoster,undefined,'editing invalidates roster');
   await capture('world-edited');
   await prepareWorld(page,{prompt,press});await chooseHero(page,{name:persisted.heroName,classId:selected.classId,speciesId:selected.speciesId,backgroundId:selected.backgroundId,culture:'defy',press});
   await confirmForge(page,press);await wait(()=>view,'created view');
   const forged=test.requests.filter(x=>x.type==='FORGE').at(-1);assert.ok(forged,'real UI FORGE request observed');
   test.forged={request:forged,worldId:view.worldId,classId:view.sheet?.classId,origin:view.sheet?.origin,culture:view.culturePath};
   assert.equal(view.sheet.classId,selected.classId);assert.equal(view.sheet.origin.speciesId,selected.speciesId);assert.equal(view.sheet.origin.backgroundId,selected.backgroundId);assert.equal(view.culturePath,'defy');
   await capture('play');await leaks('play');
   const before=sync;await page.reload();await wait(()=>sync>before,'game reload');await page.locator('.ae-play').waitFor();
   assert.equal(view.sheet.classId,selected.classId);await capture('play-reloaded');
   await turn('search');assert.ok(view.pendingRoll,'real search creates pending roll');
   const pending=structuredClone(view.pendingRoll),pendingSync=sync;await page.reload();await wait(()=>sync>pendingSync,'pending roll reload');await page.locator('[data-roll]').waitFor();assert.deepEqual(view.pendingRoll,pending,'pending roll survives reconnect');
   await turn('reveal-roll');assert.ok(view.lastRoll?.face>=1&&view.lastRoll.face<=20,'real revealed d20');
   if(view.actions.some(a=>a.id==='accept-roll'))await turn('accept-roll');assert.equal(view.pendingRoll,undefined,'revealed roll committed');
   for(const tab of ['hero','skills','bag','map']){await press(page.locator(`[data-tab="${tab}"]`));await page.getByRole('dialog').waitFor();await capture('play-'+tab);await leaks('play '+tab);await press(page.locator('[data-close]'));}
   // A successful search may earn a level. Resolve the player's choice through
   // the real sheet, never by forcing XP, a face, or a route in the database.
   const hp=view.actions.find(a=>a.id.startsWith('pilot:hp:')&&a.id.endsWith(':fixed'));
   if(hp){
    assert.ok(view.actions.some(a=>a.id===hp.id.replace(/:fixed$/,':roll')),'level-up also offers the Hit Die');
    assert.ok(view.actions.every(a=>a.id.startsWith('pilot:hp:')),'travel cannot bypass the unfinished level');
    const previous=view.hero.maxHp;
    await capture('level-decision')
    const offers=page.locator('[data-s4="01"] [data-s4-choice]')
    assert.deepEqual(await offers.evaluateAll(list=>list.map(n=>n.dataset.s4Choice)),[hp.id.replace(/:fixed$/,':roll'),hp.id])
    assert.ok((await offers.evaluateAll(list=>list.map(n=>n.getBoundingClientRect().height))).every(h=>h>=44))
    await turn(hp.id,'data-s4-choice');assert.ok(view.hero.maxHp>previous,'the chosen Hit Points reach the playable hero');
    if(await page.getByRole('dialog').count())await press(page.locator('[data-close]'));
    await capture('level-complete');
   }
   const move=view.actions.find(x=>x.id.startsWith('travel:'));assert.ok(move,'real world has reachable location');await turn(move.id);await capture('travelled');await leaks('after real travel');
   assert.deepEqual(test.errors,[],'browser/server errors');test.status='pass';
  }catch(e){test.status='failed';test.failure=e.stack;report.errors.push(`${locale}/${mode}: ${e.message}`);await page.screenshot({path:resolve(out,`${locale}-${mode}-failure.png`)}).catch(e=>{test.screenshotFailure=e.message;});}
  finally{await writeFile(resolve(out,`${locale}-${mode}.json`),JSON.stringify(test,null,2)+'\n');console.log(JSON.stringify({locale,mode,status:test.status,failure:test.failure?.split('\n')[0]}));await context.close();}
 }
 report.sourcesAfter=await hashes();report.sourceChanges=sources.filter(f=>report.sourcesBefore[f]!==report.sourcesAfter[f]);assert.deepEqual(report.sourceChanges,[],'source stable during browser proof');
}catch(e){report.errors.push(e.stack);}
finally{if(browser)await browser.close();if(server.exitCode===null){const done=new Promise(r=>server.once('exit',r));server.kill('SIGTERM');await done;}report.finished=new Date().toISOString();report.status=report.errors.length?'failed':'pass';await writeFile(resolve(out,'server.log'),logs);await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({status:report.status,out,errors:report.errors},null,2));if(report.errors.length)process.exitCode=1;}
