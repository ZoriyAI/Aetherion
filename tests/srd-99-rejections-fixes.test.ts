import test from 'node:test';
import assert from 'node:assert/strict';
import { toNativeEquipment } from '../src/srd-adapter/equipment.ts';
import { normalizeSpellToAetherion } from '../src/srd-adapter/normalizers.ts';
import { validateAetherionSpellContract } from '../src/srd-adapter/combat-contract-gate.ts';
import { toNative } from '../src/srd-adapter/combat-contract-gate.ts';
import { SpellSchema } from '../src/srd-catalog/schema.ts';

test('REJ-FIX-01: Blowgun (fixed damage 1 Piercing, SRD 5.2.1 p. 91) is admitted with fixedDamage=1 without fake dice', () => {
  const res = toNativeEquipment({
    kind: 'weapon',
    slug: 'blowgun',
    nameEn: 'Blowgun',
    license: 'CC-BY-4.0',
    sourceDocument: 'srd-5.2.1',
    srdVersion: '5.2.1',
    category: 'martial_ranged',
    damageDice: '1',
    damageType: 'piercing',
    versatileDice: null,
    mastery: 'vex',
    properties: ['ammunition', 'loading'],
    rangeNormalFt: 25,
    rangeLongFt: 100,
    weightLb: 1,
    costCp: 1000,
    summaryEn: 'Blowgun',
  });
  assert.equal(res.status, 'accepted');
  if (res.status === 'accepted') {
    assert.equal(res.value.weapon?.count, 0);
    assert.equal(res.value.weapon?.sides, null);
    assert.equal(res.value.weapon?.fixedDamage, 1);
  }
});

test('REJ-FIX-02: 15 non-numeric spell durations (until dispelled / triggered / special) and 3 ranges (Sight / Unlimited / Special) pass gate without faking 0', () => {
  const arcaneLock = normalizeSpellToAetherion({
    slug: 'arcane-lock',
    name: 'Arcane Lock',
    level: 2,
    casting_time: 'action',
    range: 'Touch',
    duration: 'until dispelled',
    components: ['V', 'S', 'M'],
  });
  assert.equal(arcaneLock.duration, null);
  assert.equal(arcaneLock.durationKind, 'until_dispelled');
  assert.deepEqual(validateAetherionSpellContract(arcaneLock), []);

  const sending = normalizeSpellToAetherion({
    slug: 'sending',
    name: 'Sending',
    level: 3,
    casting_time: 'action',
    range: 'Unlimited',
    duration: 'instantaneous',
    components: ['V', 'S', 'M'],
  });
  assert.equal(sending.range, null);
  assert.equal(sending.rangeKind, 'unlimited');
  assert.deepEqual(validateAetherionSpellContract(sending), []);

  const plantGrowth = normalizeSpellToAetherion({
    slug: 'plant-growth',
    name: 'Plant Growth',
    level: 3,
    casting_time: 'Action (Overgrowth) or 8 hours (Enrichment)',
    range: '150 feet',
    duration: 'instantaneous',
    components: ['V', 'S'],
  });
  assert.equal(plantGrowth.cost, 'action');
  assert.equal(plantGrowth.castingModes?.length, 2);
  assert.deepEqual(plantGrowth.castingModes, [
    {id:'overgrowth',cost:'action',castingTimeMinutes:0.1,combatCastable:true},
    {id:'enrichment',cost:null,castingTimeMinutes:480,combatCastable:false},
  ]);
  assert.deepEqual(validateAetherionSpellContract(plantGrowth), []);
});

