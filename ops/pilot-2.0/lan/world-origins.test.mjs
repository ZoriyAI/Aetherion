import test from 'node:test';
import assert from 'node:assert/strict';
import {checkedSetting,groundWorld,reviewProposal} from './world-setting.mjs';
import {createArchitect} from './world-architect.mjs';
import {classes} from '../../../pilot-v2/mobile-shell/src/browser/campaign-words.mjs';
import {vocabulary} from '../../../pilot-v2/mobile-shell/src/browser/campaign-world-terms.mjs';
import {bylinaRoles} from '../../../pilot-v2/mobile-shell/test/fixtures/campaign-bylina.mjs';
import {bylinaNames} from '../../../pilot-v2/mobile-shell/test/fixtures/campaign-bylina-names.mjs';

const backgrounds=['ACOLYTE','CRIMINAL','SAGE','SOLDIER'];
function setting(locale='RU',count=4) {
  const ru=locale==='RU';
  return {world:ru?'Город облаков':'Cloud city',era:ru?'Открытая эпоха':'Open era',
    principles:[ru?'Жители собирают дождевую воду.':'Residents collect rain water.'],
    peoples:Array.from({length:count},(_,i)=>ru?'Житель квартала '+(i+1):'District resident '+(i+1)),
    origins:Array.from({length:count},(_,i)=>({id:'origin-'+(i+1),
      life:ru?'В квартале бережно хранят воду; герой мог учиться у местного наставника.':'The district stores water; a hero may have studied with a local mentor.',
      example:ru?'При осмотре водосбора можно попробовать применить свою подготовку.':'Try applying the training when examining a water collector.',background:backgrounds[i%4]}))};
}
function candidate(locale='RU') {
  return {roles:Object.fromEntries(bylinaRoles(locale).map(({basis,title,path,hook})=>[basis,{title,path,hook}])),
    names:Object.fromEntries(Object.keys(vocabulary(locale)).filter(k=>!k.startsWith('class')).map(k=>[k,['spell:hellish-rebuke','RAGE','RECKLESS_ATTACK','MARTIAL_ARTS','FLURRY_OF_BLOWS'].includes(k)?vocabulary(locale)[k]:bylinaNames(locale)[k]]))};
}
const finish=value=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(value)}}]});
const token='4'.repeat(64),request=locale=>Buffer.from(JSON.stringify({premise:locale==='RU'?'Наш собственный город в облаках':'Our own city among clouds',locale}));
const make=fetcher=>createArchitect({classes,vocabulary,classGuide:basis=>({identity:basis,terms:[]}),
  env:{AETHERION_WORLD_SOURCES:'off'},fetcher});

function wordingProbe() {
  const calls=[];
  const prepare=createArchitect({classes,vocabulary:()=>({ATHLETICS:'Атлетика',STEALTH:'Скрытность'}),
    classGuide:basis=>({identity:basis,terms:[]}),includeAppearances:true,env:{AETHERION_WORLD_SOURCES:'off'},
    fetcher:async(_url,init)=>{
      const payload=JSON.parse(init.body),fields=payload.response_format.json_schema.schema.properties;
      const data=JSON.parse(payload.messages[1].content);
      if(fields.setting) {calls.push('world');return finish({sources:[],setting:setting()});}
      if(fields.corrections)return finish({corrections:[]});
      if(fields.roles) {
        const c=candidate();
        c.names={ATHLETICS:'Сила канатчика',STEALTH:'Тихая поступь'};
        return finish(c);
      }
      calls.push(data.requestedKeys);
      const ok=calls.filter(Array.isArray).length>3;
      const lines={ATHLETICS:'Пальцы сжимают мокрый канат у колодца.',STEALTH:ok?'Шаги стихают на войлоке мостков.':'?'};
      return finish(Object.fromEntries(Object.keys(fields).map(k=>[k,lines[k]])));
    }});
  const identified=Buffer.from(JSON.stringify({...JSON.parse(request('RU')),creationId:'673f0d3d-b7bd-40bb-bf8f-28198bda9d41'}));
  return {calls,run:(who=token,bytes=identified)=>prepare(who,bytes,new AbortController().signal)};
}

