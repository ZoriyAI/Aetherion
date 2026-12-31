import test from 'node:test';
import assert from 'node:assert/strict';
import {characterSheet,classSkillsFor,classSkillCount} from '../src/browser/campaign-sheet.mjs';
import {renderCampaign} from '../src/browser/campaign-view.mjs';
import {validateCampaignView,commandFor} from '../src/browser/campaign-client.mjs';
import {words,skills} from '../src/browser/campaign-words.mjs';
import {bylinaNames} from './fixtures/campaign-bylina-names.mjs';
import {vocabulary,worldLabel} from '../src/browser/campaign-world-terms.mjs';

// Minimal DOM port for exercising the production renderers and their event handlers under Node.
class Element {
  constructor(tag) { this.tagName = tag; this.children = []; this.listeners = {}; this.value = ''; this.attributes = {}; }
  append(node) {
    if (node.parent) node.parent.children = node.parent.children.filter(child => child !== node);
    this.children.push(node); node.parent = this;
  }
  replaceChildren() { for (const node of this.children) node.parent = null; this.children = []; this.text = ''; }
  set textContent(value) { this.replaceChildren(); this.text = String(value); }
  get textContent() { return (this.text ?? '') + this.children.map(node => node.textContent).join(' '); }
  setAttribute(key,value) { this.attributes[key] = value; }
  querySelectorAll(selector) { return walk(this).filter(node => selector.split(',').includes(node.tagName)); }
  addEventListener(key,fn) { (this.listeners[key] ??= []).push(fn); }
  setCustomValidity(message) { this.validationMessage = message; }
  reportValidity() {
    return walk(this).filter(node => ['input','select','textarea'].includes(node.tagName)).every(node => {
      if (node.validationMessage || node.required && !node.value) return false;
      if (node.tagName === 'select' && node.value && !node.children.some(option => option.value === node.value)) return false;
      return node.type !== 'number' || !node.value || Number.isInteger(Number(node.value))
        && Number(node.value) >= Number(node.min ?? -Infinity) && Number(node.value) <= Number(node.max ?? Infinity);
    });
  }
}
const walk = node => [node,...node.children.flatMap(walk)];
const inputs = (node,name) => walk(node).filter(item => item.tagName === 'input' && item.name === name);
const byName = (node,name) => walk(node).find(item => item.name === name);
const buttons = node => walk(node).filter(item => item.tagName === 'button');
const button = (node,label) => buttons(node).find(item => item.textContent === label);
function change(node,value) {
  if (node.type === 'checkbox') node.checked = value; else node.value = value;
  node.oninput?.(); node.onchange?.();
  for (let target=node;target;target=target.parent)for (const listener of target.listeners.change ?? []) listener();
}
const submit = form => form.onsubmit({preventDefault(){}});
const scores = {strength:15,dexterity:14,constitution:13,intelligence:12,wisdom:10,charisma:8};
const hero = basis => ({seat:'p1',character:'Hero',basis,skin:null});
const base = basis => ({phase:'PLAY',revision:2,seat:'p1',company:{starter:'p1',premise:'Open world',heroes:[hero(basis)]},
  world:{place:'Place',person:'Person',need:'Need',opening:'Opening',central:'Opportunity',side:'Other'},recent:[],decisions:{}});
const sheet = {...scores,classSkills:['ATHLETICS','PERCEPTION'],expertise:[],background:'SOLDIER',armor:null,shield:false,defense:'STANDARD',order:'NONE'};
const runtime = {currentHp:3,maxHp:11,tempHp:2,death:{successes:1,failures:2,stable:false,dead:false},conditions:['PRONE'],exhaustion:1,
  slots:[{circle:1,used:1,maximum:2,shortRestRecovery:0}],concentration:'spell:light',resources:[{pool:'ACTION',left:0,maximum:1}],
  movementLeft:15,availableHitDice:[10],lastLongRest:8};
function context(view,locale = 'EN',values = {}) {
  const nodes = new Map(['campaign-sheet','campaign-actions','stage','lang','title'].map(id => [id,new Element('div')]));
  const document = {createElement:tag => new Element(tag),documentElement:{},getElementById:id => nodes.get(id),querySelector:() => nodes.get('title')};
  const state = {locale,sheets:{p1:values},speech:{},transfer:{},review:null,activityForm:{}};
  const sent = [];
  const ctx = {document,state,client:{view,loaded:true},t:key => { assert.ok(Object.hasOwn(words[locale],key),key); return words[locale][key]; },send:(verb,input = {}) => sent.push({verb,input})};
  ctx.draw = () => renderCampaign(ctx);
  return {...ctx,sent,nodes};
}
const expected = {
  BARBARIAN:['ANIMAL_HANDLING','ATHLETICS','INTIMIDATION','NATURE','PERCEPTION','SURVIVAL'],
  BARD:skills,
  CLERIC:['HISTORY','INSIGHT','MEDICINE','PERSUASION','RELIGION'],
  DRUID:['ANIMAL_HANDLING','ARCANA','INSIGHT','MEDICINE','NATURE','PERCEPTION','RELIGION','SURVIVAL'],
  FIGHTER:['ACROBATICS','ANIMAL_HANDLING','ATHLETICS','HISTORY','INSIGHT','INTIMIDATION','PERCEPTION','PERSUASION','SURVIVAL'],
  MONK:['ACROBATICS','ATHLETICS','HISTORY','INSIGHT','RELIGION','STEALTH'],
  PALADIN:['ATHLETICS','INSIGHT','INTIMIDATION','MEDICINE','PERSUASION','RELIGION'],
  RANGER:['ANIMAL_HANDLING','ATHLETICS','INSIGHT','INVESTIGATION','NATURE','PERCEPTION','STEALTH','SURVIVAL'],
  ROGUE:['ACROBATICS','ATHLETICS','DECEPTION','INSIGHT','INTIMIDATION','INVESTIGATION','PERCEPTION','PERSUASION','SLEIGHT_OF_HAND','STEALTH'],
  SORCERER:['ARCANA','DECEPTION','INSIGHT','INTIMIDATION','PERSUASION','RELIGION'],
  WARLOCK:['ARCANA','DECEPTION','HISTORY','INTIMIDATION','INVESTIGATION','NATURE','RELIGION'],
  WIZARD:['ARCANA','HISTORY','INSIGHT','INVESTIGATION','MEDICINE','NATURE','RELIGION'],
};
const counts = {BARD:3,RANGER:3,ROGUE:4};
for (const locale of ['RU','EN']) for (const [basis,allowed] of Object.entries(expected)) {
  test(`${locale} ${basis} actual sheet controls expose legal choices and enforce the exact count`,() => {
    const ctx = context(base(basis),locale);
    const parent = new Element('div'); characterSheet(parent,ctx);
    const options = inputs(parent,'classSkills');
    assert.deepEqual(options.map(node => node.value).sort(),[...allowed].sort());
    const count = counts[basis] ?? 2;
    assert.equal(classSkillCount(basis),count);
    assert.ok(parent.textContent.includes(count + ' / ' + count));
    const form = walk(parent).find(node => node.tagName === 'form');
    assert.equal(walk(form).some(node => node.type === 'number'),false);
    options.forEach(node => change(node,false));
    change(byName(form,'background'),'SAGE'); change(byName(form,'defense'),'STANDARD');
    change(byName(form,'order'),basis === 'CLERIC' ? 'PROTECTOR' : basis === 'DRUID' ? 'WARDEN' : 'NONE');
    submit(form); assert.equal(ctx.sent.length,0);
    options.slice(0,count).forEach(node => change(node,true));
    if (basis === 'ROGUE') inputs(form,'expertise').slice(0,2).forEach(node => change(node,true));
    submit(form); assert.equal(ctx.sent.length,1);
    assert.equal(ctx.sent[0].verb,'SHEET');
    assert.deepEqual(ctx.sent[0].input.classSkills,options.slice(0,count).map(node => node.value));
    change(options[count],true); submit(form); assert.equal(ctx.sent.length,1);
    assert.ok(parent.textContent.includes((count + 1) + ' / ' + count));
  });
}
test('unknown class fails closed and hidden stale choices never reach the sheet command',() => {
  assert.throws(() => classSkillsFor('UNKNOWN'),/UNKNOWN_CLASS/);
  const ctx = context(base('UNKNOWN'));
  const parent = new Element('div'); characterSheet(parent,ctx);
  assert.equal(inputs(parent,'classSkills').length,0);
  assert.equal(button(parent,words.EN.saveSheet),undefined);
  assert.ok(parent.textContent.includes(words.EN.unknownClass));
  const stale = context(base('FIGHTER'),'EN',{...sheet,classSkills:['ARCANA','ATHLETICS','ATHLETICS','PERCEPTION'],expertise:['ARCANA']});
  characterSheet(new Element('div'),stale);
  assert.deepEqual(stale.state.sheets.p1.classSkills,['ATHLETICS','PERCEPTION']);
  assert.deepEqual(stale.state.sheets.p1.expertise,[]);
});
test('Rogue expertise follows current class proficiencies and background, pruning hidden selections',() => {
  const ctx = context(base('ROGUE'),'EN',{background:'SAGE',classSkills:['ACROBATICS','ATHLETICS','DECEPTION','PERCEPTION'],expertise:['ARCANA','PERCEPTION']});
  const parent = new Element('div'); characterSheet(parent,ctx);
  assert.ok(inputs(parent,'expertise').some(node => node.value === 'ARCANA' && node.checked));
  assert.equal(inputs(parent,'expertise').some(node => node.value === 'ANIMAL_HANDLING'),false);
  change(byName(parent,'background'),'CRIMINAL');
  assert.equal(inputs(parent,'expertise').some(node => node.value === 'ARCANA'),false);
  assert.ok(inputs(parent,'expertise').some(node => node.value === 'STEALTH'));
  assert.deepEqual(ctx.state.sheets.p1.expertise,['PERCEPTION']);
  change(inputs(parent,'classSkills').find(node => node.value === 'PERCEPTION'),false);
  assert.deepEqual(ctx.state.sheets.p1.expertise,[]);
});
const battle = {next:'p1',reaction:false,ended:false,round:2,distance:5,canAct:true,canMove:true,hit:null,damage:null,dice:[],legal:['STRIKE','END_TURN']};
for (const locale of ['RU','EN']) {
  test(`${locale} runtime is server-projected and combat buttons send only legal intent`,() => {
    const ctx = context({...base('FIGHTER'),sheet,runtime,battle},locale);
    ctx.draw();
    const content = ctx.nodes.get('campaign-sheet');
    const actions = ctx.nodes.get('campaign-actions');
    assert.ok(content.textContent.includes('3 / 11'));
    assert.ok(content.textContent.includes(words[locale].PRONE));
    assert.ok(content.textContent.includes(words[locale].exhaustion));
    assert.ok(byName(content,'words'));
    assert.equal(button(actions,words[locale].RETREAT),undefined);
    button(actions,words[locale].STRIKE).onclick();
    assert.deepEqual(ctx.sent,[{verb:'BATTLE',input:{order:'STRIKE'}}]);
    assert.equal(inputs(content,'currentHp').length,0);
  });
  test(`${locale} rest and activity use explicit confirmation, with required declared duel Speed`,() => {
    const ctx = context({...base('FIGHTER'),sheet,runtime,activity:{kind:'DUEL'}},locale); ctx.draw();
    const content = ctx.nodes.get('campaign-sheet');
    const speed = byName(content,'speed');
    assert.equal(speed.value,''); assert.equal(speed.required,true);
    assert.deepEqual(speed.children.map(node => node.value),['','30','35']);
    const form = walk(content).find(node => node.tagName === 'form' && byName(node,'speed'));
    submit(form); assert.equal(ctx.sent.length,0);
    change(speed,'35'); ctx.draw();
    const retainedForm = walk(content).find(node => node.tagName === 'form' && byName(node,'speed'));
    assert.equal(byName(retainedForm,'speed').value,'35'); submit(retainedForm);
    assert.deepEqual(ctx.sent,[{verb:'CONFIRM',input:{speed:35}}]);
    ctx.client.view = {...base('FIGHTER'),sheet,runtime:{...runtime,availableHitDice:[10,10]},rest:{canSpend:true,healed:0,face:null}}; ctx.draw();
    const actions = ctx.nodes.get('campaign-actions');
    const beforeRest = ctx.sent.length;
    assert.ok(button(actions,words[locale].REST_SPEND)); assert.ok(button(actions,words[locale].REST_FINISH));
    assert.equal(ctx.sent.length,beforeRest,'opening rest never spends a die');
    button(actions,words[locale].REST_SPEND).onclick();
    assert.deepEqual(ctx.sent.at(-1),{verb:'REST_SPEND',input:{}});
    ctx.client.view = {...ctx.client.view,runtime:{...runtime,availableHitDice:[10]},rest:{canSpend:true,healed:3,face:2}}; ctx.draw();
    assert.ok(button(actions,words[locale].REST_SPEND),'a second die is an explicit available choice');
    assert.ok(button(actions,words[locale].REST_FINISH),'the player may stop after the first die');
    const afterFirst = ctx.sent.length; ctx.draw(); assert.equal(ctx.sent.length,afterFirst);
    button(actions,words[locale].REST_SPEND).onclick();
    assert.equal(ctx.sent.length,afterFirst+1,'only the second explicit tap spends another die');
    ctx.client.view = {...ctx.client.view,runtime:{...runtime,availableHitDice:[]},rest:{canSpend:false,healed:6,face:2}}; ctx.draw();
    assert.equal(button(actions,words[locale].REST_SPEND),undefined);
    button(actions,words[locale].REST_FINISH).onclick();
    assert.deepEqual(ctx.sent.at(-1),{verb:'REST_FINISH',input:{}});
  });
}
test('NPC and reaction windows never choose automatically; ended battle restores ordinary controls',() => {
  const ctx = context({...base('FIGHTER'),sheet,runtime,battle:{...battle,next:'npc',legal:['TRUCE']}}); ctx.draw();
  const actions = ctx.nodes.get('campaign-actions');
  assert.equal(ctx.sent.length,0);
  assert.equal(button(actions,words.EN.TRUCE),undefined);
  button(actions,words.EN.NPC_STEP).onclick(); assert.deepEqual(ctx.sent.at(-1),{verb:'NPC_STEP',input:{}});
  ctx.client.view.battle = {...battle,next:'p1',reaction:true,legal:['ACCEPT','DECLINE']}; ctx.draw();
  assert.equal(button(actions,words.EN.NPC_STEP),undefined);
  button(actions,words.EN.declineReaction).onclick(); assert.deepEqual(ctx.sent.at(-1),{verb:'REACT',input:{accept:false}});
  button(actions,words.EN.acceptReaction).onclick(); assert.deepEqual(ctx.sent.at(-1),{verb:'REACT',input:{accept:true}});
  ctx.client.view.company.heroes.push({...hero('BARD'),seat:'p2'});
  ctx.client.view.battle = {...battle,ended:true,outcome:'TRUCE'}; ctx.draw();
  assert.ok(byName(ctx.nodes.get('campaign-sheet'),'next'));
  ctx.client.view = {phase:'HANDOFF',revision:3,seat:'p2'}; ctx.draw();
  assert.ok(!ctx.nodes.get('campaign-sheet').textContent.includes('3 / 11'));
  assert.deepEqual(buttons(actions).map(node => node.textContent),[words.EN.reveal]);
});
test('new activity verbs retain operation recovery and malformed runtime fails before rendering',() => {
  const view = {...base('FIGHTER'),sheet,runtime,battle};
  assert.equal(validateCampaignView(view),view);
  for (const verb of ['CONFIRM','REST_SPEND','NPC_STEP']) {
    assert.equal(commandFor(view,verb,{},null,'0'.repeat(32)).verb,verb);
  }
  assert.throws(() => commandFor(view,'REST_FINISH',{},null,'0'.repeat(32)),/INVALID_COMMAND/);
  assert.equal(commandFor({...view,rest:{canSpend:false,healed:0,face:null}},'REST_FINISH',{},null,'0'.repeat(32)).verb,'REST_FINISH');
  assert.equal(commandFor(view,'BATTLE',{order:'STRIKE'},null,'0'.repeat(32)).verb,'BATTLE');
  const reacting = {...view,battle:{...battle,reaction:true,legal:['ACCEPT','DECLINE']}};
  assert.equal(commandFor(reacting,'REACT',{accept:true},null,'0'.repeat(32)).verb,'REACT');
  for (const patch of [{currentHp:-1},{conditions:['UNKNOWN']},{resources:[{pool:'UNKNOWN',left:1,maximum:1}]},{exhaustion:null}]) {
    assert.throws(() => validateCampaignView({...view,runtime:{...runtime,...patch}}),/INVALID_RESPONSE/);
  }
  for (const key of ['runtime','rest','activity','battle']) {
    assert.throws(() => validateCampaignView({phase:'HANDOFF',revision:3,seat:'p2',[key]:null}),/INVALID_RESPONSE/);
  }
});

