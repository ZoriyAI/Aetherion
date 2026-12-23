import test from 'node:test'
import assert from 'node:assert/strict'
import {createSharedVoice} from '../web/shared-voice.js'

class FakeDocument extends EventTarget {
 hidden=false
 createElement(){return new EventTarget()}
}
type Callbacks={onText:(text:string)=>void,onError:(message:string)=>void,onLevel:(level:number)=>void,onSpectrum:(value:unknown)=>void,onState:(state:{state:string})=>void}
function harness({autoListen=true,ready=Promise.resolve(true),speech=Promise.resolve(true)}={}){
 const document=new FakeDocument(),window=new EventTarget(),texts:[number,string][]=[],errors:string[]=[],levels:number[]=[],spectra:unknown[]=[],phases:[string,number|null][]=[],order:string[]=[]
 const transports:{callbacks:Callbacks,stops:number,presses:number,releases:number,locale?:string,speaks:string[]}[]=[]
 const createTransport=(callbacks:Callbacks)=>{
  const transport={callbacks,stops:0,presses:0,releases:0,locale:'ru-RU',speaks:[] as string[]};transports.push(transport)
  const stop=()=>{transport.stops++;order.push('stop');callbacks.onState({state:'idle'})}
  return {
   setLocale(locale:string){transport.locale=locale;stop()},
   setLocal(){return ready},stop,
   async speak(text:string){stop();transport.speaks.push(text);callbacks.onState({state:'processing'});await Promise.resolve();callbacks.onState({state:'speaking'});return speech},
   bind(button:EventTarget){
    const down=()=>{transport.presses++;order.push('press');stop();callbacks.onState({state:'starting'});if(autoListen)callbacks.onState({state:'listening'})}
    const up=()=>{transport.releases++;callbacks.onState({state:'processing'})}
    button.addEventListener('keydown',down);button.addEventListener('keyup',up)
    return ()=>{button.removeEventListener('keydown',down);button.removeEventListener('keyup',up);stop()}
   }
  }
 }
 const voice=createSharedVoice({onText:(seat,text)=>texts.push([seat,text]),onError:message=>errors.push(message),onLevel:level=>levels.push(level),onSpectrum:value=>spectra.push(value),onPhase:(phase,seat)=>phases.push([phase,seat])},{createTransport,document,window})
 return {voice,document,window,texts,errors,levels,spectra,phases,order,transports}
}
const settled=async()=>{for(let i=0;i<8;i++)await Promise.resolve()}
const complete=(h:ReturnType<typeof harness>,text='Осматриваю дверь')=>{const cb=h.transports.at(-1)!.callbacks;cb.onState({state:'idle'});cb.onText(text)}

test('microphone is closed initially and capture locks exactly one initiating seat through transcription',async()=>{
 const h=harness();assert.equal(h.transports.length,0);assert.deepEqual(h.voice.getState(),{seat:null,phase:'idle',held:false})
 assert.equal(h.voice.start(2,'en-US'),true);assert.equal(h.voice.start(3),false);await settled()
 assert.equal(h.transports[0].locale,'en-US');assert.equal(h.transports[0].presses,1)
 assert.deepEqual(h.voice.getState(),{seat:2,phase:'listening',held:true})
 assert.equal(h.voice.release(3),false);assert.equal(h.transports[0].releases,0)
 assert.equal(h.voice.release(2),true);assert.equal(h.voice.start(3),false)
 assert.deepEqual(h.voice.getState(),{seat:2,phase:'processing',held:false})
 complete(h);assert.deepEqual(h.texts,[[2,'Осматриваю дверь']]);assert.equal(h.voice.getState().seat,null)
 assert.equal(h.voice.start(3),true);h.voice.destroy()
})

