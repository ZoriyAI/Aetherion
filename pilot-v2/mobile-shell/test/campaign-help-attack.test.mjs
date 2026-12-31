import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor,validateCampaignView,validateRecovery} from '../src/browser/campaign-client.mjs';
import {combatAnswer} from '../src/browser/campaign-check-display.mjs';
import {words} from '../src/browser/campaign-words.mjs';
import {surgeView,context,buttons,walk,operation,gameId} from './campaign-surge-fixture.mjs';

const order='HELP_ATTACK:resident:opening';
function view() {
  const value=surgeView(true);
  value.company.heroes.push({seat:'p2',character:'Ally',basis:'FIGHTER'});
  value.battle.members.push({id:'p2',name:'Ally',x:0,y:5,down:false});
  Object.assign(value.battle,{canAct:true,legal:[order,'END_TURN']});
  return value;
}
const invalid=value=>assert.throws(()=>validateCampaignView(value),/INVALID_RESPONSE/);
const helped=()=>{const value=view();Object.assign(value.battle,{canAct:false,legal:['END_TURN'],attackHelp:[{helper:'p1',target:'resident:opening'}]});return value;};

test('Help attack accepts only an exact server legal targeted order and preserves recovery identity',()=>{
  const current=view();assert.equal(validateCampaignView(current),current);
  const command=commandFor(current,'BATTLE',{order},null,operation,gameId);
  assert.deepEqual(command.input,{order});assert.deepEqual(validateRecovery(command),command);
  for(const bad of ['HELP_ATTACK','HELP_ATTACK:','HELP_ATTACK:npc','HELP_ATTACK:resident:opening:extra','HELP_ATTACK:resident:foreign']) {
    invalid({...current,battle:{...current.battle,legal:[bad]}});
    assert.throws(()=>validateRecovery({...command,input:{order:bad}}),/INVALID_RECOVERY/);
  }
  const absent=view();absent.battle.legal=['END_TURN'];
  for(const current of [absent,{...view(),seat:'p2'},{...view(),phase:'HANDOFF'},
    {...view(),battle:{...view().battle,reaction:true}},{...view(),battle:{...view().battle,ended:true}}]) {
    assert.throws(()=>commandFor(current,'BATTLE',{order},null,operation),/INVALID_COMMAND/);
  }
  invalid({...view(),battle:{...view().battle,legal:['HELP_ATTACK:p4']}});
  const solo=surgeView();solo.battle.legal=[order];invalid(solo);
});

test('optional attackHelp accepts empty and exact public identities, multiple helpers and targets',()=>{
  const legacy=surgeView();assert.equal(validateCampaignView(legacy),legacy);
  for(const attackHelp of [[],[{helper:'p1',target:'resident:opening'}],
    [{helper:'p1',target:'resident:opening'},{helper:'p2',target:'resident:opening'}],
    [{helper:'p1',target:'resident:opening'},{helper:'p1',target:'p2'}]]) {
    const current=view();current.battle.attackHelp=attackHelp;assert.equal(validateCampaignView(current),current);
  }
  const ended=helped();Object.assign(ended.battle,{ended:true,outcome:'TRUCE'});assert.equal(validateCampaignView(ended),ended);
  const reaction=helped();Object.assign(reaction.battle,{reaction:true,legal:['ACCEPT','DECLINE']});assert.equal(validateCampaignView(reaction),reaction);
});

test('attackHelp rejects malformed, hidden, self, unknown and duplicated identity pairs',()=>{
  const pair={helper:'p1',target:'resident:opening'};
  for(const attackHelp of [null,undefined,{},'p1',[null],[[]],[{}],[pair,pair],
    [{...pair,helper:'p4'}],[{...pair,target:'resident:third'}],[{...pair,helper:'npc'}],
    [{...pair,helper:1}],[{...pair,target:1}],[{...pair,target:'p1'}],
    [{helper:'p1'}],[{target:'resident:opening'}],[{...pair,advantage:true}],[{...pair,hidden:'secret'}]]) {
    const current=view();current.battle.attackHelp=attackHelp;invalid(current);
  }
  const solo=surgeView();solo.battle.attackHelp=[pair];invalid(solo);
});

