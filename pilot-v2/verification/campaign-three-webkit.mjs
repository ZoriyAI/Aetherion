/**
 * Aetherion three-player WebKit proof. Node24 and JDK21; loopback services only.
 *
 * Offline preflight (never starts a listener, model or speech request):
 *   node pilot-v2/verification/campaign-three-webkit.mjs --check-inputs \
 *     --distribution /abs/server-app-2.0.0-dev --output /abs/new-proof \
 *     --scenario-file /abs/scenario.json --wav-dir /abs/wavs \
 *     --ai-port PORT --ai-model MODEL_ID --speech-port PORT
 *
 * Authorized live run: replace --check-inputs with --live and, if necessary, add
 *   --playwright-module /abs/playwright-core --webkit-executable /abs/pw_run.sh
 * Opt-in deterministic retry case: add --retry-third-voice-failures. First p3 STT
 * receives one labeled synthetic 503 before reaching the speech provider. The first
 * p3 voice SPEAK receives one labeled delivery 503 AFTER the real successful JVM
 * commit and read-only SQLite proof. Both retries must be automatic, with identical
 * capture bytes/headers and command verb/payload/op/revision/seat/game respectively.
 * No manual retry tap, replacement transcript or second STT after confirmation.
 * One durable SPEAK event must survive fresh JVMs and browser restart. Injected
 * faults prove recovery plumbing, not the cause of a spontaneous provider failure.
 * Set AETHERION_MODEL_RECOVERY_MS to the launch profile value to check readiness after provider interruptions.
 * Normal --live stays strict; every unexpected 503/error remains HOLD in both modes.
 * Source files resolve relative to this script; --source-root chooses a checkout.
 * Portable distributions containing lan/browser take precedence over source files.
 *
 * Example scenario.json (all data fictional; choose three different classes):
 * {"premise":"Наш собственный речной город. Трое героев встречаются у рынка.",
 *  "heroes":[{"name":"Таисия","basis":"BARBARIAN"},
 *            {"name":"Мирон","basis":"ROGUE"},
 *            {"name":"Нина","basis":"WIZARD"}]}
 * Premise, UI and synthetic microphone phrases for this verifier use Russian.
 * wav-dir: mic-0.wav..mic-2.wav plus phrases.json, an array of intended phrases.
 * The waveform replaces capture hardware only. Recognition and playback are real.
 *
 * One NEW SQLite game: world -> three sheets -> three public FREE scenes with
 * STT/review/live GM/TTS -> browser pause/readback -> another scene -> unanimous
 * visible finish votes -> CLOSED/readback. Snapshots/waits never send actions.
 * No fixture model replies, direct database writes, shared service restarts or deletion.
 * This proves automated digital workflows, not physical iPhone/human acceptance
 * or an independently generated literary epilogue. Failures retain all evidence.
 * Product timeouts are retained; test waits allow their complete response.
 */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdir,readFile,writeFile,appendFile,readdir,stat} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {createHash,randomBytes} from 'node:crypto';