test('barge-in stops keeper narration synchronously before pressing the capture bridge',async()=>{
 const h=harness({speech:new Promise<boolean>(()=>{})}),spoken=h.voice.speak('Слушайте историю','ru-RU');await settled()
 assert.equal(h.voice.getState().phase,'speaking')
 const narrator=h.transports[0];assert.deepEqual(narrator.speaks,['Слушайте историю']);const stopped=narrator.stops
 assert.equal(h.voice.start(1),true);assert.ok(narrator.stops>stopped,'narration stops before asynchronous readiness')
 assert.equal(h.voice.getState().seat,1);assert.equal(h.transports[1].presses,0);await settled();assert.equal(h.transports[1].presses,1)
 assert.equal(await spoken,false,'interrupted playback was not completed')
 assert.equal(await h.voice.speak('Cannot interrupt a player'),false);assert.equal(h.transports.length,2)
 h.voice.destroy()
})

test('early release while local readiness is pending never presses or leaks a later transcript',async()=>{
 let resolveReady!:(value:boolean)=>void
 const h=harness({ready:new Promise<boolean>(resolve=>resolveReady=resolve)})
 h.voice.start(4);assert.equal(h.voice.release(4),true);assert.equal(h.voice.getState().seat,null)
 resolveReady(true);await settled();assert.equal(h.transports[0].presses,0)
 h.transports[0].callbacks.onText('late old text');assert.deepEqual(h.texts,[]);h.voice.destroy()
})

test('early release while permission is pending strongly cancels before a late listening state',async()=>{
 const h=harness({autoListen:false});h.voice.start(1);await settled();const old=h.transports[0]
 assert.equal(h.voice.getState().phase,'starting');const stopped=old.stops
 assert.equal(h.voice.release(1),true);assert.ok(old.stops>stopped);assert.equal(h.voice.getState().seat,null)
 old.callbacks.onState({state:'listening'});old.callbacks.onText('late permission result')
 assert.deepEqual(h.texts,[]);assert.deepEqual(h.voice.getState(),{seat:null,phase:'idle',held:false});h.voice.destroy()
})

test('cancel and a later press cannot rebind a stale transcript or level callback to another seat',async()=>{
 const h=harness();h.voice.start(1);await settled();h.voice.release(1);const old=h.transports[0]
 h.voice.cancel();h.voice.start(2);await settled();h.voice.release(2)
 const levelCount=h.levels.length,phaseCount=h.phases.length
 old.callbacks.onText('obsolete');old.callbacks.onLevel(.9);old.callbacks.onSpectrum({old:true});old.callbacks.onState({state:'idle'});old.callbacks.onError('obsolete error');await settled()
 assert.deepEqual(h.texts,[]);assert.equal(h.voice.getState().seat,2);assert.equal(h.levels.length,levelCount);assert.equal(h.phases.length,phaseCount);assert.deepEqual(h.errors,[])
 complete(h,'new attempt');assert.deepEqual(h.texts,[[2,'new attempt']]);h.voice.destroy()
})

test('pointer cancellation is seat-specific while stop, visibility and pagehide are strong global stops',async()=>{
 const h=harness();h.voice.start(3);await settled()
 assert.equal(h.voice.cancel(1),false);assert.equal(h.voice.getState().seat,3)
 assert.equal(h.voice.cancel(3),true);assert.equal(h.voice.getState().seat,null)
 h.voice.start(0);await settled();h.document.hidden=true;h.document.dispatchEvent(new Event('visibilitychange'));assert.equal(h.voice.getState().seat,null)
 h.document.hidden=false;h.voice.start(4);await settled();h.window.dispatchEvent(new Event('pagehide'));assert.equal(h.voice.getState().seat,null)
 await h.voice.speak('A short narration');h.voice.stop();assert.equal(h.voice.getState().phase,'idle');assert.equal(h.levels.at(-1),0)
 h.voice.destroy();assert.equal(h.voice.start(1),false);assert.equal(await h.voice.speak('closed'),false)
})

test('leader seat zero is preserved and idle-before-text ordering does not lose ownership',async()=>{
 const h=harness();h.voice.start(0);await settled();h.voice.release(0);complete(h,'Мир стеклянных островов');await settled()
 assert.deepEqual(h.texts,[[0,'Мир стеклянных островов']]);h.voice.destroy()
})