for(const locale of ['RU','EN']) {
  test(locale+' Help button explains action, target, range and duration before explicit consent',()=>{
    const current=view(),before=structuredClone(current),ctx=context(current,locale),t=words[locale];ctx.draw();
    const root=ctx.nodes.get('campaign-sheet'),actions=ctx.nodes.get('campaign-actions');
    const control=buttons(actions).find(node=>node.textContent.startsWith(t.HELP_ATTACK));assert.ok(control);
    assert.equal(t.HELP_ATTACK,locale==='RU'?'Помочь атаковать':'Help an attack');
    assert.ok(control.textContent.includes('Keeper'));assert.ok(control.textContent.includes(t.HELP_ATTACKCost));
    assert.equal(control.attributes['aria-describedby'],'HELP_ATTACK-help');
    assert.ok(root.textContent.includes(t.HELP_ATTACKHelp));
    assert.match(t.HELP_ATTACKHelp,locale==='RU'?/5 фут/ : /5 feet/);
    assert.match(t.HELP_ATTACKHelp,locale==='RU'?/следующей атаки одного из.*союзников/ : /next attack roll by one of your allies/);
    assert.match(t.HELP_ATTACKHelp,locale==='RU'?/до начала.*следующего хода/ : /before the start of your next turn/);
    assert.deepEqual(ctx.sent,[]);assert.deepEqual(current,before);
    control.onclick();assert.deepEqual(ctx.sent,[{verb:'BATTLE',input:{order}}]);assert.deepEqual(current,before);
    ctx.sent.length=0;
    // A detached control cannot execute after the server withdraws its legal choice.
    current.battle.legal=['END_TURN'];control.onclick();assert.deepEqual(ctx.sent,[]);
    ctx.draw();assert.equal(actions.textContent.includes(t.HELP_ATTACK),false);assert.equal(root.textContent.includes(t.HELP_ATTACKHelp),false);
  });
  test(locale+' projected help shows identities and one attack expiry even after action spent, reaction and reload',()=>{
    const current=helped(),ctx=context(current,locale),t=words[locale];ctx.draw();
    const root=ctx.nodes.get('campaign-sheet'),actions=ctx.nodes.get('campaign-actions');
    const status=walk(root).find(node=>node.attributes.role==='status'&&node.textContent.includes(t.attackHelp));assert.ok(status);
    for(const expected of [t.attackHelp,t.attackHelpHelper,t.target,'Hero','Keeper',t.attackHelpUntil]) assert.ok(status.textContent.includes(expected),expected);
    for(const id of ['p1','resident:opening']) assert.equal(status.textContent.includes(id),false);
    assert.equal(actions.textContent.includes(t.HELP_ATTACK),false);assert.deepEqual(ctx.sent,[]);
    for(const patch of [{next:'p2',acting:'p2'},{next:'p1',acting:'p1',reaction:true,legal:['ACCEPT','DECLINE']}]) {
      ctx.client.view={...current,battle:{...current.battle,...patch}};ctx.draw();assert.ok(root.textContent.includes(t.attackHelpUntil));
      assert.equal(actions.textContent.includes(t.HELP_ATTACK),false);
    }
    const reload=context(structuredClone(current),locale);reload.draw();assert.ok(reload.nodes.get('campaign-sheet').textContent.includes(t.attackHelpUntil));assert.deepEqual(reload.sent,[]);
    ctx.client.view={...current,battle:{...current.battle,attackHelp:[]}};ctx.draw();assert.equal(root.textContent.includes(t.attackHelpUntil),false);
    ctx.client.view={phase:'HANDOFF',revision:8,seat:'p2'};ctx.draw();assert.equal(root.textContent.includes(t.attackHelp),false);
  });
  test(locale+' help controls stay absent for other turns, reaction, review and legacy solo',()=>{
    for(const patch of [{battle:{...view().battle,next:'p2',acting:'p2'}},{battle:{...view().battle,next:'npc',acting:'resident:opening'}},
      {battle:{...view().battle,reaction:true,legal:['ACCEPT','DECLINE']}},{battle:{...view().battle,ended:true,outcome:'TRUCE'}}]) {
      const ctx=context({...view(),...patch},locale);ctx.draw();
      assert.equal(ctx.nodes.get('campaign-actions').textContent.includes(words[locale].HELP_ATTACK),false);
      assert.equal(ctx.nodes.get('campaign-sheet').textContent.includes(words[locale].HELP_ATTACKHelp),false);
    }
    const review=context(view(),locale);review.state.review={seat:'p1',kind:'FREE',thread:null,words:'I distract the enemy'};review.state.reviewRevision=review.client.view.revision;review.draw();assert.equal(review.nodes.get('campaign-actions').textContent.includes(words[locale].HELP_ATTACK),false);
    const solo=context(surgeView(),locale);solo.draw();assert.equal(solo.nodes.get('campaign-actions').textContent.includes(words[locale].HELP_ATTACK),false);
    assert.deepEqual(review.sent,[]);assert.deepEqual(solo.sent,[]);
  });
}

