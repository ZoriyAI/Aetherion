import test from 'node:test';
import assert from 'node:assert/strict';
import {commandFor,validateCampaignView,validateRecovery,CampaignClient} from '../src/browser/campaign-client.mjs';
import {context,walk,buttons,operation,gameId} from './campaign-surge-fixture.mjs';
import {words} from '../src/browser/campaign-words.mjs';
import {fixture} from './campaign-reckless-fixture.mjs';

const node=(ctx,id)=>walk(ctx.nodes.get('campaign-sheet')).find(n=>n.id===id);
for(const grouped of [false,true]) test('Reckless exact legal commands and pending shape '+grouped,()=>{
  const view=fixture(grouped);assert.equal(validateCampaignView(view),view);
  for(const order of view.battle.legal.filter(key=>key.startsWith('RECKLESS_'))) {
    const cmd=commandFor(view,'BATTLE',{order},null,operation,gameId);assert.equal(validateRecovery(cmd),cmd);
    for(const input of [{order,reckless:true},{order,advantage:true},{order,damage:99}]) {
      assert.throws(()=>commandFor(view,'BATTLE',input,null,operation),/INVALID_COMMAND/);
      assert.throws(()=>validateRecovery({...cmd,input}),/INVALID_RECOVERY/);
    }
  }
});
for(const grouped of [false,true]) test('Reckless rejects injected shape, target and personal eligibility '+grouped,()=>{
  const offered=fixture(grouped).battle.legal.find(key=>key.startsWith('RECKLESS_'));
  for(const order of ['RECKLESS_END_TURN','RECKLESS_RAGE','RECKLESS_FIRE_BOLT:resident:opening','RECKLESS_ACCEPT_WEAPON',
    'RECKLESS_RECKLESS_STRIKE','RECKLESS_VEX_2H:resident:opening','RECKLESS_WEAPON:resident:foreign',
    'RECKLESS_WEAPON:resident:opening:extra','RECKLESS_WEAPON:resident:third']) {
    const view=fixture(grouped);view.battle.legal.push(order);
    assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
    assert.throws(()=>commandFor(view,'BATTLE',{order},null,operation),/INVALID_COMMAND/);
  }
  for(const change of [v=>{v.company.heroes[0].basis='FIGHTER';},v=>{v.growth.level=1;},v=>{delete v.growth;},
    v=>{v.sheet=null;},v=>{v.battle.next='npc';if(grouped)v.battle.acting='resident:opening';},
    v=>{v.battle.reaction=true;},v=>{v.battle.canAct=false;},v=>{v.battle.reckless=true;},
    v=>{v.runtime.currentHp=0;},v=>{v.pending={seat:'p1',kind:'FREE',words:'Wait'};},
    v=>{v.battle.legal=v.battle.legal.filter(key=>key.startsWith('RECKLESS_')||key==='END_TURN');}]) {
    const view=fixture(grouped);change(view);
    assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
    assert.throws(()=>commandFor(view,'BATTLE',{order:offered},null,operation),/INVALID_COMMAND/);
  }
});
for(const locale of ['RU','EN'])for(const grouped of [false,true])test(locale+' one personal explicit toggle and ordinary controls '+grouped,()=>{
  const view=fixture(grouped),ctx=context(view,locale),before=structuredClone(view);ctx.draw();
  const toggle=node(ctx,'reckless-choice');assert.ok(toggle);assert.equal(toggle.type,'checkbox');assert.equal(toggle.checked,false);
  assert.equal(toggle.attributes['aria-describedby'],'reckless-help reckless-choice-status');
  assert.equal(node(ctx,'reckless-help').textContent,words[locale].recklessHelp);
  assert.match(node(ctx,'reckless-help').textContent,locale==='RU'
    ? /преимущество\. Берётся лучший из двух к20/
    : /Advantage\. Roll two d20s and use the higher result/);
  assert.match(node(ctx,'reckless-help').textContent,locale==='RU'
    ? /С этого броска до начала вашего следующего хода у вас преимущество.*Силы, включая реакции\. Все атаки против вас тоже получают преимущество/
    : /From this roll until the start of your next turn, your Strength attacks have Advantage, including reactions\. All attacks against you also have Advantage/);
  const actions=()=>buttons(ctx.nodes.get('campaign-actions'));
  assert.equal(node(ctx,'battle-attack-cost').textContent,words[locale].battleAttackCost);
  assert.equal(actions().find(n=>n.textContent===words[locale].END_TURN).attributes['data-turn-end'],'true');
  const ordinary=structuredClone(view);ordinary.battle.legal=ordinary.battle.legal.filter(key=>!key.startsWith('RECKLESS_'));
  const ordinaryCtx=context(ordinary,locale);ordinaryCtx.draw();assert.equal(actions().length,buttons(ordinaryCtx.nodes.get('campaign-actions')).length);
  assert.deepEqual(ctx.sent,[]);assert.deepEqual(view,before);
  const choose=on=>{const control=node(ctx,'reckless-choice');control.checked=on;control.onchange();};
  const attack=()=>actions().find(n=>n.textContent.startsWith(words[locale].WEAPON_2H));
  attack().onclick();assert.equal(ctx.sent.pop().input.order,'WEAPON_2H'+(grouped?':resident:opening':''));
  choose(true);assert.deepEqual(ctx.sent,[]);assert.equal(node(ctx,'reckless-choice-status').textContent,words[locale].recklessChosen);
  ctx.draw();assert.equal(node(ctx,'reckless-choice').checked,true);
  attack().onclick();assert.deepEqual(ctx.sent.pop(),{verb:'BATTLE',input:{order:'RECKLESS_WEAPON_2H'+(grouped?':resident:opening':'')}});
  choose(false);assert.equal(node(ctx,'reckless-choice-status').textContent,words[locale].recklessNotChosen);
  attack().onclick();assert.equal(ctx.sent.pop().input.order,'WEAPON_2H'+(grouped?':resident:opening':''));
  choose(true);actions().find(n=>n.textContent===words[locale].END_TURN).onclick();assert.equal(ctx.sent.pop().input.order,'END_TURN');
  ctx.state.locale=locale==='RU'?'EN':'RU';ctx.draw();assert.equal(node(ctx,'reckless-choice').checked,true);assert.deepEqual(ctx.sent,[]);
});
for(const change of [ctx=>{ctx.client.view.revision++;},ctx=>{ctx.client.gameId='c'.repeat(32);},
  ctx=>{ctx.client.view.company.heroes[0].character='Another';},ctx=>{ctx.client.view.battle.legal=['END_TURN'];},
  ctx=>{ctx.client.view={phase:'HANDOFF',revision:8,seat:'p2'};},ctx=>{ctx.client.fault='409';},ctx=>{ctx.client.busy=true;}])
  test('local Reckless choice resets across canonical context changes '+change.toString(),()=>{
    const ctx=context(fixture(),'RU');ctx.draw();const toggle=node(ctx,'reckless-choice');toggle.checked=true;toggle.onchange();
    change(ctx);ctx.draw();ctx.client.fault=null;ctx.client.busy=false;ctx.client.view=fixture();ctx.draw();
    assert.equal(node(ctx,'reckless-choice').checked,false);assert.deepEqual(ctx.sent,[]);
  });
