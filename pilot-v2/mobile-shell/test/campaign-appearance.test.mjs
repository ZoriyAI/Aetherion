import test from 'node:test';
import assert from 'node:assert/strict';
import {actionDescription,actionSpeech,showAction,validAppearances} from '../src/browser/campaign-appearance.mjs';
import {words} from '../src/browser/campaign-words.mjs';

const language={
  RU:{name:'Искра прилива',text:'Рыжая искра шипит в сыром воздухе гавани.',reply:'Огонь коснулся мокрой доски.',development:'Дым потянулся к воде.'},
  EN:{name:'Tide ember',text:'An ember streak hisses through the damp harbour air.',reply:'Fire touched the wet board.',development:'Smoke drifted toward the water.'},
};
function viewFor(locale,key='spell:fire-bolt') {
  const {name,text,reply,development}=language[locale],gm={kind:'SCENE',reply,development};
  return {phase:'PLAY',seat:'p1',revision:8,actionTerm:key,answer:gm,recent:[{gm}],
    company:{worldTerms:{locale,names:{[key]:name},appearances:{[key]:text}}}};
}
function render(view,locale,bookNames=false) {
  const root={children:[]};
  const add=(parent,tag,text='',className='')=>{
    const node={tag,text,className,children:[]};parent.children.push(node);return node;
  };
  showAction(root,{client:{view},state:{locale,bookNames},add,t:key=>{
    assert.ok(Object.hasOwn(words[locale],key),'real dictionary key: '+key);return words[locale][key];
  }});
  return root.children;
}

for(const locale of ['RU','EN']) {
  test(locale+' action presentation and speech use the committed world identity without mutating the view',()=>{
    const view=viewFor(locale),before=structuredClone(view),{name,text}=language[locale];
    assert.equal(validAppearances(view.company.worldTerms),true);
    assert.deepEqual(actionDescription(view,locale),{name,text});
    const [block]=render(view,locale);
    assert.equal(block.className,'action-description');
    assert.deepEqual(block.children.map(node=>[node.tag,node.text]),[['h3',name],['p',text]]);
    assert.equal(actionSpeech(view,locale),name+'. '+text);
    assert.deepEqual(view,before);
  });

  test(locale+' book-name preference changes only the heading and keeps action identity and flavor',()=>{
    for(const key of ['ATHLETICS','spell:cure-wounds','spell:fire-bolt','weapon:longsword','SECOND_WIND']) {
      const view=viewFor(locale,key),before=structuredClone(view),[block]=render(view,locale,true);
      assert.equal(block.children[0].text,words[locale][key==='spell:cure-wounds'?'CURE':key]);
      assert.equal(block.children[1].text,language[locale].text);
      assert.equal(actionSpeech(view,locale),language[locale].name+'. '+language[locale].text);
      assert.deepEqual(view,before);
    }
  });

  test(locale+' resolved checks announce genuine success and failure without raw dice or hidden statistics',()=>{
    for(const success of [true,false]) {
      const view=viewFor(locale,'ATHLETICS');
      view.lastRoll={success,outcome:language[locale].reply,roll:17,total:99,dc:87,dice:[17]};
      view.sheet={secret:'PRIVATE_SHEET'};view.private='PRIVATE_TARGET';
      const expected=locale==='RU'?(success?'Успех. ':'Неудача. '):(success?'Success. ':'Failure. ');
      assert.equal(actionSpeech(view,locale),language[locale].name+'. '+language[locale].text+' '+expected+language[locale].reply+' '+language[locale].development);
      assert.doesNotMatch(actionSpeech(view,locale),/PRIVATE|\b(?:17|99|87)\b/);
    }
  });

  test(locale+' stale or unresolved check scenes cannot become public speech',()=>{
    const current=viewFor(locale,'ATHLETICS');
    current.lastRoll={success:false,outcome:language[locale].reply};
    const invalid=[
      {...current,recent:[]},
      {...current,answer:{...current.answer,kind:'RULE'}},
      {...current,answer:{...current.answer,reply:'STALE_REPLY'}},
      {...current,answer:{...current.answer,development:'STALE_DEVELOPMENT'}},
      {...current,lastRoll:{...current.lastRoll,outcome:'OLDER_OUTCOME'}},
      {...current,recent:[{gm:{...current.answer,kind:'RULE'}}]},
    ];
    for(const view of invalid)assert.equal(actionSpeech(view,locale),'');
  });

  test(locale+' combat speech retains public results and preserves damage independently of miss and save outcomes',()=>{
    const prefix=language[locale].name+'. '+language[locale].text;
    const cases=[
      ['spell:fire-bolt',{hit:true,damage:7},locale==='RU'?' Урон — 7.':' Damage — 7.'],
      ['weapon:longsword',{hit:false,damage:7},locale==='RU'?' Промах. Урон — 7.':' A miss. Damage — 7.'],
      ['spell:sacred-flame',{spellSave:{success:true},potentCantrip:true,damage:7},locale==='RU'?' Цель прошла спасбросок. «Мощный заговор» наносит половину урона без дополнительных эффектов. Итоговый урон — 7.':' The target made the save. Potent Cantrip deals half damage with no additional effects. Final damage — 7.'],
      ['spell:healing-word',{healed:4},locale==='RU'?' Восстановлено хитов — 4.':' Hit points restored — 4.'],
      ['spell:cure-wounds',{healed:0},locale==='RU'?' Восстановлено хитов — 0.':' Hit points restored — 0.'],
      ['spell:fire-bolt',{damage:null},''],
      ['spell:fire-bolt',{damage:0},''],
      ['spell:fire-bolt',{damage:1.5},''],
    ];
    for(const [key,battle,suffix] of cases) {
      const view={...viewFor(locale,key),battle:{...battle,ac:91,dice:[19],private:'PRIVATE_DEFENSE'}};
      assert.equal(actionSpeech(view,locale),prefix+suffix);
    }
  });

  test(locale+' HANDOFF and other non-play views cannot display or speak retained action prose',()=>{
    for(const extra of [{phase:'HANDOFF'},{phase:'DRAFT'},{phase:'REJECTED'},{finale:{stage:'CLOSED'}}]) {
      const view={...viewFor(locale),...extra};
      assert.equal(actionDescription(view,locale),null);
      assert.equal(actionSpeech(view,locale),'');assert.deepEqual(render(view,locale),[]);
    }
  });
}

