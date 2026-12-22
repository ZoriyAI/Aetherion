import {browserExecutablePath} from './browser-path.mjs';
import {createServer} from 'node:http';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {speech} from '../src/speech.ts';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const out=resolve(root,'.local',`speech-proof-${new Date().toISOString().replace(/[:.]/g,'-')}-${process.pid}`);
await mkdir(out,{recursive:true});
process.env.AETHERION_SPEECH_URL||='http://127.0.0.1:18388';
const report={out,status:'running',boundary:'Isolated local speech proxy and browser with a synthetic WAV fake microphone. No game server, campaign database, human audio, service mutation, physical microphone or owner acceptance.',roundTrips:[],errors:[]};
const phrase='Привет, искатель. Осмотри карту и поговори с хранителем.';
const html=`<!doctype html><html lang="ru"><meta charset="utf-8"><button id="speak">Read aloud</button><button id="ptt">Hold to talk</button><script type="module">import{createVoice}from'/voice.js';window.states=[];window.levels=[];window.errors=[];window.texts=[];window.voice=createVoice({onState:s=>states.push(s),onLevel:l=>levels.push(l),onError:e=>errors.push(e),onText:t=>texts.push(t)});voice.bind(document.querySelector('#ptt'));document.querySelector('#speak').onclick=()=>voice.speak(${JSON.stringify(phrase)});await voice.setLocal('/audio');window.ready=true;</script></html>`;
const server=createServer(async(req,res)=>{try{
 if(req.url.startsWith('/audio/'))return await speech(req,res);
 if(['/voice.js','/shared-locale.js','/ui.generated.js'].includes(req.url)){res.setHeader('Content-Type','application/javascript');res.end(await readFile(new URL('../web'+req.url,import.meta.url)));return;}
 if(req.url==='/favicon.ico'){res.writeHead(204);res.end();return;}
 res.setHeader('Content-Type','text/html;charset=utf-8');res.end(html);
}catch(error){res.writeHead(500);res.end('isolated_harness_failed');}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
let browser,page;
async function recognize(bytes,locale){
 const started=Date.now();
 const response=await fetch(base+'/audio/stt',{method:'POST',headers:{'Content-Type':'audio/wav','X-Speech-Locale':locale},body:bytes,signal:AbortSignal.timeout(90000)});
 assert.equal(response.status,200,'local STT responds');
 const result=await response.json();assert.equal(result.local,true);assert.ok(typeof result.text==='string'&&result.text.trim());
 return {...result,elapsedMs:Date.now()-started};
}
try{
 const status=await fetch(base+'/audio/status',{signal:AbortSignal.timeout(5000)});assert.equal(status.status,200);report.health=await status.json();
 assert.equal(report.health.local,true);assert.equal(report.health.stt,true);assert.equal(report.health.tts,true);assert.equal(report.health.audioLeavesMachine,false);
 let generatedRu;
 for(const [locale,text,meaning] of [['ru-RU',phrase,/карт/iu],['en-US','Look at the map and speak with the keeper.',/map/iu]]){
  assert.ok(report.health.ttsLocales.includes(locale),'configured local voice for '+locale);
  const started=Date.now(),response=await fetch(base+'/audio/tts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,locale,speaker:'gm'}),signal:AbortSignal.timeout(90000)});
  assert.equal(response.status,200,'local TTS responds for '+locale);assert.match(response.headers.get('content-type'),/audio\/wav/);
  const bytes=Buffer.from(await response.arrayBuffer());assert.ok(bytes.length>1000);assert.equal(bytes.toString('ascii',0,4),'RIFF');
  const file=resolve(out,`synthetic-${locale}.wav`);await writeFile(file,bytes);
  const ttsMs=Date.now()-started,recognition=await recognize(bytes,locale);assert.match(recognition.text,meaning);
  report.roundTrips.push({locale,source:'test-generated local TTS',file,sha256:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length,ttsMs,recognition});
  if(locale==='ru-RU')generatedRu=file;
 }
 // Reuse the retained synthetic fixture when present, preserving its original bytes.
 let fixture=resolve(root,'.local/voice-proof-ru-RU.wav');
 try{
  const bytes=await readFile(fixture),recognition=await recognize(bytes,'ru-RU');assert.match(recognition.text,/карт/iu);
  report.retainedFixture={file:fixture,source:'retained synthetic speech fixture',sha256:createHash('sha256').update(bytes).digest('hex'),recognition};
 }catch(error){if(error.code!=='ENOENT')throw error;fixture=generatedRu;report.retainedFixture={source:'current test-generated synthetic speech',file:fixture};}
 report.browserExecutable=await browserExecutablePath();
 browser=await chromium.launch({executablePath:report.browserExecutable,headless:true,args:['--no-sandbox','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-audio-capture='+fixture]});report.browser=browser.version();
 page=await browser.newPage();const faults=[],unexpectedRequests=[];
 page.on('pageerror',e=>faults.push(e.message));page.on('request',request=>{if(!request.url().startsWith(base+'/'))unexpectedRequests.push(request.url());});
 await page.goto(base);await page.waitForFunction(()=>window.ready);
 const before=await page.evaluate(()=>({speaking:states.some(s=>s.state==='speaking'),local:states.at(-1).recognitionService,capabilities:states.at(-1)}));
 assert.equal(before.speaking,false,'no automatic narration before an explicit gesture');assert.equal(before.local,'local-only');
 await page.locator('#speak').click();await page.waitForFunction(()=>states.some(s=>s.state==='speaking'),null,{timeout:15000});await page.waitForTimeout(1600);
 const measured=await page.evaluate(()=>({max:Math.max(...levels),nonzero:levels.filter(n=>n>.01).length,source:states.at(-1).levelSource}));
 await page.evaluate(()=>voice.stop());const interrupted=await page.evaluate(()=>({state:states.at(-1).state,lastLevel:levels.at(-1)}));
 await page.locator('#ptt').hover();await page.mouse.down();await page.waitForFunction(()=>states.at(-1).state==='listening');await page.waitForTimeout(3900);await page.mouse.up();await page.waitForFunction(()=>texts.length>0,null,{timeout:60000});
 const captured=await page.evaluate(()=>({texts,errors,states:states.map(s=>s.state)}));
 Object.assign(report,{before,measured,interrupted,captured,faults,unexpectedRequests});
 assert.ok(measured.max>.01&&measured.nonzero>4);assert.equal(measured.source,'audio-rms');assert.equal(interrupted.state,'idle');assert.equal(interrupted.lastLevel,0);assert.match(captured.texts[0],/карт/iu);assert.deepEqual(captured.errors,[]);assert.deepEqual(faults,[]);assert.deepEqual(unexpectedRequests,[]);
 report.pass=true;report.status='pass';
}catch(error){report.status='failed';report.pass=false;report.errors.push(error.stack);process.exitCode=1;if(page)report.browserState=await page.evaluate(()=>({errors,states,levelSamples:levels.length})).catch(()=>null);}
finally{if(browser)await browser.close();await new Promise(r=>server.close(r));const file=resolve(out,'report.json');await writeFile(file,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({...report,report:file},null,2));}