for(const locale of ['RU','EN']) test(locale+' confirmed effect is separate and never enables a new choice',()=>{
  const view=fixture();view.battle.legal=['WEAPON','END_TURN'];view.battle.reckless=true;
  assert.equal(validateCampaignView(view),view);const ctx=context(view,locale);ctx.draw();
  assert.equal(node(ctx,'reckless-choice'),undefined);assert.equal(node(ctx,'reckless-active').textContent,words[locale].recklessActive);
  assert.equal(node(ctx,'reckless-help').textContent,words[locale].recklessHelp);assert.deepEqual(ctx.sent,[]);
  view.company.heroes[0].basis='FIGHTER';assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
});
for(const grouped of [false,true])for(const mode of ['same','withdrawn','committed'])test('Reckless reload keeps exact operation only while pending '+grouped+' '+mode,async()=>{
  const view=fixture(grouped),order=view.battle.legal.find(key=>key.startsWith('RECKLESS_'));
  const pending=commandFor(view,'BATTLE',{order},null,operation,gameId);
  if(mode==='withdrawn')view.battle.legal=view.battle.legal.filter(key=>!key.startsWith('RECKLESS_'));
  if(mode==='committed'){view.revision++;view.battle.reckless=true;view.battle.legal=['END_TURN'];}
  const requests=[],client=new CampaignClient({storage:{getItem:()=>JSON.stringify(pending),setItem:()=>{}},
    fetcher:async(_url,options)=>{requests.push(JSON.parse(options.body));return {ok:true,status:200,json:async()=>({status:200,view,gameId})};}});
  assert.equal(await client.resume(),true);assert.deepEqual(requests,[{}]);assert.deepEqual(client.pending,mode==='same'?pending:null);
});

