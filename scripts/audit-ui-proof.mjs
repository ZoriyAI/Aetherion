import {chromium} from 'playwright-core';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const out=resolve(root,'.local/qa-visual',`fixed-${Date.now()}`);
await mkdir(out,{recursive:true});
const listener=createServer();await new Promise(r=>listener.listen(0,'127.0.0.1',r));const port=listener.address().port;await new Promise(r=>listener.close(r));
assert.notEqual(port,4387);
const report={out,port,database:resolve(out,'qa.sqlite'),boundary:'Real browser and server with fresh retained SQLite. Mobile Chromium viewport emulation; no physical device or owner acceptance.',cases:[],rollDecisions:[],errors:[]};
const sourcePaths=['web/play.js','web/play.css','web/play-icons.js','src/game.ts','src/session.ts','src/progression.ts','src/contract.ts','src/systems.ts','src/classes.ts','web/dice.js','web/keeper.js'];
async function sourceHashes(){return Object.fromEntries(await Promise.all(sourcePaths.map(async path=>[path,createHash('sha256').update(await readFile(resolve(root,path))).digest('hex')])));}
report.sourcesAtLaunch=await sourceHashes();
const server=spawn(process.execPath,['src/server.ts'],{cwd:root,env:{...process.env,PORT:String(port),AETHERION_DB:report.database},stdio:['ignore','pipe','pipe']});
let logs='';for(const s of [server.stdout,server.stderr])s.on('data',d=>logs+=d);
let browser;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function wait(fn,label){for(let n=0;n<300;n++){if(await fn())return;await sleep(100);}throw new Error('Timeout: '+label);}
try{
 await wait(async()=>{try{return(await fetch(`http://127.0.0.1:${port}/health`)).ok;}catch{return false;}},'server ready');
 browser=await chromium.launch({executablePath:process.env.AETHERION_CHROME||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--enable-webgl']});
 for(const locale of ['ru-RU','en-US']){
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,locale});
  const page=await context.newPage();let view=null,sync=0;const pageErrors=[],serverErrors=[];
  page.on('pageerror',e=>pageErrors.push(e.message));
  page.on('websocket',ws=>ws.on('framereceived',frame=>{const m=JSON.parse(frame.payload.toString());if(m.view){view=m.view;sync++;}if(m.type==='ERROR')serverErrors.push(m.code);}));
  await page.goto(`http://127.0.0.1:${port}`);
  if(locale==='en-US')await page.getByTestId('locale').selectOption(locale);
  await page.getByTestId('world-new').tap();
  await page.getByTestId('hero-name').fill(locale==='ru-RU'?'Серафима Лунная Кузница':'Seraphina Moonforge');
  await page.getByTestId('world-prompt').fill(locale==='ru-RU'?'Мир живых созвездий и стеклянных островов. Я волшебница, ищущая украденные имена звёзд.':'A world of living constellations and glass islands. I am a wizard seeking the stolen names of stars.');
  await page.locator('[name=classId]').selectOption('wizard');
  await page.getByTestId('forge').tap();await page.locator('.ae-play').waitFor({timeout:90000});await wait(()=>view,'initial state');
  const turn=async id=>{const before=sync;const old=await page.locator('.ae-play').elementHandle();await page.locator(`[data-action="${id}"]`).first().tap();await wait(()=>sync>before,`sync ${id}`);await wait(()=>old.evaluate(el=>!el.isConnected),`render ${id}`);await old.dispose();};
  while(view.actions.some(a=>a.id.startsWith('pilot:proficiency:'))){
   await page.locator('[data-tab=hero]').tap();await turn(view.actions.find(a=>a.id.startsWith('pilot:proficiency:')).id);
  }
  for(const [name,size] of [['portrait',{width:390,height:844}],['landscape-small',{width:667,height:375}],['landscape',{width:844,height:390}],['desktop',{width:1440,height:1000}]]){
   await page.setViewportSize(size);await page.evaluate(()=>document.fonts.ready);await sleep(350);
   const test={locale,name,size};report.cases.push(test);
   test.geometry=await page.evaluate(()=>{
    const rect=selector=>{const el=document.querySelector(selector),r=el.getBoundingClientRect();return{x:r.x,y:r.y,bottom:r.bottom,right:r.right,width:r.width,height:r.height};};
    return{width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth,scrollHeight:document.documentElement.scrollHeight,console:rect('.ae-console'),input:rect('.ae-say input'),dock:rect('.ae-dock'),stage:rect('.ae-stage')};
   });
   assert.equal(test.geometry.width,size.width,'no mobile scaling');assert.ok(test.geometry.scrollWidth<=size.width+1,'no horizontal overflow');
   for(const el of [test.geometry.console,test.geometry.input,test.geometry.dock])assert.ok(el.y>=0&&el.bottom<=size.height+1,'console controls reachable');
   assert.ok(test.geometry.stage.height>=100,'usable scene height');
   if(view.lightIcon)assert.equal(await page.locator('.ae-location>div:nth-child(2) svg').innerHTML().then(s=>s.includes('<circle')),view.lightIcon==='sun');
   const cue=page.locator('[data-scroll-more]');
   const target=page.locator(size.width<=700&&size.height>500?'.ae-stage':'.ae-table');
   await target.evaluate(el=>{el.scrollTop=0;});await sleep(80);
   const inactive=page.locator(size.width<=700&&size.height>500?'.ae-table':'.ae-stage');
   assert.equal(await inactive.evaluate(el=>el.scrollTop),0,'inactive scroller offset cleared after orientation change');
   const region=await target.boundingBox(),objective=await page.locator('.ae-objective').boundingBox();
   assert.ok(objective.y>=region.y-1,'objective begins inside the visible scene after orientation change');
   const scrollable=await target.evaluate(el=>el.scrollHeight>el.clientHeight+2);
   await page.screenshot({path:resolve(out,`${locale}-${name}-start.png`)});
   if(scrollable){
    assert.equal(await cue.isVisible(),true,'explicit continuation cue');assert.equal(await cue.getAttribute('data-direction'),'down');
    await cue.tap();await wait(()=>target.evaluate(el=>el.scrollTop>1),'cue advances scroll');
    await target.evaluate(el=>el.scrollTop=el.scrollHeight);await sleep(100);
    assert.equal(await cue.getAttribute('data-direction'),'up','cue updates at exact end');
    assert.equal(await target.evaluate(el=>el.classList.contains('ae-scroll-fade')),false,'last card unmasked');
    const last=page.locator('.ae-table>.ae-actions .ae-action').last();
    if(await last.count()){const box=await last.boundingBox(),region=await target.boundingBox();assert.ok(box.y+box.height<=region.y+region.height+1,'final action fully visible');}
   }
   await page.screenshot({path:resolve(out,`${locale}-${name}-actions.png`)});
   await page.locator('[data-tab=hero]').tap();await page.locator('[data-saving-throws]').scrollIntoViewIfNeeded();
   assert.equal(await page.locator('.ae-save-list>div').count(),6,'six saving throws labeled');
   assert.ok((await page.locator('[data-saving-throws]').innerText()).includes(locale==='ru-RU'?'Владение':'Proficient'));
   await page.screenshot({path:resolve(out,`${locale}-${name}-saves.png`)});
   await page.locator('[data-close]').tap();await page.locator('[data-tab=skills]').tap();
   assert.equal(await page.locator('.ae-skill-status').count(),18,'all skill statuses are explicit');
   await page.screenshot({path:resolve(out,`${locale}-${name}-skills.png`)});await page.locator('[data-close]').tap();
   test.status='pass';console.log(JSON.stringify({event:'viewport-pass',locale,name}));
  }
  await page.setViewportSize({width:390,height:844});await turn('search');await turn('reveal-roll');
  assert.ok(view.actions.some(a=>a.id==='accept-roll'),'after-roll acceptance window exists');
  assert.equal(await page.locator('[data-roll]').count(),0,'no repeat roll after reveal');
  assert.equal(await page.locator('.ae-roll-decision [data-action=accept-roll]').count(),1);
  const accepted=structuredClone(view.lastRoll);await page.locator('.ae-dice-mount canvas').waitFor({state:'visible'});
  const dieBox=await page.locator('.ae-dice-mount').boundingBox(),sceneBox=await page.locator('.ae-stage').boundingBox();
  assert.ok(dieBox.y>=sceneBox.y&&dieBox.y+dieBox.height<=sceneBox.y+sceneBox.height,'revealed animated die stays inside visible scene');
  await page.screenshot({path:resolve(out,`${locale}-post-roll.png`)});
  await turn('accept-roll');assert.equal(view.hero.inspiration,true,'accepting preserves Inspiration');
  await turn('travel:archive');await turn('object:pick_lock');await turn('reveal-roll');
  const firstResult=structuredClone(view.lastRoll);await turn('inspiration-reroll');
  report.rollDecisions.push({locale,accepted,firstResult,rerolled:structuredClone(view.lastRoll),inspiration:view.hero.inspiration});
  await page.locator('.ae-dice-mount canvas').waitFor({state:'visible'});await page.screenshot({path:resolve(out,`${locale}-rerolled.png`)});assert.equal(view.hero.inspiration,false);
  if(view.actions.some(a=>a.id==='accept-roll'))await turn('accept-roll');
  assert.equal(view.pendingRoll,undefined,'new roll is committed');
  assert.deepEqual(pageErrors,[]);assert.deepEqual(serverErrors,[]);console.log(JSON.stringify({event:'roll-flow-pass',locale}));await context.close();
 }
 // A second real session exercises the optional second-die control through a ranged attack made in melee (disadvantage).
 {
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,locale:'en-US'});
  const page=await context.newPage();let view=null,sync=0;const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('websocket',ws=>ws.on('framereceived',f=>{const m=JSON.parse(f.payload.toString());if(m.view){view=m.view;sync++;}if(m.type==='ERROR')errors.push(m.code);}));
  const turn=async id=>{const before=sync;const old=await page.locator('.ae-play').elementHandle();await page.locator(`[data-action="${id}"]`).first().tap();await wait(()=>sync>before,id);await wait(()=>old.evaluate(el=>!el.isConnected),'render '+id);await old.dispose();};
  await page.goto(`http://127.0.0.1:${port}`);await page.getByTestId('locale').selectOption('en-US');await page.getByTestId('world-new').tap();
  await page.getByTestId('hero-name').fill('Lada Starleaf');await page.getByTestId('world-prompt').fill('A ranger protecting travelers in a city of living constellations.');await page.locator('[name=classId]').selectOption('ranger');await page.getByTestId('forge').tap();await page.locator('.ae-play').waitFor({timeout:90000});await wait(()=>view,'ranger created');
  while(view.actions.some(a=>a.id.startsWith('pilot:proficiency:'))){await page.locator('[data-tab=hero]').tap();await turn(view.actions.find(a=>a.id.startsWith('pilot:proficiency:')).id);}
  const offered=id=>view.actions.some(a=>a.id===id);
  report.twoDice={status:'unproven',route:[]};
  for(const id of ['travel:forge','fight','move','attack']){
   if(!offered(id)){report.twoDice.boundary='Public action not offered: '+id;break;}
   await turn(id);report.twoDice.route.push(id);
  }
  if(offered('reveal-roll')){
   await turn('reveal-roll');report.twoDice.revealed=structuredClone(view.lastRoll);
   if(view.lastRoll?.rawFaces?.length===2&&offered('inspiration-reroll:2')){
    const first=view.lastRoll.rawFaces[0];
    const control=page.locator('.ae-roll-decision [data-action="inspiration-reroll:2"]');
    await control.scrollIntoViewIfNeeded();const box=await control.boundingBox();assert.ok(box.width>=44&&box.height>=44,'second-die control touch size');
    await page.screenshot({path:resolve(out,'two-dice-portrait.png')});
    await page.setViewportSize({width:667,height:375});await control.scrollIntoViewIfNeeded();await page.screenshot({path:resolve(out,'two-dice-landscape.png')});
    await turn('inspiration-reroll:2');assert.equal(view.lastRoll.rawFaces[0],first,'reroll second die preserves first');assert.equal(view.hero.inspiration,false);report.twoDice.rerolled=structuredClone(view.lastRoll);if(offered('accept-roll'))await turn('accept-roll');report.twoDice.status='pass';
   }else report.twoDice.boundary='This natural move/ranged attack did not produce a two-d20 result or second-die option.';
  }else report.twoDice.boundary??='No public reveal-roll was offered by this natural combat route.';
  assert.deepEqual(errors,[]);await context.close();
 }
 report.sourcesAtEnd=await sourceHashes();
 report.sourceChanges=sourcePaths.filter(path=>report.sourcesAtLaunch[path]!==report.sourcesAtEnd[path]);
 assert.deepEqual(report.sourceChanges,[],'sources remain stable during proof');
 report.status='pass';
}catch(error){report.status='failed';report.errors.push(error.stack);process.exitCode=1;}
finally{if(browser)await browser.close();server.kill('SIGTERM');await writeFile(resolve(out,'server.log'),logs);await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));}
