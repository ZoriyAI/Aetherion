import test from 'node:test';
import assert from 'node:assert/strict';
import {validateCampaignView,CampaignClient} from '../src/browser/campaign-client.mjs';
import {actionSpeech} from '../src/browser/campaign-appearance.mjs';
import {context,walk,surgeView,gameId} from './campaign-surge-fixture.mjs';
import {words} from '../src/browser/campaign-words.mjs';
import {fixture as recklessFixture} from './campaign-reckless-fixture.mjs';
import {sharedNarration} from '../../../ops/pilot-2.0/lan/campaign-voice.mjs';

for(const locale of ['RU','EN'])test('explain when to start rage before a voluntary declaration '+locale,()=>{
  const view=recklessFixture(),ctx=context(view,locale);
  const help=()=>walk(ctx.nodes.get('campaign-sheet')).find(node=>node.id==='frenzy-help');
  ctx.draw();assert.equal(help(),undefined);
  view.growth.third={mode:'EARNED',subclass:'BERSERKER'};
  view.growth.level=3;
  ctx.draw();assert.equal(help().textContent,words[locale].frenzySetup);
  assert.match(help().textContent,locale==='RU'
    ? /первому попаданию через Силу в свой ход сначала войдите в ярость, затем выберите безрассудную атаку/
    : /first Strength hit on your turn, enter Rage first, then choose Reckless Attack/);
  view.rage={active:true,left:2,maximum:3,damageBonus:2};
  ctx.draw();assert.equal(help().textContent,words[locale].frenzyReady);
  assert.match(help().textContent,locale==='RU'
    ? /^Если выберете безрассудную атаку во время ярости, первое попадание через Силу в этот ход добавит 2к6 урона\. Промах бонус не тратит\.$/
    : /^If you choose Reckless Attack while raging, your first Strength hit this turn adds 2d6 damage\. A miss does not spend the bonus\.$/);
  const checkbox=walk(ctx.nodes.get('campaign-sheet')).find(node=>node.id==='reckless-choice');
  assert.ok(checkbox.attributes['aria-describedby'].includes('frenzy-help'));
  assert.equal(checkbox.checked,false);
});

function result(grouped=false,count=2,damage=17) {
  const view=surgeView(grouped);
  Object.assign(view.battle,{hit:true,damage,dice:[19,6,5],frenzyDice:count});
  return view;
}
for(const grouped of [false,true])test('optional first-hit marker accepts old combat, two/four dice and immune damage '+grouped,()=>{
  assert.equal(validateCampaignView(surgeView(grouped)).phase,'PLAY');
  for(const count of [2,4])for(const damage of [0,17]) {
    const view=result(grouped,count,damage);assert.equal(validateCampaignView(view),view);
  }
});
for(const value of [null,undefined,false,true,0,1,3,5,-2,2.5,'2',[],{},NaN,Infinity])test('reject malformed first-hit marker '+String(value),()=>{
  const view=result();view.battle.frenzyDice=value;
  assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
});
for(const change of [v=>{v.battle.hit=false;},v=>{v.battle.hit=null;},v=>{v.battle.damage=null;},
  v=>{v.battle.damage=-1;},v=>{v.battle.spellSave={};},v=>{v.battle.potentCantrip=true;},v=>{v.battle.rebukeResult={};}])
  test('reject contradictory first-hit marker '+change.toString(),()=>{
    const view=result();change(view);assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
  });
for(const locale of ['RU','EN'])for(const grouped of [false,true])for(const count of [2,4])
  test(locale+' confirmed first-hit reason preserves damage, clears with next command '+grouped+' '+count,()=>{
    const view=result(grouped,count,0),ctx=context(view,locale),before=structuredClone(view);ctx.draw();
    const reason=words[locale][count===4?'frenzyCriticalResult':'frenzyResult'];
    assert.ok(reason);assert.ok(ctx.nodes.get('campaign-sheet').textContent.includes(reason));
    const facts=walk(ctx.nodes.get('campaign-sheet')).find(n=>n.className==='battle-facts');
    assert.ok(facts.textContent.includes(words[locale].damage+' 0'));
    assert.equal(walk(facts).filter(n=>n.textContent===reason).length,1);
    assert.doesNotMatch(reason,locale==='RU'?/[A-Za-z]/:/[А-Яа-яЁё]/u);
    assert.deepEqual(view,before);assert.deepEqual(ctx.sent,[]);
    delete view.battle.frenzyDice;view.battle.hit=null;view.battle.damage=null;view.revision++;ctx.draw();
    assert.ok(!ctx.nodes.get('campaign-sheet').textContent.includes(reason));
  });
