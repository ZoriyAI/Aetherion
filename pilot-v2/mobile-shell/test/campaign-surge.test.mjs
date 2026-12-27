import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor,validateCampaignView,validateRecovery} from '../src/browser/campaign-client.mjs';
import {words} from '../src/browser/campaign-words.mjs';
import {surgeView,activated,context,walk,buttons,operation,gameId} from './campaign-surge-fixture.mjs';
const invalid=view=>assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
const rejected=(view,input)=>assert.throws(()=>commandFor(view,'BATTLE',input,null,operation),/INVALID_COMMAND/);
for (const grouped of [false,true]) {
  const mode=grouped?'party':'duel';
  test(mode+' Action Surge uses only exact current legal untargeted order before or after normal action',()=>{
    for (const canAct of [false,true]) {
      const view=surgeView(grouped);view.battle.canAct=canAct;
      assert.equal(validateCampaignView(view),view);
      const command=commandFor(view,'BATTLE',{order:'ACTION_SURGE'},null,operation,gameId);
      assert.equal(validateRecovery(command),command);
      assert.deepEqual(command.input,{order:'ACTION_SURGE'});
      for (const input of [{order:'ACTION_SURGE',target:'p1'},{order:'ACTION_SURGE:p1'},
        {order:'ACTION_SURGE:resident:opening'},{order:'ACTION_SURGE:npc'},{order:'ACTION_SURGE',use:true}]) {
        rejected(view,input);assert.throws(()=>validateRecovery({...command,input}),/INVALID_RECOVERY/);
      }
      const old=structuredClone(view);old.runtime.resources=[];
      assert.equal(validateCampaignView(old),old);
      assert.equal(commandFor(old,'BATTLE',{order:'ACTION_SURGE'},null,operation).input.order,'ACTION_SURGE');
    }
    const view=surgeView(grouped);view.battle.legal=['END_TURN'];rejected(view,{order:'ACTION_SURGE'});
    for(const order of ['ACTION_SURGE:p1','ACTION_SURGE:resident:opening','ACTION_SURGE:npc']) invalid({...view,battle:{...view.battle,legal:[order]}});
  });
  test(mode+' Action Surge rejects wrong owner, unknown turns, dead and ineligible grants',()=>{
    const patches=[{sheet:null},{growth:undefined},{growth:{...surgeView().growth,level:1,mode:'LOCKED',gain:null}},
      {pending:{seat:'p1',words:'Deciding',kind:'FREE'}},{plan:{skill:'ATHLETICS',ability:'STR',dc:15,onSuccess:'Yes',onFailure:'No'}},
      {activity:{kind:'SHORT'}},{rest:{canSpend:false,healed:0}}];
    for(const patch of patches) {const view={...surgeView(grouped),...patch};invalid(view);rejected(view,{order:'ACTION_SURGE'});}
    for(const basis of ['WIZARD',undefined]) {const view=surgeView(grouped);view.company.heroes[0].basis=basis;invalid(view);rejected(view,{order:'ACTION_SURGE'});}
    for(const patch of [{next:'npc'},{next:'p4'},{reaction:true},{ended:true,outcome:'TRUCE'},
      {legal:['ACTION_SURGE']},{legal:['ACTION_SURGE','DEATH_SAVE','END_TURN']},
      {legal:['ACTION_SURGE','CONCENTRATION_SAVE','END_TURN']}]) {
      const view=surgeView(grouped);Object.assign(view.battle,patch);invalid(view);rejected(view,{order:'ACTION_SURGE'});
    }
    for(const condition of ['INCAPACITATED','PARALYZED','PETRIFIED','STUNNED','UNCONSCIOUS']) {
      const view=surgeView(grouped);view.runtime.conditions=[condition];invalid(view);rejected(view,{order:'ACTION_SURGE'});
    }
    for(const patch of [{currentHp:0},{death:{successes:0,failures:3,stable:false,dead:true}}]) {
      const view=surgeView(grouped);Object.assign(view.runtime,patch);invalid(view);rejected(view,{order:'ACTION_SURGE'});
    }
    if(grouped) {const view=surgeView(true);view.battle.members[0].down=true;invalid(view);rejected(view,{order:'ACTION_SURGE'});}
  });
  test(mode+' optional surgeAction is only true for an unused action on the living Fighter own ordinary turn',()=>{
    const view=activated(grouped);assert.equal(validateCampaignView(view),view);
    for(const surgeAction of [false,null,undefined,1,'true',{},[]]) invalid({...view,battle:{...view.battle,surgeAction}});
    for(const patch of [{next:'npc'},{next:'p4'},{reaction:true},{ended:true,outcome:'TRUCE'},
      {canAct:false},{legal:['DEATH_SAVE']},{legal:['CONCENTRATION_SAVE']},{legal:[]},{legal:['ACTION_SURGE','END_TURN']}]) {
      invalid({...view,battle:{...view.battle,...patch}});
    }
    const unspent=activated(grouped);unspent.runtime.resources[0].left=1;invalid(unspent);
    const noPool=activated(grouped);noPool.runtime.resources=[];assert.equal(validateCampaignView(noPool),noPool);
    rejected(view,{order:'ACTION_SURGE'});
    for(const order of ['CURE_SELF','CURE:p1','FIRE_BOLT:resident:opening','HEALING_WORD:p1']) rejected(view,{order});
    for(const order of ['DASH','DODGE']) assert.deepEqual(commandFor(view,'BATTLE',{order},null,operation).input,{order});
    const old=surgeView(grouped);old.battle.legal=['END_TURN'];old.runtime.resources=[];assert.equal(validateCampaignView(old),old);
  });
}
test('Action Surge optional resource is a unique level-2 Fighter stock with one maximum and exact fields',()=>{
  for(const left of [0,1]) {const view=surgeView();view.battle=null;view.runtime.resources[0].left=left;assert.equal(validateCampaignView(view),view);}
  for(const patch of [{left:-1},{left:2},{left:0.5},{left:'1'},{maximum:0},{maximum:2},{hidden:true}]) {
    const view=surgeView();Object.assign(view.runtime.resources[0],patch);invalid(view);
  }
  const duplicate=surgeView();duplicate.runtime.resources.push({...duplicate.runtime.resources[0]});invalid(duplicate);
  const empty=surgeView();empty.runtime.resources[0].left=0;invalid(empty);rejected(empty,{order:'ACTION_SURGE'});
  invalid({phase:'HANDOFF',revision:8,seat:'p1',battle:activated().battle});
});
for(const locale of ['RU','EN']) for(const grouped of [false,true]) {
  test(locale+' '+(grouped?'party':'duel')+' visible stock, explanation and action stay in existing battle controls',()=>{
    const view=surgeView(grouped),ctx=context(view,locale),t=words[locale],before=structuredClone(view);ctx.draw();
    const root=ctx.nodes.get('campaign-sheet'),actions=ctx.nodes.get('campaign-actions');
    const control=buttons(actions).find(node=>node.textContent===t.ACTION_SURGE);assert.ok(control);
    assert.equal(control.attributes['aria-describedby'],'action-surge-help action-surge-stock');
    const stock=walk(root).find(node=>node.id==='action-surge-stock');assert.ok(stock.textContent.includes('1 / 1'));
    assert.ok(stock.textContent.includes(t.ACTION_SURGE));assert.ok(root.textContent.includes(t.surgeHelp));
    assert.deepEqual(ctx.sent,[]);control.onclick();assert.deepEqual(ctx.sent,[{verb:'BATTLE',input:{order:'ACTION_SURGE'}}]);
    assert.deepEqual(view,before);ctx.state.locale=locale==='RU'?'EN':'RU';ctx.draw();assert.equal(ctx.sent.length,1);
    ctx.state.locale=locale;ctx.client.view=activated(grouped);ctx.draw();
    assert.equal(buttons(actions).some(node=>node.textContent===t.ACTION_SURGE),false);
    const status=walk(root).find(node=>node.id==='action-surge-ready');assert.equal(status.textContent,t.surgeReady);
    assert.equal(status.attributes.role,'status');assert.ok(root.textContent.includes('0 / 1'));
    assert.ok(!root.textContent.includes(t.surgeHelp));assert.ok(!root.textContent.includes('ACTION_SURGE'));
    ctx.client.view={phase:'HANDOFF',revision:8,seat:'p1'};ctx.draw();
    for(const text of [t.ACTION_SURGE,t.surgeHelp,t.surgeReady,'0 / 1']) assert.equal(root.textContent.includes(text),false);
    assert.equal(actions.textContent.includes(t.ACTION_SURGE),false);
    ctx.client.view=activated(grouped);delete ctx.client.view.battle.surgeAction;ctx.client.view.battle.legal=['END_TURN'];ctx.draw();
    assert.equal(root.textContent.includes(t.surgeReady),false);assert.ok(root.textContent.includes('0 / 1'));
    ctx.client.view.battle=null;ctx.draw();assert.ok(root.textContent.includes(t.ACTION_SURGE));
    assert.equal(buttons(actions).some(node=>node.textContent===t.ACTION_SURGE),false);
  });
}
test('saved Action Surge operation is preserved unchanged on canonical reload and removed when no longer legal or committed',async()=>{
  const pending={operation,expected:7,seat:'p1',verb:'BATTLE',input:{order:'ACTION_SURGE'},gameId};
  for(const state of ['same','withdrawn','committed','handoff']) {
    const view=state==='handoff'?{phase:'HANDOFF',revision:8,seat:'p1'}:state==='committed'?{...activated(),revision:8}:surgeView();
    if(state==='withdrawn') view.battle.legal=['END_TURN'];
    const requests=[],writes=[],client=new CampaignClient({storage:{getItem:()=>JSON.stringify(pending),setItem:(_key,value)=>writes.push(JSON.parse(value))},
      fetcher:async(_url,options)=>{requests.push(JSON.parse(options.body));return {ok:true,status:200,json:async()=>({status:200,view,gameId})};}});
    assert.equal(await client.resume(),true);assert.deepEqual(requests,[{}]);
    assert.deepEqual(client.pending,state==='same'?pending:null);
    if(state!=='same') assert.deepEqual(writes.at(-1),null);
  }
});
test('lost Action Surge response retries identical operation and canonical conflict removes stale choice',async()=>{
  const requests=[],client=new CampaignClient({random:{getRandomValues:values=>values.fill(1)},fetcher:async(_url,options)=>{
    const input=JSON.parse(options.body);requests.push(input);
    if(!input.operation) return {ok:true,status:200,json:async()=>({status:200,view:surgeView(),gameId})};
    if(requests.length===2) throw Error('lost');
    return {ok:true,status:200,json:async()=>({status:200,view:{...activated(),revision:8},gameId})};
  }});
  assert.equal(await client.resume(),true);assert.equal(await client.command('BATTLE',{order:'ACTION_SURGE'}),false);
  const pending=structuredClone(client.pending);assert.equal(await client.command('BATTLE',{order:'DODGE'}),false);
  assert.equal(await client.retry(),true);assert.deepEqual(requests[2],pending);assert.equal(client.pending,null);
  assert.equal(client.view.runtime.resources[0].left,0);assert.equal(client.view.battle.surgeAction,true);
  let calls=0;const stale=new CampaignClient({fetcher:async()=>{calls++;return calls===2?{ok:false,status:409}:
    {ok:true,status:200,json:async()=>({status:200,view:calls===1?surgeView():{...activated(),revision:8},gameId})};}});
  assert.equal(await stale.resume(),true);assert.equal(await stale.command('BATTLE',{order:'ACTION_SURGE'}),false);
  assert.equal(stale.pending,null);assert.equal(stale.view.battle.surgeAction,true);assert.equal(calls,3);
});

