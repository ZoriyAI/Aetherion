import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor,validateCampaignView,validateRecovery} from '../src/browser/campaign-client.mjs';
import {combatAnswer} from '../src/browser/campaign-check-display.mjs';
import {words} from '../src/browser/campaign-words.mjs';
import {surgeView,context,walk,buttons,operation,gameId} from './campaign-surge-fixture.mjs';
const rogue=['CUNNING_DASH','CUNNING_DISENGAGE'];
const monk=['PATIENT_DEFENSE','PATIENT_DEFENSE_FOCUS','STEP_OF_WIND','STEP_OF_WIND_FOCUS'];
function fixture(basis='MONK',grouped=false) {
  const view=surgeView(grouped);view.company.heroes[0].basis=basis;
  Object.assign(view.growth,{die:8,fixedGain:7,gain:7});
  view.runtime.resources=[...(basis==='MONK'?[{pool:'FOCUS',left:2,maximum:2}]:[]),{pool:'BONUS_ACTION',left:1,maximum:1}];
  Object.assign(view.battle,{canAct:true,movementLeft:40,legal:[...(basis==='MONK'?monk:rogue),'DASH','END_TURN']});
  return view;
}
const invalid=view=>assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
const rejected=(view,input)=>assert.throws(()=>commandFor(view,'BATTLE',input,null,operation),/INVALID_COMMAND/);
for(const grouped of [false,true]) for(const basis of ['MONK','ROGUE']) {
  test(basis+' '+grouped+' bonus mobility accepts only exact standalone orders and recovery shapes',()=>{
    const view=fixture(basis,grouped);assert.equal(validateCampaignView(view),view);
    for(const order of basis==='MONK'?monk:rogue) {
      const cmd=commandFor(view,'BATTLE',{order},null,operation,gameId);assert.equal(validateRecovery(cmd),cmd);
      for(const input of [{order:order+':p1'},{order:order+':resident:opening'},{order,use:true},{order,focus:1}]) {
        rejected(view,input);assert.throws(()=>validateRecovery({...cmd,input}),/INVALID_RECOVERY/);
      }
      invalid({...view,battle:{...view.battle,legal:[order+':p1','END_TURN']}});
      view.battle.canAct=false;assert.equal(validateCampaignView(view),view);
    }
    const noGrant=fixture(basis,grouped);noGrant.battle.legal=['END_TURN'];
    for(const order of basis==='MONK'?monk:rogue) rejected(noGrant,{order});
    invalid({...view,battle:{...view.battle,legal:['CUNNING_HIDE','END_TURN']}});
  });
  test(basis+' '+grouped+' rejects forged eligibility and unavailable Bonus Action',()=>{
    for(const modify of [v=>{v.growth=undefined;},v=>{v.sheet=null;},v=>{v.company.heroes[0].basis='FIGHTER';},
      v=>{v.runtime.currentHp=0;},v=>{v.runtime.death.dead=true;},v=>{v.runtime.conditions=['INCAPACITATED'];},
      v=>{v.pending={seat:'p1',kind:'FREE',words:'Deciding'};},v=>{v.plan={};},v=>{v.activity={kind:'SHORT'};},
      v=>{v.battle.reaction=true;},v=>{v.battle.ended=true;v.battle.outcome='TRUCE';},v=>{v.battle.next='npc';},
      v=>{v.battle.legal=v.battle.legal.filter(key=>key!=='END_TURN');},
      v=>{v.battle.legal.push('DEATH_SAVE');},v=>{v.runtime.resources.find(pool=>pool.pool==='BONUS_ACTION').left=0;}]) {
      const view=fixture(basis,grouped);modify(view);invalid(view);rejected(view,{order:basis==='MONK'?monk[0]:rogue[0]});
    }
    if(grouped) {const view=fixture(basis,true);view.battle.members[0].down=true;invalid(view);rejected(view,{order:basis==='MONK'?monk[0]:rogue[0]});}
  });
}
test('Focus stock is exact unique level-derived Monk stock and free options survive zero',()=>{
  for(const left of [0,1,2]) {const view=fixture();view.battle=null;view.runtime.resources[0].left=left;assert.equal(validateCampaignView(view),view);}
  for(const patch of [{left:-1},{left:3},{left:0.5},{left:'1'},{maximum:0},{maximum:3},{hidden:true}]) {
    const view=fixture();Object.assign(view.runtime.resources[0],patch);invalid(view);
  }
  const duplicate=fixture();duplicate.runtime.resources.push({...duplicate.runtime.resources[0]});invalid(duplicate);
  for(const resources of [[],[{pool:'FOCUS',left:0,maximum:2}]]) {
    const view=fixture();view.runtime.resources=[...resources,{pool:'BONUS_ACTION',left:1,maximum:1}];invalid(view);
    for(const order of ['PATIENT_DEFENSE_FOCUS','STEP_OF_WIND_FOCUS']) rejected(view,{order});
    view.battle.legal=['PATIENT_DEFENSE','STEP_OF_WIND','END_TURN'];assert.equal(validateCampaignView(view),view);
    for(const order of ['PATIENT_DEFENSE','STEP_OF_WIND']) assert.equal(commandFor(view,'BATTLE',{order},null,operation).input.order,order);
  }
});
for(const grouped of [false,true]) test('true-only movement effects require ordinary current turn and explicit movement '+grouped,()=>{
  for(const key of ['jumpDoubled','disengaged']) {
    const view=fixture('MONK',grouped);view.battle.legal=['END_TURN'];view.battle[key]=true;
    if(key==='jumpDoubled') {view.battle.disengaged=true;view.runtime.resources[0].left=1;view.runtime.resources[1].left=0;}
    assert.equal(validateCampaignView(view),view);
    for(const value of [false,null,undefined,1,'true',{},[]]) invalid({...view,battle:{...view.battle,[key]:value}});
    for(const modify of [v=>{delete v.battle.movementLeft;},v=>{v.battle.reaction=true;},
      v=>{v.battle.ended=true;v.battle.outcome='TRUCE';},v=>{v.battle.legal=['DEATH_SAVE'];},
      v=>{v.pending={seat:'p1',kind:'FREE',words:'Wait'};}]) {const changed=structuredClone(view);modify(changed);invalid(changed);}
    view.battle.next='npc';if(grouped)view.battle.acting='resident:opening';invalid(view);
  }
});
for(const locale of ['RU','EN']) for(const grouped of [false,true]) for(const basis of ['MONK','ROGUE']) {
  test(locale+' '+grouped+' '+basis+' controls show localized Bonus Action costs and effects with exact clicks',()=>{
    const view=fixture(basis,grouped),ctx=context(view,locale),t=words[locale],before=structuredClone(view);ctx.draw();
    const root=ctx.nodes.get('campaign-sheet'),actions=ctx.nodes.get('campaign-actions');
    for(const order of basis==='MONK'?monk:rogue) {
      const control=buttons(actions).find(node=>node.textContent.startsWith(t[order]));assert.ok(control,order);
      assert.equal(control.className,'target-order');
      assert.ok(control.textContent.includes(t[order+'Cost']));assert.ok(root.textContent.includes(t[order+'Help']));
      const nodes=walk(root),title=nodes.find(node=>node.id===order+'-title');
      assert.equal(title.tagName,'h4');assert.equal(title.textContent,t[order]);
      assert.ok(nodes.indexOf(title)<nodes.findIndex(node=>node.id===order+'-cost'));
      assert.ok(nodes.findIndex(node=>node.id===order+'-cost')<nodes.findIndex(node=>node.id===order+'-help'));
      assert.equal(control.attributes['aria-describedby'],order+'-cost '+order+'-help');
      control.onclick();assert.deepEqual(ctx.sent.pop(),{verb:'BATTLE',input:{order}});
      assert.ok(locale==='RU'?!/[A-Za-z_]/.test(t[order]+t[order+'Help']+t[order+'Cost']):!/[А-Яа-яЁё]/.test(t[order]+t[order+'Help']+t[order+'Cost']));
    }
    assert.deepEqual(view,before);assert.deepEqual(ctx.sent,[]);
    if(basis==='MONK') {const stock=walk(root).find(n=>n.id==='focus-stock');assert.ok(stock.textContent.includes(t.FOCUS));assert.ok(stock.textContent.includes('2 / 2'));}
    view.battle.legal=['END_TURN'];view.battle.disengaged=true;
    view.runtime.resources.find(pool=>pool.pool==='BONUS_ACTION').left=0;
    if(basis==='MONK') {view.battle.jumpDoubled=true;view.runtime.resources[0].left=1;}
    assert.equal(validateCampaignView(view),view);ctx.draw();
    if(basis==='ROGUE') assert.equal(walk(root).some(n=>n.id==='battle-jumpDoubled'),false);
    for(const key of basis==='MONK'?['jumpDoubled','disengaged']:['disengaged']) {const node=walk(root).find(n=>n.id==='battle-'+key);assert.equal(node.textContent,t[key]);assert.equal(node.attributes.role,'status');}
    ctx.client.view={phase:'HANDOFF',revision:8,seat:'p1'};ctx.draw();
    for(const key of [...monk,...rogue,'FOCUS','jumpDoubled','disengaged']) assert.equal(root.textContent.includes(t[key]),false);
    assert.equal(buttons(actions).length,1);
  });
}
test('saved bonus order preserves operation after reload and clears when committed or withdrawn',async()=>{
  for(const order of [...monk,...rogue]) for(const mode of ['same','withdrawn','committed']) {
    const view=fixture(rogue.includes(order)?'ROGUE':'MONK');
    const pending={operation,expected:view.revision,seat:'p1',verb:'BATTLE',input:{order},gameId};
    if(mode==='withdrawn')view.battle.legal=['END_TURN'];if(mode==='committed')view.revision++;
    const requests=[],client=new CampaignClient({storage:{getItem:()=>JSON.stringify(pending),setItem:()=>{}},
      fetcher:async(_url,options)=>{requests.push(JSON.parse(options.body));return {ok:true,status:200,json:async()=>({status:200,view,gameId})};}});
    assert.equal(await client.resume(),true);assert.deepEqual(requests,[{}]);assert.deepEqual(client.pending,mode==='same'?pending:null);
  }
});

