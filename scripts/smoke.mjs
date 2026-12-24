import {browserExecutablePath} from './browser-path.mjs';
import {prepareWorld,chooseHero,confirmForge} from './world-ui-setup.mjs';
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdir, writeFile, access, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

// A fresh retained database and artifact directory are mandatory for each run.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const runId = `smoke-${new Date().toISOString().replace(/[:.]/g, '-')}-${process.pid}`;
const out = resolve(root, '.local', runId);
const restartServer = process.argv.includes('--restart-server');
await mkdir(out, { recursive: true });
const report = { runId, started: new Date().toISOString(), boundary: 'Agent browser QA on isolated retained SQLite; phone viewport emulation, not physical phone or owner acceptance.', visualHarness: 'Added current-run state captures and measured canvas pixels/overflow. No deterministic image regression baseline: server-authoritative random rolls and animation remain live.', botHarness: 'Bounded UI-only action script, actual click/tap and observed server STATE_SYNC; no injected game state or RNG. Turn metrics retained; not difficulty-balance evidence.', cases: [], errors: [], serverLog: '', browser: null };
let server, browser;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const freePort = async () => { const s = createServer(); await new Promise(r => s.listen(0, '127.0.0.1', r)); const port = s.address().port; await new Promise(r => s.close(r)); return port; };
const findView = x => { if (!x || typeof x !== 'object') return null; if (x.hero && Array.isArray(x.actions)) return x; for (const v of Object.values(x)) { const found = findView(v); if (found) return found; } return null; };
async function sourceHashes(){const hashes={};for(const file of ['src/world-contract.ts','src/roster-content.ts','src/roster-context.ts','web/roster.js','engine/diegetic_world_metamorphosis_v15.ts','engine/world_physics_environment_v14.ts','packages/rules-engine/combat.ts','engine/dnd2024_core_mechanics_v13.ts','engine/social_alignment_factions_v12.ts','engine/world_economy_and_allies_v11.ts','src/society.ts','engine/encounter_director_v10.ts','engine/damage_pipeline_2024.ts','src/encounter-sheet.ts','packages/rules-engine/damage.ts','packages/rules-engine/dice.ts','packages/rules-engine/spells.ts','src/progression.ts','src/contract.ts','src/classes.ts','src/persistence.ts','src/session.ts','src/systems.ts','src/artifacts.ts','src/world-physics.ts','web/keeper.js','web/assets/gm_elder_head.glb','web/voice.js','src/server.ts','src/store.ts','src/game.ts','src/director.ts','src/interview.ts','src/architect.ts','web/app.js','web/app.css','web/play.js','web/play.css','web/keeper.js','web/dice.js','web/voice.js'])hashes[file]=createHash('sha256').update(await readFile(resolve(root,file))).digest('hex');return hashes;}
async function waitFor(fn, description, timeout=20000) { const until=Date.now()+timeout; while(Date.now()<until) { if(await fn()) return; await sleep(60); } throw new Error(`Timed out: ${description}`); }
async function startServer(){
  const child=spawn(process.execPath,['src/server.ts'],{cwd:root,env:{...process.env,PORT:new URL(report.url).port,AETHERION_DB:report.database,AETHERION_HOST:'127.0.0.1',AETHERION_LAN:'0',AETHERION_WIFI_HOST:''},stdio:['ignore','pipe','pipe']});
  server=child;
  for(const stream of [child.stdout,child.stderr])stream.on('data',d=>{report.serverLog+=d.toString();});
  await waitFor(async()=>{if(child.exitCode!==null||child.signalCode!==null)throw new Error(`Isolated server exited: ${child.exitCode??child.signalCode}`);try{return(await fetch(report.url)).ok;}catch{return false;}},'isolated server readiness');
}
async function stopServer(){
  if(!server||server.exitCode!==null||server.signalCode!==null)return;
  const child=server,exited=new Promise(r=>child.once('exit',r));
  child.kill('SIGTERM');await exited;
}

