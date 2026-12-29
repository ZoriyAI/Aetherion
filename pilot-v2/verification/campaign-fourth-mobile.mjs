// Run with Node 24 and the retained output directory of campaign-fourth-level.py.
// Exercise the real phone validators against real JVM views, including retries and session changes.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {commandFor,validateCampaignView} from '../mobile-shell/src/browser/campaign-client.mjs';

const root = process.argv[2];
const proof = JSON.parse(readFileSync(join(root,'proof.json'),'utf8'));
assert.equal(proof.status,'PASS');
assert.equal(proof.reached,4);
const earned = new Set();
let views = 0, committed = 0;
for (const [index,table] of proof.tables.entries()) {
  const records = readFileSync(join(root,'table-'+(index+1),'requests.jsonl'),'utf8');
  const chosen = new Set();
  let previous;
  for (const line of records.trim().split('\n')) {
    const {request,response} = JSON.parse(line);
    if (response.status !== 200 || !response.view) continue;
    const view = response.view;
    validateCampaignView(view);
    if (view.phase === 'HANDOFF') {
      assert.equal(Object.hasOwn(view,'growth'),false);
      assert.equal(Object.hasOwn(view,'sheet'),false);
    }
    if (view.growth?.fourth) {
      views++;
      if (view.growth.level === 4) {
        earned.add(view.growth.third.basis);
        assert.equal(view.growth.fifth.mode,'WAIT');
        for (const decision of ['REVIEW','FIXED','ROLL']) {
          assert.throws(() => commandFor(view,'GROWTH',{decision},'p1'), /INVALID_COMMAND/);
        }
      }
    }
    if (request?.verb === 'GROWTH' && request.input?.abilities && previous?.growth?.fourth?.mode === 'CHOOSE'
        && previous.revision === request.expected) {
      const cmd = commandFor(previous,request.verb,request.input,'p1',request.operation,response.gameId);
      assert.deepEqual(cmd.input,request.input);
      assert.equal(cmd.seat,request.seat);
      assert.equal(view.growth.level,4);
      assert.deepEqual(view.growth.fourth.options[0].abilities,cmd.input.abilities);
      assert.ok(!chosen.has(cmd.seat));
      chosen.add(cmd.seat);
      committed++;
    }
    previous = view;
  }
  assert.equal(chosen.size,table.seats);
}
assert.equal(earned.size,12);
console.log(JSON.stringify({views,committed,classes:earned.size,pausedBeforeNewMilestone:true,
  scope:"MOBILE_CONTRACTS_FROM_PACKAGED_JVM",humanAcceptance:false}));
