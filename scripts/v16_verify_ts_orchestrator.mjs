import assert from 'node:assert/strict';
import {
  createTableSession,
  setHostWorld,
  assignSeatHero,
  handlePttVoiceIntent,
  findSilentSeatForSpotlight,
  openPrivacyCurtain,
  revealPrivacyCurtain,
  dismissPrivacyCurtain,
  beginCombatTurnOrder,
  advanceTurnHandoff,
  openReactionWindow,
  submitReactionDecision,
} from '../engine/shared_phone_table_orchestrator_v16.ts';
import { resolveObjectDamage2024 } from '../engine/dnd2024_core_mechanics_v13.ts';

// 1. Test 1, 2, 3, and 4 player table creation + Strict D&D 2024 flags
for (const count of [1, 2, 3, 4]) {
  const st = createTableSession(count, 'shared_device', true, 1000);
  assert.equal(st.seats.length, count);
  assert.equal(st.rulesFlags.strictDnd2024, true);
  assert.equal(st.rulesFlags.soloWardEnabled, false);
  assert.equal(st.rulesFlags.potionPerCombatCap, null);
  assert.equal(st.rulesFlags.combatInfluenceHouseRule, false);
  assert.equal(st.rulesFlags.longRestCooldownHours, 24);
}

// 2. Full 4-player Session 0 on 1 shared phone: Host sets custom steampunk world -> 4 players name & pick classes
let s = createTableSession(4, 'shared_device', true, 1000);
s = setHostWorld(s, {
  worldId: 'w-steampunk-dam',
  settingTag: 'steampunk-noir',
  worldPrompt: 'Затонувшая паровая плотина, паровая алхимия вместо классической магии.',
  laws: ['Открытый огонь запрещён у газовых шлюзов'],
});
assert.equal(s.phase, 'session_zero_heroes');

const heroes = [
  [1, 'Аня', 'Кассандра', 'class:rogue', 'Шлюзовый лазутчик', 'species:human', 'background:criminal', 24, 15],
  [2, 'Дима', 'Торн', 'class:fighter', 'Броненосец дамбы', 'species:dwarf', 'background:soldier', 31, 17],
  [3, 'Оля', 'Лира', 'class:bard', 'Резонансный бард', 'species:elf', 'background:entertainer', 21, 14],
  [4, 'Игорь', 'Бром', 'class:wizard', 'Хранитель вентилей', 'species:gnome', 'background:sage', 18, 12],
];
for (const [seat, real, hero, cId, disp, sp, bg, hp, ac] of heroes) {
  s = assignSeatHero(s, seat, {
    playerRealName: real, heroName: hero, canonicalClassId: cId, displayClassName: disp,
    canonicalSpeciesId: sp, backgroundId: bg, maxHp: hp, ac,
  });
}
assert.equal(s.phase, 'free_table');
assert.equal(s.seats.every((x) => x.ready), true);

// 3. Per-Seat PTT + Conflict detection + Anti-Silence Spotlight + Privacy Curtain
const ptt1 = handlePttVoiceIntent(s, { seatIndex: 3, transcript: 'Я отвлекаю дозорного у шлюза', nowMs: 20_000, bargeIn: true });
assert.equal(ptt1.conflictDetected, false);
assert.equal(ptt1.proposedStake.requiresStakeConfirm, true);
s = ptt1.state;

const ptt2 = handlePttVoiceIntent(s, { seatIndex: 2, transcript: 'Я выбиваю дверь шлюза молотом!', nowMs: 25_000 });
assert.equal(ptt2.conflictDetected, true, 'Hostile intent over pending stealth/social plan must trigger conflict check');
s = ptt2.state;

const silent = findSilentSeatForSpotlight(s, 150_000, 120_000);
assert.ok(silent && [1, 4].includes(silent.seatIndex), 'Silent seat must be detected for spotlight');

s = openPrivacyCurtain(s, 1, 'Лично для Кассандры', 'Ты заметила скрытую сигнальную струну за петлёй.');
assert.equal(s.privacyCurtain?.revealed, false);
s = revealPrivacyCurtain(s);
assert.equal(s.privacyCurtain?.revealed, true);
s = dismissPrivacyCurtain(s);
assert.equal(s.privacyCurtain, null);

// 4. Combat Turn Handoff + Reaction Window (duplicate + late packet protection)
const cb = beginCombatTurnOrder(s, [
  { actorId: 'seat2', seatIndex: 2, displayName: 'Торн', initiative: 18, hp: 31 },
  { actorId: 'enemy1', seatIndex: null, displayName: 'Страж шлюза', initiative: 15, hp: 40 },
  { actorId: 'seat4', seatIndex: 4, displayName: 'Бром', initiative: 11, hp: 18 },
]);
s = cb.state;
assert.equal(cb.activeEntry.seatIndex, 2);

s = openReactionWindow(s, { windowId: 'rw-1', trigger: 'attack_hit', eligibleSeats: [4], expiresAtMs: 200_000 });
assert.equal(s.phase, 'reaction_window');

const dec1 = submitReactionDecision(s, { windowId: 'rw-1', seatIndex: 4, decision: 'use', actionId: 'shield', turnId: 't-1', nowMs: 160_000 });
assert.equal(dec1.result, 'accepted');
assert.equal(dec1.state.phase, 'combat_turn');
assert.equal(dec1.state.seats.find((x) => x.seatIndex === 4)?.reactionAvailable, false);

// Late packet after window resolved
const late = submitReactionDecision(dec1.state, { windowId: 'rw-1', seatIndex: 4, decision: 'use', actionId: 'shield', turnId: 't-2', nowMs: 161_000 });
assert.equal(late.result, 'window_closed');

// Advance turn handoff
const nextTurn = advanceTurnHandoff(dec1.state);
assert.equal(nextTurn.activeEntry.seatIndex, null);

// 5. Verify v13 object damage case-insensitivity + RAW Immunity-first order
const clothBelow = resolveObjectDamage2024({ material: 'Cloth', size: 'Medium', damageType: 'fire', rawDamage: 8, damageThreshold: 10 });
assert.equal(clothBelow.finalDamage, 0);
const clothAt = resolveObjectDamage2024({ material: 'Cloth', size: 'Medium', damageType: 'fire', rawDamage: 10, damageThreshold: 10 });
assert.equal(clothAt.finalDamage, 20);
assert.equal(clothAt.destroyed, true);

console.log('V16_TS_ORCHESTRATOR_VERIFICATION: ALL PASSED (100%)');
