import test from 'node:test';
import assert from 'node:assert/strict';
import {renderCampaign} from '../src/browser/campaign-view.mjs';
import {words} from '../src/browser/campaign-words.mjs';
import {startCampaign} from '../src/browser/campaign.mjs';
class Element {
  constructor(tag) { this.tagName=tag;this.children=[];this.attributes={};this.value=''; }
  append(node) { this.children.push(node); }
  replaceChildren() { this.children=[];this.text=''; }
  set textContent(value) { this.replaceChildren();this.text=String(value); }
  get textContent() { return (this.text??'')+this.children.map(n=>n.textContent).join(' '); }
  setAttribute(key,value) { this.attributes[key]=value; }
  addEventListener() {}
  querySelectorAll(selector) { return walk(this).filter(node=>selector.split(',').includes(node.tagName)); }
  setCustomValidity(message) { this.validationMessage=message; }
  reportValidity() { return walk(this).every(n=>!n.validationMessage&&(!n.required||n.value)); }
}
const walk = node => [node,...node.children.flatMap(walk)];
const byAttr = (node,key,value) => walk(node).find(n=>n.attributes[key]===value);
const byName = (node,name) => walk(node).find(n=>n.name===name);
const byText = (node,text) => walk(node).find(n=>n.tagName==='button'&&n.textContent===text);
const submit = form => form.onsubmit({preventDefault(){}});
const change = (input,value) => {input.value=value;input.oninput?.();};
const heroes=[{seat:'p1',name:'Ash'},{seat:'p2',name:'Briar'}];
const finale=(stage='CLOSE')=>({phase:'PLAY',revision:8,seat:'p1',finale:{stage,heroes,signed:stage==='CLOSED'?['p1','p2']:[],
  words:stage==='CLOSE'?[]:[{seat:'p1',text:'<script>words stay a quote</script>'},{seat:'p2',text:''}],
  memories:[{seat:'p1',reply:'The road opened.',development:'The keeper remembered.'}],place:'Harbor',minute:42}});
const base=()=>({phase:'PLAY',revision:7,seat:'p1',company:{starter:'p1',premise:'Open world',heroes:heroes.map(h=>({seat:h.seat,character:h.name,basis:'FIGHTER'}))},
  world:{place:'Harbor',person:'Keeper',need:'Need',opening:'Opening',central:'Central',side:'Side'},recent:[],decisions:{},canFinish:true});
