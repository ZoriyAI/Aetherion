import test from 'node:test';
import assert from 'node:assert/strict';
import {designAppearances} from './world-appearances.mjs';
import {actionDescription,actionSpeech,validAppearances} from '../../../pilot-v2/mobile-shell/src/browser/campaign-appearance.mjs';

const weapon='weapon:longsword';
const worlds={
  EN:[
    {premise:'A reef society that shapes coral and weaves kelp.',name:'Reef cutter',
      text:'A coral edge sweeps low with a dry clicking rasp.'},
    {premise:'A sky garden society that braids stiff reed cutting ribbons.',name:'Reed ribbon',
      text:'The taut reed ribbon whistles through a broad hand drawn arc.'},
  ],
  RU:[
    {premise:'Общество рифа выращивает коралл и плетёт водоросли.',name:'Рифовый резак',
      text:'Коралловая кромка идёт по низкой дуге с сухим скрежетом.'},
    {premise:'Жители небесных садов плетут жёсткие режущие ленты из тростника.',name:'Тростниковая лента',
      text:'Натянутая тростниковая лента свистит по широкой дуге руки.'},
  ],
};
function input(locale,world) {
  return {locale,premise:world.premise,setting:{world:world.premise,principles:[world.premise]},reference:[],
    names:{[weapon]:world.name},dictionary:{[weapon]:locale==='RU'?'Длинный меч':'Longsword'},
    meanings:{[weapon]:'Physical melee delivery, Slashing damage, unchanged reach, costs and timing; no extra effect.'}};
}

for(const locale of ['RU','EN'])test(locale+' same stable weapon uses its current world form with identical resolved results',async()=>{
  const results=[];
  for(const world of worlds[locale]) {
    const source=input(locale,world),before=structuredClone(source);let calls=0;
    const appearances=await designAppearances(source,async(prompt,data,schema)=>{
      calls++;
      assert.match(prompt,/dedicated description-of-use channel/);
      assert.match(prompt,/local name and this world determine.*movement and sound/);
      assert.match(prompt,/Keep physical delivery, reach, damage type, timing, costs and function unchanged/);
      assert.match(prompt,/Skills retain their actual activity; spell presentation retains its actual effect/);
      assert.match(prompt,/never reconstruct text or details from another campaign/);
      assert.doesNotMatch(prompt,/preserve the actual weapon or armour type/);
      assert.deepEqual(schema.required,[weapon]);assert.equal(schema.additionalProperties,false);
      assert.deepEqual(data.names,source.names);assert.deepEqual(data.dictionary,source.dictionary);
      assert.deepEqual(data.meanings,source.meanings);assert.equal(data.premise,world.premise);
      const other=worlds[locale].find(value=>value!==world);
      assert.ok(!JSON.stringify(data).includes(other.name));
      assert.ok(!JSON.stringify(data).includes(other.text));
      return {[weapon]:world.text};
    });
    assert.equal(calls,1);assert.deepEqual(source,before);
    const terms={locale,names:source.names,appearances};
    assert.equal(validAppearances(terms),true);
    const view={phase:'PLAY',actionTerm:weapon,company:{worldTerms:terms},battle:{hit:false,damage:0}};
    const viewBefore=structuredClone(view);
    assert.deepEqual(actionDescription(view,locale),{name:world.name,text:world.text});
    const speech=actionSpeech(view,locale);
    assert.equal(speech,world.name+'. '+world.text+(locale==='RU'?' Промах.':' A miss.'));
    assert.doesNotMatch(speech,/Damage|Урон/);
    assert.deepEqual(view,viewBefore);
    // A public damage total is independent of the attack roll, e.g. when Graze applied.
    const grazed={...view,battle:{hit:false,damage:3}};
    assert.equal(actionSpeech(grazed,locale),speech+(locale==='RU'?' Урон — 3.':' Damage — 3.'));
    view.battle={hit:true,damage:7};
    const hitBefore=structuredClone(view);
    assert.equal(actionSpeech(view,locale),world.name+'. '+world.text+(locale==='RU'?' Урон — 7.':' Damage — 7.'));
    assert.deepEqual(view,hitBefore);
    results.push(appearances[weapon]);
  }
  assert.notEqual(results[0],results[1]);
});

