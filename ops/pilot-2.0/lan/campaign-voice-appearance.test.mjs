import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {Readable} from 'node:stream';
import {CampaignVoice,sharedNarration} from './campaign-voice.mjs';
import {actionDescription,actionSpeech} from '../../../pilot-v2/mobile-shell/src/browser/campaign-appearance.mjs';

const token='e'.repeat(64),gameId='f'.repeat(32);
const language={
  RU:{name:'Свет прилива',text:'Белое сияние собирается над речным туманом.',reply:'Свет коснулся доски.',development:'Дым рассеялся над водой.'},
  EN:{name:'Tide light',text:'White radiance gathers like dawn above river mist.',reply:'Light touched the board.',development:'Smoke dispersed above the water.'},
};
function publicView(locale='EN') {
  const {name,text,reply,development}=language[locale],gm={kind:'SCENE',reply,development};
  return {phase:'PLAY',revision:8,seat:'p1',actionTerm:'spell:sacred-flame',answer:gm,recent:[{gm}],
    battle:{spellSave:{success:true},damage:0,ac:93,dice:[18],private:'PRIVATE_DEFENSE'},
    private:'PRIVATE_PREVIOUS_SEAT',sheet:{secret:'PRIVATE_SHEET'},
    company:{worldTerms:{locale,names:{'spell:sacred-flame':name},appearances:{'spell:sacred-flame':text}}}};
}
const envelope=view=>({status:200,gameId,view});
const viewId=view=>gameId+'/'+view.revision+'/'+view.seat;
function request(view,locale,body='{}') {
  const stream=Readable.from([Buffer.from(body)]);
  stream.url='/api/voice/tts';
  stream.headers={'content-type':'application/json','content-length':String(Buffer.byteLength(body)),
    'x-speech-locale':locale==='RU'?'ru-RU':'en-US','x-table-view':viewId(view)};
  return stream;
}
function wav(res) {
  const bytes=Buffer.alloc(68);bytes.write('RIFF');bytes.write('WAVE',8);
  res.setHeader('content-type','audio/wav');res.end(bytes);
}
async function worker(t,handle) {
  const server=createServer(handle);
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.close();server.closeAllConnections();});
  return server.address().port;
}
async function body(req) {const parts=[];for await(const chunk of req)parts.push(chunk);return JSON.parse(Buffer.concat(parts));}

for(const locale of ['RU','EN']) {
  test(locale+' LAN narration uses the exact shared action formatter and only the public result',()=>{
    const view=publicView(locale),before=structuredClone(view),action=actionDescription(view,locale);
    const speech=sharedNarration(view,locale);
    assert.equal(speech,actionSpeech(view,locale));
    assert.ok(speech.startsWith(action.name+'. '+action.text));
    assert.match(speech,locale==='RU'?/Цель прошла спасбросок\./:/The target made the save\./);
    assert.doesNotMatch(speech,/PRIVATE|\b(?:93|18)\b/);
    assert.equal(sharedNarration(view,locale==='RU'?'EN':'RU'),'');
    assert.deepEqual(view,before);
  });

  test(locale+' actual TTS forwarding receives only world action prose and public failure',async t=>{
    const received=[];
    const port=await worker(t,async(req,res)=>{received.push({url:req.url,headers:req.headers,body:await body(req)});wav(res);});
    const voice=new CampaignVoice(port,'dictation'),view=publicView(locale);
    view.actionTerm='ATHLETICS';
    view.company.worldTerms.names={ATHLETICS:language[locale].name};
    view.company.worldTerms.appearances={ATHLETICS:language[locale].text};
    view.lastRoll={success:false,outcome:language[locale].reply,roll:18,total:93,dc:95};
    voice.observe(token,envelope(view));
    const [,mime,count]=await voice.request(token,request(view,locale),new AbortController().signal);
    assert.equal(mime,'audio/wav');assert.equal(count,1);assert.equal(received.length,1);
    const sent=received[0];assert.equal(sent.url,'/tts');
    assert.deepEqual(sent.body,{text:actionSpeech(view,locale),locale:locale==='RU'?'ru-RU':'en-US',speaker:'gm'});
    assert.ok(sent.body.text.endsWith(language[locale].development));
    assert.match(sent.body.text,locale==='RU'?/Неудача\./:/Failure\./);
    assert.doesNotMatch(JSON.stringify(sent.body),/PRIVATE|\b(?:18|93|95)\b|actionTerm|worldTerms/);
    assert.equal(sent.headers.cookie,undefined);assert.equal(sent.headers['x-table-view'],undefined);
  });
}

test('HANDOFF never forwards retained action content; a stale seat or revision also fails before TTS',async t=>{
  let calls=0;const port=await worker(t,async(req,res)=>{calls++;await body(req);wav(res);});
  const voice=new CampaignVoice(port),view=publicView();voice.observe(token,envelope(view));
  const send=(candidate)=>voice.request(token,request(candidate,'EN'),new AbortController().signal);
  await assert.rejects(send({...view,revision:7}),{status:409});
  await assert.rejects(send({...view,seat:'p2'}),{status:409});
  const handoff={...view,phase:'HANDOFF',revision:9,seat:'p2'};
  assert.equal(sharedNarration(handoff,'EN'),'');voice.observe(token,envelope(handoff));
  await assert.rejects(send(view),{status:409});await assert.rejects(send(handoff),{status:409});
  assert.equal(calls,0);
});

