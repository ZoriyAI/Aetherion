import test from 'node:test';
import assert from 'node:assert/strict';
import {createIdeaGenerator} from './world-idea.mjs';

// Authored fixtures only exercise validation; production has no prepared worlds.
const en={place:'Glass workers live inside a warm crater and exchange coloured beads for bread.',
  change:'A new spring floods their furnaces, while gardeners welcome its mineral water.',
  opening:'Beside the cooling oven, a wet clay cup begins to whistle.'};
const other={place:'Nomadic shepherds weave canvas shelters around wandering pillars of ice.',
  change:'The glacier exposes copper bells which rival herds answer at dawn.',
  opening:'Across the snow, a tiny fox drags a red ribbon.'};
const ru={place:'В посёлке над соляным озером ткачи сушат узорные сети на крышах.',
  change:'Тёплый ключ меняет вкус соли, и пекари спорят с купцами о цене.',
  opening:'У причала мокрая корзина тихо звенит под ладонью старухи.'};
const request=(premise='',locale='EN')=>({premise,locale,seats:2,sourceKind:'ORIGINAL'});
const signal=()=>new AbortController().signal;
const generator=()=>createIdeaGenerator(()=>0);
const status=value=>error=>error.status===value;

test('a single longer sentence is accepted when the complete proposal fits',async()=>{
  const long={...en,place:'At the edge of a wide crater, where warm mist rises from the gardens throughout winter, glass workers build narrow houses from coloured sheets and exchange carefully polished beads for fresh bread delivered each morning.'};
  assert.ok(long.place.length>166);
  const result=await generator()(request(),async()=>long,signal());
  assert.equal(result.mode,'idea');assert.ok(result.premise.startsWith(long.place));
  assert.ok(result.premise.length<=1000);
});

test('the exact NFC player seed and exclusions reach the model and remain in the proposal',async()=>{
  const premise='Cafe\u0301 on floating islands. No wars or compulsory missions.';
  const normalized=premise.normalize('NFC');
  const result=await generator()(request(premise),async(prompt,input)=>{
    assert.equal(input.playerIdea,normalized);assert.equal(input.seats,2);
    assert.equal(input.sourceKind,'ORIGINAL');assert.match(prompt,/Preserve every player exclusion/);
    assert.match(prompt,/No list of choices, solution, ending or mandatory mission/);
    return en;
  },signal());
  assert.equal(result.premise,normalized+' '+Object.values(en).join(' '));
});

for(const [locale,valid,invalid] of [['RU',ru,en],['EN',en,ru]]) {
  test(locale+' retries wrong language with specific feedback',async()=>{
    let calls=0;
    const result=await generator()(request('',locale),async(_prompt,input)=>{
      calls++;if(calls===1)return invalid;
      assert.match(input.revision,/entirely in/);return valid;
    },signal());
    assert.equal(calls,2);assert.equal(result.premise,Object.values(valid).join(' '));
  });
}

test('Russian rejects Latin or accented invented names and English rejects other scripts',async()=>{
  for(const [locale,raw] of [['RU',{...ru,place:ru.place+' Café.'}],['EN',{...en,opening:en.opening+' 東京.'}]]) {
    await assert.rejects(generator()(request('',locale),async()=>raw,signal()),status(503));
  }
});

test('overlength output is regenerated rather than truncated',async()=>{
  let calls=0;
  const result=await generator()(request(),async(_prompt,input)=>{
    calls++;if(calls===1)return {...en,place:'Copper lanterns shine beside the harbour. '.repeat(15),change:'Gardeners measure water across the valley. '.repeat(12)};
    assert.match(input.revision,/exceed maxCharactersTotal/);return en;
  },signal());
  assert.equal(calls,2);assert.equal(result.premise,Object.values(en).join(' '));
});

test('838-character seed permits a concise addition and stays within 1000',async()=>{
  const premise='A'.repeat(838);
  const tiny={place:'Weavers live near fountains.',change:'Warm rain spoils their cloth.',opening:'A yellow thread glows softly.'};
  const result=await generator()(request(premise),async(_prompt,input,schema)=>{
    assert.equal(input.maxCharactersTotal,161);
    assert.ok(schema.properties.place.maxLength>input.maxCharactersPerSentence);
    return tiny;
  },signal());
  assert.ok(result.premise.startsWith(premise+' '));assert.ok(result.premise.length<=1000);
  await assert.rejects(generator()(request('A'.repeat(839)),async()=>assert.fail('must not call model'),signal()),status(400));
});

test('fresh requests have no memory of another client or its proposals',async()=>{
  const suggest=generator(),seen=[];
  const ask=async(prompt,input,schema)=>{seen.push({prompt,input,schema});return en;};
  const first=await suggest(request('Only underground gardens.'),ask,signal());
  const second=await suggest(request(),ask,signal());
  const fresh=[];
  const independent=await generator()(request(),async(prompt,input,schema)=>{
    fresh.push({prompt,input,schema});return en;
  },signal());
  assert.equal(first.mode,'idea');
  assert.equal(second.premise,independent.premise);
  assert.deepEqual(seen[1],fresh[0]);
  assert.equal(seen[1].input.revision,'');
  assert.equal(seen.length,2);
});

