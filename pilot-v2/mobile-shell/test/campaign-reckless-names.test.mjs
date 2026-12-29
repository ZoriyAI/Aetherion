import test from 'node:test';
import assert from 'node:assert/strict';
import {vocabulary,worldLabel,worldBookEntries} from '../src/browser/campaign-world-terms.mjs';
import {words} from '../src/browser/campaign-words.mjs';
import {commandFor,validateCampaignView,validateRecovery} from '../src/browser/campaign-client.mjs';
import {context,walk,operation,gameId} from './campaign-surge-fixture.mjs';
import {fixture} from './campaign-reckless-fixture.mjs';
import {classGuide} from '../src/browser/campaign-class-guide.mjs';
const node=(ctx,id)=>walk(ctx.nodes.get('campaign-sheet')).find(n=>n.id===id);
for(const locale of ['RU','EN']) {
  const canonical=locale==='RU'?'Безрассудная атака':'Reckless Attack',name=locale==='RU'?'Шаг навстречу буре':'Step into the storm';
  test(locale+' new optional world feature has a canonical identity and level-two book explanation',()=>{
    const dictionary=vocabulary(locale);assert.equal(dictionary.RECKLESS_ATTACK,canonical);
    const terms={locale,names:{RECKLESS_ATTACK:name}},before=structuredClone(terms);
    assert.equal(worldLabel(terms,locale,'RECKLESS_ATTACK'),name);
    assert.equal(worldLabel({locale,names:{}},locale,'RECKLESS_ATTACK'),canonical);
    assert.equal(worldLabel({locale:locale==='RU'?'EN':'RU',names:{RECKLESS_ATTACK:name}},locale,'RECKLESS_ATTACK'),canonical);
    const entry=worldBookEntries(terms,locale).find(value=>value.key==='RECKLESS_ATTACK');
    assert.equal(entry.category,'features');assert.equal(entry.name,name);assert.equal(entry.canonical,canonical);
    assert.match(entry.effect,locale==='RU'?/варвара со 2-го уровня/u:/Barbarian feature from level 2/u);
    assert.match(entry.effect,locale==='RU'?/Силы.*реакци/u:/Strength.*reactions/u);
    assert.match(entry.effect,locale==='RU'?/против вас.*преимущество/u:/against you.*Advantage/u);
    assert.deepEqual(terms,before);
    assert.ok(!classGuide('BARBARIAN',locale).terms.includes('RECKLESS_ATTACK'));
  });
  test(locale+' world and book names do not duplicate the choice heading or change orders',()=>{
    const view=fixture();view.company.worldTerms={locale,names:{RECKLESS_ATTACK:name}};
    const ctx=context(view,locale);ctx.draw();
    const choice=node(ctx,'reckless-choice'),field=choice.parent.parent;
    const legend=field.children.find(value=>value.tagName==='legend');
    assert.equal(legend.textContent,words[locale].recklessChoice);
    assert.notEqual(legend.textContent,choice.parent.textContent);
    assert.ok(choice.parent.textContent.includes(name));assert.ok(choice.parent.textContent.includes(canonical));
    assert.equal(node(ctx,'reckless-help').textContent,words[locale].recklessHelp);assert.deepEqual(ctx.sent,[]);
    ctx.state.bookNames=true;ctx.draw();assert.ok(!node(ctx,'reckless-choice').parent.textContent.includes(name));
    assert.equal(node(ctx,'reckless-choice').parent.textContent.trim(),canonical);assert.deepEqual(ctx.sent,[]);
    view.battle.legal=['END_TURN'];view.battle.reckless=true;ctx.state.bookNames=false;ctx.draw();
    assert.ok(ctx.nodes.get('campaign-sheet').textContent.includes(name));assert.equal(node(ctx,'reckless-choice'),undefined);
  });
  test(locale+' legacy dictionary remains readable and never grants a level-one choice',()=>{
    const view=fixture();view.company.worldTerms={locale,names:{RAGE:locale==='RU'?'Порыв силы':'Primal surge'}};
    assert.equal(validateCampaignView(view),view);const ctx=context(view,locale);ctx.draw();
    assert.equal(node(ctx,'reckless-choice').parent.textContent.trim(),canonical);
    Object.assign(view.growth,{level:1,mode:'LOCKED',gain:null});view.battle.legal=['STRIKE','END_TURN'];ctx.draw();assert.equal(node(ctx,'reckless-choice'),undefined);
    assert.equal(validateCampaignView(view),view);
    view.featureOptions=['RECKLESS_ATTACK'];assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
  });
}
test('Reckless Attack is never accepted as a personal level-one feature alias',()=>{
  const view=fixture();view.battle.legal=['END_TURN'];view.featureNames={RECKLESS_ATTACK:'An invented personal name'};
  assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
  delete view.featureNames;
  const input={featureNames:{RECKLESS_ATTACK:'An invented personal name'}};
  assert.throws(()=>commandFor(view,'SHEET',input,null,operation,gameId),/INVALID_COMMAND/);
  assert.throws(()=>validateRecovery({operation,expected:view.revision,seat:view.seat,verb:'SHEET',input,gameId}),/INVALID_RECOVERY/);
});
