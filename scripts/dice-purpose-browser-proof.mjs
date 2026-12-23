/** Retained isolated QA campaigns, actual server/WebSocket/RNG/SQLite and original WebGL tray.
 * Percentile and legacy-color cases are rendering fixtures, not claims about event gameplay. */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import {resolve} from 'node:path';
import {chromium} from 'playwright-core';
import Database from 'better-sqlite3';
import {browserExecutablePath} from './browser-path.mjs';
import {createGame,act,beginEncounter,milestone} from '../src/game.ts';
import {startSession,sessionAct} from '../src/session.ts';
import {openStore} from '../src/store.ts';
import {buildWorldRoster} from '../src/world-roster.ts';
import {cryptoRng,rollPolyhedral} from '../packages/rules-engine/dice.ts';
import {recordEffectRoll} from '../src/roll-purpose.ts';
import {revealedDiceResults,normalizePolyhedralResults} from '../web/dice-polyhedra.js';
import {soloFixtureJson} from '../tests/fixtures/tactical-state.ts';

const root=resolve(import.meta.dirname,'..'),out=resolve(root,'.local/dice-purpose',new Date().toISOString().replace(/[:.]/g,'-')+'-'+process.pid);
await mkdir(out,{recursive:true});
const file=resolve(out,'qa.sqlite');openStore(file).close();
const db=new Database(file);db.pragma('journal_mode=PERSIST');db.pragma('temp_store=MEMORY');
const report={status:'running',out,boundary:'Actual local Chromium, WebSocket, cryptographic server dice, SQLite and WebGL. Retained QA campaigns only. Percentile/legacy are rendering fixtures. Physical phone and owner acceptance unexecuted.',cases:[],errors:[]};
const paths=['web/dice.js','web/dice-polyhedra.js','web/play.js','web/app.js','src/contract.ts','src/game.ts','src/class-actions.ts','src/progression.ts','src/solo-traps.ts','src/roll-purpose.ts','web/assets/dice-body.glb'];
report.sources=Object.fromEntries(await Promise.all(paths.map(async path=>[path,createHash('sha256').update(await readFile(resolve(root,path))).digest('hex')])));
const fixtures=[];
function fresh(locale){
 const config={locale,classId:'fighter',archetype:'STRIKER',strictDnd2024:true,setting:'fantasy',heroName:locale==='ru-RU'?'Ива':'Ivy',speciesId:'human',backgroundId:'soldier',tone:'heroic',scope:'campaign',worldPrompt:'Crystal bridges',lines:'',veils:''};
 return startSession(createGame({...config,worldRoster:buildWorldRoster(config,'purpose-'+locale)}));
}
function add(name,state,action,expected,locale=state.config.locale){
 const address={campaign_id:randomUUID(),player_id:randomUUID()};
 db.prepare('INSERT INTO campaigns(id,owner,state_version,state) VALUES(?,?,?,?)').run(address.campaign_id,address.player_id,state.version,soloFixtureJson(address.campaign_id,state));
 fixtures.push({name,address,locale,action,expected});
}
for(const locale of ['ru-RU','en-US']){
 let attack;
 do{attack=beginEncounter(fresh(locale),'low');attack.enemy.zone=0;attack.enemy.ac=1;attack.enemy.hp=attack.enemy.maxHp=1000;attack=sessionAct(attack,'attack');}while(attack.pending.face===1);
 add('attack-damage',attack,'roll',['gold','scarlet','scarlet']);
 const healing=fresh(locale);healing.hero.hp=1;add('healing',healing,'potion',['emerald','emerald']);
 let concentration;
 do{
  concentration=createGame({...fresh(locale).config,classId:undefined,archetype:'STRIKER'});
  concentration.hero.hp=concentration.hero.maxHp=100;concentration.role.concentration='shield-of-faith';concentration.role.concentrationRounds=100;
  concentration.pois.find(p=>p.id==='harbor:cache').state='noticed';
  concentration=act(concentration,'poi:harbor:cache');concentration=act(concentration,'roll');
 }while(!concentration.pending);
 add('concentration',concentration,'roll',['sapphire']);
 const inspired=sessionAct(sessionAct(fresh(locale),'search'),'reveal-roll');
 add('inspiration',inspired,'inspiration-reroll',['sapphire']);
 const hp=fresh(locale);milestone(hp,'purpose-earned-level',100);
 add('hit-points',hp,'pilot:hp:fighter:2:roll',['emerald']);
 const percentile=createGame({...fresh(locale).config,classId:undefined});
 recordEffectRoll(percentile,'percentile','d100',cryptoRng,r=>rollPolyhedral(100,r));
 add('percentile-render-fixture',percentile,null,['violet','violet']);
 const legacy=act(act(createGame({...fresh(locale).config,classId:undefined}),'search'),'roll');
 legacy.lastRoll.purpose=undefined;legacy.lastRoll.dicePurposes=undefined;
 add('unknown-legacy-render-fixture',legacy,null,['original']);
}
const listener=createServer();await new Promise(done=>listener.listen(0,'127.0.0.1',done));
const port=listener.address().port;await new Promise(done=>listener.close(done));
const base='http://127.0.0.1:'+port;
const server=spawn(process.execPath,['src/server.ts'],{cwd:root,env:{...process.env,PORT:String(port),AETHERION_DB:file,AETHERION_LAN:'0',AETHERION_HOST:'127.0.0.1',AETHERION_WIFI_HOST:'',AETHERION_LLM_URL:'',AETHERION_SPEECH_URL:''},stdio:['ignore','pipe','pipe']});
let logs='';for(const stream of [server.stdout,server.stderr])stream.on('data',data=>{logs+=String(data);});
const pause=ms=>new Promise(done=>setTimeout(done,ms));
async function wait(check,label){for(let i=0;i<300;i++){if(await check())return;await pause(50);}throw Error('Timeout: '+label);}
let browser,activePage;
try{
 await wait(async()=>{if(server.exitCode!==null)throw Error('QA server exited: '+server.exitCode);try{return(await fetch(base+'/health')).ok;}catch{return false;}},'QA server health');
 browser=await chromium.launch({executablePath:await browserExecutablePath(),headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});report.browser=browser.version();
 for(const fixture of fixtures){
  console.info('Checking '+fixture.locale+' '+fixture.name);
  const result={name:fixture.name,locale:fixture.locale,turns:[],errors:[],screens:[]};report.cases.push(result);
  const context=await browser.newContext({viewport:fixture.locale==='ru-RU'?{width:1440,height:960}:{width:390,height:844},locale:fixture.locale,isMobile:fixture.locale==='en-US',hasTouch:fixture.locale==='en-US'});
  const page=await context.newPage();activePage=page;page.setDefaultTimeout(60000);
  page.on('pageerror',error=>result.errors.push(error.message));
  page.on('websocket',socket=>{socket.on('framesent',frame=>{const packet=JSON.parse(String(frame.payload));if(packet.type==='TURN')result.turns.push({action:packet.action,turnId:packet.turn_id});});socket.on('framereceived',frame=>{const packet=JSON.parse(String(frame.payload));if(packet.type==='ERROR')result.errors.push(packet.code);});});
  await page.addInitScript(({address,locale})=>{localStorage.setItem('aetherion.save',JSON.stringify(address));localStorage.setItem('aetherion.language',JSON.stringify(locale));localStorage.setItem('aetherion.preferences',JSON.stringify({music:false,speech:false}));},{address:fixture.address,locale:fixture.locale});
  const boot=performance.now();await page.goto(base+'/#play');await page.waitForSelector('.ae-play');result.bootMs=Math.round(performance.now()-boot);
  if(fixture.action?.startsWith('pilot:hp:')){
   await page.locator('[data-tab="hero"]').click();
  }
  if(fixture.action){
   const initialVersion=db.prepare('SELECT state_version FROM campaigns WHERE id=?').get(fixture.address.campaign_id).state_version;
   if(fixture.action==='roll'){
    const before=await page.locator('.ae-dice-mount').evaluate(host=>({...host.dataset}));
    assert.equal(before.diceAllResults,'null');result.pending=before;
   }
   const control=page.locator('[data-action="'+fixture.action+'"]').first();
   await control.scrollIntoViewIfNeeded();await control.click();
   await wait(()=>result.turns.some(turn=>turn.action===fixture.action),'actual TURN '+fixture.action);
   await wait(()=>db.prepare('SELECT state_version FROM campaigns WHERE id=?').get(fixture.address.campaign_id).state_version>initialVersion,'persisted TURN '+fixture.action);
  }
  const stored=JSON.parse(db.prepare('SELECT state FROM campaigns WHERE id=?').get(fixture.address.campaign_id).state);
  const expectedDice=normalizePolyhedralResults(revealedDiceResults(stored.lastRoll));
  await page.waitForFunction(expected=>{const host=document.querySelector('.ae-dice-mount');return host?.dataset.diceComplete==='true'&&host.dataset.diceAllResults===expected;},JSON.stringify(expectedDice),{timeout:40000});
  result.dice=await page.locator('.ae-dice-mount').evaluate(host=>({...host.dataset}));
  result.serverRoll=stored.lastRoll;
  assert.deepEqual(JSON.parse(result.dice.diceAllResults),expectedDice);
  const expected=fixture.name==='attack-damage'&&result.dice.diceCount==='5'?['gold','scarlet','scarlet','scarlet','scarlet']:fixture.expected;
  assert.deepEqual(result.dice.dicePalettes.split(','),expected);
  assert.equal(result.dice.diceRenderer,'webgl');assert.equal(result.dice.dicePhysics,'rapier');
  if(expected.includes('gold')||expected.includes('sapphire')||expected.includes('original'))assert.equal(result.dice.diceAsset,'blender-glb');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  const shot=fixture.locale+'-'+fixture.name+'.png';await page.locator('.ae-dice-tray').screenshot({path:resolve(out,shot)});result.screens.push(shot);
  assert.deepEqual(result.errors,[]);await context.close();
 }
 report.sourcesAtFinish=Object.fromEntries(await Promise.all(paths.map(async path=>[path,createHash('sha256').update(await readFile(resolve(root,path))).digest('hex')])));
 report.sourceStable=paths.every(path=>report.sources[path]===report.sourcesAtFinish[path]);
 report.sourceDrift=paths.filter(path=>report.sources[path]!==report.sourcesAtFinish[path]);
 report.graphicsStable=paths.filter(path=>path.startsWith('web/')).every(path=>report.sources[path]===report.sourcesAtFinish[path]);
 assert.equal(report.graphicsStable,true,'graphics source stayed stable during browser proof');
 report.status='passed';
}catch(error){report.status='failed';report.failure=error.stack;process.exitCode=1;
 if(activePage&&!activePage.isClosed()){
  report.failedPage={url:activePage.url(),text:await activePage.locator('body').innerText().catch(()=>''),websockets:report.cases.at(-1)?.turns};
  await activePage.screenshot({path:resolve(out,'failed-page.png')}).catch(()=>{});
 }
}
finally{
 await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2));await writeFile(resolve(out,'server.log'),logs);
 console.log(JSON.stringify({status:report.status,out,browser:report.browser,cases:report.cases.map(c=>({name:c.name,locale:c.locale,palettes:c.dice?.dicePalettes,errors:c.errors,screens:c.screens})),failure:report.failure},null,2));
 await browser?.close();server.kill('SIGTERM');db.close();
}