for(const locale of ['RU','EN'])for(const count of [2,4])for(const labelled of [false,true])
  test(locale+' first-hit speech uses only confirmed public reason and actual damage '+count+' '+labelled,()=>{
    const view=result(false,count,0);view.battle.private='PRIVATE_DEFENSE';
    if(labelled)Object.assign(view,{actionTerm:'weapon:greataxe',company:{...view.company,worldTerms:{locale,
      names:{'weapon:greataxe':locale==='RU'?'Удар прилива':'Tide strike'},
      appearances:{'weapon:greataxe':locale==='RU'?'Гулкий удар раскалывает воздух гавани.':'A heavy blow splits the harbour air.'}}}});
    const before=structuredClone(view),speech=actionSpeech(view,locale);
    assert.equal(sharedNarration(view,locale),speech);
    assert.ok(speech.includes(words[locale][count===4?'frenzyCriticalResult':'frenzyResult']));
    assert.ok(speech.endsWith(locale==='RU'?'Итоговый урон — 0.':'Final damage — 0.'));
    assert.doesNotMatch(speech,/PRIVATE|\b19\b|\b5\b/);assert.deepEqual(view,before);
    if(labelled)assert.ok(speech.startsWith(view.company.worldTerms.names[view.actionTerm]));
    for(const phase of ['HANDOFF','DRAFT'])assert.equal(actionSpeech({...view,phase},locale),'');
    const next=structuredClone(view);delete next.battle.frenzyDice;next.battle.hit=null;next.battle.damage=null;
    assert.ok(!actionSpeech(next,locale).includes(words[locale].frenzyResult));
  });
test('malformed first-hit response settles request and logs only fixed safe failure',async()=>{
  const view=result();view.battle.frenzyDice='PRIVATE_BAD_MARKER';
  const logs=[],previous=console.error;console.error=(...args)=>logs.push(args.join(' '));
  try {
    let calls=0;const client=new CampaignClient({storage:{getItem:()=>null,setItem:()=>{}},
      fetcher:async()=>{calls++;return {ok:true,status:200,json:async()=>({status:200,view,gameId})};}});
    assert.equal(await client.resume(),false);assert.equal(client.fault,'INVALID_RESPONSE');
    assert.equal(client.busy,false);assert.equal(client.loaded,false);assert.equal(calls,1);
    assert.ok(logs.some(line=>line.includes('[ERROR] component=CAMPAIGN event=INVALID_RESPONSE')));
    assert.ok(logs.every(line=>!line.includes('PRIVATE')));
  }finally{console.error=previous;}
});

for(const grouped of [false,true])test('confirmed dice coexist with the triggering damage in a rebuke offer '+grouped,()=>{
  const view=result(grouped);view.company.heroes[0].basis='WARLOCK';
  view.selectedSpells=['spell:hellish-rebuke'];view.spellOptions=[];
  view.runtime.slots=[{circle:1,used:0,maximum:2,shortRestRecovery:1}];
  view.runtime.resources=[{pool:'REACTION',left:1,maximum:1}];
  Object.assign(view.battle,{reaction:true,legal:['HELLISH_REBUKE','DECLINE_REBUKE'],
    rebuke:{attacker:grouped?'resident:opening':'npc',damage:17,dc:13}});
  assert.equal(validateCampaignView(view),view);
});
for(const locale of ['RU','EN'])test(locale+' actual positive damage is never increased again by the client',()=>{
  const view=result(false,4,17),ctx=context(view,locale);ctx.draw();
  const facts=walk(ctx.nodes.get('campaign-sheet')).find(n=>n.className==='battle-facts');
  const damage=facts.children.find(n=>n.children[0]?.textContent===words[locale].damage);
  assert.equal(damage.children[1].textContent,'17');
  assert.ok(actionSpeech(view,locale).endsWith(locale==='RU'?'Итоговый урон — 17.':'Final damage — 17.'));
});