for (const locale of ['RU','EN']) {
  test(`${locale} hero turn accepts confirmed FREE speech and QUESTION while NPC and reaction wait`,() => {
    const ctx = context({...base('FIGHTER'),sheet,runtime,battle},locale); ctx.draw();
    const content = ctx.nodes.get('campaign-sheet');
    assert.deepEqual(byName(content,'kind').children.map(node => node.value),['FREE','QUESTION']);
    change(byName(content,'words'),'I approach without striking.');
    submit(walk(content).find(node => node.tagName === 'form' && byName(node,'words')));
    button(ctx.nodes.get('campaign-actions'),words[locale].confirm).onclick();
    assert.deepEqual(ctx.sent.at(-1),{verb:'SPEAK',input:{line:{seat:'p1',kind:'FREE',thread:null,words:'I approach without striking.'},confirmed:true}});
    ctx.state.review = null; ctx.client.view.battle = {...battle,next:'npc'}; ctx.draw();
    assert.equal(byName(content,'words'),undefined);
    assert.deepEqual(buttons(ctx.nodes.get('campaign-actions')).map(node => node.textContent),[words[locale].NPC_STEP]);
    assert.ok(button(content,words[locale].CONTINUE));
    ctx.client.view.battle = {...battle,reaction:true,legal:['ACCEPT','DECLINE']}; ctx.draw();
    assert.equal(byName(content,'words'),undefined);
    assert.deepEqual(buttons(ctx.nodes.get('campaign-actions')).map(node => node.textContent),[words[locale].acceptReaction,words[locale].declineReaction,words[locale].CONTINUE]);
    ctx.client.view = {...base('FIGHTER'),sheet,runtime,activity:{kind:'DUEL'}}; ctx.draw();
    assert.ok(content.textContent.includes(ctx.client.view.world.person));
    assert.ok(content.textContent.includes(words[locale].duelFacts));
  });
}

test('startCampaign clears all private drafts and DOM on HANDOFF and seat change via resume', async () => {
  const {startCampaign} = await import('../src/browser/campaign.mjs');
  const nodes = new Map(['campaign-sheet','campaign-actions','stage','lang','title'].map(id => [id,new Element('div')]));
  const doc = {
    createElement: tag => new Element(tag),
    documentElement: {},
    hidden: false,
    getElementById: id => nodes.get(id),
    querySelector: () => nodes.get('title'),
    addEventListener: () => {},
  };
  let nextView = {...base('FIGHTER'), revision: 2, seat: 'p1'};
  const host = {
    fetch: async () => ({ok: true, status: 200, json: async () => ({status: 200, view: nextView})}),
    crypto: {getRandomValues: arr => arr.fill(1)},
    addEventListener: () => {},
  };
  const {client, state} = startCampaign(doc, host);
  await new Promise(resolve => setTimeout(resolve, 10));
  state.speech.words = 'Secret p1 draft';
  state.sheets.p1 = {strength: 15};
  state.transfer.next = 'p2';
  state.review = {seat:'p1',kind:'FREE',words:'Secret review'};
  state.reviewRevision = 2;
  state.edits = {premise:'Secret edit'};
  state.activityForm = {speed:'35'};
  state.growthStyle = {seat:'p1',revision:2,fightingStyle:'GREAT_WEAPON_FIGHTING'};
  nextView = {phase: 'HANDOFF', revision: 3, seat: 'p2'};
  await client.resume();
  assert.deepEqual(state.speech, {});
  assert.deepEqual(state.sheets, {});
  assert.deepEqual(state.transfer, {});
  assert.equal(state.review,null);
  assert.equal(state.reviewRevision,null);
  assert.deepEqual(state.edits,{});
  assert.deepEqual(state.activityForm,{});
  assert.equal(state.growthStyle,null);
  assert.equal(nodes.get('campaign-sheet').textContent.includes('Secret'),false);
  assert.deepEqual(buttons(nodes.get('campaign-actions')).map(node => node.textContent),[words.RU.reveal]);
  state.speech = {words:'Secret curtain draft'};
  state.sheets.p2 = {weapon:'weapon:dagger',weaponAbility:'DEX'};
  state.review = {seat:'p2',kind:'FREE',words:'Secret curtain review'};
  state.reviewRevision = 3;
  nextView = {...base('FIGHTER'),revision:4,seat:'p2',company:{...base('FIGHTER').company,
    heroes:[hero('FIGHTER'),{...hero('BARD'),seat:'p2'}]}};
  await client.resume();
  assert.equal(state.speech.words,undefined);
  assert.equal(state.sheets.p2.weapon ?? '', '');
  assert.equal(state.review,null);
  assert.equal(nodes.get('campaign-sheet').textContent.includes('Secret'),false);
});

const weaponOptions = [{id:'weapon:dagger',finesse:true},{id:'weapon:longsword',finesse:false}];
for (const locale of ['RU','EN']) {
  test(`${locale} existing sheet requires explicit weapon ability, preserves choices across redraw and omits unarmed fields`,() => {
    const ctx = context({...base('FIGHTER'),weaponOptions},locale,{...sheet});
    ctx.draw();
    const content = ctx.nodes.get('campaign-sheet');
    let form = walk(content).find(node => node.tagName === 'form' && byName(node,'weapon'));
    assert.deepEqual(byName(form,'weapon').children.map(node => node.value),['','weapon:dagger','weapon:longsword']);
    assert.equal(byName(form,'weapon').value,'');
    assert.equal(byName(form,'weaponAbility'),undefined);
    assert.ok(content.textContent.includes(words[locale]['weapon:dagger']));
    change(byName(form,'weapon'),'weapon:dagger');
    assert.equal(byName(form,'weaponAbility').value,'');
    assert.deepEqual(byName(form,'weaponAbility').children.map(node => node.value),['','STR','DEX']);
    submit(form); assert.equal(ctx.sent.length,0);
    change(byName(form,'weaponAbility'),'DEX');
    ctx.state.locale = locale === 'RU' ? 'EN' : 'RU'; ctx.draw();
    form = walk(content).find(node => node.tagName === 'form' && byName(node,'weapon'));
    assert.equal(byName(form,'weaponAbility').value,'DEX');
    submit(form);
    assert.deepEqual(ctx.sent.at(-1),{verb:'SHEET',input:{...sheet,strength:17,dexterity:15,intelligence:8,charisma:12,standardArray:[15,14,13,8,10,12],weapon:'weapon:dagger',weaponAbility:'DEX'}});
    change(byName(form,'weapon'),'weapon:longsword');
    assert.equal(byName(form,'weaponAbility').value,'');
    assert.deepEqual(byName(form,'weaponAbility').children.map(node => node.value),['','STR']);
    submit(form); assert.equal(ctx.sent.length,1);
    change(byName(form,'weaponAbility'),'STR'); submit(form);
    assert.equal(ctx.sent.at(-1).input.weaponAbility,'STR');
    change(byName(form,'weapon'),''); submit(form);
    assert.equal(byName(form,'weaponAbility'),undefined);
    assert.deepEqual(ctx.sent.at(-1),{verb:'SHEET',input:{...sheet,strength:17,dexterity:15,intelligence:8,charisma:12,standardArray:[15,14,13,8,10,12]}});
  });
  test(`${locale} equipped identity and one-handed grip survive reload projection and combat preserves weapon intent`,() => {
    const equippedWeapon = {id:'weapon:dagger',ability:'DEX',instanceId:'campaign-p1-weapon'};
    const view = {...base('FIGHTER'),sheet,runtime,weaponOptions,equippedWeapon,battle:{...battle,legal:['WEAPON','STRIKE','END_TURN']}};
    assert.equal(validateCampaignView(view),view);
    const ctx = context(view,locale); ctx.draw();
    const content = ctx.nodes.get('campaign-sheet'), actions = ctx.nodes.get('campaign-actions');
    assert.ok(content.textContent.includes(words[locale]['weapon:dagger']));
    assert.ok(content.textContent.includes(words[locale].weaponGrip));
    assert.equal(byName(content,'weapon'),undefined);
    assert.equal(ctx.sent.length,0);
    button(actions,words[locale].WEAPON).onclick();
    assert.deepEqual(ctx.sent.at(-1),{verb:'BATTLE',input:{order:'WEAPON'}});
    change(byName(content,'words'),locale === 'RU' ? 'Ударяю кинжалом противника.' : 'I strike the foe with my dagger.');
    submit(walk(content).find(node => node.tagName === 'form' && byName(node,'words')));
    button(actions,words[locale].confirm).onclick();
    assert.equal(ctx.sent.at(-1).verb,'SPEAK');
    assert.equal(ctx.sent.at(-1).input.line.kind,'FREE');
    ctx.state.review = null;
    ctx.client.view.battle = {...battle,reaction:true,legal:['ACCEPT','ACCEPT_WEAPON','DECLINE']}; ctx.draw();
    assert.deepEqual(buttons(actions).map(node => node.textContent),[words[locale].acceptReaction,words[locale].acceptWeaponReaction,words[locale].declineReaction,words[locale].CONTINUE]);
    button(actions,words[locale].acceptWeaponReaction).onclick();
    assert.deepEqual(ctx.sent.at(-1),{verb:'REACT',input:{accept:true,weapon:true}});
    button(actions,words[locale].acceptReaction).onclick();
    assert.deepEqual(ctx.sent.at(-1),{verb:'REACT',input:{accept:true}});
    ctx.client.view.battle.legal = ['ACCEPT','DECLINE']; ctx.draw();
    assert.equal(button(actions,words[locale].acceptWeaponReaction),undefined);
    button(actions,words[locale].declineReaction).onclick();
    assert.deepEqual(ctx.sent.at(-1),{verb:'REACT',input:{accept:false}});
    ctx.client.view = {phase:'HANDOFF',revision:3,seat:'p2'}; ctx.draw();
    assert.equal(content.textContent.includes(words[locale]['weapon:dagger']),false);
    assert.equal(content.textContent.includes(words[locale].weaponGrip),false);
  });
  test(`${locale} a review from another seat at the same revision never appears or sends`,() => {
    const view = {...base('FIGHTER'),sheet,company:{...base('FIGHTER').company,heroes:[hero('FIGHTER'),{...hero('BARD'),seat:'p2'}]}};
    const ctx = context(view,locale);
    ctx.state.review = {seat:'p2',kind:'FREE',thread:null,words:'PRIVATE-OLD-SEAT-REVIEW'};
    ctx.state.reviewRevision = view.revision; ctx.draw();
    assert.equal(ctx.state.review,null);
    assert.equal(ctx.nodes.get('campaign-sheet').textContent.includes('PRIVATE-OLD-SEAT-REVIEW'),false);
    assert.equal(button(ctx.nodes.get('campaign-actions'),words[locale].confirm),undefined);
    assert.deepEqual(ctx.sent,[]);
  });
}

