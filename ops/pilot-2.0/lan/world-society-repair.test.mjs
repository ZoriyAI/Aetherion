import {test} from 'node:test';
import assert from 'node:assert/strict';
import {groundWorld,checkedSetting,settingRepair,repeatedCommunityIdentity} from './world-setting.mjs';
import {operatorLog} from './operator-log.mjs';
import {createArchitect} from './world-architect.mjs';

function input(locale='EN') {
  return {locale,premise:locale==='RU'?'Город на льдине':'A city floating on ice',mode:'ORIGINAL',sourceKind:'ORIGINAL',
    status:'disabled',evidence:[],requireCommunities:true,pairCommunities:true};
}
function society(locale='EN') {
  const ru=locale==='RU';
  return {sources:[],setting:{world:ru?'Плавучий город':'Floating city',era:ru?'Открытая эпоха':'Open era',
    principles:[ru?'Жители запасают лёд.':'Residents store ice.'],
    communities:(ru?['Житель пролива','Житель фьорда']:['Strait resident','Fjord resident']).map(people=>({
      people,life:ru?'Герой мог учиться у летописца.':'One may have studied with a chronicler.',
      example:ru?'История: сравнить летописи.':'History: compare old records.',background:'SAGE'}))}};
}
for(const locale of ['RU','EN']) {
  test(locale+' the production setting request describes one representation and produces matching training',async()=>{
    const draft=society(locale);
    const {setting}=await groundWorld(input(locale),async(prompt,data,schema)=>{
      assert.match(prompt,/single communities list/i);
      const row=schema.properties.setting.properties.communities.items;
      assert.deepEqual(Object.keys(row.properties),['people','background','life','example']);
      assert.deepEqual(row.required,Object.keys(row.properties));
      assert.match(prompt,locale==='RU'?/Сначала выбери подготовку/:/Pick background before/);
      assert.match(prompt,/Put any application in example only/);
      assert.doesNotMatch(prompt,/origins entry|peoples array|3 to 5/i);
      assert.match(prompt,/unique|no duplicate/i);
      assert.deepEqual(schema.properties.setting.required,['world','era','principles','communities']);
      assert.equal(data.repair,undefined);
      return draft;
    });
    assert.deepEqual(setting.peoples,draft.setting.communities.map(c=>c.people));
    assert.deepEqual(setting.origins.map(o=>o.id),['origin-1','origin-2']);
  });
  test(locale+' explicit refusal is binding even if the provider ignores its schema',async()=>{
    const options={...input(locale),premise:locale==='RU'?'Мир без народов.':'A world without communities.'};
    const {communities,...base}=society(locale).setting;
    const ok=await groundWorld(options,async(prompt,data,schema)=>{
      assert.doesNotMatch(prompt,/origins entry|3 to 5|three or four entries|recommend[s]? only ACOLYTE/i);
      assert.equal(schema.properties.setting.properties.peoples.maxItems,0);
      assert.ok(!Object.hasOwn(data,'backgroundTraining'));
      assert.ok(!Object.hasOwn(data,'skillUses'));
      return {sources:[],setting:{...base,peoples:[]}};
    });
    assert.deepEqual(ok.setting.peoples,[]);
    await assert.rejects(groundWorld(options,async()=>({sources:[],setting:{...base,peoples:[communities[0].people],
      origins:communities.map(({people,...rest})=>rest).slice(0,1)}})),{message:'INVALID_ORIGINS'});
  });
}
test('unknown and duplicate article references are rejected, missing A1 cannot certify a named work',async()=>{
  const options={...input(),mode:'WORK',sourceKind:'BOOK',status:'online',
    evidence:[{title:'Primary',note:'A story'},{title:'Other',note:'Another story'}]};
  for(const sources of [['A3'],['A1','A1']])
    await assert.rejects(groundWorld(options,async()=>({...society(),sources})),{message:'INVALID_SOURCES'});
  const out=await groundWorld(options,async()=>({...society(),sources:['A2']}));
  assert.deepEqual(out.evidence,[]);assert.equal(out.status,'unresolved');
});

