import test from 'node:test';
import assert from 'node:assert/strict';
import {createCampaignWaitingStatus,waiting} from '../src/browser/campaign-creation.mjs';
import {words} from '../src/browser/campaign-words.mjs';

function fixture(locale='RU',dispatch=true) {
  let now=0,sequence=0,sends=0,tts=0,redraws=0;
  const timers=new Map(),events={},documentEvents={};
  const status={textContent:''},lang={disabled:false},controls=[{disabled:false}];
  const sheet={scrollTop:172,content:'same scene'},stage={setAttribute(){},querySelectorAll:()=>controls};
  const document={hidden:false,getElementById:id=>({'campaign-status':status,lang,'campaign-sheet':sheet}[id]),
    addEventListener:(event,fn)=>documentEvents[event]=fn};
  const host={performance:{now:()=>now},setTimeout:(fn,ms)=>{timers.set(++sequence,{fn,at:now+ms});return sequence;},
    clearTimeout:id=>timers.delete(id),addEventListener:(event,fn)=>events[event]=fn,
    fetch(){sends++;throw Error('unexpected send');},speak(){tts++;throw Error('unexpected TTS');}};
  const state={locale};
  const client={busy:true,loaded:true,pending:{verb:'SPEAK',operation:'same'},gameId:'game',view:{phase:'PLAY',seat:'p1',revision:2}};
  const waitStatus=createCampaignWaitingStatus(document,host,client,state),t=key=>words[locale][key];
  if(dispatch)waitStatus.run(()=>new Promise(()=>{}));
  const render=()=>{redraws++;waiting({document,client,state,waitStatus},t,stage,()=>{throw Error('unexpected scene replacement');});};
  const advance=ms=>{
    const end=now+ms;
    for(;;){const item=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];if(!item || item[1].at>end)break;
      now=item[1].at;timers.delete(item[0]);item[1].fn();}
    now=end;
  };
  return {client,document,state,status,sheet,controls,lang,timers,events,documentEvents,waitStatus,render,advance,
    counters:()=>({sends,tts,redraws})};
}

for(const locale of ['RU','EN'])test(locale+' elapsed 55→105 seconds preserves rendered scene and does not dispatch, speak or redraw',()=>{
  const f=fixture(locale);f.render();
  f.advance(54000);assert.equal(f.status.textContent,words[locale].waiting);
  f.advance(1000);assert.equal(f.status.textContent,words[locale].waitingElapsed.replace('{0}','55'));
  f.advance(50000);assert.equal(f.status.textContent,words[locale].waitingElapsed.replace('{0}','105'));
  assert.equal(f.sheet.scrollTop,172);assert.equal(f.sheet.content,'same scene');assert.equal(f.controls[0].disabled,true);
  assert.deepEqual(f.counters(),{sends:0,tts:0,redraws:1});assert.equal(f.timers.size,1);
  f.render();assert.match(f.status.textContent,/105/);assert.equal(f.timers.size,1);
  f.waitStatus.stop();assert.equal(f.timers.size,0);
});

for(const outcome of ['recovered','failed'])test(outcome+' releases timer and late callback cannot replace terminal status',()=>{
  const f=fixture();f.render();f.advance(55000);const late=[...f.timers.values()][0].fn;
  f.client.busy=false;if(outcome==='recovered')f.client.pending=null;else f.client.fault='503';
  f.render();f.status.textContent=outcome;late();f.advance(120000);
  assert.equal(f.status.textContent,outcome);assert.equal(f.timers.size,0);
  assert.deepEqual(f.counters(),{sends:0,tts:0,redraws:2});
});

for(const boundary of ['seat','game','handoff','operation'])test(boundary+' fences a queued wait callback',()=>{
  const f=fixture();f.render();const late=[...f.timers.values()][0].fn;
  if(boundary==='seat')f.client.view={...f.client.view,seat:'p2'};
  if(boundary==='handoff')f.client.view={phase:'HANDOFF',seat:'p2',revision:3};
  if(boundary==='game')f.client.gameId='other';
  if(boundary==='operation')f.client.pending={verb:'SPEAK',operation:'other'};
  f.status.textContent='new screen';f.advance(55000);late();
  assert.equal(f.status.textContent,'new screen');assert.equal(f.timers.size,0);
});

