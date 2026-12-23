import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveCandidatesWithDisambiguation,
  extractTargetPhrase, normalizeLookupText, detectIntentDomain,
} from '../src/srd-adapter/srd-lookup-disambiguator.ts';

const SHIELD_SPELL = {
  entityKey: 'spell:shield',
  entityType: 'spell',
  slug: 'shield',
  nameEn: 'Shield',
  nameRu: 'Щит',
  shortHintRu: '1-й круг, реакция, +5 к КД',
  shortHintEn: 'level 1, reaction, +5 AC',
  payload: { id: 'shield', cost: 'reaction', level: 1 },
};

const SHIELD_ARMOR = {
  entityKey: 'armor:shield',
  entityType: 'armor',
  slug: 'shield',
  nameEn: 'Shield',
  nameRu: 'Щит',
  shortHintRu: '+2 к КД, надевание 1 действие Использование',
  shortHintEn: '+2 AC, don 1 Utilize Action',
  payload: { id: 'shield', bonusAc: 2, donTime: '1 Utilize Action' },
};

const FIREBALL_SPELL = {
  entityKey: 'spell:fireball',
  entityType: 'spell',
  slug: 'fireball',
  nameEn: 'Fireball',
  nameRu: 'Огненный шар',
  shortHintRu: '3-й круг, действие, 8к6 огнём',
  shortHintEn: 'level 3, action, 8d6 fire',
  payload: { id: 'fireball', cost: 'action', level: 3 },
};

const LIGHT_SPELL = {
  entityKey: 'spell:light',
  entityType: 'spell',
  slug: 'light',
  nameEn: 'Light',
  nameRu: 'Свет',
  shortHintRu: 'заговор, действие',
  shortHintEn: 'cantrip, action',
  payload: { id: 'light', cost: 'action', level: 0 },
};

const LIGHT_RULE = {
  entityKey: 'rule:light',
  entityType: 'rule',
  slug: 'light',
  nameEn: 'Light',
  nameRu: 'Свет',
  shortHintRu: 'свойство оружия (Лёгкое)',
  shortHintEn: 'weapon property',
  payload: { id: 'light', kind: 'weapon_property' },
};

test('HOMONYM-01: Ambiguous "СРД Щит" triggers clarification with both spell and armor', () => {
  const res = resolveCandidatesWithDisambiguation('СРД Щит', [SHIELD_ARMOR, SHIELD_SPELL]);
  assert.equal(res.status, 'ambiguous');
  assert.equal(res.needsClarification, true);
  assert.equal(res.candidates.length, 2);
  assert.match(res.clarificationPromptRu, /заклинание «Щит»/);
  assert.match(res.clarificationPromptRu, /снаряжение\/броня «Щит»/);
});

test('HOMONYM-02: Unambiguous context "кастую Щит" resolves spell directly without clarification', () => {
  const res = resolveCandidatesWithDisambiguation('кастую Щит', [SHIELD_ARMOR, SHIELD_SPELL]);
  assert.equal(res.status, 'resolved');
  assert.equal(res.needsClarification, false);
  assert.equal(res.matchMode, 'intent_filtered');
  assert.equal(res.entity.entityKey, 'spell:shield');
});

test('HOMONYM-03: Unambiguous context "надеваю Щит" resolves armor directly without clarification', () => {
  const res = resolveCandidatesWithDisambiguation('надеваю Щит', [SHIELD_ARMOR, SHIELD_SPELL]);
  assert.equal(res.status, 'resolved');
  assert.equal(res.needsClarification, false);
  assert.equal(res.matchMode, 'intent_filtered');
  assert.equal(res.entity.entityKey, 'armor:shield');
});