import {parseArgs} from 'node:util';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
const help = `Three-player WebKit campaign proof (Node24, JDK21).

Required: --distribution DIR --output NEW-DIR --scenario-file FILE --wav-dir DIR
          --ai-port PORT --ai-model ID --speech-port PORT
Optional: --source-root DIR --playwright-module MODULE --webkit-executable FILE
          --check-inputs (offline validation only) --live (permit the live proof)
          --edit-third-voice (two pre-commit 503s, two receipt reads, user edits and confirms)
          --retry-third-voice-failures (explicit deterministic STT/committed SPEAK 503 case)

The WAV directory contains mic-0.wav, mic-1.wav, mic-2.wav and phrases.json:
three exact intended transcriptions in a JSON array. These WAVs replace only
microphone hardware; actual local STT, live AI and TTS remain required.
The scenario JSON contains premise, three heroes [{name,basis}], and optionally
closingWords (three strings). Use a fresh output directory for every run.
`;
const {values:options}=parseArgs({strict:true,allowPositionals:false,options:{
  help:{type:'boolean',short:'h'},live:{type:'boolean'},'check-inputs':{type:'boolean'},
  'retry-third-voice-failures':{type:'boolean'},'edit-third-voice':{type:'boolean'},
  distribution:{type:'string'},output:{type:'string'},'scenario-file':{type:'string'},
  'wav-dir':{type:'string'},'ai-port':{type:'string'},'ai-model':{type:'string'},
  'speech-port':{type:'string'},'source-root':{type:'string'},
  'playwright-module':{type:'string'},'webkit-executable':{type:'string'},
}});
if(options.help){console.log(help);process.exit(0);}
for(const key of ['distribution','output','scenario-file','wav-dir','ai-port','ai-model','speech-port']){
  assert.ok(options[key]?.trim(),'Missing --'+key+'; see --help');
}
function port(value,name){
  assert.ok(/^\d+$/.test(value)&&Number(value)>=1&&Number(value)<=65535,'Invalid --'+name);
  return String(Number(value));
}
const aiPort=port(options['ai-port'],'ai-port'),speechPort=port(options['speech-port'],'speech-port');
assert.ok(options['ai-model'].length<=180&&!/[\r\n\0]/.test(options['ai-model']),'Invalid model identifier');
const source=resolve(options['source-root']??fileURLToPath(new URL('../../',import.meta.url)));
const distribution=resolve(options.distribution),root=resolve(options.output);
const exists=path=>stat(path).then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error;});
const bundledLan=join(distribution,'lan');
const lan=await exists(join(bundledLan,'world-architect.mjs'))?bundledLan:join(source,'ops/pilot-2.0/lan');
const browserSource=await exists(join(lan,'browser/campaign.html'))?join(lan,'browser'):join(source,'pilot-v2/mobile-shell/src/browser');
const scenario=JSON.parse(await readFile(resolve(options['scenario-file']),'utf8'));
assert.ok(typeof scenario.premise==='string'&&scenario.premise.trim().length>0&&scenario.premise.length<=1000,'Scenario needs an original premise');
assert.ok(Array.isArray(scenario.heroes)&&scenario.heroes.length===3,'Scenario needs exactly three heroes');
assert.equal(new Set(scenario.heroes.map(hero=>hero.basis)).size,3,'Choose three distinct classes');
assert.equal(new Set(scenario.heroes.map(hero=>hero.name)).size,3,'Choose three distinct hero names');
assert.ok(scenario.heroes.every(hero=>typeof hero.name==='string'&&hero.name.trim()===hero.name&&hero.name.length>0&&typeof hero.basis==='string'),'Invalid hero definition');
const closingWords=scenario.closingWords??scenario.heroes.map(hero=>'Спасибо за встречу. '+hero.name+' запомнит эту историю.');
assert.ok(Array.isArray(closingWords)&&closingWords.length===3&&closingWords.every(line=>typeof line==='string'&&line.length<=200),'Invalid closing words');
const audioRoot=resolve(options['wav-dir']);
const phrases=JSON.parse(await readFile(join(audioRoot,'phrases.json'),'utf8'));
assert.ok(Array.isArray(phrases)&&phrases.length===3&&phrases.every(line=>typeof line==='string'&&line.trim()),'phrases.json needs three nonempty expected transcriptions');
const clips=await Promise.all([0,1,2].map(index=>readFile(join(audioRoot,'mic-'+index+'.wav'))));
for(const clip of clips)assert.ok(clip.length>44&&clip.toString('ascii',0,4)==='RIFF'&&clip.toString('ascii',8,12)==='WAVE','Input must be a real WAV');
await stat(join(distribution,'bin/server-app'));await stat(join(browserSource,'campaign.html'));
const editThird=options['edit-third-voice']===true;
assert.ok(!editThird||!options['retry-third-voice-failures'],'Run the two transport cases separately');
const rejected=[],probes=[];
if(options['check-inputs']){console.log(JSON.stringify({status:'PASS',scope:'offline inputs only',heroes:3,wavs:3,networkRequests:0}));process.exit(0);}
assert.equal(options.live,true,'Pass --live only when live inference and speech are authorized');
await mkdir(root,{mode:0o700}); // Existing evidence or game directories are never overwritten.
const save=(name,v)=>writeFile(join(root,name),JSON.stringify(v,null,2)+'\n',{flag:'wx',mode:0o600});
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const deliveryEvents=[];
const started=Date.now(),timeline=[],trace=[],errors=[],touches=[],snapshots=[],scenes=[],voiceRequests=[],voiceChecks=[];
let eventWrites=Promise.resolve(),campaignBusy=false,lostResponse=null,injectedStt=null;
const injectLostResponse=options['retry-third-voice-failures']===true;
let current='startup',browser,context,page,lastResult=null,server,origin,scenarioComplete=false,turnCounter=0,explicitActions=0;
function event(value){
 const row={at:new Date().toISOString(),elapsedMs:Date.now()-started,...value};timeline.push(row);console.log(JSON.stringify(row));
 eventWrites=eventWrites.then(()=>appendFile(join(root,'timeline.jsonl'),JSON.stringify(row)+'\n',{mode:0o600}));
 return eventWrites;
}
const mod=file=>import(pathToFileURL(file).href);
const {CampaignAccess,campaignRuntime}=await mod(join(lan,'campaign-access.mjs'));
const {createArchitect}=await mod(join(lan,'world-architect.mjs'));
const {classes,words}=await mod(join(browserSource,'campaign-words.mjs'));
const {classGuide}=await mod(join(browserSource,'campaign-class-guide.mjs'));
const {vocabulary}=await mod(join(browserSource,'campaign-world-terms.mjs'));
const {equipment}=await mod(join(browserSource,'campaign-equipment.mjs'));
const {voiceWords}=await mod(join(browserSource,'campaign-voice-words.mjs'));
const {CampaignVoice}=await mod(join(lan,'campaign-voice.mjs')),voice=new CampaignVoice(speechPort);
assert.ok(scenario.heroes.every(hero=>classes.includes(hero.basis)),'Scenario class is not in this client');
// Use the same validated recovery window as the launch profile. Do not forward unrelated environment variables.
const {modelRecoveryWindow}=await mod(join(lan,'local-model-recovery.mjs'));
const recoveryMs=modelRecoveryWindow(process.env);
const config={AETHERION_MODEL_RECOVERY_MS:String(recoveryMs),PATH:process.env.PATH,HOME:process.env.HOME,JAVA_HOME:process.env.JAVA_HOME,AETHERION_AI_PORT:aiPort,AETHERION_OPENING_ROSTER:process.env.AETHERION_OPENING_ROSTER??'1',AETHERION_AI_MODEL:options['ai-model'],AETHERION_CAMPAIGN_STREAM:'0',AETHERION_RECALL:'0'};
// Freeze served browser bytes, so concurrent source changes cannot replace a module mid-run.
const assets=new Map(),sourceHashes={};
for(const name of await readdir(browserSource)){
 if(!/\.(?:mjs|css|html)$/.test(name))continue;
 const original=await readFile(join(browserSource,name));let bytes=original;
 if(name==='campaign.html')bytes=Buffer.from(original.toString('utf8').replace('<body data-mode=','<body data-voice="local" data-mode='));
 assets.set('/client/'+name,{bytes,type:name.endsWith('.mjs')?'text/javascript':name.endsWith('.css')?'text/css':'text/html'});sourceHashes['browser/'+name]=sha(original);
}
for(const name of await readdir(lan))if(name.endsWith('.mjs'))sourceHashes['lan/'+name]=sha(await readFile(join(lan,name)));
assets.set('/launch.css',{bytes:await readFile(join(lan,'launch.css')),type:'text/css'});
assets.set('/campaign.webmanifest',{bytes:await readFile(join(lan,'campaign.webmanifest')),type:'application/manifest+json'});
await save('identity.json',{source:resolve(source),distribution:resolve(distribution),gameRoot:root,jarSha256:sha(await readFile(join(distribution,'lib/server-app-2.0.0-dev.jar'))),sourceHashes,liveProvider:{recoveryMs,origin:'http://127.0.0.1:'+aiPort,model:options['ai-model']},speech:'http://127.0.0.1:'+speechPort,microphone:'synthetic WAV hardware shim only',clips:clips.map((b,i)=>({file:'mic-'+i+'.wav',sha256:sha(b),expected:phrases[i]})),browserBytesFrozen:true,transportCase:editThird?'injected-before-commit-edit':injectLostResponse?'injected-third-voice-stt-and-committed-speak-503':'normal-live'});
let modelSequence=0;
async function liveFetch(url,options){
 assert.equal(new URL(url).origin,'http://127.0.0.1:'+aiPort,'Only the selected loopback provider');
 if(options.method==='GET'){
  assert.equal(new URL(url).pathname,'/v1/models');
  const result=await fetch(url,options);
  await event({type:'architect-readiness',status:result.status});
  return result;
 }
 const id=++modelSequence,at=Date.now(),body=JSON.parse(options.body),input=JSON.parse(body.messages[1].content);
 const codes=Object.fromEntries(Object.entries(input.issues??{}).filter(([key,value])=>/^[A-Z0-9_]+$/.test(value)&&/^(?:[A-Z_]+|spell:[a-z-]+|weapon:[a-z-]+|shield)$/.test(key)));
 await event({type:'architect-model-start',id,model:body.model,properties:Object.keys(body.response_format?.json_schema?.schema?.properties??{}),...(input.requestedKeys?{requestedKeys:input.requestedKeys}:{}),...(Object.keys(codes).length?{validationCodes:codes}:{})});
 try{const result=await fetch(url,options);await event({type:'architect-model-response',id,status:result.status,milliseconds:Date.now()-at});return result;}
 catch(error){await event({type:'architect-model-error',id,milliseconds:Date.now()-at,error:error.message,name:error.name});throw error;}
}
const architect=createArchitect({classes,vocabulary,classGuide,equipment,includeSpecies:true,includeAppearances:true,env:config,fetcher:liveFetch});
const access=new CampaignAccess(root,await campaignRuntime(distribution,root,config)),token=randomBytes(32).toString('hex');
// The adapter uses AETHERION_CAMPAIGN_STREAM=0: every request completes in a fresh JVM.
// Open only this NEW isolated game's database, never a source or household save.
const campaignFile=join(root,'campaigns',sha(token),'campaign.sqlite');
function durableSnapshot(){
 return JSON.parse(execFileSync('python3',['-B','-c',`import sys,json,sqlite3,pathlib,hashlib
with sqlite3.connect(pathlib.Path(sys.argv[1]).as_uri()+'?mode=ro',uri=True) as db:
 assert db.execute('PRAGMA integrity_check').fetchone()==('ok',)
 assert not db.execute('PRAGMA foreign_key_check').fetchall()
 payload=db.execute('SELECT payload FROM campaign_saves').fetchone()[0]
 events=db.execute('SELECT revision,operation,seat,verb FROM campaign_event_trail ORDER BY revision').fetchall()
 games=db.execute('SELECT game_id FROM campaign_identity').fetchall()
 print(json.dumps(dict(payloadSha256=hashlib.sha256(payload.encode()).hexdigest(),events=events,games=games)))`,campaignFile],{encoding:'utf8'}));
}

