/** Real phone-sized Chrome proof of immutable HP advancement via the Hero sheet.
 * Fixtures use production character creation, earned milestone and rest reducers;
 * every displayed choice, RNG result, WebSocket TURN and persisted result is real.
 * All QA data and screenshots remain in a fresh retained directory. */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import {resolve} from 'node:path';
import {chromium} from 'playwright-core';
import Database from 'better-sqlite3';
import {browserExecutablePath} from './browser-path.mjs';
import {createGame,milestone,modifier} from '../src/game.ts';
import {startSession,sessionAct,sessionView} from '../src/session.ts';
import {openStore} from '../src/store.ts';
import {buildWorldRoster} from '../src/world-roster.ts';

const root=resolve(import.meta.dirname,'..');
const out=resolve(root,'.local','dice-hp-browser',new Date().toISOString().replace(/[:.]/g,'-')+'-'+process.pid);
await mkdir(out,{recursive:true});
const file=resolve(out,'qa.sqlite');
const report={status:'running',out,boundary:'Real local Chrome, WebSocket, authoritative RNG, SQLite and WebGL at390x844 mobile touch emulation. No player database, physical phone, microphone or owner acceptance.',cases:[],errors:[]};
const sourcePaths=['scripts/dice-hp-browser-proof.mjs','src/classes.ts','src/progression.ts','src/game.ts','web/play.js','web/app.js','web/dice.js','web/dice-polyhedra.js'];
const sourceHashes=async()=>Object.fromEntries(await Promise.all(sourcePaths.map(async path=>[path,createHash('sha256').update(await readFile(resolve(root,path))).digest('hex')])));
report.sourcesAtLaunch=await sourceHashes();
openStore(file).close();
const db=new Database(file);db.pragma('journal_mode=PERSIST');db.pragma('temp_store=MEMORY');
const fixtures=[];
for(const [locale,classId,archetype,method] of [['ru-RU','fighter','STRIKER','roll'],['en-US','wizard','CASTER','fixed']]){
 const address={campaign_id:randomUUID(),player_id:randomUUID()};
 const config={locale,classId,archetype,strictDnd2024:true,setting:'fantasy',heroName:locale==='ru-RU'?'Ива':'Ivy',speciesId:'elf',backgroundId:'guard',originBonuses:{str:2,wis:1},tone:'heroic',scope:'campaign',worldPrompt:locale==='ru-RU'?'Город хрустальных мостов':'City of crystal bridges',lines:'',veils:''};
 let state=startSession(createGame({...config,worldRoster:buildWorldRoster(config,'hp-proof-'+locale)}));
 const startingMax=state.hero.maxHp;
 milestone(state,'hp-browser-earned-level',100);
 state=sessionAct(state,'short-rest',undefined,()=>{throw Error('Fixture rest cannot invent an unrequested die');});
 assert.equal(state.hero.level,2);assert.equal(state.hero.maxHp,startingMax,'no HP awarded before player choice');
 assert.deepEqual(state.pilot.sheet.hitPointChoices,[{classId,level:2,method:'pending'}]);
 assert.equal(sessionView(state).actions.filter(a=>a.id.startsWith('pilot:hp:')).length,2);
 db.prepare('INSERT INTO campaigns(id,owner,state_version,state) VALUES(?,?,?,?)').run(address.campaign_id,address.player_id,state.version,JSON.stringify(state));
 fixtures.push({address,locale,classId,method,initial:structuredClone(state)});
}
const listener=createServer();await new Promise(done=>listener.listen(0,'127.0.0.1',done));
const port=listener.address().port;await new Promise(done=>listener.close(done));
const base='http://127.0.0.1:'+port;
const server=spawn(process.execPath,['src/server.ts'],{cwd:root,env:{...process.env,PORT:String(port),AETHERION_DB:file,AETHERION_LAN:'0',AETHERION_HOST:'127.0.0.1',AETHERION_WIFI_HOST:'',AETHERION_LLM_URL:'',AETHERION_SPEECH_URL:''},stdio:['ignore','pipe','pipe']});
let logs='';for(const stream of [server.stdout,server.stderr])stream.on('data',data=>{logs+=String(data);});
const pause=ms=>new Promise(done=>setTimeout(done,ms));
async function wait(check,label){for(let i=0;i<300;i++){if(await check())return;await pause(50);}throw Error('Timeout: '+label);}
let browser;
try{
 await wait(async()=>{if(server.exitCode!==null)throw Error('QA server exited: '+server.exitCode);try{return(await fetch(base+'/health')).ok;}catch{return false;}},'QA server health');
 browser=await chromium.launch({executablePath:await browserExecutablePath(),headless:true,args:['--no-sandbox','--enable-webgl']});
 report.browser=browser.version();
 for(const fixture of fixtures){
  const {address,locale,classId,method,initial}=fixture;
  const result={locale,classId,method,viewport:{width:390,height:844},screens:[],turns:[],pageErrors:[],serverErrors:[]};report.cases.push(result);
  const context=await browser.newContext({viewport:result.viewport,locale,isMobile:true,hasTouch:true,reducedMotion:'no-preference'});
  const page=await context.newPage();page.setDefaultTimeout(15000);
  let view,replies=0;
  const read=()=>db.prepare('SELECT state,state_version FROM campaigns WHERE id=?').get(address.campaign_id);
  page.on('pageerror',error=>result.pageErrors.push(error.message));
  page.on('websocket',socket=>{
   socket.on('framesent',frame=>{const packet=JSON.parse(String(frame.payload));if(packet.type==='TURN')result.turns.push({action:packet.action,turnId:packet.turn_id});});
   socket.on('framereceived',frame=>{const packet=JSON.parse(String(frame.payload));if(packet.type==='ERROR')result.serverErrors.push(packet.code);if(packet.view){view=packet.view;replies++;}});
  });
  await page.addInitScript(({address,locale})=>{
   localStorage.setItem('aetherion.save',JSON.stringify(address));
   localStorage.setItem('aetherion.language',JSON.stringify(locale));
   localStorage.setItem('aetherion.preferences',JSON.stringify({music:false,speech:false}));
  },{address,locale});
  const capture=async name=>{
   await page.evaluate(()=>document.fonts.ready);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no page horizontal overflow');
   const nameOnDisk=locale+'-'+method+'-'+name+'.png';
   await page.screenshot({path:resolve(out,nameOnDisk)});result.screens.push(nameOnDisk);
  };
  const touchBounds=async locator=>{
   await locator.scrollIntoViewIfNeeded();
   await locator.evaluate(el=>el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));
   const bounds=await locator.evaluate(el=>{const rect=el.getBoundingClientRect(),hit=document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2);return {width:rect.width,height:rect.height,left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom,receivesInput:!!hit&&el.contains(hit)};});
   assert.ok(bounds.width>=44&&bounds.height>=44&&bounds.left>=0&&bounds.right<=390&&bounds.top>=0&&bounds.bottom<=844&&bounds.receivesInput,'reachable touch-sized control: '+JSON.stringify(bounds));
   return bounds;
  };
  try{
   await page.goto(base+'/#play');await page.locator('.ae-play').waitFor();await wait(()=>view,'RESUME view');
   assert.equal(view.hero.level,2);assert.equal(view.hero.maxHp,initial.hero.maxHp);
   const savedBefore=read();
   result.heroControl=await touchBounds(page.locator('[data-tab="hero"]'));
   assert.match(await page.locator('[data-tab="hero"]').innerText(),/◆/,'Hero tab advertises the pending player decision');
   await page.locator('[data-tab="hero"]').tap();
   const sheet=page.getByRole('dialog');await sheet.waitFor();
   const offered=sheet.locator('[data-action^="pilot:hp:"]');
   assert.equal(await offered.count(),2,'Hero sheet offers the real die and fixed HP');
   result.labels=await offered.allTextContents();
   if(locale==='ru-RU'){assert.ok(result.labels.some(label=>/бросить d10/.test(label)));assert.ok(result.labels.some(label=>/фиксированно/.test(label)));}
   else {assert.ok(result.labels.some(label=>/roll d6/.test(label)));assert.ok(result.labels.some(label=>/fixed/.test(label)));}
   const action=`pilot:hp:${classId}:2:${method}`,choice=sheet.locator(`[data-action="${action}"]`);
   result.choiceControl=await touchBounds(choice);
   await capture('hero-choice');
   assert.deepEqual(read(),savedBefore,'opening and scrolling Hero sheet do not mutate SQLite');
   assert.equal(result.turns.length,0);
   const old=await page.locator('.ae-play').elementHandle(),beforeReplies=replies;
   await choice.tap();await wait(()=>replies>beforeReplies,'HP choice reply');await wait(()=>old.evaluate(el=>!el.isConnected),'HP choice render');await old.dispose();
   assert.deepEqual(result.turns.map(turn=>turn.action),[action],'one direct choice sends exactly one TURN');
   const saved=read(),state=JSON.parse(saved.state),decision=state.pilot.sheet.hitPointChoices.find(entry=>entry.classId===classId&&entry.level===2);
   assert.equal(decision.method,method);assert.equal(saved.state_version,savedBefore.state_version+1);
   const con=modifier(initial.pilot.sheet.abilities.con),die=classId==='fighter'?10:6;
   result.authority={method,die,constitutionModifier:con,beforeMax:initial.hero.maxHp,afterMax:state.hero.maxHp,...(method==='roll'?{face:decision.face}:{})};
   if(method==='roll'){
    assert.ok(Number.isInteger(decision.face)&&decision.face>=1&&decision.face<=die);
    assert.deepEqual(state.lastRoll.dice,[{sides:die,value:decision.face}]);
    assert.deepEqual(view.lastRoll.dice,state.lastRoll.dice,'public receipt matches SQLite');
    assert.equal(state.hero.maxHp-initial.hero.maxHp,Math.max(1,decision.face+con));
    const mount=page.locator('.ae-dice-mount[data-dice-renderer="webgl"]');
    await mount.waitFor({state:'visible'});await mount.scrollIntoViewIfNeeded();
    await wait(()=>mount.evaluate(el=>el.dataset.diceSettled==='true'),'actual 3D die settled');
    result.dice=await mount.evaluate(el=>new Promise(done=>requestAnimationFrame(()=>{
     const canvas=el.querySelector('canvas'),gl=canvas?.getContext('webgl2')||canvas?.getContext('webgl');let coloredPixels=0;
     if(gl&&!gl.isContextLost()){
      const width=gl.drawingBufferWidth,height=gl.drawingBufferHeight,bytes=new Uint8Array(width*height*4);
      gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,bytes);
      for(let i=0;i<bytes.length;i+=4)if(bytes[i+3]>8&&bytes[i]+bytes[i+1]+bytes[i+2]>20)coloredPixels++;
     }
     const rect=canvas?.getBoundingClientRect();
     done({sides:el.dataset.diceSides,results:el.dataset.diceResults,settled:el.dataset.diceSettled,renderer:el.dataset.diceRenderer,physics:el.dataset.dicePhysics,replay:el.dataset.diceReplay,asset:el.dataset.diceAsset,calls:Number(el.dataset.diceCalls),contextAlive:!!gl&&!gl.isContextLost(),coloredPixels,canvasLabel:canvas?.getAttribute('aria-label'),visible:!!rect&&rect.width>0&&rect.height>0&&rect.top<innerHeight&&rect.bottom>0});
    })));
    assert.equal(result.dice.sides,'d'+die,'visible polyhedron uses the actual class die');
    assert.equal(result.dice.results,String(decision.face),'settled geometric face equals authoritative saved face');
    assert.equal(result.dice.physics,'rapier');assert.equal(result.dice.replay,'presim-remap');
    assert.ok(result.dice.contextAlive&&result.dice.visible&&result.dice.calls>0&&result.dice.coloredPixels>100,'actual visible WebGL pixels, not fallback');
    assert.match(result.dice.canvasLabel,new RegExp('d'+die+': '+decision.face));
    const math=await page.locator('.ae-roll-math').innerText();
    assert.match(math,new RegExp('d'+die));assert.doesNotMatch(math,/d20|(?:СЛ|DC)\s*0/,'HP growth is not shown as a DC0 D20 test');
    result.math=math;
   }else{
    assert.equal(state.lastRoll,undefined);assert.equal(view.lastRoll,undefined);
    assert.equal(await page.locator('.ae-dice-mount').count(),0,'fixed HP never invents a die');
    assert.equal(state.hero.maxHp-initial.hero.maxHp,Math.max(1,4+con));
   }
   assert.equal(view.actions.some(action=>action.id.startsWith('pilot:hp:')),false,'resolved choice is no longer offered');
   assert.equal(view.actions.some(action=>action.id.startsWith('inspiration-reroll')),false,'no free or Inspiration HP reroll');
   await capture('result');
   const priorReplies=replies;
   await page.reload();await page.locator('.ae-play').waitFor();await wait(()=>replies>priorReplies,'RESUME after reload');
   assert.equal(view.hero.maxHp,state.hero.maxHp);assert.equal(view.hero.hp,state.hero.hp);
   assert.deepEqual(read(),saved,'reload does not reroll or change persisted HP');
   await page.locator('[data-tab="hero"]').tap();await page.getByRole('dialog').waitFor();
   assert.equal(await page.getByRole('dialog').locator('[data-action^="pilot:hp:"]').count(),0,'Hero sheet cannot replay settled HP choice');
   await capture('reloaded-hero');
   assert.deepEqual(result.pageErrors,[]);assert.deepEqual(result.serverErrors,[]);result.status='pass';
  }catch(error){result.status='fail';result.error=String(error);try{await capture('failure');}catch(captureError){result.captureError=String(captureError);}throw error;}
  finally{await context.close();}
 }
 report.sourcesAtEnd=await sourceHashes();
 assert.deepEqual(report.sourcesAtEnd,report.sourcesAtLaunch,'proof must run against stable integrated source');
 report.status='pass';
}catch(error){report.status='fail';report.errors.push(String(error));process.exitCode=1;}
finally{
 await browser?.close();
 if(server.exitCode===null)await new Promise(done=>{server.once('exit',done);server.kill('SIGTERM');});
 db.close();
 await writeFile(resolve(out,'server.log'),logs);
 await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2));
 console.log(JSON.stringify({out,status:report.status,errors:report.errors,cases:report.cases.map(({locale,method,status,error})=>({locale,method,status,error}))}));
}
