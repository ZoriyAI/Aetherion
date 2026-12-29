import test from 'node:test';
import assert from 'node:assert/strict';
import {commandFor,validateRecovery,validateCampaignView,CampaignClient} from '../src/browser/campaign-client.mjs';

const operation='a'.repeat(32);
const company=()=>({starter:'p1',premise:'A world',heroes:[{seat:'p1',character:'Hero',basis:'FIGHTER',skin:null}]});
const setting=()=>({world:'River valley',era:'An unspecified era',principles:['Guests choose their own path'],peoples:['River folk']});
const terms=()=>({locale:'EN',names:{},setting:setting()});
const draft=company=>({phase:'DRAFT',revision:1,seat:'p1',company,world:{
  place:'Place',person:'Person',need:'Need',opening:'Opening',central:'Opportunity',side:'Another opportunity',
}});
function rejectEveryBoundary(input){
  for(const verb of ['CREATE','EDIT']){
    assert.throws(()=>commandFor(null,verb,input,'p1',operation),/INVALID_COMMAND/);
    assert.throws(()=>validateRecovery({operation,expected:0,seat:'p1',verb,input}),/INVALID_RECOVERY/);
  }
  for(const phase of ['DRAFT','PLAY','REJECTED'])assert.throws(()=>validateCampaignView({...draft(input),phase,
    ...(phase==='PLAY'?{recent:[],decisions:{}}:{})}),/INVALID_RESPONSE/);
}
test('heritage and setting preserve exact present and absent bytes in CREATE, EDIT and projections',()=>{
  for(const fields of ['absent','heritage','setting','both']){
    const input=company();
    if(['heritage','both'].includes(fields))input.heroes[0].heritage='River folk';
    if(['setting','both'].includes(fields))input.worldTerms=terms();
    const bytes=JSON.stringify(input);
    for(const verb of ['CREATE','EDIT']){
      const command=commandFor(null,verb,input,'p1',operation);
      assert.equal(validateRecovery(command),command);assert.equal(JSON.stringify(command.input),bytes);
    }
    for(const phase of ['DRAFT','PLAY','REJECTED']){
      const view={...draft(input),phase,...(phase==='PLAY'?{recent:[],decisions:{}}:{})};
      assert.equal(validateCampaignView(view),view);assert.equal(JSON.stringify(view.company),bytes);
    }
    assert.equal(Object.hasOwn(input.heroes[0],'heritage'),['heritage','both'].includes(fields));
    assert.equal(Object.hasOwn(input.worldTerms??{},'setting'),['setting','both'].includes(fields));
  }
});
test('setting can accompany sourced lore or use an empty peoples list',()=>{
  const input=company();input.worldTerms=terms();input.worldTerms.locale='RU';input.worldTerms.setting.peoples=[];
  input.worldTerms.names.classFIGHTER='Guardian';
  input.worldTerms.lore={FIGHTER:{title:'Guardian',hook:'Keeps the pass',sourceTitle:'Mountain tales',pageId:1}};
  assert.equal(validateCampaignView(draft(input)).company,input);
  assert.equal(validateRecovery(commandFor(null,'CREATE',input,'p1',operation)).input,input);
});

const invalidText=[null,undefined,0,true,{},[],'',' ','123','x\ny','x\ry','x\ty','x\u2028y','x\u2029y','x\u200dy',
  '<b>story</b>','[story]','{story}','story\\path','`story`','https://example.test','ftp://example.test',
  'www.example.test','mailto:hero@example.test','javascript:alert','data:text/plain','example.org','пример.ru','легенда.org'];
