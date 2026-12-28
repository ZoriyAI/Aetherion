import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor,validateCampaignView,validateRecovery} from '../src/browser/campaign-client.mjs';
import {words} from '../src/browser/campaign-words.mjs';
import {bardicDecision} from '../src/browser/campaign-bardic-contract.mjs';
import {surgeView,context,walk,buttons,operation,gameId} from './campaign-surge-fixture.mjs';

function grantView() {
  const view = surgeView();
  delete view.growth;
  view.battle = null; view.minute = 20;
  view.company.heroes[0].basis = 'BARD';
  view.company.heroes.push({seat:'p2',character:'Companion',basis:'ROGUE'});
  view.runtime.resources = [{pool:'BARDIC_INSPIRATION',left:2,maximum:2}];
  view.canBardicTargets = [{id:'p2',name:'Companion'}];
  return view;
}
function offerView() {
  const view = grantView();
  view.seat = 'p2'; view.runtime.resources = [];
  delete view.canBardicTargets;
  view.pending = {seat:'p2',kind:'FREE',words:'Search the room'};
  view.plan = {skill:'INVESTIGATION',ability:'INT',dc:15,onSuccess:'Found it',onFailure:'No result'};
  view.bardicDie = {sides:6,expiresAt:4800};
  view.bardicOffer = {sides:6,roll:8,total:10,dice:[8]};
  return view;
}
const grant = {target:'p2',perceivableAndWithin60Feet:true};
const node = (ctx,id) => walk(ctx.nodes.get('campaign-sheet')).find(n => n.id === id)
  ?? walk(ctx.nodes.get('campaign-actions')).find(n => n.id === id);
const invalid = view => assert.throws(() => validateCampaignView(view),/INVALID_RESPONSE/);