test('HOMONYM-04: English "cast Shield" vs "equip Shield" vs ambiguous "Shield"', () => {
  const amb = resolveCandidatesWithDisambiguation('Shield', [SHIELD_ARMOR, SHIELD_SPELL]);
  assert.equal(amb.status, 'ambiguous');
  assert.equal(amb.needsClarification, true);

  const spell = resolveCandidatesWithDisambiguation('cast Shield', [SHIELD_ARMOR, SHIELD_SPELL]);
  assert.equal(spell.status, 'resolved');
  assert.equal(spell.entity.entityKey, 'spell:shield');

  const armor = resolveCandidatesWithDisambiguation('equip Shield', [SHIELD_ARMOR, SHIELD_SPELL]);
  assert.equal(armor.status, 'resolved');
  assert.equal(armor.entity.entityKey, 'armor:shield');
});

test('HOMONYM-05: Unique entity "СРД Огненный шар" resolves immediately with zero clarification', () => {
  const res = resolveCandidatesWithDisambiguation('СРД Огненный шар', [FIREBALL_SPELL]);
  assert.equal(res.status, 'resolved');
  assert.equal(res.needsClarification, false);
  assert.equal(res.matchMode, 'exact');
  assert.equal(res.entity.entityKey, 'spell:fireball');
});

test('HOMONYM-06: "Свет" ambiguous without context, auto-resolved with "заговор Свет" or "свойство Свет"', () => {
  const amb = resolveCandidatesWithDisambiguation('Свет', [LIGHT_SPELL, LIGHT_RULE]);
  assert.equal(amb.status, 'ambiguous');

  const sp = resolveCandidatesWithDisambiguation('заговор Свет', [LIGHT_SPELL, LIGHT_RULE]);
  assert.equal(sp.status, 'resolved');
  assert.equal(sp.entity.entityKey, 'spell:light');

  const rl = resolveCandidatesWithDisambiguation('свойство Свет', [LIGHT_SPELL, LIGHT_RULE]);
  assert.equal(rl.status, 'resolved');
  assert.equal(rl.entity.entityKey, 'rule:light');
});


test('HOMONYM-07: Parenthetical spell qualifiers in Russian and English preserve exact target',()=>{
  for(const query of ['Щит (заклинание)','Shield (spell)','Shield (заклинание)','что делает Щит (заклинание)','show Shield (spell)']) {
    assert.equal(extractTargetPhrase(query),/shield/i.test(query)?'shield':'щит');
    const result=resolveCandidatesWithDisambiguation(query,[SHIELD_ARMOR,SHIELD_SPELL]);
    assert.equal(result.status,'resolved',query);assert.equal(result.entity.entityKey,'spell:shield');
  }
});

test('HOMONYM-08: Explicit equipment and armor context recognizes Russian and English words',()=>{
  for(const query of ['снаряжение Щит','Щит (броня)','Shield (equipment)','equipment Shield','броня Shield','беру в руку Щит','equip Shield']) {
    const result=resolveCandidatesWithDisambiguation(query,[SHIELD_ARMOR,SHIELD_SPELL]);
    assert.equal(result.status,'resolved',query);assert.equal(result.entity.entityKey,'armor:shield');
    assert.equal(extractTargetPhrase(query),/shield/i.test(query)?'shield':'щит');
  }
});

test('HOMONYM-09: Different identities in one domain are never discarded',()=>{
  const second={...SHIELD_SPELL,entityKey:'spell:shield-variant',slug:'shield-variant',shortHintEn:'distinct source identity'};
  for(const query of ['Щит','кастую Щит','Shield (spell)']) {
    const result=resolveCandidatesWithDisambiguation(query,[SHIELD_SPELL,second,SHIELD_SPELL]);
    assert.equal(result.status,'ambiguous');assert.equal(result.candidates.length,2);
    assert.deepEqual(new Set(result.candidates.map(x=>x.entityKey)),new Set(['spell:shield','spell:shield-variant']));
  }
});

test('HOMONYM-10: Exact matches outrank FTS and intent mismatch never returns an unrelated identity',()=>{
  const fiery={...SHIELD_SPELL,entityKey:'spell:fire-shield',slug:'fire-shield',nameEn:'Fire Shield',nameRu:'Огненный щит'};
  assert.equal(resolveCandidatesWithDisambiguation('Щит',[SHIELD_SPELL],[fiery]).entity.entityKey,'spell:shield');
  assert.equal(resolveCandidatesWithDisambiguation('кастую Щит',[SHIELD_ARMOR]).status,'not_found');
  assert.equal(resolveCandidatesWithDisambiguation('Щит',[],[SHIELD_SPELL,fiery]).status,'ambiguous');
  assert.equal(resolveCandidatesWithDisambiguation('нет совпадения',[]).status,'not_found');
});

