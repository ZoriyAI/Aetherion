import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {CampaignVoice,premiumNarrationParts,voiceMode} from './campaign-voice.mjs';

const token='a'.repeat(64),gameId='b'.repeat(32),id=gameId+'/4/p1';
const sample='Зажгите свет над столом. Впереди ваша история. Хорошо ли меня слышно?';
const text='Под вечер у реки зажглись огни. На дальнем берегу люди собирали лодки, а ветер утихал. '+
  'За вами оставалась тропа. Впереди начиналась ваша история.';
const view=(reply=text,extra={})=>({phase:'DRAFT',seat:'p1',revision:4,world:{opening:reply},private:'PRIVATE',...extra});
const wav=Buffer.alloc(68);wav.write('RIFF');wav.write('WAVE',8);

async function server(t,handler) {
  const value=createServer(handler);value.listen(0,'127.0.0.1');await once(value,'listening');
  t.after(()=>{value.close();value.closeAllConnections();});
  return value.address().port;
}

async function worker(t,handler) {
  const heard=[];
  const port=await server(t,async(req,res)=>{
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const body=Buffer.concat(chunks);
    const row={path:req.url,headers:req.headers,body:req.url==='/tts'?JSON.parse(body):body.toString()};
    heard.push(row);
    if(handler && await handler(row,req,res)===false)return;
    res.setHeader('content-type',req.url==='/tts'?'audio/wav':'application/json');
    res.end(req.url==='/tts'?wav:JSON.stringify({local:true,text:'Река'}));
  });
  return {port,heard};
}

async function table(t,voice) {
  const port=await server(t,async(req,res)=>{
    const cancel=new AbortController();res.once('close',()=>{if(!res.writableFinished)cancel.abort();});
    try {
      const [body,type,parts]=await voice.request(token,req,cancel.signal);
      res.setHeader('content-type',type);if(parts)res.setHeader('X-Voice-Parts',String(parts));res.end(body);
    } catch(error) {res.writeHead(error.status??503);res.end();}
  });
  return (kind='tts',headers={},body='{}')=>fetch('http://127.0.0.1:'+port+'/api/voice/'+kind,{
    method:'POST',headers:{'content-type':kind==='stt'?'audio/webm':'application/json',
      'x-speech-locale':'ru-RU','x-table-view':id,...headers},body,signal:AbortSignal.timeout(5000),
  });
}

test('optional GM port keeps the old mode shape and rejects invalid configuration',()=>{
  const base={AETHERION_NARRATION_PORT:'18388'};
  assert.deepEqual(voiceMode(base,false),{mode:'dictation',port:'18388'});
  assert.deepEqual(voiceMode({...base,AETHERION_GM_VOICE_PORT:'18389'},false),
    {mode:'dictation',port:'18388',gmPort:'18389'});
  assert.throws(()=>voiceMode({AETHERION_GM_VOICE_PORT:'18389'},false));
  assert.throws(()=>voiceMode({AETHERION_SPEECH_PORT:'18388',AETHERION_GM_VOICE_PORT:'18389'},false));
  for(const port of ['https://host','0','1023','65536','1.5','18389/path'])
    assert.throws(()=>new CampaignVoice(18388,'local',port));
  for(const basePort of ['18388','018388'])for(const port of ['18388','018388'])
    assert.throws(()=>new CampaignVoice(basePort,'local',port));
});