test('bardic grant accepts only an available named other hero and explicit confirmation', () => {
  const view = grantView();
  assert.equal(validateCampaignView(view),view);
  assert.equal(commandFor(view,'BARDIC_INSPIRATION',grant,null,operation).verb,'BARDIC_INSPIRATION');
  for (const input of [{},{target:'p1',perceivableAndWithin60Feet:true},{target:'p3',perceivableAndWithin60Feet:true},
    {...grant,perceivableAndWithin60Feet:false},{...grant,perceivableAndWithin60Feet:'true'},{...grant,face:6}]) {
    assert.equal(bardicDecision(view,'BARDIC_INSPIRATION',input),false);
    assert.throws(()=>commandFor(view,'BARDIC_INSPIRATION',input,null,operation),/INVALID_COMMAND/);
  }
  for (const change of [v=>delete v.canBardicTargets,v=>v.runtime.resources[0].left=0,v=>v.runtime.currentHp=0,
    v=>v.runtime.conditions=['STUNNED'],v=>v.pending={seat:'p1'},v=>v.activity={kind:'SHORT'},
    v=>v.battle={...surgeView().battle,reaction:true},v=>v.company.heroes[0].basis='FIGHTER']) {
    const v=grantView();change(v);assert.equal(bardicDecision(v,'BARDIC_INSPIRATION',grant),false);
  }
});
test('bardic response rejects malformed, mismatched or private projections', () => {
  for (const patch of [[],[{id:'p1',name:'Hero'}],[{id:'p2',name:'Other'}],[{id:'p3',name:'Companion'}],
    [{id:'p2',name:'Companion'},{id:'p2',name:'Companion'}],[{id:'p2',name:'Companion',secret:1}]]) {
    invalid({...grantView(),canBardicTargets:patch});
  }
  const view=offerView();assert.equal(validateCampaignView(view),view);
  for (const patch of [{sides:7},{roll:21},{total:15},{dice:[]},{dice:[0]},{dice:[9]},{extra:true}]) {
    invalid({...view,bardicOffer:{...view.bardicOffer,...patch}});
  }
  invalid({...view,seat:'p1'});invalid({...view,lastRoll:{}});invalid({...view,tacticalMind:{}});
  for (const key of ['canBardicTargets','bardicOffer','bardicResult']) invalid({phase:'HANDOFF',seat:'p2',revision:8,[key]:{}});
  const resolved=grantView();delete resolved.canBardicTargets;
  resolved.lastRoll={roll:8,total:16,dc:15,success:true,outcome:'Found it',dice:[8,6]};
  resolved.bardicResult={face:6,success:true};assert.equal(validateCampaignView(resolved),resolved);
  invalid({...resolved,bardicResult:{face:5,success:true}});
});
test('decision is explicit, exclusive and never grants or continues while pending', () => {
  const view=offerView();
  for (const use of [true,false]) {
    assert.equal(commandFor(view,'BARDIC_DECISION',{use},null,operation).input.use,use);
  }
  for (const [verb,input] of [['BARDIC_DECISION',{}],['BARDIC_DECISION',{use:1}],['BARDIC_DECISION',{use:true,face:6}],
    ['CONTINUE',{}],['CANCEL',{}],['BARDIC_INSPIRATION',grant]]) {
    assert.throws(()=>commandFor(view,verb,input,null,operation),/INVALID_COMMAND/);
  }
  assert.throws(()=>commandFor(grantView(),'BARDIC_DECISION',{use:true},null,operation),/INVALID_COMMAND/);
});
for (const locale of ['RU','EN']) test(locale+' accessible grant and decision controls, no implicit command or handoff leak', () => {
  const ctx=context(grantView(),locale);ctx.draw();
  assert.ok(node(ctx,'bardic-open').attributes['aria-describedby'].includes('bardic-help'));
  node(ctx,'bardic-open').onclick();
  const target=node(ctx,'bardic-target'),check=node(ctx,'bardic-perceive'),submit=node(ctx,'bardic-submit');
  assert.equal(target.value,'');assert.equal(check.checked,false);assert.equal(submit.disabled,true);
  target.value='p2';target.onchange();assert.equal(submit.disabled,true);
  check.checked=true;check.onchange();assert.equal(submit.disabled,false);
  node(ctx,'bardic-form').onsubmit({preventDefault(){}});
  assert.deepEqual(ctx.sent,[{verb:'BARDIC_INSPIRATION',input:grant}]);
  node(ctx,'bardic-cancel').onclick();assert.equal(node(ctx,'bardic-form'),undefined);
  ctx.client.view=offerView();ctx.draw();
  assert.ok(node(ctx,'bardic-total').textContent.includes('10'));
  assert.ok(node(ctx,'bardic-offer').textContent.includes(words[locale].bardicDecisionHelp));
  node(ctx,'bardic-use').onclick();node(ctx,'bardic-decline').onclick();
  assert.deepEqual(ctx.sent.slice(1),[{verb:'BARDIC_DECISION',input:{use:true}},{verb:'BARDIC_DECISION',input:{use:false}}]);
  ctx.state.locale=locale==='RU'?'EN':'RU';ctx.draw();assert.equal(ctx.sent.length,3);
  ctx.client.view={phase:'HANDOFF',revision:8,seat:'p3'};ctx.draw();
  assert.equal(node(ctx,'bardic-offer'),undefined);assert.equal(node(ctx,'bardic-open'),undefined);
  assert.ok(!ctx.nodes.get('campaign-sheet').textContent.includes('Companion'));
});
test('pending requests validate shapes and stale grants and decisions clear on canonical reread',async () => {
  for (const [view,verb,input] of [[grantView(),'BARDIC_INSPIRATION',grant],[offerView(),'BARDIC_DECISION',{use:true}]]) {
    const pending=commandFor(view,verb,input,null,operation,gameId);
    assert.equal(validateRecovery(pending),pending);
    assert.throws(()=>validateRecovery({...pending,input:{...input,extra:true}}),/INVALID_RECOVERY/);
    for (const stale of [false,true]) {
      const current=stale?{phase:'HANDOFF',revision:8,seat:'p3'}:view;
      const client=new CampaignClient({storage:{getItem:()=>JSON.stringify(pending),setItem(){}},
        fetcher:async()=>({ok:true,status:200,json:async()=>({status:200,view:current,gameId})})});
      assert.equal(await client.resume(),true);assert.deepEqual(client.pending,stale?null:pending);
    }
  }
});
test('lost decision reply retries identical operation and cannot send a second choice',async () => {
  const requests=[];
  const client=new CampaignClient({random:{getRandomValues:v=>v.fill(1)},fetcher:async(_url,options)=>{
    const input=JSON.parse(options.body);requests.push(input);
    if(requests.length===2) throw Error('lost');
    const view=offerView();
    if(input.operation) {view.revision=8;delete view.bardicOffer;delete view.bardicDie;delete view.pending;delete view.plan;
      view.lastRoll={roll:8,total:16,dc:15,success:true,outcome:'Found it',dice:[8,6]};
      view.bardicResult={face:6,success:true};}
    return {ok:true,status:200,json:async()=>({status:200,view,gameId})};
  }});
  assert.equal(await client.resume(),true);
  assert.equal(await client.command('BARDIC_DECISION',{use:true}),false);
  assert.equal(await client.command('BARDIC_DECISION',{use:false}),false);
  assert.equal(await client.retry(),true);assert.deepEqual(requests[2],requests[1]);assert.equal(client.pending,null);
});
test('private held die and giver receipt validate expiry, identities and localized readback', () => {
  const view=grantView();
  view.bardicGrant={target:'p2',sides:6,expiresAt:4800};
  view.bardicDie={sides:8,expiresAt:3600};
  assert.equal(validateCampaignView(view),view);
  for (const patch of [{target:'p1'},{target:'p3'},{sides:7},{expiresAt:1200},{expiresAt:4801},{extra:true}]) {
    invalid({...view,bardicGrant:{...view.bardicGrant,...patch}});
  }
  invalid({...view,bardicDie:{sides:6,expiresAt:1200}});
  for (const key of ['bardicDie','bardicGrant']) invalid({phase:'HANDOFF',seat:'p2',revision:8,[key]:view[key]});
  for (const locale of ['RU','EN']) {
    const ctx=context(view,locale);ctx.draw();
    assert.ok(node(ctx,'bardic-grant').textContent.includes('Companion'));
    assert.ok(node(ctx,'bardic-held').textContent.includes(words[locale].bardicHeld));
    assert.deepEqual(ctx.sent,[]);
    ctx.client.view={phase:'HANDOFF',revision:8,seat:'p2'};ctx.draw();
    assert.equal(node(ctx,'bardic-grant'),undefined);assert.equal(node(ctx,'bardic-held'),undefined);
  }
});