test('retrying an incomplete book preserves its validated world and only repairs outstanding lines',async()=>{
  const {calls,run}=wordingProbe();
  await assert.rejects(run(),{code:'INVALID_WORLD_APPEARANCES'});
  assert.equal(calls.filter(Array.isArray).length,3);
  const world=await run();
  assert.equal(calls.filter(k=>k==='world').length,1);
  assert.deepEqual(calls.at(-1),['STEALTH']);
  assert.deepEqual(world.worldTerms.appearances,{
    ATHLETICS:'Пальцы сжимают мокрый канат у колодца.',STEALTH:'Шаги стихают на войлоке мостков.',
  });
  await run();
  assert.equal(calls.filter(k=>k==='world').length,2,'the next world after success must be fresh');
});

test('a different browser, premise or source may not inherit a previous book',async()=>{
  for(const [who,change] of [['b'.repeat(64),{}],[token,{premise:'Наш новый город'}],[token,{original:true}]]) {
    const {calls,run}=wordingProbe();
    await assert.rejects(run(),{code:'INVALID_WORLD_APPEARANCES'});
    await run(who,Buffer.from(JSON.stringify({...JSON.parse(request('RU')),...change})));
    assert.equal(calls.filter(k=>k==='world').length,2);
    assert.deepEqual(calls.at(-1),['ATHLETICS','STEALTH']);
  }
});