const groupPeople = ['Person','Scout','Ferrier'].map(person => ({person,need:person === 'Person' ? 'Need' : 'Other need',down:false,wounded:false}));
function groupView() {
  const view = {...base('FIGHTER'),sheet,people:groupPeople};
  view.company.heroes.push({seat:'p2',character:'Companion',basis:'BARD'});
  return view;
}
const groupProposal = {kind:'DUEL',person:'Person',group:{primary:'resident:opening',options:[{id:'resident:second',name:'Scout'},{id:'resident:third',name:'Ferrier'}],invitees:['p2']}};
for (const locale of ['RU','EN']) {
  test(`${locale} group combat is opt-in, includes primary and preserves legacy duel confirmation`,() => {
    const ctx = context({...groupView(),activity:groupProposal},locale); ctx.draw();
    const content = ctx.nodes.get('campaign-sheet'), form = walk(content).find(node => node.tagName === 'form');
    const extras = inputs(form,'opponents');
    assert.deepEqual(extras.map(node => node.checked),[false,false]);
    const confirm = button(form,words[locale].confirmGroup);
    confirm.onclick(); assert.equal(ctx.sent.length,0);
    change(byName(form,'speed'),'35');
    submit(form); assert.deepEqual(ctx.sent.pop(),{verb:'CONFIRM',input:{speed:35}});
    confirm.onclick(); assert.deepEqual(ctx.sent.pop(),{verb:'CONFIRM',input:{speed:35,opponents:['resident:opening']}});
    change(extras[1],true); confirm.onclick();
    assert.deepEqual(ctx.sent.pop(),{verb:'CONFIRM',input:{speed:35,opponents:['resident:opening','resident:third']}});
    ctx.client.view.activity = {...groupProposal,group:{...groupProposal.group,invitees:[]}};
    ctx.state.activityForm = {}; ctx.draw();
    const soloForm = walk(content).find(node => node.tagName === 'form');
    const soloConfirm = button(soloForm,words[locale].confirmGroup);
    assert.equal(soloConfirm.disabled,true); change(byName(soloForm,'speed'),'30');
    soloConfirm.onclick(); assert.equal(ctx.sent.length,0);
    change(inputs(soloForm,'opponents')[0],true); assert.equal(soloConfirm.disabled,false);
    soloConfirm.onclick(); assert.deepEqual(ctx.sent.pop(),{verb:'CONFIRM',input:{speed:30,opponents:['resident:opening','resident:second']}});
  });
  test(`${locale} rally offers only explicit participation and CONTINUE, HANDOFF stays private`,() => {
    const ctx = context({...groupView(),seat:'p2',rally:{starter:'p1',opponents:['Person','Ferrier']}},locale); ctx.draw();
    const content = ctx.nodes.get('campaign-sheet'), actions = ctx.nodes.get('campaign-actions');
    assert.equal(byName(content,'words'),undefined); assert.equal(byName(content,'next'),undefined);
    assert.deepEqual(buttons(actions).map(node => node.textContent),[words[locale].CONTINUE,words[locale].declineCombat]);
    const form = walk(content).find(node => node.tagName === 'form');
    submit(form); assert.equal(ctx.sent.length,0);
    change(byName(form,'speed'),'30'); submit(form);
    assert.deepEqual(ctx.sent.pop(),{verb:'CONFIRM',input:{join:true,speed:30}});
    button(actions,words[locale].declineCombat).onclick(); assert.deepEqual(ctx.sent.pop(),{verb:'CONFIRM',input:{join:false}});
    button(actions,words[locale].CONTINUE).onclick(); assert.deepEqual(ctx.sent.pop(),{verb:'CONTINUE',input:{}});
    ctx.client.view = {phase:'HANDOFF',revision:3,seat:'p2'}; ctx.draw();
    assert.deepEqual(buttons(actions).map(node => node.textContent),[words[locale].reveal]);
    assert.equal(content.textContent.includes('Ferrier'),false);
    assert.equal(content.textContent.includes('Companion'),false);
  });
  test(`${locale} target orders show exact public names and cost, forwarded without client mechanics`,() => {
    const members = [{id:'p1',name:'Hero',x:0,y:0,down:false},{id:'p2',name:'Companion',x:0,y:-5,down:true},
      {id:'resident:opening',name:'Person',x:5,y:0,down:false},{id:'resident:third',name:'Ferrier',x:5,y:-5,down:false}];
    const legal = ['STRIKE:resident:third','WEAPON:resident:opening','APPROACH:resident:third','RETREAT:resident:opening','CURE:p2','END_TURN'];
    const ctx = context({...groupView(),battle:{...battle,person:'Person',members,acting:'p1',legal}},locale); ctx.draw();
    const content = ctx.nodes.get('campaign-sheet'), actions = ctx.nodes.get('campaign-actions');
    for (const order of legal) {
      const action = order.split(':')[0], target = order.slice(order.indexOf(':') + 1);
      const control = buttons(actions).find(node => node.textContent.startsWith(words[locale][action]) && (!order.includes(':') || node.textContent.includes(members.find(member => member.id === target).name)));
      assert.ok(control,order); control.onclick(); assert.deepEqual(ctx.sent.pop(),{verb:'BATTLE',input:{order}});
      if (action === 'CURE') { assert.ok(control.textContent.includes(words[locale].cureCost)); assert.equal(control.attributes['aria-describedby'],'cure-cost cure-explicit'); }
    }
    assert.ok(content.textContent.includes('-5')); assert.ok(content.textContent.includes(words[locale].combatMembers));
    assert.equal(button(actions,words[locale].CONTINUE),undefined);
    button(content,words[locale].CONTINUE).onclick(); assert.deepEqual(ctx.sent.pop(),{verb:'CONTINUE',input:{}});
    ctx.client.view.battle = {...ctx.client.view.battle,next:'npc',acting:'resident:third',legal:['TRUCE']}; ctx.draw();
    assert.ok(content.textContent.includes('Ferrier'));
    button(actions,words[locale].NPC_STEP).onclick(); assert.deepEqual(ctx.sent.pop(),{verb:'NPC_STEP',input:{}});
  });
}

test('group healing never infers another hero HP from the current hero resources',() => {
  const ctx = context({...groupView(),runtime:{...runtime,currentHp:11,maxHp:11},battle:{...battle,person:'Person',acting:'p1',
    members:[{id:'p1',name:'Hero',x:0,y:0,down:false},{id:'p2',name:'Companion',x:0,y:5,down:true},{id:'resident:opening',name:'Person',x:5,y:0,down:false}],legal:['CURE:p2']}},'EN');
  ctx.draw();
  assert.equal(ctx.nodes.get('campaign-sheet').textContent.includes(words.EN.cureFullHp),false);
  assert.ok(ctx.nodes.get('campaign-sheet').textContent.includes(words.EN.cureTargetExplicit));
});

const masteryTraining = {limit:2,options:[{id:'weapon:dagger',mastery:'NICK'},{id:'weapon:mace',mastery:'SAP'},
  {id:'weapon:shortsword',mastery:'VEX'}],selected:[]};
const carriedPack = () => ({items:[{instanceId:'issued-dagger',id:'weapon:dagger',ability:'DEX',finesse:true,held:true},
  {instanceId:'issued-mace',id:'weapon:mace',ability:'STR',finesse:false,held:false}],recipients:[{seat:'p2',name:'Companion'}],offer:null});
for (const locale of ['RU','EN']) {
  test(`${locale} optional mastery choices retain arbitrary distinct selection up to server limit and disclose Nick`,() => {
    const ctx=context({...base('FIGHTER'),training:masteryTraining},locale,{...sheet});ctx.draw();
    const content=ctx.nodes.get('campaign-sheet');
    let form=walk(content).find(node => node.tagName === 'form' && byName(node,'masteries'));
    const choices=inputs(form,'masteries');
    assert.ok(content.textContent.includes(words[locale].NICKHelp));
    submit(form);assert.equal(Object.hasOwn(ctx.sent.at(-1).input,'masteries'),false);
    change(choices[2],true);change(choices[0],true);
    assert.equal(choices[1].disabled,true);submit(form);
    assert.deepEqual(ctx.sent.at(-1).input.masteries,['weapon:dagger','weapon:shortsword']);
    ctx.state.locale=locale === 'RU' ? 'EN' : 'RU';ctx.draw();
    form=walk(content).find(node => node.tagName === 'form' && byName(node,'masteries'));
    assert.deepEqual(inputs(form,'masteries').filter(input => input.checked).map(input => input.value),['weapon:dagger','weapon:shortsword']);
    change(inputs(form,'masteries')[0],false);assert.equal(inputs(form,'masteries')[1].disabled,false);
  });
  test(`${locale} own pack forms require deliberate ability and recipient and preserve exact weapon instance`,() => {
    const ctx=context({...groupView(),pack:carriedPack()},locale);ctx.draw();
    const content=ctx.nodes.get('campaign-sheet');
    const rows=walk(content).filter(node => node.tagName === 'fieldset' && byName(node,'ability'));
    assert.equal(rows.length,2);
    const equip=walk(rows[1]).find(node => node.tagName === 'form' && byName(node,'ability'));
    assert.deepEqual(byName(equip,'ability').children.map(node => node.value),['','STR']);
    submit(equip);assert.equal(ctx.sent.length,0);change(byName(equip,'ability'),'STR');submit(equip);
    assert.deepEqual(ctx.sent.pop(),{verb:'GEAR',input:{action:'EQUIP',instanceId:'issued-mace',ability:'STR'}});
    button(rows[0],words[locale].stowWeapon).onclick();
    assert.deepEqual(ctx.sent.pop(),{verb:'GEAR',input:{action:'STOW',instanceId:'issued-dagger'}});
    const offer=walk(rows[0]).find(node => node.tagName === 'form' && byName(node,'to'));
    submit(offer);assert.equal(ctx.sent.length,0);change(byName(offer,'to'),'p2');submit(offer);
    assert.deepEqual(ctx.sent.pop(),{verb:'GEAR',input:{action:'OFFER',instanceId:'issued-dagger',to:'p2'}});
    ctx.client.view.battle={...battle,person:'Person'};ctx.draw();assert.equal(byName(content,'to'),undefined);assert.equal(byName(content,'ability'),undefined);
  });
  test(`${locale} incoming offer is exclusive, uses hero name and clears all weapon content behind HANDOFF`,() => {
    const ctx=context({...groupView(),pack:{...carriedPack(),offer:{from:'p2',name:'Companion',instanceId:'offered-mace',id:'weapon:mace'}}},locale);ctx.draw();
    const content=ctx.nodes.get('campaign-sheet'),actions=ctx.nodes.get('campaign-actions');
    assert.ok(content.textContent.includes('Companion'));
    assert.ok(content.textContent.includes(words[locale]['weapon:mace']));
    assert.equal(content.textContent.includes('offered-mace'),false);
    assert.equal(byName(content,'words'),undefined);assert.equal(byName(content,'next'),undefined);assert.equal(byName(content,'to'),undefined);
    assert.deepEqual(buttons(actions).map(node => node.textContent),[words[locale].CONTINUE,words[locale].acceptGear,words[locale].declineGear]);
    for (const [key,action] of [['acceptGear','ACCEPT'],['declineGear','DECLINE']]) {
      button(actions,words[locale][key]).onclick();assert.deepEqual(ctx.sent.pop(),{verb:'GEAR',input:{action,instanceId:'offered-mace'}});
    }
    ctx.client.view={phase:'HANDOFF',revision:3,seat:'p2'};ctx.draw();
    assert.equal(content.textContent.includes('Companion'),false);assert.equal(content.textContent.includes(words[locale]['weapon:mace']),false);
    assert.deepEqual(buttons(actions).map(node => node.textContent),[words[locale].reveal]);
  });
  test(`${locale} mastery attacks and reactions forward server legal choices with public target names and timed descriptions`,() => {
    const members=[{id:'p1',name:'Hero',x:0,y:0,down:false},{id:'resident:opening',name:'Person',x:5,y:0,down:false,prone:true}];
    const legal=['WEAPON:resident:opening','SAP:resident:opening','VEX:resident:opening','SLOW:resident:opening','PUSH5:resident:opening','PUSH10:resident:opening','TOPPLE:resident:opening'];
    const ctx=context({...groupView(),battle:{...battle,person:'Person',members,acting:'p1',legal,effects:[{source:'p1',target:'resident:opening',mastery:'SAP'}]}},locale);ctx.draw();
    const content=ctx.nodes.get('campaign-sheet'),actions=ctx.nodes.get('campaign-actions');
    assert.ok(content.textContent.includes(words[locale].SAPHelp));assert.ok(content.textContent.includes(words[locale].PRONE));
    assert.equal(content.textContent.includes('resident:opening'),false);
    for (const order of legal) {
      const control=buttons(actions).find(node => node.textContent.startsWith(words[locale][order.split(':')[0]]) && node.textContent.includes('Person'));
      assert.ok(control,order);control.onclick();assert.deepEqual(ctx.sent.pop(),{verb:'BATTLE',input:{order}});
    }
    ctx.client.view.battle={...ctx.client.view.battle,reaction:true,legal:['ACCEPT_WEAPON','ACCEPT_SAP','ACCEPT_VEX','ACCEPT_SLOW','ACCEPT_TOPPLE','DECLINE']};ctx.draw();
    assert.ok(content.textContent.includes(words[locale].TOPPLEHelp));
    for (const mastery of ['SAP','VEX','SLOW','TOPPLE']) {
      button(actions,words[locale]['ACCEPT_'+mastery]).onclick();
      assert.deepEqual(ctx.sent.pop(),{verb:'REACT',input:{accept:true,weapon:true,mastery}});
    }
    button(actions,words[locale].acceptWeaponReaction).onclick();assert.deepEqual(ctx.sent.pop(),{verb:'REACT',input:{accept:true,weapon:true}});
  });
}