const token='d'.repeat(64);
const body=Buffer.from(JSON.stringify({premise:input().premise,locale:'EN',original:true}));
const secret='UNTRUSTED MODEL STRING';
function harness(respond,paired=true) {
  const calls=[],events=[],prompts=[];
  const run=createArchitect({classes:['BARD'],includeSpecies:paired,vocabulary:()=>({}),classGuide:()=>({
    identity:'A performer who inspires companions.',play:'Perform and help.',terms:[]}),
    env:{AETHERION_WORLD_SOURCES:'off',AETHERION_AI_PORT:'8080'},
    fetcher:async(_url,init)=>{
      const payload=JSON.parse(init.body);
      calls.push(JSON.parse(payload.messages[1].content));
      prompts.push(payload.messages[0].content);
      const answer=respond(calls.length);
      if(answer instanceof Response)return answer;
      return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(answer)}}]});
    }});
  async function drive(recover=false) {
    const controller=new AbortController(),previous=console.error,lines=[];
    console.error=value=>lines.push(value);
    try {
      await assert.rejects(run(token,body,controller.signal,progress=>{
        if(recover && progress.stage==='SPECIES')controller.abort();
      }),recover?{name:'AbortError'}:{status:503});
    } finally {console.error=previous;}
    assert.ok(!lines.join('').includes(secret)&&!lines.join('').includes(input().premise));
    events.push(...lines.filter(line=>line.includes(' OPERATOR ')).map(line=>JSON.parse(line.slice(line.indexOf('{'))))
      .filter(row=>row.stage==='SOCIETY'));
  }
  return {drive,calls,events,prompts};
}

for(const [field,reason,damage] of [
  ['communities.1.people','DUPLICATE',s=>s.communities[1].people=s.communities[0].people],
  ['principles.1','DUPLICATE',s=>s.principles.push(s.principles[0])],
  ['world','TEXT',s=>s.world='   '],
  ['era','LANGUAGE',s=>s.era='Эпоха'],
  ['communities.0.life','TEXT',s=>s.communities[0].life=secret+' '],
  ['communities.1.example','LANGUAGE',s=>s.communities[1].example='Я'],
  ['communities.0.background','BACKGROUND',s=>s.communities[0].background=secret],
  ['communities','SHAPE',s=>s.communities[0][secret]=1],
])test('one bounded correction points to '+field+' without echoing failed content',async()=>{
  const {drive,calls,events}=harness(attempt=>{const draft=society();if(attempt===1)damage(draft.setting);return draft;});
  await drive(true);
  assert.equal(calls.length,2);assert.deepEqual(calls[1].repair,{field,reason});
  assert.ok(!JSON.stringify(calls[1]).includes(secret));assert.equal(calls[1].premise,calls[0].premise);
  assert.ok(calls[0].creativeVariation);assert.deepEqual(calls[1].creativeVariation,calls[0].creativeVariation);
  assert.equal(events[0].field,field);assert.equal(events[0].reason,reason);
  assert.deepEqual(events.map(e=>e.outcome),['REJECTED','RETRY','RECOVERED']);
});
test('a second invalid proposal fails, the next creation can use the same capacity',async()=>{
  const {drive,calls,events}=harness(()=>{const draft=society();draft.setting.communities[0].life=secret+' ';return draft;});
  await drive();assert.equal(calls.length,2);assert.equal(events.at(-1).outcome,'FAILED');
  assert.equal(events.at(-1).field,'communities.0.life');
  await drive();assert.equal(calls.length,4);assert.equal(calls[2].repair,undefined);
});
test('an HTTP authorization failure is never retried as a content repair',async()=>{
  const {drive,calls,events}=harness(()=>new Response(secret,{status:401}));
  await drive();assert.equal(calls.length,1);assert.equal(events.at(-1).outcome,'FAILED');
  assert.equal(events.at(-1).cause,'UPSTREAM_4XX');
});


