import test from 'node:test';
import assert from 'node:assert/strict';
import {groundWorld,reviewProposal} from './world-setting.mjs';
import {designSpecies,speciesTemplates} from './world-species.mjs';
import {createArchitect} from './world-architect.mjs';
import {classes} from '../../../pilot-v2/mobile-shell/src/browser/campaign-words.mjs';
import {vocabulary} from '../../../pilot-v2/mobile-shell/src/browser/campaign-world-terms.mjs';
import {bylinaRoles} from '../../../pilot-v2/mobile-shell/test/fixtures/campaign-bylina.mjs';
import {bylinaNames} from '../../../pilot-v2/mobile-shell/test/fixtures/campaign-bylina-names.mjs';

const signal=()=>new AbortController().signal;
const setting=()=>({world:'Мастерские на склонах',era:'Открытая эпоха',
  principles:['Жители выращивают стекло и растения.','В садах стекло растёт само по воле хозяина.'],
  peoples:['Житель склона']});
const raw=()=>({roles:{WIZARD:{title:'Знаток',path:'Школа света',hook:'Можно изучать свет и помогать соседям.'}},names:{ARCANA:'Ведание'}});
const validators={label:value=>value,hookText:value=>value};
const titles=['Светлые роды','Чешуйчатые роды','Каменные роды','Лесные роды','Малые роды','Высокие роды','Речные роды','Люди долин','Степные роды','Сумрачные роды'];
const species=()=>Object.fromEntries(Object.keys(speciesTemplates).map((key,i)=>[key,{title:titles[i],description:titles[i]+' узнаются по приметной внешней черте в здешнем быту.'}]));

test('world grounding checks the verb against every coordinated object without overruling player laws',async()=>{
  await groundWorld({premise:'Glass grows in gardens here by the will of its keeper.',locale:'EN',mode:'ORIGINAL',evidence:[],status:'disabled'},
    async(prompt,input)=>{
      assert.match(prompt,/each (?:direct |coordinated )?object/iu);
      assert.match(prompt,/shared (?:verb|predicate)/iu);
      assert.match(prompt,/explicit.*(?:player|premise).*law/iu);
      assert.match(prompt,/never invent.*(?:mechanism|explanation)/iu);
      assert.equal(input.premise,'Glass grows in gardens here by the will of its keeper.');
      return {sources:[],setting:{world:'Slope gardens',era:'Open era',principles:['Glass grows by the will of its keeper.'],peoples:[]}};
    });
});

test('the same editorial call repairs only existing principle strings and preserves explicit player laws',async()=>{
  const original=setting(),proposal=raw(),before=structuredClone({original,proposal});let calls=0;
  const result=await reviewProposal({raw:proposal,premise:'В садах стекло растёт само по воле хозяина.',setting:original,locale:'RU',reviewSetting:true},
    async(prompt,input,schema)=>{
      calls++;
      assert.match(prompt,/each (?:direct |coordinated )?object/iu);
      assert.match(prompt,/explicit.*(?:player|premise).*law/iu);
      assert.equal(input.premise,'В садах стекло растёт само по воле хозяина.');
      assert.deepEqual(input.setting,original);
      const keys=schema.properties.corrections.items.properties.key.enum;
      assert.ok(keys.includes('setting.principles.0'));
      assert.ok(!keys.includes('setting.principles.1'));
      assert.deepEqual(input.protectedPrinciples,['setting.principles.1']);
      assert.ok(!keys.includes('setting.world')&&!keys.includes('setting.principles.2'));
      return {menu:input.headings,corrections:[{key:'setting.principles.0',value:'Жители выращивают растения и обрабатывают стекло.'}]};
    });
  assert.equal(calls,1);
  assert.equal(result.setting.principles[0],'Жители выращивают растения и обрабатывают стекло.');
  assert.equal(result.setting.principles[1],original.principles[1]);
  assert.deepEqual(result.proposal,proposal);
  assert.deepEqual({original,proposal},before);
});

for(const change of [
  {key:'setting.principles.-1',value:'Иной закон.'},
  {key:'setting.principles.2',value:'Иной закон.'},
  {key:'setting.world',value:'Другой мир'},
  {key:'setting.principles.0',value:'https://example.org'},
  {key:'setting.principles.0',value:'<script>подмена</script>'},
  {key:'setting.principles.0',value:'Residents make glass.'},
])test('invalid book edits reject the whole edit atomically: '+change.key+' '+change.value,async()=>{
  const original=setting(),proposal=raw(),before=structuredClone({original,proposal});
  await assert.rejects(reviewProposal({raw:proposal,setting:original,locale:'RU',reviewSetting:true},async(_prompt,input)=>({menu:input.headings,
    corrections:[{key:'WIZARD.hook',value:'Можно изучать узоры света в местной школе.'},change]})),/INVALID_EDIT/);
  assert.deepEqual({original,proposal},before);
});

