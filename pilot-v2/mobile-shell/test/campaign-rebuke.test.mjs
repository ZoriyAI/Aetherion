import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor,validateRecovery,validateCampaignView} from '../src/browser/campaign-client.mjs';
import {surgeView,operation,gameId} from './campaign-surge-fixture.mjs';
import {bylinaNames} from './fixtures/campaign-bylina-names.mjs';
import {vocabulary} from '../src/browser/campaign-world-terms.mjs';
const spell='spell:hellish-rebuke';
export function rebukeView(grouped=false) {
  const view=surgeView(grouped);view.company.heroes[0].basis='WARLOCK';
  view.selectedSpells=[spell];view.spellOptions=[];
  view.runtime.slots=[{circle:1,used:0,maximum:2,shortRestRecovery:1}];
  view.runtime.resources=[{pool:'REACTION',left:1,maximum:1}];
  Object.assign(view.battle,{reaction:true,canAct:false,legal:['HELLISH_REBUKE','DECLINE_REBUKE'],
    rebuke:{attacker:grouped?'resident:opening':'npc',damage:4,dc:13}});return view;
}
const reject=(view,input,verb='REACT')=>assert.throws(()=>commandFor(view,verb,input,null,operation,gameId),/INVALID_COMMAND/);
const invalid=view=>assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
for(const grouped of [false,true]) {
  test('rebuke exact accept and decline retain envelope and recovery '+grouped,()=>{
    const view=rebukeView(grouped);assert.equal(validateCampaignView(view),view);
    for(const accept of [true,false]) {
      const input={accept,spell},body=commandFor(view,'REACT',input,null,operation,gameId);
      assert.deepEqual(body,{operation,expected:7,seat:'p1',verb:'REACT',input,gameId});
      assert.deepEqual(validateRecovery(body),body);
      for(const patch of [{accept:'true'},{accept:1},{accept:null},{spell:'spell:fire-bolt'},
        {weapon:true},{twoHands:true},{mastery:'SAP'},{martial:'ACCEPT_ART_STR_DIE'},
        {target:'npc'},{damage:10},{dc:13}]) {
        const forged={...body,input:{...input,...patch}};
        reject(view,forged.input);assert.throws(()=>validateRecovery(forged),/INVALID_RECOVERY/);
      }
    }
    for(const input of [{accept:true},{accept:false},{accept:true,weapon:true},{spell},{accept:true,spell,extra:false}]) reject(view,input);
    for(const order of ['HELLISH_REBUKE','DECLINE_REBUKE']) reject(view,{order},'BATTLE');
  });
  test('rebuke window rejects missing pair mixed OA duplicate stale and foreign seat '+grouped,()=>{
    for(const change of [v=>{delete v.battle.rebuke;},v=>{v.battle.rebuke=null;},
      v=>{v.battle.legal=['HELLISH_REBUKE'];},v=>{v.battle.legal=['DECLINE_REBUKE'];},
      v=>{v.battle.legal.push('HELLISH_REBUKE');},v=>{v.battle.legal.push('ACCEPT','DECLINE');},
      v=>{v.battle.legal=['ACCEPT','DECLINE'];},v=>{v.battle.next='p2';},
      v=>{v.battle.reaction=false;},v=>{v.battle.ended=true;v.battle.outcome='TRUCE';},
      v=>{v.battle.rebuke.attacker='p1';},v=>{v.battle.rebuke.attacker=grouped?'npc':'resident:opening';},
      v=>{v.battle.rebuke.damage=0;},v=>{v.battle.rebuke.damage=1.5;},v=>{v.battle.rebuke.dc=0;},
      v=>{v.battle.rebuke.extra=true;},v=>{v.battle.rebukeResult={target:'npc',dc:13,success:false,automaticFailure:false,damage:11};}]) {
      const view=rebukeView(grouped);change(view);invalid(view);reject(view,{accept:true,spell});
    }
  });
  test('rebuke result accepts successful half damage and automatic failure '+grouped,()=>{
    for(const [success,automaticFailure,damage] of [[true,false,5],[false,false,11],[false,true,11]]) {
      const view=rebukeView(grouped);delete view.battle.rebuke;
      Object.assign(view.battle,{reaction:false,legal:['END_TURN'],rebukeResult:{target:grouped?'resident:opening':'npc',dc:13,success,automaticFailure,damage}});
      assert.equal(validateCampaignView(view),view);
      for(const patch of [{target:'p1'},{target:'missing'},{damage:-1},{damage:2.2},{dc:0},
        {success:1},{automaticFailure:'false'},{success:true,automaticFailure:true},{extra:1}]) {
        const malformed=structuredClone(view);Object.assign(malformed.battle.rebukeResult,patch);invalid(malformed);
      }
    }
  });
}
const response=view=>({ok:true,status:200,json:async()=>({status:200,gameId,view})});
for(const accept of [true,false]) test('rebuke duplicate suppression lost response and exact retry '+accept,async()=>{
  const view=rebukeView(),sent=[];let release;
  const storage={value:'null',getItem(){return this.value;},setItem(_,value){this.value=value;}};
  const client=new CampaignClient({storage,fetcher:async(_,request)=>{
    const body=JSON.parse(request.body);sent.push(body);
    if(!body.operation)return response(view);
    await new Promise(resolve=>{release=resolve;});throw Error('offline');
  }});
  await client.resume();const first=client.command('REACT',{accept,spell});
  assert.equal(await client.command('REACT',{accept,spell}),false);release();assert.equal(await first,false);
  const pending=structuredClone(client.pending);assert.deepEqual(sent[1],pending);
  const reloaded=new CampaignClient({storage,fetcher:async(_,request)=>{
    const body=JSON.parse(request.body);sent.push(body);return response(body.operation?{...view,revision:8}:view);
  }});
  assert.equal(await reloaded.resume(),true);assert.deepEqual(reloaded.pending,pending);
  assert.equal(await reloaded.retry(),true);assert.deepEqual(sent.at(-1),pending);assert.equal(reloaded.pending,null);
});
for(const locale of ['RU','EN']) test(locale+' legacy 74, reaction 75, Rage 76 and Reckless 77 world appearance maps remain valid',()=>{
  for(const count of [74,75,76,77]) {
    const names=count===74?Object.fromEntries(Object.entries(bylinaNames(locale)).filter(([key])=>!['spell:ray-of-frost','spell:shocking-grasp'].includes(key))):Object.fromEntries(Object.entries(vocabulary(locale)).filter(([key])=>!['MARTIAL_ARTS','FLURRY_OF_BLOWS','spell:ray-of-frost','spell:shocking-grasp'].includes(key)&&(count===77||key!=='RECKLESS_ATTACK'&&(count===76||key!=='RAGE'))));
    const keys=Object.keys(names).filter(key=>!key.startsWith('class'));
    assert.equal(keys.length,count);
    const letters='abcdefghijklmnopqrstuvwxyz';
    const appearances=Object.fromEntries(keys.map((key,index)=>[key,locale==='RU'
      ? 'Вдали заметен знак '+String.fromCharCode(0x430+Math.floor(index/26))+String.fromCharCode(0x430+index%26)+'.'
      : 'A distant sign shows '+letters[Math.floor(index/26)]+letters[index%26]+'.']));
    const view=rebukeView();view.company.worldTerms={locale,names,appearances};
    assert.equal(validateCampaignView(view),view);
  }
});
test('canonical withdrawn window and closed handoff discard recovered rebuke before retry',async()=>{
  for(const mode of ['withdrawn','committed','handoff']) {
    const view=rebukeView(),pending=commandFor(view,'REACT',{accept:true,spell},null,operation,gameId),sent=[];
    let current=structuredClone(view);
    if(mode==='withdrawn'){delete current.battle.rebuke;current.battle.reaction=false;current.battle.legal=['END_TURN'];}
    if(mode==='committed')current.revision++;
    if(mode==='handoff')current={phase:'HANDOFF',revision:8,seat:'p1'};
    const storage={getItem:()=>JSON.stringify(pending),setItem(){}};
    const client=new CampaignClient({storage,fetcher:async(_,request)=>{sent.push(JSON.parse(request.body));return response(current);}});
    assert.equal(await client.retry(),true);assert.equal(client.pending,null);assert.deepEqual(sent,[{}]);
  }
});