for(const mode of ['revision','redraw','pending','fault','busy','unloaded'])test('stale checkbox cannot arm a new ordinary attack '+mode,()=>{
  const ctx=context(fixture(true),'EN');ctx.draw();const stale=node(ctx,'reckless-choice');
  if(mode==='revision')ctx.client.view.revision++;
  if(mode==='revision' || mode==='redraw')ctx.draw();
  else if(mode==='unloaded')ctx.client.loaded=false;
  else ctx.client[mode]=true;
  stale.checked=true;stale.onchange();
  assert.equal(ctx.state.reckless.chosen,false);
  Object.assign(ctx.client,{loaded:true,busy:false,pending:null,fault:null});ctx.draw();
  assert.equal(node(ctx,'reckless-choice').checked,false);
  buttons(ctx.nodes.get('campaign-actions')).find(n=>n.textContent.startsWith(words.EN.WEAPON_2H)).onclick();
  assert.deepEqual(ctx.sent.pop(),{verb:'BATTLE',input:{order:'WEAPON_2H:resident:opening'}});
});

for(const grouped of [false,true])for(const locale of ['RU','EN'])test(locale+' battle speech review isolates send and edit '+grouped,()=>{
  const ctx=context(fixture(grouped),locale);ctx.draw();
  const rail=()=>buttons(ctx.nodes.get('campaign-actions'));
  const stale=rail().find(n=>n.textContent.startsWith(words[locale].WEAPON_2H));
  const toggle=node(ctx,'reckless-choice');toggle.checked=true;toggle.onchange();
  ctx.state.review={seat:'p1',kind:'FREE',thread:null,words:locale==='RU'?'Впадаю в ярость':'I enter Rage'};
  ctx.state.reviewRevision=ctx.client.view.revision;ctx.draw();
  assert.deepEqual(rail().map(n=>n.textContent),[words[locale].confirm,words[locale].change]);
  assert.ok(node(ctx,'turn-review'));assert.equal(node(ctx,'reckless-choice'),undefined);
  stale.onclick();assert.deepEqual(ctx.sent,[]);
  rail()[1].onclick();assert.equal(node(ctx,'reckless-choice').checked,false);
  assert.deepEqual(ctx.sent,[]);
});

test('stale button callbacks cannot choose an attack on a later revision or hero',()=>{
  const ctx=context(fixture(true),'EN');ctx.draw();const toggle=node(ctx,'reckless-choice');toggle.checked=true;toggle.onchange();
  const attack=buttons(ctx.nodes.get('campaign-actions')).find(n=>n.textContent.startsWith(words.EN.WEAPON_2H));
  ctx.client.view.revision++;attack.onclick();assert.deepEqual(ctx.sent,[]);
  ctx.client.view=fixture(true);ctx.draw();const old=buttons(ctx.nodes.get('campaign-actions')).find(n=>n.textContent.startsWith(words.EN.WEAPON_2H));
  ctx.client.view.battle.legal=ctx.client.view.battle.legal.filter(key=>!key.startsWith('RECKLESS_'));old.onclick();assert.deepEqual(ctx.sent,[]);
});