test('the action comes only from a valid public term in the current locale, never from a selected command',()=>{
  const view=viewFor('EN'),terms=view.company.worldTerms;
  const invalid=[
    {...view,actionTerm:undefined,selectedAction:'spell:fire-bolt',words:'cast Tide ember'},
    {...view,actionTerm:'spell:missing'},
    {...view,actionTerm:'classWIZARD',company:{worldTerms:{...terms,names:{classWIZARD:'Mage'},appearances:{classWIZARD:language.EN.text}}}},
    {...view,company:{worldTerms:{...terms,locale:'RU'}}},
    {...view,company:{worldTerms:{...terms,appearances:{}}}},
    {...view,company:{worldTerms:{...terms,names:{'spell:fire-bolt':''}}}},
    {...view,company:{worldTerms:{...terms,appearances:{'spell:fire-bolt':'WRONG_123'}}}},
  ];
  for(const candidate of invalid) {
    assert.equal(actionDescription(candidate,'EN'),null);assert.equal(actionSpeech(candidate,'EN'),'');
    assert.deepEqual(render(candidate,'EN'),[]);
  }
  assert.equal(actionDescription(view,'XX'),null);
  assert.equal(actionDescription(null,'EN'),null);
});

test('appearance validation requires every non-class term exactly once with bounded locale-specific prose',()=>{
  assert.equal(validAppearances({locale:'EN',names:{classWIZARD:'Wizard'}}),true,'legacy saves omit appearances');
  for(const locale of ['RU','EN']) {
    const terms={locale,names:{classWIZARD:'Mage',ATHLETICS:'Force',PERCEPTION:'Sight'},
      appearances:{ATHLETICS:language[locale].text,PERCEPTION:locale==='RU'?'Слушатель поворачивается к скрипу под мостом.':'The listener turns toward a scrape beneath the quay.'}};
    assert.equal(validAppearances(terms),true);
    for(const appearances of [null,[],{},
      {ATHLETICS:terms.appearances.ATHLETICS},
      {...terms.appearances,extra:'An extra line is not requested.'},
      {...terms.appearances,PERCEPTION:terms.appearances.ATHLETICS.toUpperCase()},
      {...terms.appearances,PERCEPTION:'x'.repeat(133)},
      {...terms.appearances,PERCEPTION:' leading space is forbidden.'},
      {...terms.appearances,PERCEPTION:locale==='RU'?language.EN.text:language.RU.text},
    ])assert.equal(validAppearances({...terms,appearances}),false);
  }
});

