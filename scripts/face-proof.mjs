import {browserExecutablePath} from './browser-path.mjs';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

// Private ephemeral harness. Preserves all evidence and never touches app state.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(root, '.local', `face7-proof-${new Date().toISOString().replace(/[:.]/g,'-')}`);
await mkdir(out, {recursive:true});
const source = await readFile(resolve(root,'web/keeper.js'),'utf8');
const frozen = source.replace('face.morphTargetInfluences[i] = weight;', 'face.morphTargetInfluences[i] = old;').replace('if (Math.abs(weight - old) > 1e-7) changed = true;', 'if (Math.abs(face.morphTargetInfluences[i] - old) > 1e-7) changed = true;');
assert.notEqual(frozen,source);
await writeFile(resolve(out,'frozen-negative-control.js'),frozen);
const html = freeze => `<!doctype html><meta charset="utf-8"><style>body{background:#04141f;color:white}#host{width:390px;height:620px;position:relative}button{padding:20px}</style><div id="host"></div><button id="speak">Play retained speech</button><script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script><script type="module">
import {mountKeeper} from '/keeper.js${freeze?'?freeze=1':''}';
window.keeper=mountKeeper(document.querySelector('#host'));
window.snapshots=[];window.audioEvidence={samples:0,maxRms:0,fftSize:256,source:'retained-real-speech-wav'};
keeper.ready.then(()=>window.ready=true,e=>window.readyError=e.message);
window.audioStop=()=>{};
document.querySelector('#speak').onclick=async()=>{
 const audio=new AudioContext();await audio.resume();const bytes=await(await fetch('/speech.wav')).arrayBuffer();
 const buffer=await audio.decodeAudioData(bytes);audioEvidence.duration=buffer.duration;audioEvidence.sampleRate=audio.sampleRate;
 const src=audio.createBufferSource();src.buffer=buffer;src.loop=true;
 const analyser=audio.createAnalyser();analyser.fftSize=256;analyser.smoothingTimeConstant=.25;
 src.connect(analyser);const gain=audio.createGain();gain.gain.value=.02;analyser.connect(gain);gain.connect(audio.destination);
 keeper.phase('speaking');src.start();let stopped=false;
 const bins=new Uint8Array(analyser.frequencyBinCount),time=new Float32Array(analyser.fftSize);
 function tick(){if(stopped)return;analyser.getByteFrequencyData(bins);analyser.getFloatTimeDomainData(time);const rms=Math.sqrt(time.reduce((s,x)=>s+x*x,0)/time.length);audioEvidence.samples++;audioEvidence.maxRms=Math.max(audioEvidence.maxRms,rms);keeper.spectrum({bins,sampleRate:audio.sampleRate,fftSize:256,rms});requestAnimationFrame(tick)}tick();
 window.audioStop=async()=>{stopped=true;src.stop();await audio.close();keeper.phase('idle');};window.audioPlaying=true;
};
</script>`;
const server=createServer(async(req,res)=>{try {
 const url=new URL(req.url,'http://127.0.0.1');
 if(url.pathname==='/'){res.setHeader('Content-Type','text/html;charset=utf-8');res.end(html(url.searchParams.has('freeze')));return;}
 if(url.pathname==='/favicon.ico'){res.writeHead(204);res.end();return;}
 let bytes,type;
 if(url.pathname==='/keeper.js'){bytes=url.searchParams.has('freeze')?frozen:source;type='text/javascript';}
 else if(['/shared-locale.js','/ui.generated.js'].includes(url.pathname)){bytes=await readFile(resolve(root,'web',url.pathname.slice(1)));type='text/javascript';}
 else if(url.pathname==='/speech.wav'){bytes=await readFile(process.env.AETHERION_FACE_PROOF_WAV||resolve(root,'.local/voice-proof-ru-RU.wav'));type='audio/wav';}
 else { const path=resolve(root,'.'+url.pathname.replace(/^\/assets\//,'/web/assets/')); if(!path.startsWith(root+'/'))throw new Error('Outside test root');bytes=await readFile(path);type=extname(path)==='.glb'?'model/gltf-binary':extname(path)==='.png'?'image/png':'text/javascript';}
 res.setHeader('Content-Type',type);res.end(bytes);
 }catch(e){res.writeHead(404);res.end(e.message)}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const report={status:'running',boundary:'Agent browser + real retained speech playback on private ephemeral server; neither physical tablet performance nor owner visual acceptance.',sources:{},phases:[],errors:[]};
for(const f of ['art/keeper-build.py','web/keeper.js','web/assets/gm_elder_head.glb'])report.sources[f]=createHash('sha256').update(await readFile(resolve(root,f))).digest('hex');
let browser;
try {
 browser=await chromium.launch({executablePath:await browserExecutablePath(),headless:true,args:['--no-sandbox','--enable-webgl']});report.browser=browser.version();
 const page=await browser.newPage({viewport:{width:900,height:800}});const faults=[];page.on('pageerror',e=>faults.push(e.message));
 await page.goto(`http://127.0.0.1:${server.address().port}`);await page.waitForFunction(()=>window.ready||window.readyError);assert.equal(await page.evaluate(()=>window.readyError),undefined);
 const initial=await page.evaluate(()=>keeper.telemetry());report.initial={...initial,vertices:undefined};
 assert.equal(initial.renderer,'webgl');assert.ok(initial.ready);assert.ok(Object.keys(initial.morphs).length>=16);assert.ok(Object.values(initial.morphs).every(x=>x>1e-5));
 async function sample(phase,ms=1850){
  const snapshots=[];const until=Date.now()+ms;while(Date.now()<until){snapshots.push(await page.evaluate(()=>({time:performance.now(),...keeper.telemetry()})));await page.waitForTimeout(90);}
  let last=snapshots[0].time,maxGap=0,changed=0,vertexDelta=0;
  for(let i=1;i<snapshots.length;i++){
   const a=snapshots[i-1],b=snapshots[i];let d=0;for(const mesh of Object.keys(a.influences))for(const key of Object.keys(a.influences[mesh]))d=Math.max(d,Math.abs(a.influences[mesh][key]-b.influences[mesh][key]));
   const vd=Math.max(...b.vertices.map((x,j)=>Math.abs(x-a.vertices[j])));vertexDelta=Math.max(vertexDelta,vd);
   if(d>1e-7&&vd>1e-9){changed++;maxGap=Math.max(maxGap,b.time-last);last=b.time;}maxGap=Math.max(maxGap,b.time-last);
   assert.equal(b.failure,null);assert.equal(b.renderer,'webgl');
  }
  assert.ok(changed>5,`${phase}: genuine morph + vertex changes`);assert.ok(maxGap<1500,`${phase}: anti-static 1.5s window`);assert.ok(vertexDelta>1e-6,`${phase}: actual deformation`);
  const summary={phase,samples:snapshots.length,changed,maxGapMs:maxGap,maxVertexDelta:vertexDelta,maxStaticMs:Math.max(...snapshots.map(s=>s.maxStaticMs)),maxJaw:Math.max(...snapshots.map(s=>s.influences.FaceMesh.jawOpen)),maxBlink:Math.max(...snapshots.map(s=>s.influences.EyelidLeft.eyeBlinkLeft)),headFirst:snapshots[0].headRotation,headLast:snapshots.at(-1).headRotation};
  report.phases.push(summary);await writeFile(resolve(out,phase+'-samples.json'),JSON.stringify(snapshots));await page.screenshot({path:resolve(out,phase+'.png')});return snapshots;
 }
 await sample('idle');
 await page.evaluate(()=>keeper.phase('listening'));await sample('listening');
 await page.evaluate(()=>keeper.phase('thinking'));const thinking=await sample('thinking');assert.ok(thinking.at(-1).influences.FaceMesh.eyeLookUpLeft>.2);
 await page.locator('#speak').click();await page.waitForFunction(()=>window.audioPlaying);const speaking=await sample('speaking',2400);assert.ok(Math.max(...speaking.map(x=>x.influences.FaceMesh.jawOpen))>.03);
 report.audio=await page.evaluate(()=>audioEvidence);assert.ok(report.audio.samples>20&&report.audio.maxRms>.005);await page.evaluate(()=>audioStop());
 await page.evaluate(()=>keeper.diceTarget({x:1.4,y:-.8,z:0}));await sample('dice');
 const gazeRight=await page.evaluate(()=>keeper.telemetry());await page.evaluate(()=>keeper.diceTarget({x:-1.4,y:.8,z:0}));await page.waitForTimeout(400);const gazeLeft=await page.evaluate(()=>keeper.telemetry());assert.ok(gazeRight.headRotation[1]>0&&gazeLeft.headRotation[1]<0);report.dice={right:gazeRight.headRotation,left:gazeLeft.headRotation};
 for(const [value,expected] of [[20,'triumphant'],[1,'sympathetic']]){await page.evaluate(v=>keeper.diceResult(v),value);await page.waitForTimeout(300);assert.equal(await page.evaluate(()=>keeper.telemetry().emotion),expected);}
 await page.evaluate(()=>{keeper.diceTarget(null);keeper.phase('idle')});await page.waitForTimeout(450);assert.ok(await page.evaluate(()=>keeper.telemetry().influences.FaceMesh.jawOpen)<.002);
 report.pageErrors=faults;assert.deepEqual(faults,[]);
 await page.emulateMedia({reducedMotion:'reduce'});await page.goto(`http://127.0.0.1:${server.address().port}`);await page.waitForFunction(()=>window.ready);await sample('reduced-motion',1800);
 const negative=await browser.newPage();await negative.goto(`http://127.0.0.1:${server.address().port}/?freeze=1`);await negative.waitForFunction(()=>window.ready);await negative.waitForFunction(()=>keeper.telemetry().renderer==='error-static',null,{timeout:5000});report.negative=await negative.evaluate(()=>keeper.telemetry());delete report.negative.vertices;assert.match(report.negative.failure,/frozen for 1.5s/);assert.equal(report.negative.ready,false);
 report.status='pass';
} catch(e){report.status='failed';report.errors.push(e.stack);process.exitCode=1;}
finally {if(browser)await browser.close();await new Promise(r=>server.close(r));await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({status:report.status,report:resolve(out,'report.json'),phases:report.phases,errors:report.errors},null,2));}