test('an unresolved bardic decision exposes only use and decline, with no continue bypass', () => {
  for (const locale of ['RU','EN']) {
    const ctx=context(offerView(),locale);ctx.draw();
    assert.deepEqual(buttons(ctx.nodes.get('campaign-actions')).map(button=>button.textContent),
      [words[locale].bardicUse,words[locale].bardicDecline]);
    assert.deepEqual(ctx.sent,[]);
  }
});

test('combat grant and missed attack require explicit decisions on the active seat', () => {
  const grantInBattle=grantView();
  grantInBattle.battle={...surgeView().battle,legal:['END_TURN']};
  assert.equal(validateCampaignView(grantInBattle),grantInBattle);
  assert.equal(commandFor(grantInBattle,'BARDIC_INSPIRATION',grant,null,operation).verb,'BARDIC_INSPIRATION');
  invalid({...grantInBattle,battle:{...grantInBattle.battle,next:'p2'}});
  const offer={...grantInBattle,bardicDie:{sides:6,expiresAt:4800},
    bardicOffer:{kind:'ATTACK',sides:6,roll:8,total:10,dc:15}};
  delete offer.canBardicTargets;
  assert.equal(validateCampaignView(offer),offer);
  for (const use of [true,false]) assert.equal(commandFor(offer,'BARDIC_DECISION',{use},null,operation).input.use,use);
  for (const patch of [{roll:20},{dc:0},{total:15},{kind:'SAVE'},{extra:true}]) {
    invalid({...offer,bardicOffer:{...offer.bardicOffer,...patch}});
  }
  assert.equal(validateCampaignView({...offer,bardicOffer:{...offer.bardicOffer,roll:1,total:20}}).seat,'p1');
});
for (const locale of ['RU','EN']) test(locale+' combat inspiration shows attack and target controls', () => {
  const view=grantView();view.battle={...surgeView().battle,legal:['END_TURN']};
  const ctx=context(view,locale);ctx.draw();
  assert.ok(node(ctx,'bardic-open'));
  ctx.client.view={...view,bardicDie:{sides:6,expiresAt:4800},
    bardicOffer:{kind:'ATTACK',sides:6,roll:8,total:10,dc:15}};
  delete ctx.client.view.canBardicTargets;
  ctx.draw();
  assert.ok(node(ctx,'bardic-offer').textContent.includes('15'));
  node(ctx,'bardic-use').onclick();
  assert.deepEqual(ctx.sent,[{verb:'BARDIC_DECISION',input:{use:true}}]);
});

test('inspiration granted in a later round uses the combat clock', () => {
  const view=grantView();
  view.battle={...surgeView().battle,round:4,legal:['END_TURN']};
  view.bardicDie={sides:6,expiresAt:view.minute*60+18+3600};
  assert.equal(validateCampaignView(view),view);
  invalid({...view,bardicDie:{...view.bardicDie,expiresAt:view.bardicDie.expiresAt+1}});
});
