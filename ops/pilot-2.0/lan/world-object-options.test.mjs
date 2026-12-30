import test from 'node:test';
import assert from 'node:assert/strict';
import {checkedObjectOptions,chooseObjectOptions} from './world-object-options.mjs';
import {createArchitect} from './world-architect.mjs';
import {classes} from '../../../pilot-v2/mobile-shell/src/browser/campaign-words.mjs';
const signal=()=>new AbortController().signal;
const pair={locale:'EN',concept:'A river harbour',objects:[{prototype:'BARD',meaning:'Music and learning',options:[
  {name:'Harbour Singer',description:'River songs and training.'},{name:'Reed Piper',description:'Reed music and training.'}]}]};
const roles=()=>Object.fromEntries(classes.map((basis,i)=>[basis,{title:'Keeper '+String.fromCharCode(65+i),path:'Local training',hook:'Learns the craft beside the river.'}]));
const alternatives=()=>Object.fromEntries(classes.map((basis,i)=>[basis,{title:'Warden '+String.fromCharCode(65+i),path:'River practice',hook:'Studies the craft in the harbour.'}]));
const finish=value=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(value)}}]});
const token='3'.repeat(64),request=Buffer.from(JSON.stringify({premise:'Our original river harbour',locale:'EN'}));

test('generic chooser boundary permits only complete independent pair indexes',async()=>{
  for(const result of [{choices:[0]},{choices:[1]},{choices:[null]},null]) {
    assert.deepEqual(await chooseObjectOptions(pair,async()=>result,signal()),result?.choices??null);
  }
  for(const result of [{choices:[2]},{choices:['1']},{choices:[]},{choices:[true]},{choices:[1],name:'Mixed'},{choices:[undefined]},{choices:Array(1)},{}])
    await assert.rejects(chooseObjectOptions(pair,async()=>result,signal()),/INVALID_OBJECT_CHOICES/);
  for(const change of [x=>x.hidden='no',x=>x.objects[0].options[1].effect=12,x=>x.locale='DE',
    x=>x.concept='x'.repeat(801),x=>x.objects[0].meaning='x'.repeat(401),x=>x.objects[0].options[1].name=x.objects[0].options[0].name]) {
    const input=structuredClone(pair);change(input);assert.throws(()=>checkedObjectOptions(input),/INVALID_OBJECT_OPTIONS/);
  }
});

test('generic choice isolation and cancellation preserve source data',async()=>{
  const original=structuredClone(pair);
  await chooseObjectOptions(pair,async input=>{input.objects[0].options[1].name='Forged';return {choices:[1]};},signal());
  assert.deepEqual(pair,original);
  const controller=new AbortController(),reason=new Error('OWNER_CANCEL');
  await assert.rejects(chooseObjectOptions(pair,async()=>{controller.abort(reason);return {choices:[1]};},controller.signal),reason);
});

function architect({choose,alternate=()=>({roles:alternatives()}),classGuide,includeAppearances=false}={}) {
  const events=[];
  const prepare=createArchitect({classes,vocabulary:()=>({}),classGuide,includeAppearances,chooseWorldObjects:choose&& (async(input,signal)=>{
    events.push('choose');assert.equal(input.objects.length,12);assert.deepEqual(input.objects.map(x=>x.prototype),classes);
    assert.deepEqual(Object.keys(input),['locale','concept','objects']);return choose(input,signal);
  }),env:{AETHERION_WORLD_SOURCES:'off'},fetcher:async(url,init)=>{
    assert.equal(new URL(url).hostname,'127.0.0.1');
    const body=JSON.parse(init.body),schema=body.response_format.json_schema.schema;
    if(schema.properties.setting) {
      events.push('setting');return finish({sources:[],setting:{world:'River harbour',era:'Open era',principles:['Reeds support local craft.'],peoples:['Harbour resident'],origins:[{life:'Could study with a teacher.',example:'Might attempt to recall magical lore.',background:'SAGE'}]}});
    }
    if(schema.properties.corrections){events.push('review');return finish({corrections:[]});}
    if(schema.required.length===1 && schema.properties.roles) {
      events.push('alternatives');
      const input=JSON.parse(body.messages[1].content);
      assert.deepEqual(Object.keys(input.roles),classes);assert.equal(input.premise,'Our original river harbour');
      return finish(await alternate(input));
    }
    if(schema.properties.roles){events.push('original');return finish({roles:roles(),names:{}});}
    // Appearance request has no non-class names in this isolated contract fixture.
    events.push('appearance');return finish({});
  }});
  return {prepare,events};
}