test('HOMONYM-11: Unicode normalization and word boundaries preserve names without false intents',()=>{
  assert.equal(normalizeLookupText(' «ЛЁГКОЕ» '),'легкое');
  assert.equal(detectIntentDomain('broadcast Shield'),null);
  assert.equal(detectIntentDomain('касторка'),null);
  assert.equal(detectIntentDomain('Castle'),null);
  assert.equal(detectIntentDomain('Shield (spell)'),'spell');
  assert.equal(detectIntentDomain('Shield (снаряжение)'),'equipment');
  assert.equal(detectIntentDomain('паук'),null);
});


const SHIELD_MARKET = {
  entityKey:'market:shield',entityType:'market',slug:'shield',nameEn:'Shield',nameRu:'Щит',
  shortHintRu:'1000 мм, 6 фнт',shortHintEn:'1000 cp, 6 lb',payload:{id:'shield',cp:1000,lb:6},
};
const THREE_SHIELDS = [SHIELD_ARMOR,SHIELD_MARKET,SHIELD_SPELL];

test('HOMONYM-12: Three Shields distinguish casting, equipping and item reference',()=>{
  for(const query of ['надеваю Щит','equip Shield','СРД предмет Щит','Щит (снаряжение)','Shield (armor)']) {
    const result=resolveCandidatesWithDisambiguation(query,THREE_SHIELDS);
    assert.equal(result.status,'resolved',query);assert.equal(result.entity.entityKey,'armor:shield');
    assert.equal(extractTargetPhrase(query),/shield/i.test(query)?'shield':'щит');
  }
  for(const query of ['кастую Щит','cast Shield','Shield (заклинание)']) {
    const result=resolveCandidatesWithDisambiguation(query,THREE_SHIELDS);
    assert.equal(result.status,'resolved',query);assert.equal(result.entity.entityKey,'spell:shield');
  }
});

test('HOMONYM-13: Purchasing and selling select only the market identity',()=>{
  for(const query of ['покупаю Щит','продаю Щит','buy Shield','sell Shield','purchase Shield','Shield (товар)','СРД товар Щит']) {
    const result=resolveCandidatesWithDisambiguation(query,THREE_SHIELDS);
    assert.equal(detectIntentDomain(query),'market',query);
    assert.equal(result.status,'resolved',query);assert.equal(result.entity.entityKey,'market:shield');
    assert.equal(extractTargetPhrase(query),/shield/i.test(query)?'shield':'щит');
  }
  assert.equal(resolveCandidatesWithDisambiguation('buy Shield',[SHIELD_SPELL,SHIELD_ARMOR]).status,'not_found');
  assert.equal(resolveCandidatesWithDisambiguation('equip Shield',[SHIELD_MARKET,SHIELD_SPELL]).status,'not_found');
});

test('HOMONYM-14: No context preserves all three and empty hints never produce empty parentheses',()=>{
  for(const query of ['СРД Щит','Shield','что делает Щит']) {
    const result=resolveCandidatesWithDisambiguation(query,THREE_SHIELDS.map(candidate=>({...candidate,shortHintRu:' ',shortHintEn:''})));
    assert.equal(result.status,'ambiguous',query);
    assert.deepEqual(new Set(result.candidates.map(candidate=>candidate.entityKey)),new Set(['armor:shield','market:shield','spell:shield']));
    assert.doesNotMatch(result.clarificationPromptRu,/\(\s*\)/);
    assert.doesNotMatch(result.clarificationPromptEn,/\(\s*\)/);
    assert.match(result.clarificationPromptRu,/товар рынка/);
    assert.match(result.clarificationPromptEn,/market item/);
  }
});
