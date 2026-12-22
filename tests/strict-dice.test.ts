import test from 'node:test';
import assert from 'node:assert/strict';
import { ABILITIES } from '../packages/rules-engine/index.ts';
import type { RNG } from '../packages/rules-engine/index.ts';
import { POLYHEDRAL_SIDES, cryptoRng, rollPolyhedral, parseDiceNotation, rollDiceNotation,
 assignStandardArray, validateStandardArray, pointBuyCost, validatePointBuy, rollAbilityScores } from '../packages/rules-engine/dice.ts';
import type { AbilityScores, DiceExpression } from '../packages/rules-engine/dice.ts';

const sequence = (...values: number[]): RNG => {
 let index = 0;
 return (min, max) => {
  assert.equal(min, 1); assert.ok(max >= 4 && max <= 100);
  if (index >= values.length) throw new Error('Unexpected extra RNG call');
  return values[index++];
 };
};
const base: AbilityScores = { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 };

test('all seven server polyhedra accept exact inclusive endpoints', () => {
 assert.deepEqual(POLYHEDRAL_SIDES, [4,6,8,10,12,20,100]);
 for (const sides of POLYHEDRAL_SIDES) {
  assert.equal(rollPolyhedral(sides, (min, max) => { assert.equal(max, sides); return min; }), 1);
  assert.equal(rollPolyhedral(sides, (_, max) => max), sides);
  assert.throws(() => rollPolyhedral(sides, sequence(0)), RangeError);
  assert.throws(() => rollPolyhedral(sides, sequence(sides + 1)), RangeError);
 }
 assert.throws(() => rollPolyhedral(7 as 6), RangeError);
 for (const invalid of [NaN, 1.5, Infinity]) assert.throws(() => rollPolyhedral(6, sequence(invalid)), RangeError);
});

test('real crypto source produces every supported die within bounds without injected results', () => {
 for (const sides of POLYHEDRAL_SIDES) {
  const roll = rollDiceNotation(`32d${sides}`);
  assert.equal(roll.groups[0].rolls.length, 32);
  assert.ok(roll.groups[0].rolls.every(face => Number.isInteger(face) && face >= 1 && face <= sides));
  assert.equal(roll.total, roll.groups[0].rolls.reduce((sum, face) => sum + face, 0));
 }
 assert.equal(cryptoRng(100, 100), 100);
 assert.throws(() => cryptoRng(1, 101), RangeError);
});

test('typed notation handles every die, mixed groups and one flat signed modifier', () => {
 for (const sides of POLYHEDRAL_SIDES) assert.equal(parseDiceNotation(`d${sides}`).terms[0].sides, sides);
 const expression = parseDiceNotation(' 2d6 + 1d8 - 3 ');
 assert.deepEqual(expression, {terms:[{count:2,sides:6,keepHighest:null,keepLowest:null},{count:1,sides:8,keepHighest:null,keepLowest:null}],modifier:-3});
 const result = rollDiceNotation(expression, {rng:sequence(1,6,8)});
 assert.equal(result.total, 12); assert.equal(result.modifier, -3);
 assert.deepEqual(result.groups.map(group=>group.rolls), [[1,6],[8]]);
 assert.equal(rollDiceNotation('1d4-8', {rng:sequence(1)}).total, -7, 'notation does not clamp attack/check modifiers or raw arithmetic');
});

test('notation rejects executable text, unsupported dice and malformed terms before consuming RNG', () => {
 for (const value of ['', '3', '0d6', '1d7', '1d2', '2d6+', '2d6+3+1', '2d6-1d4', '1d6*2', '(1d6)', '1d6;process.exit()', '1 d6', '1d6 trailing', '2d20kh0', '2d20kh3', '2d20kl3', '4d6kh3kl1', '1001d4', '9007199254740992d6', '1d6+9007199254740991']) {
  assert.throws(() => rollDiceNotation(value, {rng: () => { assert.fail(`RNG consumed for ${value}`); }}), Error, value);
 }
 assert.throws(()=>parseDiceNotation(null as unknown as string), TypeError);
});

test('kh and kl preserve every source face and select correct count including ties', () => {
 const high = rollDiceNotation('2d20kh1+5', {rng:sequence(3,19)});
 assert.equal(high.total,24); assert.deepEqual(high.groups[0].rolls,[3,19]); assert.deepEqual(high.groups[0].kept,[19]);
 const low = rollDiceNotation('2d20kl1+5', {rng:sequence(3,19)});
 assert.equal(low.total,8); assert.deepEqual(low.groups[0].kept,[3]);
 assert.equal(rollDiceNotation('4d6kh3',{rng:sequence(1,6,6,6)}).total,18);
 assert.equal(rollDiceNotation('4d6kh3',{rng:sequence(1,1,1,1)}).total,3);
});

