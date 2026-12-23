import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');

test('DB-LOC-01: Shillelagh uses PHB 2024 RUS "Волшебная дубинка" and does not collide with Club ("Дубинка")', () => {
  const glossary = JSON.parse(readFileSync(resolve(root, 'data/srd-2024/reviewed/glossary.json'), 'utf8'));
  const entries = glossary.entries ?? glossary;
  assert.equal(entries['spell:shillelagh'].ru, 'Волшебная дубинка');
});

test('DB-LOC-02: Monk/Rogue Evasion uses PHB 2024 RUS "Увёртливость" and does not collide with Dodge ("Уклонение")', () => {
  const table = JSON.parse(readFileSync(resolve(root, 'data/srd-2024/reviewed/table.json'), 'utf8'));
  const evasionRows = table.filter((r) => r.slug === 'monk-level-7-evasion' || r.slug === 'rogue-level-7-evasion');
  assert.equal(evasionRows.length, 2);
  for (const row of evasionRows) {
    assert.equal(row.nameRu, 'Увёртливость');
  }
});