test('empty clips and unsupported transport release the seat and preserve the text fallback error',async()=>{
 const h=harness();h.voice.start(1);await settled();h.voice.release(1);h.transports[0].callbacks.onState({state:'idle'});await settled();assert.equal(h.voice.getState().seat,null)
 h.voice.start(2);await settled();h.transports[1].callbacks.onState({state:'unsupported'});h.transports[1].callbacks.onError('Use text')
 assert.deepEqual(h.errors,['Use text']);assert.equal(h.voice.getState().seat,null);h.voice.destroy()
 const offline=harness({ready:Promise.resolve(false)});offline.voice.start(1);await settled();assert.equal(offline.transports[0].presses,0);assert.match(offline.errors[0],/Используйте текст/);offline.voice.destroy()
})

test('current measured level and spectrum are forwarded; seat and locale validation prevent accidental capture',async()=>{
 const h=harness();for(const seat of [-1,5,1.5,NaN])assert.throws(()=>h.voice.start(seat),/seat/)
 assert.throws(()=>h.voice.start(1,'fr-FR'),/locale/);assert.equal(h.transports.length,0)
 h.voice.start(2);await settled();const cb=h.transports[0].callbacks
 cb.onLevel(.5);cb.onSpectrum({rms:.5});assert.equal(h.levels.at(-1),.5);assert.deepEqual(h.spectra,[{rms:.5}]);h.voice.destroy()
})

