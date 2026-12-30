import test from 'node:test';
import assert from 'node:assert/strict';
import {words} from '../src/browser/campaign-words.mjs';
import {termKey,vocabulary,worldLabel,worldBookEntries} from '../src/browser/campaign-world-terms.mjs';
import {filterWorldBook} from '../src/browser/campaign-world-book.mjs';
import {readySheetChoices} from '../src/browser/campaign-ability-defaults.mjs';
import {classSkillsFor,classSkillCount,sheetInput} from '../src/browser/campaign-sheet.mjs';
import {classGuide} from '../src/browser/campaign-class-guide.mjs';
import {context,surgeView,walk} from './campaign-surge-fixture.mjs';
import {bylinaNames} from './fixtures/campaign-bylina-names.mjs';
const rebuke='spell:hellish-rebuke';
const options=['spell:eldritch-blast','spell:poison-spray',rebuke];
const ready=(values,view={spellOptions:options})=>readySheetChoices(values,'WARLOCK',view,classSkillsFor('WARLOCK'),classSkillCount('WARLOCK'));
function draft(){
 const view=surgeView();
 for(const key of ['sheet','battle','growth','runtime'])delete view[key];
 view.company.heroes[0].basis='WARLOCK';view.spellOptions=[...options];view.selectedSpells=[];
 return view;
}
for(const locale of ['RU','EN']){
 test(locale+' reaction labels, reference and class guide preserve ADR mechanics',()=>{
  const t=words[locale];
  assert.equal(t[rebuke],t.HELLISH_REBUKE);assert.equal(t[rebuke+'Cost'],t.HELLISH_REBUKECost);
  assert.match(t.HELLISH_REBUKEHelp,/60/);assert.match(t.HELLISH_REBUKEHelp,/2[кd]10/u);
  assert.match(t.HELLISH_REBUKEHelp,locale==='RU'?/половину/:/half/);
  assert.match(t.HELLISH_REBUKECost,locale==='RU'?/Отказ не расходует/:/Declining spends neither/);
  assert.equal(termKey('HELLISH_REBUKE'),rebuke);assert.equal(vocabulary(locale)[rebuke],t[rebuke]);
  assert.ok(classGuide('WARLOCK',locale).terms.includes(rebuke));
  const entry=worldBookEntries(null,locale).find(item=>item.key===rebuke);
  assert.equal(entry.category,'spells');assert.match(entry.effect,/60/);assert.match(entry.effect,/2[кd]10/u);
  assert.match(entry.effect,locale==='RU'?/полученный урон|Полученный урон/:/Does not undo damage/);
 });
 test(locale+' unchanged 74-term world remains readable and may name the new reaction separately',()=>{
  const terms={locale,names:Object.fromEntries(Object.entries(bylinaNames(locale)).filter(([key])=>!['spell:ray-of-frost','spell:shocking-grasp'].includes(key)))};
  assert.equal(Object.keys(terms.names).filter(key=>!key.startsWith('class')).length,74);
  const before=JSON.stringify(terms),canonical=words[locale][rebuke];
  assert.equal(worldLabel(terms,locale,rebuke),canonical);
  assert.equal(worldLabel(terms,locale,'HELLISH_REBUKE'),canonical);
  assert.equal(worldBookEntries(terms,locale).find(item=>item.key===rebuke).canonical,canonical);
  assert.equal(JSON.stringify(terms),before);
  const name=locale==='RU'?'Огненное возмездие':'Ember Reprisal';
  const local={locale,names:{...terms.names,[rebuke]:name},appearances:{[rebuke]:locale==='RU'?'Искры следуют за ответным жестом.':'Embers follow a sharp answering gesture.'}};
  assert.equal(worldLabel(local,locale,'HELLISH_REBUKE'),name);
  const entry=worldBookEntries(local,locale).find(item=>item.key===rebuke);
  assert.equal(entry.name,name);assert.equal(entry.canonical,canonical);assert.ok(entry.appearance);
  assert.equal(filterWorldBook([entry],name).length,1);assert.equal(filterWorldBook([entry],canonical).length,1);
  assert.equal(worldLabel(local,locale==='RU'?'EN':'RU','HELLISH_REBUKE'),words[locale==='RU'?'EN':'RU'][rebuke]);
 });
 test(locale+' ready warlock recommends an editable server option and never grants it to an old sheet',()=>{
  const view=draft(),ctx=context(view,locale);ctx.draw();
  const content=ctx.nodes.get('campaign-sheet');
  let control=walk(content).find(node=>node.name==='spells'&&node.value===rebuke);
  assert.ok(control);assert.equal(control.checked,true);assert.ok(content.textContent.includes(words[locale][rebuke+'Cost']));
  assert.ok(content.textContent.includes(locale==='RU'?'Готовый вариант уже выбран':'A ready choice is selected'));
  assert.deepEqual(ctx.sent,[]);control.checked=false;control.onchange();
  assert.equal(ctx.state.sheets.p1.spells.includes(rebuke),false);
  ctx.draw();control=walk(content).find(node=>node.name==='spells'&&node.value===rebuke);assert.equal(control.checked,false);
  assert.equal(sheetInput(ctx.state.sheets.p1,options).spells.includes(rebuke),false);
  for(const input of walk(content).filter(node=>node.name==='spells')){input.checked=false;input.onchange();}
  assert.equal(Object.hasOwn(sheetInput(ctx.state.sheets.p1,options),'spells'),false);
  const fresh={};ready(fresh);assert.deepEqual(fresh.spells,options);
  assert.equal(fresh.spells.filter(id=>id===rebuke).length,1);
  for(const old of [{background:'SAGE',classSkills:['ARCANA','DECEPTION']},{background:'SAGE',classSkills:['ARCANA','DECEPTION'],spells:options.slice(0,2)},
    {background:'SAGE',classSkills:['ARCANA','DECEPTION'],spells:[]}]){
   ready(old);assert.equal(old.spells.includes(rebuke),false);
  }
  const restored={background:'SAGE',classSkills:['ARCANA','DECEPTION'],spells:[rebuke]};ready(restored);assert.deepEqual(restored.spells,[rebuke]);
 });
 test(locale+' selected reaction warns about occupied hands without preparing or casting it',()=>{
  const view=surgeView();view.sheet.shield=true;view.equippedWeapon={id:'weapon:dagger',instanceId:'item:'+ 'a'.repeat(32),ability:'DEX'};
  view.selectedSpells=[rebuke];view.spellOptions=[];
  const ctx=context(view,locale);ctx.draw();
  const warning=walk(ctx.nodes.get('campaign-sheet')).find(node=>node.attributes['data-spell-hands-warning']==='battle');
  assert.ok(warning);assert.ok(warning.textContent.includes(words[locale][rebuke]));assert.deepEqual(ctx.sent,[]);
 });
}
