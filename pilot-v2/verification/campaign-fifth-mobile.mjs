// Run with Node 24+ and retained output from campaign-fifth-level.py.
// Real mobile validators/command construction against real JVM views, plus forged wire fields.
// Contract evidence only: no rendered browser, physical phone or human acceptance.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {commandFor,validateCampaignView} from '../mobile-shell/src/browser/campaign-client.mjs';

const root = process.argv[2];
const proof = JSON.parse(readFileSync(join(root,'proof.json'),'utf8'));
assert.equal(proof.status,'PASS');
assert.equal(proof.reached,5);
const fields = ['mode','evidence','face','gain','fixedGain','rollGains','proficiency'].sort();
const earned = new Set(), modes = new Set();
let views = 0, committed = 0, invalidViews = 0, invalidCommands = 0, reviews = 0;
let early, sample;
const forged = [
  {decision:'FIXED',gain:999}, {decision:'ROLL',face:1}, {decision:'FIXED',level:5},
  {decision:'FIXED',proficiency:3}, {decision:'ROLL',abilities:['CON','CON']},
  {decision:'FIXED',subclass:'CHAMPION'}, {decision:'FIXED',fightingStyle:'DEFENSE'},
  {decision:'REVIEW',evidence:'forged'}, {decision:'ROLL',fixedGain:8},
  {decision:'FIXED',rollGains:[3,4]}, {decision:null}, {decision:'fixed'},
];
function rejectCommand(view,input) {
  assert.throws(() => commandFor(view,'GROWTH',input,'p1'), /INVALID_COMMAND/);
  invalidCommands++;
}
function rejectView(view,mutate) {
  const copy = structuredClone(view);
  mutate(copy);
  assert.throws(() => validateCampaignView(copy), /INVALID_RESPONSE/);
  invalidViews++;
}
for (const [index,table] of proof.tables.entries()) {
  const records = readFileSync(join(root,'table-'+(index+1),'requests.jsonl'),'utf8');
  const chosen = new Set(), final = new Map();
  let previous;
  for (const line of records.trim().split('\n')) {
    const {request,response} = JSON.parse(line);
    if (response.status !== 200 || !response.view) continue;
    const view = response.view;
    validateCampaignView(view);
    if (view.phase === 'HANDOFF') {
      assert.deepEqual(Object.keys(view).sort(),['phase','revision','seat']);
      assert.equal(Object.hasOwn(view,'growth'),false);
    }
    if (view.growth && view.growth.level < 4) {
      assert.equal(Object.hasOwn(view.growth,'fifth'),false);
      if (view.growth.level === 3) early ??= view;
    }
    if (view.growth) final.set(view.seat,view);
    if (view.growth?.fifth) {
      const fifth = view.growth.fifth;
      views++;
      modes.add(fifth.mode);
      assert.deepEqual(Object.keys(fifth).sort(),fields);
      assert.equal(fifth.proficiency,3);
      assert.equal(view.growth.fourth.mode,'EARNED');
      for (const input of forged) rejectCommand(view,input);
      for (const decision of ['REVIEW','FIXED','ROLL']) {
        const allowed = fifth.mode === 'REVIEW' ? decision === 'REVIEW'
          : fifth.mode === 'CHOOSE' && decision !== 'REVIEW';
        if (allowed) {
          const command = commandFor(view,'GROWTH',{decision},'p1');
          assert.deepEqual(command.input,{decision});
          assert.equal(command.seat,view.seat);
        } else rejectCommand(view,{decision});
      }
      if (fifth.mode === 'EARNED') {
        assert.equal(view.growth.level,5);
        assert.equal(view.stats.proficiency,3);
        earned.add(view.growth.third.basis);
        sample ??= view;
      } else assert.equal(view.growth.level,4);
    }
    if (request?.verb === 'GROWTH' && previous?.growth?.fifth
      && previous.revision === request.expected && Object.keys(request.input).join(',') === 'decision') {
      const mode = previous.growth.fifth.mode;
      if (mode === 'REVIEW' && request.input.decision === 'REVIEW') {
        reviews++;
        assert.equal(view.growth.fifth.mode,'CHOOSE');
      }
      if (mode === 'CHOOSE' && ['FIXED','ROLL'].includes(request.input.decision)) {
        const cmd = commandFor(previous,request.verb,request.input,'p1',request.operation,response.gameId);
        assert.deepEqual(cmd.input,request.input);
        assert.equal(cmd.seat,request.seat);
        assert.equal(view.growth.level,5);
        assert.equal(view.growth.fifth.mode,'EARNED');
        assert.ok(!chosen.has(cmd.seat));
        chosen.add(cmd.seat);
        committed++;
      }
    }
    previous = view;
  }
  assert.equal(chosen.size,table.seats);
  assert.equal(final.size,table.seats);
  for (const [seat,view] of final) {
    assert.equal(view.growth.level,5);
    assert.equal(view.growth.fifth.mode,'EARNED');
    const award = table.fifthAwards.find(award => award.seat === seat);
    assert.ok(award);
    for (const key of ['evidence','face','gain','proficiency']) assert.equal(view.growth.fifth[key],award[key]);
  }
}
assert.equal(earned.size,12);
assert.equal(committed,12);
assert.equal(reviews,5);
assert.deepEqual([...modes].sort(),['CHOOSE','EARNED','REVIEW','WAIT']);
assert.ok(sample && early);
for (const key of fields) rejectView(sample,v => { delete v.growth.fifth[key]; });
for (const [key,value] of [
  ['mode','UNKNOWN'], ['mode','CHOOSE'], ['evidence',null], ['evidence',''],
  ['face',0], ['face',sample.growth.die+1], ['face',true], ['gain',999], ['gain',true],
  ['fixedGain',0], ['rollGains',[]], ['proficiency',2], ['proficiency','3'],
  ['abilities',['CON','CON']], ['subclass','CHAMPION'],
]) rejectView(sample,v => { v.growth.fifth[key] = value; });
rejectView(sample,v => { delete v.growth.fifth; });
rejectView(early,v => { v.growth.fifth = structuredClone(sample.growth.fifth); });
console.log(JSON.stringify({views,committed,reviews,classes:earned.size,invalidViews,invalidCommands,
  scope:'MOBILE_CONTRACTS_FROM_PACKAGED_JVM',humanAcceptance:false}));