test('real synthetic browser voice binds transcript to seat, interrupts TTS and closes a late permission stream',{skip:process.env.AETHERION_SHARED_VOICE_LIVE!=='1'},async()=>{
 const {createServer}=await import('node:http'),{readFile,mkdir,writeFile}=await import('node:fs/promises'),{resolve}=await import('node:path'),{fileURLToPath}=await import('node:url')
 const {chromium}=await import('playwright-core'),{browserExecutablePath}=await import('../scripts/browser-path.mjs'),{speech}=await import('../src/speech.ts')
 const root=fileURLToPath(new URL('..',import.meta.url)),out=resolve(root,'.local',`shared-voice-${Date.now()}-${process.pid}`)
 await mkdir(out,{recursive:true});process.env.AETHERION_SPEECH_URL||='http://127.0.0.1:18388'
 const report:Record<string,unknown>={boundary:'Real existing local speech transport, isolated HTTP harness and retained synthetic WAV fake microphone. No game database, human audio, physical microphone or owner acceptance.'}
 const html=`<!doctype html><meta charset="utf-8"><button id="speak">Speak</button><button id="one">Seat 1</button><script type="module">
 import{createSharedVoice}from'/shared-voice.js';window.texts=[];window.errors=[];window.phases=[];window.levels=[];window.mediaCalls=0;
 const original=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);window.originalMedia=original;navigator.mediaDevices.getUserMedia=(...a)=>{mediaCalls++;return original(...a)};
 window.shared=createSharedVoice({onText:(seat,text)=>texts.push({seat,text}),onError:e=>errors.push(e),onPhase:(phase,seat)=>phases.push({phase,seat}),onLevel:n=>levels.push(n)});
 document.querySelector('#speak').onclick=()=>shared.speak('Привет, искатель. Осмотри карту и поговори с хранителем.');document.querySelector('#one').onclick=()=>shared.start(1,'ru-RU');window.ready=true;
 </script>`
 const server=createServer(async(req,res)=>{try{
  if(req.url?.startsWith('/audio/'))return await speech(req,res)
  if(req.url&&['/voice.js','/shared-voice.js','/shared-locale.js','/ui.generated.js'].includes(req.url)){res.setHeader('Content-Type','text/javascript');res.end(await readFile(resolve(root,'web',req.url.slice(1))));return}
  if(req.url==='/favicon.ico'){res.writeHead(204);res.end();return}
  res.setHeader('Content-Type','text/html;charset=utf-8');res.end(html)
 }catch{res.writeHead(500);res.end('isolated_harness_failed')}})
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const address=server.address();assert.ok(address&&typeof address!=='string')
 let browser
 try{
  const sample=await fetch('http://127.0.0.1:'+address.port+'/audio/tts',{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({text:'Привет, искатель. Осмотри карту и поговори с хранителем.',locale:'ru-RU',speaker:'gm'})})
  assert.equal(sample.status,200)
  const fixture=resolve(out,'shared-synthetic.wav')
  await writeFile(fixture,new Uint8Array(await sample.arrayBuffer()),{flag:'wx'})
  browser=await chromium.launch({executablePath:await browserExecutablePath(),headless:true,args:['--no-sandbox','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-audio-capture='+fixture]})
  const page=await browser.newPage(),faults:string[]=[];page.on('pageerror',e=>faults.push(e.message))
  await page.goto('http://127.0.0.1:'+address.port);await page.waitForFunction(()=>(globalThis as any).ready)
  assert.equal(await page.evaluate(()=>(globalThis as any).mediaCalls),0,'closed by default')
  await page.locator('#speak').click();await page.waitForFunction(()=>(globalThis as any).shared.getState().phase==='speaking',null,{timeout:15000})
  await page.waitForTimeout(350);assert.ok(await page.evaluate(()=>(globalThis as any).levels.some((n:number)=>n>.01)))
  await page.locator('#one').click();await page.waitForFunction(()=>(globalThis as any).shared.getState().phase==='listening')
  assert.equal(await page.evaluate(()=>(globalThis as any).shared.getState().seat),1)
  await page.waitForTimeout(3900);await page.evaluate(()=>(globalThis as any).shared.release(1))
  await page.waitForFunction(()=>(globalThis as any).texts.length===1,null,{timeout:60000})
  report.transcripts=await page.evaluate(()=>(globalThis as any).texts);assert.equal((report.transcripts as {seat:number}[])[0].seat,1)
  assert.match((report.transcripts as {text:string}[])[0].text,/карт/iu)
  await page.evaluate(()=>{
   (globalThis as any).lateTracks=[];(globalThis as any).permissionPending=false
   navigator.mediaDevices.getUserMedia=async(...args)=>{
    (globalThis as any).permissionPending=true;await new Promise<void>(r=>(globalThis as any).grantPermission=r)
    const stream=await (globalThis as any).originalMedia(...args);(globalThis as any).lateTracks=stream.getTracks();return stream
   }
   (globalThis as any).shared.start(2,'ru-RU')
  })
  await page.waitForFunction(()=>(globalThis as any).permissionPending);await page.evaluate(()=>{(globalThis as any).shared.release(2);(globalThis as any).grantPermission()})
  await page.waitForFunction(()=>(globalThis as any).lateTracks.length>0&&(globalThis as any).lateTracks.every((track:MediaStreamTrack)=>track.readyState==='ended'))
  report.latePermission=await page.evaluate(()=>({state:(globalThis as any).shared.getState(),tracks:(globalThis as any).lateTracks.map((t:MediaStreamTrack)=>t.readyState),transcripts:(globalThis as any).texts.length}))
  assert.equal((report.latePermission as {transcripts:number}).transcripts,1,'late permission has no transcript')
  assert.equal((report.latePermission as {state:{seat:number|null}}).state.seat,null)
  report.errors=await page.evaluate(()=>(globalThis as any).errors);report.phases=await page.evaluate(()=>(globalThis as any).phases);report.faults=faults
  assert.deepEqual(report.errors,[]);assert.deepEqual(faults,[]);await page.evaluate(()=>(globalThis as any).shared.destroy());report.status='pass'
 }catch(error){report.status='failed';report.error=String(error);throw error}
 finally{if(browser)await browser.close();await new Promise<void>(r=>server.close(()=>r()));await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2)+'\n');console.info(JSON.stringify({sharedVoiceReport:resolve(out,'report.json'),status:report.status}))}
})