for(const locale of ['RU','EN'])test(locale+' every setting text budget comes from its request schema',async()=>{
  await groundWorld(input(locale),async(prompt,data,schema)=>{
    const fields=schema.properties.setting.properties;
    assert.deepEqual(data.textLimits,{world:fields.world.maxLength,era:fields.era.maxLength,
      'principles.*':fields.principles.items.maxLength,
      'communities.*.people':fields.communities.items.properties.people.maxLength,
      'communities.*.life':fields.communities.items.properties.life.maxLength,
      'communities.*.example':fields.communities.items.properties.example.maxLength});
    assert.match(prompt,/textLimits/);
    assert.doesNotMatch(prompt,/80 знаков|100 characters|90 characters/);
    assert.match(prompt,/one connection|одну связь/);
    assert.match(prompt,/For life and for example separately/);
    assert.match(prompt,/aiming for eight words and never more than twelve/);
    return society(locale);
  });
});

for(const paired of [false,true])test('overlong text gives trusted numeric feedback without rejecting valid 160-character principles '+paired,async()=>{
  const draft={world:'Ice city',era:'Open era',principles:['A'.repeat(160)],peoples:['Ice resident'],
    origins:[{id:'origin-1',life:'One may study records.',example:'Try History when comparing records.',background:'SAGE'}]};
  assert.equal(checkedSetting(draft,{locale:'EN'}),draft);
  for(const [field,limit,damage] of [
    ['principles.0',160,s=>s.principles[0]='A'.repeat(199)],
    [paired?'communities.0.life':'origins.0.life',140,s=>s.origins[0].life='A'.repeat(141)]
  ]) {
    const invalid=structuredClone(draft);damage(invalid);
    let rejection;
    assert.throws(()=>checkedSetting(invalid,{locale:'EN'}),error=>{rejection=error;return true;});
    assert.deepEqual(settingRepair(rejection,paired),{field,reason:'TEXT',constraint:'MAX_LENGTH',
      actualLength:field==='principles.0'?199:141,maxLength:limit});
    assert.equal(invalid.principles[0].length,field==='principles.0'?199:160);
  }
  const forged=Object.assign(Error('INVALID_SETTING'),{field:'principles.0',reason:'TEXT',actualLength:999});
  assert.equal(settingRepair(forged,paired),undefined);
});

test('one real retry receives exact schema length evidence, persistent overload remains explicit',async()=>{
  for(const recover of [false,true]) {
    const {drive,calls,events}=harness(attempt=>{
      const value=society();value.setting.principles=[attempt===1||!recover?'A'.repeat(199):'A'.repeat(133)+'.'];return value;
    });
    await drive(recover);
    assert.equal(calls.length,2);
    assert.deepEqual(calls[1].repair,{field:'principles.0',reason:'TEXT',constraint:'MAX_LENGTH',actualLength:199,maxLength:134});
    assert.equal(calls[1].textLimits['principles.*'],134);
    assert.ok(!JSON.stringify(calls[1]).includes('A'.repeat(199)));
    assert.equal(events[0].field,'principles.0');assert.equal(events[0].reason,'TEXT');
    assert.equal(events[0].constraint,'MAX_LENGTH');
    assert.equal(events[0].actualLength,199);assert.equal(events[0].maxLength,134);
    assert.deepEqual(events.map(e=>e.outcome),['REJECTED','RETRY',recover?'RECOVERED':'FAILED']);
    assert.equal(events.at(-1).cause,recover?'NONE':'INVALID_DATA');
  }
});


