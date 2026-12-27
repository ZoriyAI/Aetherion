import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor,validateCampaignView,validateRecovery} from '../src/browser/campaign-client.mjs';
import {offer,result,operation,gameId} from './campaign-parley-mind-fixture.mjs';
const invalid=view=>assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
const rejected=(view,verb,input={})=>assert.throws(()=>commandFor(view,verb,input,null,operation,gameId),/INVALID_COMMAND/);

test('combat choice rejects missing, extra, malformed and secret-bearing wire fields',()=>{
  for(const key of Object.keys(offer().parleyMind)) {const view=offer();delete view.parleyMind[key];invalid(view);}
  for(const parleyMind of [null,undefined,{},[],true,'choice']) invalid({...offer(),parleyMind});
  for(const patch of [{roll:0},{roll:21},{roll:'7'},{dice:[]},{dice:[7,12,4]},{dice:[12]},{dice:[7,21]},
    {dice:[7,1.5]},{total:15},{total:NaN},{total:1.5},{dc:14},{dc:15.5},{dc:'15'},
    {skill:'ATHLETICS'},{skill:'CHA'},{skill:'persuasion'},{person:'Unknown'},{person:'resident:opening'},{person:''},
    {words:''},{words:' '},{words:0},{ceasefire:1},{onAgreement:'SECRET'},{onRefusal:'SECRET'},
    {reception:'HESITANT'},{attitude:'HOSTILE'},{state:{hidden:'SECRET'}}]) invalid({...offer(),parleyMind:{...offer().parleyMind,...patch}});
});
test('combat choice is private to a ready fighter in PLAY with no competing action or alternative projection',()=>{
  for(const phase of ['DRAFT','REJECTED','HANDOFF']) invalid({...offer(),phase});
  for(const patch of [{seat:'p2'},{sheet:null},{battle:result().battle},{battle:undefined},{pending:{}},{plan:{}},{lastRoll:{}},
    {activity:{kind:'SHORT'}},{rest:{canSpend:false,healed:0}},{rally:{}},{parley:null},{tacticalMind:null},
    {windResult:{face:3,healed:0}},{mindResult:{face:3,spent:false}},{parleyMindResult:result().parleyMindResult},
    {canSecondWind:true},{canFinish:true},{pack:{offer:{}}}]) invalid({...offer(),...patch});
  for(const patch of [{currentHp:0},{conditions:['INCAPACITATED']},{resources:[]},
    {resources:[{pool:'SECOND_WIND',left:0,maximum:2}]}]) invalid({...offer(),runtime:{...offer().runtime,...patch}});
  const other=offer();other.company.heroes[0].basis='WIZARD';invalid(other);
  for(const key of ['pending','plan','lastRoll','activity','rest','rally']) for(const value of [false,0,'',[]]) invalid({...offer(),[key]:value});
  invalid({phase:'HANDOFF',revision:8,seat:'p2',parleyMind:offer().parleyMind});
});
test('combat choice guard blocks every other verb and malformed boolean inputs before persistence or transport',async()=>{
  const view=offer(),sent=[],saved=[],client=new CampaignClient({storage:{setItem:(_key,value)=>saved.push(value)},fetcher:async()=>{sent.push(1);throw Error('unexpected');}});
  client.view=view;client.loaded=true;client.gameId=gameId;
  for(const verb of ['ROLL','CANCEL','CONFIRM','SPEAK','SHEET','PASS','REST_FINISH','NPC_STEP','SECOND_WIND','GEAR','GROWTH','BATTLE','REACT','FINALE','INFLUENCE_MIND']) {
    rejected(view,verb);assert.equal(await client.command(verb),false);
  }
  for(const input of [null,[],{},true,{use:1},{use:'true'},{use:false,dice:[10]},{use:true,onAgreement:'SECRET'}]) {
    rejected(view,'TACTICAL_MIND',input);assert.equal(await client.command('TACTICAL_MIND',input),false);
    assert.throws(()=>validateRecovery({operation,expected:7,seat:'p1',verb:'TACTICAL_MIND',input,gameId}),/INVALID_RECOVERY/);
  }
  rejected(view,'CONTINUE',{use:false});assert.deepEqual(sent,[]);assert.deepEqual(saved,[]);
});
test('combat result rejects impossible d10, DC, success, missing battle, foreign owner and leaked choice',()=>{
  for(const key of Object.keys(result().parleyMindResult)) {const view=result();delete view.parleyMindResult[key];invalid(view);}
  for(const parleyMindResult of [null,undefined,{},[],true]) invalid({...result(),parleyMindResult});
  for(const patch of [{face:0},{face:11},{face:3.5},{face:'3'},{total:NaN},{total:15.5},{dc:14},{dc:'15'},
    {total:18},{spent:false},{spent:1},{onAgreement:'SECRET'},{onRefusal:'SECRET'},{dice:[7,3]},{seat:'p2'}]) invalid({...result(),parleyMindResult:{...result().parleyMindResult,...patch}});
  for(const patch of [{phase:'DRAFT'},{seat:'p2'},{sheet:null},{battle:null},{battle:undefined},{pending:{}},{plan:{}},{lastRoll:{}},
    {parley:null},{tacticalMind:null},{parleyMind:null},{activity:{kind:'SHORT'}},{windResult:{face:3,healed:0}},{mindResult:{face:3,spent:true}}]) invalid({...result(),...patch});
  for(const dice of [[],[2],[3,3],[7,3]]) invalid({...result(),battle:{...result().battle,dice}});
  for(const dice of [[2],[3,3]]) invalid({...result(true,true),battle:{...result(true,true).battle,dice}});
  const other=result();other.company.heroes[0].basis='WIZARD';invalid(other);
  invalid({...result(),runtime:null});invalid({...result(),runtime:{...result().runtime,resources:[]}});
  for(const key of ['pending','plan','lastRoll','activity','rest','rally']) for(const value of [false,0,'',[]]) invalid({...result(),[key]:value});
  invalid({phase:'HANDOFF',revision:8,seat:'p2',parleyMindResult:result().parleyMindResult});
});
test('invalid potential leak is rejected at HTTP boundary and never adopted by the client',async()=>{
  const view=offer();view.parleyMind.onRefusal='SECRET';
  const client=new CampaignClient({fetcher:async()=>({ok:true,status:200,json:async()=>({status:200,view,gameId})})});
  assert.equal(await client.resume(),false);assert.equal(client.loaded,false);assert.equal(client.view,null);assert.equal(client.fault,'INVALID_RESPONSE');
});
test('recovery discards a stale competing action against the resumed combat decision',()=>{
  for(const verb of ['CANCEL','ROLL','SECOND_WIND','SPEAK','CONFIRM']) {
    const client=new CampaignClient();client.gameId=gameId;
    client.pending={operation,expected:7,seat:'p1',verb,input:{},gameId};client.adopt(offer(),gameId);assert.equal(client.pending,null);
  }
});