for(const grouped of [false,true]) test('exact new service prompts change language without changing the saved decision '+grouped,()=>{
  for(const order of [...monk,...rogue]) for(const [from,to] of [['RU','EN'],['EN','RU']]) {
    const view=fixture(rogue.includes(order)?'ROGUE':'MONK',grouped),key=(grouped?'selfAsk':'duelAsk')+order;
    view.answer={kind:'ASK',reply:words[from][key],development:''};const before=structuredClone(view);
    assert.equal(combatAnswer(view,k=>words[to][k]).reply,words[to][key]);assert.deepEqual(view,before);
    for(const patch of [{kind:'SCENE'},{development:'Narrative'},{reply:'«'+view.answer.reply+'»'}]) {
      const changed={...view,answer:{...view.answer,...patch}};assert.deepEqual(combatAnswer(changed,k=>words[to][k]),changed.answer);
    }
  }
});
test('lost paid mobility response retries identical operation and withdrawn forged command never transports',async()=>{
  const requests=[],view=fixture(),result=structuredClone(view);result.revision++;
  result.runtime.resources[0].left=1;result.runtime.resources[1].left=0;Object.assign(result.battle,{legal:['DASH','END_TURN'],disengaged:true,jumpDoubled:true});
  const client=new CampaignClient({random:{getRandomValues:values=>values.fill(1)},fetcher:async(_url,options)=>{
    const input=JSON.parse(options.body);requests.push(input);
    if(!input.operation)return {ok:true,status:200,json:async()=>({status:200,view,gameId})};
    if(requests.length===2)throw Error('lost');
    return {ok:true,status:200,json:async()=>({status:200,view:result,gameId})};
  }});
  assert.equal(await client.resume(),true);assert.equal(await client.command('BATTLE',{order:'STEP_OF_WIND_FOCUS'}),false);
  const pending=structuredClone(client.pending);assert.equal(await client.command('BATTLE',{order:'PATIENT_DEFENSE'}),false);
  assert.equal(await client.retry(),true);assert.deepEqual(requests[2],pending);assert.equal(client.pending,null);
  assert.equal(client.view.runtime.resources[0].left,1);assert.equal(client.view.battle.jumpDoubled,true);
  assert.equal(await client.command('BATTLE',{order:'STEP_OF_WIND_FOCUS'}),false);assert.equal(requests.length,3);
  const forged=fixture();forged.runtime.resources[0].left=0;client.view=forged;
  assert.equal(await client.command('BATTLE',{order:'STEP_OF_WIND_FOCUS'}),false);assert.equal(requests.length,3);
});

