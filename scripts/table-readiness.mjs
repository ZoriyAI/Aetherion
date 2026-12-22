/** Observe the server's public session admission boundary, never a user's database.
 * --require-party makes missing 2/3/4-player admission a failing assertion.
 * Admission alone cannot establish character ownership or multiplayer playability.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';

const root = fileURLToPath(new URL('../', import.meta.url));
const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const address = '127.0.0.1';
const reserve = createServer();
reserve.listen(0, address);
await once(reserve, 'listening');
const { port } = reserve.address();
await new Promise(resolve => reserve.close(resolve));
const server = spawn(process.execPath, ['src/server.ts'], {
  cwd: root, stdio: ['ignore', 'pipe', 'inherit'],
  env: { ...process.env, PORT: String(port), AETHERION_DB: ':memory:', AETHERION_LLM_URL: '', AETHERION_SPEECH_URL: '' }
});
const exited = once(server, 'exit');
const signal = AbortSignal.timeout(15_000);
const config = {
  worldFirst: true, locale: 'ru-RU', setting: 'fantasy', scope: 'campaign', tone: 'heroic',
  worldPrompt: 'Затопленный город. Мы хотим договориться с дозорными и спасти библиотеку.',
  lines: '', veils: ''
};
async function observe(player_count) {
  const ws = new WebSocket(`ws://${address}:${port}/play`);
  const read = async () => JSON.parse(String((await once(ws, 'message', { signal }))[0]));
  try {
    assert.equal((await read()).type, 'HELLO');
    const request = {type: 'SESSION_CREATE', campaign_id: randomUUID(), player_id: randomUUID(),
      turn_id: randomUUID(), player_count, state_version: 0, offline: true, config};
    ws.send(JSON.stringify(request));
    const reply = await read();
    assert.equal(reply.turn_id, request.turn_id);
    assert.ok(['DRAFT_UPDATED', 'ERROR'].includes(reply.type));
    if (reply.type === 'DRAFT_UPDATED') {
      assert.equal(reply.campaign_id, request.campaign_id);
      assert.equal(reply.phase, 'session_zero');
    }
    return {player_count, response: reply.type, code: reply.code ?? null};
  } finally {
    ws.terminate();
  }
}
try {
  const ready = await Promise.race([once(server.stdout, 'data', {signal}), exited.then(() => [])]);
  assert.match(String(ready[0]), /AETHERION http:/);
  const health = await (await fetch(`http://${address}:${port}/health`, {signal})).json();
  assert.equal(health.version, version);
  const seats = [];
  for (const count of [1, 2, 3, 4]) seats.push(await observe(count));
  const partyAdmission = seats.slice(1).every(x => x.response === 'DRAFT_UPDATED');
  console.log(JSON.stringify({version, seats, partyAdmission}, null, 2));
  assert.equal(seats[0].response, 'DRAFT_UPDATED', 'Solo control failed');
  if (process.argv.includes('--require-party')) assert.ok(partyAdmission, '2–4 seat admission is incomplete');
} finally {
  if (server.exitCode === null) server.kill('SIGTERM');
  await exited;
}