for(const key of ['AASIMAR','HUMAN'])test('a vague adjective is not a people identity, regardless of prototype: '+key,async()=>{
  const initial=species();initial[key].title='Разные';let calls=0;const prompts=[];
  const result=await designSpecies({premise:'Мир садов',setting:setting(),locale:'RU',reference:[]},async(prompt,input,schema)=>{
    calls++;
    prompts.push(prompt);
    if(calls===1)return initial;
    assert.deepEqual(Object.keys(schema.properties),[key]);
    assert.equal(input.issues[key],'SPECIES_IDENTITY');
    return {[key]:{...initial[key],title:'Жители долины'}};
  },validators,signal());
  assert.equal(calls,2);
  assert.match(prompts[0],/recognizable.*(?:people|lineage|community)/iu);
  assert.equal(result[key].title,'Жители долины');
  for(const other of Object.keys(initial).filter(id=>id!==key))assert.deepEqual(result[other],initial[other]);
});

test('a persistently empty identity fails at the existing retry bound',async()=>{
  let calls=0;const value=species();value.HUMAN.title='Разные';
  await assert.rejects(designSpecies({premise:'Мир садов',setting:setting(),locale:'RU',reference:[]},async(_prompt,input)=>{
    calls++;return Object.fromEntries(Object.keys(input.prototypes).map(key=>[key,value[key]]));
  },validators,signal()),/INVALID_WORLD_SPECIES/);
  assert.equal(calls,3);
});

for(const [locale,bad,fixed] of [['RU',' РАЗНЫЕ ','Люди долин'],['EN',' Various ','Valley folk']])
  test('empty descriptor validation is localized and preserves a plain people name: '+locale,async()=>{
    const initial=species();initial.HUMAN.title=bad;
    let calls=0;
    const result=await designSpecies({premise:'A garden world',setting:setting(),locale,reference:[]},async(_prompt,input)=>{
      calls++;return calls===1?initial:{HUMAN:{...initial.HUMAN,title:fixed}};
    },validators,signal());
    assert.equal(calls,2);assert.equal(result.HUMAN.title,fixed);
  });

test('a meaningful substantivized people name is accepted without a grammatical blacklist',async()=>{
  const initial=species();initial.HUMAN.title='Сумрачные';let calls=0;
  const result=await designSpecies({premise:'Мир садов',setting:setting(),locale:'RU',reference:[]},async()=>{calls++;return initial;},validators,signal());
  assert.equal(calls,1);assert.equal(result.HUMAN.title,'Сумрачные');
});

test('a second correction of the same principle rejects the complete edit',async()=>{
  const original=setting(),proposal=raw(),before=structuredClone({original,proposal});
  await assert.rejects(reviewProposal({raw:proposal,setting:original,locale:'RU',reviewSetting:true},async(_prompt,input)=>({menu:input.headings,
    corrections:[{key:'setting.principles.0',value:'Жители занимаются ремёслами.'},{key:'setting.principles.0',value:'Жители торгуют.'}]})),/INVALID_EDIT/);
  assert.deepEqual({original,proposal},before);
});

test('an explicit unusual law can remain verbatim after the same editorial pass',async()=>{
  const original=setting();original.principles=['В садах стекло растёт само по воле хозяина.'];
  const result=await reviewProposal({raw:raw(),premise:original.principles[0],setting:original,locale:'RU',reviewSetting:true},
    async(prompt,input)=>{
      assert.match(prompt,/including unusual physical or magical laws/iu);
      assert.equal(input.premise,original.principles[0]);
      return {menu:input.headings,corrections:[]};
    });
  assert.deepEqual(result.setting,original);
});

for(const invalid of [false,true])test('architect integrates the same bounded book edit or retains the original after rejection: '+invalid,async()=>{
  let calls=0;
  const draft=setting();draft.principles=['Жители выращивают стекло и растения.'];
  draft.origins=[{id:'origin-1',life:'Герой мог учиться у местного наставника.',example:'Можно попробовать применить знания истории.',background:'SAGE'}];
  const proposal={roles:Object.fromEntries(bylinaRoles('RU').map(({basis,title,path,hook})=>[basis,{title,path,hook}])),
    names:Object.fromEntries(Object.keys(vocabulary('RU')).filter(k=>!k.startsWith('class')).map(k=>
      [k,['spell:hellish-rebuke','RAGE','RECKLESS_ATTACK','MARTIAL_ARTS','FLURRY_OF_BLOWS'].includes(k)?vocabulary('RU')[k]:bylinaNames('RU')[k]]))};
  const replacement='Жители выращивают растения и обрабатывают стекло.';
  const prepare=createArchitect({classes,vocabulary,classGuide:basis=>({identity:basis,terms:[]}),env:{AETHERION_WORLD_SOURCES:'off'},
    fetcher:async(url,init)=>{
      assert.equal(new URL(url).hostname,'127.0.0.1');calls++;
      const payload=JSON.parse(init.body),input=JSON.parse(payload.messages[1].content),schema=payload.response_format.json_schema.schema;
      let answer;
      if(schema.properties.setting)answer={sources:[],setting:draft};
      else {
        assert.match(payload.messages[0].content,/each coordinated object/iu);
        if(schema.properties.corrections)answer={menu:input.headings,corrections:[{key:'setting.principles.'+(invalid?'9':'0'),value:replacement}]};
        else answer=proposal;
      }
      return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(answer)}}]});
    }});
  const result=await prepare('4'.repeat(64),Buffer.from(JSON.stringify({premise:'Наш собственный город мастерских',locale:'RU'})),signal());
  assert.equal(calls,3);assert.equal(result.mode,'model');
  assert.equal(result.worldTerms.setting.principles[0],invalid?draft.principles[0]:replacement);
  assert.equal(draft.principles[0],'Жители выращивают стекло и растения.');
  assert.equal(result.roles.length,12);
});