for(const lifecycle of ['pagehide','explicit'])test(lifecycle+' stops the timer and a stale busy redraw cannot restart it',()=>{
  const f=fixture();f.render();const late=[...f.timers.values()][0].fn;
  if(lifecycle==='pagehide')f.events.pagehide();else f.waitStatus.stop();
  f.document.hidden=false;f.render();f.status.textContent='resuming';late();f.advance(105000);
  assert.equal(f.status.textContent,'resuming');assert.equal(f.timers.size,0);
  f.client.busy=false;f.render();f.client.busy=true;f.client.pending={verb:'SPEAK',operation:'next'};f.render();
  assert.equal(f.timers.size,1);f.advance(55000);assert.match(f.status.textContent,/55/);f.waitStatus.stop();
});

test('read-only resume of a pending SPEAK must not invent a new waiting operation',()=>{
  const f=fixture('RU',false);f.render();assert.equal(f.timers.size,0);assert.equal(f.client.pending.verb,'SPEAK');
});

test('status rendering failure logs only a closed event and does not affect the command',()=>{
  const f=fixture(),logs=[],original=console.error;
  Object.defineProperty(f.status,'textContent',{get(){return '';},set(){throw Error('private player words');}});
  console.error=(...args)=>logs.push(args.join(' '));
  try{assert.doesNotThrow(()=>f.waitStatus.sync(key=>words.RU[key]));}
  finally{console.error=original;}
  assert.deepEqual(logs,['[ERROR] component=DISPLAY event=DRAW_FAILED']);
  assert.equal(f.client.busy,true);assert.equal(f.client.pending.operation,'same');assert.equal(f.timers.size,0);
});


test('queued callbacks from a previous draw cannot create duplicate timers',()=>{
  const f=fixture();f.render();const late=[...f.timers.values()][0].fn;
  f.advance(55000);f.render();assert.equal(f.timers.size,1);late();
  assert.equal(f.timers.size,1);f.advance(50000);assert.match(f.status.textContent,/105/);f.waitStatus.stop();
});

test('run settles and cancels display timing without swallowing a request failure',async()=>{
  const f=fixture('RU',false),deferred=Promise.withResolvers();
  const result=f.waitStatus.run(()=>deferred.promise);f.render();assert.equal(f.timers.size,1);
  deferred.reject(Error('temporary failure'));
  await assert.rejects(result,/temporary failure/);assert.equal(f.timers.size,0);
  f.render();assert.equal(f.timers.size,0);
});

for(const locale of ['RU','EN'])test(locale+' visible resumes the same SPEAK after 75 hidden seconds without a redraw or a request',()=>{
  const f=fixture(locale);f.render();f.advance(10000);const late=[...f.timers.values()][0].fn;
  f.document.hidden=true;f.documentEvents.visibilitychange();assert.equal(f.timers.size,0);
  f.advance(75000);f.waitStatus.sync(key=>words[locale][key]);assert.equal(f.timers.size,0);
  f.document.hidden=false;f.documentEvents.visibilitychange();
  assert.equal(f.status.textContent,words[locale].waitingElapsed.replace('{0}','85'));assert.equal(f.timers.size,1);
  late();assert.equal(f.timers.size,1);f.advance(1000);assert.match(f.status.textContent,/86/);
  f.documentEvents.visibilitychange();assert.equal(f.timers.size,1);
  assert.equal(f.sheet.scrollTop,172);assert.equal(f.sheet.content,'same scene');
  assert.deepEqual(f.counters(),{sends:0,tts:0,redraws:1});f.waitStatus.stop();
});

for(const boundary of ['pending','view','gameId','locale','verb','phase','idle','stop'])test(boundary+' while hidden cannot resurrect the old display operation',()=>{
  const f=fixture();f.render();const late=[...f.timers.values()][0].fn;
  f.document.hidden=true;f.documentEvents.visibilitychange();f.advance(75000);
  if(boundary==='pending')f.client.pending={...f.client.pending,operation:'new'};
  if(boundary==='view')f.client.view={...f.client.view,seat:'p2'};
  if(boundary==='gameId')f.client.gameId='new';
  if(boundary==='locale')f.state.locale='EN';
  if(boundary==='verb')f.client.pending.verb='ROLL';
  if(boundary==='phase')f.client.view.phase='HANDOFF';
  if(boundary==='idle'){f.client.busy=false;f.render();f.client.busy=true;}
  if(boundary==='stop')f.waitStatus.stop();
  f.status.textContent='new screen';f.document.hidden=false;f.documentEvents.visibilitychange();late();f.advance(1000);
  assert.equal(f.status.textContent,'new screen');assert.equal(f.timers.size,0);
  assert.equal(f.counters().sends,0);assert.equal(f.counters().tts,0);
});