for (const locale of ['RU','EN']) {
  test(`${locale} starting money is optional and class equipment choices remain mutually exclusive`,() => {
    const view={...base('FIGHTER'),startingGold:{classCp:15500,backgroundCp:5000},weaponOptions:[{id:'weapon:dagger',finesse:true}]};
    const ctx=context(view,locale,{...sheet});ctx.draw();const content=ctx.nodes.get('campaign-sheet');
    const form=walk(content).find(node=>node.tagName==='form' && byName(node,'classGold'));
    const gold=byName(form,'classGold'),background=byName(form,'backgroundGold');
    assert.equal(gold.checked,false);assert.equal(background.checked,false);assert.ok(content.textContent.includes('15500'));
    change(byName(form,'armor'),'LEATHER');assert.equal(gold.disabled,true);change(byName(form,'armor'),'');assert.equal(gold.disabled,false);
    change(byName(form,'shield'),true);assert.equal(gold.disabled,true);change(byName(form,'shield'),false);
    change(byName(form,'weapon'),'weapon:dagger');assert.equal(gold.disabled,true);change(byName(form,'weaponAbility'),'DEX');
    change(background,true);submit(form);assert.equal(ctx.sent.at(-1).input.backgroundGold,true);assert.equal(ctx.sent.at(-1).input.weapon,'weapon:dagger');
    assert.equal(Object.hasOwn(ctx.sent.at(-1).input,'classGold'),false);
    change(byName(form,'weapon'),'');change(gold,true);for(const key of ['weapon','armor','shield'])assert.equal(byName(form,key).disabled,true);
    submit(form);assert.equal(ctx.sent.at(-1).input.classGold,true);assert.equal(ctx.sent.at(-1).input.backgroundGold,true);
    change(gold,false);change(background,false);submit(form);
    assert.equal(Object.hasOwn(ctx.sent.at(-1).input,'classGold'),false);assert.equal(Object.hasOwn(ctx.sent.at(-1).input,'backgroundGold'),false);
    change(gold,true);ctx.state.locale=locale==='RU'?'EN':'RU';ctx.draw();assert.equal(byName(content,'classGold').checked,true);
    ctx.client.view={...view,startingGold:undefined};ctx.draw();assert.equal(byName(content,'classGold'),undefined);assert.equal(ctx.state.sheets.p1.classGold,undefined);
  });
  test(`${locale} purchase shows exact seller, price and remainder and never confirms automatically`,() => {
    const offer={kind:'BUY',person:'Person',seller:'resident:opening',weapon:'weapon:dagger',priceCp:200};
    const ctx=context({...base('FIGHTER'),sheet,purseCp:500,activity:offer},locale);ctx.draw();
    const content=ctx.nodes.get('campaign-sheet'),actions=ctx.nodes.get('campaign-actions');assert.deepEqual(ctx.sent,[]);
    for(const text of [words[locale].priceCp,'200','300',words[locale].buyHelp,'Person',words[locale]['weapon:dagger']])assert.ok(content.textContent.includes(text),text);
    assert.equal(byName(content,'words'),undefined);assert.equal(button(actions,words[locale].confirmBuy).disabled,false);
    button(actions,words[locale].confirmBuy).onclick();assert.deepEqual(ctx.sent.pop(),{verb:'CONFIRM',input:{seller:'resident:opening',weapon:'weapon:dagger',priceCp:200}});
    button(actions,words[locale].cancel).onclick();assert.deepEqual(ctx.sent.pop(),{verb:'CANCEL',input:{}});
    ctx.client.view.purseCp=199;ctx.draw();assert.ok(content.textContent.includes(words[locale].insufficientFunds));assert.equal(button(actions,words[locale].confirmBuy).disabled,true);
    button(actions,words[locale].confirmBuy).onclick();assert.deepEqual(ctx.sent,[]);
    ctx.client.view={phase:'HANDOFF',revision:3,seat:'p2'};ctx.draw();
    for(const key of ['priceCp','purseCp','remainingCp','BUY'])assert.equal(content.textContent.includes(words[locale][key]),false);
    assert.equal(content.textContent.includes('Person'),false);assert.deepEqual(buttons(actions).map(node=>node.textContent),[words[locale].reveal]);
  });
}

for (const locale of ['RU','EN']) {
  test(`${locale} WALK personal vote after reveal needs no pending, names route/time and offers genuine refusal`,()=>{
    const activity={kind:'WALK',from:'Place',to:'Orchard',feet:300,pace:'FAST',minutes:0,seconds:45,starter:'p1',returning:false};
    const view={...groupView(),seat:'p2',activity,pending:null,battle:{...battle,person:'Person',ended:true,reaction:true,outcome:'TRUCE',legal:['ACCEPT']}};
    assert.equal(validateCampaignView(view),view);
    const ctx=context(view,locale);ctx.draw();const content=ctx.nodes.get('campaign-sheet'),actions=ctx.nodes.get('campaign-actions');
    for(const text of ['Place','Orchard','300','0:45','Hero',words[locale].walkPaceFAST,words[locale].walkEffectFAST,words[locale].walkScope,words[locale].walkConsent,words[locale].walkHelp])assert.ok(content.textContent.includes(text),text);
    assert.equal(byName(content,'words'),undefined);assert.equal(byName(content,'next'),undefined);assert.equal(byName(content,'speed'),undefined);assert.equal(byName(content,'strength'),undefined);
    assert.deepEqual(buttons(actions).map(node=>node.textContent),[words[locale].declineWalk,words[locale].confirmWalk]);
    button(actions,words[locale].confirmWalk).onclick();assert.deepEqual(ctx.sent.pop(),{verb:'CONFIRM',input:{}});
    button(actions,words[locale].declineWalk).onclick();assert.deepEqual(ctx.sent.pop(),{verb:'CANCEL',input:{}});
    ctx.state.locale=locale==='RU'?'EN':'RU';ctx.draw();assert.ok(content.textContent.includes(words[ctx.state.locale].walkConsent));
    ctx.client.view={phase:'HANDOFF',revision:5,seat:'p1'};ctx.draw();
    for(const text of ['Orchard','0:45','Hero',words[locale].walkConsent])assert.equal(content.textContent.includes(text),false);
    assert.deepEqual(buttons(actions).map(node=>node.textContent),[words[ctx.state.locale].reveal]);
    button(actions,words[ctx.state.locale].reveal).onclick();assert.deepEqual(ctx.sent.pop(),{verb:'REVEAL',input:{}});
  });
  for(const [pace,minutes,seconds] of [['SLOW',1,30],['NORMAL',1,0],['FAST',0,45]])test(`${locale} ${pace} WALK renders the server time and conditional effects for both participants`,()=>{
    const activity={kind:'WALK',from:'Place',to:'Orchard',feet:300,pace,minutes,seconds,starter:'p1',returning:false};
    const ctx=context({...groupView(),activity,pending:null},locale);
    for(const seat of ['p1','p2']){
      ctx.client.view={...ctx.client.view,seat,revision:seat==='p1'?4:6};ctx.draw();
      const content=ctx.nodes.get('campaign-sheet'),actions=ctx.nodes.get('campaign-actions');
      assert.ok(content.textContent.includes(minutes+':'+String(seconds).padStart(2,'0')));
      for(const key of ['walkDuration','walkPace','walkPace'+pace,'walkEffect'+pace,'walkScope'])assert.ok(content.textContent.includes(words[locale][key]),key);
      for(const key of ['confirmWalk','declineWalk']){
        const control=button(actions,words[locale][key]);
        assert.equal(control.attributes['aria-describedby'],'journey-effect journey-scope journey-help');
        for(const id of control.attributes['aria-describedby'].split(' '))assert.ok(walk(content).some(node=>node.id===id));
      }
      assert.deepEqual(ctx.sent,[]);
      ctx.client.view={phase:'HANDOFF',revision:5,seat:'p2'};ctx.draw();
      assert.equal(content.textContent.includes(words[locale]['walkEffect'+pace]),false);
      ctx.client.view={...groupView(),activity,pending:null};
    }
  });
  test(`${locale} AID quotes original words and exact recipient, discloses no rewards or resources and never auto-confirms`,()=>{
    const pending={seat:'p1',kind:'FREE',words:'I gather the fallen parcels.'};
    const ctx=context({...base('FIGHTER'),activity:{kind:'AID',person:'Person',recipient:'resident:opening',words:pending.words},pending},locale);ctx.draw();
    const content=ctx.nodes.get('campaign-sheet'),actions=ctx.nodes.get('campaign-actions');
    for(const text of ['Person',pending.words,words[locale].aidHelp,words[locale].aidAdvice])assert.ok(content.textContent.includes(text),text);
    assert.equal(content.textContent.includes('resident:opening'),false);assert.equal(ctx.sent.length,0);assert.equal(byName(content,'words'),undefined);assert.equal(byName(content,'strength'),undefined);
    assert.deepEqual(buttons(actions).map(node=>node.textContent),[words[locale].declineAid,words[locale].confirmAid]);
    button(actions,words[locale].confirmAid).onclick();assert.deepEqual(ctx.sent.pop(),{verb:'CONFIRM',input:{}});
    button(actions,words[locale].declineAid).onclick();assert.deepEqual(ctx.sent.pop(),{verb:'CANCEL',input:{}});
  });
}

for (const locale of ['RU','EN']) {
  test(`${locale} parley quotes exact words and recipient in exclusive decision card with accessible cost`,()=>{
    const parley={kind:'INFLUENCE',person:'Scout',words:'  Please stop charging us.\nNo further payment. <script>literal</script>  ',ceasefire:false};
    const ctx=context({...groupView(),battle:null,pending:null,activity:null,parley},locale);ctx.draw();
    const content=ctx.nodes.get('campaign-sheet'),actions=ctx.nodes.get('campaign-actions');
    assert.equal(validateCampaignView(ctx.client.view),ctx.client.view);
    for(const text of ['Hero','Scout',parley.words,words[locale].parleyInfluenceHelp,words[locale].parleyInfluenceCost,words[locale].parleyRequest])assert.ok(content.textContent.includes(text),text);
    assert.equal(walk(content).find(node=>node.tagName==='blockquote').textContent,parley.words);
    for(const name of ['words','next','speed','strength','ability','to'])assert.equal(byName(content,name),undefined);
    assert.deepEqual(buttons(actions).map(node=>node.textContent),[words[locale].CONTINUE,words[locale].cancelParley,words[locale].confirmParley]);
    assert.deepEqual(ctx.sent,[]);
    for(const [key,verb]of [['confirmParley','CONFIRM'],['cancelParley','CANCEL']]){
      const control=button(actions,words[locale][key]);assert.equal(control.attributes['aria-describedby'],'parley-help parley-cost');
      for(const id of control.attributes['aria-describedby'].split(' '))assert.ok(walk(content).some(node=>node.id===id));
      control.onclick();assert.deepEqual(ctx.sent.pop(),{verb,input:{}});
    }
    ctx.state.locale=locale==='RU'?'EN':'RU';ctx.draw();assert.ok(content.textContent.includes(words[ctx.state.locale].parleyInfluenceCost));assert.deepEqual(ctx.sent,[]);
    ctx.client.view={phase:'HANDOFF',revision:3,seat:'p2'};ctx.draw();
    for(const text of ['Scout',parley.words,'Hero',words[locale].parleyInfluenceCost])assert.equal(content.textContent.includes(text),false);
    assert.deepEqual(buttons(actions).map(node=>node.textContent),[words[ctx.state.locale].reveal]);
  });
  test(`${locale} parley truce vote names current hero and offers personal agreement or refusal without spending`,()=>{
    const parley={kind:'TRUCE_VOTE',person:'Person',words:'Let us stop fighting.',ceasefire:true};
    const ctx=context({...groupView(),seat:'p2',battle:null,pending:null,activity:null,parley},locale);ctx.draw();
    const content=ctx.nodes.get('campaign-sheet'),actions=ctx.nodes.get('campaign-actions');
    for(const text of ['Companion',parley.words,words[locale].parleyVoteHelp,words[locale].parleyVoteCost,words[locale].parleyCeasefire])assert.ok(content.textContent.includes(text),text);
    assert.equal(content.textContent.includes(words[locale].parleyInfluenceCost),false);
    assert.deepEqual(buttons(actions).map(node=>node.textContent),[words[locale].CONTINUE,words[locale].declineParleyVote,words[locale].confirmParleyVote]);
    for(const [key,verb]of [['confirmParleyVote','CONFIRM'],['declineParleyVote','CANCEL'],['CONTINUE','CONTINUE']]){button(actions,words[locale][key]).onclick();assert.deepEqual(ctx.sent.pop(),{verb,input:{}});}
    assert.equal(byName(content,'words'),undefined);assert.equal(byName(content,'strength'),undefined);
  });
  test(`${locale} own active combat supports free SPEAK and still shows NPC answer after Influence`,()=>{
    const ctx=context({...groupView(),battle:{...battle,person:'Person'}},locale);ctx.draw();
    const content=ctx.nodes.get('campaign-sheet'),actions=ctx.nodes.get('campaign-actions');
    const form=walk(content).find(node=>node.tagName==='form'&&byName(node,'words'));
    assert.ok(form);assert.deepEqual(byName(form,'kind').children.map(node=>node.value),['FREE','QUESTION']);
    const wordsText='I appeal to the scout: please reconsider the toll.';change(byName(form,'words'),wordsText);submit(form);
    button(actions,words[locale].confirm).onclick();
    assert.deepEqual(ctx.sent.pop(),{verb:'SPEAK',input:{line:{seat:'p1',kind:'FREE',thread:null,words:wordsText},confirmed:true}});
    const reply='The scout refuses. The fight continues.';ctx.state.review=null;ctx.client.view={...groupView(),revision:3,battle:{...battle,person:'Person',canAct:false},answer:{kind:'SCENE',reply,development:''}};ctx.draw();
    assert.ok(content.textContent.includes(reply));assert.ok(content.textContent.includes(words[locale].battle));
    assert.ok(button(actions,words[locale].STRIKE));
    ctx.client.view.battle.reaction=true;ctx.client.view.battle.legal=['ACCEPT','DECLINE'];ctx.draw();assert.equal(byName(content,'words'),undefined);
    ctx.client.view.battle.reaction=false;ctx.client.view.battle.next='npc';ctx.draw();assert.equal(byName(content,'words'),undefined);
  });
}

