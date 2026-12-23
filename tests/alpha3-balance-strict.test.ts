import test from 'node:test';
import assert from 'node:assert/strict';
import {createClassBalanceAdapter,seededRng,runTrial} from '../scripts/live-balance.ts';
import {recommendBattleAction,view} from '../src/game.ts';
test('strict balance adapter constructs the actual strict game; default adapter retains ward',()=>{
 const strict=createClassBalanceAdapter('bard',1,'boss',true,true),legacy=createClassBalanceAdapter('bard',1,'boss',true);
 const s=strict.create(seededRng(20261222)),l=legacy.create(seededRng(20261222));
 assert.equal(s.config.strictDnd2024,true);assert.equal(s.tempHP,0);assert.equal(l.config.strictDnd2024,false);assert.equal(l.tempHP,8);assert.ok(view(s).hero.ac<view(l).hero.ac);
 assert.notEqual(recommendBattleAction(s,strict.actions(s))?.id,'class:spell:bard:vicious-mockery');
 for(const policy of ['live','reference-legal'] as const){const result=runTrial(strict,20261222,policy,300);assert.ok(['won','lost','diversion'].includes(result.status),result.reason);assert.ok(result.totalDraws>0);}
});

test('reference-legal declines optional Paladin Smite without spending a slot and completes its weapon-only policy',()=>{
 const adapter=createClassBalanceAdapter('paladin',5,'boss',true,true);const result=runTrial(adapter,1997051599,'reference-legal',300);assert.ok(['won','lost','diversion'].includes(result.status),result.reason);assert.ok(result.legalSmiteDeclines>0);assert.equal(result.actions['class:paladin:divine-smite']??0,0);
 assert.ok(result.legalTurnEnds>0);assert.equal(result.actions['class:end-turn'],result.legalTurnEnds+result.legalSmiteDeclines);
});
