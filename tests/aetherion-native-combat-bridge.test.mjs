import test from 'node:test';
import assert from 'node:assert/strict';
import { SpellSchema } from '../src/srd-catalog/schema.ts';
import { toNative } from '../src/srd-adapter/combat-contract-gate.ts';
import { beginSpellCast, completeSpellCast } from '../packages/rules-engine/spells.ts';

const base = {kind:'spell',slug:'healing-word',nameEn:'Healing Word',sourceDocument:'srd-5.2.1',license:'CC-BY-4.0',srdVersion:'5.2.1',level:1,school:'evocation',castingTime:'1 bonus action',range:'60 feet',components:['V'],materialComponent:null,ritual:false,concentration:false,duration:'Instantaneous',classes:['bard','cleric','druid'],descriptionEn:'A creature regains hit points according to the spell.',higherLevelEn:null};
function accepted(fields) {const result=toNative(SpellSchema.parse({...base,...fields}));assert.equal(result.status,'accepted',JSON.stringify(result));assert.equal(result.value.executionScope,'cast-metadata');assert.equal(result.value.effectExecutable,false);return result.value;}
const state=()=>({actorId:'fixture-caster',actionsRemaining:1,bonusActionAvailable:true,reactionAvailable:true,standardSlots:[4,3,2,0,0,0,0,0,0],pactSlots:{level:0,remaining:0},slotSpentOnTurn:null,conditions:[],exhaustion:0,raging:false,pendingCast:null});
const intent=(spell,id,turn='fixture-turn')=>({castId:id,turnId:turn,spellId:spell.id,spellLevel:spell.level,cost:spell.cost,payment:{kind:'slot',level:Math.max(1,spell.level),pool:'standard'},components:spell.components});

test('native cast metadata uses the real begin/complete lifecycle for bonus actions, actions and reactions',()=>{
  const healing=accepted({}); assert.equal(healing.cost,'bonusAction');assert.equal(healing.type,null);
  const before=state();const pending=beginSpellCast(before,intent(healing,'healing-cast'));
  assert.equal(pending.bonusActionAvailable,false);assert.equal(before.bonusActionAvailable,true);
  assert.equal(pending.standardSlots[0],4,'begin reserves the spell slot');
  const resolved=completeSpellCast(pending,'healing-cast','resolved');
  assert.equal(resolved.effectApplies,true);assert.equal(resolved.slotExpended,true);assert.equal(resolved.state.standardSlots[0],3);
  assert.throws(()=>completeSpellCast(resolved.state,'healing-cast','resolved'),RangeError);
  assert.throws(()=>beginSpellCast(resolved.state,intent(healing,'second-cast')),RangeError);

  const fireball=accepted({slug:'fireball',nameEn:'Fireball',level:3,castingTime:'action',range:'150 feet',components:['V','S','M'],school:'evocation',classes:['sorcerer','wizard']});
  const actionPending=beginSpellCast(state(),intent(fireball,'fireball-cast'));
  assert.equal(actionPending.actionsRemaining,0);
  const countered=completeSpellCast(actionPending,'fireball-cast','countered');
  assert.equal(countered.effectApplies,false);assert.equal(countered.slotExpended,false);assert.equal(countered.state.standardSlots[2],2);

  const shield=accepted({slug:'shield',nameEn:'Shield',castingTime:'1 reaction, which you take when you are hit by an attack roll',range:'Self',components:['V','S'],school:'abjuration',duration:'1 round',classes:['sorcerer','wizard']});
  const reactionPending=beginSpellCast(state(),intent(shield,'shield-cast','enemy-turn'));
  assert.equal(reactionPending.reactionAvailable,false);
  assert.equal(completeSpellCast(reactionPending,'shield-cast','resolved').state.standardSlots[0],3);
  assert.throws(()=>beginSpellCast(state(),{...intent(healing,'raw-cost'),cost:'bonus_action'}),RangeError);
});

test('long casting remains reference metadata and cannot enter the combat action lifecycle',()=>{
  const prayer=accepted({slug:'prayer-of-healing',nameEn:'Prayer of Healing',level:2,castingTime:'10 minutes',range:'30 feet',classes:['cleric','paladin']});
  assert.equal(prayer.combatCastable,false);assert.equal(prayer.cost,null);assert.equal(prayer.castingTimeMinutes,10);
  assert.throws(()=>beginSpellCast(state(),intent(prayer,'long-cast')),RangeError);
});
