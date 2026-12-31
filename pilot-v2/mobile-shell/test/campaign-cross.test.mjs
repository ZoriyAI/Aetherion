import test from 'node:test';
import assert from 'node:assert/strict';
import {commandFor,validateCampaignView,validateRecovery} from '../src/browser/campaign-client.mjs';
import {crossOrder} from '../src/browser/campaign-step-contract.mjs';
import {battleOrder} from '../src/browser/campaign-validation.mjs';
import {context,walk,buttons,operation,gameId} from './campaign-surge-fixture.mjs';
import {crossView} from './campaign-cross-fixture.mjs';
import {words} from '../src/browser/campaign-words.mjs';
const node=(ctx,id)=>walk(ctx.nodes.get('campaign-sheet')).find(node=>node.id===id);
const radio=(ctx,name,value)=>walk(node(ctx,'step-compass')).find(n=>n.name===name && (n.value===value || n.attributes['data-cross-exit']===value));
const choose=input=>{input.checked=true;input.onchange();};
const bad=view=>assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
for(const steps of [true,false])for(const crawl of [true,false])test('allied routes exact legal projections and recovery '+steps+' '+crawl,()=>{
  const view=crossView('EN',steps,crawl);assert.equal(validateCampaignView(view),view);
  for(const option of view.battle.crossOptions) {
    const command=commandFor(view,'BATTLE',{order:option.order},null,operation,gameId);assert.equal(validateRecovery(command),command);
    for(const input of [{order:option.order,via:option.via},{order:option.order,cost:option.cost},{order:option.order,reactors:[]},{order:option.order,x:5,y:-5}]) {
      assert.throws(()=>commandFor(view,'BATTLE',input,null,operation),/INVALID_COMMAND/);
      assert.throws(()=>validateRecovery({...command,input}),/INVALID_RECOVERY/);
    }
  }
});
test('all 56 non-returning direction pairs are canonical; north has negative y',()=>{
  const dirs={N:[0,-5],NE:[5,-5],E:[5,0],SE:[5,5],S:[0,5],SW:[-5,5],W:[-5,0],NW:[-5,-5]};let count=0;
  for(const [first,[x,y]] of Object.entries(dirs))for(const [second,[dx,dy]] of Object.entries(dirs)) {
    const order='CROSS_'+first+'_'+second,returns=x+dx===0 && y+dy===0;
    assert.equal(Boolean(crossOrder(order)),!returns);assert.equal(battleOrder(order),!returns);
    if(returns)continue;
    const view=crossView('EN',false);view.company.heroes.pop();view.battle.members.pop();
    Object.assign(view.battle.members[1],{x:100,y:100});Object.assign(view.battle.members[2],{x,y});
    view.battle.crossOptions=[{order,via:'p2',cost:10,reactors:[]}];view.battle.legal=['END_TURN',order];
    assert.equal(validateCampaignView(view),view);count++;
  }
  assert.equal(count,56);
});
test('unknown and arbitrary transit commands reject at view, command and recovery boundaries',()=>{
  for(const order of ['CROSS','CROSS_N','CROSS_N_N_N','CROSS_NORTH_E','CROSS_n_E','CROSS_N_E:p2','CROSS_N_E:resident:opening','CROSS_N_S','CROSS_NE_SW','CROSS_NW_SE','CROSS_N_E ']) {
    const view=crossView();view.battle.legal.push(order);bad(view);
    assert.throws(()=>commandFor(view,'BATTLE',{order},null,operation),/INVALID_COMMAND/);
    assert.throws(()=>validateRecovery({operation,expected:7,seat:'p1',verb:'BATTLE',input:{order}}),/INVALID_RECOVERY/);
  }
});
test('transits reject missing options, hidden identities, occupied endpoints and inactive heroes',()=>{
  const mutations=[
    v=>delete v.battle.crossOptions,v=>v.battle.crossOptions=null,v=>v.battle.crossOptions=[],
    v=>v.battle.crossOptions.pop(),v=>v.battle.crossOptions.push(v.battle.crossOptions[0]),
    v=>v.battle.crossOptions[0].order='STEP_N',v=>v.battle.crossOptions[0].via='p4',
    v=>v.battle.crossOptions[0].via='p1',v=>v.battle.crossOptions[0].via='resident:opening',
    v=>v.battle.crossOptions[0].reactors=['secret'],v=>v.battle.crossOptions[0].reactors=['p2'],
    v=>v.battle.crossOptions[0].reactors=['resident:opening','resident:opening'],v=>v.battle.crossOptions[0].reactors=null,
    v=>v.battle.crossOptions[0].target='p2',v=>v.battle.crossOptions[0].cost=5,
    v=>v.battle.crossOptions[0].cost=15,v=>v.battle.crossOptions[0].cost='10',
    v=>v.battle.movementLeft=5,v=>v.battle.crossOptions[0].order='CROSS_N_S',
    v=>v.battle.members[2].y=5,v=>v.battle.members[2].x=1,v=>v.battle.members[2].y=Number.NaN,
    v=>Object.assign(v.battle.members[1],{x:5,y:-5}),v=>{v.battle.members[1].down=true;},v=>v.battle.members[0].down=true,
    v=>v.battle.acting='p2',v=>v.battle.next='p2',v=>v.battle.next='npc',
    v=>v.battle.ended=true,v=>v.battle.reaction=true,v=>v.battle.canMove=false,
    v=>v.battle.duelOffset={x:5,y:0},v=>v.battle.legal.push('CROSS_N_E'),
    v=>v.battle.legal=v.battle.legal.filter(order=>order!=='CROSS_N_E'),v=>v.battle.legal=v.battle.legal.filter(order=>order!=='END_TURN'),
    v=>v.runtime.currentHp=0,v=>v.runtime.death.dead=true,
    v=>v.pending={seat:'p1',kind:'FREE',words:'Wait'},v=>v.battle.legal.push('DEATH_SAVE'),
    v=>{v.battle.stepOptions[0]=v.battle.crossOptions[0];},v=>v.battle.members.splice(2,1),
  ];
  for(const [index,mutate] of mutations.entries()) {
    const view=crossView();mutate(view);
    assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/,'mutation '+index);
    assert.throws(()=>commandFor(view,'BATTLE',{order:'CROSS_N_E'},null,operation),/INVALID_COMMAND/,'mutation '+index);
  }
  const orphan=crossView('EN',false);orphan.battle.legal=['END_TURN'];bad(orphan);
  const absent=crossView('EN',false);absent.battle.legal=['END_TURN'];delete absent.battle.crossOptions;assert.equal(validateCampaignView(absent),absent);
});
for(const locale of ['RU','EN'])for(const steps of [true,false])test('two-stage phone choice previews then confirms exact transit '+locale+' '+steps,()=>{
  const view=crossView(locale,steps),before=structuredClone(view),ctx=context(view,locale),t=words[locale];ctx.draw();
  const panel=node(ctx,'step-compass'),confirm=node(ctx,'step-confirm');assert.equal(confirm.disabled,true);
  assert.equal(walk(panel).filter(n=>n.name==='cross-ally').length,2);
  assert.equal(walk(panel).filter(n=>n.name==='cross-direction' && n.disabled).length,8);
  choose(radio(ctx,'cross-ally','p2'));assert.equal(confirm.disabled,true);assert.deepEqual(ctx.sent,[]);
  assert.equal(walk(panel).filter(n=>n.name==='cross-direction' && !n.disabled).length,3);
  choose(radio(ctx,'cross-direction','E'));assert.equal(confirm.disabled,false);assert.deepEqual(ctx.sent,[]);
  const preview=node(ctx,'step-preview').textContent;
  for(const text of [t.crossVia,view.battle.members[2].name,t.STEP_N,t.STEP_E,t.stepCost,10+' '+t.stepFeet,t.stepReactors,view.battle.person])assert.ok(preview.includes(text),text);
  assert.ok(!preview.includes('CROSS_') && !preview.includes('resident:'));assert.equal(confirm.textContent,t.crossConfirm);
  assert.equal(node(ctx,'step-compass'),panel);confirm.onclick();assert.deepEqual(ctx.sent.pop(),{verb:'BATTLE',input:{order:'CROSS_N_E'}});
  choose(radio(ctx,'cross-direction','N'));assert.ok(node(ctx,'step-preview').textContent.includes(t.stepSafe));
  choose(radio(ctx,'cross-ally','p3'));assert.equal(confirm.disabled,true);assert.equal(walk(panel).some(n=>n.name==='cross-direction' && n.checked),false);
  if(steps) {
    choose(radio(ctx,'step-direction','STEP_S'));assert.equal(confirm.textContent,t.stepConfirm);
    assert.equal(walk(panel).some(n=>n.name==='cross-ally' && n.checked),false);
    assert.equal(walk(panel).filter(n=>n.name==='cross-direction' && n.disabled).length,8);
    confirm.onclick();assert.deepEqual(ctx.sent.pop(),{verb:'BATTLE',input:{order:'STEP_S'}});
    for(const action of ['APPROACH','RETREAT'])assert.ok(buttons(ctx.nodes.get('campaign-actions')).some(n=>n.textContent.startsWith(t[action])));
  }
  assert.deepEqual(view,before);assert.deepEqual(ctx.sent,[]);
  assert.ok(!buttons(ctx.nodes.get('campaign-actions')).some(n=>n.textContent.includes('CROSS_')));
});
for(const mode of ['revision','game','pending','fault','busy','review','handoff','withdrawn','redraw','locale'])test('stale allied transit controls never dispatch '+mode,()=>{
  const ctx=context(crossView(),'EN');ctx.draw();choose(radio(ctx,'cross-ally','p2'));choose(radio(ctx,'cross-direction','E'));
  const confirm=node(ctx,'step-confirm'),oldAlly=radio(ctx,'cross-ally','p3');
  if(mode==='revision')ctx.client.view.revision++;
  if(mode==='game')ctx.client.gameId='c'.repeat(32);
  if(['pending','fault','busy'].includes(mode))ctx.client[mode]=true;
  if(mode==='review')ctx.state.review=true;
  if(mode==='handoff')ctx.client.view={phase:'HANDOFF',revision:8,seat:'p2'};
  if(mode==='withdrawn')ctx.client.view.battle.crossOptions.shift();
  if(mode==='redraw')ctx.draw();
  if(mode==='locale'){ctx.state.locale='RU';ctx.draw();}
  oldAlly.checked=true;oldAlly.onchange();confirm.onclick();assert.deepEqual(ctx.sent,[]);
});

for(const condition of ['INCAPACITATED','STUNNED'])test('server permits movement under '+condition,()=>{
  const view=crossView();view.runtime.conditions.push(condition);assert.equal(validateCampaignView(view),view);
  assert.equal(commandFor(view,'BATTLE',{order:'CROSS_N_E'},null,operation).input.order,'CROSS_N_E');
});
