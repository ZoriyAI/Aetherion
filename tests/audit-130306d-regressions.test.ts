import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openStore } from '../src/store.ts';
import * as partySpells from '../src/party-spells.ts';

test('BUG-01 (P0, table-store.ts:133): multi_device 2-4 seat campaign defaults strictDnd2024=true and survives RESUME', async () => {
  const store: any = openStore(':memory:');
  try {
    const cid = randomUUID(), pid = randomUUID();
    const created: any = await store.table.create({
      type: 'SESSION_CREATE',
      turn_id: randomUUID(),
      campaign_id: cid,
      player_id: pid,
      player_count: 2,
      table_mode: 'multi_device',
      locale: 'ru-RU',
      offline: true,
      config: { worldPrompt: 'Крепость у реки', setting: 'high-fantasy', tone: 'heroic', lines: '', veils: '', startLevel: 3, heroName: 'P1', archetype: 'VANGUARD' }
    });
    assert.equal(created.config?.strictDnd2024, true, 'multi_device create must default config.strictDnd2024=true');
    const resumed: any = await store.table.handle({
      type: 'RESUME',
      turn_id: randomUUID(),
      campaign_id: cid,
      player_id: pid,
      seat_token: created.seat_token
    });
    const sync = store.table.project(cid, pid);
    assert.equal(sync?.strictDnd2024, true, 'RESUME ROOM_SYNC must report strictDnd2024=true');
  } finally {
    store.close();
  }
});

test('BUG-02 (P1, SRD 5.2 p.105): ritual spells Detect Magic, Identify, Comprehend Languages support +10 min slotless ritual casting out of combat', () => {
  const rituals = (partySpells as any).RITUAL_SPELLS;
  assert.ok(rituals, 'RITUAL_SPELLS catalog must exist');
  assert.equal(rituals['detect-magic']?.ritual, true);
  assert.equal(rituals['identify']?.ritual, true);
  assert.equal(rituals['comprehend-languages']?.ritual, true);
  assert.equal((partySpells as any).RITUAL_EXTRA_MINUTES, 10);
  const fn = (partySpells as any).canCastAsRitual;
  assert.equal(typeof fn, 'function');
  assert.equal(fn('detect-magic', false), true);
  assert.equal(fn('detect-magic', true), false);
  assert.equal(fn('fireball', false), false);
});