test('premium narration attaches leading punctuation and preserves words and combining stress',()=>{
  const audited='… Под сводами старой крепости вы слышите тяжёлые шаги караульного который медленно обходит '+
    'наружную стену и время от времени останавливается возле запертой двери';
  for(const value of [audited,('… «Под ста́рыми сводами.»\n'+audited+'?! ').repeat(90),
    'Начало. '+'… '.repeat(90)+'Коне́ц.',audited+' …'.repeat(90),
    ('я'.repeat(99)+'\u0301 ').repeat(4),'а'+'\u0301'.repeat(110)+' окно']) {
    const parts=premiumNarrationParts(value);
    assert.ok(parts.length<=100);assert.equal(parts.join(''),value.trim());
    assert.ok(parts.every(part=>/[\p{L}\p{N}]/u.test(part)));
    const boundaries=new Set([...new Intl.Segmenter('ru',{granularity:'grapheme'}).segment(value.trim())]
      .map(row=>row.index));
    let offset=0;
    for(const part of parts) {assert.ok(boundaries.has(offset));offset+=part.length;}
  }
  const parts=premiumNarrationParts(audited);
  assert.ok(parts.length>1);assert.ok(parts.every(part=>part.length<=100));
  let offset=0;
  for(const part of parts.slice(0,-1)) {
    offset+=part.length;
    assert.ok(/\s/u.test(audited[offset-1]) || /\s/u.test(audited[offset]));
  }
});

test('real HTTP never sends punctuation-only fragments from the audited public narration',async t=>{
  const base=await worker(t),gm=await worker(t,(row,_req,res)=>{
    if(!/[\p{L}\p{N}]/u.test(row.body.text)) {res.writeHead(503);res.end();return false;}
  });
  const value='… Под сводами старой крепости вы слышите тяжёлые шаги караульного который медленно '+
    'обходит наружную стену и время от времени останавливается возле запертой двери';
  const voice=new CampaignVoice(base.port,'local',gm.port),send=await table(t,voice);
  voice.observe(token,{status:200,gameId,view:view(value)});
  const parts=premiumNarrationParts(value);
  for(let index=0;index<parts.length;index++) {
    const response=await send('tts',{'x-voice-part':String(index)});
    assert.equal(response.status,200);await response.arrayBuffer();
  }
  assert.equal(gm.heard.map(row=>row.body.text).join(''),value);assert.equal(base.heard.length,0);
});

test('premium phrases preserve all characters, Unicode and at most 100 part indices',()=>{
  assert.deepEqual(premiumNarrationParts(''),[]);
  for(const value of [text,'Свеча.  Окно.\nВетер: тишина; вода, берег! '.repeat(9),
    'я'.repeat(99)+'🌙'+'и'.repeat(120),'🌙'.repeat(201)]) {
    const parts=premiumNarrationParts(value);
    assert.equal(parts.join(''),value.trim());
    assert.ok(parts.every(part=>part.length<=100 && !/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/u.test(part)));
  }
  for(const value of ['Фраза без утраты. '.repeat(1000),'я'.repeat(9999)+'🌙'+'и'.repeat(300)]) {
    const parts=premiumNarrationParts(value);
    assert.ok(parts.length<=100);
    assert.equal(parts.join(''),value.trim());
    assert.ok(parts.every(part=>!/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/u.test(part)));
  }
});

