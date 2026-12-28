import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor,validateCampaignView,validateRecovery} from '../src/browser/campaign-client.mjs';
import {martialOrder,martialReaction} from '../src/browser/campaign-martial-contract.mjs';
import {martialView,flurryView,reactionView} from './campaign-martial-fixture.mjs';
import {operation,gameId} from './campaign-surge-fixture.mjs';
const invalid=view=>assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
const reject=(view,verb,input)=>assert.throws(()=>commandFor(view,verb,input,null,operation),/INVALID_COMMAND/);
for(const grouped of [false,true]) for(const level of [1,2]) test('exact independent martial choices and group hero targets '+grouped+' '+level,()=>{
  const view=martialView(grouped,level);assert.equal(validateCampaignView(view),view);
  for(const order of view.battle.legal.filter(martialOrder)) {
    const cmd=commandFor(view,'BATTLE',{order},null,operation,gameId);assert.equal(validateRecovery(cmd),cmd);
    for(const input of [{order,damage:6},{order,focus:1},{order,twoHands:true}]) {
      reject(view,'BATTLE',input);assert.throws(()=>validateRecovery({...cmd,input}),/INVALID_RECOVERY/);
    }
  }
  if(level===1) {view.battle.legal.push('FLURRY_STR_FIXED'+(grouped?':p2':''));invalid(view);}
});
for(const grouped of [false,true]) test('reaction choice is exact and cannot mix legacy fields '+grouped,()=>{
  const view=reactionView(grouped);assert.equal(validateCampaignView(view),view);
  for(const martial of view.battle.legal.filter(martialReaction)) {
    const input={accept:true,martial},cmd=commandFor(view,'REACT',input,null,operation,gameId);
    assert.equal(validateRecovery(cmd),cmd);reject(view,'BATTLE',{order:martial});
    for(const patch of [{accept:false},{weapon:true},{twoHands:true},{mastery:'SAP'},{martial:'ACCEPT_BONUS_DEX_DIE'},{martial:'ART_DEX_DIE'}]) {
      const forged={...input,...patch};reject(view,'REACT',forged);
      assert.throws(()=>validateRecovery({...cmd,input:forged}),/INVALID_RECOVERY/);
    }
  }
  view.runtime.resources[2].left=0;invalid(view);reject(view,'REACT',{accept:true,martial:'ACCEPT_ART_STR_DIE'});
});
test('reject malformed keys, targets and duplicate or absent stocks',()=>{
  for(const key of ['ART_STR_FIXED','ART_DEX','BONUS_WEAPON_STR','FLURRY_DEX','FOLLOW_STR_DIE_2H','ART_WEAPON_DEX_2H_DIE','BONUS_STR_FIXED:p9']) {
    const view=martialView();view.battle.legal=[key,'END_TURN'];invalid(view);
  }
  for(const prefix of ['ART','BONUS','FLURRY']) for(const resources of ['missing','spent','duplicate','extra']) {
    const view=martialView(),order=prefix+'_DEX_DIE',pool=prefix==='ART'?'ACTION':'BONUS_ACTION';
    view.battle.legal=[order,'END_TURN'];const selected=view.runtime.resources.find(item=>item.pool===pool);
    if(resources==='missing') view.runtime.resources=view.runtime.resources.filter(item=>item!==selected);
    if(resources==='spent') selected.left=0;
    if(resources==='duplicate') view.runtime.resources.push({...selected});
    if(resources==='extra') selected.hidden=true;
    invalid(view);reject(view,'BATTLE',{order});
  }
  for(const mutate of [v=>{v.battle.legal=['ART_DEX_DIE','END_TURN'];},
    v=>{v.battle.legal=['BONUS_DEX_DIE:p1','END_TURN'];},v=>{v.battle.members[2].down=true;},
    v=>{v.battle.legal=['ART_DEX_DIE:resident:third','END_TURN'];}]) {
    const view=martialView(true);mutate(view);invalid(view);
  }
});
test('free Bonus Action works at level one and zero Focus; Flurry pays once',()=>{
  const view=martialView();view.runtime.resources[3].left=0;view.battle.legal=['BONUS_STR_FIXED','END_TURN'];
  assert.equal(validateCampaignView(view),view);assert.ok(commandFor(view,'BATTLE',{order:'BONUS_STR_FIXED'},null,operation));
  view.battle.legal.push('FLURRY_STR_FIXED');invalid(view);reject(view,'BATTLE',{order:'FLURRY_STR_FIXED'});
  const armored=martialView();armored.sheet.armor='CHAIN_MAIL';armored.sheet.shield=true;
  armored.battle.legal=['FLURRY_STR_FIXED','END_TURN'];assert.equal(validateCampaignView(armored),armored);
});
for(const grouped of [false,true]) test('second strike requires remaining right, spent Bonus Action and Focus '+grouped,()=>{
  const view=flurryView(grouped);assert.equal(validateCampaignView(view),view);
  const order=view.battle.legal[0];assert.ok(commandFor(view,'BATTLE',{order},null,operation));
  for(const mutate of [v=>{delete v.battle.flurryRemaining;},v=>{v.battle.flurryRemaining=0;},v=>{v.battle.flurryRemaining='1';},
    v=>{v.battle.flurryRemaining=null;},v=>{v.battle.flurryRemaining=undefined;},v=>{v.runtime.resources[1].left=1;},v=>{v.runtime.resources[3].left=2;},
    v=>{v.battle.reaction=true;},v=>{v.battle.next='npc';},v=>{v.company.heroes[0].basis='FIGHTER';},
    v=>{v.runtime.currentHp=0;},v=>{v.runtime.conditions=['STUNNED'];},v=>{v.battle.ended=true;v.battle.outcome='TRUCE';},
    v=>{v.pending={seat:'p1',kind:'FREE',words:'Wait'};},v=>{v.sheet=null;},v=>{v.growth=null;}]) {
    const changed=structuredClone(view);mutate(changed);invalid(changed);reject(changed,'BATTLE',{order});
  }
  view.battle.legal=['END_TURN'];assert.equal(validateCampaignView(view),view);
  reject(view,'BATTLE',{order});
});
test('operation reload checks exact current offer, actor and costs',async()=>{
  for(const mode of ['same','withdrawn','wrongActor','spent','committed']) {
    const view=martialView(),input={order:'FLURRY_DEX_DIE'},pending={operation,expected:view.revision,seat:'p1',verb:'BATTLE',input,gameId};
    if(mode==='withdrawn') view.battle.legal=['END_TURN'];
    if(mode==='wrongActor') {view.battle.next='npc';view.battle.legal=['END_TURN'];}
    if(mode==='spent') {view.runtime.resources[1].left=0;view.battle.legal=['END_TURN'];}
    if(mode==='committed') view.revision++;
    const requests=[],client=new CampaignClient({storage:{getItem:()=>JSON.stringify(pending),setItem:()=>{}},
      fetcher:async(_url,options)=>{requests.push(JSON.parse(options.body));return {ok:true,status:200,json:async()=>({status:200,view,gameId})};}});
    assert.equal(await client.resume(),true);assert.deepEqual(requests,[{}]);assert.deepEqual(client.pending,mode==='same'?pending:null);
  }
});
test('lost first Flurry reply retries exact operation, never repeats resources or launches FOLLOW',async()=>{
  const view=martialView(),result=flurryView();result.revision++;
  const requests=[],client=new CampaignClient({random:{getRandomValues:values=>values.fill(3)},fetcher:async(_url,options)=>{
    const body=JSON.parse(options.body);requests.push(body);
    if(!body.operation)return {ok:true,status:200,json:async()=>({status:200,view,gameId})};
    if(requests.length===2) throw Error('lost');
    return {ok:true,status:200,json:async()=>({status:200,view:result,gameId})};
  }});
  assert.equal(await client.resume(),true);assert.equal(await client.command('BATTLE',{order:'FLURRY_DEX_DIE'}),false);
  const pending=structuredClone(client.pending);assert.equal(await client.command('BATTLE',{order:'FLURRY_DEX_DIE'}),false);
  assert.equal(await client.retry(),true);assert.deepEqual(requests[2],pending);assert.equal(requests.length,3);
  assert.equal(client.view.battle.flurryRemaining,1);assert.equal(client.view.runtime.resources[3].left,1);
});

test('all new ordinary and reaction keys reject wrong role, incapacitation and missing turn authority',()=>{
  for(const kind of ['ART','BONUS','FLURRY','REACT']) for(const mutate of [v=>{v.company.heroes[0].basis='ROGUE';},
    v=>{v.sheet=null;},v=>{delete v.growth;},v=>{v.runtime.currentHp=0;},v=>{v.runtime.death.dead=true;},
    v=>{v.runtime.conditions=['UNCONSCIOUS'];},v=>{v.battle.next='npc';},v=>{v.battle.ended=true;v.battle.outcome='TRUCE';}]) {
    const view=kind==='REACT'?reactionView():martialView(),verb=kind==='REACT'?'REACT':'BATTLE';
    const input=kind==='REACT'?{accept:true,martial:'ACCEPT_ART_STR_DIE'}:{order:kind+'_DEX_DIE'};
    mutate(view);invalid(view);reject(view,verb,input);
  }
});
