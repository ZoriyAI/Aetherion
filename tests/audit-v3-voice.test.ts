import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {createVoice} from '../web/voice.js'
import {createSharedVoice} from '../web/shared-voice.js'
import {createSharedPrivacy} from '../web/shared-privacy.js'
import {sharedNarration,createSharedNarrationPlayback} from '../web/shared-narration.js'
import {publicSharedDiceResults} from '../web/dice-polyhedra.js'

const tick=async()=>{for(let i=0;i<30;i++)await Promise.resolve()}
function deferred<T>(){let resolve!:(value:T)=>void,reject!:(error:Error)=>void;const promise=new Promise<T>((yes,no)=>{resolve=yes;reject=no});return {promise,resolve,reject}}
class Element extends EventTarget {
 dataset:any={};style:any={};children:any[]=[];textContent='';open=false;hidden=false;disabled=false
 setAttribute(_key:string,_value:string){} removeAttribute(_key:string){} focus(){} scrollIntoView(){}
 querySelector(){return new Element()} replaceChildren(...values:any[]){this.children=values} showModal(){this.open=true} close(){this.open=false}
}
class Doc extends EventTarget {hidden=false;createElement(){return new Element()}}

// Execute the actual local audio adapter; only browser hardware and the local
// HTTP response are controlled. start() never synthesizes an ended callback.
function audioHarness(options:{fetchGate?:Promise<void>,decodeGate?:Promise<void>,resumeGate?:Promise<void>,tts?:boolean,unlocked?:boolean,startFails?:boolean,fetchFails?:boolean,decodeFails?:boolean}={}){
 const old=Object.fromEntries(['window','document','fetch','navigator'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]))
 const doc=new Doc(),sources:any[]=[],errors:string[]=[],states:string[]=[]
 class Audio {
  state=options.resumeGate?'suspended':'running';sampleRate=48000;destination={}
  async resume(){await options.resumeGate;this.state='running'} async close(){this.state='closed'}
  createAnalyser(){return {fftSize:256,frequencyBinCount:128,smoothingTimeConstant:0,connect(){},disconnect(){},getFloatTimeDomainData(v:Float32Array){v.fill(0)},getByteFrequencyData(v:Uint8Array){v.fill(0)}}}
  async decodeAudioData(){await options.decodeGate;if(options.decodeFails)throw Error('decode fixture failure');return {duration:1}}
  createBufferSource(){const source={onended:null as null|(()=>void),buffer:null,started:false,stopped:false,connect(){},disconnect(){},start(){if(options.startFails)throw Error('start fixture failure');source.started=true},stop(){source.stopped=true;source.onended?.()},end(){source.onended?.()}};sources.push(source);return source}
 }
 const win=Object.assign(new EventTarget(),{AudioContext:Audio,location:{origin:'http://127.0.0.1:1234'},Event})
 Object.defineProperties(globalThis,{
  window:{value:win,writable:true,configurable:true},document:{value:doc,writable:true,configurable:true},
  navigator:{value:{userActivation:{isActive:options.unlocked!==false}},writable:true,configurable:true},
  fetch:{value:async(url:string)=>{
   if(String(url).endsWith('/status'))return Response.json({local:true,stt:true,tts:options.tts!==false,ttsLocales:['ru-RU','en-US']})
   await options.fetchGate;if(options.fetchFails)return new Response('failed',{status:503});return new Response(new Uint8Array([1,2,3]))
  },writable:true,configurable:true}
 })
 const voice=createVoice({onError:(e:string)=>errors.push(e),onState:(s:any)=>states.push(s.state)})
 return {voice,doc,win,sources,errors,states,async ready(){await voice.setLocal('/audio')},restore(){voice.stop();for(const [key,descriptor]of Object.entries(old))if(descriptor)Object.defineProperty(globalThis,key,descriptor);else Reflect.deleteProperty(globalThis,key)}}
}

test('DEF-01 actual voice promise remains pending after start and succeeds only on natural ended',async()=>{
 const h=audioHarness();try{
  await h.ready();let result:unknown='pending';const playback=h.voice.speak('Public fixture').then(value=>result=value);await tick()
  assert.equal(h.sources.length,1);assert.equal(h.sources[0].started,true);assert.equal(result,'pending');assert.equal(h.states.at(-1),'speaking')
  h.sources[0].end();await playback;assert.equal(result,true);assert.equal(h.states.at(-1),'idle')
 }finally{h.restore()}
})

