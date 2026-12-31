import test from 'node:test';
import assert from 'node:assert/strict';
import {startCampaign} from '../src/browser/campaign.mjs';
class Element {
  constructor(tag){this.tagName=tag;this.children=[];this.attributes={};this.value='';this.listeners={};}
  append(node){this.children.push(node);node.parent=this;}
  replaceChildren(){this.children=[];this.text='';}
  set textContent(value){this.replaceChildren();this.text=String(value);}
  get textContent(){return (this.text??'')+this.children.map(node=>node.textContent).join(' ');}
  setAttribute(k,v){this.attributes[k]=v;}
  addEventListener(k,fn){(this.listeners[k]??=[]).push(fn);}
  setCustomValidity(value){this.validationMessage=value;}
  reportValidity(){return true;}
}
const walk=n=>[n,...n.children.flatMap(walk)];
const named=(app,name)=>walk(app.sheet).find(n=>n.name===name);
async function setup(values=new Map(),locale='RU',url='http://table.test/game',view=null){
 const nodes=new Map(['campaign-sheet','campaign-actions','campaign-status','stage','lang','title'].map(id=>[id,new Element('div')]));
 const listeners={},sent=[];
 const document={createElement:tag=>new Element(tag),documentElement:{},hidden:false,getElementById:id=>nodes.get(id),querySelector:()=>nodes.get('title'),addEventListener:(k,fn)=>(listeners[k]??=[]).push(fn)};
 const host={location:{href:url},sessionStorage:{getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)},localStorage:{getItem:()=>locale},crypto:globalThis.crypto,
  addEventListener:(k,fn)=>(listeners[k]??=[]).push(fn),fetch:async(path,request)=>{sent.push({path,body:JSON.parse(request.body)});return {ok:true,status:200,json:async()=>({status:200,view,...(view?{gameId:'a'.repeat(32)}:{})})};}};
 const app=startCampaign(document,host);while(app.client.busy)await new Promise(r=>setImmediate(r));
 return {...app,values,sent,listeners,sheet:nodes.get('campaign-sheet')};
}
const edit=(app,name,value)=>{const n=named(app,name);assert.ok(n,name);n.value=value;n.oninput?.();n.onchange?.();for(const type of ['input','change'])for(const fn of n.listeners[type]??[])fn();for(const fn of app.listeners.pagehide??[])fn();};
const click=(app,label)=>walk(app.sheet).find(n=>n.tagName==='button'&&n.textContent===label).onclick();
for(const locale of ['RU','EN'])test(locale+' reload preserves the pre-CREATE heroes and never sends creation or research',async()=>{
 const app=await setup(new Map(),locale);edit(app,'premise','A quiet sea');
 click(app,locale==='RU'?'Выбрать самостоятельно':'Choose for myself');
 edit(app,'p1basis','WIZARD');edit(app,'p1character','Chosen hero');edit(app,'p1skin','A careful sailor');
 const restored=await setup(app.values,locale);
 assert.equal(restored.state.creation.p1character,'Chosen hero');
 assert.equal(restored.state.creation.p1basis,'WIZARD');
 assert.equal(restored.state.creation.p1skin,'A careful sailor');
 assert.deepEqual(restored.sent,[{path:'/api/campaign',body:{}}]);
});