test('ADR-0110 keeps legacy settings unchanged and accepts every background and cardinality',()=>{
  const old=setting();delete old.origins;
  assert.equal(checkedSetting(old),old);assert.ok(!Object.hasOwn(old,'origins'));
  for(let n=1;n<=6;n++)assert.deepEqual(checkedSetting(setting('RU',n)),setting('RU',n));
  assert.deepEqual(checkedSetting(setting('EN')).origins.map(x=>x.background),backgrounds);
});
test('ADR-0110 rejects explicit null, wrong links, partial origins and extra mechanics atomically',()=>{
  const changes=[s=>s.origins=null,s=>s.origins=[],s=>s.origins='none',s=>s.origins.pop(),s=>s.origins.push(s.origins[0]),
    s=>s.origins[0].id='origin-2',s=>s.origins.reverse(),s=>s.origins[0].id=null,s=>delete s.origins[0].example,
    s=>s.origins[0].background='WIZARD',s=>s.origins[0].background=null,s=>s.origins[0].hp=20,s=>s.origins[0].life='',
    s=>s.origins[0].life='x'.repeat(141),s=>s.origins[0].example='x'.repeat(141),s=>s.origins[0].example='first\nsecond',
    s=>s.origins[0].example='https://example.org',s=>s.origins[0].life='<script>',s=>s.peoples=[],s=>s.origins[0]=null];
  for(const corrupt of changes) {
    const value=setting();corrupt(value);const before=structuredClone(value);
    assert.throws(()=>checkedSetting(value),/INVALID_(?:SETTING|ORIGINS)/);assert.deepEqual(value,before);
  }
  const bound=setting('EN',1);bound.origins[0].life='a'.repeat(140);bound.origins[0].example='b'.repeat(140);
  assert.equal(checkedSetting(bound),bound);
});
for(const locale of ['RU','EN'])test('grounded '+locale+' origins receive the exact premise, research, schema and bounded budget',async()=>{
  const draft=setting(locale),evidence=[{title:'Water collection',note:'Rain is collected.',passages:['Store rain in covered vessels.']}];
  const out=await groundWorld({premise:'An original cloud city',locale,mode:'ORIGINAL',sourceKind:'ORIGINAL',status:'online',evidence},
    async(prompt,input,schema,tokens)=>{
      assert.match(prompt,/3 to 5/);assert.match(prompt,/individual hero/);assert.match(prompt,/ethnic/i);
      assert.match(prompt,/different backgrounds/);assert.match(prompt,/explicitly.*no communities/i);
      assert.deepEqual(input.readings[0].passages,evidence[0].passages);
      const origin=schema.properties.setting.properties.origins;
      assert.equal(origin.minItems,1);assert.equal(origin.maxItems,6);
      assert.deepEqual(origin.items.required,['background','life','example']);
      assert.equal(origin.items.additionalProperties,false);assert.equal(origin.items.properties.life.maxLength,140);
      assert.deepEqual(origin.items.properties.background.enum,backgrounds);assert.ok(tokens>=1600&&tokens<=2400);
      return {sources:['A1'],setting:draft};
    });
  assert.equal(out.setting,draft);assert.equal(out.status,'online');
});
test('new model generations require origins for every proposed people but allow an explicit empty community proposal',async()=>{
  const legacy=setting('EN');delete legacy.origins;
  const input={premise:'A city',locale:'EN',mode:'ORIGINAL',sourceKind:'ORIGINAL',status:'disabled',evidence:[]};
  await assert.rejects(groundWorld(input,async()=>({sources:[],setting:legacy})),/INVALID_ORIGINS/);
  const empty={...legacy,peoples:[]};
  assert.equal((await groundWorld({...input,premise:'No communities or peoples'},async()=>({sources:[],setting:empty}))).setting,empty);
});
test('a partial or expanded Russian menu cannot silently reassign a different class or patch another field',async()=>{
  const raw=candidate(),before=structuredClone(raw);
  for(const bad of [{},{'OTHER.title':'Чужак'},{'WIZARD.title':null}]) {
    await assert.rejects(reviewProposal({raw,premise:'Посёлок у скал',locale:'RU'},async(_prompt,{headings})=>({
      menu:Object.keys(bad).length?{...headings,...bad}:{'WIZARD.title':'Знаток'},
      corrections:[{key:'BARD.hook',value:'Подмена описания'}],
    })),/INVALID_EDIT/);
    assert.deepEqual(raw,before);
  }
});
test('RU class titles are standalone nouns in draft, editorial review and scoped repair',async()=>{
  const prompts=[],raw=candidate();
  raw.roles.FIGHTER.title='Каменщиком';
  raw.roles.BARD.title='Местный певец';
  const prepare=make(async(_url,init)=>{
    const payload=JSON.parse(init.body),schema=payload.response_format.json_schema.schema;
    if(schema.properties.setting)return finish({sources:[],setting:setting()});
    prompts.push(payload.messages[0].content);
    if(schema.properties.corrections){
      const {headings}=JSON.parse(payload.messages[1].content);
      assert.deepEqual(Object.keys(headings),classes.map(id=>id+'.title'));
      assert.equal(headings['FIGHTER.title'],'Каменщиком');
      assert.deepEqual(schema.properties.menu.required,Object.keys(headings));
      assert.equal(schema.properties.menu.additionalProperties,false);
      return finish({menu:{...headings,'FIGHTER.title':'Каменщик'},corrections:[{key:'FIGHTER.title',value:'Подмена'}]});
    }
    if(schema.properties.roles.required.length===1)return finish({roles:{WIZARD:{title:'Мастер сводов'}},names:{}});
    raw.roles.WIZARD.title=raw.roles.BARD.title;
    return finish(raw);
  });
  const out=await prepare(token,request('RU'),new AbortController().signal);
  assert.equal(prompts.length,3);
  for(const text of prompts)assert.match(text,/title.{0,100}именительн/iu);
  assert.equal(out.worldTerms.names.classFIGHTER,'Каменщик');
  assert.equal(out.worldTerms.names.classBARD,'Местный певец');
  assert.equal(out.worldTerms.names.classWIZARD,'Мастер сводов');
  assert.equal(out.roles.length,12);
});
for(const locale of ['RU','EN'])test('architect '+locale+' carries origins through all twelve roles and proofreading',async()=>{
  const draft=setting(locale);let calls=0;
  const prepare=make(async(_url,init)=>{
    calls++;const payload=JSON.parse(init.body),schema=payload.response_format.json_schema.schema;
    if(schema.properties.setting)return finish({sources:[],setting:draft});
    if(locale==='EN'){
      assert.doesNotMatch(payload.messages[0].content,/именительн/iu);
      assert.equal(JSON.parse(payload.messages[1].content).headings,undefined);
    }
    if(schema.properties.corrections) {
      const data=JSON.parse(payload.messages[1].content);
      assert.deepEqual(data.setting,draft);
      return finish({menu:data.headings,corrections:[]});
    }
    assert.deepEqual(schema.properties.roles.required,classes);assert.equal(payload.max_tokens,4500);
    assert.match(payload.messages[0].content,/who.*source of.*what.*play/i);
    assert.match(payload.messages[0].content,/never assign a people per class/i);
    assert.deepEqual(JSON.parse(payload.messages[1].content).setting,draft);return finish(candidate(locale));
  });
  const out=await prepare(token,request(locale),new AbortController().signal);
  assert.equal(calls,3);assert.equal(out.roles.length,12);assert.deepEqual(out.worldTerms.setting,draft);
});
test('invalid origins regenerate once with only a safe validation code, never silently disappear',async()=>{
  let societies=0;
  const prepare=make(async(_url,init)=>{
    const payload=JSON.parse(init.body),schema=payload.response_format.json_schema.schema;
    if(schema.properties.setting) {
      societies++;const value=setting();
      if(societies===1)delete value.origins;
      else assert.equal(JSON.parse(payload.messages[1].content).validationCode,'INVALID_ORIGINS');
      return finish({sources:[],setting:value});
    }
    return finish(schema.properties.corrections?{corrections:[]}:candidate());
  });
  assert.equal((await prepare(token,request('RU'),new AbortController().signal)).worldTerms.setting.origins.length,4);
  assert.equal(societies,2);
});
test('two invalid origins fail with a meaningful safe code and no role generation',async()=>{
  let calls=0;
  const prepare=make(async()=>{calls++;const value=setting();delete value.origins;return finish({sources:[],setting:value});});
  await assert.rejects(prepare(token,request('RU'),new AbortController().signal),error=>
    error.status===503&&error.code==='INVALID_WORLD_ORIGINS'&&/происхожд/i.test(error.message));
  assert.equal(calls,2);
});
test('cancellation is preserved before and after a model call, with no retry and released capacity',async()=>{
  const stopped=new AbortController(),reason=Error('cancelled');stopped.abort(reason);
  let calls=0;const prepare=make(async()=>{calls++;return finish({sources:[],setting:setting()});});
  await assert.rejects(prepare(token,request('RU'),stopped.signal),error=>error===reason);assert.equal(calls,0);
  let active;
  const render=make(async(_url,init)=>{
    calls++;assert.equal(init.signal.aborted,false);
    if(active)active.abort(reason);
    const schema=JSON.parse(init.body).response_format.json_schema.schema;
    return finish(schema.properties.setting?{sources:[],setting:setting()}:schema.properties.corrections?{corrections:[]}:candidate());
  });
  for(let i=0;i<3;i++) {
    active=new AbortController();
    await assert.rejects(render(token,request('RU'),active.signal),error=>error===reason);
  }
  assert.equal(calls,3);
  active=null;
  assert.equal((await render(token,request('RU'),new AbortController().signal)).mode,'model');
  assert.equal(calls,6);
});
test('cancellation during proofreading cannot emit a late proposal or trigger a repair',async()=>{
  const controller=new AbortController(),reason=Error('new premise');let calls=0;
  const render=make(async(_url,init)=>{
    calls++;const schema=JSON.parse(init.body).response_format.json_schema.schema;
    if(schema.properties.setting)return finish({sources:[],setting:setting()});
    if(schema.properties.corrections){controller.abort(reason);return finish({corrections:[]});}
    return finish(candidate());
  });
  await assert.rejects(render(token,request('RU'),controller.signal),error=>error===reason);assert.equal(calls,3);
});
for(const [sourceKind,mode] of [['BOOK','WORK'],['EPIC','TRADITION'],['ORIGINAL','ORIGINAL']])
  test(sourceKind+' source identity and original origins share the same checked contract',async()=>{
    const evidence=[{title:'Selected reading',note:'Residents collect and carefully store rain water.'}];
    const result=await groundWorld({premise:'The selected place in an open period',locale:'EN',sourceKind,mode,evidence,status:'online'},
      async(prompt,input)=>{
        assert.equal(input.sourceKind,sourceKind);assert.equal(input.mode,mode);
        assert.match(prompt,/Never invent communities incompatible with a named source/);
        assert.match(prompt,/A book is primary/);return {sources:['A1'],setting:setting('EN')};
      });
    assert.deepEqual(result.evidence,evidence);assert.equal(result.setting.origins.length,4);
  });