for(const [locale,title,premise] of [
  ['RU','Иные','В мире живёт народ Иные.'],
  ['RU','Другие','Здесь народ называют «Другие».'],
  ['RU','Разные','Народ называется Разные.'],
  ['EN','Others','The people are named Others.'],
  ['EN','Different','A lineage called “Different” lives here.'],
])test('explicitly named peoples preserve their player identity: '+premise,async()=>{
  const initial=species();initial.HUMAN.title=title;let calls=0;
  const result=await designSpecies({premise,setting:setting(),locale,reference:[]},async(_prompt,input)=>{
    calls++;return Object.fromEntries(Object.keys(input.prototypes).map(key=>[key,initial[key]]));
  },validators,signal());
  assert.equal(calls,1);assert.equal(result.HUMAN.title,title);
});

for(const [locale,title,premise] of [
  ['RU','Разные','Здесь живут разные народы.'],
  ['RU','Иные','Иные народы обитают далеко.'],
  ['EN','Different','Different peoples live in this world.'],
  ['EN','Others','There are others in this settlement.'],
])test('generic mentions do not establish a named people: '+premise,async()=>{
  const initial=species();initial.HUMAN.title=title;let calls=0;
  await assert.rejects(designSpecies({premise,setting:setting(),locale,reference:[]},async(_prompt,input)=>{
    calls++;return Object.fromEntries(Object.keys(input.prototypes).map(key=>[key,initial[key]]));
  },validators,signal()),/INVALID_WORLD_SPECIES/);
  assert.equal(calls,3);
});

for(const [locale,before,after,premise] of [
  ['RU','Стекло растёт само.','Стекло не растёт само.','В нашем мире стекло растёт само.'],
  ['EN','Glass grows by itself.','Glass does not grow by itself.','Here, glass grows by itself.'],
])test('verbatim player laws cannot be rewritten by the editor: '+locale,async()=>{
  const original={...setting(),world:locale==='RU'?'Сады':'Gardens',era:locale==='RU'?'Открытая эпоха':'Open era',peoples:[],principles:[before]};
  const proposal=raw(),saved=structuredClone(original);let keys;
  await assert.rejects(reviewProposal({raw:proposal,setting:original,premise,locale,reviewSetting:true},async(_prompt,input,schema)=>{
    keys=schema.properties.corrections.items.properties.key.enum;
    return {...(locale==='RU'?{menu:input.headings}:{}),corrections:[{key:'setting.principles.0',value:after}]};
  }),/INVALID_EDIT/);
  assert.ok(!keys.includes('setting.principles.0'));
  assert.deepEqual(original,saved);
});

for(const [locale,before,after] of [
  ['RU','Жители не выращивают стекло.','Жители выращивают стекло.'],
  ['RU','Жители выращивают стекло.','Жители не выращивают стекло.'],
  ['EN','Residents do not grow glass.','Residents do grow glass.'],
  ['EN','Residents grow glass.','Residents never grow glass.'],
  ['EN','Residents cannot grow glass.','Residents can grow glass.'],
])test('a direct negation inversion cannot replace an existing world fact: '+before,async()=>{
  const original={...setting(),world:locale==='RU'?'Сады':'Gardens',era:locale==='RU'?'Открытая эпоха':'Open era',peoples:[],principles:[before]};
  await assert.rejects(reviewProposal({raw:raw(),setting:original,premise:locale==='RU'?'Мир мастерских':'A craft world',locale,reviewSetting:true},async(_prompt,input)=>({
    ...(locale==='RU'?{menu:input.headings}:{}),corrections:[{key:'setting.principles.0',value:after}],
  })),/INVALID_EDIT/);
  assert.deepEqual(original.principles,[before]);
});