for (const locale of ['RU','EN']) {
  test(`${locale} HIRE uses the existing private activity surface with exact day, asset and price`,()=>{
    const contact='service:'+'c'.repeat(32);
    const offer={kind:'HIRE',contact,witness:'Private recommender',person:'Private provider',work:'Pilot the boat',asset:'Provider boat',rate:'SKILLED',priceCp:200};
    const ctx=context({...base('FIGHTER'),sheet,purseCp:500,activity:offer},locale);ctx.draw();
    const content=ctx.nodes.get('campaign-sheet'),actions=ctx.nodes.get('campaign-actions');
    for(const value of [offer.witness,offer.person,offer.work,offer.asset,words[locale].HIRE_SKILLED,words[locale].hirePriceCp,words[locale].hireDay,words[locale].hireAssetHelp,words[locale].hirePrivate,'200','300'])assert.ok(content.textContent.includes(value),value);
    assert.deepEqual(ctx.sent,[]);assert.equal(byName(content,'words'),undefined);assert.equal(byName(content,'next'),undefined);
    const confirm=button(actions,words[locale].confirmHire);assert.equal(confirm.disabled,false);assert.equal(confirm.attributes['aria-describedby'],'hire-day hire-help');
    confirm.onclick();assert.deepEqual(ctx.sent.pop(),{verb:'CONFIRM',input:{contact,priceCp:200}});
    button(actions,words[locale].cancel).onclick();assert.deepEqual(ctx.sent.pop(),{verb:'CANCEL',input:{}});
    ctx.client.view.purseCp=199;ctx.draw();assert.ok(content.textContent.includes(words[locale].insufficientFunds));
    assert.equal(button(actions,words[locale].confirmHire).disabled,true);button(actions,words[locale].confirmHire).onclick();assert.deepEqual(ctx.sent,[]);
    ctx.client.view={phase:'HANDOFF',revision:3,seat:'p2'};ctx.draw();
    for(const value of [offer.witness,offer.person,offer.work,offer.asset,words[locale].HIRE,words[locale].hireDay,words[locale].hirePriceCp,words[locale].purseCp])assert.equal(content.textContent.includes(value),false,value);
    assert.deepEqual(buttons(actions).map(node=>node.textContent),[words[locale].reveal]);
  });
  test(`${locale} FAVOR states no payment and never invents an absent wallet or asset`,()=>{
    const contact='service:'+'d'.repeat(32);
    const offer={kind:'HIRE',contact,witness:'Keeper',person:'Helper',work:'Carry supplies',asset:'',rate:'FAVOR',priceCp:0};
    const ctx=context({...base('FIGHTER'),sheet,activity:offer},locale);ctx.draw();
    const content=ctx.nodes.get('campaign-sheet'),actions=ctx.nodes.get('campaign-actions');
    for(const key of ['HIRE_FAVOR','hireFavorHelp','hireDay'])assert.ok(content.textContent.includes(words[locale][key]),key);
    for(const key of ['purseCp','remainingCp','missingCp','hireAsset','hireAssetHelp','hireHelp'])assert.equal(content.textContent.includes(words[locale][key]),false,key);
    assert.equal(button(actions,words[locale].confirmFavor).disabled,false);button(actions,words[locale].confirmFavor).onclick();
    assert.deepEqual(ctx.sent.pop(),{verb:'CONFIRM',input:{contact,priceCp:0}});
  });
}

for (const locale of ['RU','EN']) test(`${locale} personal service list reuses disclosure, exact numbers and page controls without duplicate latest receipts`,()=>{
  const entry={kind:'WORK',number:2,person:'Worker Two',work:'Arrange records',place:'Port',minute:6,remainingMinutes:10,beneficiary:'Keeper',minutes:10,status:'RUNNING'};
  const hires=Array.from({length:5},(_,i)=>({kind:'HIRE',number:i+1,person:'Worker '+i,work:'Attend lamps',place:'Port',minute:1,remainingMinutes:i?1400:0,priceCp:20}));
  const ctx=context({...base('FIGHTER'),sheet,serviceLog:{page:1,pages:2,total:7,running:1,entries:[entry,...hires]},lastWork:entry,lastHire:hires[1]},locale);
  const reads=[];ctx.client.servicePage=async page=>reads.push(page);ctx.draw();
  const record=walk(ctx.nodes.get('campaign-sheet')).find(node=>node.id==='service-record');assert.equal(record.tagName,'details');
  assert.ok(record.textContent.includes(words[locale].serviceLog));assert.ok(record.textContent.includes(words[locale].WORK_RUNNING));
  assert.equal(record.textContent.split('Worker Two').length-1,1);assert.equal(walk(record).filter(node=>node.attributes['data-service-kind']).length,6);
  const prev=walk(record).find(node=>node.id==='service-page-prev'),next=walk(record).find(node=>node.id==='service-page-next');
  assert.equal(prev.disabled,true);assert.equal(next.disabled,false);next.onclick();assert.deepEqual(reads,[2]);
  assert.ok(record.textContent.includes(words[locale].serviceNumber+' 2'));record.open=true;record.ontoggle();assert.equal(ctx.client.serviceOpen,true);
  ctx.client.view={...ctx.client.view,serviceLog:{page:2,pages:2,total:7,running:1,entries:[{...entry,status:'DONE',remainingMinutes:0}]}};ctx.draw();
  const second=walk(ctx.nodes.get('campaign-sheet')).find(node=>node.id==='service-record');assert.equal(second.open,true);
  assert.ok(second.textContent.includes(words[locale].WORK_DONE));assert.equal(second.textContent.includes(words[locale].workLeft),false);
  ctx.client.serviceFault='offline';ctx.client.serviceTarget=1;ctx.draw();
  const retry=walk(ctx.nodes.get('campaign-sheet')).find(node=>node.id==='service-page-retry');assert.ok(retry);retry.onclick();assert.deepEqual(reads,[2,1]);
  ctx.client.view={phase:'HANDOFF',revision:5,seat:'p2'};ctx.draw();assert.equal(ctx.nodes.get('campaign-sheet').textContent.includes('Worker'),false);assert.equal(walk(ctx.nodes.get('campaign-sheet')).some(node=>node.id==='service-record'),false);
});

for (const locale of ['RU','EN']) test(`${locale} growth shows active hero and shared evidence with explicit fixed or server roll choices`,() => {
  const g={level:1,mode:'CHOOSE',die:10,modifier:1,fixedGain:7,evidence:'The crossing was restored peacefully.',face:null,gain:null};
  const ctx=context({...base('FIGHTER'),sheet,runtime:{...runtime,availableHitDice:[10,10],slots:[{circle:1,used:1,maximum:3,shortRestRecovery:0}]},growth:g},locale);
  const content=ctx.nodes.get('campaign-sheet'),actions=ctx.nodes.get('campaign-actions');
  const growthButton=action=>walk(actions).find(node=>node.attributes['data-action']==='growth-'+action);
  ctx.draw(); assert.deepEqual(ctx.sent,[]);
  assert.ok(content.textContent.includes('Hero')); assert.ok(content.textContent.includes(g.evidence));
  assert.ok(content.textContent.includes(words[locale].growthBoundary)); assert.ok(content.textContent.includes('+7'));
  assert.ok(growthButton('fixed')); assert.ok(growthButton('roll')); assert.equal(growthButton('review'),undefined);
  assert.ok(growthButton('fixed').textContent.includes('Hero · +7'));
  assert.ok(growthButton('roll').textContent.includes(locale === 'RU' ? 'Hero · 1к10' : 'Hero · 1d10'));
  growthButton('fixed').onclick(); growthButton('roll').onclick();
  assert.deepEqual(ctx.sent,[{verb:'GROWTH',input:{decision:'FIXED'}},{verb:'GROWTH',input:{decision:'ROLL'}}]);
  const count=ctx.sent.length; ctx.draw(); assert.equal(ctx.sent.length,count);
  for(const mode of ['WAIT','LOCKED','EARNED','REVIEW']){
    ctx.client.view={...ctx.client.view,growth:{...g,mode,level:mode==='EARNED'?2:1,evidence:['WAIT','REVIEW'].includes(mode)?null:g.evidence,gain:mode==='EARNED'?3:null,face:mode==='EARNED'?2:null}};ctx.draw();
    assert.ok(content.textContent.includes(words[locale]['growth'+mode]));assert.equal(Boolean(growthButton('review')),mode==='REVIEW');
    assert.equal(growthButton('fixed'),undefined);assert.equal(growthButton('roll'),undefined);
  }
  growthButton('review').onclick();assert.deepEqual(ctx.sent.at(-1),{verb:'GROWTH',input:{decision:'REVIEW'}});
  ctx.client.view={phase:'HANDOFF',revision:6,seat:'p2'};ctx.draw();
  assert.equal(content.textContent.includes(g.evidence),false);assert.equal(content.textContent.includes(words[locale].growthTitle),false);
});
for (const locale of ['RU','EN']) test(`${locale} bard selects two expertise skills explicitly`,() => {
  const growth={level:2,mode:'EARNED',die:8,modifier:0,fixedGain:5,evidence:'The bridge opened.',face:null,gain:5,
    expertiseOptions:['HISTORY','INSIGHT','PERCEPTION']};
  const ctx=context({...base('BARD'),sheet,growth},locale);
  ctx.draw();
  const content=ctx.nodes.get('campaign-sheet');
  const form=walk(content).find(node=>node.tagName==='form' && button(node,words[locale].growthExpertiseSave));
  const choices=walk(form).filter(node=>node.type==='checkbox');
  const save=button(form,words[locale].growthExpertiseSave);
  assert.equal(save.disabled,true);
  change(choices[0],true); change(choices[1],true); assert.equal(save.disabled,false);
  change(choices[2],true); assert.equal(save.disabled,true);
  change(choices[2],false); submit(form);
  assert.deepEqual(ctx.sent,[{verb:'GROWTH',input:{decision:'EXPERTISE',skills:['HISTORY','INSIGHT']}}]);
});
test('level-two runtime accepts two Hit Dice, three ordinary slots and two pact slots recovering two',()=>{
  for(const slots of [[{circle:1,used:1,maximum:3,shortRestRecovery:0}],[{circle:1,used:2,maximum:2,shortRestRecovery:2}]]){
    const view={...base('WARLOCK'),sheet,runtime:{...runtime,availableHitDice:[8,8],slots}};
    assert.equal(validateCampaignView(view),view);
    const ctx=context(view);ctx.draw();const text=ctx.nodes.get('campaign-sheet').textContent;
    assert.ok(text.includes('8 · 8'));assert.ok(text.includes(slots[0].used+' / '+slots[0].maximum));
  }
  assert.throws(()=>validateCampaignView({...base('WARLOCK'),sheet,runtime:{...runtime,slots:[{circle:1,used:3,maximum:2,shortRestRecovery:2}]}}),/INVALID_RESPONSE/);
});