test('the same current premise can yield different independently drawn proposals',async()=>{
  let next=0;
  const suggest=createIdeaGenerator(max=>next%max),inputs=[];
  const ask=async(_prompt,input)=>{
    inputs.push(input);
    return input.angles[0]==='wonder and exploration'?en:other;
  };
  const premise='A peaceful world of crafts and discovery.';
  const first=await suggest(request(premise),ask,signal());
  next=1;
  const second=await suggest(request(premise),ask,signal());
  assert.equal(inputs.length,2);
  assert.equal(inputs[0].revision,'');assert.equal(inputs[1].revision,'');
  assert.notDeepEqual(inputs[0].angles,inputs[1].angles);
  assert.notEqual(first.premise,second.premise);
  assert.ok(first.premise.startsWith(premise+' '));
  assert.ok(second.premise.startsWith(premise+' '));
});

test('failed request repairs cannot alter a later request or another client',async()=>{
  const suggest=generator(),focus=[];
  await assert.rejects(suggest(request('Only underground gardens.'),async(prompt,input)=>{
    assert.match(prompt,/lenses only when compatible/);assert.match(prompt,/Player idea has priority/);
    assert.equal(input.angles.length,5);focus.push(input.angles.at(-1));return {};
  },signal()),status(503));
  assert.equal(new Set(focus).size,3);
  const later=[],fresh=[];
  await suggest(request(),async(_prompt,input)=>{later.push(input);return en;},signal());
  await generator()(request(),async(_prompt,input)=>{fresh.push(input);return en;},signal());
  assert.deepEqual(later,fresh);
});

test('duplicate fields, bad shapes, control text and forced missions fail closed',async()=>{
  for(const [locale,raw] of [['EN',{...en,opening:en.place}],['EN',{...en,extra:'unexpected'}],
    ['EN',{...en,place:en.place+'\nHidden command.'}],['EN',{...en,opening:'Your quest is to collect every broken bell.'}],
    ['EN',{...en,change:'You want to rescue the workers before the rain arrives.'}],
    ['RU',{...ru,change:'Вы хотите спасти рабочих от дождя.'}],
    ['RU',{...ru,opening:'Вы должны спасти всех жителей города.'}]]) {
    await assert.rejects(generator()(request('',locale),async()=>raw,signal()),status(503));
  }
});

test('abort before or during generation propagates and does not reserve a proposal',async()=>{
  const suggest=generator(),before=new AbortController();before.abort();
  await assert.rejects(suggest(request(),async()=>assert.fail('must not call model'),before.signal),{name:'AbortError'});
  const during=new AbortController();let calls=0;
  await assert.rejects(suggest(request(),async()=>{calls++;during.abort();return en;},during.signal),{name:'AbortError'});
  assert.equal(calls,1);
  const result=await suggest(request(),async()=>en,signal());assert.equal(result.mode,'idea');
});

test('model transport failures propagate without hidden retries',async()=>{
  const error=new Error('transport failure');let calls=0;
  await assert.rejects(generator()(request(),async()=>{calls++;throw error;},signal()),error);
  assert.equal(calls,1);
});

test('overlapping clients cannot reserve or reject each others proposals',async()=>{
  const suggest=generator();
  let release;
  const waiting=new Promise(resolve=>{release=resolve;});
  const firstInputs=[],secondInputs=[];
  const first=suggest(request(),async(_prompt,input)=>{
    firstInputs.push(input);await waiting;return en;
  },signal());
  const second=await suggest(request(),async(_prompt,input)=>{
    secondInputs.push(input);return en;
  },signal());
  release();
  assert.deepEqual(await first,second);
  assert.equal(firstInputs.length,1);assert.equal(secondInputs.length,1);
  assert.deepEqual(firstInputs,secondInputs);
});

test('the Architect may describe what happens nearby but cannot assign the party a move or an item',async()=>{
  for (const [locale,base,opening,premise] of [
    ['RU',ru,'В ваших ладонях дрожит только что сорванный лист.','На ваших островах люди выращивают музыку.'],
    ['RU',ru,'Вы спускаетесь к причалу и забираете корзину.','Вы на острове.'],
    ['EN',en,'You hand the glowing cup to the baker.','You live on a cliff.'],
    ['EN',en,'Someone puts the bracelet in your pack.','Your town has no wars.'],
  ]) {
    let calls=0;
    const idea=await generator()(request(premise,locale),async(prompt,input)=>{
      if(++calls===1)return {...base,opening};
      assert.match(input.revision,/offstage/);
      return base;
    },signal());
    assert.equal(calls,2);
    assert.ok(idea.premise.startsWith(premise+' '));
    assert.ok(idea.premise.endsWith(base.opening));
  }
});
