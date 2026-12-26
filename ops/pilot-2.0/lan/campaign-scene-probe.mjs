// Only the isolated verification process imports this scenario.
import assert from 'node:assert/strict';

export async function sceneProbe({cookie, send, command, line, restart}) {
  const setup = {starter:'p1', premise:'Обсерватория над облаками',
    heroes:[{seat:'p1',character:'Рин',basis:'CLERIC',skin:null}]};
  let view = await send(cookie, command(0, 'p1', 'CREATE', setup));
  const step = async (verb, input) => {
    const cmd = command(view.revision, 'p1', verb, input);
    view = await send(cookie, cmd);
    return cmd;
  };
  assert.deepEqual(view.people.map(x => x.person), ['Смотритель', 'Лея', 'Мира']);
  await step('ACCEPT');
  await step('SHEET', {strength:12,dexterity:14,constitution:14,intelligence:10,wisdom:16,charisma:8,
    classSkills:['MEDICINE','INSIGHT'],background:'SOLDIER',expertise:[],armor:null,shield:false,
    defense:'STANDARD',order:'PROTECTOR',preparedCureWounds:true});
  assert.equal(view.preparedCureWounds, true);
  await step('SPEAK', line('p1','Мой противник — Лея.'));
  assert.equal(view.activity.person, 'Лея');
  await step('CONFIRM', {speed:30});
  assert.equal(view.battle.person, 'Лея');
  if (view.battle.next === 'npc') await step('NPC_STEP');
  assert.ok(view.battle.legal.includes('CURE_SELF'));
  const before = view;
  const refusal = await step('SPEAK', line('p1','Не трачу последнее лечение.'));
  assert.equal(view.answer.kind, 'ASK');
  assert.deepEqual(view.battle, before.battle);
  assert.deepEqual(view.runtime, before.runtime);
  await restart();
  assert.deepEqual(await send(cookie, {}), view);
  assert.deepEqual(await send(cookie, refusal), view);
  await step('SPEAK', line('p1','Лечу себя.'));
  assert.equal(view.answer.kind, 'ASK');
  assert.deepEqual(view.battle, before.battle);
  assert.deepEqual(view.runtime, before.runtime);
  const cast = await step('BATTLE', {order:'CURE_SELF'});
  assert.equal(view.battle.dice.length, 2);
  assert.ok(view.battle.dice.every(n => Number.isInteger(n) && n >= 1 && n <= 8));
  assert.equal(view.runtime.slots[0].used, 1);
  assert.ok(!view.battle.legal.includes('CURE_SELF'));
  await send(cookie, command(view.revision, 'p1', 'BATTLE', {order:'CURE_SELF'}), 400);
  await restart();
  assert.deepEqual(await send(cookie, {}), view);
  assert.deepEqual(await send(cookie, cast), view);
}

export async function runtimeProbe(cookie, view, {command, send, line, fault, restart}) {
  const step = async (verb, input) => {
    const cmd = command(view.revision, 'p1', verb, input);
    view = await send(cookie, cmd);
    return cmd;
  };
  assert.equal(view.stats.ac, 18, 'admitted chain mail and trained shield');
  await step('SPEAK', line('p1', 'SHORT'));
  assert.equal(view.minute, 0);
  await step('CONFIRM');
  assert.equal(view.minute, 60);
  const spent = await step('REST_SPEND');
  assert.equal(view.runtime.availableHitDice.length, 0);
  assert.deepEqual(await send(cookie, spent), view);
  await step('REST_FINISH');
  await step('SPEAK', line('p1', 'LONG'));
  await step('CONFIRM');
  assert.deepEqual(view.runtime.availableHitDice, [10]);
  assert.equal(view.minute, 540);
  await step('SPEAK', line('p1', 'DUEL'));
  await step('CONFIRM', {speed:30});
  fault('unknown');
  if (view.battle.next === 'p1') {
    const before = view.battle;
    await step('SPEAK', line('p1', 'Неопределённая тактика'));
    assert.equal(view.answer.kind, 'ASK');
    assert.deepEqual(view.battle, before);
    await step('BATTLE', {order:'END_TURN'});
  }
  const retry = command(view.revision, 'p1', 'NPC_STEP');
  await send(cookie, retry, 503);
  fault('malformed');
  await send(cookie, retry, 503);
  fault(null);
  assert.deepEqual(await send(cookie, {}), view);
  view = await send(cookie, retry);
  assert.equal(view.battle.next, 'p1');
  assert.equal(view.battle.reaction, true);
  assert.equal(view.battle.distance, 5);
  assert.equal(JSON.stringify(view).includes('initiative'), false);
  await restart();
  assert.deepEqual(await send(cookie, {}), view);
  await send(cookie, command(view.revision, 'p1', 'NPC_STEP'), 400);
  const declined = await step('REACT', {accept:false});
  assert.equal(view.battle.distance, 10);
  assert.deepEqual(await send(cookie, declined), view);
  await step('NPC_STEP');
  assert.equal(view.battle.outcome, 'TRUCE');
  const held = view.equippedWeapon;
  await step('SPEAK', line('p1', 'DUEL'));
  await step('CONFIRM', {speed:30});
  if (view.battle.next === 'p1') await step('BATTLE', {order:'END_TURN'});
  await step('NPC_STEP');
  assert.ok(view.battle.legal.includes('ACCEPT_WEAPON'));
  assert.deepEqual(view.equippedWeapon, held);
  const accepted = await step('REACT', {accept:true,weapon:true});
  assert.ok(view.battle.dice.length > 0);
  assert.equal(view.battle.distance, view.battle.outcome === 'NPC_DOWN' ? 5 : 10);
  await restart();
  assert.deepEqual(await send(cookie, {}), view);
  assert.deepEqual(await send(cookie, accepted), view);
}