test('DEF-01 stop settles false during resume, fetch, decode and playback; late work cannot revive it',async()=>{
 for(const stage of ['resumeGate','fetchGate','decodeGate','playback'] as const){
  const gate=deferred<void>(),h=audioHarness(stage==='playback'?{}:{[stage]:gate.promise});try{
   await h.ready();const playing=h.voice.speak('Interrupted fixture');await tick();const staleEnd=h.sources[0]?.onended
   h.voice.stop();assert.equal(await playing,false,stage);staleEnd?.();gate.resolve();await tick()
   assert.equal(h.sources.filter(source=>source.started&&!source.stopped).length,0,stage);assert.equal(h.states.at(-1),'idle')
  }finally{h.restore()}
 }
})

test('DEF-01 unsupported, locked, fetch, decode and source failures cannot report completion',async()=>{
 for(const option of [{tts:false},{unlocked:false},{fetchFails:true},{decodeFails:true},{startFails:true}]){
  const h=audioHarness(option);try{await h.ready();assert.equal(await h.voice.speak('Failure fixture'),false);assert.ok(h.errors.length)}finally{h.restore()}
 }
})

test('DEF-01 replaced audio cannot finish its successor with an old ended callback',async()=>{
 const h=audioHarness();try{
  await h.ready();const first=h.voice.speak('First fixture');await tick();const ended=h.sources[0].onended
  let result:unknown='pending';const second=h.voice.speak('Second fixture').then(value=>result=value);await tick()
  assert.equal(await first,false);ended();await tick();assert.equal(result,'pending');assert.equal(h.sources.length,2)
  h.sources[1].end();await second;assert.equal(result,true)
 }finally{h.restore()}
})

test('DEF-01 shared transport retains ownership through natural idle and returns false on barge-in and hidden page',async()=>{
 const h=audioHarness();const shared=createSharedVoice({}, {document:h.doc,window:h.win});try{
  await h.ready();const first=shared.speak('Complete fixture');await tick();assert.equal(shared.getState().phase,'speaking')
  h.sources[0].end();assert.equal(await first,true);assert.equal(shared.getState().phase,'idle')
  const second=shared.speak('Hidden fixture');await tick();h.doc.hidden=true;h.doc.dispatchEvent(new Event('visibilitychange'));assert.equal(await second,false)
  h.doc.hidden=false;const third=shared.speak('Barge fixture');await tick();assert.equal(shared.start(1),true);assert.equal(await third,false)
 }finally{shared.destroy();h.restore()}
})

test('DEF-01 cancellation while shared audio readiness is pending returns false promptly',async()=>{
 const gate=deferred<boolean>(),doc=new Doc(),win=new EventTarget()
 const shared=createSharedVoice({}, {document:doc,window:win,createTransport:()=>({setLocale(){},setLocal:()=>gate.promise,bind:()=>()=>{},stop(){},speak:()=>true})})
 const pending=shared.speak('Readiness fixture');shared.stop();assert.equal(await pending,false);gate.resolve(true);await tick();assert.equal(shared.getState().phase,'idle');shared.destroy()
})