test('switching UI language still reads a confirmed roll scene without borrowing names from the other locale',()=>{
  for(const locale of ['EN','RU']){
    const view=viewFor(locale,'PERCEPTION'),other=locale==='RU'?'EN':'RU';
    view.lastRoll={outcome:view.answer.reply,success:false};
    assert.equal(actionSpeech(view,other),view.answer.reply+' '+view.answer.development);
    assert.equal(actionSpeech({...view,phase:'HANDOFF'},other),'');
    assert.equal(actionSpeech({...view,lastRoll:{outcome:'OLD'}},other),'');
  }
});

for(const locale of ['RU','EN'])test(locale+' reaction speech reads only its resolved damage including half, automatic failure and zero',()=>{
 const key='spell:hellish-rebuke',prefix=language[locale].name+'. '+language[locale].text;
 for(const [success,automaticFailure,damage,suffix] of [
  [true,false,6,locale==='RU'?' Цель прошла спасбросок. Половина урона огнём — 6.':' The target made the save. Half Fire damage — 6.'],
  [false,false,13,locale==='RU'?' Цель провалила спасбросок. Урон огнём — 13.':' The target failed the save. Fire damage — 13.'],
  [false,true,0,locale==='RU'?' Цель автоматически провалила спасбросок. Урон огнём — 0.':' The target automatically failed the save. Fire damage — 0.'],
 ]){
  const view={...viewFor(locale,key),battle:{hit:false,damage:99,spellSave:{success:true},dc:91,dice:[19],
   rebukeResult:{target:'PRIVATE_ID',dc:87,success,automaticFailure,damage}}};
  const before=structuredClone(view);
  assert.equal(actionSpeech(view,locale),prefix+suffix);
  assert.doesNotMatch(actionSpeech(view,locale),/PRIVATE|\b(?:99|91|87|19)\b/);
  assert.deepEqual(view,before);
  const legacy={...view,company:{worldTerms:{locale,names:{},appearances:{}}}};
  assert.equal(actionSpeech(legacy,locale),words[locale][key]+'.'+suffix);
  for(const patch of [{phase:'HANDOFF'},{phase:'DRAFT'},{finale:{stage:'CLOSED'}}])assert.equal(actionSpeech({...view,...patch},locale),'');
 }
 const base={...viewFor(locale,key),battle:{damage:99,hit:true}};
 for(const rebukeResult of [undefined,null,{success:true,automaticFailure:false,damage:-1},{success:true,automaticFailure:true,damage:7},
  {success:true,automaticFailure:false,damage:1.5},{success:'true',automaticFailure:false,damage:7}]){
  assert.equal(actionSpeech({...base,battle:{...base.battle,rebukeResult}},locale),prefix);
 }
});

for(const locale of ['RU','EN']) test(locale+' Potent Cantrip speech reports miss damage without inventing additional effects',()=>{
  for(const key of ['spell:fire-bolt','spell:ray-of-frost','spell:shocking-grasp','spell:poison-spray']) {
    const view={...viewFor(locale,key),battle:{hit:false,damage:3,potentCantrip:true,spellRiders:[],dice:[1,7]}};
    const before=structuredClone(view),speech=actionSpeech(view,locale);
    assert.ok(speech.endsWith(locale==='RU'?' Промах. «Мощный заговор» наносит половину урона без дополнительных эффектов. Итоговый урон — 3.':' A miss. Potent Cantrip deals half damage with no additional effects. Final damage — 3.'));
    assert.doesNotMatch(speech,/Speed|Opportunity|Скорость|провоцирован|\b7\b/);
    assert.deepEqual(view,before);
  }
});
for(const locale of ['RU','EN']) test(locale+' Evoker advancement explains Potent Cantrip from level 3',()=>{
  const help=words[locale].growthSubclassEVOKERHelp;
  assert.match(help,locale==='RU'?/3-го уровня/:/level 3/);
  assert.match(help,locale==='RU'?/половин/:/half/);
  assert.match(help,locale==='RU'?/промах/:/miss/);
  assert.match(help,locale==='RU'?/успешн.*спасброс/:/successful.*sav/);
  assert.match(help,locale==='RU'?/без.*дополнительн.*эффект/:/no.*additional.*effect/);
  assert.doesNotMatch(help,/not applied|пока не применяются/);
});