test('server assigns positional IDs to model content without loosening saved origin validation',async()=>{
  const draft=setting('EN',3);draft.origins=draft.origins.map(({id,...content})=>content);
  const before=structuredClone(draft);
  const out=await groundWorld({premise:'Our invented city',locale:'EN',mode:'ORIGINAL',sourceKind:'ORIGINAL',evidence:[],status:'disabled',requireCommunities:true},
    async(_prompt,_input,schema)=>{
      assert.ok(schema.properties.setting.required.includes('origins'));
      assert.equal(schema.properties.setting.properties.peoples.minItems,1);
      assert.deepEqual(schema.properties.setting.properties.origins.items.required,['background','life','example']);
      return {sources:[],setting:draft};
    });
  assert.deepEqual(out.setting.origins.map(o=>o.id),['origin-1','origin-2','origin-3']);
  assert.deepEqual(draft,before);assert.throws(()=>checkedSetting(draft),{message:'INVALID_ORIGINS',field:'origins.0'});
  const bad=structuredClone(out.setting);bad.origins[1].id='origin-1';
  assert.throws(()=>checkedSetting(bad),{message:'INVALID_ORIGINS',field:'origins.1.id'});
});
test('a model cannot silently omit communities during new production generation',async()=>{
  for(const premise of ['Our invented city','Мир без враждующих народов.','We avoid war between peoples.']) {
    let calls=0;
    const render=make(async(_url,init)=>{
      calls++;const schema=JSON.parse(init.body).response_format.json_schema.schema;
      assert.ok(schema.properties.setting.required.includes('origins'));
      assert.equal(schema.properties.setting.properties.peoples.minItems,1);
      const empty=setting('EN');empty.peoples=[];delete empty.origins;return finish({sources:[],setting:empty});
    });
    await assert.rejects(render(token,Buffer.from(JSON.stringify({premise,locale:'EN'})),new AbortController().signal),
      {status:503,code:'INVALID_WORLD_ORIGINS',field:'peoples'});
    assert.equal(calls,2);
  }
});
for(const [locale,premise] of [['RU','Наш мир совсем без родов и народов.'],['EN','Our own world without communities or peoples.']])
  test(locale+' explicit community refusal leaves no origin proposal and cannot change the next schema',async()=>{
    let emptyMode=true;
    const render=make(async(_url,init)=>{
      const schema=JSON.parse(init.body).response_format.json_schema.schema;
      if(schema.properties.setting) {
        assert.equal(schema.properties.setting.properties.peoples.minItems,emptyMode?0:1);
        assert.equal(Object.hasOwn(schema.properties.setting.properties,'origins'),!emptyMode);
        const draft=setting(locale);if(emptyMode){draft.peoples=[];delete draft.origins;}
        return finish({sources:[],setting:draft});
      }
      return finish(schema.properties.corrections?{corrections:[]}:candidate(locale));
    });
    const out=await render(token,Buffer.from(JSON.stringify({locale,premise})),new AbortController().signal);
    assert.deepEqual(out.worldTerms.setting.peoples,[]);assert.ok(!Object.hasOwn(out.worldTerms.setting,'origins'));
    emptyMode=false;
    assert.equal((await render(token,request(locale),new AbortController().signal)).worldTerms.setting.origins.length,4);
  });
