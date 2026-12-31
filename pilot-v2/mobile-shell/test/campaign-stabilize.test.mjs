import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor,validateCampaignView,validateRecovery} from '../src/browser/campaign-client.mjs';
import {combatAnswer} from '../src/browser/campaign-check-display.mjs';
import {words} from '../src/browser/campaign-words.mjs';
import {surgeView,context,buttons,walk,operation,gameId} from './campaign-surge-fixture.mjs';

const order='HELP_STABILIZE:p2';
function view() {
  const current=surgeView(true);
  current.company.heroes.push({seat:'p2',character:'Ally $& {0}',basis:'WIZARD'});
  current.battle.members.push({id:'p2',name:'Ally $& {0}',x:0,y:5,down:true});
  Object.assign(current.battle,{canAct:true,legal:[order,'END_TURN']});
  return current;
}
function resolved(success=true) {
  const current=view();
  Object.assign(current.battle,{canAct:false,legal:['END_TURN'],dice:[success?10:9],
    stabilization:{target:'p2',dc:10,total:success?10:9,success}});
  if(success)current.battle.members[2].stable=true;
  return current;
}
const invalid=current=>assert.throws(()=>validateCampaignView(current),/INVALID_RESPONSE/);

test('stabilization command preserves only exact projected party target through recovery',()=>{
  const current=view();assert.equal(validateCampaignView(current),current);
  const command=commandFor(current,'BATTLE',{order},null,operation,gameId);
  assert.deepEqual(command.input,{order});assert.deepEqual(validateRecovery(command),command);
  for(const bad of ['HELP_STABILIZE','HELP_STABILIZE:','HELP_STABILIZE:npc','HELP_STABILIZE:p5','HELP_STABILIZE:resident:opening','HELP_STABILIZE:p2:extra']) {
    invalid({...current,battle:{...current.battle,legal:[bad]}});
    assert.throws(()=>validateRecovery({...command,input:{order:bad}}),/INVALID_RECOVERY/);
  }
  invalid({...current,battle:{...current.battle,legal:['HELP_STABILIZE:p4']}});
  const solo=surgeView();solo.battle.legal=[order];invalid(solo);
  for(const change of [{seat:'p2'},{phase:'HANDOFF'},{battle:{...current.battle,legal:['END_TURN']}},
    {battle:{...current.battle,reaction:true}},{battle:{...current.battle,ended:true}}]) {
    assert.throws(()=>commandFor({...current,...change},'BATTLE',{order},null,operation),/INVALID_COMMAND/);
  }
});

test('public stabilization result and true-only stable party member reject malformed projections',()=>{
  const prone=resolved();prone.battle.members[2].prone=true;
  const negative=resolved(false);negative.battle.stabilization.total=-3;
  for(const current of [surgeView(),view(),resolved(),resolved(false),prone,negative])assert.equal(validateCampaignView(current),current);
  for(const patch of [null,{},[],{target:'p4'},{target:'resident:opening'},{target:2},{dc:11},{dc:'10'},
    {total:null},{total:1.5},{total:Infinity},{total:Number.MAX_SAFE_INTEGER+1},{success:1},{hidden:'private'}]) {
    const current=resolved();current.battle.stabilization=patch&&typeof patch==='object'&&!Array.isArray(patch)
      ?{...current.battle.stabilization,...patch}:patch;
    if(patch&&Object.keys(patch).length===0)current.battle.stabilization={};
    invalid(current);
  }
  for(const patch of [{stable:false},{stable:null},{stable:true,down:false},{stable:true,id:'resident:opening',name:'Keeper'}]) {
    const current=view();Object.assign(current.battle.members[2],patch);invalid(current);
  }
});

