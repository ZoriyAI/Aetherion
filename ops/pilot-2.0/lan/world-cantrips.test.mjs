import test from 'node:test';
import assert from 'node:assert/strict';
import {worldTermName,parseProposal,createArchitect} from './world-architect.mjs';
import {designAppearances} from './world-appearances.mjs';
import {designLocalNames} from './world-names.mjs';

const frost='spell:ray-of-frost',grasp='spell:shocking-grasp';
const dictionaries={RU:{[frost]:'Луч холода',[grasp]:'Электрошок'},EN:{[frost]:'Ray of Frost',[grasp]:'Shocking Grasp'}};
const aliases={RU:{[frost]:'Мороз причала',[grasp]:'Разряд ладони'},EN:{[frost]:'Harbour frost',[grasp]:'Ferryman shock'}};
const visuals={RU:{[frost]:'Морозный луч тянется над мокрыми камнями причала.',[grasp]:'Электрические искры собираются на ладони возле льняной манжеты.'},
  EN:{[frost]:'A cold ray glitters over the furnace coals.',[grasp]:'Electric sparks gather at the touching hand beneath the icy eaves.'}};
const input=locale=>({locale,premise:locale==='RU'?'Город на сваях с печами.':'A city on stilts with furnaces.',
  setting:{era:'handcrafted tools'},names:{...aliases[locale]},dictionary:{...dictionaries[locale]},meanings:{},reference:[]});

for(const locale of ['RU','EN'])test(locale+' cold and electric names preserve effect through direct and initial proposal admission',()=>{
  for(const id of [frost,grasp]) {
    for(const name of [dictionaries[locale][id],aliases[locale][id]]) {
      assert.equal(worldTermName(id,name,locale),name);
      assert.equal(worldTermName(id,name,locale,false),name);
    }
    const bad=locale==='RU'?'Огненный разряд':'Fiery shock';
    assert.throws(()=>worldTermName(id,bad,locale,false),/PRESERVE_EFFECT/);
    assert.throws(()=>parseProposal({roles:{},names:{[id]:bad}},locale,[],[id]),/INVALID_NAME/);
  }
  const swapped=locale==='RU'?{[frost]:'Молния причала',[grasp]:'Ледяной разряд'}:{[frost]:'Lightning ray',[grasp]:'Cold shock'};
  for(const id of [frost,grasp])assert.throws(()=>worldTermName(id,swapped[id],locale),/PRESERVE_EFFECT/);
});

for(const locale of ['RU','EN'])test(locale+' local spell names and appearances retain world input and closed optional keys',async()=>{
  const source=input(locale),before=structuredClone(source);
  const named=await designLocalNames({...source,names:source.dictionary,equipment:{},validate:(id,value)=>worldTermName(id,value,locale)},async(prompt,data,schema)=>{
    assert.deepEqual(schema.required,[frost,grasp]);assert.equal(schema.additionalProperties,false);
    assert.match(prompt,/cold ray.*electric touch/);assert.equal(data.premise,source.premise);return aliases[locale];
  });
  assert.deepEqual(named,aliases[locale]);
  const out=await designAppearances(source,async(prompt,data,schema)=>{
    assert.match(prompt,/only Opportunity Attacks, never all reactions/);
    assert.deepEqual(schema.required,[frost,grasp]);assert.equal(data.premise,source.premise);return visuals[locale];
  });
  assert.deepEqual(out,visuals[locale]);assert.deepEqual(source,before);
});

const badLines=[
  [frost,'RU','Огненный луч срывается с ладони над настилом.'],
  [frost,'EN','A lightning beam springs from the extended hand.'],
  [frost,'RU','Морозный луч замораживает противника и сковывает его.'],
  [frost,'EN','A cold ray paralyzes the target beside the ferry.'],
  [frost,'EN','A gesture rises beside the frost covered harbour stones.'],
  [grasp,'RU','Разряд летит издалека к фигуре у пристани.'],
  [grasp,'EN','A ranged electric bolt leaps from the hand toward the tower.'],
  [grasp,'RU','Электрическое касание лишает противника всех реакций.'],
  [grasp,'EN','Electric touch prevents every reaction from the opponent.'],
  [grasp,'EN','Electric touch paralyzes the target beneath the icy eaves.'],
  [grasp,'EN','The raised palm glows beside the harbour lantern.'],
];
for(const [id,locale,bad] of badLines)test('spell appearance rejects changed delivery or promised effect: '+bad,async()=>{
  const source=input(locale);source.names={[id]:source.names[id]};let calls=0;
  await assert.rejects(designAppearances(source,async()=>{calls++;return {[id]:bad};}),error=>{
    assert.equal(error.message,'INVALID_WORLD_APPEARANCES');assert.deepEqual(error.fields,[id]);return true;
  });assert.equal(calls,3);
});