test('origin validation exposes only a safe field location for exact diagnosis',()=>{
  for(const field of ['life','example','background']) {
    const draft=setting();draft.origins[0][field]=null;
    assert.throws(()=>checkedSetting(draft),{message:'INVALID_ORIGINS',field:'origins.0.'+field});
  }
});

test('generated origins respect the requested alphabet and exact shared background skills',async()=>{
  const input={premise:'An invented city',locale:'RU',mode:'ORIGINAL',sourceKind:'ORIGINAL',evidence:[],status:'disabled',requireCommunities:true};
  const draft=setting();draft.origins[0].example='Можно попробовать приготовить lekarство.';
  assert.equal(checkedSetting(draft),draft);
  await assert.rejects(groundWorld(input,async(_prompt,data)=>{
    assert.deepEqual(data.backgroundTraining,{ACOLYTE:['INSIGHT','RELIGION'],CRIMINAL:['SLEIGHT_OF_HAND','STEALTH'],SAGE:['ARCANA','HISTORY'],SOLDIER:['ATHLETICS','INTIMIDATION']});
    return {sources:[],setting:draft};
  }),{message:'INVALID_ORIGINS',field:'origins.0.example'});
  for(const foreign of ['山','é','α']) {
    const invalid=setting();invalid.origins[0].life+=' '+foreign;
    assert.throws(()=>checkedSetting(invalid,{locale:'RU'}),{message:'INVALID_ORIGINS',field:'origins.0.life'});
  }
});

