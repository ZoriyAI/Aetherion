import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor,validateCampaignView,validateRecovery,campaignVerbs} from '../src/browser/campaign-client.mjs';
const operation = 'a'.repeat(32), gameId = 'b'.repeat(32), key = 'p2campaignOperation';
const heroes = [{seat:'p1',name:'Ash'},{seat:'p2',name:'Briar'},{seat:'p3',name:'Cloud'},{seat:'p4',name:'Dawn'}];
const base = () => ({phase:'PLAY',revision:7,seat:'p1',company:{starter:'p1',premise:'Open world',heroes:heroes.map(h => ({seat:h.seat,character:h.name}))},
  world:{place:'Harbor',person:'Keeper',need:'Need',opening:'Opening',central:'Central',side:'Side'},recent:[],decisions:{},canFinish:true});
const memory = {seat:'p1',reply:'The gates opened.',development:'The road remains open.'};
const finale = (stage='CLOSE',signed=[]) => ({phase:'PLAY',revision:8,seat:stage==='CLOSED'?'p1':'p'+(signed.length+1),finale:{stage,heroes,
  signed,words:(stage==='CLOSE'?signed:heroes.map(h=>h.seat)).map(seat=>({seat,text:''})),memories:[memory],place:'Harbor',minute:42}});
const invalid = view => assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
const response = view => ({ok:true,status:200,json:async()=>({status:200,view,gameId})});
const envelope = (view,input) => commandFor(view,'FINALE',input,null,operation,gameId);
function storageFor(pending) {
  const data = new Map([[key,JSON.stringify(pending)]]);
  return {getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
}
test('FINALE projections preserve exact opaque HANDOFF and ordinary compatibility',()=>{
  const idle=base();assert.equal(validateCampaignView(idle),idle);
  const {canFinish,...legacy}=idle;assert.equal(validateCampaignView(legacy),legacy);
  for(const view of [finale(),finale('CLOSE',['p1','p2','p3']),finale('CLOSED',heroes.map(h=>h.seat)),finale('REOPEN'),{phase:'HANDOFF',revision:9,seat:'p2'}])assert.equal(validateCampaignView(view),view);
  const closed=finale('CLOSED',heroes.map(h=>h.seat));closed.seat='p3';assert.equal(validateCampaignView(closed),closed);
  const rotated=finale('CLOSE',['p3','p4']);rotated.seat='p1';rotated.finale.words=[{seat:'p3',text:'Still here.'},{seat:'p4',text:''}];assert.equal(validateCampaignView(rotated),rotated);
});
test('canFinish is true or absent and appears only in an idle PLAY projection',()=>{
  for(const canFinish of [false,null,0,1,'true',undefined])invalid({...base(),canFinish});
  for(const patch of [{phase:'DRAFT'},{phase:'REJECTED'},{pending:{}},{plan:{}},{activity:{}},{rest:{}},{rally:{}},{parley:{}},{pack:{offer:{}}},{battle:{ended:false}}])invalid({...base(),...patch});
  invalid({...finale(),canFinish:true});invalid({phase:'HANDOFF',revision:8,seat:'p1',canFinish:true});
});
test('finale rejects missing or extra fields at every public boundary',()=>{
  const source=finale();
  for(const k of ['company','world','recent','runtime','sheet','activeLog','factLog','serviceLog','pending','answer'])invalid({...source,[k]:null});
  for(const k of Object.keys(source.finale)){const {[k]:omitted,...rest}=source.finale;invalid({...source,finale:rest});}
  for(const f of [null,[],{}, {...source.finale,secret:'hidden'},{...source.finale,stage:'PLAY'}])invalid({...source,finale:f});
  for(const value of [{...heroes[0],secret:'hidden'},{seat:'p1'},{seat:'p1',name:''},{seat:'p1',name:null}])invalid({...source,finale:{...source.finale,heroes:[value]}});
  for(const words of [[{seat:'p1',text:'x',secret:'hidden'}],[{seat:'p1'}]])invalid({...finale('CLOSE',['p1']),finale:{...finale('CLOSE',['p1']).finale,words}});
});
test('finale validates roster, circular votes, current voter and complete closed quotes',()=>{
  const source=finale();
  for(const roster of [[],[...heroes,heroes[0]],[heroes[1]], [{seat:'npc',name:'NPC'}],heroes.map(h=>({...h,seat:'p1'}))])invalid({...source,finale:{...source.finale,heroes:roster}});
  for(const signed of [['p5'],['p1','p1'],['p1','p3'],heroes.map(h=>h.seat)])invalid({...source,finale:{...source.finale,signed}});
  invalid({...finale('CLOSE',['p1']),seat:'p1'});invalid({...finale('CLOSE',['p1']),seat:'p4'});
  invalid(finale('CLOSED',['p1','p2','p3']));
  for(const patch of [{words:[]},{words:[{seat:'p2',text:''}]},{words:[{seat:'p1',text:''},{seat:'p2',text:''}]}])invalid({...finale('CLOSE',['p1']),finale:{...finale('CLOSE',['p1']).finale,...patch}});
  for(const stage of ['CLOSED','REOPEN'])invalid({...finale(stage,stage==='CLOSED'?heroes.map(h=>h.seat):[]),finale:{...finale(stage,stage==='CLOSED'?heroes.map(h=>h.seat):[]).finale,words:[{seat:'p1',text:''}]}});
});
test('finale validates world time and bounded public memories without private data',()=>{
  const source=finale();
  for(const patch of [{place:''},{place:4},{minute:-1},{minute:1.5},{minute:'42'},{minute:Number.MAX_SAFE_INTEGER+1},{memories:[]},{memories:Array(7).fill(memory)},
    {memories:[{...memory,seat:'p5'}]},{memories:[{...memory,reply:null}]},{memories:[{...memory,development:null}]},{memories:[{...memory,secret:'hidden'}]}])invalid({...source,finale:{...source.finale,...patch}});
});
test('FINALE accepts only exact decisions and mandatory one-line SIGN words bounded in UTF-16',()=>{
  assert.ok(campaignVerbs.includes('FINALE'));
  for(const words of ['', 'x'.repeat(200),'😀'.repeat(100),'A final thought.'])assert.equal(envelope(finale(),{decision:'SIGN',words}).input.words,words);
  for(const input of [null,[],{}, {decision:'SIGN'},{decision:'SIGN',words:null},{decision:'SIGN',words:7},{decision:'SIGN',words:'x'.repeat(201)},
    {decision:'SIGN',words:'😀'.repeat(101)},{decision:'SIGN',words:'line\nbreak'},{decision:'SIGN',words:'line\rbreak'},{decision:'SIGN',words:'x\u2028y'},
    {decision:'SIGN',words:'x\u0000y'},{decision:'SIGN',words:' spaced '},{decision:'SIGN',words:'x\u200by'},{decision:'SIGN',words:'x\ud800y'},
    {decision:'SIGN',words:'',seat:'p2'},{decision:'PROPOSE',words:''},{decision:'REOPEN',words:''},{decision:'DECLINE',words:''},{decision:'CONTINUE'}]){
    assert.throws(()=>envelope(finale(),input),/INVALID_COMMAND/);
    assert.throws(()=>validateRecovery({operation,gameId,expected:8,seat:'p1',verb:'FINALE',input}),/INVALID_RECOVERY/);
  }
});
test('FINALE gates PROPOSE, SIGN, DECLINE and REOPEN without accepting other gameplay commands',()=>{
  assert.equal(envelope(base(),{decision:'PROPOSE'}).verb,'FINALE');
  for(const view of [null,{...base(),canFinish:undefined},{phase:'HANDOFF',seat:'p1',revision:9}])assert.throws(()=>envelope(view,{decision:'PROPOSE'}),/INVALID_COMMAND/);
  const closed=finale('CLOSED',heroes.map(h=>h.seat));assert.equal(envelope(closed,{decision:'REOPEN'}).input.decision,'REOPEN');
  for(const view of [finale(),finale('REOPEN')]){
    for(const decision of ['SIGN','DECLINE'])assert.equal(envelope(view,{decision,...(decision==='SIGN'?{words:''}:{})}).input.decision,decision);
    for(const verb of campaignVerbs.filter(v=>v!=='FINALE'))assert.throws(()=>commandFor(view,verb,{},null,operation),/INVALID_COMMAND/);
  }
  assert.throws(()=>envelope(finale('REOPEN'),{decision:'SIGN',words:'new words'}),/INVALID_COMMAND/);
  for(const input of [{decision:'SIGN',words:''},{decision:'DECLINE'},{decision:'PROPOSE'}])assert.throws(()=>envelope(closed,input),/INVALID_COMMAND/);
});
test('active finale refuses bypasses before persistence or transport',async()=>{
  const sent=[],saved=[];const client=new CampaignClient({storage:{getItem:()=>null,setItem:(...args)=>saved.push(args)},fetcher:async(_,req)=>{sent.push(req.body);return response(finale());}});
  client.loaded=true;client.view=finale();client.gameId=gameId;
  for(const verb of campaignVerbs.filter(v=>v!=='FINALE'))assert.equal(await client.command(verb,{}),false);
  for(const input of [{decision:'SIGN'},{decision:'REOPEN'},{decision:'SIGN',words:'\n'}])assert.equal(await client.command('FINALE',input),false);
  assert.deepEqual(sent,[]);assert.deepEqual(saved,[]);assert.equal(client.pending,null);
});
test('solo proposing is separate from signing and no render or refresh auto-consents',async()=>{
  let current={...base(),company:{...base().company,heroes:[base().company.heroes[0]]}};const sent=[];
  const client=new CampaignClient({fetcher:async(_,req)=>{const body=JSON.parse(req.body);sent.push(body);
    if(body.verb==='FINALE')current={phase:'PLAY',seat:'p1',revision:current.revision+1,finale:{...finale().finale,heroes:[heroes[0]],stage:body.input.decision==='PROPOSE'?'CLOSE':'CLOSED',
      signed:body.input.decision==='PROPOSE'?[]:['p1'],words:body.input.decision==='PROPOSE'?[]:[{seat:'p1',text:body.input.words}]}};
    return response(current);}});
  await client.resume();await client.command('FINALE',{decision:'PROPOSE'});assert.equal(client.view.finale.stage,'CLOSE');
  await client.resume();assert.equal(sent.filter(r=>r.verb).length,1);
  await client.command('FINALE',{decision:'SIGN',words:''});assert.equal(client.view.finale.stage,'CLOSED');assert.equal(sent.filter(r=>r.verb).length,2);
});
test('pending recovery keeps only a decision eligible in the current canonical finale',()=>{
  const client=new CampaignClient();client.gameId=gameId;
  const pending=envelope(finale(),{decision:'SIGN',words:'Public words.'});
  client.pending=pending;client.adopt(finale(),gameId);assert.deepEqual(client.pending,pending);
  for(const [view,request] of [[finale('REOPEN'),pending],[base(),pending],[finale(),{...pending,verb:'SPEAK',input:{}}],[finale('CLOSED',heroes.map(h=>h.seat)),pending],
    [finale(),{...pending,input:{decision:'SIGN'}}],[finale(),{...pending,input:{decision:'SIGN',words:'',extra:1}}],
    [{phase:'HANDOFF',revision:9,seat:'p2'},pending]]){
    client.view=null;client.pending=request;client.adopt(view,gameId);assert.equal(client.pending,null);
  }
});
test('lost SIGN resumes opaque handoff and never repeats a committed vote',async()=>{
  const saved=storageFor(null),sent=[];let current=finale(),lose=true;
  const fetcher=async(_,req)=>{const body=JSON.parse(req.body);sent.push(body);
    if(body.verb==='FINALE'){current={phase:'HANDOFF',revision:9,seat:'p2'};if(lose){lose=false;throw Error('offline');}}
    else if(body.verb==='REVEAL')current={...finale('CLOSE',['p1']),revision:10};
    return response(current);};
  const first=new CampaignClient({storage:saved,fetcher});await first.resume();assert.equal(await first.command('FINALE',{decision:'SIGN',words:'Farewell.'}),false);
  const restored=new CampaignClient({storage:saved,fetcher});assert.equal(await restored.retry(),true);assert.equal(restored.pending,null);
  assert.deepEqual(restored.view,{phase:'HANDOFF',revision:9,seat:'p2'});assert.equal(saved.getItem(key),'null');
  assert.equal(sent.filter(r=>r.verb==='FINALE').length,1);await restored.command('REVEAL');assert.equal(restored.view.finale.signed[0],'p1');
});
test('uncommitted SIGN retry retains exactly the same operation and public quote',async()=>{
  const pending=envelope(finale(),{decision:'SIGN',words:'Still our words.'}),storage=storageFor(pending),sent=[];
  const client=new CampaignClient({storage,fetcher:async(_,req)=>{const body=JSON.parse(req.body);sent.push(body);return response(body.operation?{phase:'HANDOFF',revision:9,seat:'p2'}:finale());}});
  assert.equal(await client.retry(),true);assert.deepEqual(sent,[{},pending]);assert.equal(client.pending,null);
});
test('409 settles finale vote and reads canonical state without replacement consent',async()=>{
  const sent=[];const client=new CampaignClient({fetcher:async(_,req)=>{const body=JSON.parse(req.body);sent.push(body);
    return body.operation?{ok:false,status:409}:response(sent.length===1?finale():{phase:'HANDOFF',revision:9,seat:'p2'});}});
  await client.resume();assert.equal(await client.command('FINALE',{decision:'SIGN',words:''}),false);
  assert.equal(client.pending,null);assert.equal(client.view.phase,'HANDOFF');assert.deepEqual(sent.at(-1),{});assert.equal(sent.filter(r=>r.verb).length,1);
});
