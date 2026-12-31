import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {Readable} from 'node:stream';
import {CampaignVoice,narrationParts,sharedNarration,voiceMode} from './campaign-voice.mjs';

const token='a'.repeat(64);
const gm={kind:'SCENE',reply:'Маяк светит.',development:'В гавани стало светлее.'};
const view={phase:'PLAY',seat:'p1',revision:4,answer:gm,recent:[{gm}],private:'hidden'};
const envelope={status:200,view,gameId:'b'.repeat(32)};
const id=envelope.gameId+'/4/p1';

test('handoff opens only the projected last public scene for the new seat',()=>{
  const turn={phase:'PLAY',seat:'p2',sheet:{},world:{opening:'Stale opening'},
    company:{heroes:[{seat:'p1'},{seat:'p2'}]},recent:[{hero:{seat:'p1',words:'never read'},gm}]};
  assert.equal(sharedNarration(turn,'RU'),gm.reply+' '+gm.development);
  for(const patch of [{phase:'HANDOFF'},{seat:'p1'},{pending:{}},{sheet:null},{battle:{}},{rest:{}},{activity:{}},
    {bardicOffer:{}},{company:{heroes:[{seat:'p2'}]}},{answer:{kind:'PRIVATE',reply:'private hire'}},
    {recent:[...turn.recent,{hero:{seat:'p1'},gm:{kind:'ASK',reply:'private',development:''}}]}]){
    assert.equal(sharedNarration({...turn,...patch},'RU'),'');
  }
});

test('only explicit HTTPS enables recording, HTTP dictation is playback-only',()=>{
  const stt={AETHERION_SPEECH_PORT:'18388'},tts={AETHERION_NARRATION_PORT:'18388'};
  assert.equal(voiceMode({},false),null);
  assert.throws(()=>voiceMode(stt,false));
  assert.throws(()=>voiceMode({...stt,...tts},true));
  assert.deepEqual(voiceMode(tts,false),{mode:'dictation',port:'18388'});
  assert.deepEqual(voiceMode(stt,true),{mode:'local',port:'18388'});
});

test('both voice previews are server-owned, available only before play and never accept microphone data over HTTP',async t=>{
  const heard=[];
  const worker=createServer(async(req,res)=>{
    const body=[];
    for await(const chunk of req)body.push(chunk);
    heard.push([req.url,JSON.parse(Buffer.concat(body))]);
    const clip=Buffer.alloc(68);
    clip.write('RIFF');clip.write('WAVE',8);
    res.setHeader('content-type','audio/wav');
    res.end(clip);
  });
  worker.listen(0,'127.0.0.1');await once(worker,'listening');
  t.after(()=>{worker.close();worker.closeAllConnections();});
  const voice=new CampaignVoice(worker.address().port,'dictation');
  voice.observe(token,{status:200});
  const send=req=>voice.request(token,req,new AbortController().signal);
  const sample=(variant,body='{}',viewId='-/0/-')=>request(body,'sample',{
    'content-type':'application/json','x-voice-variant':variant,'x-table-view':viewId,
  });
  await assert.rejects(send(request('sound','stt',{'x-table-view':'-/0/-'})),{status:403});
  await assert.rejects(send(sample('first','{"text":"hidden"}')),{status:400});
  await assert.rejects(send(sample('another')),{status:400});
  await send(sample('first'));await send(sample('second'));
  assert.deepEqual(heard.map(([url,b])=>[url,b.speaker]),[['/tts','gm'],['/tts','npc']]);
  assert.ok(heard[0][1].text.includes('слышно'));
  assert.equal(heard[0][1].text,heard[1][1].text);
  voice.observe(token,envelope);
  await assert.rejects(send(sample('first','{}',id)),{status:409});
  await assert.rejects(send(sample('first')),{status:409});
  assert.equal(heard.length,2);
});

test('a long finale keeps every sentence and never splits a surrogate pair',()=>{
  const text=('Свеча горела до рассвета. '.repeat(180)+'Домой.').trim();
  const parts=narrationParts(text);
  assert.ok(parts.length>2 && parts.every(s=>s.length<=1800));
  assert.equal(parts.join(' '),text);
  const hard='я'.repeat(1799)+'🌙'+'и'.repeat(20);
  const [start,end]=narrationParts(hard);
  assert.equal(start.length,1799);assert.equal(start+end,hard);
  assert.deepEqual(narrationParts(''),[]);
});