async function scenario(mode, locale) {
  const test = { mode, locale, steps: [], captures: [], console: [], pageErrors: [], protocolErrors: [], serverErrors: [], network: [], assertions: [], turns: [], events: {} };
  report.cases.push(test);
  test.sourcesBefore=await sourceHashes();
  const phone = mode === 'phone';
  const context = await browser.newContext({ viewport: phone ? {width:390,height:844} : {width:1440,height:1000}, isMobile:phone, hasTouch:phone, deviceScaleFactor:1, locale });
  const page = await context.newPage(); page.setDefaultTimeout(15000);
  // A cold WebGL remount can finish after the pointer event. Keep the
  // action and state-transition assertions, allow a slow browser to acknowledge it.
  const press = locator => phone ? locator.tap({timeout:45000}) : locator.click({timeout:45000});
  let sync=0, state=null, lastSync=null, isolatedOutage=false;
  const resumes=[];
  test.connections={opened:0,closed:0};test.reconnects=[];
  page.on('websocket',ws=>{test.connections.opened++;ws.on('close',()=>test.connections.closed++);});
  page.on('websocket', socket=>socket.on('framesent',frame=>{
    try{
      const packet=JSON.parse(frame.payload.toString());
      if(packet.type==='RESUME')resumes.push(packet.turn_id);
      if(['SESSION_CREATE','FORGE'].includes(packet.type)&&typeof packet.config?.strictDnd2024==='boolean'){
        test.strictDnd2024=packet.config.strictDnd2024;
      }
    }catch(error){test.protocolErrors.push(error.message);}
  }));
  page.on('console', m => {
    const entry={type:m.type(),text:m.text()};
    // Retain intentional outage diagnostics. Only this exact private socket
    // refusal during an explicitly requested restart is an expected failure.
    if(isolatedOutage&&entry.type==='error'&&entry.text===`WebSocket connection to 'ws://${new URL(report.url).host}/play' failed: Error in connection establishment: net::ERR_CONNECTION_REFUSED`)entry.expectedIsolatedOutage=true;
    test.console.push(entry);
  });
  page.on('pageerror', e => test.pageErrors.push(e.message));
  page.on('requestfailed', req => { if (!/ERR_ABORTED/.test(req.failure()?.errorText||'')) test.network.push({url:req.url(),error:req.failure()?.errorText}); });
  page.on('response', res => { if(res.status()>=400) test.network.push({url:res.url(),status:res.status()}); });
  page.on('websocket', ws => ws.on('framereceived', frame => { try { const msg=JSON.parse(frame.payload.toString());test.events[msg.type]=(test.events[msg.type]||0)+1;if(msg.type==='HELLO')test.localAI=msg.localAI;if(msg.type==='ERROR')test.serverErrors.push({code:msg.code,turn_id:msg.turn_id}); const view=findView(msg); if(view) {state=view;lastSync={turnId:msg.turn_id,stateVersion:msg.state_version,campaignId:msg.campaign_id};sync++;} } catch(error) {test.protocolErrors.push(error.message);} }));
  const reconnect = async (kind,operation) => {
    const before={sync,hello:test.events.HELLO||0,resumes:resumes.length,network:test.network.length,pageErrors:test.pageErrors.length,serverErrors:test.serverErrors.length};
    const expected={pendingRoll:structuredClone(state.pendingRoll),hero:structuredClone(state.hero),...lastSync};
    const evidence={kind,status:'in_progress'};test.reconnects.push(evidence);
    try{
      await operation();
      const healthy=()=>{
        const failed=test.network.slice(before.network);
        if(failed.length)throw new Error(`${kind}: browser transport failed before recovery: ${JSON.stringify(failed)}`);
        if(test.pageErrors.length>before.pageErrors)throw new Error(`${kind}: app bootstrap failed: ${test.pageErrors.at(-1)}`);
        if(test.serverErrors.length>before.serverErrors)throw new Error(`${kind}: resume rejected: ${test.serverErrors.at(-1).code}`);
      };
      await waitFor(()=>{healthy();return(test.events.HELLO||0)>before.hello;},`${kind}: new client HELLO`);
      await waitFor(()=>{healthy();return resumes.length>before.resumes;},`${kind}: client RESUME request`);
      await waitFor(()=>{healthy();return sync>before.sync&&resumes.slice(before.resumes).includes(lastSync?.turnId);},`${kind}: correlated STATE_SYNC`);
      await page.locator('[data-roll]').waitFor();
      assert.deepEqual(state.pendingRoll,expected.pendingRoll,`${kind}: hidden roll retained exactly`);
      assert.deepEqual(state.hero,expected.hero,`${kind}: recovery does not mutate the hero`);
      assert.equal(lastSync.stateVersion,expected.stateVersion,`${kind}: recovery does not advance the turn`);
      assert.equal(lastSync.campaignId,expected.campaignId,`${kind}: same campaign resumes`);
      Object.assign(evidence,{status:'pass',helloDelta:test.events.HELLO-before.hello,resumeDelta:resumes.length-before.resumes,stateVersion:lastSync.stateVersion});
    }catch(error){Object.assign(evidence,{status:'failed',failure:error.message,helloDelta:(test.events.HELLO||0)-before.hello,resumeDelta:resumes.length-before.resumes});throw error;}
    finally{await writeFile(resolve(out,`${mode}-${locale}-reconnect.json`),JSON.stringify(test.reconnects,null,2)+'\n');}
  };
  const capture = async name => {
    await page.evaluate(() => document.fonts.ready); await sleep(250);
    if(['S3','S4-combat','S4b-phase2'].includes(name))await page.locator('[data-renderer="webgl"]').first().waitFor({timeout:20000});
    const geometry=await page.evaluate(() => ({width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth,scrollHeight:document.documentElement.scrollHeight,renderers:[...document.querySelectorAll('[data-renderer]')].map(x=>x.dataset.renderer),canvases:[...document.querySelectorAll('canvas')].map(c=>({width:c.width,height:c.height,cssWidth:c.clientWidth,cssHeight:c.clientHeight})),smallTargets:[...document.querySelectorAll('button')].filter(b=>{const r=b.getBoundingClientRect();return r.width&&r.height&&r.height<40;}).map(b=>({text:b.innerText,aria:b.getAttribute('aria-label'),height:b.getBoundingClientRect().height}))}));
    geometry.controls=await page.evaluate(()=>{const result={};for(const [key,selector]of Object.entries({dock:'.ae-dock',input:'.ae-say input',console:'.ae-console'})){const e=document.querySelector(selector);if(!e){result[key]=null;continue;}const r=e.getBoundingClientRect();result[key]={x:r.x,y:r.y,width:r.width,height:r.height,bottom:r.bottom,right:r.right};}return result;});
    const file=`${mode}-${locale}-${name}.png`; await page.screenshot({path:resolve(out,file),fullPage:false});
    if(['S3','S4-combat','S4b-phase2'].includes(name) && await page.locator('canvas').count()) {
      const png=await page.locator('canvas').first().screenshot();
      geometry.canvasPixels=await page.evaluate(async base64=>{const img=new Image();img.src='data:image/png;base64,'+base64;await img.decode();const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);const p=ctx.getImageData(0,0,c.width,c.height).data;const colors=new Set();let bright=0,samples=0;for(let i=0;i<p.length;i+=64){colors.add(`${p[i]>>4}:${p[i+1]>>4}:${p[i+2]>>4}`);bright+=Math.max(p[i],p[i+1],p[i+2])>30?1:0;samples++;}return{quantizedColors:colors.size,brightFraction:bright/samples,samples};},png.toString('base64'));
      assert.ok(geometry.canvasPixels.quantizedColors>8,'Visually varied canvas pixels');
    }
    test.captures.push({name,file,geometry});assert.equal(geometry.width,page.viewportSize().width,`${name}: layout widens requested viewport (mobile autoscaling)`); assert.ok(geometry.scrollWidth<=geometry.width+1, `${name}: horizontal document overflow ${geometry.scrollWidth}/${geometry.width}`);
    if(name==='S3')for(const key of ['dock','input']){const r=geometry.controls[key];assert.ok(r&&r.y>=0&&r.bottom<=geometry.height+1,`${key} fully reachable in initial viewport`);}
  };
  const action = async id => { const before=sync,errorsBefore=test.serverErrors.length; const oldPlay=await page.locator('.ae-play').elementHandle(); await press(page.locator(`[data-action="${id}"]`).first()); await waitFor(()=>{if(test.serverErrors.length>errorsBefore)throw new Error(`Server rejected ${id}: ${test.serverErrors.at(-1).code}`);return sync>before;}, `STATE_SYNC after ${id}`); await waitFor(()=>oldPlay.evaluate(el=>!el.isConnected),`render after ${id}`);await oldPlay.dispose(); await page.locator('.ae-play').waitFor(); test.steps.push(id); test.turns.push({id,phase:state.phase,level:state.hero.level,hp:state.hero.hp,location:state.location,pending:!!state.pendingRoll}); };
  const finishLevel = async () => {
    const pending = () => state.actions.filter(a=>a.id.startsWith('pilot:hp:'))
    for(let n=0;pending().length&&n<20;n++){
      const fixed=pending().find(a=>a.id.endsWith(':fixed'))
      assert.ok(fixed && pending().some(a=>a.id===fixed.id.replace(/:fixed$/,':roll')), 'both Hit Point methods available')
      const previous=state.hero.maxHp
      await press(page.locator('[data-tab="hero"]'));await page.getByRole('dialog').waitFor()
      await action(fixed.id);assert.ok(state.hero.maxHp>previous,'selected level increases maximum HP')
      if(await page.getByRole('dialog').count())await press(page.locator('[data-close]'))
    }
    assert.equal(pending().length,0,'each earned level resolved once')
  };
  const resolveRoll = async () => { if(state?.pendingRoll) await action('roll'); await finishLevel(); };
  const sendText = async text => {const before=sync;const old=await page.locator('.ae-play').elementHandle();await page.locator('.ae-say input').fill(text);await press(page.locator('.ae-say button'));await waitFor(()=>sync>before,'STATE_SYNC after text input');await waitFor(()=>old.evaluate(el=>!el.isConnected),'render after text input');await old.dispose();test.steps.push('say');test.turns.push({id:'say',phase:state.phase,level:state.hero.level,hp:state.hero.hp,location:state.location,pending:!!state.pendingRoll});test.assertions.push('First text input submits an available intent');};
  const available = id => !!state?.actions.some(a=>a.id===id);
  // Follow public map links. A generated campaign need not join consecutive test landmarks.
  const travel = async destination => {
    await finishLevel();
    const current = () => state.nodes.find(n => n.current)?.id;
    const start = current();
    assert.ok(start, 'The public map has a current location');
    const queue = [[start]], seen = new Set([start]);
    while(queue.length){
      const path = queue.shift(), id = path.at(-1);
      if(id === destination){
        for(const next of path.slice(1)){
          assert.ok(available('travel:'+next), `No travel control from ${current()} to ${next}`);
          await action('travel:'+next);
          assert.equal(current(), next);
        }
        test.assertions.push(`Map path: ${path.join(' → ')}`);
        return;
      }
      const links = id===start ? state.actions.filter(a=>a.id.startsWith('travel:')).map(a=>a.id.slice(7)) : state.nodes.find(n=>n.id===id)?.links;
      for(const next of links??[]){
        if(seen.has(next)||(next==='spire'&&destination!=='spire'))continue;
        seen.add(next);queue.push([...path,next]);
      }
    }
    assert.fail(`No public map path from ${start} to ${destination}`);
  };
  try {
    await page.goto(report.url); await page.getByTestId('world-new').waitFor();
    if(locale==='en-US') await page.getByTestId('locale').selectOption(locale);
    await capture('S1'); await press(page.getByTestId('world-new'));
    await prepareWorld(page,{prompt:locale==='en-US'?'I want a heroic fantasy campaign in a moonlit floating city where forgotten stars speak through glass.':'Хочу героическую фэнтези кампанию в лунном парящем городе, где забытые звёзды говорят через стекло.',press});
    test.assertions.push('World is prepared from text before character identity; roster has 12 classes, 10 species and 16 backgrounds');
    await chooseHero(page,{name:phone?'Phone QA':'Browser QA',classId:mode==='desktop'&&locale==='ru-RU'?'barbarian':phone?'wizard':'ranger',press});
    await capture('S2'); await confirmForge(page,press);
    await page.locator('.ae-play').waitFor({timeout:90000}); await waitFor(()=>!!state,'initial state');
    assert.equal(Object.keys(state.skillSheet).length,18);assert.equal(state.sheet.classId,mode==='desktop'&&locale==='ru-RU'?'barbarian':phone?'wizard':'ranger')
    assert.equal(state.locale,locale); assert.equal(state.hero.level,1); assert.match(await page.locator('[data-tab="hero"]').innerText(),locale==='en-US'?/Hero/i:/Герой/i); await capture('S3');
    await sendText(state.actions.find(a=>a.id==='search').label); assert.ok(state.pendingRoll); const pending=structuredClone(state.pendingRoll);
    await capture('pending');
    await reconnect('page reload',()=>page.reload());
    test.assertions.push('Pending roll survives reload with automatic authenticated resume');
    // Opt-in failure injection affects only this runner's private child on its
    // retained SQLite and ephemeral port; cases remain sequential.
    if(restartServer){
      await page.evaluate(()=>document.fonts.ready);await page.locator('[data-renderer="webgl"]').first().waitFor({timeout:20000});
      isolatedOutage=true;
      try{await reconnect('isolated server restart',async()=>{
        const oldPlay=await page.locator('.ae-play').elementHandle(),closed=test.connections.closed;
        await stopServer();await waitFor(()=>test.connections.closed>closed,'isolated socket disconnect');await startServer();
        await waitFor(()=>oldPlay.evaluate(el=>!el.isConnected),'render after isolated server restart');await oldPlay.dispose();
      });}finally{isolatedOutage=false;}
      assert.deepEqual(state.pendingRoll,pending);test.assertions.push('Pending roll and hero survive automatic reconnect after actual isolated server restart');
    }
    await action('roll'); assert.ok(!state.pendingRoll); assert.ok(state.lastRoll?.face>=1 && state.lastRoll?.face<=20); assert.equal(state.hero.level,2);
    await capture('resolved');await finishLevel();
    for(const tab of ['hero','skills','bag','map']) { await press(page.locator(`[data-tab="${tab}"]`)); await page.getByRole('dialog').waitFor(); if(tab==='hero'){await page.locator('[data-society]').scrollIntoViewIfNeeded();assert.equal(state.society.factions.length,3);await capture('S5-factions');await page.getByRole('dialog').evaluate(el=>{for (const item of [el,...el.querySelectorAll('*')])if(item.scrollTop)item.scrollTop=0})}await capture(`S5-${tab}`); await press(page.locator('[data-close]')); await page.getByRole('dialog').waitFor({state:'hidden'}); }
    await press(page.locator('[data-home]')); await page.getByTestId('world-resume').waitFor(); await press(page.getByTestId('world-resume')); await page.locator('.ae-play').waitFor(); assert.equal(state.hero.level,2); test.assertions.push('Menu resume retains resolved turn');
    if(phone){await page.setViewportSize({width:844,height:390});await capture('landscape');await page.setViewportSize({width:390,height:844});await page.locator('[data-tab="hero"]').waitFor();test.assertions.push('Resize preserves active play');}
    if(mode==='desktop' && locale==='ru-RU') {
      await travel('archive'); await action('object:pick_lock'); await resolveRoll()
      if(available('object:loot')) await action('object:loot')
      await action('search'); await resolveRoll();
      await travel('market'); await action('talk'); await capture('social'); await action('donate');
      assert.equal(state.society.moral,24);await action('pledge:order_light');assert.equal(state.society.code,'NG');
      await action('market:open');await action('market:haggle');await resolveRoll();
      assert.equal(available('market:haggle'),false);await capture('S5-market');
      await action('market:back');await action('market:open');assert.equal(available('market:haggle'),false);
      await action('market:back');test.assertions.push('Public deed applied, haggle lock retained on shop re-entry');
      if(available('equip:charm')) await action('equip:charm');
      await action('short-rest'); await capture('S7-rest'); if(available('flee'))await action('flee'); await travel('forge'); await action('sabotage'); await resolveRoll(); await action('fight'); await capture('S4-combat');
      const fight = async () => { for(let n=0;n<80 && ['combat','death'].includes(state.phase);n++) {
        if(state.enemy?.phase===2 && !test.captures.some(x=>x.name==='S4b-phase2')) await capture('S4b-phase2');
        const recommendations=state.actions.filter(a=>a.suggested===true);
        assert.equal(recommendations.length,1,'Combat exposes one unambiguous recommendation');
        const [advice]=recommendations;
        assert.match(advice.detail||'',/(?:^| · )(?:Совет|Advice): .+/u,'Combat exposes player-facing tactical advice');
        assert.ok(await page.locator(`[data-action="${advice.id}"]`).first().isEnabled(),'Advised control is enabled');
        test.adviceFollowed=(test.adviceFollowed||0)+1;await action(advice.id);
      }};
      await fight();await finishLevel();let endingEncounter='warden';
      if(state.phase!=='epilogue'){
        assert.ok(available('equip:blade'),'Warden defeated before advancing');await action('equip:blade');
        await travel('observatory'); await action('align'); await resolveRoll(); await travel('sanctuary'); await action('prepare');await finishLevel();
        if(available('equip:cloak')) await action('equip:cloak'); if(available('long-rest')) await action('long-rest');
        await travel('spire'); await action('mercy'); await action('boss');endingEncounter='boss';await fight();
      }
      assert.equal(state.phase,'epilogue','Run reaches an actual ending');const victory=/Освобождённый рассвет|Dawn released/.test(state.outcome||'');const death=/Последняя звезда погасла|The last star falls/.test(state.outcome||'');assert.ok(victory||death,'Ending is explicitly classified');
      test.ending={kind:victory?'victory':'death',encounter:endingEncounter,outcome:state.outcome,level:state.hero.level,hp:state.hero.hp,bossPhase2:test.captures.some(x=>x.name==='S4b-phase2')};
      assert.equal(typeof test.strictDnd2024,'boolean','The table declared its rules mode');
      if(test.strictDnd2024)assert.equal(test.ending.bossPhase2,false,'Strict play must not force a second boss phase');
      else if(victory)assert.ok(test.ending.bossPhase2,'Story mode victory traversed boss phase II');
      await capture('S8-epilogue'); const download=page.waitForEvent('download');await page.locator('[data-export]').click();const exported=await download;await exported.saveAs(resolve(out,'chronicle.txt'));test.assertions.push(`UI-only run reaches ${test.ending.kind} epilogue and exports chronicle`);
      await press(page.locator('[data-new-world]'));await page.getByTestId('world-new').waitFor();await press(page.getByTestId('world-new'));await page.getByTestId('world-prompt').waitFor();assert.equal(await page.getByTestId('hero-name').count(),0);test.assertions.push('Ending new-world control opens world-first session zero');
    }
    assert.deepEqual(test.pageErrors,[],'Page errors');assert.deepEqual(test.protocolErrors,[],'Protocol decode errors');assert.deepEqual(test.serverErrors,[],'Server action errors');assert.deepEqual(test.network,[],'Failed network requests');assert.deepEqual(test.console.filter(x=>x.type==='error'&&!x.expectedIsolatedOutage),[],'Unexpected console errors');
    test.status='pass';
  } catch(error) { test.status='failed';test.failure=error.stack;await page.screenshot({path:resolve(out,`${mode}-${locale}-failure.png`)}).catch(e=>{test.captureFailure=e.message;});report.errors.push(`${mode}/${locale}: ${error.message}`); }
  finally {test.sourcesAfter=await sourceHashes();test.sourcesChanged=Object.keys(test.sourcesBefore).filter(file=>test.sourcesBefore[file]!==test.sourcesAfter[file]);await writeFile(resolve(out,`${mode}-${locale}-report.json`),JSON.stringify(test,null,2)+'\n');console.log(JSON.stringify({mode,locale,status:test.status,failure:test.failure?.split('\n')[0],pageErrors:test.pageErrors,network:test.network,consoleErrors:test.console.filter(x=>x.type==='error'),sourcesChanged:test.sourcesChanged}));await context.close();}
}

try {
  await access(resolve(root,'src/server.ts'));
  const port=await freePort();report.url=`http://127.0.0.1:${port}`;report.database=resolve(out,'qa.sqlite');report.sourcesAtServerLaunch=await sourceHashes();
  await startServer();
  browser=await chromium.launch({executablePath:await browserExecutablePath(),headless:true,args:['--no-sandbox','--enable-webgl']});report.browser=browser.version();
  for(const [mode,locale] of [['desktop','ru-RU'],['phone','ru-RU'],['desktop','en-US'],['phone','en-US']]) await scenario(mode,locale);
} catch(error) { report.errors.push(error.stack); }
finally {
  if(browser)await browser.close();await stopServer();
  report.finished=new Date().toISOString();report.status=report.errors.length?'failed':'pass';
  await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({status:report.status,report:resolve(out,'report.json'),cases:report.cases.map(x=>({mode:x.mode,locale:x.locale,status:x.status,failure:x.failure?.split('\n')[0]}))},null,2));
  if(report.errors.length)process.exitCode=1;
}
