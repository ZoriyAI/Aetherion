import test from 'node:test';
import assert from 'node:assert/strict';
import { fighterSheet, modelFixture, checkFixture, assertCheckResult } from './campaign-fixtures.mjs';

const input = (name, properties, context) => ({response_format:{json_schema:{name,schema:{properties}}},
  messages:[{content:'test system'}, {content:JSON.stringify(context)}]});
test('architect fixtures return exactly the requested legacy or resident-role schema', () => {
  const legacy = ['place','person','need','opening','central','side'];
  const neighbours = ['secondPerson','secondNeed','thirdPerson','thirdNeed'];
  const roles = ['personRole','secondRole','thirdRole'];
  const create = (fields, premise) => modelFixture(input('ARCHITECT',
    Object.fromEntries(fields.map(key => [key,{type:'string'}])), {premise}));
  for (const premise of ['Тихий маяк','Обсерватория над облаками']) {
    const old = create(legacy,premise);
    assert.deepEqual(Object.keys(old),legacy);
    const fields = [...legacy,...neighbours,...roles];
    const current = create(fields,premise);
    assert.deepEqual(Object.keys(current),fields);
    assert.deepEqual(Object.fromEntries(legacy.map(key => [key,current[key]])),old);
    for (const [name,role] of [['person','personRole'],['secondPerson','secondRole'],['thirdPerson','thirdRole']]) {
      assert.equal(Boolean(current[name]),Boolean(current[role]));
      assert.ok(current[role].length <= 80);
    }
    assert.equal(current.personRole,'Смотритель маяка');
    assert.equal(current.secondRole,premise === 'Тихий маяк' ? '' : 'Мастер мачты');
    assert.equal(current.thirdRole,premise === 'Тихий маяк' ? '' : 'Часовщица');
  }
});
test('test model uses flat string check proposal, separate from narration', () => {
  const properties = Object.fromEntries(Object.keys(checkFixture).map(field => [field, {type:'string'}]));
  const result = modelFixture(input('CHECK', properties, {}));
  assert.deepEqual(result, checkFixture);
  assert.ok(Object.values(result).every(value => typeof value === 'string'));
  const narration = modelFixture(input('GM', {kind:{}}, {current:{kind:'FREE',words:'rule'}}));
  assert.equal(narration.kind,'RULE');
  assert.equal(narration.development,'');
});
test('FIGHTER input matches required choices and fresh values do not share mutable arrays', () => {
  const first = fighterSheet(), second = fighterSheet();
  assert.equal(first.wisdom,12);
  assert.deepEqual(first.classSkills,['PERCEPTION','SURVIVAL']);
  assert.equal(first.defense,'STANDARD');
  first.classSkills.push('ARCANA');
  assert.deepEqual(second.classSkills,['PERCEPTION','SURVIVAL']);
});
test('check proof validates actual face, +3 total, DC, outcome and both success branches', () => {
  const success = {roll:15,dice:[15],total:18,dc:15,success:true,outcome:checkFixture.onSuccess};
  const failure = {roll:1,dice:[1],total:4,dc:15,success:false,outcome:checkFixture.onFailure};
  assertCheckResult({lastRoll:success});
  assertCheckResult({lastRoll:failure});
  for (const change of [{roll:0},{roll:21},{dice:[14]},{dice:[15,15]},
    {total:17},{dc:'15'},{success:false},{outcome:'invented'}]) {
    assert.throws(() => assertCheckResult({lastRoll:{...success,...change}}));
  }
});

test('activity fixture classifies only the isolated current utterance and uses the available schema', () => {
  const properties = {kind:{enum:['SHORT','NONE','ASK']},reply:{type:'string'}};
  const context = {current:'SHORT', person:'Смотритель', activities:['SHORT']};
  assert.deepEqual(modelFixture(input('ACTIVITY', properties, context)), {kind:'SHORT',reply:''});
  assert.deepEqual(modelFixture(input('ACTIVITY', properties, {...context,current:'Обсудим ночлег'})), {kind:'NONE',reply:''});
  assert.throws(() => modelFixture(input('ACTIVITY', properties, {...context,current:'DUEL'})));
  assert.throws(() => modelFixture(input('ACTIVITY', properties, {...context,recent:[]})));
});

test('a local walk only adds the current place and public recipient data to the single-resident scene', () => {
  const properties = {kind:{enum:['SHORT','NONE','ASK','WALK','AID_OPENING']},reply:{type:'string'}};
  const resident = {person:'Лея',need:'Разобрать почту'};
  const context = {current:'SHORT',person:'Лея',activities:['SHORT','WALK','AID_OPENING'],
    place:'Площадь',beneficiaries:{AID_OPENING:resident}};
  const classify = fields => modelFixture(input('ACTIVITY', properties, {...context,...fields}));
  assert.deepEqual(classify({}), {kind:'SHORT',reply:''});
  assert.throws(() => classify({journal:[]}));
  assert.throws(() => classify({beneficiaries:{AID_OPENING:{...resident,privateAid:[]}}}));
  assert.throws(() => classify({activities:['SHORT']}));
});