function request(body='{}',kind='tts',headers={}) {
  const stream=Readable.from([Buffer.from(body)]);
  stream.url='/api/voice/'+kind;
  stream.headers={'content-type':kind==='tts'?'application/json':'audio/webm;codecs=opus',
    'content-length':String(Buffer.byteLength(body)),'x-speech-locale':'ru-RU','x-table-view':id,...headers};
  return stream;
}

test('only current public narration, approved rules, draft opening and closed public memories are readable',()=>{
  assert.equal(sharedNarration(view,'RU'),gm.reply+' '+gm.development);
  assert.equal(sharedNarration({...view,phase:'HANDOFF'},'RU'),'');
  assert.equal(sharedNarration({...view,recent:[]},'RU'),'');
  assert.equal(sharedNarration({...view,answer:{kind:'ANSWER',reply:'private hire'}},'RU'),'');
  assert.equal(sharedNarration({...view,answer:{...gm,development:'different'}},'RU'),'');
  assert.equal(sharedNarration({...view,ruleAnswer:{EN:'An open rule.'}},'EN'),'An open rule.');
  assert.equal(sharedNarration({phase:'DRAFT',world:{opening:'Утро.'}},'RU'),'Утро.');
  const finale={stage:'CLOSED',words:[{text:'quote'}],memories:[gm]};
  assert.equal(sharedNarration({...view,finale},'RU'),gm.reply+' '+gm.development);
  assert.equal(sharedNarration({...view,finale:{...finale,stage:'CLOSE'}},'RU'),'');
});

test('voice is bound to a known browser, seat and revision before processing any recording',async()=>{
  const bridge=new CampaignVoice(18388);
  bridge.observe(token,envelope);
  const reject=(req,status,who=token)=>assert.rejects(bridge.request(who,req,new AbortController().signal),{status});
  await reject(request(),403,null);
  await reject(request(),409,'f'.repeat(64));
  await reject(request('{}','tts',{'x-table-view':id.replace('p1','p2')}),409);
  await reject(request('{}','tts',{'x-table-view':id.replace('/4/','/3/')}),409);
  await reject(request('{"text":"private"}'),400);
  await reject(request('{}','tts',{'x-voice-part':'1'}),422);
  await reject(request('{}','tts',{'x-voice-part':'-1'}),422);
  await reject(request('sample','stt',{'content-length':String(8*1024*1024+1)}),413);
  await reject(request('sample','stt',{'content-type':'text/plain'}),400);
  await reject(request('sample','stt',{'x-speech-locale':'de-DE'}),400);
  bridge.observe(token,{...envelope,view:{...view,phase:'HANDOFF'}});
  await reject(request('sample','stt'),409);
});