for (const locale of ['RU','EN']) test(`${locale} short rest can stop after the first die without automatically spending the second`,()=>{
  const ctx=context({...base('FIGHTER'),sheet,runtime:{...runtime,availableHitDice:[10]},rest:{canSpend:true,healed:3,face:2}},locale);
  ctx.draw();const actions=ctx.nodes.get('campaign-actions');assert.ok(button(actions,words[locale].REST_SPEND));
  ctx.draw();assert.deepEqual(ctx.sent,[]);button(actions,words[locale].REST_FINISH).onclick();
  assert.deepEqual(ctx.sent,[{verb:'REST_FINISH',input:{}}]);
  assert.deepEqual(ctx.client.view.runtime.availableHitDice,[10]);
});
test('growth dictionaries contain equivalent complete keys',()=>{
  const keys=locale=>Object.keys(words[locale]).filter(key=>key.startsWith('growth')).sort();
  assert.deepEqual(keys('RU'),keys('EN'));for(const locale of ['RU','EN'])for(const key of keys(locale))assert.ok(words[locale][key].trim());
});

for (const locale of ['RU','EN']) test(locale+' combat and reaction take precedence over deferred growth', () => {
  const growth = {level:1,mode:'LOCKED',die:10,modifier:1,fixedGain:7,evidence:null,face:null,gain:null};
  for (const reaction of [false,true]) {
    const combat = {...battle,reaction,legal:reaction ? ['ACCEPT','DECLINE'] : ['STRIKE','END_TURN']};
    const ctx = context({...base('FIGHTER'),sheet,runtime,battle:combat,growth},locale);
    ctx.draw();
    const nodes = walk(ctx.nodes.get('campaign-sheet'));
    const heading = nodes.findIndex(n => n.tagName === 'h3' && n.textContent === words[locale].battle);
    const growthIndex = nodes.findIndex(n => n.id === 'growth-record');
    assert.ok(heading >= 0 && growthIndex > heading);
    assert.equal(nodes.filter(n => n.id === 'growth-record').length,1);
    const buttons = walk(ctx.nodes.get('campaign-actions')).filter(n => n.tagName === 'button');
    assert.equal(buttons[0].textContent,words[locale][reaction ? 'acceptReaction' : 'STRIKE']);
    assert.equal(buttons.filter(n => n.textContent === words[locale].CONTINUE).length,reaction ? 1 : 0);
    assert.equal(nodes.filter(n => n.tagName==='button' && n.textContent===words[locale].CONTINUE).length,reaction ? 0 : 1);
    assert.deepEqual(ctx.sent,[]);
  }
});

for (const locale of ['RU','EN']) for (const basis of Object.keys(expected)) {
  test(`${locale} ${basis} accepts the ready sheet with no manual field entry`,() => {
    const ctx=context(base(basis),locale),parent=new Element('div');characterSheet(parent,ctx);
    const form=walk(parent).find(node=>node.tagName==='form');
    assert.equal(form.reportValidity(),true);assert.equal(ctx.sent.length,0);
    assert.equal(walk(form).some(node=>node.type==='number'),false);
    submit(form);assert.equal(ctx.sent.length,1);
    assert.deepEqual(ctx.sent[0].input.standardArray,ctx.state.sheets.p1.abilityDraft.base);
    assert.equal(ctx.sent[0].input.classSkills.length,classSkillCount(basis));
  });
}
for(const locale of ['RU','EN'])test(`${locale} ability swaps, bonus modes, background change, reset and locale redraw remain legal`,()=>{
  const ctx=context(base('WIZARD'),locale);ctx.draw();const parent=ctx.nodes.get('campaign-sheet');
  let values=ctx.state.sheets.p1;
  change(byName(parent,'strength'),'15');
  assert.deepEqual(values.abilityDraft.base,[15,12,13,8,14,10]);
  assert.equal(byName(parent,'intelligence').value,'8');
  change(byName(parent,'abilityBonusMode'),'THREE_ONES');
  assert.deepEqual([values.constitution,values.intelligence,values.wisdom],[14,9,15]);
  change(byName(parent,'background'),'ACOLYTE');
  assert.ok(['intelligence','wisdom','charisma'].includes(values.abilityDraft.primary));
  const prior=values.abilityDraft.primary;change(byName(parent,'abilityBonussecondary'),prior);
  assert.notEqual(values.abilityDraft.primary,values.abilityDraft.secondary);
  const priorBase=[...values.abilityDraft.base];ctx.state.locale=locale==='RU'?'EN':'RU';ctx.draw();
  assert.deepEqual(values.abilityDraft.base,priorBase);
  const reset=buttons(parent).find(node=>Object.hasOwn(node.attributes,'data-ability-reset'));reset.onclick();
  assert.deepEqual(values.abilityDraft.base,[8,12,13,15,14,10]);
  assert.equal(values.background,'ACOLYTE');
  change(byName(parent,'strength'),'10000');assert.equal(values.strength,8);
  assert.equal(byName(parent,'strength').value,'8');
  const readyForm=walk(parent).find(node=>node.tagName==='form'&&byName(node,'strength'));
  assert.equal(readyForm.reportValidity(),true,JSON.stringify(walk(readyForm).filter(node=>node.validationMessage || node.required&&!node.value).map(node=>({name:node.name,value:node.value,message:node.validationMessage}))));
  submit(readyForm);assert.equal(ctx.sent.length,1);
});

for(const locale of ['RU','EN'])test(locale+' the ready fighter asks for no custom names and keeps optional renames editable',()=>{
  const ctx=context({...base('FIGHTER'),featureOptions:['SECOND_WIND']},locale);
  ctx.draw();
  const fields=walk(ctx.nodes.get('campaign-sheet'));
  const top=fields.find(node=>Object.hasOwn(node.attributes,'data-accept-ready-sheet'));
  const names=fields.find(node=>node.id==='sheet-feature-names');
  assert.ok(names && fields.indexOf(top)>=0 && fields.indexOf(top)<fields.indexOf(names));
  assert.equal(names.tagName,'details');
  assert.ok(!names.open);
  const alias=walk(names).find(node=>node.tagName==='input');
  assert.equal(alias.placeholder,words[locale].SECOND_WIND);
  assert.ok(!alias.required);
  change(alias,locale==='RU'?'Лесная сила':'Forest strength');
  submit(fields.find(node=>node.tagName==='form' && byName(node,'strength')));
  assert.equal(ctx.sent[0].input.featureNames.SECOND_WIND,alias.value);
});

for(const locale of ['RU','EN'])test(`${locale} top ready acceptance previews actual choices, updates from form changes and stays customized across locale redraw`,()=>{
  const ctx=context({...base('WIZARD'),weaponOptions:[{id:'weapon:dagger',finesse:true}],spellOptions:['spell:fire-bolt']},locale);
  ctx.draw();const parent=ctx.nodes.get('campaign-sheet');
  const form=walk(parent).find(node=>node.tagName==='form'&&byName(node,'strength'));
  const byAttr=(key)=>walk(parent).find(node=>Object.hasOwn(node.attributes,key));
  let top=byAttr('data-accept-ready-sheet');
  assert.equal(top.textContent,locale==='RU'?'Принять готовый лист':'Accept ready sheet');
  assert.equal(walk(form).filter(node=>node.tagName==='button'&&node.textContent===words[locale].saveSheet).length,1);
  const summary=byAttr('data-ready-summary');
  for(const text of [words[locale].classWIZARD,words[locale]['spell:fire-bolt'],words[locale]['weapon:dagger'],'17'])assert.ok(summary.textContent.includes(text),text);
  assert.equal(ctx.sent.length,0);
  change(byName(form,'strength'),'15');
  assert.ok(summary.textContent.includes(words[locale].strength+' 15'));
  assert.equal(top.textContent,locale==='RU'?'Принять лист':'Accept sheet');
  change(inputs(form,'spells')[0],false);assert.equal(summary.textContent.includes(words[locale]['spell:fire-bolt']),false);
  ctx.state.locale=locale==='RU'?'EN':'RU';ctx.draw();
  top=byAttr('data-accept-ready-sheet');assert.equal(top.textContent,ctx.state.locale==='RU'?'Принять лист':'Accept sheet');
  const currentForm=walk(parent).find(node=>node.tagName==='form'&&byName(node,'strength'));
  submit(currentForm);assert.equal(ctx.sent.length,1);
  assert.equal(ctx.sent[0].input.strength,15);assert.equal(Object.hasOwn(ctx.sent[0].input,'spells'),false);
});

for(const locale of ['RU','EN'])test(`${locale} optional point buy starts collapsed, transfers individual points, blocks under-spend and resets to standard`,()=>{
  const ctx=context(base('WIZARD'),locale);ctx.draw();const parent=ctx.nodes.get('campaign-sheet');
  const byAttr=key=>walk(parent).find(node=>Object.hasOwn(node.attributes,key));
  assert.equal(byAttr('data-point-buy').open,false);
  assert.equal(ctx.state.sheets.p1.abilityDraft.generation,'STANDARD');
  byAttr('data-point-buy-activate').onclick();
  assert.equal(byAttr('data-point-buy').open,true);
  assert.equal(ctx.state.sheets.p1.abilityDraft.generation,'POINT_BUY');
  let form=walk(parent).find(node=>node.tagName==='form'&&byName(node,'strength'));
  assert.equal(form.reportValidity(),true);
  change(byName(form,'strength'),'9');assert.equal(ctx.state.sheets.p1.abilityDraft.base[0],8);
  change(byName(form,'intelligence'),'14');assert.ok(byAttr('data-point-buy-budget').textContent.includes('25 / 27'));
  assert.equal(form.reportValidity(),false);submit(form);assert.equal(ctx.sent.length,0);
  change(byName(form,'strength'),'10');assert.equal(form.reportValidity(),true);
  assert.ok(byAttr('data-ready-summary').textContent.includes(words[locale].strength+' 10'));
  submit(form);assert.equal(ctx.sent.length,1);
  assert.deepEqual(ctx.sent[0].input.pointBuy,[10,12,13,14,14,10]);
  assert.equal(Object.hasOwn(ctx.sent[0].input,'standardArray'),false);
  ctx.state.locale=locale==='RU'?'EN':'RU';ctx.draw();assert.equal(byAttr('data-point-buy').open,true);
  assert.deepEqual(ctx.state.sheets.p1.abilityDraft.base,[10,12,13,14,14,10]);
  byAttr('data-ability-reset').onclick();assert.equal(byAttr('data-point-buy').open,false);
  form=walk(parent).find(node=>node.tagName==='form'&&byName(node,'strength'));submit(form);
  assert.deepEqual(ctx.sent[1].input.standardArray,[8,12,13,15,14,10]);assert.equal(Object.hasOwn(ctx.sent[1].input,'pointBuy'),false);
});

for(const locale of ['RU','EN']) {
  test(locale+' world names cover all displayed items and switch back to the book without replacing rule ids',()=>{
    const names=bylinaNames(locale);
    const basic=vocabulary(locale);
    assert.deepEqual(Object.keys(basic).filter(key=>!['spell:hellish-rebuke','RAGE','RECKLESS_ATTACK','MARTIAL_ARTS','FLURRY_OF_BLOWS'].includes(key)).sort(),Object.keys(names).sort());
    for(const key of Object.keys(basic)) {
      assert.ok(basic[key],key);
      assert.equal(worldLabel({locale,names},locale,key),names[key] ?? basic[key]);
    }
    for(const key of ['CURE_SELF','CURE','HEALING_WORD','POISON_SPRAY','SACRED_FLAME','FIRE_BOLT','ELDRITCH_BLAST','MAGIC_MISSILE']) {
      if(key==='CURE_SELF') {
        assert.equal(worldLabel({locale,names},locale,key),names['spell:cure-wounds']+(locale==='RU'?' на себя':' on self'));
      } else assert.ok(Object.values(names).includes(worldLabel({locale,names},locale,key)));
      assert.equal(worldLabel({locale,names},locale==='RU'?'EN':'RU',key),words[locale==='RU'?'EN':'RU'][key]);
    }
    for (const key of ['prepareCure','preparedCure','cureTargetExplicit','cureExplicit']) {
      assert.ok(worldLabel({locale,names},locale,key).includes(names['spell:cure-wounds']));
    }
    assert.ok(worldLabel({locale,names},locale,'missileSubmit').includes(names['spell:magic-missile']));
  });
  for(const [basis,spells] of Object.entries({
    BARD:['healing-word'], CLERIC:['healing-word','sacred-flame'],DRUID:['healing-word','poison-spray'],
    SORCERER:['poison-spray','fire-bolt','magic-missile'], WARLOCK:['eldritch-blast','poison-spray'],
    WIZARD:['poison-spray','fire-bolt','magic-missile'],
  })) test(locale+' '+basis+' renders and accepts ready sheet with actual spell ids and localized costs',()=>{
    const view=base(basis);
    view.spellOptions=spells.map(id=>'spell:'+id);
    view.company.worldTerms={locale,names:bylinaNames(locale)};
    const ctx=context(view,locale);
    renderCampaign(ctx);
    const parent=ctx.nodes.get('campaign-sheet');
    for(const id of view.spellOptions) {
      assert.ok(parent.textContent.includes(view.company.worldTerms.names[id]),id);
      assert.ok(parent.textContent.includes(words[locale][id+'Cost']),id+' cost');
    }
    const ready=walk(parent).find(item=>Object.hasOwn(item.attributes,'data-accept-ready-sheet'));
    submit(ready.parent.parent);
    assert.equal(ctx.sent.length,1);
    assert.equal(ctx.sent[0].verb,'SHEET');
    assert.deepEqual(ctx.sent[0].input.spells,view.spellOptions);
    ctx.state.bookNames=true;
    renderCampaign(ctx);
    for(const id of view.spellOptions) assert.ok(parent.textContent.includes(words[locale][id]));
  });
}