for(const heritage of [...invalidText,'x'.repeat(61)])test('heritage rejects malformed value '+String(heritage),()=>{
  const input=company();input.heroes[0].heritage=heritage;rejectEveryBoundary(input);
});
test('heritage with an unknown hero key fails closed',()=>{
  const input=company();Object.assign(input.heroes[0],{heritage:'River folk',heritageBonus:2});rejectEveryBoundary(input);
});
for(const value of [null,undefined,[],{},false,'world'])test('setting rejects malformed object '+String(value),()=>{
  const input=company();input.worldTerms=terms();input.worldTerms.setting=value;rejectEveryBoundary(input);
});
for(const key of ['world','era','principles','peoples'])test('setting requires key '+key,()=>{
  const input=company();input.worldTerms=terms();delete input.worldTerms.setting[key];rejectEveryBoundary(input);
});
for(const [name,mutate] of [
  ['unknown setting key',t=>{t.setting.year=10;}],['unknown dictionary key',t=>{t.seed=1;}],
  ['missing names',t=>{delete t.names;}],['null names',t=>{t.names=null;}],['array names',t=>{t.names=[];}],
  ['missing locale',t=>{delete t.locale;}],['unknown locale',t=>{t.locale='DE';}],
])test('setting rejects '+name,()=>{
  const input=company();input.worldTerms=terms();mutate(input.worldTerms);rejectEveryBoundary(input);
});
for(const [key,limit] of [['world',90],['era',90],['principles',160],['peoples',60]]){
  for(const value of [...invalidText,'x'.repeat(limit+1)])test('setting rejects malformed '+key+' text '+String(value),()=>{
    const input=company();input.worldTerms=terms();
    input.worldTerms.setting[key]=['principles','peoples'].includes(key)?[value]:value;rejectEveryBoundary(input);
  });
}
for(const key of ['principles','peoples']){
  for(const value of [null,undefined,{},true,'River folk',Array(1)])test('setting rejects invalid list '+key+' '+String(value),()=>{
    const input=company();input.worldTerms=terms();input.worldTerms.setting[key]=value;rejectEveryBoundary(input);
  });
  test('setting rejects duplicate '+key,()=>{
    const input=company();input.worldTerms=terms();input.worldTerms.setting[key]=['River folk','River folk'];rejectEveryBoundary(input);
  });
  test('setting rejects overfull '+key,()=>{
    const input=company();input.worldTerms=terms();input.worldTerms.setting[key]=Array.from({length:key==='principles'?5:7},(_,i)=>'Rule '+i);rejectEveryBoundary(input);
  });
}
test('setting requires at least one principle',()=>{
  const input=company();input.worldTerms=terms();input.worldTerms.setting.principles=[];rejectEveryBoundary(input);
});
test('heritage and setting accept the exact lore-line and list limits without changing punctuation',()=>{
  const input=company();input.heroes[0].heritage='h'.repeat(60);input.worldTerms=terms();
  Object.assign(input.worldTerms.setting,{world:'w'.repeat(90),era:'e'.repeat(90),
    principles:Array.from({length:4},(_,i)=>'p'.repeat(159)+i),peoples:Array.from({length:6},(_,i)=>'n'.repeat(59)+i)});
  const command=commandFor(null,'CREATE',input,'p1',operation);assert.equal(validateRecovery(command),command);
  assert.equal(validateCampaignView(draft(input)).company,input);
  input.heroes[0].heritage=' River (folk): "The Watchers" ';
  assert.equal(commandFor(null,'EDIT',input,'p1',operation).input.heroes[0].heritage,input.heroes[0].heritage);
});
for(const selected of [false,true])for(const verb of ['CREATE','EDIT'])test(verb+' recovery preserves heritage and setting choice '+selected,async()=>{
  const input=company();if(selected){input.heroes[0].heritage='River folk';input.worldTerms=terms();}
  const before=verb==='EDIT'?draft(company()):null,pending=commandFor(before,verb,input,'p1',operation),bytes=JSON.stringify(pending);
  const retained=new Map([['p2campaignOperation',bytes]]),sent=[];
  const client=new CampaignClient({storage:{getItem:key=>retained.get(key)??null,setItem:(key,value)=>retained.set(key,value)},
    fetcher:async(_,request)=>{
      sent.push(request.body);const view=request.body==='{}'?before:{...draft(input),revision:pending.expected+1};
      return {ok:true,status:200,json:async()=>({status:200,view})};
    }});
  assert.equal(await client.retry(),true);assert.deepEqual(sent,['{}',bytes]);assert.deepEqual(client.view.company,input);
  assert.equal(retained.get('p2campaignOperation'),'null');
});
test('opaque HANDOFF never permits heritage or setting metadata',()=>{
  const handoff={phase:'HANDOFF',revision:2,seat:'p1'};
  assert.equal(validateCampaignView(handoff),handoff);
  for(const extra of [{heritage:'River folk'},{setting:setting()},{company:company()},{worldTerms:terms()}])
    assert.throws(()=>validateCampaignView({...handoff,...extra}),/INVALID_RESPONSE/);
});
