import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor,validateCampaignView,validateRecovery} from '../src/browser/campaign-client.mjs';
import {growthInput,growthDecision,growthRecord} from '../src/browser/campaign-growth.mjs';
import {words} from '../src/browser/campaign-words.mjs';
const operation='a'.repeat(32),gameId='b'.repeat(32);
const base=()=>({phase:'PLAY',revision:4,seat:'p1',company:{starter:'p1',premise:'World',heroes:[{seat:'p1',character:'One',basis:'FIGHTER'},{seat:'p2',character:'Two',basis:'WARLOCK'}]},world:{place:'Place',person:'Keeper',need:'Need',opening:'Opening',central:'Central',side:'Side'},recent:[],decisions:{},sheet:{strength:15}});
const growth=(mode='CHOOSE')=>({level:mode==='EARNED'?2:1,mode,die:10,modifier:1,fixedGain:7,evidence:['CHOOSE','EARNED'].includes(mode)?'The bridge is open to everyone.':null,face:null,gain:mode==='EARNED'?7:null});
const view=(mode='CHOOSE')=>({...base(),growth:growth(mode)});
const invalid=value=>assert.throws(()=>validateCampaignView(value),/INVALID_RESPONSE/);
test('bard expertise accepts only two distinct currently offered skills',()=>{
  const ready={...view('EARNED'),growth:{...growth('EARNED'),expertiseOptions:['HISTORY','INSIGHT','PERCEPTION']}};
  validateCampaignView(ready);
  assert.equal(growthDecision(ready,'GROWTH',{decision:'EXPERTISE',skills:['HISTORY','INSIGHT']}),true);
  for(const skills of [['HISTORY','HISTORY'],['HISTORY','ARCANA'],['HISTORY'],['HISTORY','INSIGHT','PERCEPTION'],['HISTORY','BAD']])
    assert.equal(growthDecision(ready,'GROWTH',{decision:'EXPERTISE',skills}),false);
  assert.equal(growthInput({decision:'EXPERTISE',skills:['HISTORY','INSIGHT'],extra:true}),false);
  validateCampaignView({...ready,growth:{...growth('EARNED'),expertiseChosen:['HISTORY','INSIGHT']}});
  for(const extra of [{expertiseOptions:[]},{expertiseOptions:['BAD','HISTORY']},
    {expertiseChosen:['HISTORY','HISTORY']},{expertiseChosen:['HISTORY','INSIGHT'],expertiseOptions:['HISTORY','INSIGHT']}])
    invalid({...ready,growth:{...growth('EARNED'),...extra}});
});
test('growth validates five exact modes, all class dice, minimum-one gain and absent legacy field',()=>{
  validateCampaignView(base());
  for(const mode of ['REVIEW','WAIT','CHOOSE','EARNED','LOCKED'])validateCampaignView(view(mode));
  for(const die of [6,8,10,12])for(const modifier of [-5,0,5]){
    const fixedGain=Math.max(1,die/2+1+modifier);
    validateCampaignView({...base(),growth:{...growth(),die,modifier,fixedGain}});
    for(const face of [1,die])validateCampaignView({...base(),growth:{...growth('EARNED'),die,modifier,fixedGain,face,gain:Math.max(1,face+modifier)}});
  }
  validateCampaignView({...view('LOCKED'),growth:{...growth('LOCKED'),evidence:growth().evidence},activity:{kind:'SHORT'}});
  validateCampaignView({...view('EARNED'),activity:{kind:'SHORT'}});
});
test('growth rejects missing fields, extra fields, inconsistent fixed receipt, impossible state and hidden seat data',()=>{
  for(const patch of [{mode:'READY'},{level:3},{level:2},{die:20},{modifier:-6},{modifier:6},{modifier:1.5},{fixedGain:0},{evidence:''},{evidence:null},{face:1},{gain:7},{seat:'p2'},{xp:300}])invalid({...base(),growth:{...growth(),...patch}});
  for(const key of Object.keys(growth())){const g=growth();delete g[key];invalid({...base(),growth:g});}
  for(const g of [null,[],{...growth('WAIT'),evidence:'not yet'},{...growth('EARNED'),gain:0},{...growth('EARNED'),gain:8},{...growth('EARNED'),face:11},{...growth('EARNED'),evidence:null}])invalid({...base(),growth:g});
  for(const patch of [{sheet:null},{phase:'DRAFT'},{phase:'REJECTED'},{phase:'HANDOFF'},{pending:{seat:'p1',kind:'FREE',words:'Wait'}},{activity:{kind:'LONG'}},{rest:{canSpend:false,healed:0,face:null}},{plan:{}},{rally:{}},{parley:{}},{pack:{offer:{}}}])invalid({...view(),...patch});
});
test('GROWTH sends only a concrete personal decision or a review, never client-created gains or XP',()=>{
  for(const [mode,decision]of [['REVIEW','REVIEW'],['CHOOSE','FIXED'],['CHOOSE','ROLL']]){
    const cmd=commandFor(view(mode),'GROWTH',{decision},null,operation,gameId);
    assert.deepEqual(cmd,{operation,expected:4,seat:'p1',verb:'GROWTH',input:{decision},gameId});assert.deepEqual(validateRecovery(cmd),cmd);
  }
  for(const mode of ['WAIT','LOCKED','EARNED'])for(const decision of ['REVIEW','FIXED','ROLL'])assert.throws(()=>commandFor(view(mode),'GROWTH',{decision},null,operation),/INVALID_COMMAND/);
  for(const input of [null,{},[],{decision:'SIGN'},{decision:'FIXED',face:10},{decision:'ROLL',gain:8},{decision:'REVIEW',event:1},{decision:'FIXED',seat:'p2'}]){
    assert.throws(()=>commandFor(view(),'GROWTH',input,null,operation),/INVALID_COMMAND/);
    assert.throws(()=>validateRecovery({operation,expected:4,seat:'p1',verb:'GROWTH',input}),/INVALID_RECOVERY/);
  }
  assert.throws(()=>commandFor(view('REVIEW'),'GROWTH',{decision:'FIXED'},null,operation),/INVALID_COMMAND/);
  assert.throws(()=>commandFor(view(),'GROWTH',{decision:'REVIEW'},null,operation),/INVALID_COMMAND/);
});
test('GROWTH pending fences mode, seat, revision, game and new busy situation',()=>{
  const client=new CampaignClient();client.gameId=gameId;
  const pending=commandFor(view(),'GROWTH',{decision:'ROLL'},null,operation,gameId);
  for(const [current,stale]of [[view(),false],[view('WAIT'),true],[view('EARNED'),true],[{...view(),activity:{kind:'SHORT'}},true],[{...view(),revision:5},true],[{phase:'HANDOFF',revision:4,seat:'p2'},true]]){
    client.pending=pending;client.view=null;client.adopt(current,gameId);assert.equal(client.pending===null,stale);
  }
  client.pending={...pending,gameId:'c'.repeat(32)};assert.equal(client.isPendingStale(view()),true);
});
test('GROWTH delayed duplicate is blocked; lost response keeps exact decision and operation on retry',async()=>{
  const sent=[],stored=new Map();let finish;
  const storage={getItem:key=>stored.get(key),setItem:(key,value)=>stored.set(key,value)};
  const client=new CampaignClient({storage,fetcher:async(_,request)=>{sent.push(JSON.parse(request.body));await new Promise(resolve=>{finish=resolve;});throw Error('lost');}});
  client.loaded=true;client.gameId=gameId;client.view=view();
  const first=client.command('GROWTH',{decision:'ROLL'});assert.equal(sent.length,1);
  assert.equal(await client.command('GROWTH',{decision:'FIXED'}),false);finish();assert.equal(await first,false);assert.deepEqual(client.pending,sent[0]);
  const resumed=[];
  const restored=new CampaignClient({storage,fetcher:async(_,request)=>{
    const body=JSON.parse(request.body);resumed.push(body);
    return {ok:true,status:200,json:async()=>({status:200,gameId,view:body.operation?{...view('EARNED'),revision:5}:view()})};
  }});
  assert.equal(await restored.retry(),true);assert.deepEqual(resumed,[{},sent[0]]);assert.equal(restored.pending,null);assert.equal(restored.view.growth.gain,7);assert.equal(storage.getItem('p2campaignOperation'),'null');
});
test('GROWTH conflict rereads canonical result and never turns stale ROLL into a fresh choice',async()=>{
  const sent=[];
  const client=new CampaignClient({fetcher:async(_,request)=>{
    const body=JSON.parse(request.body);sent.push(body);
    return body.operation?{ok:false,status:409}:{ok:true,status:200,json:async()=>({status:200,gameId,view:{...view('EARNED'),revision:5}})};
  }});
  client.loaded=true;client.gameId=gameId;client.view=view();assert.equal(await client.command('GROWTH',{decision:'ROLL'}),false);
  assert.equal(client.pending,null);assert.equal(client.view.growth.mode,'EARNED');assert.equal(sent.length,2);assert.deepEqual(sent[1],{});
});