test('Whisper only receives bounded current public character names from the server, never from a browser',async t=>{
  const seen=[];
  const worker=createServer(async(req,res)=>{
    for await (const _ of req) { /* read the test audio */ }
    const names=req.headers['x-speech-names'];
    seen.push(names ? JSON.parse(Buffer.from(names,'base64').toString('utf8')) : null);
    if(req.url==='/tts') {
      const clip=Buffer.alloc(68);
      clip.write('RIFF');clip.write('WAVE',8);
      res.setHeader('content-type','audio/wav');
      res.end(clip);
    } else res.end(JSON.stringify({text:'Альха',local:true}));
  });
  worker.listen(0,'127.0.0.1');
  await once(worker,'listening');
  t.after(()=>{worker.close();worker.closeAllConnections();});
  const bridge=new CampaignVoice(worker.address().port);
  const stt=()=>bridge.request(token,request('sound','stt',{'x-speech-names':'invalid'}),new AbortController().signal);
  const company={heroes:[{character:'Ольха',player:'Private'},{character:'Ерофей'}]};
  const people=[{person:'Злата',need:'Secret'},{person:'ольха'},{person:'Плохой\nввод'},{person:"De-La O'Neil"}];
  const current={...view,company,people,world:{person:'Старое'},lastHire:{provider:'Secret'}};
  bridge.observe(token,{...envelope,view:current});
  assert.equal(JSON.parse((await stt())[0]).text,'Альха');
  assert.deepEqual(seen.pop(),['Ольха','Ерофей','Злата',"De-La O'Neil"]);
  await bridge.request(token,request(),new AbortController().signal);
  assert.equal(seen.pop(),null);
  for(const phase of ['DRAFT','SETUP']) {
    bridge.observe(token,{...envelope,view:{...current,phase}});
    await stt();assert.equal(seen.pop(),null);
  }
  bridge.observe(token,{...envelope,view:{...view,world:{person:'Лия'}}});
  await stt();assert.deepEqual(seen.pop(),['Лия']);
  bridge.observe(token,{...envelope,view:{...current,company:null,people:[]}});
  await stt();assert.equal(seen.pop(),null);
  for(const length of [5,31]) {
    const people=Array.from('ABCDEFGHIJKL',ch=>({person:ch.repeat(length)}));
    bridge.observe(token,{...envelope,view:{...view,people}});
    await stt();const hints=seen.pop();
    assert.deepEqual(hints,people.slice(0,length===5?8:4).map(row=>row.person));
  }
});

test('the loopback worker receives only public words, and a late transcript dies at handoff',async t=>{
  let release,requested;
  const wait=new Promise(resolve=>{release=resolve;});
  const received=new Promise(resolve=>{requested=resolve;});
  const worker=createServer(async(req,res)=>{
    const body=[];
    for await (const b of req) body.push(b);
    assert.equal(req.headers.cookie,undefined);
    assert.equal(req.headers['x-table-view'],undefined);
    if (req.url==='/tts') {
      assert.deepEqual(JSON.parse(Buffer.concat(body)),{text:gm.reply+' '+gm.development,locale:'ru-RU',speaker:'gm'});
      const clip=Buffer.alloc(68);
      clip.write('RIFF');clip.write('WAVE',8);
      res.setHeader('content-type','audio/wav');
      return res.end(clip);
    }
    requested();
    await wait;
    res.end(JSON.stringify({text:'old seat',local:true}));
  });
  worker.listen(0,'127.0.0.1');
  await once(worker,'listening');
  t.after(()=>{release();worker.close();worker.closeAllConnections();});
  const voice=new CampaignVoice(worker.address().port);
  voice.observe(token,envelope);
  const send=req=>voice.request(token,req,new AbortController().signal);
  const [,type]=await send(request());
  assert.equal(type,'audio/wav');
  const late=send(request('sound','stt'));
  await received;
  await assert.rejects(send(request()),{status:429});
  voice.observe(token,{...envelope,view:{phase:'HANDOFF',revision:5,seat:'p2'}});
  release();
  await assert.rejects(late,{status:409});
});

test('one public event is spoken once without merging independent events or weakening the public guard',()=>{
  const record=Object.freeze({kind:'SCENE',reply:'Ворота открыты.',development:' Ворота  открыты. '});
  const current={...view,answer:record,recent:[{gm:record}]};
  assert.equal(sharedNarration(current,'RU'),record.reply);
  assert.equal(sharedNarration({...current,answer:{...record,development:record.reply}},'RU'),'');
  assert.equal(sharedNarration({...current,phase:'HANDOFF'},'RU'),'');
  const finale={stage:'CLOSED',memories:[record,record]};
  assert.equal(sharedNarration({...current,finale},'RU'),record.reply+' '+record.reply);
  for(const [reply,development] of [
    ['The gate opened.','The gate did not open.'],
    ['Он взял 2 монеты.','Он взял 12 монет.'],
    ['Лев открыл дверь.','Лада открыла дверь.'],
    ['«Дверь открыта».','Дверь открыта.'],
    ['Река встала?','Река встала.'],
    ['Она согласна.','Она согласна. Но только до утра.'],
    ['Он спросил. Она согласна.','Она согласна.'],
  ]) {
    const item={kind:'SCENE',reply,development};
    assert.equal(sharedNarration({...view,answer:item,recent:[{gm:item}]},'RU'),reply+' '+development);
  }
});
