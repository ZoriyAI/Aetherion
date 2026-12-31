import test from 'node:test';
import assert from 'node:assert/strict';
import {renderCampaign} from '../src/browser/campaign-view.mjs';
import {words} from '../src/browser/campaign-words.mjs';
class Element {
  constructor(tag){this.tagName=tag;this.children=[];this.attributes={};this.value='';}
  append(node){this.children.push(node);}
  replaceChildren(){this.children=[];this.text='';}
  set textContent(value){this.replaceChildren();this.text=String(value);}
  get textContent(){return (this.text??'')+this.children.map(n=>n.textContent).join(' ');}
  setAttribute(key,value){this.attributes[key]=value;}
  addEventListener(){}
  querySelectorAll(selector){return walk(this).filter(n=>selector.split(',').includes(n.tagName));}
  setCustomValidity(value){this.validationMessage=value;}
}
const walk=node=>[node,...node.children.flatMap(walk)];
const id=(node,value)=>walk(node).find(n=>n.id===value);
const record=(number)=>({number,seat:number%2?'p1':'p2',words:'<script>my exact action '+number+'</script>',reply:'Reply '+number,development:'Consequence '+number});
const view=(page=1)=>({phase:'PLAY',revision:4,seat:'p1',company:{starter:'p1',premise:'An open world',heroes:[{seat:'p1',character:'Ash',basis:'FIGHTER'},{seat:'p2',character:'Briar',basis:'ROGUE'}]},world:{place:'Orchard',person:'Keeper',need:'Need',opening:'Opening',central:'Central',side:'Side'},recent:[],decisions:{},sheet:{strength:15,dexterity:14,constitution:13,intelligence:12,wisdom:10,charisma:8,classSkills:['ATHLETICS','PERCEPTION'],expertise:[],background:'SOLDIER',armor:null,shield:false,defense:'STANDARD',order:'NONE'},chronicleLog:{page,pages:2,total:8,entries:Array.from({length:page===1?6:2},(_,i)=>record(8-(page-1)*6-i))}});
function context(locale){
  const nodes=new Map(['campaign-sheet','campaign-actions','stage','lang','title','campaign-status'].map(key=>[key,new Element('div')]));nodes.get('stage').append(nodes.get('campaign-sheet'));nodes.get('stage').append(nodes.get('campaign-actions'));
  const document={createElement:tag=>new Element(tag),documentElement:{},getElementById:key=>nodes.get(key),querySelector:()=>nodes.get('title'),addEventListener(){}};
  const reads=[],sent=[],state={locale,sheets:{},speech:{},transfer:{},review:null,activityForm:{}},client={view:view(),loaded:true,chroniclePage:page=>reads.push(page)};
  const ctx={document,state,client,send:(...args)=>sent.push(args)};ctx.draw=()=>renderCampaign(ctx);return {...ctx,nodes,reads,sent};
}
for(const locale of ['RU','EN']){
  test(locale+' chronicle renders exact attributed newest-first prose and paging is read only',()=>{
    const ctx=context(locale);ctx.draw();const sheet=ctx.nodes.get('campaign-sheet'),journal=id(sheet,'chronicle-record');assert.ok(journal);assert.ok(journal.textContent.includes(words[locale].chronicleLog));assert.equal(ctx.reads.length,0);assert.equal(ctx.sent.length,0);
    const entries=walk(journal).filter(n=>n.attributes['data-chronicle-number']);assert.deepEqual(entries.map(n=>n.attributes['data-chronicle-number']),['8','7','6','5','4','3']);assert.deepEqual(entries.map(n=>n.attributes['data-chronicle-seat']),['p2','p1','p2','p1','p2','p1']);
    for(const node of entries){const number=Number(node.attributes['data-chronicle-number']);assert.ok(node.textContent.includes(number%2?'Ash':'Briar'));for(const text of [record(number).words,record(number).reply,record(number).development])assert.ok(node.textContent.includes(text));}assert.equal(walk(journal).some(n=>n.tagName==='script'),false);
    assert.equal(id(sheet,'chronicle-page-prev').disabled,true);assert.equal(id(sheet,'chronicle-page-next').disabled,false);assert.equal(id(sheet,'chronicle-page-status').attributes['aria-live'],'polite');id(sheet,'chronicle-page-next').onclick();assert.deepEqual(ctx.reads,[2]);assert.equal(ctx.sent.length,0);
    journal.open=true;journal.ontoggle();assert.equal(ctx.client.chronicleOpen,true);ctx.client.view=view(2);ctx.draw();assert.equal(id(sheet,'chronicle-record').open,true);assert.equal(id(sheet,'chronicle-page-next').disabled,true);assert.ok(id(sheet,'chronicle-page-status').textContent.includes('2 / 2'));assert.equal(sheet.textContent.includes('Reply 8'),false);assert.ok(sheet.textContent.includes('Reply 2'));id(sheet,'chronicle-page-prev').onclick();assert.deepEqual(ctx.reads,[2,1]);
    ctx.state.locale=locale==='EN'?'RU':'EN';ctx.draw();assert.ok(id(sheet,'chronicle-page-status').textContent.includes('2 / 2'));assert.equal(ctx.reads.length,2);assert.equal(ctx.sent.length,0);
  });
  test(locale+' journal retry preserves edited unsent action and HANDOFF conceals all history',()=>{
    const ctx=context(locale);ctx.draw();const sheet=ctx.nodes.get('campaign-sheet');const input=walk(sheet).find(n=>n.tagName==='textarea'&&n.name==='words');assert.ok(input);input.value='My unsent private words';input.oninput?.();
    ctx.client.chronicleFault='offline';ctx.client.chronicleTarget=2;ctx.draw();assert.equal(walk(sheet).find(n=>n.tagName==='textarea'&&n.name==='words').value,'My unsent private words');id(sheet,'chronicle-page-retry').onclick();assert.deepEqual(ctx.reads,[2]);assert.equal(ctx.sent.length,0);assert.ok(sheet.textContent.includes('Reply 8'));
    ctx.client.view={phase:'HANDOFF',revision:5,seat:'p2'};ctx.draw();assert.equal(id(sheet,'chronicle-record'),undefined);for(const text of ['Reply 8','Consequence 8','Ash','Briar','My unsent private words'])assert.equal(sheet.textContent.includes(text),false);assert.equal(walk(sheet).some(n=>n.tagName==='textarea'),false);assert.deepEqual(ctx.nodes.get('campaign-actions').children.map(n=>n.textContent),[words[locale].reveal]);assert.equal(ctx.sent.length,0);
  });
}
