/** Browser → WebSocket → SQLite integration. Initial state is a retained level-7
 * encounter fixture. Every subsequent action, payment, roll and restore is live. */
import {browserExecutablePath} from './browser-path.mjs';
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import {resolve} from 'node:path';
import Database from 'better-sqlite3';
import {beginEncounter,createBalanceHero} from '../src/game.ts';
import {startSession} from '../src/session.ts';
import {openStore} from '../src/store.ts';
import {sealGrid} from '../src/tactical-lock.ts';
import {buildWorldRoster} from '../src/world-roster.ts';

const out=resolve('.local/solo-fireball',new Date().toISOString().replace(/[:.]/g,'-')+'-'+process.pid);
await mkdir(out,{recursive:true});
const file=resolve(out,'qa.sqlite'),report={scope:'Level 7 fixture, real Chrome, WebSocket, SQLite and RNG. No physical device or live voice.',cases:[],errors:[]};
openStore(file).close();
const db=new Database(file);
db.pragma('journal_mode = PERSIST');db.pragma('temp_store = MEMORY');
const cases=[['ru-RU','wizard',320,740],['en-US','sorcerer',390,844],['ru-RU','wizard',1366,900]];
for(const [locale,classId,width,height] of cases){
 const address={campaign_id:randomUUID(),player_id:randomUUID()};
 const cfg={locale,setting:'fantasy',strictDnd2024:true,heroName:locale==='ru-RU'?'Ива':'Ivy',archetype:'CASTER',classId,speciesId:'dwarf',backgroundId:'soldier',tone:'heroic',worldPrompt:locale==='ru-RU'?'Город хрустальных мостов':'City of crystal bridges',lines:'',veils:'',scope:'oneshot'};
 const low=min=>min;
 const state=beginEncounter(startSession(createBalanceHero('CASTER',7,low,0,{...cfg,worldRoster:buildWorldRoster(cfg,'proof-sphere')})),'low',low);
 sealGrid(address.campaign_id,state.enemy.tacticalScene);
 db.prepare('INSERT INTO campaigns(id,owner,state_version,state) VALUES (?,?,1,?)').run(address.campaign_id,address.player_id,JSON.stringify(state));
 report.cases.push({locale,classId,width,height,address,turns:[],screens:[]});
}
const net=createServer();await new Promise(r=>net.listen(0,'127.0.0.1',r));
const port=net.address().port;await new Promise(r=>net.close(r));
const url='http://127.0.0.1:'+port;
const server=spawn(process.execPath,['src/server.ts'],{env:{...process.env,PORT:String(port),AETHERION_DB:file,AETHERION_LLM_URL:'',AETHERION_SPEECH_URL:''},stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function wait(fn,label){
 for(let i=0;i<300;i++){if(await fn())return;await sleep(50);}
 throw new Error('Timeout: '+label);
}
let browser;
try{
 await wait(async()=>{if(server.exitCode!==null)throw Error('Server exited');try{return(await fetch(url+'/health')).ok}catch{return false}},'health');
 browser=await chromium.launch({executablePath:await browserExecutablePath(),headless:true,args:['--no-sandbox','--enable-webgl']});
 for(const c of report.cases){
  const {locale,classId,width,height,address}=c;
  const context=await browser.newContext({viewport:{width,height},isMobile:width<700,hasTouch:true,locale});
  const page=await context.newPage();page.setDefaultTimeout(12000);
  const read=()=>JSON.parse(db.prepare('SELECT state FROM campaigns WHERE id=?').get(address.campaign_id).state);
  const initial=read(),initialSlots=initial.pilot.sheet.slots.standard;
  let n=0,view,digest;
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('websocket',ws=>{
   ws.on('framesent',f=>{const m=JSON.parse(String(f.payload));if(m.type==='TURN'){c.turns.push(m.action);if(!digest||m.geometry_digest!==digest)report.errors.push('Missing or stale geometry binding');}});
   ws.on('framereceived',f=>{const m=JSON.parse(String(f.payload));if(m.type==='ERROR')report.errors.push(m.code);if(m.view){view=m.view;digest=m.geometry_digest;n++;}});
  });
  await page.addInitScript(({address,locale})=>{
   localStorage.setItem('aetherion.save',JSON.stringify(address));
   localStorage.setItem('aetherion.language',JSON.stringify(locale));
   localStorage.setItem('aetherion.preferences',JSON.stringify({music:false,speech:false}));
  },{address,locale});
  const click=async selector=>{
   const old=await page.locator('.ae-play').elementHandle(),before=n,sent=c.turns.length;
   await page.locator(selector).first().tap();
   await wait(()=>n>before,'server reply '+selector);await wait(()=>old.evaluate(e=>!e.isConnected),'render');
   await old.dispose();assert.equal(c.turns.length,sent+1);assert.deepEqual(report.errors,[]);
  };
  const capture=async name=>{
   await page.evaluate(()=>document.fonts.ready);
   const fileName=locale+'-'+width+'-'+name+'.png';c.screens.push(fileName);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no page overflow');
   await page.screenshot({path:resolve(out,fileName)});
  };
  try{
   await page.goto(url+'/#play');await page.locator('.ae-play').waitFor();
   const spell='[data-action="class:spell:'+classId+':fireball"]';
   await click(spell);
   assert.ok(view.actions.every(a=>a.aim||a.id.startsWith('class:aim:offset:')||a.id==='class:aim:cancel'));
   const panel=page.locator('[data-fireball-aim]').first();
   const confirm=panel.locator('[data-aim-confirm]');
   const chosen=async()=>{
    const id=await confirm.getAttribute('data-action');
    const action=view.actions.find(a=>a.id===id);
    assert.ok(action?.aim);return action;
   };
   assert.equal((await chosen()).aim.casterHit,false);
   await panel.locator('h3').scrollIntoViewIfNeeded();await capture('preview');
   await panel.locator('[data-aim-step="-1"]').tap();
   assert.equal((await chosen()).aim.casterHit,true);
   assert.ok(await panel.locator('.ae-aim-warning').isVisible());await capture('danger');
   await click('[data-action="class:aim:offset:5:0"]');
   await click('[data-action="class:aim:offset:5:5"]');
   const shifted=await chosen();
   assert.equal(shifted.aim.sideFt,5);assert.equal(shifted.aim.heightFt,5);
   const movedAt=n;await page.reload();await wait(()=>n>movedAt,'resume off-axis preview');await panel.waitFor();
   assert.equal((await chosen()).aim.sideFt,5);assert.equal((await chosen()).aim.heightFt,5);
   assert.deepEqual(read().pilot.sheet.slots.standard,initialSlots);
   assert.ok(!read().pending);await capture('plane');
   await click('[data-action="class:aim:cancel"]');
   assert.deepEqual(read().pilot.sheet.slots.standard,initialSlots);
   assert.equal(read().enemy.round,initial.enemy.round);
   await click(spell);
   const before=n;await page.reload();await wait(()=>n>before,'resume aiming');await panel.waitFor();
   await panel.locator('[data-aim-slot]').selectOption('4:standard');
   const awaitId=await confirm.getAttribute('data-action');assert.equal((await chosen()).aim.casterHit,false);
   assert.equal((await chosen()).aim.slotLevel,4);
   await confirm.scrollIntoViewIfNeeded();await capture('choice');
   await click('[data-aim-confirm]');assert.equal(c.turns.at(-1),awaitId);
   const paid=read();
   assert.equal(paid.pilot.sheet.slots.standard[3],initialSlots[3]-1);
   assert.equal(paid.classCombat.pending.fireballBurst.dice.length,9);
   assert.equal(paid.enemy.hp,initial.enemy.hp);
   assert.equal(view.actions.length,1);assert.equal(view.actions[0].id,'roll');
   const prev=n;await page.reload();await wait(()=>n>prev,'resume roll');
   assert.deepEqual(read().classCombat.pending,paid.classCombat.pending);
   await click('[data-action="roll"],[data-roll]');
   const result=read();assert.ok(result.enemy?.hp<initial.enemy.hp||result.lastBattle);
   assert.equal(result.pending,undefined);assert.equal(result.classCombat.pending,undefined);
   assert.deepEqual(result.pilot.sheet.slots.standard,paid.pilot.sheet.slots.standard);
   c.outcome={centerFt:paid.classCombat.pending.fireballBurst.aim.centerFt,roll:paid.pending.damage,hpBefore:initial.enemy.hp,hpAfter:result.enemy?.hp??0};
   assert.deepEqual(report.errors,[]);await capture('result');
   c.passed=true;
  }catch(e){await capture('failure');throw e}
  finally{await context.close();}
 }
 report.status='pass';
}catch(e){report.errors.push(String(e));report.status='fail';process.exitCode=1;}
finally{
 await browser?.close();server.kill();db.close();
 for(const c of report.cases)delete c.address;
 await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2));
 console.log(JSON.stringify({out,status:report.status,errors:report.errors,cases:report.cases.map(c=>[c.locale,c.width,c.passed,c.turns])}));
}