import {creationDraftRecovery,creationDraftKey,creationDraftLifetime} from '../src/browser/campaign-creation-draft.mjs';
const role={basis:'WIZARD',title:'Sea scholar',path:'Tide school',hook:'Studies waves.'};
function complete(locale='RU'){
 return {premise:'A quiet sea',count:'2',starter:'p2',rosterLocale:locale,rosterReady:true,rosterModelReady:true,
  rosterPremise:'A quiet sea',rosterRoles:[role],rosterPlayer:'p2',rosterPage:'classes',p1character:'First hero',
  p1nameEdited:true,p1basis:'WIZARD',p1basisEdited:true,p1skin:'Custom scholar',p1skinEdited:true,p1gender:'FEMALE',
  p1species:'ELF',p1elvenLineage:'WOOD',p1originId:'shore',p1originMode:'choice',p1heritage:'Shore folk',
  p2character:'Second hero',p2nameEdited:true,p2basis:'BARD',p2basisEdited:true};
}
function recovery(values=complete(),{storage,clock={value:1000},locale='RU',scope='http://table.test/game',loaded=true,view=null,pending=null}={}){
 const map=new Map(),port=storage??{getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)};
 const client={loaded,busy:false,view,gameId:null,pending},state={locale,creation:values};
 const handler=creationDraftRecovery(port,client,state,{scope,now:()=>clock.value});
 return {map,port,client,state,clock,...handler};
}
function reopen(original,options={}){return recovery({}, {storage:original.port,clock:original.clock,...options});}
test('completed Architect proposal and all earlier hero choices survive reload at the next place',()=>{
 const first=recovery();first.save();const second=reopen(first);second.reconcile();
 assert.deepEqual(second.state.creation,complete());
 assert.equal(second.state.creation.rosterPlayer,'p2');
 assert.equal(second.state.creation.worldAccepted,undefined);
 assert.equal(second.client.pending,null);
});
for(const boundary of ['locale','table','expiry','future expiry','saved campaign','pending operation'])test('creation draft is invalidated by '+boundary,()=>{
 const first=recovery();first.save();
 if(boundary==='expiry')first.clock.value+=creationDraftLifetime;
 if(boundary==='future expiry')first.clock.value-=1;
 const second=reopen(first,boundary==='locale'?{locale:'EN'}:boundary==='table'?{scope:'http://other.test/game'}:
  boundary==='saved campaign'?{view:{phase:'DRAFT'}}:boundary==='pending operation'?{pending:{verb:'CREATE'}}:{});
 second.reconcile();assert.deepEqual(second.state.creation,{});assert.equal(first.port.getItem(creationDraftKey),'null');
});
test('canonical resume gates adoption; failed resume retains bytes for later read-only recovery',()=>{
 const first=recovery();first.save();const raw=first.port.getItem(creationDraftKey);
 const second=reopen(first,{loaded:false});second.reconcile();second.save();
 assert.deepEqual(second.state.creation,{});assert.equal(first.port.getItem(creationDraftKey),raw);
 second.client.loaded=true;second.reconcile();assert.deepEqual(second.state.creation,complete());
});
test('private runtime, commands, confirmation and other player speech never enter creation storage',()=>{
 const values={...complete(),speech:{words:'private speech'},review:{words:'private review'},pending:{operation:'secret operation'},worldAccepted:true,controller:{secret:'private'}};
 const first=recovery(values);first.save();const raw=first.port.getItem(creationDraftKey);
 for(const secret of ['private','secret operation','worldAccepted','controller','review','speech'])assert.equal(raw.includes(secret),false,secret);
});
for(const bad of ['{',JSON.stringify({version:1}), 'x'.repeat(196609)])test('corrupt storage does not block entry: '+bad.length,()=>{
 const first=recovery();first.port.setItem(creationDraftKey,bad);const second=reopen(first);second.reconcile();
 assert.deepEqual(second.state.creation,{});assert.equal(second.client.storageFault,true);
 assert.equal(first.port.getItem(creationDraftKey),'null');
});
for(const field of ['p1character','rosterSources','rosterRoles','worldTerms','rosterNames','rosterPage'])test('malformed '+field+' is rejected before rendering',()=>{
 const first=recovery();first.save();const saved=JSON.parse(first.port.getItem(creationDraftKey));saved.values[field]=42;
 first.port.setItem(creationDraftKey,JSON.stringify(saved));const second=reopen(first);second.reconcile();
 assert.deepEqual(second.state.creation,{});assert.equal(second.client.storageFault,true);
});
test('inaccessible and permanently full storage retain the live editor without throwing',()=>{
 for(const port of [{getItem(){throw Error('denied');},setItem(){throw Error('denied');}},
  {getItem(){return null;},setItem(){throw Error('quota');}}]){
  const app=recovery(complete(),{storage:port});assert.doesNotThrow(()=>{app.save();app.reconcile();app.save();});
  assert.equal(app.client.storageFault,true);assert.equal(app.state.creation.p1character,'First hero');
 }
});
test('reset, successful CREATE and conflicting saved game cannot resurrect the old draft',()=>{
 for(const mode of ['reset','create','conflict']){
  const first=recovery();first.save();
  if(mode==='reset'){first.state.creation={};first.save();}
  else {first.client.view={phase:'DRAFT'};first.client.gameId='a'.repeat(32);first.reconcile();}
  const second=reopen(first);second.reconcile();assert.deepEqual(second.state.creation,{});
 }
});
test('interrupted preview restores editable premise without claiming a finished proposal',()=>{
 const first=recovery({...complete(),rosterModelReady:false,worldTerms:{invalid:true}});first.save();
 const second=reopen(first);second.reconcile();assert.equal(second.state.creation.premise,'A quiet sea');
 assert.equal(second.state.creation.rosterReady,false);assert.equal(second.state.creation.worldTerms,undefined);
});
for(const locale of ['RU','EN'])test(locale+' real startCampaign restores an Architect result without additional API work',async()=>{
 const map=new Map();const first=await setup(map,locale);Object.assign(first.state.creation,complete(locale));first.draw();
 const second=await setup(map,locale);assert.equal(second.state.creation.p1character,'First hero');
 assert.deepEqual(second.state.creation.rosterRoles,[role]);assert.equal(second.state.creation.p1elvenLineage,'WOOD');
 assert.deepEqual(second.sent,[{path:'/api/campaign',body:{}}]);
});
test('a second tab with separate session storage never receives the first tab draft',async()=>{
 const first=await setup();edit(first,'premise','Private current-table premise');
 const second=await setup();assert.equal(second.state.creation.premise,undefined);
});
test('ordinary HTTP crypto without randomUUID uses the existing random-byte identity mechanism',()=>{
 const first=recovery(),port=first.port,client=first.client,state=first.state;
 const draft=creationDraftRecovery(port,client,state,{scope:'http://table.test',now:()=>1000,
  random:{getRandomValues:array=>array.fill(17)}});
 draft.save();assert.equal(client.storageFault,undefined);
 assert.equal(JSON.parse(port.getItem(creationDraftKey)).id,'11'.repeat(16));
});

test('damaged Architect citations never reach the roster renderer',()=>{
  const source={title:'Море',url:'https://ru.wikipedia.org/?curid=5'};
  for(const invalid of [null,{},[],{...source,title:null},{...source,url:'javascript:0'},{...source,extra:'unknown'}]){
    const first=recovery({...complete(),rosterSources:[source]});first.save();
    const draft=JSON.parse(first.port.getItem(creationDraftKey));
    assert.deepEqual(draft.values.rosterSources,[source]);
    draft.values.rosterSources.push(invalid);first.port.setItem(creationDraftKey,JSON.stringify(draft));
    const second=reopen(first);second.reconcile();
    assert.deepEqual(second.state.creation,{});assert.equal(second.client.storageFault,true);
  }
});