function clientHarness(storage=new Map<string,string>()){
 const doc=Object.assign(new Doc(),{body:{dataset:{}},documentElement:{lang:''},title:'',querySelectorAll:()=>[] as Element[]})
 const elements=new Map<string,Element>();Object.assign(doc,{querySelector:(key:string)=>{if(['#world-form','#hero-form','#intent-form'].includes(key))return null;if(!elements.has(key))elements.set(key,new Element());return elements.get(key)}})
 const speeches:{text:string,locale:string,result:ReturnType<typeof deferred<boolean>>}[]=[],sockets:any[]=[]
 class Socket {static OPEN=1;readyState=1;onmessage:any;onclose:any;sent:any[]=[];constructor(){sockets.push(this)}close(){this.readyState=3}send(value:string){this.sent.push(JSON.parse(value))}}
 const voice={speak(text:string,locale:string){const result=deferred<boolean>();speeches.push({text,locale,result});return result.promise},stop(){},start:()=>true,cancel(){},release(){}}
 const sandbox:any={document:doc,window:new EventTarget(),location:{search:'',protocol:'http:',host:'fixture'},localStorage:{getItem:(key:string)=>storage.get(key)??null,setItem:(key:string,value:string)=>storage.set(key,value)},
  createSharedVoice:()=>voice,createSharedPrivacy,sharedNarration,createSharedNarrationPlayback,publicSharedDiceResults,tableText:(_l:string,key:string)=>key,pickSpokenClass(){},aimHandoff(){},render(){},mountSharedStage:()=>({update(){},dispose(){}}),mountKeeper:()=>({phase(){}}),mountDice:()=>()=>{},ResizeObserver:class{observe(){}},WebSocket:Socket,URLSearchParams,crypto:globalThis.crypto,scrollTo(){},setTimeout:()=>0,clearTimeout(){},setInterval:()=>0,console}
 const code=readFileSync(new URL('../web/shared.js',import.meta.url),'utf8').replace(/^import .*\n/gm,'')+`\nglobalThis.client={
  createIdentity(value){identity=value},connect:()=>connect(()=>{}),resume,newWorld,disconnect,secret,conceal,stopNarration,
  press:()=>press({dataset:{seat:1}},'Space'),
  locale:()=>click('locale'),voiceToggle:()=>click('voice'),
  subtitle(text){$('#subtitle').textContent=text},
  getIdentity:()=>identity,getNarration:()=>narration.getState(),
  packet(value){connection.onmessage({data:JSON.stringify(value)})}
 };`
 runInNewContext(code,sandbox,{filename:'web/shared.js'})
 const client=sandbox.client
 const identity={campaign:'campaign-fixture',player:'player-fixture',token:'seat-fixture'}
 const room=(seq=1,extra={})=>({type:'ROOM_SYNC',campaign_id:identity.campaign,player_id:identity.player,table_mode:'shared_device',state_version:seq,narration_seq:seq,player_count:1,phase:'explore',turn_floor:identity.player,
  gm:'Public GM fixture',world:{setting:'fantasy',prompt:'Public world'},seats:[{player_id:identity.player,seat_index:1,hero_name:'Lira',ready:true}],plans:[],reactions:[],result:'ok',...extra})
 const begin=(extra={})=>{client.createIdentity({...identity,...extra});client.connect();client.packet({type:'HELLO'})}
 const emit=(seq=1,extra={})=>client.packet(room(seq,extra))
 return {client,doc,storage,speeches,sockets,begin,emit,room}
}

test('DEF-01 actual shared client persists only numeric completed cursor and replays an unconfirmed legacy dispatch on reload',async()=>{
 const h=clientHarness();h.begin({narrationSeq:7});h.emit(7)
 assert.equal(h.speeches.length,1);assert.ok(h.speeches[0].text.includes('Public GM fixture'));assert.equal(h.storage.size,0)
 h.emit(7);assert.equal(h.speeches.length,1,'duplicate does not interrupt active audio')
 assert.equal(h.client.getNarration().receivedNarrationSeq,7);assert.equal(h.client.getNarration().dispatchedNarrationSeq,7);assert.equal(h.client.getNarration().completedNarrationSeq,null)
 h.speeches[0].result.resolve(true);await tick()
 const saved=JSON.parse(h.storage.get('aetherion.shared.v16')!)[0];assert.equal(saved.completedNarrationSeq,7);assert.equal(saved.narrationSeq,7)
 assert.doesNotMatch(h.storage.get('aetherion.shared.v16')!,/Public GM fixture|Public world/)
 const reload=clientHarness(h.storage);reload.client.resume();reload.client.packet({type:'HELLO'});const req=reload.sockets.at(-1).sent.at(-1);reload.emit(7,{turn_id:req.turn_id})
 assert.equal(reload.speeches.length,1);assert.ok(!reload.speeches[0].text.includes('Public GM fixture'),'completed GM not replayed; current-state resume summary is allowed')
})