for(const locale of ['RU','EN']) {
  test(locale+' exact target action explains uncertain check and no healing before explicit click',()=>{
    const current=view(),before=structuredClone(current),ctx=context(current,locale),t=words[locale];ctx.draw();
    const sheet=ctx.nodes.get('campaign-sheet'),actions=ctx.nodes.get('campaign-actions');
    const control=buttons(actions).find(node=>node.textContent.startsWith(t.HELP_STABILIZE));assert.ok(control);
    assert.ok(control.textContent.includes('Ally $& {0}'));assert.ok(control.textContent.includes(t.HELP_STABILIZECost));
    assert.equal(control.attributes['aria-describedby'],'HELP_STABILIZE-help');
    assert.ok(sheet.textContent.includes(t.HELP_STABILIZEHelp));
    assert.match(t.HELP_STABILIZEHelp,locale==='RU'?/Мудрости \(Медицина\).*10/:/DC 10 Wisdom \(Medicine\)/);
    assert.match(t.HELP_STABILIZEHelp,locale==='RU'?/без сознания/:/Unconscious/);
    assert.deepEqual(ctx.sent,[]);assert.deepEqual(current,before);
    control.onclick();assert.deepEqual(ctx.sent,[{verb:'BATTLE',input:{order}}]);assert.deepEqual(current,before);
    ctx.sent.length=0;current.battle.legal=['END_TURN'];control.onclick();assert.deepEqual(ctx.sent,[]);
    ctx.draw();assert.equal(sheet.textContent.includes(t.HELP_STABILIZEHelp),false);
  });
  test(locale+' confirmed success and failure remain distinct after reload and disappear with projection',()=>{
    for(const success of [true,false]) {
      const current=resolved(success),ctx=context(structuredClone(current),locale),t=words[locale];ctx.draw();
      const sheet=ctx.nodes.get('campaign-sheet'),status=walk(sheet).find(node=>node.id==='stabilization-result');assert.ok(status);
      assert.equal(status.attributes.role,'status');assert.ok(status.textContent.includes('Ally $& {0}'));
      assert.ok(status.textContent.includes(t[success?'stabilizationSuccess':'stabilizationFailure']));
      assert.ok(status.textContent.includes('10'));assert.ok(status.textContent.includes(String(current.battle.stabilization.total)));
      assert.equal(status.textContent.includes('p2'),false);assert.deepEqual(ctx.sent,[]);
      if(success)assert.ok(sheet.textContent.includes(t.stableUnconscious));
      delete ctx.client.view.battle.stabilization;ctx.draw();assert.equal(walk(sheet).some(node=>node.id==='stabilization-result'),false);
      ctx.client.view={phase:'HANDOFF',revision:8,seat:'p2'};ctx.draw();assert.equal(sheet.textContent.includes(t.stabilizationSuccess),false);
    }
  });
  test(locale+' no stabilization choice during another turn, reaction, ended battle or review',()=>{
    for(const patch of [{next:'p2',acting:'p2'},{next:'npc',acting:'resident:opening'},
      {reaction:true,legal:['ACCEPT','DECLINE']},{ended:true,outcome:'TRUCE'}]) {
      const current=view();Object.assign(current.battle,patch);const ctx=context(current,locale);ctx.draw();
      assert.equal(ctx.nodes.get('campaign-actions').textContent.includes(words[locale].HELP_STABILIZE),false);assert.deepEqual(ctx.sent,[]);
    }
    const ctx=context(view(),locale);ctx.state.review={seat:'p1',kind:'FREE',thread:null,words:'Help my ally'};ctx.state.reviewRevision=7;ctx.draw();
    assert.equal(ctx.nodes.get('campaign-actions').textContent.includes(words[locale].HELP_STABILIZE),false);assert.deepEqual(ctx.sent,[]);
  });
}

test('real client submits once and displays server result without predicting stabilization',async()=>{
  const sent=[],current=view(),after=resolved();after.revision=8;
  const client=new CampaignClient({fetcher:async(_url,request)=>{sent.push(JSON.parse(request.body));return {ok:true,status:200,json:async()=>({status:200,gameId,view:after})};}});
  Object.assign(client,{view:current,loaded:true,gameId});
  const ctx=context(current,'EN');ctx.client=client;ctx.send=(verb,input)=>client.command(verb,input);ctx.draw();
  const control=buttons(ctx.nodes.get('campaign-actions')).find(node=>node.textContent.startsWith(words.EN.HELP_STABILIZE));assert.ok(control);
  control.onclick();control.onclick();while(client.busy)await new Promise(resolve=>setImmediate(resolve));
  assert.equal(sent.length,1);assert.deepEqual(sent[0].input,{order});assert.deepEqual(client.view,after);
  ctx.draw();assert.ok(ctx.nodes.get('campaign-sheet').textContent.includes(words.EN.stabilizationSuccess));
  assert.equal(await client.command('BATTLE',{order}),false);assert.equal(sent.length,1);
});