for(const locale of ['RU','EN'])test(locale+' targeted cantrip repair preserves accepted neighbour and legacy vocabulary',async()=>{
  const source=input(locale);let calls=0;
  const out=await designAppearances(source,async(prompt,data,schema)=>{
    assert.match(prompt,locale==='RU'?/«разряд» и «ладонь»/:/electric and palm/);
    assert.equal(prompt.includes(locale==='RU'?'Сохрани слово «луч»':'Use cold or frost with ray'),calls===0);
    if(++calls===1)return {...visuals[locale],[grasp]:locale==='RU'?'Ладонь светится у причального фонаря.':'The palm glows beside the harbour lantern.'};
    assert.deepEqual(schema.required,[grasp]);assert.deepEqual(data.accepted,{[frost]:visuals[locale][frost]});
    assert.equal(data.issues[grasp],'APPEARANCE_CANTRIP');assert.match(prompt,/Show the attempt before resolution/);
    return {[grasp]:visuals[locale][grasp]};
  });assert.equal(calls,2);assert.deepEqual(out,visuals[locale]);
  const legacy={...source,names:{ATHLETICS:locale==='RU'?'Опора на сваи':'Stilt footing'},dictionary:{ATHLETICS:'Athletics'}};
  const line=locale==='RU'?'Сапоги упираются в мокрые сваи причала.':'Boots press against the wet harbour stilts.';
  assert.deepEqual(await designAppearances(legacy,async(_p,_d,schema)=>{
    assert.deepEqual(schema.required,['ATHLETICS']);return {ATHLETICS:line};
  }),{ATHLETICS:line});
  assert.deepEqual(await designLocalNames({...legacy,equipment:{},validate:(id,value)=>worldTermName(id,value,locale)},async()=>{
    throw Error('No unadapted labels');
  }),legacy.names);
});

for(const locale of ['RU','EN'])test(locale+' Architect receives exact different caster and target expiry rules',async()=>{
  let calls=0;
  const prepare=createArchitect({classes:[],vocabulary:()=>dictionaries[locale],env:{AETHERION_WORLD_SOURCES:'off'},fetcher:async(_url,init)=>{
    calls++;const payload=JSON.parse(init.body),context=JSON.parse(payload.messages[1].content);
    assert.deepEqual(payload.response_format.json_schema.schema.properties.names.required,[frost,grasp]);
    for(const id of [frost,grasp]) {
      assert.match(context.meanings[id],/Wizard or Sorcerer cantrip, Action, verbal and somatic/);
      assert.match(context.meanings[id],/1d8.*2d8 at level five/);
    }
    assert.match(context.meanings[frost],/Ranged spell attack within 60 feet/);
    assert.match(context.meanings[frost],/Speed by 10 feet until the start of the CASTER next turn/);
    assert.match(context.meanings[grasp],/Melee spell attack at Touch, within 5 feet/);
    assert.match(context.meanings[grasp],/only Opportunity Attacks until the start of the TARGET next turn/);
    assert.match(context.meanings[grasp],/Other reactions remain available; no metal-armor advantage/);
    return Response.json({choices:[{message:{content:JSON.stringify({roles:{},names:aliases[locale]})},finish_reason:'stop'}]});
  }});
  const out=await prepare('8'.repeat(64),Buffer.from(JSON.stringify({premise:input(locale).premise,locale})),new AbortController().signal);
  assert.equal(calls,1);assert.deepEqual(out.worldTerms.names,aliases[locale]);
});

for(const [id,locale,line] of [
  [frost,'RU','Морозный луч тянется над огнём мастерской.'],
  [frost,'EN','A cold ray glitters over the frozen lake beside the furnace fire.'],
  [grasp,'RU','Электрические искры собираются на ладони над ледяной пристанью.'],
  [grasp,'EN','Electric sparks dance at the touching palm beside the frozen lake.'],
])test('spell visuals distinguish the effect from the surrounding world: '+line,async()=>{
  const source=input(locale);source.names={[id]:source.names[id]};
  assert.deepEqual(await designAppearances(source,async()=>({[id]:line})),{[id]:line});
});