test('additional action neither invents Magic nor removes a separately server-admitted normal Magic action',()=>{
  for(const grouped of [false,true]) {
    const view=activated(grouped),order=grouped?'CURE:p1':'CURE_SELF';
    rejected(view,{order});
    view.battle.legal.push(order);
    assert.equal(validateCampaignView(view),view);
    assert.deepEqual(commandFor(view,'BATTLE',{order},null,operation).input,{order});
    rejected(view,{order:grouped?'FIRE_BOLT:resident:opening':'CURE:p1'});
  }
});
test('unused additional action rejects eligibility spoofing even without an activation order',()=>{
  for(const modify of [view=>{view.growth=undefined;},view=>{view.sheet=null;},
    view=>{view.company.heroes[0].basis='WIZARD';},view=>{view.runtime.currentHp=0;},
    view=>{view.runtime.death.dead=true;},view=>{view.runtime.conditions=['INCAPACITATED'];},
    view=>{view.pending={seat:'p1',kind:'FREE',words:'A saved unresolved choice'};},
    view=>{view.battle.members[0].down=true;}]) {
    const view=activated(true);modify(view);invalid(view);
  }
  const view=activated(true);view.company.heroes.push({seat:'p2',character:'Friend',basis:'FIGHTER'});
  view.battle.members.push({id:'p2',name:'Friend',x:0,y:5,down:false});
  view.battle.next='p2';view.battle.acting='p2';invalid(view);
  delete view.battle.surgeAction;
  assert.equal(validateCampaignView(view),view);
  rejected(view,{order:'ACTION_SURGE'});
});
test('direct Action Surge dispatch rejects forged grants before storage or transport',async()=>{
  for(const modify of [view=>{view.growth=undefined;},view=>{view.runtime.currentHp=0;},
    view=>{view.runtime.resources[0].left=0;},view=>{view.battle.reaction=true;},
    view=>{view.pending={seat:'p1',kind:'FREE',words:'A saved choice'};}]) {
    let writes=0,requests=0;
    const client=new CampaignClient({storage:{getItem:()=>null,setItem:()=>{writes++;}},fetcher:async()=>{requests++;throw Error('Unexpected transport');}});
    const view=surgeView();modify(view);client.view=view;client.loaded=true;
    assert.equal(await client.command('BATTLE',{order:'ACTION_SURGE'}),false);
    assert.equal(requests,0);assert.equal(writes,0);assert.equal(client.pending,null);
  }
});
