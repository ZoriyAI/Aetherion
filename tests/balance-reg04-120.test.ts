import test from 'node:test';
import assert from 'node:assert/strict';
import {CLASS_CATALOG} from '../src/classes.ts';
import {verificationAdmissions,verificationScope,compareVerificationAdmissions} from '../scripts/verify-balance-120.ts';

test('versioned120 admissions publish exact six catalog classes and ten fixed seeds without fishing',()=>{
 const admissions=verificationAdmissions();assert.equal(admissions.length,120);assert.equal(new Set(admissions.map(a=>a.id)).size,120);
 assert.deepEqual(verificationScope.classes,['barbarian','bard','cleric','fighter','rogue','wizard']);
 assert.deepEqual(verificationScope.trialSeeds,[2026122301,2026122302,2026122303,2026122304,2026122305,2026122306,2026122307,2026122308,2026122309,2026122310]);
 for(const id of verificationScope.classes)assert.ok(CLASS_CATALOG.some(c=>c.id===id));
 assert.ok(admissions.every(a=>a.strictDnd2024&&a.worldFirst&&a.difficulty==='boss'&&a.policy==='live'&&a.maxSteps===300));
 assert.deepEqual(verificationAdmissions(),admissions);
});
test('paired admissions proof rejects different initialized states, commands or RNG traces',()=>{
 type Source=Parameters<typeof compareVerificationAdmissions>[0];
 const source={trials:[{admissionId:'retained-id',initialState:{initiative:12},traceHash:'trace',actions:{attack:1},initializationDraws:2,totalDraws:5}]} as unknown as Source;
 assert.equal(compareVerificationAdmissions(source,structuredClone(source)).sameVersionedAdmissions,true);
 for(const patch of [{admissionId:'other-id'},{initialState:{initiative:13}},{traceHash:'other-trace'},{actions:{attack:2}},{initializationDraws:3},{totalDraws:6}]){
  const changed=structuredClone(source);Object.assign(changed.trials[0],patch);assert.equal(compareVerificationAdmissions(source,changed).sameVersionedAdmissions,false);
 }
});
