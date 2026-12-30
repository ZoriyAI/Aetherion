// Isolated integration-test data. Never imported by the gameplay server or browser.
import assert from 'node:assert/strict';

export const checkFixture = Object.freeze({skill:'PERCEPTION', ability:'WIS', dc:'15',
  onSuccess:'Герой заметил след сигнального огня', onFailure:'Сигнал остался неразличим'});

export function fighterSheet() {
  return {strength:16, dexterity:14, constitution:14, intelligence:10, wisdom:12, charisma:8,
    classSkills:['PERCEPTION','SURVIVAL'], background:'SOLDIER', expertise:[],
    armor:'CHAIN_MAIL', shield:true, defense:'STANDARD', order:'NONE'};
}

export function modelFixture(input) {
  const schema = input.response_format.json_schema;
  if (Object.keys(checkFixture).every(field => Object.hasOwn(schema.schema.properties, field))) {
    return {...checkFixture};
  }
  const context = JSON.parse(input.messages[1].content);
  if (schema.name === 'ARCHITECT') {
    const answer = {
      secondPerson:'', secondNeed:'', thirdPerson:'', thirdNeed:'',
      pastWitness:'',pastHours:'',pastAccount:'',
      personRole:'Смотритель маяка', secondRole:'', thirdRole:'',
      ...(context.premise === 'Обсерватория над облаками'
        ? {secondPerson:'Лея',secondNeed:'Укрепить мачту',secondRole:'Мастер мачты',
          thirdPerson:'Мира',thirdNeed:'Завести часы',thirdRole:'Часовщица'} : {}),
      place:'Тестовая пристань', person:'Смотритель', need:'Сохранить маяк', opening:context.premise.slice(0, 80),
      central:'Проверить сигналы маяка', side:'Доставить письмо смотрителю',
      ...(context.worldTerms?.locale==='EN'?{place:'Test pier',person:'Keeper',need:'Keep the lighthouse open',personRole:'Lighthouse keeper',
        secondPerson:'',secondNeed:'',secondRole:'',thirdPerson:'',thirdNeed:'',thirdRole:'',central:'Check harbour signals',side:'Deliver a letter to the keeper'}:{}),
    };
    return Object.fromEntries(Object.keys(schema.schema.properties).map(key => {
      assert.ok(Object.hasOwn(answer, key), 'Unknown architect fixture field: ' + key);
      return [key, answer[key]];
    }));
  }
  const current = context.current;
  if (schema.name === 'TACTIC') {
    if (context.person === 'Лея') {
      if (!current) return {order:'END_TURN'};
      return {order:current.words === 'Не трачу последнее лечение.' ? 'STRIKE' : 'CURE_SELF'};
    }
    const order = context.battle.reaction ? 'DECLINE' : context.battle.distance === 5 ? 'RETREAT' : 'TRUCE';
    assert.ok(schema.schema.properties.order.enum.includes(order));
    return {order};
  }
  if (schema.name === 'GM' && context.marketTopics && current.kind === 'QUESTION') {
    const kind = (current.words.startsWith('Кто продал') ? 'RECEIPT:' : 'PRICE:') + 'weapon:dagger';
    assert.ok(schema.schema.properties.kind.enum.includes(kind));
    return {kind,reply:'Кинжал стоит 300 золотых.',development:''};
  }
  if (schema.name === 'ACTIVITY') {
    if (context.vendors) {
      assert.ok(context.vendors.BUY_OPENING.items.includes('weapon:dagger'));
      assert.equal(context.purseCp,undefined);
      return {kind:'BUY_OPENING',reply:'weapon:dagger'};
    }
    if (context.targets) {
      assert.deepEqual(context.targets, {DUEL_SECOND:'Лея'});
      assert.ok(schema.schema.properties.kind.enum.includes('DUEL_SECOND'));
      assert.ok(!schema.schema.properties.kind.enum.includes('DUEL_OPENING'));
      return {kind:'DUEL_SECOND',reply:''};
    }
    const fields = ['activities', 'current', 'person'];
    if(context.people) {
      fields.push('people');assert.ok(Array.isArray(context.people)&&context.people.length);
      for(const person of context.people) {
        assert.deepEqual(Object.keys(person).sort(),['down','id','need','person','role','wounded']);
        for(const key of ['id','person','need','role'])assert.ok(typeof person[key]==='string'&&person[key]);
        assert.equal(typeof person.down,'boolean');assert.equal(typeof person.wounded,'boolean');
      }
    }
    if (context.activities.includes('HIRE_OPENING')) {
      fields.push('serviceTopics');
      assert.deepEqual(context.serviceTopics,{HIRE_OPENING:context.person});
      assert.ok(schema.schema.properties.kind.enum.includes('HIRE_OPENING'));
    }
    if (context.activities.includes('WALK')) {
      fields.push('place');
      assert.ok(context.place);
      if (context.activities.includes('AID_OPENING')) {
        fields.push('beneficiaries');
        const recipient = context.beneficiaries.AID_OPENING;
        assert.deepEqual(context.beneficiaries, {AID_OPENING:{person:context.person,need:recipient.need}});
        assert.ok(recipient.need);
      }
    }
    assert.deepEqual(Object.keys(context).sort(), fields.sort());
    const kind = ['SHORT', 'LONG', 'DUEL'].includes(current) ? current : 'NONE';
    assert.ok(schema.schema.properties.kind.enum.includes(kind));
    return {kind, reply:''};
  }
  const kind = current?.kind === 'QUESTION' ? 'ANSWER'
    : current?.words === 'clarify' ? 'ASK' : current?.words === 'rule' ? 'RULE' : 'SCENE';
  return {kind, reply:'Смотритель услышал героя', development:kind === 'SCENE' ? 'Смотритель запомнил решение' : ''};
}

export function assertCheckResult(view) {
  const result = view.lastRoll;
  assert.ok(result && typeof result === 'object', 'public lastRoll must be present');
  assert.ok(Number.isInteger(result.roll) && result.roll >= 1 && result.roll <= 20);
  assert.deepEqual(result.dice, [result.roll], 'trained WIS PERCEPTION has one ordinary d20');
  assert.ok(Number.isInteger(result.total));
  assert.equal(result.total, result.roll + 3, 'FIGHTER WIS 12 and trained PERCEPTION grant +3');
  assert.equal(result.dc, Number(checkFixture.dc));
  assert.equal(typeof result.success, 'boolean');
  assert.equal(result.success, result.total >= result.dc);
  assert.equal(result.outcome, result.success ? checkFixture.onSuccess : checkFixture.onFailure);
}