test('a foreign fragment anywhere in generated setting text must be rewritten before showing the world',async()=>{
  for(const locale of ['RU','EN']) {
    const invalid=locale==='RU'?'Сезон меняет捕鱼 уловы.':'The season меняет the catch.';
    for(const key of ['principles','world','era','peoples']) {
      const draft=setting(locale);
      if(Array.isArray(draft[key]))draft[key][0]=invalid;
      else draft[key]=invalid;
      assert.throws(()=>checkedSetting(draft,{locale}),/INVALID_SETTING/);
      assert.equal(checkedSetting(draft),draft); // do not rewrite existing saves
    }
    const good=setting(locale);
    await groundWorld({premise:'Islands',locale,mode:'ORIGINAL',evidence:[],status:'disabled'},async(_prompt,_input,schema)=>{
      const fields=schema.properties.setting.properties;
      for(const item of [fields.principles.items,fields.world,fields.era,fields.peoples.items]) {
        const allowed=new RegExp(item.pattern,'u');
        assert.equal(allowed.test(invalid),false);
        assert.ok(allowed.test(good.world));
      }
      return {setting:good,sources:[]};
    });
  }
});

for(const stop of ['player','final deadline'])test('only validated worlds get final illustration time, stopped by '+stop,async t=>{
  const clocks=new Map();
  t.mock.method(AbortSignal,'timeout',ms=>{
    const controller=new AbortController();clocks.set(ms,controller);
    return controller.signal;
  });
  const user=new AbortController();
  let late=false,visited=false,lastSignal;
  const run=createArchitect({classes,vocabulary,classGuide:basis=>({identity:basis,terms:[]}),
    includeAppearances:true,env:{AETHERION_WORLD_SOURCES:'off'},
    fetcher:async(_url,init)=>{
      if(late) {
        visited=true;lastSignal=init.signal;
        (stop==='player'?user:clocks.get(330000)).abort();
        init.signal.throwIfAborted();
        throw Error('CANCEL_IGNORED');
      }
      const properties=JSON.parse(init.body).response_format.json_schema.schema.properties;
      return finish(properties.setting?{sources:[],setting:setting()}:properties.corrections?{corrections:[]}:candidate());
    }});
  await assert.rejects(run(token,request('RU'),user.signal,event=>{
    if(event.stage==='APPEARANCES') {
      late=true;
      clocks.get(210000).abort();
    }
  }),{name:'AbortError'});
  assert.ok(visited,'the first deadline cannot discard an accepted setting during final wording');
  assert.ok(lastSignal.aborted);
});