test('real HTTP sends only the Russian first public sample and narration to the GM worker',async t=>{
  const base=await worker(t),gm=await worker(t),voice=new CampaignVoice(base.port,'local',gm.port);
  const send=await table(t,voice);
  voice.observe(token,{status:200});
  for(const [locale,variant] of [['ru-RU','first'],['ru-RU','second'],['en-US','first'],['en-US','second']]) {
    const response=await send('sample',{'x-table-view':'-/0/-','x-speech-locale':locale,'x-voice-variant':variant});
    assert.equal(response.status,200);assert.equal(response.headers.get('x-voice-parts'),'1');
    assert.deepEqual(Buffer.from(await response.arrayBuffer()),wav);
  }
  assert.equal(gm.heard.length,1);assert.deepEqual(gm.heard[0].body,{text:sample,locale:'ru-RU',speaker:'gm'});
  assert.deepEqual(base.heard.map(row=>[row.body.locale,row.body.speaker]),
    [['ru-RU','npc'],['en-US','gm'],['en-US','npc']]);
  voice.observe(token,{status:200,gameId,view:view()});
  const parts=premiumNarrationParts(text);
  for(let index=0;index<parts.length;index++) {
    const response=await send('tts',{'x-voice-part':String(index)});
    assert.equal(response.status,200);assert.equal(response.headers.get('x-voice-parts'),String(parts.length));
    await response.arrayBuffer();
  }
  assert.deepEqual(gm.heard.slice(1).map(row=>row.body.text),parts);
  assert.equal((await send('tts',{'x-voice-part':String(parts.length)})).status,422);
  for(const headers of [{'x-speech-locale':'en-US'},{'x-voice-variant':'second'}]) {
    const response=await send('tts',headers);assert.equal(response.status,200);
    assert.equal(response.headers.get('x-voice-parts'),'1');await response.arrayBuffer();
    assert.equal(base.heard.at(-1).body.text,text);
  }
  const transcript=await send('stt',{},'sound');assert.deepEqual(await transcript.json(),{text:'Река'});
  assert.equal(base.heard.at(-1).path,'/stt');assert.equal(base.heard.at(-1).body,'sound');
  assert.equal(gm.heard.length,parts.length+1);
  for(const row of gm.heard) {
    assert.equal(row.path,'/tts');assert.equal(row.headers.cookie,undefined);
    assert.equal(row.headers['x-table-view'],undefined);assert.equal(row.headers['x-speech-names'],undefined);
    assert.deepEqual(Object.keys(row.body),['text','locale','speaker']);assert.doesNotMatch(row.body.text,/PRIVATE/);
  }
});

test('without configuration Russian narration retains the original single-worker boundaries',async t=>{
  const base=await worker(t),voice=new CampaignVoice(base.port),send=await table(t,voice);
  voice.observe(token,{status:200,gameId,view:view()});
  const response=await send();assert.equal(response.status,200);assert.equal(response.headers.get('x-voice-parts'),'1');
  await response.arrayBuffer();assert.equal(base.heard[0].body.text,text);
});

test('an upstream GM failure never substitutes the base voice and releases the request lock',async t=>{
  const base=await worker(t),gm=await worker(t,(_row,_req,res)=>{res.writeHead(503);res.end();return false;});
  const voice=new CampaignVoice(base.port,'local',gm.port),send=await table(t,voice);
  voice.observe(token,{status:200,gameId,view:view()});
  for(let index=0;index<2;index++)assert.equal((await send()).status,503);
  assert.equal(gm.heard.length,2);assert.equal(base.heard.length,0);
  const english=await send('tts',{'x-speech-locale':'en-US'});assert.equal(english.status,200);
  await english.arrayBuffer();assert.equal(base.heard.length,1);
});

test('a changed seat aborts the in-flight GM HTTP request and rejects its late audio',async t=>{
  let started,closed;
  const received=new Promise(resolve=>{started=resolve;}),cancelled=new Promise(resolve=>{closed=resolve;});
  const base=await worker(t),gm=await worker(t,(row,_req,res)=>{
    if(row.body.text==='Старая сцена.') {res.once('close',closed);started();return false;}
  });
  const voice=new CampaignVoice(base.port,'local',gm.port),send=await table(t,voice);
  voice.observe(token,{status:200,gameId,view:view('Старая сцена.')});
  const old=send();await received;
  voice.observe(token,{status:200,gameId,view:view('Новая сцена.',{revision:5,seat:'p2'})});
  assert.equal((await old).status,409);
  await Promise.race([cancelled,new Promise((_,reject)=>{
    const timer=setTimeout(()=>reject(Error('GM socket was not cancelled')),2000);timer.unref();
  })]);
  assert.equal((await send()).status,409);
  const fresh=await send('tts',{'x-table-view':gameId+'/5/p2'});assert.equal(fresh.status,200);await fresh.arrayBuffer();
  assert.equal(gm.heard.length,2);assert.equal(gm.heard[1].body.text,'Новая сцена.');assert.equal(base.heard.length,0);
});