test('actual CampaignClient sends Help only on click and reads resulting server attackHelp without predicting advantage',async()=>{
  const sent=[],current=view(),after=helped();after.revision=8;
  const client=new CampaignClient({fetcher:async(_url,request)=>{sent.push(JSON.parse(request.body));return {ok:true,status:200,json:async()=>({status:200,gameId,view:after})};}});
  Object.assign(client,{view:current,loaded:true,gameId});
  const ctx=context(current,'EN');ctx.client=client;ctx.send=(verb,input)=>client.command(verb,input);ctx.draw();assert.deepEqual(sent,[]);
  const control=buttons(ctx.nodes.get('campaign-actions')).find(node=>node.textContent.startsWith(words.EN.HELP_ATTACK));assert.ok(control);
  control.onclick();while(client.busy)await new Promise(resolve=>setImmediate(resolve));
  assert.equal(sent.length,1);assert.equal(sent[0].verb,'BATTLE');assert.deepEqual(sent[0].input,{order});
  assert.deepEqual(client.view.battle.attackHelp,after.battle.attackHelp);ctx.draw();
  assert.ok(ctx.nodes.get('campaign-sheet').textContent.includes(words.EN.attackHelpUntil));
  assert.equal(ctx.nodes.get('campaign-actions').textContent.includes(words.EN.HELP_ATTACK),false);
  assert.equal(await client.command('BATTLE',{order}),false);assert.equal(sent.length,1);
});

const prompt={
  RU:'Потратить действие и отвлечь противника {0} в пределах 5 футов? Первый союзник, атакующий этого противника до начала вашего следующего хода, получит преимущество на этот бросок атаки. Пока ничего не произошло.',
  EN:'Spend an action to distract {0} within 5 feet? The first ally to attack that enemy before the start of your next turn has Advantage on that attack roll. Nothing has happened yet.',
};
for(const [from,to] of [['RU','EN'],['EN','RU']]) test(from+' to '+to+' only exact legal Help clarification changes locale without sending consent',()=>{
  const current=view(),name='Ника $& {0}. Н.';current.world.person=current.battle.members[1].name=name;
  const phrase=locale=>prompt[locale].replace('{0}',()=>name);
  current.answer={kind:'ASK',reply:phrase(from),development:''};
  const before=structuredClone(current),ctx=context(current,from);ctx.draw();ctx.state.locale=to;ctx.draw();
  assert.ok(ctx.nodes.get('campaign-sheet').textContent.includes(phrase(to)));assert.deepEqual(current,before);assert.deepEqual(ctx.sent,[]);
  for(const patch of [{kind:'SCENE'},{development:'quotation'},{reply:phrase(from)+'!'}]) {
    const answer={...current.answer,...patch};assert.deepEqual(combatAnswer({...current,answer},key=>words[to][key]),answer);
  }
  current.battle.legal=['END_TURN'];assert.deepEqual(combatAnswer(current,key=>words[to][key]),current.answer);
});