test('critical independently rolls twice every damage die, flat modifier added once', () => {
 const result = rollDiceNotation('1d8+2d6+4',{critical:true,rng:sequence(8,1,6,5,4,3)});
 assert.deepEqual(result.groups.map(group=>group.rolls),[[8,1],[6,5,4,3]]);
 assert.equal(result.total,31); assert.equal(result.modifier,4); assert.equal(result.critical,true);
 const negative = rollDiceNotation('1d4-3',{critical:true,rng:sequence(4,1)});
 assert.equal(negative.total,2);
 assert.throws(()=>rollDiceNotation('4d6kh3',{critical:true}),RangeError);
});

test('typed expressions are validated as strictly as parsed strings and before rolling', () => {
 const malformed = [
  {terms:[],modifier:0},
  {terms:[{count:1,sides:7,keepHighest:null,keepLowest:null}],modifier:0},
  {terms:[{count:1,sides:6,keepHighest:1,keepLowest:1}],modifier:0},
  {terms:[{count:1,sides:6,keepHighest:null}],modifier:0},
  {terms:[{count:1,sides:6,keepHighest:null,keepLowest:null}],modifier:0.5},
 ];
 for (const expression of malformed) assert.throws(()=>rollDiceNotation(expression as DiceExpression,{rng:()=>assert.fail('Invalid expression consumed RNG')}));
 assert.throws(()=>rollDiceNotation('501d4',{critical:true,rng:()=>assert.fail('Oversized critical consumed RNG')}),RangeError);
 assert.throws(()=>rollDiceNotation('1d6+9007199254740985',{critical:true,rng:()=>assert.fail('Overflow consumed RNG')}),RangeError);
});

test('standard array maps explicit ability priority with no duplicates or missing ability', () => {
 assert.deepEqual(assignStandardArray(ABILITIES),base);
 assert.deepEqual(assignStandardArray(['cha','wis','int','con','dex','str']),{cha:15,wis:14,int:13,con:12,dex:10,str:8});
 assert.deepEqual(validateStandardArray(base),base);
 assert.notEqual(validateStandardArray(base),base);
 assert.throws(()=>assignStandardArray(['str','str','con','int','wis','cha']),RangeError);
 assert.throws(()=>assignStandardArray(['str']),RangeError);
 assert.throws(()=>validateStandardArray({...base,dex:15}),RangeError);
});

test('27 point buy uses official nonlinear costs at14 and15 and rejects overspend', () => {
 assert.equal(pointBuyCost(base),27);
 assert.equal(pointBuyCost({str:15,dex:15,con:15,int:8,wis:8,cha:8}),27);
 assert.equal(pointBuyCost({str:14,dex:14,con:14,int:8,wis:8,cha:8}),21);
 assert.deepEqual(validatePointBuy(base),base);
 assert.equal(pointBuyCost(validatePointBuy({str:8,dex:8,con:8,int:8,wis:8,cha:8})),0);
 assert.throws(()=>validatePointBuy({...base,cha:9}),RangeError);
 for(const score of [7,16,8.5,NaN]) assert.throws(()=>validatePointBuy({...base,str:score}),RangeError);
});

test('ability score methods reject missing, extra and inherited keys', () => {
 const {cha: omitted,...missing} = base;
 const inherited = Object.assign(Object.create({cha:8}),missing);
 for(const invalid of [missing,{...base,luck:10},inherited,ABILITIES.map(ability=>base[ability]),null]) {
  assert.throws(()=>pointBuyCost(invalid as AbilityScores));
  assert.throws(()=>validateStandardArray(invalid as AbilityScores));
 }
});

test('random ability generation consumes exactly24d6 and retains all six4d6kh3 proofs', () => {
 let calls = 0;
 const result = rollAbilityScores((min,max)=>{assert.equal(min,1);assert.equal(max,6);return [1,3,4,6][calls++ % 4];});
 assert.equal(calls,24); assert.deepEqual(result.scores,[13,13,13,13,13,13]);
 assert.equal(result.rolls.length,6);
 for(const roll of result.rolls) {assert.deepEqual(roll.groups[0].rolls,[1,3,4,6]);assert.deepEqual(roll.groups[0].kept,[6,4,3]);}
 const real = rollAbilityScores();
 assert.equal(real.scores.length,6); assert.ok(real.scores.every(value=>value>=3&&value<=18));
});
