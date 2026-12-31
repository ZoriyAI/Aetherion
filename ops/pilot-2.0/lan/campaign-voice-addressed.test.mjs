import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {Readable} from 'node:stream';
import {CampaignVoice,sharedNarration,narrationParts} from './campaign-voice.mjs';
import {failureCause} from './operator-log.mjs';

const token='d'.repeat(64),gameId='b'.repeat(32);
const gm={kind:'SCENE',reply:'The ring lies on the sand.',development:'The breeze fades.'};
const text={RU:{speaker:'Ольха',words:'Ерофей, угадай, что я выбрала.'},EN:{speaker:'Alder',words:'Rowan, guess what I chose.'}};
function current(locale='EN') {
  const {speaker,words}=text[locale];
  return {phase:'PLAY',revision:12,seat:'p2',sheet:{secret:'PRIVATE_SHEET'},addressedBy:'p1',
    company:{heroes:[{seat:'p1',character:speaker,player:'PRIVATE_PLAYER'},{seat:'p2',character:'Rowan'}]},
    recent:[{hero:{seat:'p1',kind:'FREE',thread:null,words},gm}],world:{opening:'STALE_OPENING'},private:'PRIVATE'};
}
const envelope=view=>({status:200,gameId,view});
const viewId=view=>[gameId,view.revision,view.seat].join('/');
function request(view,body='{}',extra={}) {
  const req=Readable.from([Buffer.from(body)]);req.url='/api/voice/tts';
  req.headers={'content-type':'application/json','content-length':String(Buffer.byteLength(body)),
    'x-speech-locale':'en-US','x-table-view':viewId(view),...extra};return req;
}
async function worker(t) {
  const heard=[];
  const server=createServer(async(req,res)=>{
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    heard.push({url:req.url,headers:req.headers,body:JSON.parse(Buffer.concat(chunks))});
    const wav=Buffer.alloc(68);wav.write('RIFF');wav.write('WAVE',8);
    res.setHeader('content-type','audio/wav');res.end(wav);
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.close();server.closeAllConnections();});
  return {heard,port:server.address().port};
}

for(const locale of ['RU','EN'])test(locale+' confirmed addressed speech precedes GM, exactly as projected',()=>{
  const view=current(locale),before=structuredClone(view);
  assert.equal(sharedNarration(view,locale),text[locale].speaker+': '+text[locale].words+' '+gm.reply+' '+gm.development);
  delete view.addressedBy;
  assert.equal(sharedNarration(view,locale),gm.reply+' '+gm.development);
  assert.deepEqual({...view,addressedBy:'p1'},before);
});

test('malformed, forged and stale addressed evidence is an explicit invalid-data failure',()=>{
  const base=current();
  const variants=[
    ...[null,1,{},[],true,'','p2','p3','p0','p5'].map(addressedBy=>({...base,addressedBy})),
    {...base,recent:[]},{...base,recent:null},{...base,recent:{}},
    ...['QUESTION','FOLLOW','DECLINE'].map(kind=>({...base,recent:[{hero:{...base.recent[0].hero,kind},gm}]})),
    ...[null,{},'',' '.repeat(3),'w'.repeat(513),'PRIVATE\nline','PRIVATE\u202eline'].map(words=>({...base,recent:[{hero:{...base.recent[0].hero,words},gm}]})),
    ...[null,'',' '.repeat(2),'c'.repeat(61),'PRIVATE\nname','PRIVATE\u202ename'].map(character=>({...base,company:{heroes:[{seat:'p1',character},{seat:'p2',character:'Rowan'}]}})),
    {...base,company:{heroes:[]}},{...base,company:{heroes:{}}},
    {...base,company:{heroes:[base.company.heroes[0],base.company.heroes[0],base.company.heroes[1]]}},
    ...[{answer:gm},{pending:{}},{battle:{}},{lastRoll:{}},{rest:{}},{activity:{}},{actionTerm:'ATHLETICS'},
      {ruleAnswer:{EN:'PRIVATE'}},{finale:{stage:'CLOSED',memories:[gm]}},{sheet:null},{phase:'DRAFT'}].map(patch=>({...base,...patch})),
    {...base,recent:[base.recent[0],{hero:{seat:'p2',kind:'FREE',words:'LATER'},gm}]},
  ];
  for(const view of variants) assert.throws(()=>sharedNarration(view,'EN'),error=>error.status===503&&failureCause(error)==='INVALID_DATA');
  assert.equal(sharedNarration({...base,phase:'HANDOFF'},'EN'),'');
});

test('maximum legal name and words preserve the existing single-part budget and every public word',()=>{
  const view=current();view.company.heroes[0].character='n'.repeat(60);view.recent[0].hero.words='w'.repeat(512);
  view.recent[0].gm={kind:'SCENE',reply:'r'.repeat(600),development:'d'.repeat(600)};
  const speech=sharedNarration(view,'EN');
  assert.equal(speech,'n'.repeat(60)+': '+'w'.repeat(512)+' '+'r'.repeat(600)+' '+'d'.repeat(600));
  assert.deepEqual(narrationParts(speech),[speech]);assert.ok(speech.length<=1800);
});