server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://127.0.0.1').pathname;
 try{
  assert.equal(req.socket.remoteAddress,'127.0.0.1');res.setHeader('Cache-Control','no-store');
  if(req.method==='POST'){
   assert.equal(req.headers.origin,origin);assert.equal(req.headers['x-preview'],'1');
   if(['/api/voice/stt','/api/voice/tts','/api/voice/sample'].includes(path)){
    const at=Date.now(),chunks=[];req.on('data',chunk=>chunks.push(chunk));
    const headers={origin:req.headers.origin,preview:req.headers['x-preview'],view:req.headers['x-table-view'],contentType:req.headers['content-type'],speechLocale:req.headers['x-speech-locale'],contentLength:req.headers['content-length']};
    if(injectLostResponse&&!injectedStt&&path==='/api/voice/stt'&&lastResult?.view?.seat==='p3'){
     for await(const _ of req){} // Fully consume the retained synthetic capture; no provider call.
     injectedStt={path,case:current,view:headers.view,headers,status:503,inputSha256:sha(Buffer.concat(chunks)),injected:true,providerCalled:false};
     voiceRequests.push(injectedStt);await save('injected-stt-503.json',injectedStt);await event({type:'injected-stt-503',...injectedStt});
     res.writeHead(503,{'Content-Type':'application/json'}).end(JSON.stringify({error:'injected-verification-stt-503'}));return;
    }
    const [bytes,mime,parts]=await voice.request(token,req,new AbortController().signal),entry={path,case:current,view:req.headers['x-table-view'],headers,status:200,milliseconds:Date.now()-at,inputSha256:sha(Buffer.concat(chunks)),outputSha256:sha(bytes),bytes:Buffer.byteLength(bytes),parts};
    if(injectLostResponse&&path==='/api/voice/stt'&&lastResult?.view?.seat==='p3'){
     assert.ok(injectedStt);assert.equal(entry.inputSha256,injectedStt.inputSha256,'Automatic STT retry retains the same capture bytes');
     assert.deepEqual(entry.headers,injectedStt.headers,'Automatic STT retry retains the same identity and content headers');
     assert.equal(voiceRequests.filter(r=>r.path==='/api/voice/stt'&&r.view===headers.view).length,1,'Only one STT retry allowed');
     injectedStt.retried={sameCapture:true,sameHeaders:true,providerCalled:true,status:200};
    }
    if(path.endsWith('/stt'))entry.text=JSON.parse(bytes).text;voiceRequests.push(entry);await event({type:'voice-result',...entry});
    if(path.endsWith('/tts'))await writeFile(join(root,'tts-'+voiceRequests.length+'.wav'),bytes,{flag:'wx',mode:0o600});
    res.writeHead(200,{'Content-Type':mime,'Content-Length':Buffer.byteLength(bytes),...(parts?{'X-Voice-Parts':String(parts)}:{})}).end(bytes);return;
   }
   let raw='';for await(const c of req)raw+=c;
   if(path==='/api/architect/roles'){
    await event({type:'architect-start'});res.writeHead(200,{'Content-Type':'application/x-ndjson'});
    const result=await architect(token,Buffer.from(raw),new AbortController().signal,entry=>{res.write(JSON.stringify(entry)+'\n');void event({type:'architect-stage',...entry});});
    await save('architect-result.json',result);await event({type:'architect-result',mode:result.mode});res.end(JSON.stringify({result})+'\n');return;
   }
   assert.equal(path,'/api/campaign');assert.equal(campaignBusy,false,'No overlapping campaign requests');campaignBusy=true;
   const request=JSON.parse(raw),at=Date.now(),seq=trace.length+1;
   if(editThird && request.verb==='SPEAK' && request.seat==='p3' && rejected.length<2){
    campaignBusy=false;
    if(rejected.length)assert.deepEqual(request,rejected[0]);
    rejected.push(request);
    await event({type:'injected-before-commit',attempt:rejected.length,status:503});
    res.writeHead(503,{'Content-Type':'application/json'}).end(JSON.stringify({status:503,view:null}));return;
   }
   const lose=injectLostResponse&&!lostResponse&&request.verb==='SPEAK'&&request.seat==='p3';
   const beforeLoss=lose?durableSnapshot():null;
   await event({type:'jvm-start',seq,verb:request.verb??'READ',seat:request.seat});
   if(editThird && request.checkSpeech){
    assert.equal(rejected.length,2);
    const {gameId,...checkSpeech}=rejected[0];
    assert.deepEqual(request,{gameId,checkSpeech});
    probes.push(seq);
   }else if(!request.verb)assert.deepEqual(request,{},'Resume is only an empty READ');
   let result;try{result=await access.request(token,Buffer.from(raw));}finally{campaignBusy=false;}
   const row={seq,verb:request.verb??'READ',operation:request.operation,expected:request.expected,seat:request.seat,input:request.input,status:result.status,revision:result.view?.revision,phase:result.view?.phase,viewSeat:result.view?.seat,gameId:result.gameId,requestSha256:sha(raw),milliseconds:Date.now()-at};
   trace.push(row);lastResult=result;voice.observe(token,result);await save('projection-'+seq+'.json',result);await save('command-'+seq+'.json',request);await event({type:'jvm-result',...row,input:undefined,operation:undefined,gameId:undefined});
   if(lose){
    assert.equal(result.status,200,'Inject only after a real successful commit; never conceal a natural 503');
    assert.equal(request.input?.line?.seat,'p3');assert.equal(request.input.line.kind,'FREE');
    assert.equal(voiceChecks.at(-1)?.seat,'p3');assert.equal(voiceChecks.at(-1)?.stt,true);
    const durable=durableSnapshot();assert.equal(durable.events.length,beforeLoss.events.length+1);
    assert.deepEqual(durable.events.at(-1),[request.expected+1,request.operation,'p3','SPEAK']);
    assert.deepEqual(durable.games,[[request.gameId]]);assert.equal(result.gameId,request.gameId);
    assert.equal(result.view.revision,request.expected+1);
    lostResponse={case:'injected-third-voice-stt-and-committed-speak-503',seq,request,requestSha256:sha(raw),committed:structuredClone(result),before:beforeLoss,durable};
    await save('lost-response-committed.json',lostResponse);
    await event({type:'injected-response-loss',case:lostResponse.case,seq,serverStatus:result.status,revision:result.view.revision,seat:request.seat,jvmCompleted:true,sqliteCommitted:true});
    lostResponse.pending=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('p2campaignOperation')));
    assert.deepEqual(lostResponse.pending,request,'Exact pending command retained before automatic delivery retry');
    trace.at(-1).deliveredStatus=503;
    res.writeHead(503,{'Content-Type':'application/json'}).end(JSON.stringify({error:'injected-verification-committed-speak-503'}));return;
   }
   res.writeHead(result.status,{'Content-Type':'application/json'}).end(JSON.stringify(result));return;
  }
  assert.equal(req.method,'GET');
  if(path==='/capture.wav'){const i=Number(new URL(req.url,'http://127.0.0.1').searchParams.get('clip'));assert.ok([0,1,2].includes(i));res.writeHead(200,{'Content-Type':'audio/wav'}).end(clips[i]);return;}
  const match=path.match(/^\/art\/([a-z0-9.-]+)$/);
  if(match){const bytes=await readFile(join(lan,'art',match[1]));res.writeHead(200,{'Content-Type':path.endsWith('.png')?'image/png':path.endsWith('.woff2')?'font/woff2':'image/jpeg'}).end(bytes);return;}
  const asset=path==='/'||path==='/campaign'?assets.get('/client/campaign.html'):assets.get(path);
  if(!asset){res.writeHead(404).end();return;}
  res.writeHead(200,{'Content-Type':asset.type}).end(asset.bytes);
 }catch(error){errors.push({path,current,message:error.message,code:error.code,status:error.status});await event({type:'adapter-error',path,error:error.message,code:error.code,status:error.status});if(!res.headersSent)res.writeHead(error.status??503);res.end();}
});
server.listen(0,'127.0.0.1');await once(server,'listening');origin='http://127.0.0.1:'+server.address().port;
const {webkit}=createRequire(import.meta.url)(options['playwright-module']??process.env.PLAYWRIGHT_MODULE??'playwright-core');
function microphoneShim(){
 window.metrics={starts:0,tracks:0,audioStarts:0,audioStops:0,audioEnded:0};
 class Recorder{static isTypeSupported(type){return type==='audio/wav';}constructor(){this.mimeType='audio/wav';this.state='inactive';}start(){this.state='recording';metrics.starts++;}stop(){this.state='inactive';queueMicrotask(()=>{this.ondataavailable?.({data:new Blob([window.captureBytes],{type:this.mimeType})});this.onstop?.();});}}
 Object.defineProperty(window,'MediaRecorder',{value:Recorder,configurable:true});Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>({getTracks:()=>[{stop(){metrics.tracks++;}}]})},configurable:true});
 window.setCapture=async i=>window.captureBytes=await(await fetch('/capture.wav?clip='+i)).arrayBuffer();
 const AC=window.AudioContext??window.webkitAudioContext,create=AC.prototype.createBufferSource;AC.prototype.createBufferSource=function(){const source=create.call(this),start=source.start.bind(source),stop=source.stop.bind(source);source.start=(...args)=>{metrics.audioStarts++;return start(...args);};source.stop=(...args)=>{metrics.audioStops++;return stop(...args);};source.addEventListener('ended',()=>metrics.audioEnded++);return source;};
}
async function openBrowser(state){
 browser=await webkit.launch({headless:true,executablePath:options['webkit-executable']??process.env.PLAYWRIGHT_EXECUTABLE_PATH});
 context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,...(state?{storageState:state}:{})});page=await context.newPage();await page.addInitScript(microphoneShim);page.setDefaultTimeout(30000);
 page.on('pageerror',error=>errors.push({current,page:error.message}));
 page.on('console',message=>{
   const event=message.text();
   if(event==='[WARN] component=SPEECH event=RETRY'||event==='[INFO] component=SPEECH event=RETRIED')deliveryEvents.push(event);
 });
 page.on('request',request=>assert.equal(new URL(request.url()).origin,origin,'Browser dependencies stay on own loopback origin'));
 await page.goto(origin);await ready();
}
async function ready(){await page.waitForFunction(()=>document.querySelector('#stage')?.getAttribute('aria-busy')==='false',{},{timeout:530000});}
async function snapshot(label){
 current=label;const count=trace.length;await page.screenshot({path:join(root,label+'.png')});
 const data=await page.evaluate(()=>({text:document.body.innerText,width:innerWidth,scrollWidth:document.documentElement.scrollWidth,seatHeadline:document.querySelector('h2')?.textContent,draft:document.querySelector('textarea[name=words]')?.value,buttons:[...document.querySelectorAll('button')].filter(x=>x.getClientRects().length).map(x=>({text:x.textContent,disabled:x.disabled}))}));
 assert.equal(data.width,390);assert.ok(data.scrollWidth<=391,'No horizontal overflow');assert.equal(trace.length,count,'Snapshot never sends a command');snapshots.push(label);await save(label+'.json',data);
}
async function tap(control){
 await control.scrollIntoViewIfNeeded();const geometry=await control.evaluate(el=>{const r=el.getBoundingClientRect();return {text:el.innerText,width:r.width,height:r.height,centerHit:el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};});
 assert.ok(geometry.width>=44&&geometry.height>=44&&geometry.centerHit,JSON.stringify(geometry));touches.push(geometry);explicitActions++;await control.tap();
}
async function command(action,verb){
 const expected=lastResult?.view?.revision??0,previous=trace.length;
 const wait=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/campaign',{timeout:530000});
 await action();const response=await wait,result=await response.json();await ready();
 assert.equal(response.status(),200,JSON.stringify(result));assert.equal(trace.length,previous+1,'Exactly one command per explicit UI action');assert.equal(trace.at(-1).verb,verb);assert.equal(result.view.revision,expected+1);
 if(trace[previous-1]?.gameId)assert.equal(result.gameId,trace[previous-1].gameId,'Same game identity');return result;
}
// Two rejected deliveries must never become a turn. Only the explicit revised submission may commit.
async function editRejectedThirdVoice(text){
 const before=durableSnapshot();
 await tap(page.getByRole('button',{name:words.RU.confirm,exact:true}));
 const edit=page.getByRole('button',{name:words.RU.speechEdit,exact:true});
 await edit.waitFor({timeout:60000});await ready();
 assert.equal(probes.length,1);assert.deepEqual(durableSnapshot(),before);
 await snapshot('third-voice-recovery');
 await tap(edit);
 const field=page.locator('textarea[name=words]');
 await field.waitFor({timeout:60000});await ready();
 assert.equal(probes.length,2);assert.equal(await field.inputValue(),text);
 assert.deepEqual(durableSnapshot(),before);
 await snapshot('third-voice-edit');
 const changed=text+' Я остаюсь здесь.';
 await field.fill(changed);
 await tap(page.getByRole('button',{name:words.RU.review,exact:true}));
 assert.deepEqual(durableSnapshot(),before);
 return changed;
}
async function retryLostThirdVoice(){
 const before=trace.length,sttBefore=voiceRequests.filter(r=>r.path==='/api/voice/stt').length,actionsBefore=explicitActions;
 assert.deepEqual(injectedStt?.retried,{sameCapture:true,sameHeaders:true,providerCalled:true,status:200},'Third voice capture automatically retried the single injected STT failure');
 const microphoneBefore=await page.evaluate(()=>({...metrics}));
 let deliveries=0;
 const responseWait=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/campaign'&&++deliveries===2,{timeout:530000});
 await tap(page.getByRole('button',{name:words.RU.confirm,exact:true}));
 const response=await responseWait,result=await response.json();await ready();
 assert.ok(lostResponse,'The explicitly requested fault was injected after commit');
 assert.equal(trace.length,before+2,'One SPEAK plus exactly one automatic retry');
 assert.equal(explicitActions,actionsBefore+1,'Confirmation is the only tap; no manual retry');
 assert.equal(trace[before].status,200,'Original JVM committed successfully');assert.equal(trace[before].deliveredStatus,503,'Only its delivery receives the labeled fault');
 assert.equal(response.status(),200,JSON.stringify(result));
 const repeated=JSON.parse(await readFile(join(root,'command-'+trace.length+'.json'),'utf8'));
 assert.deepEqual(repeated,lostResponse.request,'Retry retains verb/payload/op/revision/seat/game');
 assert.equal(trace.at(-1).requestSha256,lostResponse.requestSha256,'Retry body is byte-identical');
 assert.deepEqual(result,lostResponse.committed,'Retry returns the exact committed outcome and revision');
 assert.deepEqual(durableSnapshot(),lostResponse.durable,'Fresh retry JVM leaves payload and all events unchanged');
 assert.equal(await page.evaluate(()=>sessionStorage.getItem('p2campaignOperation')),'null','Acknowledged operation is cleared');
 assert.equal(await page.locator('textarea[name=words]').inputValue(),'','Accepted speech draft clears');
 assert.equal(voiceRequests.filter(r=>r.path==='/api/voice/stt').length,sttBefore,'Confirmation retry never repeats STT');
 const microphoneAfter=await page.evaluate(()=>({...metrics}));
 assert.equal(microphoneAfter.starts,microphoneBefore.starts,'Retry never records again');
 assert.equal(microphoneAfter.tracks,microphoneBefore.tracks,'Retry never reacquires capture');
 lostResponse.retry={seq:trace.length,automatic:true,manualRetryTaps:0,byteIdentical:true,sameOutcome:true,durableExactlyOnce:true,freshJvm:true,sttRequests:0};
 await save('lost-response-retried.json',lostResponse);await event({type:'injected-response-retry-proved',case:lostResponse.case,seq:trace.length,revision:result.view.revision,sttRequests:0,manualRetryTaps:0});
 // Reopen before any later action can legitimately change this database.
 await restart('third-voice-post-retry-restart');
 assert.deepEqual(lastResult,lostResponse.committed);assert.deepEqual(durableSnapshot(),lostResponse.durable);
 assert.equal(voiceRequests.filter(r=>r.path==='/api/voice/stt').length,sttBefore);
 lostResponse.restart={readOnly:true,freshJvm:true,sameOutcome:true,durableExactlyOnce:true,sttRequests:0};
 await save('lost-response-restarted.json',lostResponse);return result;
}
async function waitNoActions(label,milliseconds=1000){
 const count=trace.length;await page.waitForTimeout(milliseconds);assert.equal(trace.length,count,'Waiting does not send actions');await event({type:'passive-wait-verified',label,milliseconds,commands:0});
}
async function pass(seat){
 assert.equal(lastResult.view.phase,'PLAY');await page.locator('[name=next]').selectOption(seat);
 const result=await command(()=>tap(page.getByRole('button',{name:words.RU.pass,exact:true})),'PASS');assert.equal(result.view.phase,'HANDOFF');assert.equal(result.view.seat,seat);assert.deepEqual(Object.keys(result.view).sort(),['phase','revision','seat']);
 await snapshot('handoff-'+trace.length+'-'+seat);await waitNoActions('handoff');
 const revealed=await command(()=>tap(page.getByRole('button',{name:words.RU.reveal,exact:true})),'REVEAL');assert.equal(revealed.view.seat,seat);assert.equal(revealed.view.phase,'PLAY');assert.equal(await page.locator('textarea[name=words]').inputValue(),'');
 await snapshot('revealed-'+trace.length+'-'+seat);
}
async function sheet(seat){
 assert.equal(lastResult.view.seat,seat);assert.equal(lastResult.view.sheet,null);await snapshot('sheet-'+seat+'-before');
 const result=await command(()=>tap(page.locator('[data-accept-ready-sheet]')),'SHEET');assert.ok(result.view.sheet);assert.ok(result.view.stats.hp>0);assert.ok(result.view.runtime);await save('sheet-'+seat+'-accepted.json',{hero:result.view.company.heroes.find(h=>h.seat===seat),sheet:result.view.sheet,stats:result.view.stats,runtime:result.view.runtime,selectedSpells:result.view.selectedSpells,training:result.view.training});await snapshot('sheet-'+seat+'-after');
}
async function speak(seat,second=false){
 assert.equal(lastResult.view.seat,seat);assert.ok(lastResult.view.sheet);
 const person=lastResult.view.world.person,hero=lastResult.view.company.heroes.find(h=>h.seat===seat).character;
 const question=second?'Хочу вернуться к нашему разговору. Что вы уже рассказали нашей компании об этом месте?':{p1:'Что сейчас больше всего тревожит местных?',p2:'Как здесь принято помогать друг другу?',p3:'Что приезжему важно знать об этом месте?'}[seat];
 let text='Я обращаюсь к жителю по имени '+person+': Я '+hero+'. '+question;
 await page.locator('[name=kind]').selectOption('FREE');
 if(!second){
  const index=Number(seat.slice(1))-1,count=trace.length,captureActions=explicitActions;await page.evaluate(i=>setCapture(i),index);await tap(page.locator('[data-voice-action=record]'));await page.getByRole('status').filter({hasText:/Идёт запись/}).waitFor();await tap(page.locator('[data-voice-action=record]'));await page.getByRole('status').filter({hasText:/Проверьте текст/}).waitFor({timeout:60000});
  assert.equal(explicitActions,captureActions+2,'Start and stop are the only capture taps; retry is automatic');
  text=await page.locator('textarea[name=words]').inputValue();const normalize=s=>s.toLowerCase().replace(/[\p{P}\s]+/gu,' ').trim();assert.equal(normalize(text),normalize(phrases[index]),'Player must review an inaccurate transcript, never replace it automatically');assert.equal(trace.length,count,'Dictation cannot send a turn');assert.equal(voiceRequests.at(-1).inputSha256,sha(clips[index]));voiceChecks.push({seat,transcript:text,intended:phrases[index],stt:true,exactWaveform:true,reviewed:true});await snapshot('dictation-'+seat);
 }else await page.locator('textarea[name=words]').fill(text);
 const before=trace.length;await tap(page.getByRole('button',{name:words.RU.review,exact:true}));assert.equal(trace.length,before,'Review does not submit');await snapshot('turn-'+(++turnCounter)+'-'+seat+'-review');await waitNoActions('turn-review');
 const editing=editThird&&seat==='p3'&&!second;
 if(editing)text=await editRejectedThirdVoice(text);
 const result=injectLostResponse&&seat==='p3'&&!second?await retryLostThirdVoice():await command(()=>tap(page.getByRole('button',{name:words.RU.confirm,exact:true})),'SPEAK');
 if(editing){
  const rows=durableSnapshot().events;
  assert.ok(!rows.some(row=>row[1]===rejected[0].operation));
  assert.deepEqual(rows.at(-1),[rejected[0].expected+1,trace.at(-1).operation,'p3','SPEAK']);
  assert.equal(trace.at(-1).input.line.words,text);
  await save('speech-edit-proof.json',{injected:rejected.length,probes,revision:result.view.revision,exactlyOnce:true});
 }
 await snapshot('turn-'+turnCounter+'-'+seat+'-answer');
 const entry=result.view.recent?.findLast(item=>item.hero?.seat===seat&&item.hero?.words===text);
 assert.ok(entry,'Current FREE words persisted in shared recent history');assert.equal(entry.gm.kind,'SCENE','Shared scene, not a private QUESTION or unresolved clarification');assert.equal(result.view.pending,null);assert.equal(result.view.activity,null);assert.equal(result.view.plan,null);
 scenes.push({seat,words:text,revision:result.view.revision,reply:entry.gm.reply,development:entry.gm.development,place:result.view.world.place});await save('scene-'+turnCounter+'.json',scenes.at(-1));
 if(!second){
  const count=trace.length,voiceCount=voiceRequests.length;
  const before=await page.evaluate(()=>({...metrics}));
  const play=page.locator('[data-voice-action=play]');await tap(play);
  // The play label returns only after all segments, or after a visible error.
  await page.waitForFunction(label=>document.querySelector('[data-voice-action=play]')?.textContent===label,voiceWords.RU.voicePlay,{timeout:530000});
  // Production CSS hides an empty status span; role queries omit it after success.
  const playbackStatus=play.locator('..').locator(':scope > span[role="status"]');
  assert.equal(await playbackStatus.count(),1,'Playback retains its status element');
  assert.equal(await playbackStatus.textContent(),'','Playback must finish without an error');
  const audio=await page.evaluate(()=>({...metrics}));
  const requests=voiceRequests.slice(voiceCount).filter(request=>request.path==='/api/voice/tts');
  assert.ok(requests.length>0,'Actual TTS request required');
  const parts=requests[0].parts??1;
  assert.equal(requests.length,parts,'Every narration segment was requested');
  assert.equal(audio.audioStarts-before.audioStarts,parts,'Every segment decoded and started');
  assert.equal(audio.audioEnded-before.audioEnded,parts,'Every segment completed');
  assert.equal(audio.audioStops,before.audioStops,'No cancellation counted as completion');
  assert.equal(trace.length,count,'Playback never sends a campaign action');
  Object.assign(voiceChecks.at(-1),{ttsDecodedStartedCompleted:true,parts,audioMetrics:audio});
  await snapshot('spoken-answer-'+seat);
 }
}
async function restart(label){
 const canonical=structuredClone(lastResult),before=trace.length,state=await context.storageState();await save(label+'-before.json',canonical);await browser.close();browser=null;
 await event({type:'browser-pause',label,revision:canonical.view.revision,seat:canonical.view.seat});
 await openBrowser(state);assert.equal(trace.length,before+1);assert.equal(trace.at(-1).verb,'READ');assert.deepEqual(lastResult,canonical,'Pause/resume preserves exact canonical response and revision');
 if(lastResult.view.phase==='PLAY'&&!lastResult.view.finale)assert.equal(await page.locator('textarea[name=words]').inputValue(),'');
 await waitNoActions(label+'-after-restart');await snapshot(label+'-restored');await event({type:'same-revision-resume',label,revision:lastResult.view.revision,seat:lastResult.view.seat});
}
try{
 await openBrowser();assert.equal(lastResult.view,null);assert.equal(trace.length,1);await snapshot('01-fresh-entry');
 await tap(page.locator('.seat-buttons').getByRole('button',{name:'3',exact:true}));await page.locator('[name=premise]').fill(scenario.premise);await snapshot('02-premise-three');
 const generation=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/architect/roles',{timeout:340000});await tap(page.getByRole('button',{name:'Изучить мир и подобрать героев',exact:true}));const stream=await generation;await stream.finished();
 const text=await stream.text(),events=text.trim().split('\n').filter(Boolean).map(row=>JSON.parse(row));await save('architect-stream.json',{status:stream.status(),events});assert.ok(events.at(-1)?.result,'Architect ended without a result');assert.equal(events.at(-1).result.mode,'model');await page.locator('[data-world-accept]').waitFor();await snapshot('03-world-book');await tap(page.locator('[data-world-accept]'));
 for(const [index,hero] of scenario.heroes.entries()){
  assert.equal(await page.locator('.class-grid [data-class-choice]').count(),12);await tap(page.locator('[data-class-choice='+hero.basis+']'));await page.locator('[name=p'+(index+1)+'character]').fill(hero.name);await snapshot('04-hero-'+(index+1));await tap(page.locator('[data-setup-next]'));
 }
 assert.equal(await page.locator('.party-recap .party-member').count(),3);await snapshot('05-party-review');let result=await command(()=>tap(page.locator('[data-setup-actions=review] button[type=submit]')),'CREATE');assert.equal(result.view.phase,'DRAFT');await snapshot('06-draft');result=await command(()=>tap(page.getByRole('button',{name:words.RU.accept,exact:true})),'ACCEPT');assert.equal(result.view.phase,'PLAY');assert.equal(result.view.seat,'p1');
 for(const seat of ['p1','p2','p3']){
  if(lastResult.view.seat!==seat)await pass(seat);await sheet(seat);await speak(seat);
  const seen=new Set(lastResult.view.recent.map(item=>item.hero.seat));for(const prior of scenes)assert.ok(seen.has(prior.seat),'Public scene remains visible to next players');
 }
 assert.deepEqual([...new Set(scenes.map(s=>s.seat))],['p1','p2','p3']);await restart('07-pause-after-all-three');
 await pass('p1');await speak('p1',true);await snapshot('08-resumed-public-scene');
 const shared=new Set(lastResult.view.recent.map(item=>item.hero.seat));assert.deepEqual([...shared].sort(),['p1','p2','p3']);
 await restart('09-pause-before-finish');
 if(lastResult.view.canFinish===true){
  await tap(page.getByText(words.RU.finaleOptions,{exact:true}));await snapshot('10-finish-visible');
  result=await command(()=>tap(page.locator('[data-action=finish]')),'FINALE');assert.equal(result.view.finale.stage,'CLOSE');
  for(const seat of ['p1','p2','p3']){
   if(lastResult.view.phase==='HANDOFF'){
    assert.equal(lastResult.view.seat,seat);assert.deepEqual(Object.keys(lastResult.view).sort(),['phase','revision','seat']);await snapshot('finale-handoff-'+seat);await waitNoActions('finale-handoff');await command(()=>tap(page.getByRole('button',{name:words.RU.reveal,exact:true})),'REVEAL');
   }
   assert.equal(lastResult.view.seat,seat);await page.locator('#finale-sign-form [name=words]').fill(closingWords[Number(seat.slice(1))-1]);await snapshot('finale-'+seat+'-vote');result=await command(()=>tap(page.locator('[data-action=finale-sign]')),'FINALE');
  }
  assert.equal(result.view.finale.stage,'CLOSED');assert.deepEqual([...result.view.finale.signed].sort(),['p1','p2','p3']);assert.deepEqual([...new Set(result.view.finale.memories.map(m=>m.seat))].sort(),['p1','p2','p3']);await snapshot('11-closed-shared-memory');await restart('12-closed-pause');
 }else throw Error('No visible finish consent: keep same database and report barrier');
 if(injectLostResponse)assert.deepEqual(deliveryEvents,Array(2).fill(['[WARN] component=SPEECH event=RETRY','[INFO] component=SPEECH event=RETRIED']).flat());
 await save('delivery-events.json',deliveryEvents);
 if(injectLostResponse)assert.equal(lostResponse?.restart?.durableExactlyOnce,true,'Opt-in case must complete all retry and restart checks');
 assert.deepEqual(errors,[]);await eventWrites;scenarioComplete=true;await save('proof.json',{status:'PASS',engine:'WebKit',version:browser.version(),viewport:{width:390,height:844},source:resolve(source),distribution:resolve(distribution),origin,provider:{origin:'http://127.0.0.1:'+aiPort,model:options['ai-model']},scriptedReplies:false,transportCase:editThird?'injected-before-commit-edit':injectLostResponse?'injected-third-voice-stt-and-committed-speak-503':'normal-live',lostResponse,injectedStt,players:'automated explicit UI actions',sameFreshDatabase:true,trace,scenes,timeline,touches,snapshots,voiceRequests,voiceChecks,explicitActions,physicalIPhone:false,hardwareMicrophone:false,acousticLoudness:false,humanAcceptance:false,generatedLiteraryEpilogue:false});await event({type:'scenario-complete',status:'PASS',revision:lastResult.view.revision});
}catch(error){const step=current;await snapshot('barrier-screen').catch(()=>{});await save('barrier.json',{status:'HOLD',step,current,error:error.message,stack:error.stack,trace,scenes,timeline,errors,lastResult});console.error(error);process.exitCode=1;}
finally{await browser?.close();await new Promise(resolve=>server.close(resolve));await event({type:'isolated-listener-closed',scenarioComplete});await eventWrites;}
