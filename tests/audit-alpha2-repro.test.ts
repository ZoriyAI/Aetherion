import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const repoRoot = resolve(process.env.AUDIT_REPO_ROOT || '.');
const load = (rel: string) => import(pathToFileURL(resolve(repoRoot, rel)).href);

test('AUD-P0-01: SESSION_CREATE must accept 2..4 players (player_count_target) instead of hardcoding === 1', async () => {
  const { openStore } = await load('src/store.ts');
  const store = openStore(':memory:');
  for (const count of [2, 3, 4]) {
    const res = await store.draft({
      type: 'SESSION_CREATE',
      campaign_id: randomUUID(),
      player_id: randomUUID(),
      turn_id: randomUUID(),
      state_version: 0,
      action: '',
      player_count: count,
      config: {
        worldFirst: true,
        setting: 'fantasy',
        locale: 'ru-RU',
        tone: 'героическое фэнтези',
        worldPrompt: 'Пограничная крепость у шлюза старой плотины.',
        scope: 'campaign',
        archetype: 'SPECIALIST',
        heroName: '',
        lines: '',
        veils: '',
      },
    });
    assert.equal(res.type, 'DRAFT_UPDATED', `Expected DRAFT_UPDATED for player_count=${count}`);
  }
});

test('AUD-P0-05: Strict D&D 2024 mode must disable Solo Ward (tempHP/acBonus) and house-rule combat-influence/potion cap', async () => {
  const { createGame, legalActions } = await load('src/game.ts');
  const g = createGame({
    locale: 'ru-RU',
    setting: 'fantasy',
    scope: 'campaign',
    archetype: 'CASTER',
    classId: 'bard',
    speciesId: 'human',
    backgroundId: 'entertainer',
    heroName: 'Лира',
    tone: 'классическое фэнтези',
    worldPrompt: 'Портовый город у шлюза.',
    lines: '',
    veils: '',
    strictDnd2024: true,
  } as any, undefined, () => 10);
  assert.equal(g.tempHP, 0, 'Strict D&D 2024 mode must not inject Solo Ward tempHP');
  const acts = legalActions(g);
  assert.equal(acts.some((a: any) => a.id === 'combat-influence'), false, 'Strict D&D 2024 mode must hide house-rule combat-influence');
});

test('AUD-P1-02: Bard L1 battle recommendation must not blindly choose 1d4 Vicious Mockery over weapon attack', async () => {
  const { recommendBattleAction } = await load('src/game.ts');
  const { createClassBalanceAdapter, seededRng } = await load('scripts/live-balance.ts');
  const adapter = createClassBalanceAdapter('bard', 1, 'boss', true);
  const g = adapter.create(seededRng(20261222));
  const avail = adapter.actions(g);
  const rec = recommendBattleAction(g, avail);
  assert.ok(rec, 'Expected a battle recommendation');
  assert.notEqual(rec.id, 'class:spell:bard:vicious-mockery', 'Bard L1 should prefer higher-DPR attack over 1d4 Vicious Mockery against full-HP boss');
});