test('an action check with a stale public outcome offers no TTS part and cannot revive an old scene',async t=>{
  let calls=0;const port=await worker(t,async(req,res)=>{calls++;await body(req);wav(res);});
  const voice=new CampaignVoice(port),view=publicView();
  view.lastRoll={success:false,outcome:'OLDER_OUTCOME'};
  assert.equal(sharedNarration(view,'EN'),'');voice.observe(token,envelope(view));
  await assert.rejects(voice.request(token,request(view,'EN'),new AbortController().signal),{status:422});
  assert.equal(calls,0);
});

test('late action audio is discarded after HANDOFF even when the local worker succeeds',async t=>{
  let release,arrived;
  const gate=new Promise(resolve=>{release=resolve;}),received=new Promise(resolve=>{arrived=resolve;});
  t.after(()=>release());
  const sent=[];
  const port=await worker(t,async(req,res)=>{sent.push(await body(req));arrived();await gate;wav(res);});
  const voice=new CampaignVoice(port),view=publicView();voice.observe(token,envelope(view));
  const pending=voice.request(token,request(view,'EN'),new AbortController().signal);
  const rejected=assert.rejects(pending,{status:409});
  await received;
  voice.observe(token,envelope({...view,phase:'HANDOFF',revision:9,seat:'p2'}));release();
  await rejected;assert.equal(sent.length,1);assert.equal(sent[0].text,actionSpeech(view,'EN'));
});

test('a failed local worker surfaces failure and permits explicit retry without changing the action',async t=>{
  const sent=[];
  const port=await worker(t,async(req,res)=>{
    sent.push(await body(req));if(sent.length===1){res.writeHead(503);res.end('unavailable');}else wav(res);
  });
  const voice=new CampaignVoice(port),view=publicView();voice.observe(token,envelope(view));
  const send=()=>voice.request(token,request(view,'EN'),new AbortController().signal);
  await assert.rejects(send(),{status:503});
  const [,mime]=await send();assert.equal(mime,'audio/wav');assert.equal(sent.length,2);
  assert.deepEqual(sent[0],sent[1]);assert.equal(sent[1].text,actionSpeech(view,'EN'));
});

for (const locale of ['RU','EN']) test(locale+' old worlds speak the actual reaction result and never the stale opening',()=>{
  const world={opening:'STALE OPENING'};
  const pending={phase:'PLAY',world,battle:{reaction:true,rebuke:{attacker:'resident:opening',dc:13,damage:1}}};
  assert.equal(sharedNarration(pending,locale),'');
  const battle={reaction:false,rebukeResult:{target:'resident:opening',dc:13,success:true,automaticFailure:false,damage:3}};
  const view={phase:'PLAY',world,battle,company:{heroes:[]}};
  const spoken=locale==='RU'?'Адское возмездие. Цель прошла спасбросок. Половина урона огнём — 3.':
    'Hellish Rebuke. The target made the save. Half Fire damage — 3.';
  assert.equal(sharedNarration(view,locale),spoken);
  assert.equal(sharedNarration({...view,phase:'HANDOFF'},locale),'');
  assert.equal(sharedNarration({...view,battle:{...battle,rebukeResult:{damage:-7}}},locale),'');
  assert.equal(sharedNarration({...view,battle:{...battle,rebukeResult:{...battle.rebukeResult,automaticFailure:true}}},locale),'');
  assert.equal(sharedNarration({...view,battle:{...battle,rebuke:pending.battle.rebuke}},locale),'');
  const declined={...view,battle:{reaction:false,ended:false,next:'npc'},answer:null};
  assert.equal(sharedNarration(declined,locale),'');
  const stale={...publicView(locale),battle};
  assert.equal(actionSpeech(stale,locale),'');
  assert.equal(sharedNarration(stale,locale),'');
  assert.equal(actionSpeech({...stale,battle:pending.battle},locale),'');
  const next={kind:'SCENE',reply:'NEW EVENT',development:'NEAR THE WELL'};
  assert.equal(sharedNarration({...view,answer:next,recent:[{gm:next}]},locale),'NEW EVENT NEAR THE WELL');
});

for(const locale of ['RU','EN'])for(const count of [2,4])test(locale+' confirmed first-hit dice reach TTS once and clear on the next projection '+count,async t=>{
  const received=[];
  const port=await worker(t,async(req,res)=>{received.push(await body(req));wav(res);});
  const view=publicView(locale);delete view.actionTerm;
  view.battle={hit:true,damage:0,frenzyDice:count,dice:[19,6,5],private:'PRIVATE_DEFENSE'};
  const voice=new CampaignVoice(port,'dictation');voice.observe(token,envelope(view));
  const [,mime,requests]=await voice.request(token,request(view,locale),new AbortController().signal);
  assert.equal(mime,'audio/wav');assert.equal(requests,1);assert.equal(received.length,1);
  const text=received[0].text;
  const meaning=locale==='RU'
    ? (count===4?'Критическое попадание удвоило':'первое попадание через Силу')
    : (count===4?'critical hit doubled':'first Strength hit');
  assert.ok(text.includes(meaning));
  assert.deepEqual(text.match(/[24][кd]6/g),[count+(locale==='RU'?'к6':'d6')]);
  assert.ok(text.endsWith(locale==='RU'?'Итоговый урон — ноль.':'Final damage — 0.'));
  assert.doesNotMatch(text,/PRIVATE|\b19\b/);
  delete view.battle.frenzyDice;view.battle.hit=null;view.battle.damage=null;view.revision++;
  voice.observe(token,envelope(view));
  await voice.request(token,request(view,locale),new AbortController().signal);
  assert.equal(received.length,2);
  assert.equal(received[1].text,language[locale].reply+' '+language[locale].development);
});