test('a later scoped role repair receives the newly edited world principle',async()=>{
  const draft=setting();draft.principles=['Жители выращивают стекло и растения.'];
  draft.origins=[{id:'origin-1',life:'Герой мог учиться у местного наставника.',example:'Можно попробовать применить знания истории.',background:'SAGE'}];
  const proposal={roles:Object.fromEntries(bylinaRoles('RU').map(({basis,title,path,hook})=>[basis,{title,path,hook}])),
    names:Object.fromEntries(Object.keys(vocabulary('RU')).filter(k=>!k.startsWith('class')).map(k=>
      [k,['spell:hellish-rebuke','RAGE','RECKLESS_ATTACK','MARTIAL_ARTS','FLURRY_OF_BLOWS'].includes(k)?vocabulary('RU')[k]:bylinaNames('RU')[k]]))};
  proposal.roles.MONK.path='Путь 山';
  const replacement='Жители выращивают растения и обрабатывают стекло.';
  let calls=0,repairSetting;
  const prepare=createArchitect({classes,vocabulary,classGuide:basis=>({identity:basis,terms:[]}),env:{AETHERION_WORLD_SOURCES:'off'},
    fetcher:async(_url,init)=>{
      calls++;const payload=JSON.parse(init.body),input=JSON.parse(payload.messages[1].content),schema=payload.response_format.json_schema.schema;
      let answer;
      if(schema.properties.setting)answer={sources:[],setting:draft};
      else if(schema.properties.corrections)answer={menu:input.headings,corrections:[{key:'setting.principles.0',value:replacement}]};
      else if(schema.properties.roles.required.length===1){repairSetting=input.setting;answer={roles:{MONK:{path:'Путь света'}},names:{}};}
      else answer=proposal;
      return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(answer)}}]});
    }});
  const result=await prepare('4'.repeat(64),Buffer.from(JSON.stringify({premise:'Наш собственный город мастерских',locale:'RU'})),signal());
  assert.equal(calls,4);assert.equal(repairSetting.principles[0],replacement);
  assert.equal(result.worldTerms.setting.principles[0],replacement);
  assert.equal(result.roles.find(role=>role.basis==='MONK').path,'Путь света');
});

test('a principle cannot negate an existing fact through another editable index',async()=>{
  const original=setting();original.principles=['Стекло растёт само.','В долине хранят дождевую воду.'];
  await assert.rejects(reviewProposal({raw:raw(),setting:original,premise:'Наш собственный мир',locale:'RU',reviewSetting:true},async(_prompt,input)=>({
    menu:input.headings,corrections:[{key:'setting.principles.1',value:'Стекло не растёт само.'}],
  })),/INVALID_EDIT/);
});

for(const [locale,before,after] of [
  ['RU','Не все жители выращивают стекло.','Все жители не выращивают стекло.'],
  ['EN',"Glass isn't grown here.",'Glass is grown here.'],
])test('moving negation or removing a contracted negation is a protected polarity edit: '+locale,async()=>{
  const original={...setting(),world:locale==='RU'?'Сады':'Gardens',era:locale==='RU'?'Открытая эпоха':'Open era',peoples:[],principles:[before]};
  await assert.rejects(reviewProposal({raw:raw(),setting:original,premise:'',locale,reviewSetting:true},async(_prompt,input)=>({
    ...(locale==='RU'?{menu:input.headings}:{}),corrections:[{key:'setting.principles.0',value:after}],
  })),/INVALID_EDIT/);
});

for (const locale of ['RU','EN']) test(locale+' species repair explains only current errors, for any prototype, without copying rejected text',async()=>{
  const first=species(),accepted=structuredClone(first);
  first.TIEFLING.title=locale==='RU'?'Иные':'Other';
  first.DRAGONBORN.description='REJECTED_MODEL_VALUE';
  const pending=[];
  const result=await designSpecies({locale,premise:'',setting:setting(),reference:[]},async(prompt,input,schema)=>{
    pending.push(Object.keys(schema.properties));
    assert.ok(!prompt.includes('REJECTED_MODEL_VALUE'));
    if(pending.length===1)return first;
    assert.match(prompt,locale==='RU'?/существительное во множественном числе/u:/plural noun/u);
    assert.equal(prompt.includes('DRAGONBORN'),pending.length===2);
    if(pending.length===2)return {DRAGONBORN:accepted.DRAGONBORN,TIEFLING:first.TIEFLING};
    return {TIEFLING:accepted.TIEFLING};
  },{...validators,hookText:text=>{
    if(text==='REJECTED_MODEL_VALUE')throw Error('INVALID_ROLE');
    return text;
  }},signal());
  assert.deepEqual(pending,[Object.keys(speciesTemplates),['DRAGONBORN','TIEFLING'],['TIEFLING']]);
  assert.deepEqual(result,accepted);
});
