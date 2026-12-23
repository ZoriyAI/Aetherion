import test from 'node:test';
import assert from 'node:assert/strict';
import { readCanonicalBooksSource } from '../src/srd-adapter/books-integrity.ts';

test('CANON-V2-01: All 30 spells have kind, Shield uses 1 Utilize Action, Skeleton & Giant Spider match SRD 5.2 p.322-323 and p.350-351', () => {
  const bundle = readCanonicalBooksSource();
  assert.equal(bundle.total_records, 110);

  const spells = bundle.records.filter((r) => r.entity_type === 'spell');
  assert.equal(spells.length, 30);
  for (const s of spells) {
    assert.ok(['attack', 'save', 'heal', 'buff', 'utility', 'control'].includes(String(s.payload.kind)), `Missing kind on ${s.slug}`);
  }

  const shieldArmor = bundle.records.find((r) => r.entity_key === 'armor:shield')!;
  assert.equal(shieldArmor.payload.donTime, '1 Utilize Action');
  assert.equal(shieldArmor.payload.doffTime, '1 Utilize Action');

  const skeleton = bundle.records.find((r) => r.entity_key === 'monster:skeleton')!;
  assert.deepEqual(skeleton.payload.vulnerabilities, ['bludgeoning']);
  assert.deepEqual(skeleton.payload.damageImmunities, ['poison']);
  assert.deepEqual(skeleton.payload.conditionImmunities, ['exhaustion', 'poisoned']);

  const spider = bundle.records.find((r) => r.entity_key === 'monster:giant-spider')!;
  assert.deepEqual(spider.payload.traits, ['Spider Climb', 'Web Walker']);
  const actions = spider.payload.actions as Array<Record<string, unknown>>;
  assert.equal(actions.length, 2);
  assert.equal((actions[0].bonusDamage as Record<string, unknown>).type, 'poison');
  assert.equal(actions[1].name, 'Web');
  assert.equal(actions[1].saveDc, 13);
});