for(const locale of ['RU','EN'])test(locale+' Fighter style choice and both limits precede ready acceptance and submit exact optional rule ids',()=>{
  const ctx=context(base('FIGHTER'),locale);ctx.draw();const root=ctx.nodes.get('campaign-sheet');
  const select=byName(root,'fightingStyle'),ready=walk(root).find(node=>Object.hasOwn(node.attributes,'data-accept-ready-sheet'));
  const panel=ready.parent,choice=walk(root).find(node=>node.id==='sheet-fighting-style');
  assert.equal(select.id,'sheet-fighting-style-select');assert.equal(select.value,'DEFENSE');
  assert.equal(panel.children.indexOf(choice)<panel.children.indexOf(ready),true);
  for(const key of ['fightingStyleDEFENSEHelp','fightingStyleGREAT_WEAPON_FIGHTINGHelp','fightingStyleWeaponLimits'])
    assert.ok(choice.textContent.includes(words[locale][key]),key);
  assert.ok(select.children.some(option=>option.value==='DEFENSE'&&option.textContent===words[locale].fightingStyleDEFENSE));
  assert.equal(select.attributes['aria-describedby'],'sheet-fighting-style-help');
  assert.equal(walk(choice).find(node=>node.id==='sheet-fighting-style-details').open,false);
  const form=panel.parent;submit(form);assert.equal(ctx.sent[0].input.fightingStyle,'DEFENSE');
  assert.deepEqual(commandFor(ctx.client.view,'SHEET',ctx.sent[0].input,null,'a'.repeat(32)).input,ctx.sent[0].input);
  change(select,'GREAT_WEAPON_FIGHTING');
  assert.ok(walk(root).find(node=>Object.hasOwn(node.attributes,'data-ready-summary')).textContent.includes(words[locale].fightingStyleGREAT_WEAPON_FIGHTING));
  ctx.state.locale=locale==='RU'?'EN':'RU';ctx.draw();assert.equal(byName(root,'fightingStyle').value,'GREAT_WEAPON_FIGHTING');
  const currentForm=walk(root).find(node=>node.tagName==='form'&&byName(node,'strength'));
  submit(currentForm);assert.equal(ctx.sent[1].input.fightingStyle,'GREAT_WEAPON_FIGHTING');
  change(byName(root,'fightingStyle'),'');submit(currentForm);assert.equal(Object.hasOwn(ctx.sent[2].input,'fightingStyle'),false);
});
for(const locale of ['RU','EN'])for(const basis of Object.keys(expected).filter(key=>key!=='FIGHTER'))
  test(locale+' '+basis+' ready creation never imposes a Fighter style',()=>{
    const ctx=context(base(basis),locale);ctx.draw();const root=ctx.nodes.get('campaign-sheet');
    assert.equal(byName(root,'fightingStyle'),undefined);assert.equal(Object.hasOwn(ctx.state.sheets.p1,'fightingStyle'),false);
    submit(walk(root).find(node=>node.tagName==='form'&&byName(node,'strength')));
    assert.equal(ctx.sent.length,1);assert.equal(Object.hasOwn(ctx.sent[0].input,'fightingStyle'),false);
  });
for(const locale of ['RU','EN'])test(locale+' current style stays visible outside the collapsed sheet and uses effective response over a stale draft',()=>{
  const current={...base('FIGHTER'),sheet:{...sheet,fightingStyle:'GREAT_WEAPON_FIGHTING'}};
  const ctx=context(current,locale,{...sheet,fightingStyle:'DEFENSE'});ctx.draw();const root=ctx.nodes.get('campaign-sheet');
  const record=walk(root).find(node=>node.id==='current-fighting-style');
  assert.equal(record.parent,root);assert.equal(record.attributes['data-style'],'GREAT_WEAPON_FIGHTING');
  assert.equal(record.tagName,'details');assert.equal(record.open,false);
  assert.ok(record.textContent.includes(words[locale].fightingStyleGREAT_WEAPON_FIGHTING));
  assert.ok(record.textContent.includes(words[locale].fightingStyleWeaponLimits));
  assert.equal(walk(root).find(node=>node.tagName==='details'&&node.children[0]?.textContent===words[locale].sheet).open,false);
  assert.equal(byName(root,'fightingStyle'),undefined);assert.equal(ctx.sent.length,0);
  ctx.client.view.sheet={...sheet};ctx.draw();
  assert.ok(walk(root).find(node=>node.id==='current-fighting-style').textContent.includes(words[locale].fightingStyleAbsent));
  assert.equal(Object.hasOwn(ctx.client.view.sheet,'fightingStyle'),false);
  ctx.client.view={phase:'HANDOFF',revision:5,seat:'p2'};ctx.draw();
  assert.equal(walk(root).find(node=>node.id==='current-fighting-style'),undefined);assert.equal(byName(root,'fightingStyle'),undefined);
});
for(const locale of ['RU','EN'])test(locale+' restored legacy unconfirmed Fighter draft receives no style on redraw or submission',()=>{
  const ctx=context(base('FIGHTER'),locale,{...sheet});ctx.draw();const root=ctx.nodes.get('campaign-sheet');
  assert.equal(byName(root,'fightingStyle').value,'');assert.equal(Object.hasOwn(ctx.state.sheets.p1,'fightingStyle'),false);
  submit(walk(root).find(node=>node.tagName==='form'&&byName(node,'strength')));
  assert.equal(Object.hasOwn(ctx.sent[0].input,'fightingStyle'),false);
  ctx.state.locale=locale==='RU'?'EN':'RU';ctx.draw();assert.equal(byName(root,'fightingStyle').value,'');
});
for(const locale of ['RU','EN'])test(locale+' style presents one live equipment hint and keeps comparison closed until requested',()=>{
  const current={...base('FIGHTER'),weaponOptions:[{id:'weapon:dagger',finesse:true,versatile:false},
    {id:'weapon:longsword',finesse:false,versatile:true},{id:'weapon:quarterstaff',finesse:false}]};
  const ctx=context(current,locale);ctx.draw();const root=ctx.nodes.get('campaign-sheet');
  const hint=()=>walk(root).find(node=>node.id==='sheet-fighting-style-help');
  const choice=walk(root).find(node=>node.id==='sheet-fighting-style');
  const details=walk(root).find(node=>node.id==='sheet-fighting-style-details');
  assert.equal(details.open,false);assert.equal(choice.children.filter(node=>node.tagName==='p').length,1);
  assert.equal(hint().textContent,words[locale].fightingStyleArmor);assert.equal(hint().attributes['aria-live'],'polite');
  change(byName(root,'armor'),'');assert.equal(hint().textContent,words[locale].fightingStyleNoArmor);
  change(byName(root,'shield'),true);assert.equal(hint().textContent,words[locale].fightingStyleShieldOnly);
  change(byName(root,'fightingStyle'),'GREAT_WEAPON_FIGHTING');assert.equal(hint().textContent,words[locale].fightingStyleShieldHand);
  change(byName(root,'shield'),false);change(byName(root,'weapon'),'');assert.equal(hint().textContent,words[locale].fightingStyleNoWeapon);
  change(byName(root,'weapon'),'weapon:dagger');assert.equal(hint().textContent,words[locale].fightingStyleOtherWeapon);
  change(byName(root,'weapon'),'weapon:longsword');assert.equal(hint().textContent,words[locale].fightingStyleTwoHands);
  change(byName(root,'weapon'),'weapon:quarterstaff');assert.equal(hint().textContent,words[locale].fightingStyleUnknownWeapon);
  assert.equal(details.open,false);assert.deepEqual(ctx.sent,[]);
  details.open=true;assert.ok(details.textContent.includes(words[locale].fightingStyleWeaponLimits));
});
for(const locale of ['RU','EN'])test(locale+' current and growth feedback follow projected equipped weapon shield armor and new style',()=>{
  const current={...base('FIGHTER'),sheet:{...sheet,fightingStyle:'DEFENSE'},
    equippedWeapon:{id:'weapon:longsword',ability:'STR',instanceId:'test-long'},weaponOptions:[
      {id:'weapon:dagger',finesse:true,versatile:false},{id:'weapon:longsword',finesse:false,versatile:true}],
    growth:{level:1,mode:'CHOOSE',die:10,modifier:1,fixedGain:7,evidence:'The bridge opened.',face:null,gain:null}};
  const ctx=context(current,locale);ctx.draw();const root=ctx.nodes.get('campaign-sheet');
  const find=id=>walk(root).find(node=>node.id===id);
  const record=()=>find('current-fighting-style');
  assert.equal(record().open,false);assert.ok(record().children[0].textContent.includes(words[locale].fightingStyleInactiveStatus));
  assert.equal(find('growth-fighting-style-help').textContent,words[locale].fightingStyleNoArmor);
  change(byName(root,'fightingStyle'),'GREAT_WEAPON_FIGHTING');
  assert.equal(find('growth-fighting-style-help').textContent,words[locale].fightingStyleTwoHands);
  current.sheet.armor='CHAIN_MAIL';current.sheet.fightingStyle='GREAT_WEAPON_FIGHTING';ctx.draw();
  assert.ok(record().children[0].textContent.includes(words[locale].fightingStyleTwoHandsStatus));
  current.equippedWeapon={id:'weapon:dagger',ability:'DEX',instanceId:'test-dagger'};ctx.draw();
  assert.equal(find('current-style-help').textContent,words[locale].fightingStyleOtherWeapon);
  assert.equal(find('growth-fighting-style-help').textContent,words[locale].fightingStyleOtherWeapon);
  current.sheet.shield=true;ctx.draw();assert.equal(find('current-style-help').textContent,words[locale].fightingStyleShieldHand);
  assert.equal(find('growth-fighting-style-details').open,false);assert.deepEqual(ctx.sent,[]);
});
for(const locale of ['RU','EN'])for(const basis of ['FIGHTER','PALADIN','RANGER'])
  test(locale+' '+basis+' style growth preserves omits or replaces with the actual FIXED ROLL command and keeps locale redraw local',()=>{
    const current={...base(basis),sheet:{...sheet,...(basis==='FIGHTER'?{fightingStyle:'DEFENSE'}:{})},
      growth:{level:1,mode:'CHOOSE',die:10,modifier:1,fixedGain:7,evidence:'The bridge opened.',face:null,gain:null}};
    const ctx=context(current,locale);ctx.draw();const root=ctx.nodes.get('campaign-sheet'),actions=ctx.nodes.get('campaign-actions');
    const select=walk(root).find(node=>node.id==='growth-fighting-style-select');assert.ok(select);assert.equal(select.value,'');
    for(const key of ['fightingStyleDEFENSEHelp','fightingStyleGREAT_WEAPON_FIGHTINGHelp','fightingStyleWeaponLimits'])
      assert.ok(root.textContent.includes(words[locale][key]));
    const action=name=>buttons(actions).find(node=>node.attributes['data-action']==='growth-'+name);
    action('fixed').onclick();assert.deepEqual(ctx.sent[0],{verb:'GROWTH',input:{decision:'FIXED'}});
    change(select,'GREAT_WEAPON_FIGHTING');assert.equal(ctx.sent.length,1);
    ctx.state.locale=locale==='RU'?'EN':'RU';ctx.draw();
    assert.equal(walk(root).find(node=>node.id==='growth-fighting-style-select').value,'GREAT_WEAPON_FIGHTING');
    action('roll').onclick();assert.deepEqual(ctx.sent[1],{verb:'GROWTH',input:{decision:'ROLL',fightingStyle:'GREAT_WEAPON_FIGHTING'}});
    assert.deepEqual(commandFor(current,'GROWTH',ctx.sent[1].input,null,'a'.repeat(32)).input,ctx.sent[1].input);
    assert.equal(current.sheet.fightingStyle,basis==='FIGHTER'?'DEFENSE':undefined);
    ctx.client.view={phase:'HANDOFF',revision:5,seat:'p2'};ctx.draw();assert.equal(byName(root,'fightingStyle'),undefined);
    ctx.client.view={...current,seat:'p2',revision:6,company:{...current.company,heroes:[...current.company.heroes,{seat:'p2',character:'Other',basis:'FIGHTER'}]}};
    ctx.draw();assert.equal(walk(root).find(node=>node.id==='growth-fighting-style-select').value,'');
  });

