import test from 'node:test';
import assert from 'node:assert/strict';
import {validateCampaignView} from '../src/browser/campaign-validation.mjs';
import {startCampaign} from '../src/browser/campaign.mjs';
import {campaignRequest} from '../src/browser/campaign-client.mjs';
import {context,walk,gameId} from './campaign-surge-fixture.mjs';

const article={RU:'Проверенная статья. 1к6. Страница 42. Ограничение реализации.',
  EN:'Reviewed article. 1d6. Page 42. Implementation limitation.'};
const base=()=>({phase:'PLAY',revision:7,seat:'p1',company:{starter:'p1',premise:'Fixture world',
  heroes:[{seat:'p1',character:'Hero',basis:'MONK'}]},
  world:{place:'Place',person:'Keeper',need:'Need',opening:'Opening',central:'Central',side:'Side'},recent:[],decisions:{}});
const projected=(source='RU')=>({...base(),answer:{kind:'ANSWER',reply:article[source],development:''},ruleAnswer:{...article}});
const invalid=view=>assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function start(view,locale,values=new Map()) {
  const ctx=context(view,locale),sent=[];
  ctx.document.addEventListener=()=>{};
  const host={sessionStorage:{getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)},
    localStorage:{getItem:()=>locale,setItem(){}},crypto:{getRandomValues:array=>array.fill(1)},addEventListener(){},
    fetch:async(_url,request)=>{sent.push(JSON.parse(request.body));return {ok:true,status:200,
      json:async()=>({status:200,view:structuredClone(view),gameId})};}};
  const app=startCampaign(ctx.document,host);while(app.client.busy) await tick();
  return {...app,nodes:ctx.nodes,sent,values};
}
const paragraphs=app=>walk(app.nodes.get('campaign-sheet')).filter(node=>node.tagName==='p').map(node=>node.textContent);

test('ruleAnswer is optional and accepts only a complete bounded bilingual ANSWER projection',()=>{
  assert.equal(validateCampaignView(base()).ruleAnswer,undefined);
  for(const locale of ['RU','EN']) {
    const view=projected(locale),before=structuredClone(view);assert.equal(validateCampaignView(view),view);assert.deepEqual(view,before);
    for(const size of [1,600]) {
      const bounded=projected(locale);bounded.ruleAnswer={RU:'Р'.repeat(size),EN:'E'.repeat(size)};
      bounded.answer.reply=bounded.ruleAnswer[locale];assert.equal(validateCampaignView(bounded),bounded);
    }
  }
});
test('ruleAnswer rejects malformed, partial, unbounded and expanded language objects',()=>{
  for(const ruleAnswer of [undefined,null,false,0,'article',[],{},[article.RU,article.EN],{RU:article.RU},{EN:article.EN},
    {...article,ru:article.RU},{...article,key:'monk'},{RU:0,EN:article.EN},{RU:article.RU,EN:null},
    {RU:article.RU,EN:article.RU},{RU:'',EN:article.EN},{RU:article.RU,EN:'  '},{RU:'Р'.repeat(601),EN:article.EN},{RU:article.RU,EN:'E'.repeat(601)}]) {
    invalid({...projected(),ruleAnswer});
  }
});
test('ruleAnswer requires exact original reply, ANSWER kind and empty development in PLAY',()=>{
  for(const answer of [undefined,null,{kind:'ANSWER',reply:article.RU},
    ...['ASK','RULE','SCENE'].map(kind=>({kind,reply:article.RU,development:''})),
    ...[' ',null,1,'A new event'].map(development=>({kind:'ANSWER',reply:article.RU,development})),
    ...[article.RU+' ',article.EN+' Extra.',article.RU.toLowerCase(),'«'+article.RU+'»','Unrelated prose']
      .map(reply=>({kind:'ANSWER',reply,development:''}))]) invalid({...projected(),answer});
  for(const phase of ['DRAFT','REJECTED','HANDOFF']) invalid({...projected(),phase});
});
for(const source of ['RU','EN']) for(const locale of ['RU','EN']) {
  test(source+' saved rule answer renders in '+locale+', switches and reopens without command or state mutation',async()=>{
    const view=projected(source),original=structuredClone(view),app=await start(view,locale),before=structuredClone(app.client.view);
    assert.ok(paragraphs(app).includes(article[locale]));assert.equal(paragraphs(app).includes(article[locale==='RU'?'EN':'RU']),false);
    assert.deepEqual(app.sent,[{}]);
    app.nodes.get('lang').onclick();const switched=locale==='RU'?'EN':'RU';
    assert.ok(paragraphs(app).includes(article[switched]));assert.equal(paragraphs(app).includes(article[locale]),false);
    app.nodes.get('lang').onclick();assert.ok(paragraphs(app).includes(article[locale]));
    assert.deepEqual(app.sent,[{}]);assert.deepEqual(app.client.view,before);assert.deepEqual(view,original);
    const reopened=await start(view,switched,app.values);assert.ok(paragraphs(reopened).includes(article[switched]));
    assert.deepEqual(reopened.sent,[{}]);assert.equal(reopened.client.view.revision,7);
  });
}
test('translated current card preserves original history, hero words and unprojected prose',()=>{
  const view=projected('RU');view.recent=[{hero:{seat:'p1',kind:'QUESTION',words:'My original question'},gm:{...view.answer}}];
  const before=structuredClone(view),ctx=context(view,'EN');ctx.draw();
  assert.ok(paragraphs(ctx).includes(article.EN));assert.ok(paragraphs(ctx).includes(article.RU));
  assert.ok(ctx.nodes.get('campaign-sheet').textContent.includes('My original question'));assert.deepEqual(view,before);
  for(const reply of [article.RU,'Authored free prose','Имя героя: Ника']) {
    const old={...base(),answer:{kind:'ANSWER',reply,development:''}},oldBefore=structuredClone(old),other=context(old,'EN');other.draw();
    assert.ok(paragraphs(other).includes(reply));assert.deepEqual(old,oldBefore);assert.deepEqual(other.sent,[]);
  }
});
test('handoff rejects either rule translation and removes the previously rendered article in both locales',()=>{
  for(const locale of ['RU','EN']) {
    const view=projected(locale),ctx=context(view,locale);ctx.draw();assert.ok(paragraphs(ctx).includes(article[locale]));
    ctx.client.view={phase:'HANDOFF',revision:8,seat:'p2'};
    assert.equal(validateCampaignView(ctx.client.view),ctx.client.view);
    invalid({...ctx.client.view,ruleAnswer:article});
    // Even an unvalidated fixture cannot make the renderer display a PLAY card behind the curtain.
    ctx.client.view.ruleAnswer=article;ctx.client.view.answer=view.answer;ctx.draw();
    const content=ctx.nodes.get('campaign-sheet').textContent;
    assert.equal(content.includes(article.RU),false);assert.equal(content.includes(article.EN),false);assert.deepEqual(ctx.sent,[]);
  }
});
test('actual response boundary rejects malformed ruleAnswer and translations leaked in HANDOFF',async()=>{
  for(const view of [{...projected(),ruleAnswer:{RU:article.RU}},
    {...projected(),answer:{kind:'ANSWER',reply:'Unrelated prose',development:''}},
    {phase:'HANDOFF',revision:8,seat:'p2',ruleAnswer:article}]) {
    await assert.rejects(campaignRequest({},async()=>({ok:true,status:200,
      json:async()=>({status:200,gameId,view})})),/INVALID_RESPONSE/);
  }
});