for(const locale of ['RU','EN'])test(locale+' actual LAN forwarding accepts only current server-owned addressed words',async t=>{
  const {port,heard}=await worker(t),voice=new CampaignVoice(port,'dictation'),view=current(locale);
  voice.observe(token,envelope(view));
  const send=(v=view,body='{}',headers={})=>voice.request(token,request(v,body,{'x-speech-locale':locale==='RU'?'ru-RU':'en-US',...headers}),new AbortController().signal);
  await assert.rejects(send({...view,revision:11}),{status:409});
  await assert.rejects(send({...view,seat:'p1'}),{status:409});
  await assert.rejects(send(view,'{"text":"PRIVATE"}'),{status:400});
  assert.equal(heard.length,0);
  const [,mime,count]=await send();assert.equal(mime,'audio/wav');assert.equal(count,1);
  assert.equal(heard.length,1);assert.deepEqual(heard[0].body,{text:text[locale].speaker+': '+text[locale].words+' '+gm.reply+' '+gm.development,locale:locale==='RU'?'ru-RU':'en-US',speaker:'gm'});
  assert.equal(heard[0].url,'/tts');assert.equal(heard[0].headers.cookie,undefined);assert.equal(heard[0].headers['x-table-view'],undefined);
  assert.doesNotMatch(JSON.stringify(heard),/PRIVATE|STALE_OPENING|addressedBy/);
  const handoff={...view,phase:'HANDOFF',revision:13};voice.observe(token,envelope(handoff));
  await assert.rejects(send(view),{status:409});await assert.rejects(send(handoff),{status:409});assert.equal(heard.length,1);
});

test('invalid projection evicts old speech, logs safe reason, and permits explicit recovery',async t=>{
  const {port,heard}=await worker(t),voice=new CampaignVoice(port),view=current();
  voice.observe(token,envelope(view));
  const logs=[],previous=console.error;console.error=line=>logs.push(line);
  try {
    for(let attempt=0;attempt<2;attempt++)assert.throws(()=>voice.observe(token,envelope({...view,addressedBy:'PRIVATE_FORGED'})),{status:503});
  } finally {console.error=previous;}
  assert.ok(logs.length>=2);assert.ok(logs.every(line=>line.includes('INVALID_DATA')&&line.startsWith('ERROR OPERATOR ')));
  assert.doesNotMatch(logs.join(' '),/PRIVATE|Alder|guess|dddddddd/);
  await assert.rejects(voice.request(token,request(view),new AbortController().signal),{status:409});assert.equal(heard.length,0);
  voice.observe(token,envelope(view));await voice.request(token,request(view),new AbortController().signal);assert.equal(heard.length,1);
});

test('late addressed audio dies when the next public projection replaces it',async t=>{
  let arrived,release;
  const received=new Promise(resolve=>{arrived=resolve;}),gate=new Promise(resolve=>{release=resolve;});
  const server=createServer(async(req,res)=>{
    for await(const _ of req){}arrived();await gate;
    const wav=Buffer.alloc(68);wav.write('RIFF');wav.write('WAVE',8);res.setHeader('content-type','audio/wav');res.end(wav);
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{release();server.close();server.closeAllConnections();});
  const view=current(),voice=new CampaignVoice(server.address().port);voice.observe(token,envelope(view));
  const pending=voice.request(token,request(view),new AbortController().signal),rejected=assert.rejects(pending,{status:409});
  await received;voice.observe(token,envelope({...view,phase:'HANDOFF',revision:13}));release();await rejected;
});

// A malformed list used to throw in speechNames before the old page was revoked.
test('structural projection exception is a safe terminal failure and revokes previous speech',async t=>{
  const {port,heard}=await worker(t),voice=new CampaignVoice(port),view=current();voice.observe(token,envelope(view));
  const logs=[],previous=console.error;console.error=line=>logs.push(line);
  try {
    assert.throws(()=>voice.observe(token,envelope({...view,company:{heroes:{private:'PRIVATE_STRUCTURE'}}})),
      error=>error.status===503&&failureCause(error)==='INVALID_DATA');
  } finally {console.error=previous;}
  assert.ok(logs.some(line=>line.startsWith('ERROR OPERATOR ')&&line.includes('INVALID_DATA')));
  assert.doesNotMatch(logs.join(' '),/PRIVATE|TypeError|Alder|guess/);
  await assert.rejects(voice.request(token,request(view),new AbortController().signal),{status:409});assert.equal(heard.length,0);
});

test('public text accepted by Kotlin survives a flag made with supplementary Unicode tag characters',()=>{
  const view=current('EN');
  const flag='\u{1F3F4}\u{E0067}\u{E0062}\u{E0077}\u{E006C}\u{E0073}\u{E007F}';
  view.recent[0].hero.words='Rowan, look at this flag '+flag+'. I raise it.';
  assert.ok(sharedNarration(view,'EN').includes(view.recent[0].hero.words));
});
