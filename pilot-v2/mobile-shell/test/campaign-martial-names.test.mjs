import test from 'node:test';
import assert from 'node:assert/strict';
import {vocabulary,worldLabel,worldBookEntries} from '../src/browser/campaign-world-terms.mjs';
import {words} from '../src/browser/campaign-words.mjs';
import {actionDescription,actionSpeech,validAppearances} from '../src/browser/campaign-appearance.mjs';
import {commandFor,validateCampaignView,validateRecovery} from '../src/browser/campaign-client.mjs';
import {martialView} from './campaign-martial-fixture.mjs';
import {context,walk,operation,gameId} from './campaign-surge-fixture.mjs';
const keys=['MARTIAL_ARTS','FLURRY_OF_BLOWS'];
const surface={RU:{MARTIAL_ARTS:['Круг тишины','Спокойный жест направляет точный удар.'],FLURRY_OF_BLOWS:['Двойная волна','Два быстрых движения следуют друг за другом.']},
  EN:{MARTIAL_ARTS:['Quiet circle','A calm gesture directs a precise strike.'],FLURRY_OF_BLOWS:['Double wave','Two swift movements follow one another.']}};
function terms(locale){return {locale,names:Object.fromEntries(keys.map(key=>[key,surface[locale][key][0]])),appearances:Object.fromEntries(keys.map(key=>[key,surface[locale][key][1]]))};}
for(const locale of ['RU','EN'])for(const key of keys){
  test(locale+' '+key+' is an optional world entry with canonical explanation and no new choice',()=>{
    const world=terms(locale),before=structuredClone(world),dictionary=vocabulary(locale);
    assert.equal(typeof dictionary[key],'string');assert.ok(dictionary[key]);assert.equal(validAppearances(world),true);
    assert.equal(worldLabel(world,locale,key),surface[locale][key][0]);assert.equal(worldLabel({locale,names:{}},locale,key),dictionary[key]);
    const entry=worldBookEntries(world,locale).find(entry=>entry.key===key);
    assert.equal(entry.category,'features');assert.equal(entry.canonical,dictionary[key]);assert.equal(entry.name,surface[locale][key][0]);
    assert.equal(entry.appearance,surface[locale][key][1]);assert.ok(entry.effect);
    assert.doesNotMatch(entry.effect,locale==='RU'?/\p{Script=Latin}/u:/\p{Script=Cyrillic}/u);
    assert.deepEqual(world,before);
  });
  test(locale+' '+key+' resolved appearance, canonical toggle and voice retain exact public attack result',()=>{
    const view=martialView();view.company.worldTerms=terms(locale);view.actionTerm=key;
    Object.assign(view.battle,{hit:true,damage:7,legal:['END_TURN']});const before=structuredClone(view);
    validateCampaignView(view);
    assert.deepEqual(actionDescription(view,locale),{name:surface[locale][key][0],text:surface[locale][key][1]});
    const ctx=context(view,locale);ctx.draw();const text=ctx.nodes.get('campaign-sheet').textContent;
    assert.ok(text.includes(surface[locale][key][0]));assert.ok(text.includes(surface[locale][key][1]));
    assert.equal(actionSpeech(view,locale),surface[locale][key].join('. ')+(locale==='RU'?' Урон — 7.':' Damage — 7.'));
    ctx.state.bookNames=true;ctx.draw();assert.ok(ctx.nodes.get('campaign-sheet').textContent.includes(words[locale][key]));
    assert.deepEqual(view,before);assert.deepEqual(ctx.sent,[]);
    view.battle.hit=null;assert.equal(actionSpeech(view,locale),surface[locale][key].join('. '));
    view.battle.hit=false;assert.ok(actionSpeech(view,locale).endsWith(locale==='RU'?' Промах.':' A miss.'));
  });
  test(locale+' '+key+' never leaks through another locale, old world or closed handoff',()=>{
    const view=martialView();view.company.worldTerms=terms(locale);view.actionTerm=key;
    Object.assign(view.battle,{hit:true,damage:7,legal:['END_TURN']});
    const other=locale==='RU'?'EN':'RU';assert.equal(worldLabel(view.company.worldTerms,other,key),words[other][key]);
    assert.equal(actionDescription(view,other),null);assert.equal(actionSpeech(view,other),'');
    const ctx=context(view,locale);ctx.draw();ctx.client.view={phase:'HANDOFF',revision:view.revision+1,seat:'p1'};ctx.draw();
    assert.equal(ctx.nodes.get('campaign-sheet').textContent.includes(surface[locale][key][0]),false);
    assert.equal(actionSpeech({...view,phase:'HANDOFF'},locale),'');assert.equal(actionDescription({...view,phase:'HANDOFF'},locale),null);
    assert.throws(()=>validateCampaignView({phase:'HANDOFF',revision:9,seat:'p1',actionTerm:key}),/INVALID_RESPONSE/);
    const old=martialView();old.company.worldTerms={locale,names:{}};validateCampaignView(old);
    assert.equal(actionDescription(old,locale),null);assert.equal(actionSpeech(old,locale),'');
    const oldCtx=context(old,locale);oldCtx.draw();assert.deepEqual(oldCtx.sent,[]);
  });
}
test('world-only Monk surface keys cannot become personal features or change attack commands',()=>{
  for(const key of keys){
    const view=martialView();view.featureOptions=[key];assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
    delete view.featureOptions;view.featureNames={[key]:'Private substitute'};assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
    delete view.featureNames;const input={featureNames:{[key]:'Private substitute'}};
    assert.throws(()=>commandFor(view,'SHEET',input,null,operation,gameId),/INVALID_COMMAND/);
    assert.throws(()=>validateRecovery({operation,expected:view.revision,seat:view.seat,verb:'SHEET',input,gameId}),/INVALID_RECOVERY/);
  }
  const view=martialView(),before=structuredClone(view);view.company.worldTerms=terms('EN');
  const command=commandFor(view,'BATTLE',{order:'FLURRY_DEX_DIE'},null,operation,gameId);
  assert.deepEqual(command.input,{order:'FLURRY_DEX_DIE'});assert.deepEqual(view.battle,before.battle);
  view.company.worldTerms.names['weapon:longsword']='Steel arc';view.company.worldTerms.appearances['weapon:longsword']='A steel edge cuts through the air.';
  view.actionTerm='weapon:longsword';assert.equal(actionDescription(view,'EN').name,'Steel arc');
});
