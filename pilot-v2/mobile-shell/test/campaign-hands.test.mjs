import {combatAnswer} from '../src/browser/campaign-check-display.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor,validateCampaignView,validateRecovery} from '../src/browser/campaign-client.mjs';
import {words} from '../src/browser/campaign-words.mjs';
import {surgeView,context,walk,operation,gameId} from './campaign-surge-fixture.mjs';
function handsView(combat=false) {
  const view=surgeView(combat);view.company.heroes[0].basis='PALADIN';
  view.company.heroes.push({seat:'p2',character:'Companion',basis:'ROGUE'});
  view.runtime.resources=[{pool:'LAY_ON_HANDS',left:10,maximum:10}];
  if(!combat) view.battle=null;else view.battle.legal=['END_TURN'];
  view.layOnHands={left:10,maximum:10,inCombat:combat,targets:[{id:'p1',name:'Hero'},{id:'p2',name:'Companion'},{id:'resident:opening',name:'Keeper'}]};return view;
}
const valid={target:'p2',points:3,cleanse:false};
const command=(view,input=valid)=>commandFor(view,'LAY_ON_HANDS',input,null,operation,gameId);
const rejected=(view,input)=>assert.throws(()=>command(view,input),/INVALID_COMMAND/);
const invalid=view=>assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
for(const combat of [false,true]) test((combat?'combat':'peace')+' hands requires exact selected target, integer allocation and positive total payment',()=>{
  const view=handsView(combat);assert.equal(validateCampaignView(view),view);
  for(const target of ['p1','p2','resident:opening']) for(const [points,cleanse] of [[1,false],[0,true],[5,true],[10,false]]) {
    const input={target,points,cleanse},pending=command(view,input);assert.deepEqual(pending.input,input);assert.equal(validateRecovery(pending),pending);
  }
  for(const input of [{},{...valid,target:'npc'},{...valid,target:'p3'},{...valid,target:'Keeper'},
    {...valid,target:'resident:second'},{...valid,points:0},{...valid,points:-1},{...valid,points:1.5},
    {...valid,points:'3'},{...valid,points:null},{...valid,points:11},{...valid,points:6,cleanse:true},
    {...valid,cleanse:undefined},{...valid,cleanse:null},{...valid,cleanse:1},{...valid,healed:3},{...valid,resource:'LAY_ON_HANDS'}]) rejected(view,input);
  for(const input of [{...valid,points:0},{...valid,target:'npc'},{...valid,cleanse:null},{...valid,maximum:10}]) {
    assert.throws(()=>validateRecovery({...command(view),input}),/INVALID_RECOVERY/);
  }
});
test('hands strictly validates projected pool, offer and public target identities without hidden fields',()=>{
  for(const patch of [{left:-1},{left:11},{left:0.5},{left:'5'},{maximum:15},{maximum:5},{inCombat:'false'},
    {inCombat:true},{targets:[]},{targets:null},{targets:[{id:'p2',name:'Wrong'}]},
    {targets:[{id:'p2',name:'Companion',hp:3}]},{targets:[{id:'p3',name:'Unknown'}]},
    {targets:[{id:'p1',name:'Hero'},{id:'p1',name:'Hero'}]},{hidden:true}]) {const view=handsView();Object.assign(view.layOnHands,patch);invalid(view);}
  for(const patch of [{maximum:15},{left:11},{left:-1},{left:0.5},{hidden:true}]) {const view=handsView();Object.assign(view.runtime.resources[0],patch);invalid(view);}
  const duplicate=handsView();duplicate.runtime.resources.push({...duplicate.runtime.resources[0]});invalid(duplicate);
  const old=handsView();delete old.layOnHands;old.runtime.resources=[];assert.equal(validateCampaignView(old),old);rejected(old,valid);
  for(const maximum of [5,10]) {const view=handsView();view.layOnHands.maximum=view.runtime.resources[0].maximum=maximum;
    view.layOnHands.left=view.runtime.resources[0].left=0;assert.equal(validateCampaignView(view),view);rejected(view,valid);}
});
test('hands rejects another decision, wrong owner, incapacitation and nonordinary combat turns',()=>{
  for(const modify of [v=>{v.company.heroes[0].basis='FIGHTER';},v=>{v.sheet=null;},v=>{v.runtime.currentHp=0;},
    v=>{v.runtime.death.dead=true;},v=>{v.runtime.conditions=['UNCONSCIOUS'];},v=>{v.runtime.conditions=['STUNNED'];},
    v=>{v.pending={seat:'p1',kind:'FREE',words:'Waiting'};},v=>{v.plan={};},v=>{v.activity={kind:'SHORT'};},
    v=>{v.rest={canSpend:false,healed:0};},v=>{v.battle.next='p2';},v=>{v.battle.reaction=true;},
    v=>{v.battle.sneak={};},v=>{v.battle.legal=['DEATH_SAVE','END_TURN'];},v=>{v.battle.legal=['CONCENTRATION_SAVE','END_TURN'];}]) {
    const view=handsView(true);modify(view);invalid(view);rejected(view,valid);
  }
  for(const key of ['layOnHands','handsResult']) invalid({phase:'HANDOFF',revision:7,seat:'p1',[key]:handsView().layOnHands});
});
test('handsResult validates public actual healing and total expenditure and permits CONTINUE',()=>{
  for(const result of [{target:'Companion',healed:0,spent:3,cleansed:false},{target:'Keeper',healed:3,spent:8,cleansed:true},
    {target:'Hero',healed:0,spent:5,cleansed:true}]) {
    const view=handsView();view.handsResult=result;assert.equal(validateCampaignView(view),view);
    assert.equal(commandFor(view,'CONTINUE',{},null,operation).verb,'CONTINUE');
    for(const patch of [{target:'p2'},{target:''},{healed:-1},{healed:11},{healed:0.5},{spent:0},{spent:11},
      {spent:3,healed:0,cleansed:true},{cleansed:null},{hp:4}]) invalid({...view,handsResult:{...result,...patch}});
  }
});
for(const locale of ['RU','EN']) for(const combat of [false,true]) test(locale+' '+(combat?'combat':'peace')+' hands DOM explicitly chooses, cancels, explains costs and clears at handoff',()=>{
  const ctx=context(handsView(combat),locale),t=words[locale];ctx.draw();
  const root=ctx.nodes.get('campaign-sheet'),node=id=>walk(root).find(n=>n.id===id);
  assert.ok(root.textContent.includes(t.handsHelp));assert.ok(root.textContent.includes(t[combat?'handsBattleCost':'handsQuietCost']));
  assert.equal(node('hands-submit'),undefined);assert.deepEqual(ctx.sent,[]);node('hands-open').onclick();
  const target=node('hands-target'),points=node('hands-points'),cleanse=node('hands-cleanse'),submit=node('hands-submit');
  assert.equal(target.value,'');assert.equal(points.value,'');assert.equal(submit.disabled,true);
  target.value='p2';target.onchange();assert.equal(submit.disabled,true);points.value='0';points.oninput();assert.equal(submit.disabled,true);
  cleanse.checked=true;cleanse.onchange();assert.equal(submit.disabled,false);points.value='6';points.oninput();assert.equal(submit.disabled,true);
  points.value='3';points.oninput();node('hands-form').onsubmit({preventDefault(){}});
  assert.deepEqual(ctx.sent,[{verb:'LAY_ON_HANDS',input:{target:'p2',points:3,cleanse:true}}]);
  assert.equal(submit.attributes['aria-describedby'],'hands-stock hands-cost hands-timing hands-help');
  assert.equal(walk(target).some(n=>n.textContent==='p2'),false);ctx.draw();node('hands-cancel').onclick();
  assert.equal(node('hands-submit'),undefined);assert.equal(ctx.sent.length,1);ctx.state.locale=locale==='RU'?'EN':'RU';ctx.draw();assert.equal(ctx.sent.length,1);
  ctx.client.view={phase:'HANDOFF',revision:8,seat:'p2'};ctx.draw();assert.equal(node('hands-controls'),undefined);assert.equal(root.textContent.includes(t.LAY_ON_HANDS),false);
});
test('same-name hands choices distinguish localized role and ordinal without technical IDs',()=>{
  const view=handsView();view.company.heroes[0].character=view.company.heroes[1].character='Keeper';view.layOnHands.targets.forEach(t=>{t.name='Keeper';});
  for(const locale of ['RU','EN']) {const ctx=context(view,locale);ctx.draw();walk(ctx.nodes.get('campaign-sheet')).find(n=>n.id==='hands-open').onclick();
    const target=walk(ctx.nodes.get('campaign-sheet')).find(n=>n.id==='hands-target'),options=target.children.map(n=>n.textContent);
    assert.equal(new Set(options).size,options.length);assert.ok(options[1].includes(words[locale].handsHero));assert.ok(options[3].includes(words[locale].handsResident));
    assert.ok(!options.some(text=>/resident:|p[1-4]/.test(text)));
  }
});
test('saved hands request preserves exact identity on canonical reload; stale, missing target, low stock and handoff clear it',async()=>{
  const pending=command(handsView());
  for(const state of ['same','withdrawn','committed','handoff','targetGone','stockChanged']) {
    const view=state==='handoff'?{phase:'HANDOFF',revision:8,seat:'p2'}:handsView();
    if(state==='withdrawn') delete view.layOnHands;if(state==='committed') view.revision=8;
    if(state==='targetGone') view.layOnHands.targets=view.layOnHands.targets.filter(t=>t.id!=='p2');
    if(state==='stockChanged') view.runtime.resources[0].left=view.layOnHands.left=2;
    const requests=[],client=new CampaignClient({storage:{getItem:()=>JSON.stringify(pending),setItem(){}},fetcher:async(_url,options)=>{
      requests.push(JSON.parse(options.body));return {ok:true,status:200,json:async()=>({status:200,view,gameId})};}});
    assert.equal(await client.resume(),true);assert.deepEqual(requests,[{}]);assert.deepEqual(client.pending,state==='same'?pending:null);
  }
});
test('lost hands reply retries identical operation; pending guard prevents fresh spending',async()=>{
  const requests=[],client=new CampaignClient({random:{getRandomValues:v=>v.fill(1)},fetcher:async(_url,options)=>{
    const input=JSON.parse(options.body);requests.push(input);if(requests.length===2) throw Error('lost');
    const view=handsView();if(input.operation) {view.revision=8;view.runtime.resources[0].left=view.layOnHands.left=7;
      view.handsResult={target:'Companion',healed:2,spent:3,cleansed:false};}
    return {ok:true,status:200,json:async()=>({status:200,view,gameId})};
  }});
  assert.equal(await client.resume(),true);assert.equal(await client.command('LAY_ON_HANDS',valid),false);const pending=structuredClone(client.pending);
  assert.equal(await client.command('LAY_ON_HANDS',{...valid,target:'p1'}),false);assert.equal(await client.retry(),true);
  assert.deepEqual(requests[2],pending);assert.equal(client.pending,null);assert.equal(client.view.runtime.resources[0].left,7);
});
test('409 hands rejection removes stale operation and rereads canonical state without sending another action',async()=>{
  const requests=[],client=new CampaignClient({fetcher:async(_url,options)=>{
    const input=JSON.parse(options.body);requests.push(input);
    if(requests.length===2) return {ok:false,status:409};
    const view=handsView();if(requests.length===3) {view.revision=8;delete view.layOnHands;}
    return {ok:true,status:200,json:async()=>({status:200,view,gameId})};
  }});
  assert.equal(await client.resume(),true);assert.equal(await client.command('LAY_ON_HANDS',valid),false);
  assert.equal(client.pending,null);assert.equal(client.view.revision,8);assert.deepEqual(requests[2],{});assert.equal(requests.length,3);
});
test('malformed restored hands requests cannot reach transport, and direct ineligible inputs cannot reach storage',async()=>{
  for(const patch of [{points:'3'},{cleanse:null},{target:'npc'},{points:0},{healed:4}]) {
    const pending=command(handsView());pending.input={...pending.input,...patch};
    const client=new CampaignClient({storage:{getItem:()=>JSON.stringify(pending)}});
    assert.equal(client.pending,null);assert.equal(client.storageFault,true);
  }
  for(const modify of [v=>{delete v.layOnHands;},v=>{v.layOnHands.left=2;v.runtime.resources[0].left=2;},
    v=>{v.runtime.currentHp=0;},v=>{v.battle.next='p2';}]) {
    let writes=0,requests=0;const client=new CampaignClient({storage:{getItem:()=>null,setItem(){writes++;}},fetcher:async()=>{requests++;throw Error('Unexpected');}});
    client.loaded=true;client.view=handsView(true);modify(client.view);
    assert.equal(await client.command('LAY_ON_HANDS',valid),false);assert.equal(writes,0);assert.equal(requests,0);
  }
});
test('result renders localized exact outcome with no command, then disappears with server projection',()=>{
  for(const locale of ['RU','EN']) {const view=handsView();view.handsResult={target:'Companion',healed:2,spent:8,cleansed:true};
    const ctx=context(view,locale);ctx.draw();const root=ctx.nodes.get('campaign-sheet'),result=()=>walk(root).find(n=>n.id==='hands-result');
    assert.equal(result().attributes.role,'status');assert.ok(result().textContent.includes('Companion'));assert.ok(result().textContent.includes(words[locale].handsCleansed));
    assert.ok(result().textContent.includes('2'));assert.ok(result().textContent.includes('8'));assert.deepEqual(ctx.sent,[]);
    ctx.client.view={...view,revision:8};delete ctx.client.view.handsResult;ctx.draw();assert.equal(result(),undefined);assert.deepEqual(ctx.sent,[]);
  }
});

