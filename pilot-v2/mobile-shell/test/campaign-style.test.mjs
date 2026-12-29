import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor,validateCampaignView,validateRecovery} from '../src/browser/campaign-client.mjs';
import {sheetInput} from '../src/browser/campaign-sheet.mjs';
import {growthInput,growthDecision} from '../src/browser/campaign-growth.mjs';
import {fightingStyles} from '../src/browser/campaign-style-contract.mjs';
import {classes,words} from '../src/browser/campaign-words.mjs';
import {styleWords} from '../src/browser/campaign-style-words.mjs';
import {fightingStyleFeedback,projectedStyleEquipment} from '../src/browser/campaign-style-feedback.mjs';
const operation='a'.repeat(32),gameId='b'.repeat(32);
const base=(basis='FIGHTER')=>({phase:'PLAY',revision:4,seat:'p1',company:{starter:'p1',premise:'World',heroes:[
  {seat:'p1',character:'One',basis},{seat:'p2',character:'Two',basis:'FIGHTER'}]},
  world:{place:'Place',person:'Keeper',need:'Need',opening:'Opening',central:'Central',side:'Side'},recent:[],decisions:{}});
const sheet=()=>({strength:15,dexterity:14,constitution:13,intelligence:12,wisdom:10,charisma:8,
  classSkills:['ATHLETICS','PERCEPTION'],expertise:[],background:'SOLDIER',armor:'CHAIN_MAIL',shield:false,defense:'STANDARD',order:'NONE'});
const growth=(mode='CHOOSE')=>({level:mode==='EARNED'?2:1,mode,die:10,modifier:1,fixedGain:7,
  evidence:['CHOOSE','EARNED'].includes(mode)?'The bridge is open.':null,face:null,gain:mode==='EARNED'?7:null});
