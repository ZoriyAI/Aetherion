import { strict as assert } from 'node:assert';
import test from 'node:test';
import { campaignEnvironment, campaignMetrics, recallDiagnostics } from './campaign-access.mjs';

test('narration feedback allows only fixed review codes and two attempt numbers', () => {
  const allowed = ['REPLY_LIMIT','DEVELOPMENT_LIMIT','REPLY_FORMAT','DEVELOPMENT_FORMAT',
    'MIXED_OFFER','HERO_ACTION','REPEATED_EXCHANGE','INVALID_PROPOSAL']
    .map((reason, n) => 'NARRATION_REJECT attempt=' + (1 + n % 2) + ' reason=' + reason);
  const foreign = [allowed[0] + ' private', 'x' + allowed[0], allowed[0].replace('1', '3'),
    allowed[1].replace('2', '0'), allowed[0].replace('REPLY_LIMIT', 'private'), allowed[0] + '\u0000'];
  assert.deepEqual(campaignMetrics([...foreign, ...allowed].join('\r\n')), allowed);
});

test('only an operator profile path, no individual provider overrides or untrusted logs', () => {
  const profile = '/operator/table.json';
  const env = campaignEnvironment({ AETHERION_KNOWLEDGE_CONFIG: profile, AETHERION_KNOWLEDGE_URL: 'ignored',
    AETHERION_OPEN5E_TOKEN: 'private', AETHERION_MCP_COMMAND: 'ignored' });
  assert.equal(env.AETHERION_KNOWLEDGE_CONFIG, profile);
  assert.equal(env.AETHERION_KNOWLEDGE_URL, undefined);
  assert.equal(env.AETHERION_OPEN5E_TOKEN, undefined);
  assert.equal(env.AETHERION_MCP_COMMAND, undefined);
  assert.equal(campaignEnvironment({}).AETHERION_KNOWLEDGE_CONFIG, undefined);
  const safe = ['KNOWLEDGE status=DISABLED reason=INVALID_CONFIG', 'GM_REFERENCE status=DISABLED reason=LOOKUP_FAILED'];
  assert.deepEqual(recallDiagnostics([...safe, safe[0] + profile, safe[1] + ' private'].join('\n')), safe);
});

test('knowledge metrics expose fixed codes only, never tool arguments, replies or private subjects', () => {
  const safe = ['KNOWLEDGE_TOOL role=GM tool=OPEN5E status=OK',
    'KNOWLEDGE_TOOL role=ARCHITECT tool=MCP_CATALOG status=UNAVAILABLE'];
  const unsafe = [safe[0] + ' private', 'x' + safe[1], safe[0].replace('GM', 'npc:p1'),
    safe[0].replace('OPEN5E', 'OPEN5E:SPELLS'), safe[0].replace('OK', 'secret')];
  assert.deepEqual(campaignMetrics([...safe, ...unsafe].join('\n')), safe);
});
