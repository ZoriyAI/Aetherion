// Real HTTP -> verified distribution -> JVM -> SQLite proof with a local test model.
// This deterministic model is a test fixture, never a gameplay fallback or AI-quality claim.
import assert from 'node:assert/strict';
import {validateCampaignView} from '../../../pilot-v2/mobile-shell/src/browser/campaign-client.mjs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, writeFile, readdir, stat } from 'node:fs/promises';
import { networkInterfaces, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { http, unusedPort, startPreview, stopPreview } from './campaign-probe.mjs';
import { fighterSheet, modelFixture, assertCheckResult } from './campaign-fixtures.mjs';

const [archive, nic, checksum] = process.argv.slice(2);
assert.ok(archive && nic && /^[a-f0-9]{64}$/.test(checksum),
  'Usage: node verify-campaign.mjs <server ZIP> <private NIC> <trusted ZIP SHA256>');
const addresses = networkInterfaces()[nic]?.filter(row => row.family === 'IPv4' && !row.internal);
assert.equal(addresses?.length, 1, 'select one active private IPv4 interface');
const address = addresses[0].address;
const root = await mkdtemp(join(tmpdir(), 'aetherion-campaign-jvm-'));
console.log('Retained private verification directory: ' + root);
let modelCalls = 0, unavailable = false, unknown = false;
const model = createServer(async (req, res) => {
  try {
    assert.equal(req.url, '/v1/chat/completions');
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    assert.equal(input.model, 'campaign-http-contract');
    modelCalls++;
    if (unavailable) { res.writeHead(503).end(); return; }
    const content = unknown && input.response_format.json_schema.name === 'TACTIC'
      ? {order:'UNKNOWN'} : modelFixture(input);
    res.writeHead(200, {'Content-Type':'application/json'});
    res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(content)}}]}));
  } catch {
    res.writeHead(500).end();
  }
});
model.listen(0, '127.0.0.1');
await once(model, 'listening');
const port = await unusedPort(address), origin = `http://${address}:${port}`;
const env = {...process.env, AETHERION_CAMPAIGN:'1', AETHERION_PREVIEW_HOME:root,
  AETHERION_PREVIEW_PORT:String(port), AETHERION_AI_PORT:String(model.address().port),
  AETHERION_AI_MODEL:'campaign-http-contract', AETHERION_RECALL:'0'};
delete env.AETHERION_TABLE_FILE;
const launcher = fileURLToPath(new URL('./run.sh', import.meta.url));
const args = [launcher, resolve(archive), nic, checksum];
let preview;
const start = async () => {
  preview = await startPreview('/bin/bash', args, env, origin, join(root, 'server.log'));
  assert.equal(JSON.parse((await http(origin + '/health')).text).mode, 'campaign-v3');
};
async function browser() {
  const page = await http(origin + '/campaign');
  assert.equal(page.status, 200);
  return page.headers['set-cookie'][0].split(';')[0];
}
async function send(cookie, command, expected = 200) {
  const response = await http(origin + '/api/campaign', {method:'POST',
    body:typeof command === 'string' ? command : JSON.stringify(command),
    headers:{Origin:origin, 'X-Preview':'1', 'Content-Type':'application/json', Cookie:cookie}});
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(response.status, expected);
  const result = JSON.parse(response.text);
  assert.equal(result.status, expected);
  assert.deepEqual(Object.keys(result).sort(), ['status','view']);
  if (expected !== 200) assert.equal(result.view, null);
  return validateCampaignView(result.view);
}
const command = (expected, seat, verb, input = {}) => ({
  operation:randomBytes(16).toString('hex'), expected, seat, verb, input,
});
const group = count => ({starter:count === 1 ? 'p1' : 'p3', premise:'Плавающий город ищет мирный путь к берегу',
  heroes:Array.from({length:count}, (_, i) => ({seat:`p${i + 1}`, character:`Герой ${i + 1}`, basis:'FIGHTER', skin:null}))});