// Exact cast metadata for the 19 spells in the alpha.5 rejection snapshot.
// This is a source-derived metadata excerpt, not an executable effect fixture.
const formerlyReferenceSpells = [
  {"slug":"arcane-lock","nameEn":"Arcane Lock","level":2,"school":"abjuration","castingTime":"action","range":"Touch","duration":"until dispelled","components":["V","S","M"],"classes":["wizard"],"concentration":false},
  {"slug":"astral-projection","nameEn":"Astral Projection","level":9,"school":"necromancy","castingTime":"1hour","range":"10 feet","duration":"until dispelled","components":["V","S","M"],"classes":["cleric","warlock","wizard"],"concentration":false},
  {"slug":"continual-flame","nameEn":"Continual Flame","level":2,"school":"evocation","castingTime":"action","range":"Touch","duration":"until dispelled","components":["V","S","M"],"classes":["cleric","druid","wizard"],"concentration":false},
  {"slug":"creation","nameEn":"Creation","level":5,"school":"illusion","castingTime":"1minute","range":"30 feet","duration":"special","components":["V","S","M"],"classes":["sorcerer","wizard"],"concentration":false},
  {"slug":"dream","nameEn":"Dream","level":5,"school":"illusion","castingTime":"1minute","range":"Special","duration":"8 hours","components":["V","S","M"],"classes":["bard","warlock","wizard"],"concentration":false},
  {"slug":"glyph-of-warding","nameEn":"Glyph of Warding","level":3,"school":"abjuration","castingTime":"1hour","range":"Touch","duration":"until dispelled or triggered","components":["V","S","M"],"classes":["bard","cleric","wizard"],"concentration":false},
  {"slug":"hallow","nameEn":"Hallow","level":5,"school":"abjuration","castingTime":"24 hours","range":"Touch","duration":"until dispelled","components":["V","S","M"],"classes":["cleric"],"concentration":false},
  {"slug":"imprisonment","nameEn":"Imprisonment","level":9,"school":"abjuration","castingTime":"1minute","range":"30 feet","duration":"until dispelled","components":["V","S","M"],"classes":["warlock","wizard"],"concentration":false},
  {"slug":"instant-summons","nameEn":"Instant Summons","level":6,"school":"conjuration","castingTime":"1minute","range":"Touch","duration":"until dispelled","components":["V","S","M"],"classes":["wizard"],"concentration":false},
  {"slug":"magic-jar","nameEn":"Magic Jar","level":6,"school":"necromancy","castingTime":"1minute","range":"Self","duration":"until dispelled","components":["V","S","M"],"classes":["wizard"],"concentration":false},
  {"slug":"magic-mouth","nameEn":"Magic Mouth","level":2,"school":"illusion","castingTime":"1minute","range":"30 feet","duration":"until dispelled","components":["V","S","M"],"classes":["bard","wizard"],"concentration":false},
  {"slug":"mirage-arcane","nameEn":"Mirage Arcane","level":7,"school":"illusion","castingTime":"10 minutes","range":"Sight","duration":"10 days","components":["V","S"],"classes":["bard","druid","wizard"],"concentration":false},
  {"slug":"plant-growth","nameEn":"Plant Growth","level":3,"school":"transmutation","castingTime":"Action (Overgrowth) or 8 hours (Enrichment)","range":"150 feet","duration":"instantaneous","components":["V","S"],"classes":["bard","druid","ranger"],"concentration":false},
  {"slug":"programmed-illusion","nameEn":"Programmed Illusion","level":6,"school":"illusion","castingTime":"action","range":"120 feet","duration":"until dispelled","components":["V","S","M"],"classes":["bard","wizard"],"concentration":false},
  {"slug":"secret-chest","nameEn":"Secret Chest","level":4,"school":"conjuration","castingTime":"action","range":"Touch","duration":"until dispelled","components":["V","S","M"],"classes":["wizard"],"concentration":false},
  {"slug":"sending","nameEn":"Sending","level":3,"school":"divination","castingTime":"action","range":"Unlimited","duration":"instantaneous","components":["V","S","M"],"classes":["bard","cleric","wizard"],"concentration":false},
  {"slug":"sequester","nameEn":"Sequester","level":7,"school":"transmutation","castingTime":"action","range":"Touch","duration":"until dispelled","components":["V","S","M"],"classes":["wizard"],"concentration":false},
  {"slug":"simulacrum","nameEn":"Simulacrum","level":7,"school":"illusion","castingTime":"12 hours","range":"Touch","duration":"until dispelled","components":["V","S","M"],"classes":["wizard"],"concentration":false},
  {"slug":"symbol","nameEn":"Symbol","level":7,"school":"abjuration","castingTime":"1minute","range":"Touch","duration":"until dispelled or triggered","components":["V","S","M"],"classes":["bard","cleric","druid","wizard"],"concentration":false},
];

test('REJ-FIX-03: all 20 supported records in the 23-record non-monster audit set are admitted; variant market tables remain reference-only',()=>{
  let accepted=0;
  for(const row of formerlyReferenceSpells){
    const input=SpellSchema.parse({kind:'spell',sourceDocument:'srd-2024',srdVersion:'5.2',license:'CC-BY-4.0',descriptionEn:'Source-derived cast metadata excerpt; effects are not executed.',...row});
    const result=toNative(input);
    assert.equal(result.status,'accepted',row.slug+': '+JSON.stringify(result));
    if(result.status!=='accepted'||result.value.kind!=='spell')throw new Error('Expected spell metadata');
    assert.equal(result.value.effectExecutable,false);
    if(['until dispelled','until dispelled or triggered','special'].includes(row.duration))assert.equal(result.value.duration,null,row.slug);
    if(['Special','Sight','Unlimited'].includes(row.range))assert.equal(result.value.range,null,row.slug);
    accepted++;
  }
  const blowgun=toNativeEquipment({kind:'weapon',slug:'blowgun',nameEn:'Blowgun',sourceDocument:'srd-2024',srdVersion:'5.2',license:'CC-BY-4.0',category:'martial_ranged',damageDice:'1',damageType:'piercing',mastery:'vex',properties:['ammunition','loading'],rangeNormalFt:25,rangeLongFt:100,weightLb:1,costCp:1000});
  assert.equal(blowgun.status,'accepted');accepted++;
  assert.equal(accepted,20);
  for(const slug of ['ioun-stone','potion-of-giant-strength','potions-of-healing'])assert.deepEqual(toNativeEquipment({kind:'gear',slug,nameEn:slug,sourceDocument:'srd-2024',srdVersion:'5.2',license:'CC-BY-4.0',category:'adventuring_gear',descriptionEn:'Variant table with no single market price.',weightLb:null,costCp:null}),{status:'reference',issues:['MISSING_MARKET_PRICE']});
});