for(const locale of ['RU','EN'])test(locale+' decoder patterns enforce each prose limit while preserving alphabet and clean edges',async()=>{
  const letter=locale==='RU'?'Я':'A',foreign=locale==='RU'?'A':'Я';
  await groundWorld({...input(locale),evidence:[{title:'Source',note:'Evidence'}]},async(prompt,data,schema)=>{
    const fields=schema.properties.setting.properties;
    const texts=[fields.world,fields.era,fields.principles.items,
      ...['people','life'].map(key=>fields.communities.items.properties[key])];
    for(const item of texts) {
      const pattern=new RegExp(item.pattern,'u'),limit=item.maxLength;
      // The decoder must consume the complete JSON string. JS $ alone can match
      // before a final newline, so compare the consumed text as well.
      const accepts=value=>pattern.exec(value)?.[0]===value;
      for(const size of [1,2,limit-1,limit])assert.equal(accepts(letter.repeat(size)),true,'allowed '+size);
      for(const size of [limit+1,231,245])assert.equal(accepts(letter.repeat(size)),false,'overlong '+size);
      for(const value of ['',foreign,letter+' '+foreign,' '+letter,letter+' ',letter+'\n',letter+'\t',letter+'\u0000'])
        assert.equal(accepts(value),false,'invalid prose boundary');
      assert.equal(accepts(letter+' '+letter+'.'),true);
    }
    assert.deepEqual(schema.properties.sources.items,{type:'string',enum:['A1']});
    assert.deepEqual(fields.communities.items.properties.background,{type:'string',enum:['ACOLYTE','CRIMINAL','SAGE','SOLDIER']});
    assert.match(prompt,/six to twelve words|шести до двенадцати слов/);
    assert.match(prompt,/complete.*sentence|законченное предложение/i);
    return society(locale);
  });
});


for(const locale of ['RU','EN'])test(locale+' only generated prose at the decoder ceiling needs a completed sentence',async()=>{
  const letter=locale==='RU'?'Ж':'A';
  for(const [field,limit] of [['principles.0',134],['communities.0.life',140],['communities.0.example',140]]) {
    const set=(value,text)=>{
      const label=locale==='RU'?'История: ':'History: ';
      if(field.endsWith('.example'))text=label+(text.length===limit?text.slice(label.length):text);
      const keys=field.split('.');let row=value.setting;for(const key of keys.slice(0,-1))row=row[key];row[keys.at(-1)]=text;};
    const draft=society(locale);set(draft,letter.repeat(limit));
    let rejection;
    await assert.rejects(groundWorld(input(locale),async()=>draft),error=>{rejection=error;return true;});
    assert.deepEqual(settingRepair(rejection,true),{field,reason:'TEXT',constraint:'INCOMPLETE_THOUGHT',actualLength:limit,maxLength:limit});
    const valid=society(locale);set(valid,letter.repeat(limit-1)+'.');
    await groundWorld(input(locale),async()=>valid);
    for(const close of ['»','”','"',')']) {
      const quoted=society(locale);set(quoted,letter.repeat(limit-2)+'.'+close);
      await groundWorld(input(locale),async()=>quoted);
    }
    const shorter=society(locale);set(shorter,locale==='RU'?'Жители делят воду':'Residents share water');
    await groundWorld(input(locale),async()=>shorter);
  }
});

for(const locale of ['RU','EN'])test(locale+' clear dangling connectors and commas fail only new prose, not identities or saved worlds',async()=>{
  const prefix=locale==='RU'?'Жители делят воду':'Residents share water';
  const conjunctions=locale==='RU'?['и','или','но','либо','чтобы','поскольку','хотя']:['and','or','but','because','although','whereas'];
  for(const suffix of [...conjunctions,',',';',':']) {
    const draft=society(locale);draft.setting.communities[0].life=prefix+' '+suffix;
    await assert.rejects(groundWorld(input(locale),async()=>draft),error=>
      settingRepair(error,true)?.constraint==='INCOMPLETE_THOUGHT');
  }
  const ordinary=society(locale);
  ordinary.setting.world=locale==='RU'?'Или':'Or';ordinary.setting.era=locale==='RU'?'Но':'But';
  ordinary.setting.communities[0].people=locale==='RU'?'И':'And';
  ordinary.setting.principles=[prefix];
  ordinary.setting.communities[0].life=locale==='RU'?'Герой учился вместе с другими':'A hero may have studied for a while';
  ordinary.setting.communities[0].example=locale==='RU'?'История: вспомнить прошлое':'History: recall how people lived ever since';
  const result=await groundWorld(input(locale),async()=>ordinary);
  result.setting.origins[0].life=prefix+' '+conjunctions[0];
  assert.equal(checkedSetting(result.setting,{locale}),result.setting,'existing worlds retain their validator');
});

