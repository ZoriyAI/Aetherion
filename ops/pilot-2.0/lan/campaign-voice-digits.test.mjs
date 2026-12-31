import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {Readable} from 'node:stream';
import {CampaignVoice,sharedNarration} from './campaign-voice.mjs';

const token='d'.repeat(64);
const reaction=damage=>({phase:'PLAY',revision:1,seat:'p1',battle:{rebukeResult:{success:false,automaticFailure:false,damage}}});
async function spoken(t,view,locale='ru-RU',extra={}) {
  let sent;
  const server=createServer(async(req,res)=>{
    const chunks=[];for await(const c of req)chunks.push(c);
    sent=JSON.parse(Buffer.concat(chunks));
    const wav=Buffer.alloc(68);wav.write('RIFF');wav.write('WAVE',8);
    res.setHeader('content-type','audio/wav');res.end(wav);
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.close();server.closeAllConnections();});
  const voice=new CampaignVoice(server.address().port);
  voice.observe(token,{status:200,view});
  const req=Readable.from([Buffer.from('{}')]);req.url='/api/voice/tts';
  req.headers={'content-type':'application/json','content-length':'2','x-table-view':`-/1/p1`,'x-speech-locale':locale,...extra};
  await voice.request(token,req,new AbortController().signal);
  return sent;
}
for(const [value,words] of [[0,'ноль'],[1,'один'],[2,'два'],[9,'девять'],[11,'одиннадцать'],[21,'двадцать один'],[38,'тридцать восемь'],[105,'сто пять'],[1001,'одна тысяча один'],[2222,'две тысячи двести двадцать два'],
  [11000,'одиннадцать тысяч'],[21000,'двадцать одна тысяча'],[1000000,'один миллион'],
  [Number.MAX_SAFE_INTEGER,'девять квадриллионов семь триллионов сто девяносто девять миллиардов двести пятьдесят четыре миллиона семьсот сорок тысяч девятьсот девяносто один']]) {
  test(`RU TTS pronounces public reaction ${value} without changing shared narration`,async t=>{
    const view=reaction(value),before=structuredClone(view),publicText=sharedNarration(view,'RU');
    assert.ok(publicText.endsWith(`— ${value}.`));
    const sent=await spoken(t,view);
    assert.deepEqual(sent,{text:`Адское возмездие. Бросок на спасение не удался. Урон огнём — ${words}.`,locale:'ru-RU',speaker:'gm'});
    assert.deepEqual(view,before);assert.equal(sharedNarration(view,'RU'),publicText);
  });
}

test('EN and arbitrary scene/opening/rule/finale/check prose retain digits verbatim',async t=>{
  const text='Урон огнём — 9.',gm={kind:'SCENE',reply:text,development:''};
  const base={phase:'PLAY',revision:1,seat:'p1',answer:gm,recent:[{gm}]};
  for(const view of [base,{...base,world:{opening:text},answer:null,recent:[]},{...base,ruleAnswer:{RU:text}},
    {...base,finale:{stage:'CLOSED',memories:[gm]}},
    {...base,actionTerm:'ATHLETICS',lastRoll:{success:true,outcome:text}}]) {
    assert.equal((await spoken(t,view)).text,text);
  }
  assert.equal((await spoken(t,reaction(9),'en-US')).text,sharedNarration(reaction(9),'EN'));
});

function actionView(actionTerm,battle) {
  return {phase:'PLAY',revision:1,seat:'p1',actionTerm,battle,
    company:{worldTerms:{locale:'RU',names:{[actionTerm]:'Девятый луч 9'},appearances:{[actionTerm]:'Золотой свет пробивается сквозь туман.'}}}};
}
test('only emitted combat totals change; names, private dice and success/miss presentation remain intact',async t=>{
  for(const [term,battle,ending] of [
    ['weapon:longsword',{hit:true,damage:21,dice:[6],ac:99},'Урон — двадцать один.'],
    ['spell:cure-wounds',{healed:2,damage:99},'Восстановлено хитов — два.'],
    ['spell:healing-word',{healed:0},'Восстановлено хитов — ноль.'],
    ['spell:sacred-flame',{damage:9},'Урон — девять.'],
    ['spell:sacred-flame',{spellSave:{success:true},damage:9},'Цель прошла спасбросок.'],
    ['weapon:longsword',{hit:false,damage:0},'Промах.'],
    ['weapon:greatsword',{hit:false,damage:3},'Промах. Урон — три.'],
    ['spell:ray-of-frost',{hit:false,damage:3,potentCantrip:true},'Итоговый урон — три.'],
    ['spell:sacred-flame',{spellSave:{success:true},damage:0,potentCantrip:true},'Итоговый урон — ноль.'],
  ]) {
    const view=actionView(term,battle),before=structuredClone(view);
    const sent=await spoken(t,view);
    assert.ok(sent.text.startsWith('Девятый луч 9. Золотой свет'));
    assert.ok(sent.text.endsWith(ending),sent.text);
    assert.doesNotMatch(sent.text,/99|\b6\b/);
    assert.deepEqual(view,before);
  }
  const saved=reaction(3);saved.battle.rebukeResult.success=true;
  assert.ok((await spoken(t,saved)).text.endsWith('Бросок на спасение удался. Урон от огня снижен вдвое. Итого — три.'));
  const automatic=reaction(9);automatic.battle.rebukeResult.automaticFailure=true;
  assert.match((await spoken(t,automatic,undefined,{'x-voice-variant':'second'})).text,/Автоматический провал броска на спасение\. Урон огнём — девять\.$/);
});

test('pronunciation preserves the chosen world and the visible action description',async t=>{
  const view=actionView('spell:hellish-rebuke',reaction(8).battle);
  view.battle.rebukeResult.success=true;
  const result=await spoken(t,view);
  assert.equal(result.text,'Девятый луч 9. Золотой свет пробивается сквозь туман. Бросок на спасение удался. Урон от огня снижен вдвое. Итого — восемь.');
  assert.ok(sharedNarration(view,'RU').endsWith('Цель прошла спасбросок. Половина урона огнём — 8.'));
});

test('malformed, pending and stale combat results still expose no narration',()=>{
  for(const damage of [-1,1.5,'9',null,Number.MAX_SAFE_INTEGER+1,NaN,Infinity])assert.equal(sharedNarration(reaction(damage),'RU'),'');
  const view=reaction(9);
  assert.equal(sharedNarration({...view,phase:'HANDOFF'},'RU'),'');
  assert.equal(sharedNarration({...view,battle:{...view.battle,rebuke:{attacker:'hidden'}}},'RU'),'');
  assert.equal(sharedNarration({...view,actionTerm:'spell:sacred-flame'},'RU'),'');
});
