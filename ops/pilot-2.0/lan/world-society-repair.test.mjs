import {test} from 'node:test';
import assert from 'node:assert/strict';
import {groundWorld} from './world-setting.mjs';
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
      example:ru?'История поможет сравнить летописи.':'Try History when comparing records.',background:'SAGE'}))}};
}
for(const locale of ['RU','EN']) {
  test(locale+' the production setting request describes one representation and produces matching training',async()=>{
    const draft=society(locale);
    const {setting}=await groundWorld(input(locale),async(prompt,data,schema)=>{
      assert.match(prompt,/single communities list/i);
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
function harness(respond) {
  const calls=[],events=[];
  const run=createArchitect({classes:['BARD'],includeSpecies:true,vocabulary:()=>({}),classGuide:()=>({
    identity:'A performer who inspires companions.',play:'Perform and help.',terms:[]}),
    env:{AETHERION_WORLD_SOURCES:'off',AETHERION_AI_PORT:'8080'},
    fetcher:async(_url,init)=>{
      const payload=JSON.parse(init.body);
      calls.push(JSON.parse(payload.messages[1].content));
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
  return {drive,calls,events};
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