test('Architect skips all alternative work without the callback',async()=>{
  const {prepare,events}=architect();const book=await prepare(token,request,signal());
  assert.deepEqual(events,['original']);assert.equal(book.roles[0].title,roles()[classes[0]].title);
});
test('Architect chooses whole role pairs in class order before names are materialized',async()=>{
  const {prepare,events}=architect({choose:async(input)=>{
    assert.equal(input.objects[0].options[1].description,'River practice · Studies the craft in the harbour.');
    return {choices:classes.map((_,i)=>i%3===0?1:i%3===1?0:null)};
  }});
  const book=await prepare(token,request,signal());assert.deepEqual(events,['original','alternatives','choose']);
  book.roles.forEach((role,i)=>{
    assert.deepEqual(role,{basis:classes[i],...(i%3===0?alternatives():roles())[classes[i]]});
    assert.equal(book.worldTerms.names['class'+classes[i]],role.title);
  });
});
for(const failure of ['transport','malformed','duplicate','crossDuplicate','power','forcedCost','mechanicField','mixedScript','partial','guaranteedHitEn','guaranteedHitRu'])test('invalid optional batch preserves the complete original book: '+failure,async()=>{
  let chosen=false;
  const {prepare,events}=architect({choose:async()=>{chosen=true;return {choices:classes.map(()=>1)};},alternate:()=>{
    if(failure==='transport')throw Error('LOCAL_OFFLINE');
    if(failure==='malformed')return {};
    const value={roles:alternatives()},first=value.roles[classes[0]];
    if(failure==='duplicate')value.roles[classes[1]].title=first.title;
    if(failure==='crossDuplicate')first.title=roles()[classes[1]].title;
    if(failure==='power')first.hook='Your training lets you lift three times the weight.';
    if(failure==='forcedCost')first.hook='A patron offers magic in exchange for lifelong obedience.';
    if(failure==='mechanicField')first.hp=999;
    if(failure==='mixedScript')first.title='Warden 山';
    if(failure==='guaranteedHitEn')first.hook='The next strike always hits the enemy.';
    if(failure==='guaranteedHitRu')first.hook='Следующий удар всегда попадает в противника.';
    if(failure==='partial')delete value.roles[classes[11]];
    return value;
  }});
  const book=await prepare(token,request,signal());assert.equal(chosen,false);
  assert.equal(events.filter(x=>x==='alternatives').length,1);assert.deepEqual(book.roles,classes.map(basis=>({basis,...roles()[basis]})));
});
for(const choice of [null,{choices:[1]}, {choices:classes.map(()=>2)},'throw'])test('chooser failure or decline keeps original book '+JSON.stringify(choice),async()=>{
  const {prepare}=architect({choose:async()=>{if(choice==='throw')throw Error('PROVIDER_OFFLINE');return choice;}});
  const book=await prepare(token,request,signal());assert.deepEqual(book.roles,classes.map(basis=>({basis,...roles()[basis]})));
});
test('chooser cancellation propagates original reason and releases Architect capacity',async()=>{
  const controller=new AbortController(),reason=new Error('OWNER_CANCEL');let cancelled=false;
  const {prepare}=architect({choose:async()=>{if(!cancelled){cancelled=true;controller.abort(reason);}return {choices:classes.map(()=>1)};}});
  await assert.rejects(prepare(token,request,controller.signal),reason);
  const book=await prepare(token,request,signal());assert.equal(book.roles[0].title,alternatives()[classes[0]].title);
});

test('role choice precedes final appearance stage with world anchors retained',async()=>{
  const {prepare,events}=architect({classGuide:basis=>({identity:'A trained '+basis.toLowerCase(),play:'A lawful attempt',terms:[]}),includeAppearances:true,
    choose:async input=>{assert.match(input.concept,/River harbour/);assert.match(input.objects[0].meaning,/trained/);return {choices:classes.map(()=>1)};}});
  const stages=[];const book=await prepare(token,request,signal(),progress=>stages.push([progress.stage,events.at(-1)]));
  assert.equal(book.roles[0].path,'River practice');assert.ok(stages.some(([stage,last])=>stage==='APPEARANCES'&&last==='choose'));
});

for(const locale of ['RU','EN'])test(locale+' role alternatives reject guaranteed hit promises through local role admission',async()=>{
  const russian=locale==='RU';
  const original=Object.fromEntries(classes.map((basis,i)=>[basis,{title:russian?'Хранитель '+String.fromCharCode(1040+i):'Keeper '+String.fromCharCode(65+i),
    path:russian?'Местная школа':'Local training',hook:russian?'Учится ремеслу у реки.':'Learns the craft beside the river.'}]));
  const alternate=Object.fromEntries(classes.map((basis,i)=>[basis,{title:russian?'Страж '+String.fromCharCode(1040+i):'Warden '+String.fromCharCode(65+i),
    path:russian?'Речная школа':'River practice',hook:russian?'Изучает ремесло в порту.':'Studies the craft in the harbour.'}]));
  alternate[classes[0]].hook=russian?'Следующий удар всегда попадает в противника.':'The next strike always hits the enemy.';
  let chosen=false;
  const prepare=createArchitect({classes,vocabulary:()=>({}),chooseWorldObjects:async()=>{chosen=true;return {choices:classes.map(()=>1)};},
    env:{AETHERION_WORLD_SOURCES:'off'},fetcher:async(_url,init)=>{
      const schema=JSON.parse(init.body).response_format.json_schema.schema;
      return finish(schema.required.length===1?{roles:alternate}:{roles:original,names:{}});
    }});
  const bytes=Buffer.from(JSON.stringify({premise:russian?'Наш собственный речной город':'Our original river harbour',locale}));
  const book=await prepare(token,bytes,signal());
  assert.equal(chosen,false);assert.equal(book.roles[0].title,original[classes[0]].title);
});