test('incomplete generated thought gets one exact repair and persistent failure releases capacity',async()=>{
  for(const recover of [false,true]) {
    const {drive,calls,events}=harness(attempt=>{
      const value=society();value.setting.communities[0].life=attempt===1||!recover?'Residents study records and':'Residents may study records.';return value;
    });
    await drive(recover);assert.equal(calls.length,2);
    assert.deepEqual(calls[1].repair,{field:'communities.0.life',reason:'TEXT',constraint:'INCOMPLETE_THOUGHT',
      actualLength:'Residents study records and'.length,maxLength:140});
    assert.ok(!JSON.stringify(calls[1]).includes('Residents study records and'));
    assert.equal(events[0].constraint,'INCOMPLETE_THOUGHT');
    assert.equal(events[0].actualLength,'Residents study records and'.length);
    assert.equal(events[0].maxLength,140);
    assert.equal(events[1].constraint,undefined);
    assert.equal(events[2].constraint,recover?undefined:'INCOMPLETE_THOUGHT');
    assert.deepEqual(events.map(e=>e.outcome),['REJECTED','RETRY',recover?'RECOVERED':'FAILED']);
    if(!recover){await drive();assert.equal(calls.length,4);}
  }
});


test('ordinary form and language errors precede fresh-thought checks, and unpaired origins retain exact repair addresses',async()=>{
  const paired=society('EN');paired.setting.communities[0].life='Я and';
  await assert.rejects(groundWorld(input('EN'),async()=>paired),error=>
    settingRepair(error,true)?.reason==='LANGUAGE');
  const draft=society('EN'),{communities,...rest}=draft.setting;
  const unpaired={...rest,peoples:communities.map(row=>row.people),
    origins:communities.map(({people,...origin})=>origin)};
  unpaired.origins[0].example='One may try History but';
  await assert.rejects(groundWorld({...input('EN'),pairCommunities:false},async()=>({sources:[],setting:unpaired})),error=>{
    assert.equal(error.message,'INVALID_ORIGINS');
    assert.deepEqual(settingRepair(error,false),{field:'origins.0.example',reason:'TEXT',constraint:'INCOMPLETE_THOUGHT',
      actualLength:unpaired.origins[0].example.length,maxLength:140});
    return true;
  });
});


function replaceText(value,path,text) {
  const keys=path.split('.');let row=value;
  for(const key of keys.slice(0,-1))row=row[key];
  row[keys.at(-1)]=text;
}
for(const locale of ['RU','EN'])test(locale+' a provider ignoring its schema cannot pass principles 135 through 160; saved worlds still can',async()=>{
  const letter=locale==='RU'?'Ж':'A',premise=letter.repeat(400);
  const saved=(await groundWorld(input(locale),async()=>society(locale))).setting;
  for(const size of [...Array.from({length:26},(_,i)=>135+i),199,245]) {
    const draft=society(locale),text=letter.repeat(size-1)+'.';draft.setting.principles=[text];
    const snapshot=JSON.stringify(draft);
    await assert.rejects(groundWorld({...input(locale),premise},async(_prompt,data)=>{
      assert.equal(data.premise,premise);assert.equal(data.textLimits['principles.*'],134);return draft;
    }),error=>{
      assert.deepEqual(settingRepair(error,true),{field:'principles.0',reason:'TEXT',constraint:'MAX_LENGTH',actualLength:size,maxLength:134});
      return true;
    });
    assert.equal(JSON.stringify(draft),snapshot,'model output is never clipped or rewritten');
    if(size<=160){const read=structuredClone(saved);read.principles=[text];assert.equal(checkedSetting(read,{locale}),read);}
  }
});