function context(view,locale='EN') {
  const nodes=new Map(['campaign-sheet','campaign-actions','stage','lang','title','campaign-status'].map(id=>[id,new Element('div')]));
  nodes.get('stage').append(nodes.get('campaign-sheet'));nodes.get('stage').append(nodes.get('campaign-actions'));
  const document={createElement:tag=>new Element(tag),documentElement:{},getElementById:id=>nodes.get(id),querySelector:()=>nodes.get('title'),addEventListener(){}};
  const state={locale,finale:{},speech:{},sheets:{},transfer:{},review:null,activityForm:{}},sent=[];
  const ctx={document,state,client:{view,loaded:true},send:(verb,input={})=>sent.push({verb,input})};
  ctx.draw=()=>renderCampaign(ctx);return {...ctx,nodes,sent};
}
for(const locale of ['RU','EN']){
  test(`${locale} finish is distinct from a harmless pause and never signs automatically`,()=>{
    const ctx=context(base(),locale);ctx.draw();const sheet=ctx.nodes.get('campaign-sheet');
    assert.equal(ctx.sent.length,0);assert.ok(byAttr(sheet,'data-finale-pause','').textContent.includes(words[locale].finalePause));
    const propose=byAttr(sheet,'data-action','finish');assert.equal(propose.textContent,words[locale].finalePropose);
    assert.ok(sheet.textContent.includes(words[locale].finaleProposalHelp));assert.equal(byAttr(sheet,'data-form','finale-sign'),undefined);
    propose.onclick();assert.deepEqual(ctx.sent,[{verb:'FINALE',input:{decision:'PROPOSE'}}]);
    ctx.client.view={...base(),canFinish:undefined};ctx.draw();assert.equal(byAttr(sheet,'data-action','finish'),undefined);
    assert.ok(byAttr(sheet,'data-finale-pause',''));
  });
  test(`${locale} finale has only personal consent and optional public final words`,()=>{
    const ctx=context(finale(),locale);ctx.draw();const sheet=ctx.nodes.get('campaign-sheet'),actions=ctx.nodes.get('campaign-actions');
    assert.equal(ctx.sent.length,0);assert.ok(sheet.textContent.includes(words[locale].finaleConsent));assert.ok(sheet.textContent.includes('Ash'));
    assert.ok(sheet.textContent.includes('Briar'));assert.ok(sheet.textContent.includes('The road opened.'));assert.ok(sheet.textContent.includes('The keeper remembered.'));
    for(const name of ['kind','next','classSkills','strength','goldCp'])assert.equal(byName(sheet,name),undefined);
    assert.equal(byText(actions,words[locale].CONTINUE),undefined);assert.equal(byText(actions,words[locale].refresh),undefined);
    const form=byAttr(sheet,'data-form','finale-sign'),input=byName(form,'words');
    assert.equal(input.required,false);assert.equal(input.maxLength,200);assert.equal(input.tagName,'textarea');
    assert.equal(input.rows,4);
    assert.equal(input.wrap,'soft');
    assert.equal(byAttr(actions,'data-action','finale-sign').attributes.form,form.id);
    assert.deepEqual(actions.children.map(n=>n.textContent),[words[locale].finaleSign,words[locale].finaleDecline]);
    assert.equal(byAttr(form,'data-finale-counter','').textContent,'0 / 200');
    assert.ok(form.textContent.includes(words[locale].finaleWordsHelp));submit(form);
    assert.deepEqual(ctx.sent,[{verb:'FINALE',input:{decision:'SIGN',words:''}}]);
    byAttr(actions,'data-action','finale-decline').onclick();assert.deepEqual(ctx.sent.at(-1),{verb:'FINALE',input:{decision:'DECLINE'}});
  });
  test(`${locale} final words trim, reject controls and UTF-16 overflow, preserve emoji and language redraw`,()=>{
    const ctx=context(finale(),locale);ctx.draw();let sheet=ctx.nodes.get('campaign-sheet'),form=byAttr(sheet,'data-form','finale-sign'),input=byName(form,'words');
    for(const text of ['x'.repeat(201),'😀'.repeat(101),'first\nsecond','first\rsecond','x\u0000y','x\u0085y','x\u200by','x\ud800y','x\u2028y']){
      change(input,text);submit(form);assert.equal(ctx.sent.length,0);assert.ok(input.validationMessage);
    }
    change(input,'  My words remain.  ');ctx.state.locale=locale==='RU'?'EN':'RU';ctx.draw();
    sheet=ctx.nodes.get('campaign-sheet');form=byAttr(sheet,'data-form','finale-sign');input=byName(form,'words');assert.equal(input.value,'  My words remain.  ');
    submit(form);assert.deepEqual(ctx.sent.at(-1),{verb:'FINALE',input:{decision:'SIGN',words:'My words remain.'}});
    change(input,'😀'.repeat(100));submit(form);assert.equal(ctx.sent.at(-1).input.words,'😀'.repeat(100));
    assert.equal(byAttr(form,'data-finale-counter','').textContent,'200 / 200');
    assert.equal(ctx.client.view.finale.signed.length,0,'client cannot change votes optimistically');
  });
  test(`${locale} completed chapter exposes saved quotes and only a reopening proposal`,()=>{
    const ctx=context(finale('CLOSED'),locale);ctx.draw();const sheet=ctx.nodes.get('campaign-sheet'),actions=ctx.nodes.get('campaign-actions');
    assert.ok(sheet.textContent.includes(words[locale].finaleClosed));assert.ok(sheet.textContent.includes('<script>words stay a quote</script>'));
    assert.equal(walk(sheet).find(n=>n.tagName==='details'&&n.children[0].textContent===words[locale].finaleMemories).open,true);
    assert.notEqual(walk(sheet).find(n=>n.tagName==='details'&&n.children[0].textContent===words[locale].finaleStatus).open,true);
    assert.equal(walk(sheet).some(n=>n.tagName==='script'),false);assert.equal(byName(sheet,'words'),undefined);
    assert.equal(byAttr(sheet,'data-form','finale-sign'),undefined);assert.equal(byAttr(actions,'data-action','finale-decline'),undefined);
    assert.deepEqual(actions.children.map(n=>n.textContent),[words[locale].finaleReopenProposal]);
    byAttr(actions,'data-action','finale-reopen').onclick();assert.deepEqual(ctx.sent,[{verb:'FINALE',input:{decision:'REOPEN'}}]);
  });
  test(`${locale} reopening preserves old quotes and signs with exactly empty words`,()=>{
    const ctx=context(finale('REOPEN'),locale);ctx.state.finale.words='stale previous words';ctx.draw();const sheet=ctx.nodes.get('campaign-sheet');
    assert.ok(sheet.textContent.includes(words[locale].finaleReopenConsent));assert.ok(sheet.textContent.includes('<script>words stay a quote</script>'));
    assert.equal(byName(sheet,'words'),undefined);submit(byAttr(sheet,'data-form','finale-sign'));
    assert.deepEqual(ctx.sent,[{verb:'FINALE',input:{decision:'SIGN',words:''}}]);
    ctx.client.view={phase:'HANDOFF',revision:9,seat:'p2'};ctx.draw();
    assert.equal(sheet.textContent.includes('Ash'),false);assert.equal(sheet.textContent.includes('Briar'),false);assert.equal(sheet.textContent.includes('Harbor'),false);
    assert.equal(sheet.textContent.includes('The road opened.'),false);assert.equal(byName(sheet,'words'),undefined);
    assert.deepEqual(ctx.nodes.get('campaign-actions').children.map(n=>n.textContent),[words[locale].reveal]);
  });
}
test('busy finale disables loaded form controls and preserves the typed quote for exact retry',()=>{
  const ctx=context(finale());ctx.draw();const sheet=ctx.nodes.get('campaign-sheet'),form=byAttr(sheet,'data-form','finale-sign');
  change(byName(form,'words'),'Still here.');ctx.client.busy=true;ctx.draw();assert.equal(byAttr(sheet,'data-form','finale-sign'),form);
  for(const node of walk(ctx.nodes.get('stage')).filter(n=>['button','input'].includes(n.tagName)))assert.equal(node.disabled,true);
  assert.equal(byName(form,'words').value,'Still here.');assert.equal(ctx.sent.length,0);
});
test('application clears optional final words on handoff and revision changes',async()=>{
  let current=finale();const ctx=context(current);
  const host={sessionStorage:{getItem:()=>null,setItem(){}},localStorage:{getItem:()=>null},crypto:globalThis.crypto,addEventListener(){},
    fetch:async()=>({ok:true,status:200,json:async()=>({status:200,view:current})})};
  const app=startCampaign(ctx.document,host);while(app.client.busy)await new Promise(resolve=>setImmediate(resolve));
  app.state.finale.words='Unsent private draft';current={phase:'HANDOFF',revision:9,seat:'p2'};
  await app.client.resume();assert.deepEqual(app.state.finale,{});assert.equal(ctx.nodes.get('campaign-sheet').textContent.includes('Unsent private draft'),false);
  current={...finale(),revision:10};await app.client.resume();assert.deepEqual(app.state.finale,{});
});
test('finale messages have equivalent RU/EN keys',()=>{
  const keys=locale=>Object.keys(words[locale]).filter(k=>k.startsWith('finale')).sort();assert.deepEqual(keys('RU'),keys('EN'));
  for(const locale of ['RU','EN'])for(const key of keys(locale))assert.ok(words[locale][key].trim());
});

for (const locale of ['RU','EN']) test(locale+' keeps each scene once in the answer, history and ending without rewriting its record',()=>{
  const reply=locale==='RU'?'Маяк ещё горит.':'The light still shines.';
  const gm=Object.freeze({kind:'SCENE',reply,development:' '+reply.normalize('NFD').replaceAll(' ','  ')+' '});
  const recent=[{hero:{seat:'p1',kind:'FREE',words:'…'},gm}];
  const active={...base(),answer:gm,recent};
  const closing=finale('CLOSED');
  closing.finale.memories=heroes.map(h=>({...gm,seat:h.seat}));
  for (const view of [active,closing]) {
    const raw=JSON.stringify(view);
    const ctx=context(view,locale);ctx.draw();
    const paragraphs=walk(ctx.nodes.get('campaign-sheet')).filter(n=>n.tagName==='p'
      && n.textContent.normalize('NFC').trim().replace(/\s+/gu,' ')===reply);
    assert.equal(paragraphs.length,2);
    assert.ok(paragraphs.every(n=>n.textContent===reply));
    assert.equal(JSON.stringify(view),raw);
  }
});
