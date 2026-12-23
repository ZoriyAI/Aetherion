/** Targeted real session reducer -> HTTP projection -> browser controls proof.
 * Retains every generated receipt; no production save or external service is used.
 * Run: node scripts/s4-journey-browser.mjs [--out /absolute/retained/directory]
 */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {resolve,dirname,extname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {randomInt,createHash} from 'node:crypto'
import {chromium} from 'playwright-core'
import {browserExecutablePath} from './browser-path.mjs'
import {createGame,milestone,elapseWorldMinutes} from '../src/game.ts'
import {startSession,sessionAct,sessionView} from '../src/session.ts'
import {CLASS_CATALOG,SPECIES,BACKGROUNDS,ORIGIN_FEATS} from '../src/classes.ts'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const outputArg=process.argv.indexOf('--out')
const out=resolve(outputArg>=0?process.argv[outputArg+1]:resolve(root,'.local/s4-journey-browser',new Date().toISOString().replace(/[:.]/g,'-')))
await mkdir(out,{recursive:true})
const catalog={classId:CLASS_CATALOG.map(({id,name,archetype,subclasses,defaultStats})=>({id,name,archetype,subclasses,defaultStats})),speciesId:SPECIES,backgroundId:BACKGROUNDS,feats:ORIGIN_FEATS}
const secure=(lo,hi)=>randomInt(lo,hi+1)
const onlyArg=process.argv.indexOf('--only');const selected=new Set(onlyArg>=0?process.argv[onlyArg+1].split(','):['rest','jump','fall','bastion']);
const sources=['scripts/s4-journey-browser.mjs','web/s4-journey.js','web/s4.css','web/play.js','web/ui.generated.js','src/session.ts','src/game.ts','src/campaign-crossing.ts','src/campaign-bastion.ts'];
const hashes=async()=>Object.fromEntries(await Promise.all(sources.map(async path=>[path,createHash('sha256').update(await readFile(resolve(root,path))).digest('hex')])));
const report={out,sourcesBefore:await hashes(),boundary:'Actual createGame/milestone/startSession/sessionAct/sessionView and elapseWorldMinutes, real browser rendering and clicks. Local isolated HTTP harness; no production persistence, production WebSocket/store persistence, physical device, microphone/TTS, 3D dice or owner acceptance.',cases:[],errors:[]}
let game,scenario,receipt,serial=0
const snapshot=()=>sessionView(game)
async function persist(label){await writeFile(resolve(out,String(++serial).padStart(3,'0')+'-'+label+'.json'),JSON.stringify({view:snapshot(),session:game},null,2))}
const config=locale=>({heroName:locale==='ru-RU'?'Свидетель S4':'S4 witness',locale,setting:'fantasy',tone:'heroic',worldPrompt:'A coastal town and the archive',lines:'',veils:'',archetype:'VANGUARD',classId:'fighter',speciesId:'human',backgroundId:'soldier',strictDnd2024:true})
function create(locale,level){const base=createGame(config(locale));if(level>1)milestone(base,'qa:s4-browser-start-level',700);let next=startSession(base);for(let i=0;i<32;i++){const hp=sessionView(next).actions.find(a=>/^pilot:hp:.*:fixed$/.test(a.id));if(!hp)break;next=sessionAct(next,hp.id)}return next}
const pageHtml=`<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><link rel="icon" href="/sigil.svg"><link rel="stylesheet" href="/app.css"><link rel="stylesheet" href="/play.css"><link rel="stylesheet" href="/roster.css"><link rel="stylesheet" href="/s4.css"><script type="importmap">{"imports":{"three":"/vendor/three/build/three.module.js","three/addons/":"/vendor/three/examples/jsm/"}}</script><body><div id="root"></div><output id="proof-error"></output><script type="module">
import {renderPlay} from '/play.js';import {mountKeeper} from '/keeper.js';import {journeyPanels} from '/s4-journey.js';
let cleanup;window.proof={revision:0,errors:[],keeper:null};
async function draw(payload){cleanup?.();window.proof.view=payload.view;document.documentElement.lang=payload.view.locale;cleanup=renderPlay(document.querySelector('#root'),payload.view,{catalog:payload.catalog,send,home(){},settings(){},mic(){return()=>{}},sound(){},dice(){return()=>{}},keeper(host,mode){if(journeyPanels(payload.view))return()=>{};const k=mountKeeper(host,mode);window.proof.keeper=k;return k}});window.proof.revision++}
async function send(id,text){try{const r=await fetch('/action',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id,text})});const payload=await r.json();if(!r.ok)throw Error(payload.error);await draw(payload)}catch(e){window.proof.errors.push(e.message);document.querySelector('#proof-error').textContent=e.message}}
window.proof.advance=async minutes=>{const r=await fetch('/advance',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({minutes})});if(!r.ok)throw Error(await r.text());await draw(await r.json())};window.proof.send=send;await draw(await(await fetch('/state')).json());
</script>`
const mime={'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.glb':'model/gltf-binary'}
const server=createServer(async(req,res)=>{try{
 const url=new URL(req.url,'http://local')
 if(url.pathname==='/proof'){res.setHeader('content-type','text/html');res.end(pageHtml);return}
 if(url.pathname==='/state'){res.setHeader('content-type','application/json');res.end(JSON.stringify({view:snapshot(),catalog}));return}
 if(url.pathname==='/advance'&&req.method==='POST'){
  let body='';for await(const chunk of req)body+=chunk;const {minutes}=JSON.parse(body)
  assert.ok(Number.isFinite(minutes)&&minutes>=0&&minutes<=10080)
  const before=game.minutes;elapseWorldMinutes(game,minutes);receipt.gmTimeAdvancements??=[];receipt.gmTimeAdvancements.push({from:before,to:game.minutes,minutes,method:'elapseWorldMinutes'});await persist(scenario+'-gm-time');res.setHeader('content-type','application/json');res.end(JSON.stringify({view:snapshot(),catalog}));return
 }
 if(url.pathname==='/action'&&req.method==='POST'){
  let body='';for await(const chunk of req)body+=chunk;if(body.length>8000)throw Error('Oversized action')
  const {id,text}=JSON.parse(body),before=snapshot(),minute=game.minutes
  assert.ok(before.actions.some(a=>a.id===id),'Action unavailable: '+id)
  game=sessionAct(game,id,text,secure)
  receipt.transitions.push({id,beforeVersion:before.version,afterVersion:snapshot().version,fromMinute:minute,toMinute:game.minutes,phase:game.phase,actions:snapshot().actions.map(a=>a.id),crossing:snapshot().crossing,bastion:snapshot().bastion,rest:snapshot().rest})
  await persist(scenario+'-action');res.setHeader('content-type','application/json');res.end(JSON.stringify({view:snapshot(),catalog}));return
 }
 const vendor=url.pathname.startsWith('/vendor/'),dir=resolve(root,vendor?'node_modules':'web'),part=vendor?url.pathname.slice(8):url.pathname.slice(1),file=resolve(dir,part)
 if(!file.startsWith(dir+'/')||part.includes('..'))throw Error('Invalid asset')
 res.setHeader('content-type',mime[extname(file)]??'application/octet-stream');res.end(await readFile(file))
}catch(error){res.statusCode=500;res.setHeader('content-type','application/json');res.end(JSON.stringify({error:error.message}))}})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
let browser
try{
 browser=await chromium.launch({executablePath:await browserExecutablePath(),headless:true,args:['--no-sandbox','--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']})
 for(const locale of ['ru-RU','en-US'])for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
  const context=await browser.newContext({viewport,hasTouch:viewport.width<500,isMobile:viewport.width<500,locale})
  const page=await context.newPage();page.setDefaultTimeout(15000)
  const begin=async(name,level=1)=>{scenario=name;game=create(locale,level);receipt={name,locale,viewport,gmSetup:{method:level>1?'createGame + milestone700 + startSession + legal HP fixed choices':'createGame + startSession',level,randomSource:'node:crypto.randomInt',seed:config(locale).seed??null,gravityG:config(locale).gravityG??1},transitions:[],screens:[],browserErrors:[]};report.cases.push(receipt);await persist(name+'-initial');await page.goto(origin+'/proof');await page.waitForFunction(()=>window.proof?.revision>0)}
  page.on('pageerror',e=>receipt?.browserErrors.push(e.message))
  const act=async(id,text)=>{
   const revision=await page.evaluate(()=>window.proof.revision)
   if(text)await page.evaluate(({id,text})=>window.proof.send(id,text),{id,text})
   else{
    const button=page.locator('[data-s4-choice="'+id+'"],[data-action="'+id+'"]:not([data-roll])').first()
    if(await button.count()){
     await button.evaluate(e=>{for(let p=e.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true})
     await button.click()
    }else if(id==='roll')await page.locator('[data-roll]').first().click()
    else throw Error('No rendered action '+id)
   }
   await page.waitForFunction(r=>window.proof.revision>r||window.proof.errors.length>0,revision)
   assert.deepEqual(await page.evaluate(()=>window.proof.errors),[])
  }
  const capture=async(label,expected)=>{
   if(expected)await page.locator('.s4-journey[data-s4="'+expected+'"]').waitFor()
   await page.evaluate(()=>document.fonts.ready)
   const geometry=await page.evaluate(()=>({viewport:innerWidth,scrollWidth:document.documentElement.scrollWidth,buttons:[...document.querySelectorAll('.s4-journey-action,.s4-journey-close')].filter(e=>e.checkVisibility()).map(e=>({id:e.dataset.s4Choice,...e.getBoundingClientRect().toJSON()})),keeper:document.querySelector('.ae-portal')?.getBoundingClientRect().toJSON()}))
   assert.ok(geometry.scrollWidth<=geometry.viewport+1,'Horizontal overflow '+label)
   for(const b of geometry.buttons)assert.ok(b.height>=44,'Touch target '+b.id)
   const file=locale+'-'+viewport.width+'-'+scenario+'-'+label+'.png';await page.screenshot({path:resolve(out,file),fullPage:true});receipt.screens.push({file,geometry})
  }
  const keeper=async()=>{await page.waitForFunction(()=>window.proof.keeper?.telemetry().ready,{},{timeout:20000});const t=await page.evaluate(()=>window.proof.keeper.telemetry());const visible=await page.locator('.ae-keeper-host').evaluate(e=>e.checkVisibility()&&e.getBoundingClientRect().width>0&&e.getBoundingClientRect().height>0);assert.ok(visible,'Keeper visible after return');assert.equal(t.failure,null);receipt.keeper=t}
  if(selected.has('rest')){await begin('rest');await act('long-rest',locale==='ru-RU'?'Отдыхаю два часа до своей вахты':'I rest for two hours until my watch');await capture('two-hours','06');await act('rest:continue');assert.equal(snapshot().rest,undefined);await page.evaluate(()=>window.proof.advance(960));await act('long-rest',locale==='ru-RU'?'Отдыхаю два часа до своей вахты':'I rest for two hours until my watch');await act('rest:abandon');assert.equal(snapshot().rest,undefined);await keeper();await capture('returned')}
  if(selected.has('jump')){await begin('jump');assert.equal(game.node,'harbor');await act('crossing:inspect');await capture('declared','07');assert.ok(snapshot().actions.some(a=>a.id==='crossing:running'),'Actual Strength permits run-up');await act('crossing:running');assert.equal(game.node,'archive');assert.equal(snapshot().crossing,undefined);await keeper();await capture('crossed')}
  if(selected.has('fall')){await begin('fall',5);await act('crossing:inspect');await act('crossing:drop');await capture('reaction','07');await act('crossing:athletics');for(let n=0;n<5&&snapshot().actions.some(a=>['roll','accept-roll'].includes(a.id));n++){const id=snapshot().actions.some(a=>a.id==='roll')?'roll':'accept-roll';await act(id)}assert.equal(snapshot().crossing,undefined);assert.equal(game.crossing.kind,'returned');await keeper();await capture('landed')}
  if(selected.has('bastion')){await begin('bastion',5);assert.equal(game.hero.level,5);await act('bastion:open');await capture('catalog','08');await act('journey:bastion:select:barrack');await act('journey:bastion:select:garden~food');assert.equal(snapshot().bastion.selectedFacilities.length,2);await capture('selected','08');await act('journey:bastion:found');assert.equal(game.journey.bastion.facilities.length,2);await capture('founded','08');await page.evaluate(()=>window.proof.advance(10080));await act('journey:bastion:maintain');assert.ok(snapshot().bastion.lastTurn);await capture('maintained','08');await act('bastion:close');assert.equal(snapshot().bastion,undefined);await keeper();await capture('returned')}
  assert.deepEqual(receipt.browserErrors,[])
  await context.close()
 }
 report.result='pass'
}catch(error){report.result='failed';report.errors.push(error.stack);process.exitCode=1}
finally{report.sourcesAfter=await hashes();report.sourceChanged=sources.filter(p=>report.sourcesBefore[p]!==report.sourcesAfter[p]);if(report.sourceChanged.length){report.result='failed';report.errors.push('Source changed during proof: '+report.sourceChanged.join(', '));process.exitCode=1}await writeFile(resolve(out,'receipt.json'),JSON.stringify(report,null,2));if(browser)await browser.close();await new Promise(r=>server.close(r));console.log(JSON.stringify({result:report.result,cases:report.cases.length,errors:report.errors,out}))}