test('each mobility grant requires exactly one actual unspent Bonus Action',()=>{
  for(const grouped of [false,true]) for(const order of [...monk,...rogue]) {
    const original=fixture(rogue.includes(order)?'ROGUE':'MONK',grouped);
    const bonus=original.runtime.resources.find(pool=>pool.pool==='BONUS_ACTION');
    for(const resources of [original.runtime.resources.filter(pool=>pool.pool!=='BONUS_ACTION'),
      [...original.runtime.resources,{...bonus}],
      original.runtime.resources.map(pool=>pool.pool==='BONUS_ACTION'?{...pool,left:0}:pool)]) {
      const view=structuredClone(original);view.runtime.resources=resources;invalid(view);rejected(view,{order});
    }
    assert.equal(validateCampaignView(original),original);
  }
});
for(const grouped of [false,true]) test('doubled jumps require Monk level and paid Step of Wind evidence '+grouped,()=>{
  const original=fixture('MONK',grouped);original.battle.legal=['DASH','END_TURN'];
  Object.assign(original.battle,{jumpDoubled:true,disengaged:true});
  original.runtime.resources[0].left=1;original.runtime.resources[1].left=0;
  assert.equal(validateCampaignView(original),original);
  for(const modify of [v=>{delete v.battle.disengaged;},v=>{v.battle.disengaged=false;},
    v=>{v.company.heroes[0].basis='ROGUE';v.runtime.resources=v.runtime.resources.filter(pool=>pool.pool!=='FOCUS');},
    v=>{v.growth=undefined;},v=>{v.sheet=null;},
    v=>{v.runtime.resources[0].left=2;},v=>{v.runtime.resources[1].left=1;},
    v=>{v.runtime.resources=v.runtime.resources.filter(pool=>pool.pool!=='FOCUS');},
    v=>{v.runtime.resources=v.runtime.resources.filter(pool=>pool.pool!=='BONUS_ACTION');},
    v=>{v.runtime.resources.push({...v.runtime.resources[1]});}]) {
    const view=structuredClone(original);modify(view);invalid(view);
  }
  const rogueView=fixture('ROGUE',grouped);rogueView.battle.legal=['END_TURN'];
  rogueView.battle.disengaged=true;rogueView.runtime.resources[0].left=0;
  assert.equal(validateCampaignView(rogueView),rogueView);
  const ordinary=fixture('MONK',grouped);ordinary.battle.legal=['END_TURN'];ordinary.battle.disengaged=true;
  assert.equal(validateCampaignView(ordinary),ordinary);
});

test('The assembled dictionary keeps the full Monk resource name in each locale',()=>{
  assert.equal(words.RU.FOCUS,'Очки сосредоточенности');
  assert.equal(words.EN.FOCUS,'Focus Points');
});