for(const [locale,text] of [
  ['EN','The coral edge hits the enemy beneath the reef lantern.'],
  ['EN','The reed ribbon wounds the target beside the garden rail.'],
  ['EN','The target is injured by the whistling coral edge.'],
  ['EN','The coral edge deals additional fire damage with a whisper.'],
  ['EN','The coral edge always hits the opponent.'],
  ['RU','Коралловая кромка ранит врага у рифового фонаря.'],
  ['RU','Тростниковая лента попадает в цель у садовых перил.'],
  ['RU','Коралловая кромка наносит дополнительный урон огнём.'],
  ['RU','Тростниковая лента гарантированно поражает противника.'],
])test('action use cannot invent a resolved outcome: '+text,async()=>{
  let calls=0;
  await assert.rejects(designAppearances(input(locale,worlds[locale][0]),async()=>{
    calls++;return {[weapon]:text};
  }),error=>error.message==='INVALID_WORLD_APPEARANCES'&&error.fields[0]===weapon);
  assert.equal(calls,3);
});

for(const [locale,bad,code] of [
  ['EN','The reed ribbon is crafted from stiff garden reeds.','APPEARANCE_USE'],
  ['RU','Тростниковая лента изготовлена из жёсткого садового тростника.','APPEARANCE_USE'],
  ['EN','The reed ribbon strikes the enemy beside the garden rail.','APPEARANCE_OUTCOME'],
  ['RU','Тростниковая лента ранит противника возле садовых перил.','APPEARANCE_OUTCOME'],
])test(locale+' repair replaces only the static or resolved use line: '+code,async()=>{
  const world=worlds[locale][1],source=input(locale,world);
  const neighbour=locale==='RU'?'Голова поворачивается к скрипу садовой калитки.':'The listener turns toward a creak from the garden gate.';
  source.names.PERCEPTION=locale==='RU'?'Слух садов':'Garden listening';
  source.dictionary.PERCEPTION=locale==='RU'?'Внимательность':'Perception';
  let calls=0;
  const result=await designAppearances(source,async(prompt,data,schema)=>{
    if(++calls===1)return {[weapon]:bad,PERCEPTION:neighbour};
    assert.deepEqual(schema.required,[weapon]);assert.deepEqual(data.accepted,{PERCEPTION:neighbour});
    assert.equal(data.issues[weapon],code);
    assert.match(prompt,code==='APPEARANCE_USE'?/DURING use of the accepted local object/:/Remove the asserted hit/);
    assert.ok(!Object.hasOwn(data,'rejected'));assert.ok(!JSON.stringify(data).includes(bad));
    return {[weapon]:world.text};
  });
  assert.equal(calls,2);assert.deepEqual(result,{[weapon]:world.text,PERCEPTION:neighbour});
});

for(const [locale,text] of [
  ['EN','The damaged coral grip creaks on the downward swing.'],
  ['EN','The carved edge sways before a narrow cut above cold stone.'],
  ['EN','A strike of the coral edge sends a dry rasp through the air.'],
  ['EN','The ribbon is crafted from reeds that flex during the swing.'],
  ['RU','Повреждённая коралловая рукоять скрипит на нисходящем замахе.'],
  ['RU','Резная кромка идёт по узкой дуге над холодным камнем.'],
  ['RU','Лента изготовлена из тростника, который гнётся при замахе.'],
])test('ordinary material, motion and surrounding words remain legal: '+text,async()=>{
  const result=await designAppearances(input(locale,worlds[locale][0]),async()=>({[weapon]:text}));
  assert.equal(result[weapon],text);
});

test('older world without use descriptions retains the existing no-description fallback',()=>{
  const terms={locale:'EN',names:{[weapon]:'Longsword'}};
  const view={phase:'PLAY',actionTerm:weapon,company:{worldTerms:terms},battle:{hit:false,damage:7}};
  const before=structuredClone(view);
  assert.equal(validAppearances(terms),true);
  assert.equal(actionDescription(view,'EN'),null);assert.equal(actionSpeech(view,'EN'),'');
  assert.deepEqual(view,before);
});
