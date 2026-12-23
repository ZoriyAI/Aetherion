import {chromium} from 'playwright-core';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import assert from 'node:assert/strict';
import {browserExecutablePath} from './browser-path.mjs';
const root=resolve(import.meta.dirname,'..'),out=resolve(root,'.local/dice-polyhedra-20261223',new Date().toISOString().replace(/[:.]/g,'-'));
await mkdir(out,{recursive:true});
const html=`<!doctype html><html lang="ru"><meta charset="utf-8"><link rel="icon" href="data:,"><style>body{background:#070b12;color:#dfb875;margin:0;font:18px Georgia;display:grid;place-items:center;min-height:100vh}#dice{width:min(100vw,800px);height:380px}h1{font-size:18px;font-weight:400;letter-spacing:.15em}p{min-height:30px}</style><script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/","@dimforge/rapier3d-compat":"/node_modules/@dimforge/rapier3d-compat/dist/rapier.mjs"}}</script><h1>ЭТЕРИОН · КОСТИ СУДЬБЫ</h1><div id="dice"></div><p id="result"></p><script type="module">import{mountDice,dicePhysicsDiagnostics}from'/web/dice.js';window.mountDice=mountDice;window.diagnostics=dicePhysicsDiagnostics;window.ready=true;</script></html>`;
const server=createServer(async(req,res)=>{try{if(req.url==='/proof'){res.setHeader('Content-Type','text/html');return res.end(html)}const file=resolve(root,'.'+req.url.split('?')[0]);if(!file.startsWith(root+'/'))throw Error('path');const bytes=await readFile(file);res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript'})[extname(file)]||'application/octet-stream');res.end(bytes)}catch{res.writeHead(404).end()}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({executablePath:await browserExecutablePath(),headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:900,height:600},deviceScaleFactor:1});
const errors=[];page.on('pageerror',error=>errors.push(error.message));
page.on('console',message=>{if(message.type()==='error')errors.push(message.text())});
const report={status:'running',renderer:'Chromium SwiftShader',output:out,cases:[],errors};
try{
 await page.goto(`http://127.0.0.1:${server.address().port}/proof`);await page.waitForFunction(()=>window.ready);
 for(const [name,entries]of [
  ['d4',[{sides:4,value:4}]],['d6',[{sides:6,value:6}]],['d8',[{sides:8,value:8}]],['d10',[{sides:10,value:10}]],['d12',[{sides:12,value:12}]],['d20',[{sides:20,value:20}]],['d100',[{sides:100,value:100}]],
  ['mixed',[{sides:4,value:3},{sides:6,value:5},{sides:8,value:7},{sides:10,value:9},{sides:12,value:11},{sides:20,value:19},{sides:100,value:37}]]]){
  await page.evaluate(entries=>{window.dispose?.();window.poses=[];document.querySelector('#result').textContent=entries.map(d=>`d${d.sides}: ${d.value}`).join(' · ');window.dispose=window.mountDice(document.querySelector('#dice'),entries,()=>{},(p,settled)=>window.poses.push({x:p.x,y:p.y,z:p.z,settled}));},entries);
  await page.waitForFunction(()=>document.querySelector('#dice').dataset.dicePhysics==='rapier',{},{timeout:20000});
  await page.waitForFunction(()=>window.poses.length>1);
  await page.screenshot({path:resolve(out,name+'-moving.png')});
  await page.waitForFunction(()=>document.querySelector('#dice').dataset.diceSettled==='true',{},{timeout:10000});
  const data=await page.locator('#dice').evaluate(host=>({dataset:{...host.dataset},label:host.querySelector('canvas').getAttribute('aria-label'),poses:window.poses,diagnostics:window.diagnostics()}));
  assert.equal(data.dataset.diceResults,entries.map(d=>d.value).join(',')); assert.equal(data.dataset.diceRenderer,'webgl');assert.ok(Number(data.dataset.diceCockedDot)>=.96);assert.ok(data.poses.at(-1).settled);assert.ok(data.poses.length>1);
  if(name==='d20'||name==='mixed'){await page.waitForFunction(()=>document.querySelector('#dice').dataset.diceAsset==='blender-glb');data.dataset.diceAsset='blender-glb'}
  const tail=data.poses.at(-1);await page.waitForTimeout(80);assert.deepEqual(await page.evaluate(()=>window.poses.at(-1)),tail,'terminal pose remains fixed');
  await page.screenshot({path:resolve(out,name+'-settled.png')}); report.cases.push({name,entries,...data});
 }
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.evaluate(()=>{window.dispose();document.querySelector('#result').textContent='d4: 2 · d100: 100';window.dispose=window.mountDice(document.querySelector('#dice'),[{sides:4,value:2},{sides:100,value:100}]);});
 await page.waitForFunction(()=>document.querySelector('#dice').dataset.diceResults==='2,100');
 report.reduced=await page.locator('#dice').evaluate(host=>({...host.dataset}));assert.equal(report.reduced.dicePhysics,'reduced-motion');
 await page.setViewportSize({width:390,height:650});await page.screenshot({path:resolve(out,'mobile-reduced.png')});
 await page.evaluate(()=>{window.dispose();window.dispose=window.mountDice(document.querySelector('#dice'),[{sides:6,value:2}]);document.querySelector('canvas').dispatchEvent(new Event('webglcontextlost',{cancelable:true}));});
 report.contextFallback=await page.locator('#dice').evaluate(host=>({renderer:host.dataset.diceRenderer,text:host.textContent}));assert.equal(report.contextFallback.renderer,'static');assert.equal(report.contextFallback.text,'d6: 2');
 await page.evaluate(()=>window.dispose());assert.equal(await page.locator('#dice').evaluate(host=>host.childElementCount),0);
 report.finalDiagnostics=await page.evaluate(()=>window.diagnostics());assert.deepEqual(report.finalDiagnostics,{liveWorlds:0,pendingWorlds:0});
 assert.deepEqual(errors,[]);report.status='passed';
}catch(error){report.status='failed';report.failure=error.stack;process.exitCode=1}
finally{await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({status:report.status,output:out,cases:report.cases.map(({name,dataset})=>({name,...dataset})),errors,failure:report.failure},null,2));await browser.close();await new Promise(r=>server.close(r))}
