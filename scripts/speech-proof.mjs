import {createServer} from 'node:http';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium} from 'playwright-core';
import {speech} from '../src/speech.ts';
process.env.AETHERION_SPEECH_URL||='http://127.0.0.1:18388';
const html=`<!doctype html><html lang="ru"><meta charset="utf-8"><button id="speak">Read aloud</button><button id="ptt">Hold to talk</button><script type="module">import{createVoice}from'/voice.js';window.states=[];window.levels=[];window.errors=[];window.texts=[];window.voice=createVoice({onState:s=>states.push(s),onLevel:l=>levels.push(l),onError:e=>errors.push(e),onText:t=>texts.push(t)});voice.bind(document.querySelector('#ptt'));document.querySelector('#speak').onclick=()=>voice.speak('Привет, искатель. Осмотри карту и поговори с хранителем.');await voice.setLocal('/audio');window.ready=true;</script></html>`;
const server=createServer(async(req,res)=>{if(req.url.startsWith('/audio/'))return speech(req,res);if(req.url==='/voice.js'){res.setHeader('Content-Type','application/javascript');res.end(await readFile(new URL('../web/voice.js',import.meta.url)));return}res.setHeader('Content-Type','text/html;charset=utf-8');res.end(html)});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const port=server.address().port;
const browser=await chromium.launch({executablePath:process.env.AETHERION_CHROME||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-audio-capture='+resolve('.local/voice-proof-ru-RU.wav')]});
try{
 const page=await browser.newPage();globalThis.proofPage=page;const faults=[];page.on('response',async response=>{if(response.status()>=400)console.log(JSON.stringify({status:response.status(),path:new URL(response.url()).pathname}))});page.on('console',m=>{if(m.type()==='warning'||m.type()==='error')console.log('browser',m.text())});page.on('pageerror',e=>faults.push(e.message));await page.goto('http://127.0.0.1:'+port);await page.waitForFunction(()=>window.ready);
 const before=await page.evaluate(()=>({speaking:states.some(s=>s.state==='speaking'),local:states.at(-1).recognitionService,capabilities:states.at(-1)}));
 await page.locator('#speak').click();await page.waitForFunction(()=>states.some(s=>s.state==='speaking'),null,{timeout:10000});await page.waitForTimeout(1600);
 const measured=await page.evaluate(()=>({max:Math.max(...levels),nonzero:levels.filter(n=>n>.01).length,source:states.at(-1).levelSource}));
 await page.evaluate(()=>voice.stop());const interrupted=await page.evaluate(()=>({state:states.at(-1).state,lastLevel:levels.at(-1)}));
 await page.locator('#ptt').hover();await page.mouse.down();await page.waitForFunction(()=>states.at(-1).state==='listening');await page.waitForTimeout(3900);await page.mouse.up();await page.waitForFunction(()=>texts.length>0,{timeout:60000});
 const captured=await page.evaluate(()=>({texts,errors,states:states.map(s=>s.state)}));
 const report={before,measured,interrupted,captured,faults,pass:!before.speaking&&measured.max>.01&&measured.nonzero>4&&measured.source==='audio-rms'&&interrupted.state==='idle'&&interrupted.lastLevel===0&&captured.texts[0].includes('карт')&&faults.length===0};
 await writeFile('.local/voice-browser-proof.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));if(!report.pass)process.exitCode=1;
}catch(error){if(globalThis.proofPage)console.log(JSON.stringify(await globalThis.proofPage.evaluate(()=>({errors,states,levels:levels.length}))));throw error}finally{await browser.close();await new Promise(resolve=>server.close(resolve))}
