import assert from 'node:assert/strict';
import test from 'node:test';
import {designLocalNames} from './world-names.mjs';
import {equipment} from '../../../pilot-v2/mobile-shell/src/browser/campaign-equipment.mjs';
import {vocabulary} from '../../../pilot-v2/mobile-shell/src/browser/campaign-world-terms.mjs';
import {worldTermName} from './world-architect.mjs';

const spell='spell:hellish-rebuke',dagger='weapon:dagger';
function settings(locale='RU') {
  const book=vocabulary(locale),keys=[spell,dagger,'HISTORY','shield','classFIGHTER','ATHLETICS'];
  const dictionary=Object.fromEntries(keys.map(k=>[k,book[k]]));
  const names={...dictionary,ATHLETICS:locale==='RU'?'Шаг по сваям':'Stilt running'};
  const validate=(key,name)=>worldTermName(key,name,locale);
  return {dictionary,locale,names,equipment:equipment[locale],validate,meanings:{[spell]:'Fire as a reaction'},premise:'A city on stilts',setting:{era:'wood and iron'}};
}

test('localized names keep the approved mechanical type and never reroll approved vocabulary',async()=>{
  const source=settings(),before=structuredClone(source.names);
  let calls=0;
  const out=await designLocalNames(source,async(system,message,schema)=>{
    assert.equal(schema.additionalProperties,false);
    assert.equal(message.premise,source.premise);assert.deepEqual(message.setting,source.setting);
    assert.ok(!schema.required.includes('classFIGHTER') && !schema.required.includes('ATHLETICS'));
    assert.match(system,/data/);
    if(++calls===1) {
      assert.deepEqual(schema.required,[spell,dagger,'HISTORY','shield']);
      return {[spell]:'Ледяная кара',[dagger]:'Кинжал лодочника',HISTORY:'Летопись свай',shield:'Кольчуга лодочника'};
    }
    assert.deepEqual(schema.required,[spell,'shield']);
    return {[spell]:'Возмездие угольщиков',shield:'Щит переправы'};
  });
  assert.equal(calls,2);assert.deepEqual(source.names,before);
  assert.deepEqual(out,{...before,[dagger]:'Кинжал лодочника',HISTORY:'Летопись свай',[spell]:'Возмездие угольщиков',shield:'Щит переправы'});
});
test('English phrasing can precede the equipment type; closed keys, duplicate labels and book toggle stay safe',async()=>{
  const source=settings('EN');let calls=0;
  const out=await designLocalNames(source,async()=>{
    const batch={[spell]:'Harbor Reprisal',[dagger]:'Ferryman Dagger',HISTORY:'Harbor Reprisal',shield:'щит с пристани'};
    return ++calls===1?{...batch,classFIGHTER:'Changed by mistake'}:batch;
  });
  assert.equal(calls,2);assert.equal(out.classFIGHTER,source.names.classFIGHTER);
  assert.equal(out[spell],'Harbor Reprisal');assert.equal(out[dagger],'Ferryman Dagger');
  assert.equal(out.HISTORY,source.names.HISTORY);assert.equal(out.shield,source.names.shield);
  assert.deepEqual(Object.keys(out),Object.keys(source.names));
});
test('no call when local labels already exist, no changes on transport failure, cancellation propagates',async()=>{
  const input=settings();let calls=0;const fail=()=>{calls++;throw Error('offline');};
  const done={...input,names:{ATHLETICS:input.names.ATHLETICS}};
  assert.deepEqual(await designLocalNames(done,fail),done.names);assert.equal(calls,0);
  assert.deepEqual(await designLocalNames(input,fail),input.names);assert.equal(calls,1);
  const ac=new AbortController();ac.abort();
  await assert.rejects(designLocalNames(input,fail,ac.signal),{name:'AbortError'});assert.equal(calls,1);
});

for(const [spellId,ru,en] of [
  ['eldritch-blast','Ледяной луч','Frost Beam'],
  ['fire-bolt','Ледяная искра','Cold Spark'],
  ['magic-missile','Ядовитая стрела','Poison Dart'],
  ['sacred-flame','Огонь пристани','Harbor Fire'],
  ['hellish-rebuke','Ледяная кара','Frost Reprisal'],
]) test(spellId+' does not present a different damage type as a local name',()=>{
  for(const [locale,name] of [['RU',ru],['EN',en]]) {
    const id='spell:'+spellId;
    assert.throws(()=>worldTermName(id,name,locale),/PRESERVE_EFFECT/);
    assert.equal(worldTermName(id,vocabulary(locale)[id],locale),vocabulary(locale)[id]);
  }
});
test('a place made of ice does not cause a fire spell to deal cold damage',()=>{
  assert.equal(worldTermName('spell:fire-bolt','Искра ледовой пристани','RU'),'Искра ледовой пристани');
  assert.equal(worldTermName('spell:fire-bolt','Ember over Ice','EN'),'Ember over Ice');
});
