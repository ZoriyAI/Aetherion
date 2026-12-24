import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { ItemAccess } from './access.mjs';

test('DEV4-BUG-05 idempotent create tolerates pre-existing ready marker on retry race', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aetherion-dev4-'));
  const token = 'a'.repeat(64);
  const opId = 'b'.repeat(32);
  const who = createHash('sha256').update(token).digest('hex');
  const session = createHash('sha256').update(who + ':' + opId).digest('hex');
  const access = new ItemAccess(dir, async (sessionDir) => {
    // Simulate concurrent retry committing the ready marker before first caller writes it
    await writeFile(join(sessionDir, 'ready'), '1', { flag: 'wx', mode: 0o600 });
    return {
      version: 1,
      labels: {
        RU: { name: 'Посох', description: 'Описание' },
        EN: { name: 'Staff', description: 'Description' },
      },
      details: { inspection: { materials: {} } },
    };
  });
  const res = await access.request(token, 'create', { item: 'staff', stateVersion: 0, operationId: opId });
  assert.equal(res.stateVersion, 1);
  assert.equal(res.session, session);
});