test('DEF-01 disconnect, privacy, barge-in, locale, hide and old campaign cannot acknowledge a late success',async()=>{
 for(const action of ['disconnect','secret','press','locale','hide','campaign','socket'] as const){
  const h=clientHarness();h.begin();h.emit(9)
  if(action==='hide'){h.doc.hidden=true;h.doc.dispatchEvent(new Event('visibilitychange'))}
  else if(action==='campaign')h.client.createIdentity({campaign:'new-campaign',player:'new-player',token:'new-token'})
  else if(action==='socket')h.sockets.at(-1).readyState=3
  else h.client[action](1)
  h.speeches[0].result.resolve(true);await tick();assert.equal(h.client.getIdentity()?.completedNarrationSeq,undefined,action)
  const persisted=JSON.parse(h.storage.get('aetherion.shared.v16')??'[]');assert.ok(persisted.every((entry:any)=>entry.completedNarrationSeq===undefined),action)
 }
})

test('DEF-01 interrupted same snapshot resumes once; a stale socket result cannot complete the replacement attempt',async()=>{
 const h=clientHarness();h.begin();h.emit(4);h.client.disconnect();h.client.connect();h.client.packet({type:'HELLO'});h.emit(4)
 assert.equal(h.speeches.length,2);h.speeches[0].result.resolve(true);await tick();assert.equal(h.client.getIdentity().completedNarrationSeq,undefined)
 h.speeches[1].result.resolve(true);await tick();assert.equal(h.client.getIdentity().completedNarrationSeq,4);h.emit(4);assert.equal(h.speeches.length,2)
})

test('DEF-01 muting invalidates playback and explicit read aloud acknowledges only its own completion',async()=>{
 const h=clientHarness();h.begin();h.emit(6);h.client.subtitle('Public GM fixture');h.client.voiceToggle()
 h.speeches[0].result.resolve(true);await tick();assert.equal(h.client.getIdentity().completedNarrationSeq,undefined)
 h.client.voiceToggle();assert.equal(h.speeches.length,2);assert.equal(h.client.getIdentity().completedNarrationSeq,undefined)
 h.speeches[1].result.resolve(true);await tick();assert.equal(h.client.getIdentity().completedNarrationSeq,6)
})

test('DEF-01 65 identical public events queue in order without restart and commit only after each natural end',async()=>{
 const h=clientHarness();h.begin();for(let seq=1;seq<=65;seq++)h.emit(seq)
 assert.equal(h.speeches.length,1);assert.equal(h.client.getNarration().receivedNarrationSeq,65)
 for(let seq=1;seq<=65;seq++){
  assert.equal(h.speeches.length,seq);assert.equal(h.client.getIdentity().completedNarrationSeq,seq===1?undefined:seq-1)
  h.speeches[seq-1].result.resolve(true);await tick();assert.equal(h.client.getIdentity().completedNarrationSeq,seq)
 }
 assert.equal(h.speeches.length,65);h.emit(65);assert.equal(h.speeches.length,65)
})

test('DEF-01 stale public sequence and private reply cannot enter the public playback queue',async()=>{
 const h=clientHarness();h.begin();h.emit(8);h.emit(7,{state_version:8})
 h.client.packet({type:'PRIVATE_INFO',campaign_id:'campaign-fixture',seat_index:1,observations:['PRIVATE_FIXTURE'],turn_id:'late-private'})
 assert.equal(h.speeches.length,1);h.speeches[0].result.resolve(true);await tick();assert.equal(h.speeches.length,1)
 assert.equal(h.client.getIdentity().completedNarrationSeq,8);assert.doesNotMatch(JSON.stringify(h.speeches)+JSON.stringify([...h.storage]),/PRIVATE_FIXTURE/)
})

test('DEF-01 failed public speech discards pending queue, stores nothing and retries same snapshot',async()=>{
 const h=clientHarness();h.begin();h.emit(1);h.emit(2);h.speeches[0].result.resolve(false);await tick()
 assert.equal(h.speeches.length,1);assert.equal(h.storage.size,0);h.emit(2);assert.equal(h.speeches.length,2)
 h.speeches[1].result.resolve(true);await tick();assert.equal(h.client.getIdentity().completedNarrationSeq,2)
})