const line = (seat, words, kind = 'FREE', thread = null) => ({line:{seat, kind, thread, words}, confirmed:kind !== 'QUESTION'});
let checks = 0;
const rolls = [];
try {
  await start();
  const solo = await browser(), party = await browser();
  assert.equal(await send(solo, {}), null);
  assert.equal(await send(party, {}), null);
  for (const [cookie, count] of [[solo,1], [party,4]]) {
    const company = group(count), seat = company.starter;
    const create = command(0, seat, 'CREATE', company);
    let view = await send(cookie, create);
    assert.equal(view.phase, 'DRAFT');
    assert.equal(view.company.heroes.length, count);
    const before = modelCalls;
    assert.deepEqual(await send(cookie, create), view);
    assert.equal(modelCalls, before, 'idempotent retry must not invoke model');
    await send(cookie, {...create, operation:randomBytes(16).toString('hex')}, 409);
    const duplicate = JSON.stringify(command(view.revision, seat, 'REJECT')).replace('"verb":"REJECT"', '"verb":"ACCEPT","verb":"REJECT"');
    await send(cookie, duplicate, 400);
    await send(cookie, JSON.stringify({}) + ' {}', 400);
    assert.deepEqual(await send(cookie, {}), view);
    assert.equal(modelCalls, before);
    view = await send(cookie, command(view.revision, seat, 'EDIT', {premise:'Город выбирает иной берег'}));
    assert.equal(view.canUndo, true);
    view = await send(cookie, command(view.revision, seat, 'UNDO'));
    assert.equal(view.company.premise, company.premise);
    view = await send(cookie, command(view.revision, seat, 'ACCEPT'));
    assert.equal(view.phase, 'PLAY');
    view = await send(cookie, command(view.revision, seat, 'SPEAK', line(seat, 'Что известно?', 'QUESTION')));
    assert.equal(view.answer.kind, 'ANSWER');
    assert.equal(view.recent.length, 0);
    view = await send(cookie, command(view.revision, seat, 'SPEAK', line(seat, 'clarify')));
    assert.equal(view.answer.kind, 'ASK');
    assert.equal(view.pending.words, 'clarify');
    const withoutSheet = modelCalls;
    view = await send(cookie, command(view.revision, seat, 'SPEAK', line(seat, 'rule')));
    assert.equal(view.answer.kind, 'RULE');
    assert.equal(view.recent.length, 0);
    assert.equal(modelCalls, withoutSheet + 1, 'no sheet: do not request a check proposal');
    view = await send(cookie, command(view.revision, seat, 'SPEAK', line(seat, 'Объясняю свой отказ', 'DECLINE', 'CENTRAL')));
    assert.equal(view.decisions[seat].CENTRAL, 'DECLINE');
    assert.equal(view.pending, null);
    unavailable = true;
    await send(cookie, command(view.revision, seat, 'SPEAK', line(seat, 'Обращаюсь снова')), 503);
    unavailable = false;
    assert.deepEqual(await send(cookie, {}), view, 'model failure must preserve the save');
    if (count === 4) {
      view = await send(cookie, command(view.revision, seat, 'PASS', {next:'p2'}));
      assert.deepEqual(Object.keys(view).sort(), ['phase','revision','seat']);
      assert.equal(view.phase, 'HANDOFF');
      assert.deepEqual(await send(cookie, {}), view);
      view = await send(cookie, command(view.revision, 'p2', 'REVEAL'));
      view = await send(cookie, command(view.revision, 'p2', 'SPEAK', line('p2', 'Принимаю просьбу', 'FOLLOW', 'CENTRAL')));
      assert.equal(view.decisions.p2.CENTRAL, 'FOLLOW');
      assert.equal(view.decisions.p3.CENTRAL, 'DECLINE');
    }
    const active = count === 4 ? 'p2' : seat;
    assert.equal(view.weaponOptions.length, 19);
    const sheet = count === 1 ? {...fighterSheet(), weapon:'weapon:longsword', weaponAbility:'STR'} : fighterSheet();
    view = await send(cookie, command(view.revision, active, 'SHEET', sheet));
    assert.equal(view.equippedWeapon?.id, sheet.weapon);
    const withSheet = modelCalls;
    view = await send(cookie, command(view.revision, active, 'SPEAK', line(active, 'rule')));
    assert.equal(view.answer.kind, 'RULE');
    assert.equal(modelCalls, withSheet + 3, 'sheet: activity classification, narration then a separate check proposal');
    const pending = view;
    await stopPreview(preview);
    await start();
    assert.deepEqual(await send(cookie, {}), pending, 'pending check must survive restart');
    const roll = command(view.revision, active, 'ROLL');
    const beforeRoll = modelCalls;
    view = await send(cookie, roll);
    assertCheckResult(view);
    assert.equal(modelCalls, beforeRoll, 'Kotlin rolls without a model call');
    assert.deepEqual(await send(cookie, roll), view, 'repeat operation must not reroll');
    assert.equal(modelCalls, beforeRoll);
    rolls.push({cookie, command:roll, view});
    checks++;
  }
  const beforeSolo = await send(solo, {}), beforeParty = await send(party, {});
  assert.equal(beforeSolo.company.heroes.length, 1);
  assert.equal(beforeParty.company.heroes.length, 4);
  await stopPreview(preview);
  await start();
  assert.deepEqual(await send(solo, {}), beforeSolo);
  assert.deepEqual(await send(party, {}), beforeParty);
  for (const roll of rolls) {
    const before = modelCalls;
    assert.deepEqual(await send(roll.cookie, roll.command), roll.view, 'same roll survives server restart');
    assertCheckResult(await send(roll.cookie, {}));
    assert.equal(modelCalls,before);
  }
  await runtimeProbe(solo, beforeSolo);
  assert.deepEqual(await send(party, {}), beforeParty, 'another campaign must stay untouched');
  const campaigns = join(root, checksum, 'samples', 'campaigns');
  const directories = await readdir(campaigns);
  assert.equal(directories.length, 2);
  for (const directory of directories) assert.equal((await stat(join(campaigns, directory))).mode & 0o077, 0);
  const receipt = {status:'PASS',subject:'HTTP -> verified JVM -> SQLite campaign wiring',
    model:'local deterministic test fixture',modelCalls,partySizes:[1,4],checks,
    sheetsAndRolls:rolls.length, persistedRolls:true, runtime:true, pausedReaction:true,unknownNpcRetry:true,armedReaction:true,
    physicalPhone:false,liveModelQuality:false,humanGameAcceptance:false};
  await writeFile(join(root, 'result.json'), JSON.stringify(receipt, null, 2) + '\n', {mode:0o600,flag:'wx'});
  console.log(JSON.stringify(receipt));
} finally {
  await stopPreview(preview);
  await new Promise(resolve => model.close(resolve));
}


async function runtimeProbe(cookie, view) {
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
  unknown = true;
  if (view.battle.next === 'p1') {
    const before = view.battle;
    await step('SPEAK', line('p1', 'Неопределённая тактика'));
    assert.equal(view.answer.kind, 'ASK');
    assert.deepEqual(view.battle, before);
    await step('BATTLE', {order:'END_TURN'});
  }
  await send(cookie, command(view.revision, 'p1', 'NPC_STEP'), 503);
  assert.deepEqual(await send(cookie, {}), view);
  unknown = false;
  await step('NPC_STEP');
  assert.equal(view.battle.next, 'p1');
  assert.equal(view.battle.reaction, true);
  assert.equal(view.battle.distance, 5);
  assert.equal(JSON.stringify(view).includes('initiative'), false);
  await stopPreview(preview);
  await start();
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
  await stopPreview(preview);
  await start();
  assert.deepEqual(await send(cookie, {}), view);
  assert.deepEqual(await send(cookie, accepted), view);
}