const prompt={
  RU:'Потратить действие и попытаться стабилизировать союзника {0} в пределах 5 футов? Проверка Мудрости (Медицина), Сл 10. Действие расходуется при любом результате; хиты не восстанавливаются. Пока ничего не произошло.',
  EN:'Spend an action to try to stabilize {0} within 5 feet? Wisdom (Medicine) check, DC 10. The action is spent on either result; no Hit Points are restored. Nothing has happened yet.',
};
for(const [from,to] of [['RU','EN'],['EN','RU']])test(from+' to '+to+' translates only exact legal stabilization clarification without dispatch',()=>{
  const current=view(),name=current.battle.members[2].name,phrase=locale=>prompt[locale].replace('{0}',()=>name);
  current.answer={kind:'ASK',reply:phrase(from),development:''};const before=structuredClone(current),ctx=context(current,from);ctx.draw();ctx.state.locale=to;ctx.draw();
  assert.ok(ctx.nodes.get('campaign-sheet').textContent.includes(phrase(to)));assert.deepEqual(current,before);assert.deepEqual(ctx.sent,[]);
  for(const patch of [{kind:'SCENE'},{development:'quoted'},{reply:phrase(from)+'!'}]) {
    const answer={...current.answer,...patch};assert.deepEqual(combatAnswer({...current,answer},key=>words[to][key]),answer);
  }
  current.battle.legal=['END_TURN'];assert.deepEqual(combatAnswer(current,key=>words[to][key]),current.answer);
});

test('lost stabilization response reload reads committed revision and clears pending without repeating the action',async()=>{
  for(const success of [true,false]) {
    const current=view(),committed=resolved(success),values=new Map(),requests=[];committed.revision=current.revision+1;
    const storage={getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value)};
    const fetcher=async(_url,request)=>{
      const body=JSON.parse(request.body);requests.push(body);
      if(body.operation) {
        assert.equal(requests.filter(item=>item.operation).length,1,'a committed action must never be resent');
        throw Error('response lost after commit');
      }
      return {ok:true,status:200,json:async()=>({status:200,gameId,view:committed})};
    };
    const client=new CampaignClient({storage,fetcher});Object.assign(client,{view:current,loaded:true,gameId});
    assert.equal(await client.command('BATTLE',{order}),false);
    const pending=JSON.parse(values.get('p2campaignOperation'));
    assert.deepEqual(pending.input,{order});assert.equal(pending.expected,current.revision);
    assert.deepEqual(client.pending,pending);assert.equal(requests.length,1);
    const reloaded=new CampaignClient({storage,fetcher});assert.deepEqual(reloaded.pending,pending);
    assert.equal(requests.length,1,'constructing the reloaded client must not send');
    assert.equal(await reloaded.resume(),true);assert.deepEqual(requests[1],{});
    assert.equal(reloaded.pending,null);assert.equal(JSON.parse(values.get('p2campaignOperation')),null);
    assert.deepEqual(reloaded.view,committed);assert.equal(reloaded.view.battle.stabilization.success,success);
    assert.equal(await reloaded.command('BATTLE',{order}),false);
    assert.equal(await reloaded.retry(),true);assert.deepEqual(requests[2],{});
    assert.equal(requests.filter(body=>body.operation).length,1);
    assert.equal(reloaded.pending,null);assert.deepEqual(reloaded.view,committed);
  }
});

test('lost uncommitted stabilization response reload requires explicit retry with exactly the original operation bytes',async()=>{
  const current=view(),committed=resolved(),values=new Map(),wire=[];committed.revision=current.revision+1;
  const storage={getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value)};
  let lost=true;
  const fetcher=async(_url,request)=>{
    wire.push(request.body);const body=JSON.parse(request.body);
    if(body.operation&&lost) {lost=false;throw Error('request lost before commit');}
    if(body.operation) {
      assert.equal(request.body,wire[0]);
      return {ok:true,status:200,json:async()=>({status:200,gameId,view:committed})};
    }
    return {ok:true,status:200,json:async()=>({status:200,gameId,view:current})};
  };
  const client=new CampaignClient({storage,fetcher});Object.assign(client,{view:current,loaded:true,gameId});
  assert.equal(await client.command('BATTLE',{order}),false);
  const pending=JSON.parse(values.get('p2campaignOperation'));assert.deepEqual(client.pending,pending);
  assert.deepEqual(pending.input,{order});assert.equal(wire.length,1);
  const reloaded=new CampaignClient({storage,fetcher});assert.deepEqual(reloaded.pending,pending);
  assert.equal(wire.length,1,'constructing the reloaded client must not send');
  assert.equal(await reloaded.resume(),true);assert.deepEqual(JSON.parse(wire[1]),{});
  assert.deepEqual(reloaded.view,current);assert.deepEqual(reloaded.pending,pending);
  assert.deepEqual(JSON.parse(values.get('p2campaignOperation')),pending);
  assert.equal(await reloaded.command('BATTLE',{order}),false);assert.equal(wire.length,2);
  assert.equal(await reloaded.retry(),true);assert.equal(wire.length,3);assert.equal(wire[2],wire[0]);
  assert.equal(JSON.parse(wire[2]).operation,pending.operation);
  assert.equal(reloaded.pending,null);assert.equal(JSON.parse(values.get('p2campaignOperation')),null);
  assert.deepEqual(reloaded.view,committed);
});