for(const locale of ['RU','EN'])for(const [basis,subclass,pools]of [
  ['BARBARIAN','BERSERKER',[{pool:'RAGE',left:2,maximum:3}]],
  ['MONK','OPEN_HAND',[{pool:'FOCUS',left:2,maximum:3}]],
  ['PALADIN','DEVOTION',[{pool:'LAY_ON_HANDS',left:9,maximum:15}]],
])test(locale+' level3 '+basis+' sheet renders actual preserved resource counters',()=>{
  const current={...base(basis),sheet,runtime:{...runtime,slots:[],resources:pools},growth:{level:3,mode:'EARNED',die:10,modifier:1,
    fixedGain:7,evidence:locale==='RU'?'Первое общее достижение.':'First shared achievement.',face:null,gain:7,
    third:{mode:'EARNED',basis,fixedGain:7,rollGains:[2,3,4,5,6,7,8,9,10,11],subclass,evidence:locale==='RU'?'Новое общее достижение.':'New shared achievement.',face:2,gain:3}}};
  validateCampaignView(current);
  if(basis==='PALADIN')assert.throws(()=>validateCampaignView({...current,growth:{...current.growth,level:2,third:{...current.growth.third,mode:'WAIT',evidence:null,face:null,gain:null}}}),/INVALID_RESPONSE/);
  const ctx=context(current,locale);ctx.draw();const content=ctx.nodes.get('campaign-sheet');
  assert.ok(content.textContent.includes(pools[0].left+' / '+pools[0].maximum));
  assert.ok(content.textContent.includes(words[locale].growthThirdEARNED));
  assert.ok(content.textContent.includes(words[locale]['growthSubclass'+subclass]));
});

for(const locale of ['RU','EN'])test(locale+' level3 Hellish Rebuke clearly shows level2 slot and 3d10',()=>{
  const current={...base('WARLOCK'),sheet,runtime:{...runtime,currentHp:5,slots:[{circle:2,used:1,maximum:2,shortRestRecovery:1}]},
    battle:{next:'p1',reaction:true,ended:false,round:1,distance:5,canAct:false,canMove:false,legal:['HELLISH_REBUKE','DECLINE_REBUKE'],
      hit:null,damage:null,dice:[],heroHp:5,opponentDown:false,rebuke:{attacker:'npc',damage:4,dc:13}}};
  validateCampaignView(current);
  const ctx=context(current,locale);ctx.draw();const content=ctx.nodes.get('campaign-sheet');
  assert.ok(content.textContent.includes(words[locale].rebukeEffectSecond));
  assert.ok(content.textContent.includes(words[locale].circle+': 2'));
  assert.ok(content.textContent.includes('1 → 0'));
});

// ADR-0137: first-visit evidence is server-projected; it is never reconstructed from recent turns.
test('first visit opening is optional public PLAY text and cannot cross covered or draft phases',() => {
  const view=base('FIGHTER');
  assert.equal(validateCampaignView(view),view);
  for(const firstVisitOpening of ['First public scene.','x'.repeat(600)]) {
    const accepted={...view,firstVisitOpening};assert.equal(validateCampaignView(accepted),accepted);
  }
  for(const firstVisitOpening of ['', '   ', null, undefined, 1, {}, [], 'x'.repeat(601)]) {
    assert.throws(()=>validateCampaignView({...view,firstVisitOpening}),/INVALID_RESPONSE/);
  }
  for(const phase of ['DRAFT','REJECTED','HANDOFF']) {
    assert.throws(()=>validateCampaignView({...view,phase,firstVisitOpening:'First public scene.'}),/INVALID_RESPONSE/);
  }
  assert.throws(()=>validateCampaignView({...view,finale:{},firstVisitOpening:'First public scene.'}),/INVALID_RESPONSE/);
});
for(const locale of ['RU','EN'])for(const seat of ['p2','p3','p4']) {
  test(`${locale} ${seat} recovers first visit and latest change in one collapsed World after public history`,()=>{
    const firstVisitOpening=('At the ferry, two rope makers and a glassblower watch the water. ').repeat(8);
    const latest='The ferry has now crossed. The broken rope remains on this bank.';
    const view={...base('FIGHTER'),seat,sheet,firstVisitOpening,
      company:{...base('FIGHTER').company,heroes:['p1','p2','p3','p4'].map((seat,index)=>({seat,character:'Hero '+index,basis:'FIGHTER'}))},
      world:{...base('FIGHTER').world,opening:latest},recent:[{hero:{seat:'p1',kind:'FREE',words:'I cross the river.'},gm:{kind:'SCENE',reply:'The keeper takes you across.',development:''}}]};
    validateCampaignView(view);
    const ctx=context(view,locale);ctx.draw();const root=ctx.nodes.get('campaign-sheet'),t=words[locale];
    const worlds=walk(root).filter(node=>node.tagName==='details' && node.children[0]?.tagName==='summary' && node.children[0].textContent===t.world);
    assert.equal(worlds.length,1);const world=worlds[0];assert.ok(!world.open);
    const facts=walk(world).filter(node=>node.tagName==='section' && node.className==='fact');
    const first=facts.find(node=>node.children[0]?.textContent===t.firstVisitOpening);
    const current=facts.find(node=>node.children[0]?.textContent===t.latestPlaceChange);
    assert.equal(first.children[1].textContent,firstVisitOpening);assert.equal(current.children[1].textContent,latest);
    assert.equal(walk(root).filter(node=>node.tagName==='p' && node.textContent===firstVisitOpening).length,1);
    assert.equal(walk(root).filter(node=>node.tagName==='p' && node.textContent===latest).length,1);
    world.open=true;world.open=false;assert.deepEqual(ctx.sent,[]);
    ctx.state.locale=locale==='RU'?'EN':'RU';ctx.draw();assert.deepEqual(ctx.sent,[]);
    ctx.client.view={phase:'HANDOFF',revision:3,seat};ctx.draw();
    assert.equal(root.textContent.includes(firstVisitOpening),false);assert.equal(root.textContent.includes(latest),false);
    assert.equal(walk(root).some(node=>node.tagName==='details'),false);assert.deepEqual(ctx.sent,[]);
    ctx.client.view=view;ctx.state.locale=locale;ctx.draw();assert.equal(root.textContent.includes(firstVisitOpening),true);
  });
}
for(const locale of ['RU','EN'])test(`${locale} old views keep one ordinary opening fact inside World`,()=>{
  const view={...base('FIGHTER'),sheet,recent:[{hero:{seat:'p1',kind:'FREE',words:'I wait.'},gm:{kind:'SCENE',reply:'Evening falls.',development:''}}]};
  const ctx=context(view,locale);ctx.draw();const root=ctx.nodes.get('campaign-sheet'),t=words[locale];
  assert.equal(root.textContent.includes(t.firstVisitOpening),false);assert.equal(root.textContent.includes(t.latestPlaceChange),false);
  const world=walk(root).find(node=>node.tagName==='details' && node.children[0]?.textContent===t.world);
  assert.equal(walk(world).filter(node=>node.tagName==='strong' && node.textContent===t.opening).length,1);
  assert.deepEqual(ctx.sent,[]);
});

for(const locale of ['RU','EN'])test(`${locale} returning to a place uses its projected first visit without retaining another location`,()=>{
  const ctx=context({...base('FIGHTER'),sheet,firstVisitOpening:'The quarry on the first visit.',world:{...base('FIGHTER').world,place:'Quarry',opening:'The quarry road is clear.'}},locale);
  ctx.draw();const root=ctx.nodes.get('campaign-sheet');assert.equal(root.textContent.includes('The quarry on the first visit.'),true);
  ctx.client.view={...base('FIGHTER'),sheet,firstVisitOpening:'The ferry on the first visit.',world:{...base('FIGHTER').world,place:'Ferry',opening:'The keeper remembers the repaired rope.'}};
  ctx.draw();assert.equal(root.textContent.includes('The ferry on the first visit.'),true);assert.equal(root.textContent.includes('The quarry on the first visit.'),false);
  ctx.client.view={...base('FIGHTER'),sheet};ctx.draw();assert.equal(root.textContent.includes('The ferry on the first visit.'),false);assert.equal(root.textContent.includes(words[locale].firstVisitOpening),false);
  assert.deepEqual(ctx.sent,[]);
});


function addressedView() {
  return {...base('FIGHTER'),seat:'p2',sheet,company:{...base('FIGHTER').company,heroes:[
    {...hero('FIGHTER'),character:'Алина'}, {...hero('ROGUE'),seat:'p2',character:'Тимур'}]},addressedBy:'p1',
    recent:[{hero:{seat:'p1',kind:'FREE',thread:null,words:'Тимур, присмотри за фонарём, а я осмотрю причал <b>сейчас</b>'},
      gm:{kind:'SCENE',reply:'На причале видны следы.',development:'Следы ведут к складу.'}}]};
}
for(const locale of ['RU','EN'])test(`${locale} addressed handoff shows exact speaker and words before GM reply after reload`,()=>{
  const view=addressedView();assert.equal(validateCampaignView(view),view);
  const ctx=context(view,locale);ctx.draw();
  let lead=walk(ctx.nodes.get('campaign-sheet')).find(node=>node.className==='current-scene');
  assert.ok(lead);assert.deepEqual(lead.children.slice(0,4).map(node=>node.textContent),[
    words[locale].sharedScene,'Алина',view.recent[0].hero.words,view.recent[0].gm.reply]);
  assert.equal(walk(lead).filter(node=>node.tagName==='b').length,0);
  const reloaded=context(JSON.parse(JSON.stringify(view)),locale);reloaded.draw();
  assert.ok(reloaded.nodes.get('campaign-sheet').textContent.includes(view.recent[0].hero.words));
  ctx.client.view={phase:'HANDOFF',revision:3,seat:'p2'};ctx.draw();
  assert.equal(ctx.nodes.get('campaign-sheet').textContent.includes(view.recent[0].hero.words),false);
  ctx.client.view={...view,revision:4,addressedBy:undefined,recent:[{hero:{seat:'p1',kind:'FREE',thread:null,words:'New turn.'},gm:{kind:'SCENE',reply:'Новая сцена.',development:'Новый исход.'}}]};
  delete ctx.client.view.addressedBy;ctx.draw();
  assert.equal(ctx.nodes.get('campaign-sheet').textContent.includes(view.recent[0].hero.words),false);
  assert.deepEqual(ctx.sent,[]);
});
test('addressedBy rejects malformed, stale and conflicting projections without inferring a recipient from text',()=>{
  const original=addressedView();
  for(const value of [null,undefined,1,{},'','p0','p5','p2','p3'])assert.throws(()=>validateCampaignView({...original,addressedBy:value}),/INVALID_RESPONSE/);
  for(const patch of [{phase:'DRAFT'},{phase:'REJECTED'},{phase:'HANDOFF'},{answer:original.recent[0].gm},{pending:original.recent[0].hero},
    {activity:{kind:'SHORT'}},{plan:{}},{lastRoll:{}},{battle:{}},{rest:{}},{sheet:null},{recent:[]},
    {seat:'p3'},{company:{...original.company,heroes:[original.company.heroes[0]]}},
    {company:{...original.company,heroes:[...original.company.heroes,original.company.heroes[0]]}},
    {company:{...original.company,heroes:original.company.heroes.map(hero=>hero.seat==='p1'?{...hero,character:'x'.repeat(61)}:hero)}},
    {recent:[{...original.recent[0],hero:{...original.recent[0].hero,seat:'p2'}}]},
    {recent:[{...original.recent[0],hero:{...original.recent[0].hero,kind:'FOLLOW',thread:'SIDE'}}]},
    ...['','   ','x'.repeat(513),'a\nb','a\u007fb','a\u200bb'].map(text=>({recent:[{...original.recent[0],hero:{...original.recent[0].hero,words:text}}]})),
    ...['a\nb','a\u007fb','a\u200bb'].map(character=>({company:{...original.company,heroes:original.company.heroes.map(hero=>hero.seat==='p1'?{...hero,character}:hero)}}))]){
    assert.throws(()=>validateCampaignView({...original,...patch}),/INVALID_RESPONSE/);
  }
  const legacy={...original};delete legacy.addressedBy;assert.equal(validateCampaignView(legacy),legacy);
  const boundary={...original,company:{...original.company,heroes:original.company.heroes.map(hero=>hero.seat==='p1'?{...hero,character:'x'.repeat(60)}:hero)},
    recent:[{...original.recent[0],hero:{...original.recent[0].hero,words:'x'.repeat(512)}}]};
  assert.equal(validateCampaignView(boundary),boundary);
  const ctx=context(legacy);ctx.draw();
  const lead=walk(ctx.nodes.get('campaign-sheet')).find(node=>node.className==='current-scene');
  assert.equal(lead.textContent.includes(original.recent[0].hero.words),false);
});

for(const locale of ['RU','EN'])test(`${locale} long speech can be opened in place without advancing the turn or losing a draft`,()=>{
  const view=addressedView();
  view.recent[0].hero.words='А'.repeat(510)+'!?';
  const ctx=context(view,locale);ctx.draw();
  const nodes=walk(ctx.nodes.get('campaign-sheet'));
  const toggle=nodes.find(node=>node.className==='quote-toggle');
  const quote=nodes.find(node=>node.tagName==='blockquote');
  const input=nodes.find(node=>node.name==='words');
  input.value='Я вижу свет';input.oninput();
  assert.equal(toggle.type,'button');
  assert.equal(toggle.attributes['aria-controls'],quote.id);
  assert.equal(toggle.attributes['aria-expanded'],'false');
  assert.equal(toggle.textContent,locale==='RU'?'Читать целиком':'Read in full');
  toggle.onclick();
  assert.equal(toggle.attributes['aria-expanded'],'true');
  assert.equal(quote.textContent,view.recent[0].hero.words);
  assert.equal(toggle.textContent,locale==='RU'?'Свернуть':'Collapse');
  toggle.onclick();
  assert.equal(toggle.attributes['aria-expanded'],'false');
  assert.equal(input.value,'Я вижу свет');
  assert.deepEqual(ctx.sent,[]);
});
