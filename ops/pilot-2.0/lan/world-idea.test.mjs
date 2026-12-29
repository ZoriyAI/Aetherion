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

test('near repeats and duplicate openers trigger regeneration',async()=>{
  for(const near of [{...en,change:en.change.replace('spring','river')},{...other,opening:en.opening}]) {
    const suggest=generator();await suggest(request(),async()=>en,signal());
    let calls=0;
    const result=await suggest(request(),async(_prompt,input)=>{
      calls++;if(calls===1)return near;
      assert.match(input.revision,/repeats a recent/);return other;
    },signal());
    assert.equal(calls,2);assert.equal(result.premise,Object.values(other).join(' '));
  }
});

test('bounded retries never return the same proposal again',async()=>{
  const suggest=generator();await suggest(request(),async()=>en,signal());
  let calls=0;
  await assert.rejects(suggest(request(),async()=>{calls++;return en;},signal()),status(503));
  assert.equal(calls,3);
});

test('changed salt-flat names do not hide a repeated place prefix',async()=>{
  const suggest=generator();
  const first={...en,place:'On the salt flats of Marenne, families stack brine towers into spirals.'};
  const repeat={...other,place:'On the salt flats of the Meridian Basin, caravans camp beside shallow pools.'};
  await suggest(request(),async()=>first,signal());
  let calls=0;
  await suggest(request(),async(_prompt,input)=>{
    calls++;if(calls===1)return repeat;
    assert.match(input.revision,/first words/);assert.match(input.revision,/changing names is insufficient/);
    return other;
  },signal());
  assert.equal(calls,2);
});

test('inflected Russian names and seed words do not hide the same flooded-city introduction',async()=>{
  const suggest=generator(),premise='Мы вдвоём в городе, где музыку выращивают под водой. Никаких войн.';
  const first={...ru,place:'В затопленном городе Меловь жители прививают резонансные водоросли к старым домам.'};
  const repeat={place:'В затопленном городе Мелови резчики прививают поющие кораллы к высокой башне.',
    change:'Старый полип запел незнакомую мелодию, и садовники хотят сохранить его голос.',
    opening:'Лампа освещает кольцо пузырей возле мокрой лестницы.'};
  const fresh={place:'Под прозрачным куполом мастерицы собирают звучащий жемчуг в мягкие рукавицы.',
    change:'Одна раковина выпускает золотую пыль, которую пекари просят отдать для праздника.',
    opening:'На ладонь ребёнка падает мерцающая бусина.'};
  await suggest(request(premise,'RU'),async()=>first,signal());
  let calls=0;
  const result=await suggest(request(premise,'RU'),async(_prompt,input)=>{
    calls++;if(calls===1)return repeat;
    assert.match(input.revision,/spatial focus/);return fresh;
  },signal());
  assert.equal(calls,2);assert.ok(result.premise.startsWith(premise+' '));
});

test('spatial focus varies independently and is subordinate to player wishes',async()=>{
  const suggest=generator(),focus=[];
  for(let i=0;i<3;i++) {
    await assert.rejects(suggest(request('Only underground gardens.'),async(prompt,input)=>{
      assert.match(prompt,/lenses only when compatible/);assert.match(prompt,/Player idea has priority/);
      assert.equal(input.angles.length,5);focus.push(input.angles.at(-1));return {};
    },signal()),status(503));
  }
  assert.equal(new Set(focus).size,9);
  assert.match(focus.join(' '),/inland.*sky.*underground.*forests.*ice.*mobile.*palaces/u);
});

test('seed vocabulary does not reject different situations in the same requested world',async()=>{
  const suggest=generator(),premise='Glass workers and gardeners share warm mineral water around a crater.';
  await suggest(request(premise),async()=>en,signal());
  const next={place:'Glass workers and gardeners gather warm mineral water for floating reed nurseries.',
    change:'A migrating flock eats the seedlings before their roots reach the mud.',
    opening:'On a ladder, a child unfolds a paper bird with silver wings.'};
  let calls=0;const result=await suggest(request(premise),async()=>{calls++;return next;},signal());
  assert.equal(calls,1);assert.ok(result.premise.endsWith(next.opening));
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

test('overlapping requests cannot publish the same proposal',async()=>{
  const suggest=generator();
  const results=await Promise.allSettled([suggest(request(),async()=>en,signal()),suggest(request(),async()=>en,signal())]);
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(results.find(x=>x.status==='rejected').reason.status,503);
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
