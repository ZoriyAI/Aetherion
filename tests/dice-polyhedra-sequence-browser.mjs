// Actual app followDie body with the production renderer, isolated from network/game bootstrap.
import {chromium} from 'playwright-core';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import assert from 'node:assert/strict';
import {browserExecutablePath} from '../scripts/browser-path.mjs';
const root=resolve(import.meta.dirname,'..'),out=resolve(root,'.local/dice-polyhedra-20261223/sequence-'+new Date().toISOString().replace(/[:.]/g,'-'));
await mkdir(out,{recursive:true});
const app=await readFile(resolve(root,'web/app.js'),'utf8'),start=app.indexOf('function followDie('),follow=app.slice(start,app.indexOf('\nfunction play(',start));
const html=`<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><style>body{background:#070b12;color:#dfb875;margin:0;font:16px Georgia;display:grid;place-items:center;min-height:100vh}h1{font-size:18px}#dice{width:min(100vw,800px);height:320px}output{max-width:90vw;overflow-wrap:anywhere}</style><h1>ЭТЕРИОН · КОСТИ СУДЬБЫ</h1><div id="dice"></div><output></output><script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/","@dimforge/rapier3d-compat":"/node_modules/@dimforge/rapier3d-compat/dist/rapier.mjs"}}</script><script type="module">import{mountDice,mountDiceBatches,normalizePolyhedralResults,dicePhysicsDiagnostics}from'/web/dice.js';let keeper,current={lastRoll:{face:17}};${follow};window.followDie=followDie;window.diagnostics=dicePhysicsDiagnostics;window.setKeeper=value=>keeper=value;window.gaze=[];window.reactions=[];window.createKeeper=()=>keeper={diceTarget:value=>window.gaze.push(value),diceResult:value=>window.reactions.push(value)};window.ready=true;</script></html>`;
const server=createServer(async(req,res)=>{try{if(req.url==='/proof'){res.setHeader('Content-Type','text/html');return res.end(html)}const file=resolve(root,'.'+req.url.split('?')[0]);if(!file.startsWith(root+'/'))throw Error('path');res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript'})[extname(file)]||'application/octet-stream');res.end(await readFile(file))}catch{res.writeHead(404).end()}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({executablePath:await browserExecutablePath(),headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:390,height:720},deviceScaleFactor:1,isMobile:true,hasTouch:true});
const errors=[],expectedContextErrors=[];let contextUnavailable=false;page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'){if(contextUnavailable&&m.text().includes('Error creating WebGL context'))expectedContextErrors.push(m.text());else errors.push(m.text())}});
const report={status:'running',out,errors,expectedContextErrors};
try{
 await page.goto(`http://127.0.0.1:${server.address().port}/proof`);await page.waitForFunction(()=>window.ready);
 const entries=[{sides:20,value:17},...Array.from({length:17},(_,i)=>({sides:6,value:i%6+1})),{sides:100,value:100}];
 await page.evaluate(entries=>{const host=document.querySelector('#dice');window.batchLog=[];window.disposer=window.followDie(host,entries,()=>{});new MutationObserver(()=>{const batch=host.dataset.diceBatchIndex;if(batch&&!window.batchLog.includes(batch))window.batchLog.push(batch);document.querySelector('output').textContent=host.dataset.diceBatchIndex+'/'+host.dataset.diceBatchCount+' · '+host.dataset.diceCurrentResults}).observe(host,{attributes:true});window.batchLog.push(host.dataset.diceBatchIndex)},entries);
 await page.waitForFunction(()=>document.querySelector('#dice').dataset.diceBatchIndex==='2',{},{timeout:30000});
 await page.evaluate(()=>window.createKeeper());
 await page.waitForFunction(()=>document.querySelector('#dice').dataset.diceComplete==='true',{},{timeout:30000});
 report.full=await page.locator('#dice').evaluate(host=>({dataset:{...host.dataset},batchLog:window.batchLog,gaze:window.gaze,reactions:window.reactions,canvasCount:host.querySelectorAll('canvas').length,diagnostics:window.diagnostics(),pageWidth:document.documentElement.scrollWidth,viewport:innerWidth}));
 assert.deepEqual(JSON.parse(report.full.dataset.diceAllResults),entries);assert.deepEqual(report.full.batchLog,['1','2','3']);assert.equal(report.full.dataset.diceResults,'4,5,100');assert.equal(report.full.dataset.diceComplete,'true');assert.deepEqual(report.full.reactions,[17]);assert.ok(report.full.gaze.some(Boolean));assert.equal(report.full.canvasCount,1);assert.ok(report.full.pageWidth<=report.full.viewport);await page.screenshot({path:resolve(out,'mobile-complete.png')});
 await page.evaluate(entries=>{window.disposer();window.disposer=window.followDie(document.querySelector('#dice'),entries,()=>{})},entries);
 await page.waitForFunction(()=>document.querySelector('#dice').dataset.diceBatchIndex==='2',{},{timeout:30000});
 await page.evaluate(()=>window.disposer());await page.waitForFunction(()=>window.diagnostics().pendingWorlds===0&&window.diagnostics().liveWorlds===0);await page.waitForTimeout(100);
 report.cancelled=await page.locator('#dice').evaluate(host=>({children:host.childElementCount,dataset:{...host.dataset},diagnostics:window.diagnostics()}));assert.equal(report.cancelled.children,0);assert.deepEqual(report.cancelled.dataset,{});
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.evaluate(()=>{window.disposer=window.followDie(document.querySelector('#dice'),[{sides:8,value:5}],()=>{});});
 await page.waitForFunction(()=>document.querySelector('#dice').dataset.diceComplete==='true');
 report.hp=await page.locator('#dice').evaluate(host=>({dataset:{...host.dataset},reactions:window.reactions}));assert.equal(report.hp.dataset.diceResults,'5');assert.deepEqual(report.hp.reactions,[17]);
 await page.evaluate(()=>window.disposer());
 contextUnavailable=true;
 await page.addInitScript(()=>{const get=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(kind,...args){if(kind==='webgl'||kind==='webgl2')return null;return get.call(this,kind,...args)}});
 await page.reload();await page.waitForFunction(()=>window.ready);
 await page.evaluate(entries=>{window.disposer=window.followDie(document.querySelector('#dice'),entries,()=>{})},entries);
 await page.waitForFunction(()=>document.querySelector('#dice').dataset.diceComplete==='true');
 report.fallback=await page.locator('#dice').evaluate(host=>({dataset:{...host.dataset},text:host.textContent}));assert.equal(report.fallback.dataset.diceAnimationState,'fallback');assert.equal(report.fallback.dataset.diceBatchIndex,'3');assert.deepEqual(JSON.parse(report.fallback.dataset.diceAllResults),entries);
 await page.evaluate(()=>{window.disposer();window.disposer=window.followDie(document.querySelector('#dice'),17,()=>{});});
 await page.waitForFunction(()=>document.querySelector('#dice').dataset.diceComplete==='true');
 report.legacyFallback=await page.locator('#dice').textContent();assert.ok(report.legacyFallback.includes('17'));assert.ok(!report.legacyFallback.includes('object Object'));
 await page.evaluate(()=>window.disposer());assert.deepEqual(errors,[]);report.status='passed';
}catch(error){report.status='failed';report.failure=error.stack;process.exitCode=1}
finally{await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({status:report.status,out,errors,failure:report.failure,full:report.full?.dataset,cancelled:report.cancelled,hp:report.hp?.dataset,fallback:report.fallback?.dataset},null,2));await browser.close();await new Promise(r=>server.close(r))}
