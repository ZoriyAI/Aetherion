/** Tabletop declaration → WebSocket → SQLite integration. The owner replaced
 * coordinate aiming with words, explicit consequences and real dice. Retained
 * level-7 encounter fixtures only initialize the isolated campaigns; every
 * subsequent declaration, payment, roll, restore and GM render is real. */
import {browserExecutablePath} from './browser-path.mjs';
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import {resolve} from 'node:path';
import Database from 'better-sqlite3';
import {beginEncounter,createBalanceHero} from '../src/game.ts';
import {startSession} from '../src/session.ts';
import {openStore} from '../src/store.ts';
import {sealGrid} from '../src/tactical-lock.ts';
import {hydrateSoloGrid} from '../src/solo-grid.ts';
import {tableText} from '../web/shared-locale.js';
import {buildWorldRoster} from '../src/world-roster.ts';

const out=resolve('.local/solo-fireball',new Date().toISOString().replace(/[:.]/g,'-')+'-'+process.pid);
await mkdir(out,{recursive:true});
const keeperModel=await readFile(new URL('../web/assets/gm_elder_head.glb',import.meta.url));
const file=resolve(out,'qa.sqlite'),report={model:{bytes:keeperModel.length,sha256:createHash('sha256').update(keeperModel).digest('hex')},scope:'Level 7 retained fixtures; actual loaded GM WebGL, words-first RU/EN tabletop declarations, real Chrome, WebSocket, SQLite and RNG. No physical device, native UE or actual microphone/speech proof.',cases:[],errors:[]};
report.sources={};
for(const path of ['scripts/solo-fireball-proof.mjs','web/play.js','web/play.css','web/app.js','web/keeper.js','web/keeper-source.js','web/ui.generated.js']){
 report.sources[path]=createHash('sha256').update(await readFile(resolve(path))).digest('hex');
}
openStore(file).close();
const db=new Database(file);
db.pragma('journal_mode = PERSIST');db.pragma('temp_store = MEMORY');
const cases=[['ru-RU','wizard',320,740,'baseline'],['en-US','sorcerer',390,844,'baseline'],['ru-RU','wizard',1366,900,'baseline'],...['ru-RU','en-US'].flatMap(locale=>['self','ally','both','objects'].map(scenario=>[locale,'wizard',320,740,scenario]))];
for(const [locale,classId,width,height,scenario] of cases){
 const address={campaign_id:randomUUID(),player_id:randomUUID()};
 const cfg={locale,setting:'fantasy',strictDnd2024:true,heroName:locale==='ru-RU'?'Ива':'Ivy',archetype:'CASTER',classId,speciesId:'dwarf',backgroundId:'soldier',tone:'heroic',worldPrompt:locale==='ru-RU'?'Город хрустальных мостов':'City of crystal bridges',lines:'',veils:'',scope:'oneshot'};
 const low=min=>min;
 const state=beginEncounter(startSession(createBalanceHero('CASTER',7,low,0,{...cfg,worldRoster:buildWorldRoster(cfg,'proof-sphere')})),'low',low);
 if(scenario==='ally'||scenario==='both')state.npcs[0].helped=true;
 const scene=hydrateSoloGrid(state);
 if(scene.tokens.ally){scene.tokens.ally.x=scenario==='ally'?25:0;scene.tokens.ally.name=locale==='ru-RU'?'Лира, хранительница моста':'Lira, keeper of the bridge';}
 if(scenario==='objects')scene.flammables.push({id:'cloth',labelRu:'Ткань',labelEn:'Cloth',x:60,y:0,z:0,wornOrCarried:false,ignited:false});
 sealGrid(address.campaign_id,scene);
 db.prepare('INSERT INTO campaigns(id,owner,state_version,state) VALUES (?,?,1,?)').run(address.campaign_id,address.player_id,JSON.stringify(state));
 report.cases.push({locale,classId,width,height,scenario,address,turns:[],messages:[],screens:[],keeperLoads:[],keeperFrames:[]});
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
 report.browser=browser.version();
 for(const c of report.cases){
  const {locale,classId,width,height,scenario,address}=c;
  const context=await browser.newContext({viewport:{width,height},isMobile:width<700,hasTouch:true,locale});
  const page=await context.newPage();page.setDefaultTimeout(12000);
  const read=()=>JSON.parse(db.prepare('SELECT state FROM campaigns WHERE id=?').get(address.campaign_id).state);
  const initial=read(),initialSlots=initial.pilot.sheet.slots.standard;
  let n=0,view,digest;
  const pendingModelReads=new Set();
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('response',response=>{
   if(new URL(response.url()).pathname!=='/assets/gm_elder_head.glb')return;
   const readBody=(async()=>{
    try{const bytes=await response.body();c.keeperLoads.push({status:response.status(),bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});}
    catch(error){report.errors.push('GM model response: '+error.message);}
   })();
   pendingModelReads.add(readBody);
   void readBody.finally(()=>pendingModelReads.delete(readBody));
  });
  page.on('websocket',ws=>{
   ws.on('framesent',f=>{const m=JSON.parse(String(f.payload));if(m.type==='TURN'){c.turns.push(m.action);c.messages.push({action:m.action,...(m.text?{text:m.text}:{})});if(!digest||m.geometry_digest!==digest)report.errors.push('Missing or stale geometry binding');}});
   ws.on('framereceived',f=>{const m=JSON.parse(String(f.payload));if(m.type==='ERROR')report.errors.push(m.code);if(m.view){
    view=m.view;digest=m.geometry_digest;n++;
    // Exact damage/resource assertions below read this isolated server's
    // private retained SQLite. The player protocol must never expose HP or
    // enemy save modifiers just to make a proof runner convenient.
    if(view.strictDnd2024&&view.enemy){
     if(view.enemy.hp!==null||view.enemy.maxHp!==null||typeof view.enemy.alive!=='boolean'||!['unharmed','wounded','bloodied','defeated'].includes(view.enemy.health))report.errors.push('Strict player reply disclosed enemy HP or omitted public health');
     if(view.enemy.minion&&(view.enemy.minion.hp!==null||view.enemy.minion.maxHp!==null||view.enemy.minion.ac!==null))report.errors.push('Strict player reply disclosed minion statistics');
    }
    for(const roll of [view.pendingRoll,view.lastRoll])if(view.strictDnd2024&&roll?.roller==='enemy'&&(roll.bonus!==null||('total'in roll&&roll.total!==null)))report.errors.push('Strict player reply disclosed enemy save modifier/total');
   }});
  });
  await page.addInitScript(({address,locale})=>{
   localStorage.setItem('aetherion.save',JSON.stringify(address));
   localStorage.setItem('aetherion.language',JSON.stringify(locale));
   localStorage.setItem('aetherion.preferences',JSON.stringify({music:false,speech:false}));
  },{address,locale});
  const click=async selector=>{
   await keeperFrame('before-input '+selector);await Promise.all([...pendingModelReads]);
   const old=await page.locator('.ae-play').elementHandle(),before=n,sent=c.turns.length;
   // The same bounded allowance as smoke.mjs: a cold GM WebGL remount
   // can delay pointer acknowledgement; all state/one-turn checks still run.
   await page.locator(selector).first().tap({timeout:45000});
   await wait(()=>n>before,'server reply '+selector);await wait(()=>old.evaluate(e=>!e.isConnected),'render');
   await old.dispose();assert.equal(c.turns.length,sent+1);assert.deepEqual(report.errors,[]);
  };
  // Read the actual renderer's framebuffer after its animation callback. Never
  // replace the model, renderer, input handlers, RNG or dice for a screenshot.
  const keeperFrame=async label=>{
   await wait(()=>c.keeperLoads.some(load=>load.status===200&&load.sha256===report.model.sha256),'actual GM GLB response '+label);
   await page.locator('.ae-keeper-host .keeper-artwork[data-renderer="webgl"][data-face-gate="watching"] canvas').waitFor({state:'visible'});
   await wait(()=>page.locator('.ae-keeper-host .keeper-artwork[data-renderer="webgl"] canvas').evaluate(el=>Number(getComputedStyle(el).opacity)>=.99),'GM visible opacity '+label);
   const frame=await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>{
    const artwork=document.querySelector('.ae-keeper-host .keeper-artwork'),canvas=artwork?.querySelector('canvas');
    if(!canvas){resolve({ready:false});return;}
    const rect=canvas.getBoundingClientRect(),style=getComputedStyle(canvas);
    const visibleWidth=Math.max(0,Math.min(innerWidth,rect.right)-Math.max(0,rect.left));
    const visibleHeight=Math.max(0,Math.min(innerHeight,rect.bottom)-Math.max(0,rect.top));
    const gl=canvas.getContext('webgl2')||canvas.getContext('webgl');
    let coloredPixels=0;
    if(gl&&!gl.isContextLost()){
     const bytes=new Uint8Array(gl.drawingBufferWidth*gl.drawingBufferHeight*4);
     gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,bytes);
     for(let i=0;i<bytes.length;i+=4)if(bytes[i+3]>8&&bytes[i]+bytes[i+1]+bytes[i+2]>20)coloredPixels++;
    }
    resolve({ready:artwork.dataset.renderer==='webgl'&&artwork.dataset.faceGate==='watching',renderer:artwork.dataset.renderer,faceGate:artwork.dataset.faceGate,opacity:Number(style.opacity),width:rect.width,height:rect.height,visibleWidth,visibleHeight,visibleFraction:rect.width*rect.height?visibleWidth*visibleHeight/(rect.width*rect.height):0,contextAlive:!!gl&&!gl.isContextLost(),coloredPixels});
   })));
   assert.ok(frame.ready&&frame.contextAlive&&frame.opacity>=.99,'real loaded GM WebGL ready: '+label+' '+JSON.stringify(frame));
   assert.ok(frame.visibleWidth>=70&&frame.visibleHeight>=70&&frame.visibleFraction>=.8,'GM face is visibly inside the screenshot: '+label+' '+JSON.stringify(frame));
   assert.ok(frame.coloredPixels>100,'actual rendered GM pixels: '+label+' '+JSON.stringify(frame));
   await Promise.all([...pendingModelReads]);
   c.keeperFrames.push({label,...frame});return frame;
  };
  const centerInScrollport=async locator=>{
   await locator.scrollIntoViewIfNeeded();
   await locator.evaluate(el=>{
    let port=el.parentElement;
    while(port){const style=getComputedStyle(port);if(/auto|scroll/.test(style.overflowY)&&port.scrollHeight>port.clientHeight+2)break;port=port.parentElement;}
    if(!port)return;
    const rect=el.getBoundingClientRect(),bounds=port.getBoundingClientRect();
    const safeBottom=Math.min(innerHeight,bounds.bottom)-(port.classList.contains('ae-scroll-fade')?24:0)-4;
    const safeTop=Math.max(0,bounds.top)+4;
    port.scrollBy({top:(rect.top+rect.bottom-safeTop-safeBottom)/2,behavior:'instant'});
   });
  };
  const visibleBounds=async locator=>locator.evaluate(el=>{
   const rect=el.getBoundingClientRect(),clip={left:0,right:innerWidth,top:0,bottom:innerHeight};
   for(let ancestor=el.parentElement;ancestor;ancestor=ancestor.parentElement){
    const style=getComputedStyle(ancestor),bounds=ancestor.getBoundingClientRect();
    if(/auto|scroll|hidden|clip/.test(style.overflowY)){clip.top=Math.max(clip.top,bounds.top);clip.bottom=Math.min(clip.bottom,bounds.bottom-(ancestor.classList.contains('ae-scroll-fade')?24:0));}
    if(/auto|scroll|hidden|clip/.test(style.overflowX)){clip.left=Math.max(clip.left,bounds.left);clip.right=Math.min(clip.right,bounds.right);}
   }
   return {rect:{left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom,width:rect.width,height:rect.height},clip};
  });
  const pendingDie=async()=>{
   const die=page.locator('.ae-dice-mount[data-dice-renderer="webgl"][data-dice-asset="blender-glb"] canvas');
   await die.waitFor({state:'visible'});await die.scrollIntoViewIfNeeded();
   const bounds=await visibleBounds(die),center={x:(bounds.rect.left+bounds.rect.right)/2,y:(bounds.rect.top+bounds.rect.bottom)/2};
   assert.ok(center.x>=bounds.clip.left&&center.x<=bounds.clip.right&&center.y>=bounds.clip.top&&center.y<=bounds.clip.bottom,'center of the actual loaded WebGL die canvas is inside the unfaded scrollport');
   const rendered=await die.evaluate(canvas=>new Promise(resolve=>requestAnimationFrame(()=>{
    const host=canvas.parentElement,gl=canvas.getContext('webgl2')||canvas.getContext('webgl');let coloredPixels=0;
    if(gl&&!gl.isContextLost()){
     const width=Math.min(64,gl.drawingBufferWidth),height=Math.min(64,gl.drawingBufferHeight),bytes=new Uint8Array(width*height*4);
     gl.readPixels(Math.floor((gl.drawingBufferWidth-width)/2),Math.floor((gl.drawingBufferHeight-height)/2),width,height,gl.RGBA,gl.UNSIGNED_BYTE,bytes);
     for(let i=0;i<bytes.length;i+=4)if(bytes[i+3]>8&&bytes[i]+bytes[i+1]+bytes[i+2]>20)coloredPixels++;
    }
    resolve({renderer:host.dataset.diceRenderer,asset:host.dataset.diceAsset,calls:Number(host.dataset.diceCalls),contextAlive:!!gl&&!gl.isContextLost(),coloredPixels});
   })));
   assert.ok(rendered.contextAlive&&rendered.calls>0&&rendered.coloredPixels>0,'pending die is rendered by the real loaded GLB WebGL scene');
   (c.pendingDice??=[]).push({center,...bounds,...rendered});
  };
  const capture=async name=>{
   await page.evaluate(()=>document.fonts.ready);
   if(name==='pending-dice')await pendingDie();
   await keeperFrame(name);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no page overflow');
   const fileName=locale+'-'+width+'-'+scenario+'-'+name+'.png';
   await page.screenshot({path:resolve(out,fileName)});c.screens.push(fileName);
  };
  const say=async text=>{
   await page.locator('.ae-say input[name="intent"]').fill(text);
   const sent=c.messages.length;await click('.ae-say button[type="submit"]');
   assert.deepEqual(c.messages[sent],{action:'say',text},'free declaration goes through actual TURN text');
  };
  const noArcade=async()=>{
   assert.equal(await page.locator('.ae-play input[type="range"],.ae-play [role="slider"],[data-aim-map],[data-aim-range],[data-aim-coordinate],[data-aim-step],[data-aim-offset],.ae-aim-chart,.ae-aim-offsets').count(),0,'no arcade aim, range, map or XYZ controls');
   const panelText=await page.locator('[data-spell-declaration]').textContent();
   assert.doesNotMatch(panelText,/\b[XYZ]\s*[=:·]|\b(?:X|Y|Z)\s*[−+]?\d/u,'no axis coordinates in tabletop choices');
   const controls=page.locator('.ae-say input[name="intent"],.ae-say button[type="submit"],[data-mic]');
   assert.equal(await controls.count(),3,'text and microphone remain present during declarations');
   for(const control of await controls.all()){assert.ok(await control.isVisible());assert.ok(await control.isEnabled());}
  };
  const unchangedResources=()=>{
   const state=read();
   assert.deepEqual(state.pilot.sheet.slots.standard,initialSlots,'no slot payment before confirmation');
   assert.equal(state.pending,undefined,'no premature public die');
   assert.equal(state.classCombat?.pending,undefined,'no premature hidden spell dice');
   assert.deepEqual(state.lastRoll,initial.lastRoll,'no premature resolved die');
   assert.equal(state.hero.hp,initial.hero.hp,'no premature self damage');
   assert.equal(state.enemy.hp,initial.enemy.hp,'no premature target damage');
   assert.deepEqual(state.enemy.tacticalScene.flammables,initial.enemy.tacticalScene.flammables,'no premature ignition');
   assert.equal(state.enemy.round,initial.enemy.round,'declaration does not advance combat');
   if(state.classCombat)assert.equal(state.classCombat.normalActions,1,'declaration preserves the action');
   return state;
  };
  const panel=page.locator('[data-spell-declaration]').first();
  const confirm=panel.locator('[data-declaration-confirm]');
  const chosen=async()=>{
   const id=await panel.locator('[data-declaration-option][aria-pressed="true"]').getAttribute('data-declaration-option'),action=view.actions.find(a=>a.id===id);
   assert.ok(action?.aim,'declaration binds an offered server outcome');return action;
  };
  const phrase=scenario==='objects'?(locale==='ru-RU'?'Поджигаю Ткань':'Ignite the Cloth'):(locale==='ru-RU'?'Бросаю огненный шар за врагов, не задень союзников':"Cast fireball behind the enemies, don't hit allies");
  const chooseOutcome=async()=>{
   const offered=await panel.locator('[data-declaration-option]').evaluateAll(buttons=>buttons.map(button=>button.getAttribute('data-declaration-option')));
   const selected=view.actions.find(a=>offered.includes(a.id)&&a.aim?.slotLevel===3&&a.aim.pool==='standard'&&
    (scenario==='objects'?!a.aim.targets.length&&a.aim.ignitions?.includes('cloth'):
     a.aim.targets.includes('main')&&a.aim.targets.includes('self')===(scenario==='self'||scenario==='both')&&a.aim.targets.includes('ally')===(scenario==='ally'||scenario==='both')));
   assert.ok(selected,'offered words describe '+scenario+' outcome');
   const before=read(),sent=c.turns.length;
   const option=panel.locator('[data-declaration-option="'+selected.id+'"]');
   await option.tap({timeout:45000});
   assert.equal(await option.getAttribute('aria-pressed'),'true','explicit phrase selected');
   assert.equal((await chosen()).id,selected.id);
   assert.equal(await confirm.isEnabled(),true);
   assert.equal(c.turns.length,sent,'choosing a consequence phrase sends no TURN');
   assert.deepEqual(read(),before,'local phrase selection changes no SQLite state');
   unchangedResources();return selected;
  };
  try{
   await page.goto(url+'/#play');await page.locator('.ae-play').waitFor();
   await capture('combat-before-declaration');
   const spell='[data-action="class:spell:'+classId+':fireball"]';
   await click(spell);await panel.waitFor();
   await noArcade();unchangedResources();
   assert.equal(await confirm.isDisabled(),true,'unknown place cannot be confirmed without a declaration or choice');
   // The first question is captured before scrolling any consequence options.
   await capture('gm-asks-before-options-scroll');
   await say(phrase);await panel.waitFor();
   assert.ok(read().classCombat.fireballAim.suggestedActionId,'RU/EN free declaration only proposes an offered outcome');
   unchangedResources();await noArcade();
   c.declaration={text:phrase,suggestedActionId:read().classCombat.fireballAim.suggestedActionId};
   if(scenario==='baseline'){
    assert.equal((await chosen()).aim.casterHit,false);
    await capture('spoken-proposal');
    await say(locale==='ru-RU'?'Да':'Yes');
    unchangedResources();
    assert.equal(read().classCombat.fireballAim.suggestedActionId,undefined,'a bare spoken affirmation cannot confirm or reuse a stale proposal');
    assert.equal(await confirm.isDisabled(),true,'clarification needs a fresh explicit declaration or choice');
    await say(phrase);unchangedResources();
    await click('[data-action="class:aim:cancel"]');
    unchangedResources();
    assert.equal(read().classCombat.fireballAim,undefined);
    // Re-open entirely through free text, then resume the real saved proposal.
    await say(phrase);await panel.waitFor();unchangedResources();
    const proposed=read().classCombat.fireballAim.suggestedActionId,before=n;
    await keeperFrame('before-declaration-reload');await page.reload();await wait(()=>n>before,'resume spoken declaration');await panel.waitFor();
    assert.equal(read().classCombat.fireballAim.suggestedActionId,proposed);
    unchangedResources();await noArcade();
    const original=await chosen();
    const selected=view.actions.find(a=>a.aim&&a.aim.effectKey===original.aim.effectKey&&a.aim.slotLevel===4&&a.aim.pool==='standard');
    assert.ok(selected);assert.equal(selected.aim.casterHit,false);
    const beforeConfirm=read();unchangedResources();
    assert.equal(await confirm.isVisible(),false,'no second confirmation for a clear safe choice');
    await panel.locator('[data-declaration-slot="4:standard"]').scrollIntoViewIfNeeded();await capture('upcast-choice');
    await click('[data-declaration-slot="4:standard"]');assert.equal(c.turns.at(-1),selected.id);
    const paid=read();
    assert.equal(paid.pilot.sheet.slots.standard[3],initialSlots[3]-1);
    assert.equal(paid.classCombat.pending.fireballBurst.dice.length,9);
    assert.equal(paid.enemy.hp,beforeConfirm.enemy.hp,'damage waits for the actual die action');
    assert.deepEqual(view.actions.map(a=>a.id),['roll']);
    const prev=n;await keeperFrame('before-pending-roll-reload');await page.reload();await wait(()=>n>prev,'resume actual pending roll');
    assert.deepEqual(read().classCombat.pending,paid.classCombat.pending,'reconnect preserves the actual server random result');
    await capture('pending-dice');
    await click('[data-action="roll"],[data-roll]');
    const result=read();assert.ok(result.enemy?.hp<initial.enemy.hp||result.lastBattle);
    assert.equal(result.pending,undefined);assert.equal(result.classCombat.pending,undefined);
    assert.deepEqual(result.pilot.sheet.slots.standard,paid.pilot.sheet.slots.standard);
    c.outcome={targets:selected.aim.targets,fires:selected.aim.fires,roll:paid.pending.damage,hpBefore:initial.enemy.hp,hpAfter:result.enemy?.hp??0};
   }else{
    const ui=(key,args={})=>tableText(locale,key,args),selected=await chooseOutcome();
    const expectedKey={self:'Self',ally:'Ally',both:'Both',objects:'Objects'}[scenario];
    assert.equal(await confirm.locator('strong').textContent(),ui('SoloPlayAimConfirm'+expectedKey));
    const impact=panel.locator('[data-declaration-impact]'),text=await impact.textContent();
    assert.ok(text.includes(ui('SoloPlayAim'+expectedKey+'Warning')),'exact localized conditional damage/ignition warning');
    const names=selected.aim.targets.map(target=>target==='self'?view.heroName:target==='ally'?(selected.aim.ally.name||ui('PartyAlly')):target==='main'?view.enemy.name:view.enemy.minion.name);
    assert.ok(text.includes(ui('SoloPlayAimTargets',{Targets:names.length?names.join(' · '):ui('SoloPlayAimNoTargets')})),'honest actual targets');
    assert.equal(await confirm.evaluate(el=>el.classList.contains('ae-danger')),scenario!=='objects');
    if(scenario==='objects'){
     assert.deepEqual(selected.aim.targets,[]);assert.equal(selected.aim.fires,1);
     assert.ok(text.includes(ui('SoloPlayAimFireCount',{Count:1})),'honest unattended ignition count');
    }
    const warning=impact.locator('p').first();
    await centerInScrollport(warning);
    const warningBounds=await visibleBounds(warning);
    assert.ok(warningBounds.rect.top>=warningBounds.clip.top-1&&warningBounds.rect.bottom<=warningBounds.clip.bottom+1&&warningBounds.rect.left>=warningBounds.clip.left-1&&warningBounds.rect.right<=warningBounds.clip.right+1,'entire conditional warning is inside the actual scrollport, clear of the 24px fade');
    await capture('conditional-warning');
    c.readability=await impact.evaluate(el=>{
     const warning=el.querySelector('p'),style=getComputedStyle(warning),rect=warning.getBoundingClientRect();
     return {text:warning.textContent,fontPx:parseFloat(style.fontSize),height:rect.height,width:rect.width,scrollHeight:warning.scrollHeight,clientHeight:warning.clientHeight,scrollWidth:warning.scrollWidth,clientWidth:warning.clientWidth};
    });
    c.readability.viewport=warningBounds;
    assert.ok(c.readability.fontPx>=14,'readable full warning');
    assert.ok(c.readability.scrollHeight<=c.readability.clientHeight+1&&c.readability.scrollWidth<=c.readability.clientWidth+1,'warning is not clipped');
    await confirm.scrollIntoViewIfNeeded();
    c.control=await confirm.evaluate(el=>{const r=el.getBoundingClientRect(),at=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {width:r.width,height:r.height,receivesInput:el.contains(at)}});
    assert.ok(c.control.width>=44&&c.control.height>=44&&c.control.receivesInput,'visible touch-sized consent');
    await capture('explicit-consent');
    await click('[data-declaration-confirm]');assert.equal(c.turns.at(-1),selected.id);
    const paid=read();assert.equal(paid.pilot.sheet.slots.standard[2],initialSlots[2]-1);
    if(scenario==='objects'){
     assert.equal(paid.pending,undefined);assert.equal(paid.classCombat.pending,undefined);
     assert.equal(paid.enemy.tacticalScene.flammables.find(o=>o.id==='cloth').ignited,true);
     assert.equal(view.actions.some(a=>a.id==='roll'),false,'objects-only action never invents a D20');
    }else{
     assert.deepEqual(paid.classCombat.pending.fireballBurst.saves.map(save=>save.target),selected.aim.targets);
     await capture('pending-dice');
     await click('[data-action="roll"],[data-roll]');
     assert.deepEqual(read().pilot.sheet.slots.standard,paid.pilot.sheet.slots.standard,'real die does not pay twice');
    }
    c.outcome={targets:selected.aim.targets,fires:selected.aim.fires,confirmation:selected.id};
   }
   assert.deepEqual(report.errors,[]);await capture('result');c.passed=true;
  }catch(e){try{await capture('failure')}catch(captureError){c.captureFailure=String(captureError)}throw e;}
  finally{await context.close();}
 }
 for(const [path,hash] of Object.entries(report.sources))assert.equal(createHash('sha256').update(await readFile(resolve(path))).digest('hex'),hash,'proof source changed during browser execution: '+path);
 report.status='pass';
}catch(e){report.errors.push(String(e));report.status='fail';process.exitCode=1;}
finally{
 await browser?.close();server.kill();db.close();
 for(const c of report.cases)delete c.address;
 await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2));
 console.log(JSON.stringify({out,status:report.status,errors:report.errors,cases:report.cases.map(c=>[c.locale,c.width,c.passed,c.turns])}));
}