for(const paired of [false,true])test('fresh field-specific schema limits are enforced for '+(paired?'communities':'origins'),async()=>{
  const key=paired?'communities':'origins';
  for(const [field,limit] of [['world',68],['era',42],['principles.0',134],
    [paired?'communities.0.people':'peoples.0',40],[key+'.0.life',140],[key+'.0.example',140]]) {
    const draft=society('EN');
    if(!paired){const {communities,...rest}=draft.setting;draft.setting={...rest,peoples:communities.map(row=>row.people),origins:communities.map(({people,...row})=>row)};}
    replaceText(draft.setting,field,'A'.repeat(limit)+'.');
    if(['world','era','peoples.0','communities.0.people'].includes(field)) {
      const saved=(await groundWorld(input('EN'),async()=>society('EN'))).setting;
      replaceText(saved,field.replace(/^communities\.(\d+)\.people$/u,'peoples.$1'),'A'.repeat(limit)+'.');
      assert.equal(checkedSetting(saved,{locale:'EN'}),saved,'ordinary field read limits remain wider');
    }
    await assert.rejects(groundWorld({...input('EN'),pairCommunities:paired},async()=>draft),error=>{
      assert.deepEqual(settingRepair(error,paired),{field,reason:'TEXT',constraint:'MAX_LENGTH',actualLength:limit+1,maxLength:limit});
      return true;
    });
    const prefix=field==='communities.0.example'?'History: ':'';
    replaceText(draft.setting,field,prefix+'A'.repeat(limit-1-prefix.length)+'.');
    await groundWorld({...input('EN'),pairCommunities:paired},async()=>draft);
  }
});

for(const locale of ['RU','EN'])test(locale+' training suggestions use the same skills and meanings as the world book',async()=>{
  const {backgroundSkills,skillUses}=await import('../../../pilot-v2/mobile-shell/src/browser/campaign-skill-contract.mjs');
  const {words,skills}=await import('../../../pilot-v2/mobile-shell/src/browser/campaign-words.mjs');
  await groundWorld(input(locale),async(prompt,data)=>{
    assert.ok(data.skillUses);
    assert.deepEqual(Object.keys(skillUses).sort(),[...skills].sort());
    const selected=[...new Set(Object.values(backgroundSkills).flat())];
    assert.deepEqual(Object.keys(data.skillUses).sort(),selected.map(k=>words[locale][k]).sort());
    for(const k of selected)assert.equal(data.skillUses[words[locale][k]],skillUses[k][locale==='RU'?0:1]);
    assert.match(prompt,/skillUses/);
    assert.match(data.skillUses[words[locale].ARCANA],locale==='RU'?/Вспоминать/:/Recall/);
    assert.ok(!Object.hasOwn(data.skillUses,words[locale].PERCEPTION));
    return society(locale);
  });
});

for(const locale of ['RU','EN'])test(locale+' new paired examples bind a labelled attempt to training, not the other way round',async()=>{
  const {backgroundSkills}=await import('../../../pilot-v2/mobile-shell/src/browser/campaign-skill-contract.mjs');
  const {words}=await import('../../../pilot-v2/mobile-shell/src/browser/campaign-words.mjs');
  const action=locale==='RU'?'попробовать действие.':'try an action.';
  for(const [background,allowed] of Object.entries(backgroundSkills)) {
    for(const id of allowed) {
      const draft=society(locale),row=draft.setting.communities[0];
      row.background=background;
      row.example=words[locale][id]+': '+action;
      const {setting}=await groundWorld(input(locale),async(_prompt,_data,schema)=>{
        const pattern=new RegExp(schema.properties.setting.properties.communities.items.properties.example.pattern,'u');
        assert.match(row.example,pattern);
        assert.doesNotMatch(action,pattern);
        return draft;
      });
      assert.equal(setting.origins[0].background,background);
      assert.equal(setting.origins[0].example,row.example);
      setting.origins[0].example=action;
      assert.equal(checkedSetting(setting,{locale}),setting);
    }
    const other=Object.values(backgroundSkills).flat().find(k=>!allowed.includes(k));
    for(const text of [action,words[locale][other]+': '+action,words[locale][allowed[0]]+': 12.']) {
      const draft=society(locale);Object.assign(draft.setting.communities[0],{background,example:text});
      await assert.rejects(groundWorld(input(locale),async()=>draft),e=>
        settingRepair(e,true)?.reason==='TRAINING'&&settingRepair(e,true).field==='communities.0.example');
    }
  }
});
test('a wrong example is regenerated once without echoing it or changing a saved world',async()=>{
  const {drive,calls,events}=harness(n=>{
    const draft=society();if(n===1)draft.setting.communities[0].example='Stealth: '+secret+'.';return draft;
  });
  await drive(true);assert.equal(calls.length,2);
  assert.deepEqual(calls[1].repair,{field:'communities.0.example',reason:'TRAINING'});
  assert.equal(events[0].reason,'TRAINING');assert.ok(!JSON.stringify(calls[1]).includes(secret));
});