test('exact saved RU or EN hands clarification switches display language only for current paladin ASK without a pending choice',()=>{
  for(const saved of ['RU','EN']) for(const locale of ['RU','EN']) {
    const view=handsView();view.answer={kind:'ASK',reply:words[saved].handsClarify,development:''};
    const before=structuredClone(view),t=key=>words[locale][key];
    assert.equal(combatAnswer(view,t).reply,words[locale].handsClarify);assert.deepEqual(view,before);
    for(const patch of [{pending:{kind:'FREE'}},{phase:'DRAFT'},
      {company:{...view.company,heroes:[{seat:'p1',basis:'FIGHTER'}]}},{seat:'p2'}]) {
      assert.equal(combatAnswer({...view,...patch},t),view.answer);
    }
    for(const patch of [{kind:'ANSWER'},{kind:'SCENE'},{development:'Keeper'},
      {reply:'«'+view.answer.reply+'»'},{reply:'Keeper: '+view.answer.reply},{reply:view.answer.reply+' '},
      {reply:view.answer.reply+' My name is Mira.'}]) {
      const answer={...view.answer,...patch};assert.equal(combatAnswer({...view,answer},t),answer);
    }
    const ctx=context(view,locale);ctx.draw();const root=ctx.nodes.get('campaign-sheet');
    assert.ok(root.textContent.includes(words[locale].handsClarify));assert.deepEqual(ctx.sent,[]);
    ctx.state.locale=locale==='RU'?'EN':'RU';ctx.draw();assert.ok(root.textContent.includes(words[ctx.state.locale].handsClarify));assert.deepEqual(ctx.sent,[]);
  }
});