test('GROWTH refuses zero HP, death and every busy state before transport and preserves deferral',async()=>{
  let sends=0;const client=new CampaignClient({fetcher:async()=>{sends++;throw Error('must not send');}});client.loaded=true;
  for(const patch of [{pending:{}},{plan:{}},{activity:{kind:'SHORT'}},{rest:{}},{parley:{}},{rally:{}},{pack:{offer:{}}},{battle:{ended:false}},{runtime:{currentHp:0,death:{dead:false}}},{runtime:{currentHp:5,death:{dead:true}}}]){
    client.view={...view(),...patch};assert.equal(await client.command('GROWTH',{decision:'ROLL'}),false);assert.equal(client.pending,null);
  }
  assert.equal(sends,0);assert.equal(commandFor(view(),'CONTINUE',{},null,operation).verb,'CONTINUE');
  assert.equal(commandFor(view(),'PASS',{next:'p2'},null,operation).verb,'PASS');
});

test('legacy level2 accepts positive server values without client HP or species formulas',()=>{
  validateCampaignView({...base(),growth:{...growth(),fixedGain:8}});
  validateCampaignView({...base(),growth:{...growth('EARNED'),face:2,gain:4}});
});


test('first advancement accepts server dwarf gains and fences rolled receipts by the projected face',()=>{
  const rollGains=[4,5,6,7,8,9,10,11,12,13];
  const projected={...growth(),fixedGain:9,rollGains};
  validateCampaignView({...base(),growth:projected});
  validateCampaignView({...base(),growth:{...projected,level:2,mode:'EARNED',face:2,gain:5}});
  invalid({...base(),growth:{...projected,level:2,mode:'EARNED',face:2,gain:3}});
  for(const values of [null,[],rollGains.slice(1),[...rollGains,14],[0,...rollGains.slice(1)],Array(10),Array(10).fill(1.5)])
    invalid({...base(),growth:{...projected,rollGains:values}});
});