for(const recover of [true,false])test('paired repeated identity duplicate '+(recover?'recovers on':'exhausts exactly')+' third generation',async()=>{
  const {drive,calls,events,prompts}=harness(attempt=>{
    const draft=society();
    if(attempt<3 || !recover)draft.setting.communities[1].people=draft.setting.communities[0].people;
    return draft;
  });
  await drive(recover);
  assert.equal(calls.length,3);
  assert.deepEqual(calls[2].repair,{field:'communities.1.people',reason:'DUPLICATE'});
  assert.notEqual(prompts[1],prompts[2]);
  assert.match(prompts[2],/habitats only where the premise and sources support/);
  assert.match(prompts[2],/do not remove communities, invent artificial names/);
  assert.doesNotMatch(prompts[2],/Use fewer communities/);
  for(const request of calls.slice(1)) {
    assert.equal(request.premise,calls[0].premise);
    assert.equal(request.mode,calls[0].mode);
    assert.deepEqual(request.creativeVariation,calls[0].creativeVariation);
    assert.deepEqual(request.readings,calls[0].readings);
    assert.ok(!JSON.stringify(request).includes('Strait resident'));
  }
  assert.deepEqual(events.map(e=>[e.outcome,e.attempt]),[
    ['REJECTED',1],['RETRY',2],['REJECTED',2],['RETRY',3],[recover?'RECOVERED':'FAILED',3]]);
});

for(const duplicateFirst of [true,false])test('different validation errors retain two generations '+duplicateFirst,async()=>{
  const {drive,calls,events}=harness(attempt=>{
    const draft=society();
    if((attempt===1)===duplicateFirst)draft.setting.communities[1].people=draft.setting.communities[0].people;
    else draft.setting.world=' ';
    return draft;
  });
  await drive();assert.equal(calls.length,2);assert.equal(events.at(-1).outcome,'FAILED');
  assert.equal(events.at(-1).attempt,2);
});

test('unpaired duplicate identities retain two generations',async()=>{
  const {drive,calls}=harness(()=>{
    const {communities,...setting}=society().setting;
    return {sources:[],setting:{...setting,peoples:[communities[0].people,communities[0].people],
      origins:communities.map(({people,...origin})=>origin)}};
  },false);
  await drive();assert.equal(calls.length,2);
});

test('only two trusted paired community identity rejections qualify',async()=>{
  let duplicate,other;
  const bad=society();bad.setting.communities[1].people=bad.setting.communities[0].people;
  await assert.rejects(groundWorld(input(),async()=>bad),error=>{duplicate=error;return true;});
  const invalid=society();invalid.setting.principles.push(invalid.setting.principles[0]);
  await assert.rejects(groundWorld(input(),async()=>invalid),error=>{other=error;return true;});
  assert.equal(repeatedCommunityIdentity(duplicate,duplicate,true),true);
  for(const [first,second,paired] of [[duplicate,duplicate,false],[other,duplicate,true],[duplicate,other,true],
    [Object.assign(Error('INVALID_SETTING'),{field:'communities.1.people',reason:'DUPLICATE'}),duplicate,true]])
    assert.equal(repeatedCommunityIdentity(first,second,paired),false);
});

test('attempt three is logged only for Architect SOCIETY',()=>{
  const previous=console.error,lines=[];console.error=line=>lines.push(line);
  try {
    for(const [component,stage] of [['ARCHITECT','SOCIETY'],['ARCHITECT','PROPOSAL'],['CAMPAIGN','PROCESS']])
      operatorLog('WARN',component,stage,'INVALID_DATA','RETRY',undefined,3);
  } finally {console.error=previous;}
  const rows=lines.map(line=>JSON.parse(line.slice(line.indexOf('{'))));
  assert.equal(rows[0].attempt,3);assert.equal(rows[1].attempt,undefined);assert.equal(rows[2].attempt,undefined);
});