const view=(basis='FIGHTER',mode='CHOOSE')=>({...base(basis),sheet:sheet(),growth:growth(mode)});
const recover=(verb,input)=>({operation,expected:4,seat:'p1',verb,input,gameId});
test('SHEET explicitly carries either closed style id only for the active new Fighter',()=>{
  for(const style of fightingStyles) {
    const input=sheetInput({...sheet(),fightingStyle:style});
    assert.equal(input.fightingStyle,style);
    const command=commandFor(base(),'SHEET',input,null,operation,gameId);
    assert.deepEqual(command,recover('SHEET',input));assert.deepEqual(validateRecovery(command),command);
    for(const basis of classes.filter(id=>id!=='FIGHTER'))
      assert.throws(()=>commandFor(base(basis),'SHEET',input,null,operation),/INVALID_COMMAND/);
    for(const current of [view(),{...base(),phase:'DRAFT'},{phase:'HANDOFF',revision:4,seat:'p1'}])
      assert.throws(()=>commandFor(current,'SHEET',input,null,operation),/INVALID_COMMAND/);
  }
});
test('absence preserves old commands and sheet bytes; the UI empty choice is omitted',()=>{
  const legacy=sheet(),bytes=JSON.stringify(legacy),input=sheetInput(legacy);
  assert.equal(Object.hasOwn(input,'fightingStyle'),false);
  assert.equal(JSON.stringify(legacy),bytes);
  assert.deepEqual(sheetInput({...legacy,fightingStyle:''}),input);
  for(const basis of classes)assert.equal(validateRecovery(commandFor(base(basis),'SHEET',input,null,operation)).input.fightingStyle,undefined);
  const old=view();const before=JSON.stringify(old);assert.equal(validateCampaignView(old),old);assert.equal(JSON.stringify(old),before);
});
test('styles cannot arrive through CREATE, EDIT, REVIEW, another verb or malformed optional fields',()=>{
  for(const value of [null,'',0,1,true,{},[],['DEFENSE'],'defense','ARCHERY']) {
    assert.throws(()=>commandFor(base(),'SHEET',{fightingStyle:value},null,operation),/INVALID_COMMAND/);
    assert.throws(()=>validateRecovery(recover('SHEET',{fightingStyle:value})),/INVALID_RECOVERY/);
    if(value!=='')assert.throws(()=>sheetInput({...sheet(),fightingStyle:value}),/INVALID_FIGHTING_STYLE/);
  }
  for(const verb of ['CREATE','EDIT','CONTINUE','REACT','FINALE','SPEAK'])
    assert.throws(()=>validateRecovery(recover(verb,{fightingStyle:'DEFENSE'})),/INVALID_RECOVERY/);
  for(const verb of ['CREATE','EDIT']) {
    const input={heroes:[{seat:'p1',character:'Hero',basis:'FIGHTER',fightingStyle:'DEFENSE'}]};
    assert.throws(()=>commandFor(null,verb,input,'p1',operation),/INVALID_COMMAND/);
    assert.throws(()=>validateRecovery(recover(verb,input)),/INVALID_RECOVERY/);
    const ordinary={heroes:input.heroes.map(({fightingStyle,...hero})=>hero)};
    assert.equal(Object.hasOwn(commandFor(null,verb,ordinary,'p1',operation).input.heroes[0],'fightingStyle'),false);
  }
});
test('FIXED and ROLL allow active Fighter Paladin Ranger explicit style selection only at level-one CHOOSE',()=>{
  for(const decision of ['FIXED','ROLL'])for(const fightingStyle of fightingStyles) {
    const input={decision,fightingStyle};assert.equal(growthInput(input),true);
    for(const basis of classes) {
      const ready=view(basis),allowed=['FIGHTER','PALADIN','RANGER'].includes(basis);
      assert.equal(growthDecision(ready,'GROWTH',input),allowed);
      if(allowed)assert.deepEqual(validateRecovery(commandFor(ready,'GROWTH',input,null,operation,gameId)),recover('GROWTH',input));
      else assert.throws(()=>commandFor(ready,'GROWTH',input,null,operation),/INVALID_COMMAND/);
    }
    for(const mode of ['REVIEW','WAIT','EARNED','LOCKED'])assert.equal(growthDecision(view('FIGHTER',mode),'GROWTH',input),false);
    assert.equal(growthDecision({...view(),growth:{...growth(),level:2}},'GROWTH',input),false);
    for(const patch of [{activity:{kind:'SHORT'}},{battle:{ended:false}},{pending:{}},{plan:{}},{pack:{offer:{}}}])
      assert.equal(growthDecision({...view(),...patch},'GROWTH',input),false);
  }
  for(const input of [{decision:'REVIEW',fightingStyle:'DEFENSE'},{decision:'ROLL',fightingStyle:null},
    {decision:'FIXED',fightingStyle:''},{decision:'FIXED',fightingStyle:'DEFENSE',gain:7},
    {decision:'EXPERTISE',skills:['HISTORY','INSIGHT'],fightingStyle:'DEFENSE'}]) {
    assert.equal(growthInput(input),false);assert.throws(()=>validateRecovery(recover('GROWTH',input)),/INVALID_RECOVERY/);
  }
});
test('effective sheet style accepts active class and level without requiring growth in battle; it never leaks to another seat or root',()=>{
  for(const basis of ['FIGHTER','PALADIN','RANGER'])for(const fightingStyle of fightingStyles) {
    const ready=view(basis,'EARNED');ready.sheet.fightingStyle=fightingStyle;assert.equal(validateCampaignView(ready),ready);
    delete ready.growth;assert.equal(validateCampaignView(ready),ready);
    if(basis!=='FIGHTER')assert.throws(()=>validateCampaignView({...ready,growth:growth('WAIT')}),/INVALID_RESPONSE/);
  }
  for(const fightingStyle of [null,'',0,true,[],{},'ARCHERY'])
    assert.throws(()=>validateCampaignView({...view(),sheet:{...sheet(),fightingStyle}}),/INVALID_RESPONSE/);
  for(const basis of classes.filter(id=>!['FIGHTER','PALADIN','RANGER'].includes(id)))
    assert.throws(()=>validateCampaignView({...view(basis,'EARNED'),sheet:{...sheet(),fightingStyle:'DEFENSE'}}),/INVALID_RESPONSE/);
  const leaked=view();leaked.company.heroes[1].fightingStyle='DEFENSE';
  for(const invalid of [leaked,{...view(),fightingStyle:'DEFENSE'},
    {...view(),growth:{...growth(),fightingStyle:'DEFENSE'}},
    {phase:'HANDOFF',revision:4,seat:'p2',sheet:{fightingStyle:'DEFENSE'}},
    {...base(),phase:'DRAFT',sheet:{fightingStyle:'DEFENSE'}}])assert.throws(()=>validateCampaignView(invalid),/INVALID_RESPONSE/);
  assert.deepEqual(validateCampaignView({phase:'HANDOFF',revision:5,seat:'p2'}),{phase:'HANDOFF',revision:5,seat:'p2'});
});
test('pending styles expire when the active class mode or sheet changes; no network call admits a foreign choice',async()=>{
  let calls=0;const client=new CampaignClient({fetcher:async()=>{calls++;throw Error('unexpected');}});client.loaded=true;client.gameId=gameId;
  const pending=recover('GROWTH',{decision:'ROLL',fightingStyle:'GREAT_WEAPON_FIGHTING'});
  for(const current of [view('WIZARD'),view('FIGHTER','EARNED'),{phase:'HANDOFF',revision:4,seat:'p2'}]) {
    client.pending=pending;assert.equal(client.isPendingStale(current),true);
  }
  client.pending=recover('SHEET',{...sheet(),fightingStyle:'DEFENSE'});assert.equal(client.isPendingStale(view()),true);
  client.pending=null;client.view=base('PALADIN');assert.equal(await client.command('SHEET',{...sheet(),fightingStyle:'DEFENSE'}),false);
  client.view=view('WIZARD');assert.equal(await client.command('GROWTH',pending.input),false);assert.equal(calls,0);
});
test('lost style-growth response retries the exact decision style game revision and operation',async()=>{
  const sent=[],stored=new Map(),storage={getItem:key=>stored.get(key),setItem:(key,value)=>stored.set(key,value)};
  const first=new CampaignClient({storage,fetcher:async(_,request)=>{sent.push(JSON.parse(request.body));throw Error('lost');}});
  first.loaded=true;first.view=view();first.gameId=gameId;
  const input={decision:'ROLL',fightingStyle:'GREAT_WEAPON_FIGHTING'};
  assert.equal(await first.command('GROWTH',input),false);assert.deepEqual(sent[0].input,input);
  const replay=[],restored=new CampaignClient({storage,fetcher:async(_,request)=>{
    const body=JSON.parse(request.body);replay.push(body);const next=view('FIGHTER',body.operation?'EARNED':'CHOOSE');
    if(body.operation) {next.revision=5;next.sheet.fightingStyle=input.fightingStyle;}
    return {ok:true,status:200,json:async()=>({status:200,gameId,view:next})};
  }});
  assert.equal(await restored.retry(),true);assert.deepEqual(replay,[{},sent[0]]);
  assert.equal(restored.pending,null);assert.equal(restored.view.sheet.fightingStyle,input.fightingStyle);
});
test('style explanations have matching RU EN keys and cover shield-only armor grip critical dice and explicit replacement',()=>{
  assert.deepEqual(Object.keys(styleWords.RU).sort(),Object.keys(styleWords.EN).sort());
  for(const locale of ['RU','EN'])for(const [key,text] of Object.entries(styleWords[locale])) {
    assert.equal(words[locale][key],text);assert.ok(text.trim());
    assert.ok(locale==='RU'?!/[A-Za-z]/.test(text):!/[А-Яа-яЁё]/.test(text));
  }
  assert.match(words.RU.fightingStyleDEFENSEHelp,/Один щит/);assert.match(words.EN.fightingStyleDEFENSEHelp,/shield alone/);
  assert.match(words.RU.fightingStyleGREAT_WEAPON_FIGHTINGHelp,/1 или 2.*3.*критического.*каждому/);
  assert.match(words.EN.fightingStyleGREAT_WEAPON_FIGHTINGHelp,/1 or 2.*3.*Critical Hit.*every/);
  for(const locale of ['RU','EN'])assert.doesNotMatch(Object.values(styleWords[locale]).join(' '),/В пилоте|соглашаетесь|Движок|In this pilot|agreeing|engine/);
});
test('equipment feedback uses projected versatile facts, never local weapon names or guessed compatibility',()=>{
  const equipment={armor:'CHAIN_MAIL',shield:false,weapon:'weapon:dagger'};
  assert.equal(fightingStyleFeedback('DEFENSE',equipment),'fightingStyleArmor');
  assert.equal(fightingStyleFeedback('DEFENSE',{...equipment,armor:null,shield:true}),'fightingStyleShieldOnly');
  assert.equal(fightingStyleFeedback('DEFENSE',{...equipment,armor:null}),'fightingStyleNoArmor');
  assert.equal(fightingStyleFeedback(null,equipment),'fightingStyleAbsent');
  const style='GREAT_WEAPON_FIGHTING';
  assert.equal(fightingStyleFeedback(style,{...equipment,shield:true}),'fightingStyleShieldHand');
  assert.equal(fightingStyleFeedback(style,{...equipment,weapon:''}),'fightingStyleNoWeapon');
  for(const weapon of ['weapon:dagger','weapon:longsword']) {
    const current={...equipment,weapon};
    assert.equal(fightingStyleFeedback(style,current,[{id:weapon,finesse:false}]),'fightingStyleUnknownWeapon');
    assert.equal(fightingStyleFeedback(style,current,[{id:weapon,finesse:false,versatile:true}]),'fightingStyleTwoHands');
    assert.equal(fightingStyleFeedback(style,current,[{id:weapon,finesse:false,versatile:false}]),'fightingStyleOtherWeapon');
  }
  assert.equal(projectedStyleEquipment({sheet:{...equipment},equippedWeapon:null}).weapon,'');
  assert.equal(projectedStyleEquipment({sheet:{...equipment},equippedWeapon:{id:'weapon:longsword'}}).weapon,'weapon:longsword');
});
test('optional versatile projection accepts both booleans and legacy absence but rejects invented values',()=>{
  for(const option of [{id:'weapon:dagger',finesse:true},{id:'weapon:dagger',finesse:true,versatile:true},
    {id:'weapon:dagger',finesse:true,versatile:false}]) {
    const current={...base(),weaponOptions:[option]};assert.equal(validateCampaignView(current),current);
    assert.deepEqual(current.weaponOptions[0],option);
  }
  for(const versatile of [null,undefined,'true','false',0,1,[],{}])
    assert.throws(()=>validateCampaignView({...base(),weaponOptions:[{id:'weapon:dagger',finesse:true,versatile}]}),/INVALID_RESPONSE/);
});
