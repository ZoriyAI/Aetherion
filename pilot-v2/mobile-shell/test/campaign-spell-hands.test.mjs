import test from 'node:test';
import assert from 'node:assert/strict';
import {context,surgeView,walk,buttons} from './campaign-surge-fixture.mjs';
import {validateCampaignView} from '../src/browser/campaign-client.mjs';
import {words} from '../src/browser/campaign-words.mjs';

const weapon = {instanceId:'item:'+'a'.repeat(32),id:'weapon:mace',ability:'STR'};
function clericView(combat = false) {
  const view = surgeView(true);
  delete view.growth;
  view.company.heroes[0].basis='CLERIC';
  view.company.heroes.push({seat:'p2',character:'Companion',basis:'WARLOCK'});
  Object.assign(view.sheet,{shield:true,order:'PROTECTOR',classSkills:['MEDICINE','PERSUASION']});
  view.runtime.resources=[];
  view.runtime.slots=[{circle:1,used:0,maximum:2,shortRestRecovery:0}];
  view.spellOptions=[];
  view.selectedSpells=['spell:sacred-flame','spell:healing-word'];
  view.preparedCureWounds=true;
  view.weaponOptions=[{id:weapon.id,finesse:false}];
  view.equippedWeapon={...weapon};
  view.pack=combat ? null : {items:[{...weapon,finesse:false,held:true}],recipients:[{seat:'p2',name:'Companion'}],offer:null};
  view.battle.legal=['HEALING_WORD:p1','END_TURN'];
  if (!combat) delete view.battle;
  return validateCampaignView(view);
}
const warnings = ctx => walk(ctx.nodes.get('campaign-sheet')).filter(node=>Object.hasOwn(node.attributes,'data-spell-hands-warning'));
const inDetails = node => Boolean(node.parent && (node.parent.tagName==='details' || inDetails(node.parent)));

for (const locale of ['RU','EN']) {
  test(locale+' current equipment renders a hands warning and the existing stow action before combat',() => {
    const view=clericView(),ctx=context(view,locale),t=words[locale];
    ctx.draw();
    assert.equal(warnings(ctx).length,1);
    const note=warnings(ctx)[0];
    assert.equal(note.attributes['data-spell-hands-warning'],'pack');
    for (const text of [t.spellHandsBlocked,t['spell:sacred-flame'],t.CURE,t.spellHandsStow,t.spellHandsHealingWord]) {
      assert.ok(note.textContent.includes(text),text);
    }
    assert.equal(note.textContent.includes(t.spellHandsBattle),false);
    assert.deepEqual(ctx.sent,[]);
    const stow=buttons(ctx.nodes.get('campaign-sheet')).find(node=>node.textContent===t.stowWeapon);
    assert.ok(stow);stow.onclick();
    assert.deepEqual(ctx.sent,[{verb:'GEAR',input:{action:'STOW',instanceId:weapon.instanceId}}]);
    view.equippedWeapon=null;view.pack.items[0].held=false;
    ctx.draw();assert.equal(warnings(ctx).length,0);
  });

  for (const proposal of ['duel','rally']) test(locale+' '+proposal+' warning is visible outside collapsed character details',() => {
    const view=clericView();
    view.pack=null;
    if (proposal==='duel') view.activity={kind:'DUEL',person:'Keeper'};
    else view.rally={starter:'p2',opponents:['Keeper']};
    const ctx=context(view,locale);ctx.draw();
    assert.equal(warnings(ctx).length,1);
    assert.equal(inDetails(warnings(ctx)[0]),false);
    assert.ok(warnings(ctx)[0].textContent.includes(words[locale].spellHandsBefore));
    assert.equal(warnings(ctx)[0].textContent.includes(words[locale].spellHandsStow),false);
    assert.deepEqual(ctx.sent,[]);
  });

  test(locale+' combat keeps the warning with no pack projection and never offers an unsupported stow',() => {
    const view=clericView(true),ctx=context(view,locale),t=words[locale];
    ctx.draw();
    assert.equal(warnings(ctx).length,1);
    assert.equal(warnings(ctx)[0].attributes['data-spell-hands-warning'],'battle');
    assert.equal(inDetails(warnings(ctx)[0]),false);
    assert.ok(warnings(ctx)[0].textContent.includes(t.spellHandsBattle));
    assert.ok(warnings(ctx)[0].textContent.includes(t.spellHandsHealingWord));
    assert.equal(buttons(ctx.nodes.get('campaign-sheet')).some(node=>node.textContent===t.stowWeapon),false);
    assert.deepEqual(ctx.sent,[]);
    view.battle.next='npc';ctx.draw();assert.equal(warnings(ctx).length,1);
    view.battle.ended=true;view.battle.outcome='TRUCE';view.battle.legal=[];
    ctx.draw();assert.equal(warnings(ctx).length,0);
  });

  test(locale+' missing equipment, a free hand and verbal-only magic never infer a blocked spell',() => {
    for (const patch of [view=>view.sheet.shield=false,view=>view.equippedWeapon=null,
      view=>delete view.equippedWeapon,
      view=>{view.selectedSpells=['spell:healing-word'];view.preparedCureWounds=false;},
      view=>{view.selectedSpells=[];view.preparedCureWounds=false;}]) {
      const view=clericView(true);patch(view);
      const ctx=context(view,locale);ctx.draw();assert.equal(warnings(ctx).length,0);
    }
    const ctx=context(clericView(true),locale);ctx.draw();assert.equal(warnings(ctx).length,1);
    ctx.client.view={phase:'HANDOFF',revision:8,seat:'p2'};
    ctx.draw();assert.equal(warnings(ctx).length,0);
    assert.equal(ctx.nodes.get('campaign-sheet').textContent.includes(words[locale]['spell:sacred-flame']),false);
  });
}
