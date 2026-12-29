import test from 'node:test';
import assert from 'node:assert/strict';
import {commandFor,validateRecovery,validateCampaignView,CampaignClient} from '../src/browser/campaign-client.mjs';

const operation = 'a'.repeat(32);
const company = () => ({starter:'p1',premise:'A world',heroes:[{seat:'p1',character:'Hero',basis:'FIGHTER',skin:null}]});
const lore = () => ({FIGHTER:{title:'Guardian',hook:'Protects the mountain pass',sourceTitle:'Mountain folklore',pageId:123}});
const terms = () => ({locale:'EN',names:{classFIGHTER:'Guardian'},lore:lore()});
const draft = company => ({phase:'DRAFT',revision:1,seat:'p1',company,world:{
  place:'Place',person:'Person',need:'Need',opening:'Opening',central:'Opportunity',side:'Another opportunity',
}});

test('optional world lore roundtrips CREATE, EDIT, recovery and the public view without adding absent fields',() => {
  for (const worldTerms of [undefined,{locale:'EN',names:{classFIGHTER:'Guardian'}},terms(),{...terms(),locale:'RU'}]) {
    const input=company(); if (worldTerms !== undefined) input.worldTerms=worldTerms;
    for (const verb of ['CREATE','EDIT']) {
      const command=commandFor(null,verb,input,'p1',operation);
      assert.equal(validateRecovery(command),command);
      assert.deepEqual(JSON.parse(JSON.stringify(command)).input,input);
      assert.equal(Object.hasOwn(command.input.worldTerms ?? {},'lore'),worldTerms !== undefined && Object.hasOwn(worldTerms,'lore'));
    }
    const view=draft(input); assert.equal(validateCampaignView(view),view);
  }
  const legacyEdit=commandFor(draft(company()),'EDIT',{premise:'Changed',worldTerms:null},'p1',operation);
  assert.equal(validateRecovery(legacyEdit),legacyEdit);
});

const bad = [];
for (const value of [null,undefined,[],{},false,'story']) bad.push(['lore '+String(value),t=>{t.lore=value;}]);
bad.push(['unknown class',t=>{t.lore={UNKNOWN:lore().FIGHTER};}],
  ['unknown locale',t=>{t.locale='DE';}],['missing names',t=>{delete t.names;}],
  ['mismatched title',t=>{t.names.classFIGHTER='Other';}],
  ['missing field',t=>{delete t.lore.FIGHTER.hook;}],['extra field',t=>{t.lore.FIGHTER.url='https://example.test';}]);
for (const value of [null,undefined,0,-1,1.5,2147483648,'123',true]) bad.push(['page '+String(value),t=>{t.lore.FIGHTER.pageId=value;}]);
for (const [key,max] of [['title',36],['hook',180],['sourceTitle',85]]) {
  for (const value of [null,undefined,'',' ','x\ny','x\ry','x\ty','x\u2028y','x\u200dy',
    '<b>story</b>','[story]','{story}','story\\path','`story`','123','https://example.test','www.example.test',
    'ftp://example.test','mailto:name@example.test','javascript:alert','data:text/plain','example.org','пример.ru','легенда.org','x'.repeat(max+1)]) {
    bad.push([key+' '+String(value),t=>{t.lore.FIGHTER[key]=value;if(key==='title')t.names.classFIGHTER=value;}]);
  }
}
for (const [name,change] of bad) test('world lore rejects malformed '+name+' at live, recovery and response boundaries',() => {
  const input=company();input.worldTerms=terms();change(input.worldTerms);
  for (const verb of ['CREATE','EDIT']) {
    assert.throws(()=>commandFor(null,verb,input,'p1',operation),/INVALID_COMMAND/);
    assert.throws(()=>validateRecovery({operation,expected:0,seat:'p1',verb,input}),/INVALID_RECOVERY/);
  }
  for (const phase of ['DRAFT','PLAY','REJECTED']) {
    assert.throws(()=>validateCampaignView({...draft(input),phase,...(phase==='PLAY'?{recent:[],decisions:{}}:{})}),/INVALID_RESPONSE/);
  }
});

test('world lore accepts exact string and page identity limits',() => {
  const input=company();input.worldTerms=terms();
  input.worldTerms.names.classFIGHTER=input.worldTerms.lore.FIGHTER.title='x'.repeat(36);
  input.worldTerms.lore.FIGHTER.hook='y'.repeat(180);
  input.worldTerms.lore.FIGHTER.sourceTitle='z'.repeat(85);
  for (const pageId of [1,2147483647]) {
    input.worldTerms.lore.FIGHTER.pageId=pageId;
    const command=commandFor(null,'CREATE',input,'p1',operation);
    assert.equal(validateRecovery(command),command);assert.equal(validateCampaignView(draft(input)).company,input);
  }
});

test('world lore preserves source punctuation and space allowed by the Kotlin public-line boundary',() => {
  const input=company();input.worldTerms=terms();
  input.worldTerms.lore.FIGHTER.hook=' A (guardian) from the mountain ';
  input.worldTerms.lore.FIGHTER.sourceTitle='Mountain tales: "The Watcher"';
  const command=commandFor(null,'CREATE',input,'p1',operation);
  assert.equal(validateRecovery(command),command);assert.equal(validateCampaignView(draft(input)).company,input);
});

for (const selected of [false,true]) for (const verb of ['CREATE','EDIT']) {
  test(verb+' restored operation keeps exact optional identity and lore bytes '+selected,async () => {
    const input=company();
    if (selected) { input.heroes[0].gender='FEMALE'; input.worldTerms=terms(); }
    const before=verb==='EDIT'?draft(company()):null;
    const pending=commandFor(before,verb,input,'p1',operation), saved=JSON.stringify(pending);
    const retained=new Map([['p2campaignOperation',saved]]), sent=[];
    const client=new CampaignClient({storage:{getItem:key=>retained.get(key)??null,setItem:(key,value)=>retained.set(key,value)},
      fetcher:async(_,request)=>{
        sent.push(request.body);
        const view=request.body==='{}'?before:{...draft(input),revision:pending.expected+1};
        return {ok:true,status:200,json:async()=>({status:200,view})};
      }});
    assert.equal(await client.retry(),true);
    assert.deepEqual(sent,['{}',saved]);
    assert.deepEqual(client.view.company,input);
    assert.equal(retained.get('p2campaignOperation'),'null');
  });
}