for(const locale of ['RU','EN'])test(locale+' first advancement renders every actual dwarf gain without awarding or rolling',()=>{
  const rollGains=[4,5,6,7,8,9],nodes=[],sent=[];
  const add=(parent,tag,text='')=>{
    const node={tag,textContent:String(text),children:[],attributes:{},setAttribute(key,value){this.attributes[key]=value;}};
    nodes.push(node);parent.children.push(node);return node;
  };
  const parent={children:[]},actions={children:[]},t=key=>words[locale][key];
  const button=(parent,key,onclick)=>{const node=add(parent,'button',t(key));node.onclick=onclick;return node;};
  const current={...base(),company:{...base().company,heroes:[{seat:'p1',character:'Dwarf',basis:'WIZARD'}]},
    growth:{...growth(),die:6,modifier:2,fixedGain:7,rollGains}};
  growthRecord(parent,{client:{view:current},add,button,t,actions,send:(...input)=>sent.push(input)});
  const details=nodes.find(node=>node.id==='growth-roll-table');
  assert.ok(details);assert.equal(details.children[0].textContent,t('growthRollTable'));
  const rows=details.children.find(node=>node.tag==='table').children.slice(1);
  assert.deepEqual(rows.map(row=>row.children.map(cell=>cell.textContent)),
    [['1','+4'],['2','+5'],['3','+6'],['4','+7'],['5','+8'],['6','+9']]);
  assert.deepEqual(sent,[]);
});
