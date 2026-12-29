import test from 'node:test';
import assert from 'node:assert/strict';
import {commandFor,validateRecovery,validateCampaignView,CampaignClient} from '../src/browser/campaign-client.mjs';
import {speciesKeys} from '../src/browser/campaign-species.mjs';

const operation='a'.repeat(32);
const hero={seat:'p1',character:'Hero',basis:'FIGHTER',skin:null};
const company=identity=>({starter:'p1',premise:'An open world',heroes:[{...hero,...identity}]});
const draft=company=>({phase:'DRAFT',revision:1,seat:'p1',company,world:{
  place:'River',person:'Keeper',need:'Shelter',opening:'Evening',central:'A bridge',side:'A boat',
}});
const terms=()=>({locale:'EN',names:{},species:Object.fromEntries(speciesKeys.map(id=>[id,{title:id,description:'People of the valley'}]))});
function assertAccepted(input){
  const before=JSON.stringify(input);
  for(const verb of ['CREATE','EDIT']){
    const command=commandFor(null,verb,input,'p1',operation);
    assert.equal(validateRecovery(command),command);assert.equal(JSON.stringify(command.input),before);
  }
  for(const phase of ['DRAFT','PLAY','REJECTED']){
    const view={...draft(input),phase,...(phase==='PLAY'?{recent:[],decisions:{}}:{})};
    assert.equal(validateCampaignView(view),view);assert.equal(JSON.stringify(view.company),before);
  }
}
function assertRejected(input){
  for(const verb of ['CREATE','EDIT']){
    assert.throws(()=>commandFor(null,verb,input,'p1',operation),/INVALID_COMMAND/);
    assert.throws(()=>validateRecovery({operation,expected:0,seat:'p1',verb,input}),/INVALID_RECOVERY/);
  }
  assert.throws(()=>validateCampaignView(draft(input)),/INVALID_RESPONSE/);
}
for(const species of speciesKeys)for(const lineage of species==='ELF'?['DROW','HIGH','WOOD']:[null]){
  test('stable '+species+' '+lineage+' survives absent or unrelated presentation without changing bytes',()=>{
    const identity={species,...(lineage?{elvenLineage:lineage}:{})};
    for(const worldTerms of [undefined,null,{locale:'EN',names:{}},terms()]){
      const input=company(identity);if(worldTerms!==undefined)input.worldTerms=worldTerms;
      assertAccepted(input);
    }
  });
}
test('legacy hero without species remains absent through validation and serialization',()=>{
  const input=company({});assertAccepted(input);
  assert.equal(Object.hasOwn(input.heroes[0],'species'),false);
  assert.equal(Object.hasOwn(input.heroes[0],'elvenLineage'),false);
});
for(const identity of [{species:null},{species:'elf'},{species:42},{species:'ELF'},
  {species:'HUMAN',elvenLineage:'HIGH'},{elvenLineage:'WOOD'},{species:'ELF',elvenLineage:null},
  {species:'ELF',elvenLineage:'MOON'}])test('typed species still rejects invalid identity without presentation '+JSON.stringify(identity),()=>{
  assertRejected(company(identity));
});
for(const [name,mutate] of [
  ['missing species',t=>{delete t.species.AASIMAR;}],
  ['null species',t=>{t.species=null;}],
  ['unknown species',t=>{t.species.OTHER={title:'Other',description:'Other people'};}],
  ['model speed bonus',t=>{t.species.HUMAN.speed=35;}],
  ['numeric title',t=>{t.species.HUMAN.title=35;}],
  ['duplicate title',t=>{t.species.HUMAN.title=t.species.ELF.title;}],
])test('present species presentation stays strict after decoupling: '+name,()=>{
  const input=company({species:'HUMAN'});input.worldTerms=terms();mutate(input.worldTerms);assertRejected(input);
});
for(const verb of ['CREATE','EDIT'])test(verb+' exact pending replay restores species without terms',async()=>{
  const input=company({species:'ELF',elvenLineage:'WOOD'}),before=verb==='EDIT'?draft(company({})):null;
  const pending=commandFor(before,verb,input,'p1',operation),bytes=JSON.stringify(pending),values=new Map([['p2campaignOperation',bytes]]),sent=[];
  const client=new CampaignClient({storage:{getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)},
    fetcher:async(_,request)=>{
      sent.push(request.body);const view=request.body==='{}'?before:{...draft(input),revision:pending.expected+1};
      return {ok:true,status:200,json:async()=>({status:200,view})};
    }});
  assert.equal(await client.retry(),true);assert.deepEqual(sent,['{}',bytes]);assert.deepEqual(client.view.company,input);
  assert.equal(Object.hasOwn(client.view.company,'worldTerms'),false);assert.equal(values.get('p2campaignOperation'),'null');
});
