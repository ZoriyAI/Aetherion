import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {CampaignClient,commandFor,validateRecovery,validateCampaignView,campaignRequest} from '../src/browser/campaign-client.mjs';
import {words,classes,skills} from '../src/browser/campaign-words.mjs';
import {sheetInput,classSkillsFor} from '../src/browser/campaign-sheet.mjs';

const operation = '0'.repeat(32);
const company = count => ({starter:'p' + count,premise:'A city above the clouds',heroes:Array.from({length:count},(_,i) =>
  ({seat:'p' + (i + 1),character:'Hero ' + (i + 1),basis:'FIGHTER',skin:null}))});
const world = {place:'City',person:'Keeper',need:'A storm',opening:'An open gate',central:'Help',side:'Explore'};
const draft = (revision = 1,count = 1) => ({phase:'DRAFT',revision,seat:'p' + count,company:company(count),world,canUndo:false});
const response = (view,status = 200) => ({ok:status === 200,status,json:async () => ({status,view})});
const retained = () => {
  const saved = new Map();
  return {getItem:key => saved.get(key) ?? null,setItem:(key,value) => saved.set(key,value)};
};
test('campaign transport uses the actual same-origin POST contract for reads and commands',async () => {
  const calls = [];
  await campaignRequest({},async (...args) => {calls.push(args); return response(null);});
  assert.equal(calls[0][0],'/api/campaign');
  assert.deepEqual(calls[0][1].headers,{'Content-Type':'application/json','X-Preview':'1'});
  assert.equal(calls[0][1].credentials,'same-origin');
  assert.equal(calls[0][1].body,'{}');
  assert.equal(calls[0][1].method,'POST');
  await assert.rejects(campaignRequest({},async () => response(null,503)),/503/);
  await assert.rejects(campaignRequest({},async () => ({ok:true,status:200,json:async () => ({status:201,view:null})})),/INVALID_RESPONSE/);
});

test('any starter for each party size is retained exactly; no predetermined world or hero is supplied',() => {
  for (const count of [1,2,3,4]) {
    const input = company(count);
    const command = commandFor(null,'CREATE',input,input.starter,operation);
    assert.deepEqual(command,{operation,expected:0,seat:'p' + count,verb:'CREATE',input});
    assert.equal(validateCampaignView(draft(1,count)).company.heroes.length,count);
  }
  assert.throws(() => commandFor(null,'SET_RESULT',{},'p1',operation));
});

test('handoff projection refuses retained world, company, history or sheets',() => {
  const handoff = {phase:'HANDOFF',revision:4,seat:'p3'};
  assert.deepEqual(validateCampaignView(handoff),handoff);
  for (const key of ['world','company','recent','sheet','stats','pending','plan','answer']) {
    assert.throws(() => validateCampaignView({...handoff,[key]:null}),/INVALID_RESPONSE/);
  }
});

test('malformed public narration or missing world fields fail before DOM rendering',() => {
  assert.throws(() => validateCampaignView({...draft(),world:{place:'incomplete'}}),/INVALID_RESPONSE/);
  const play = {...draft(),phase:'PLAY',recent:[],decisions:{},answer:{kind:'VICTORY',reply:'fake',development:''}};
  assert.throws(() => validateCampaignView(play),/INVALID_RESPONSE/);
});

test('one client owns versions and prevents commands before resume or during a request',async () => {
  let release;
  const client = new CampaignClient({storage:retained(),fetcher:() => new Promise(resolve => {release = resolve;})});
  assert.equal(await client.command('CREATE',company(1),'p1'),false);
  const read = client.resume();
  assert.equal(await client.resume(),false);
  assert.equal(await client.command('ACCEPT'),false);
  release(response(draft(7)));
  assert.equal(await read,true);
  assert.equal(client.view.revision,7);
});

test('a disconnected operation retries the exact bytes and resumes after a new client instance',async () => {
  const storage = retained();
  const sent = [];
  const client = new CampaignClient({storage,fetcher:async (_,request) => {
    sent.push(request.body);
    if (request.body === '{}') return response(draft(2));
    throw Error('offline');
  }});
  await client.resume();
  assert.equal(await client.command('EDIT',{premise:'A different world'}),false);
  assert.equal(await client.command('ACCEPT'),false);
  const restarted = new CampaignClient({storage,fetcher:async (_,request) => {
    sent.push(request.body);
    return response(draft(request.body === '{}' ? 2 : 3));
  }});
  assert.ok(restarted.pending);
  assert.equal(await restarted.retry(),true);
  assert.equal(sent[2],'{}','restored retry first verifies the current game');
  assert.equal(sent[1],sent[3]);
  assert.equal(restarted.view.revision,3);
  assert.equal(storage.getItem('p2campaignOperation'),'null');
});

test('a stale operation refreshes the save without replaying its action under a new key',async () => {
  const sent = [];
  const queue = [response(draft(2)),response(null,409),response(draft(4))];
  const client = new CampaignClient({storage:retained(),fetcher:async (_,request) => {sent.push(JSON.parse(request.body)); return queue.shift();}});
  await client.resume();
  assert.equal(await client.command('ACCEPT'),false);
  assert.equal(client.view.revision,4);
  assert.equal(client.fault,'409');
  assert.equal(client.pending,null);
  assert.deepEqual(sent.map(value => value.verb ?? 'READ'),['READ','ACCEPT','READ']);
  assert.equal(await client.command('ACCEPT'),false);
});

test('ASK cancellation and RULE rolls contain no fabricated result or rule delta',() => {
  const view = {...draft(8),phase:'PLAY'};
  assert.deepEqual(commandFor(view,'CANCEL',{},null,operation).input,{});
  assert.deepEqual(commandFor(view,'ROLL',{},null,operation).input,{});
  assert.deepEqual(commandFor(view,'REVEAL',{},null,operation).input,{});
});

test('sheet input sends final player choices and computes no derived combat quantity',() => {
  const input = sheetInput({strength:'15',dexterity:'14',constitution:'13',intelligence:'12',wisdom:'10',charisma:'8',
    classSkills:['ATHLETICS','PERCEPTION'],background:'SOLDIER',defense:'STANDARD',order:'NONE',shield:true});
  assert.equal(input.strength,15);
  assert.equal(input.armor,null);
  assert.deepEqual(input.expertise,[]);
  assert.equal(input.shield,true);
  assert.equal(Object.hasOwn(input,'hp'),false);
  assert.equal(Object.hasOwn(input,'ac'),false);
});

test('RU/EN literal catalogs have equal keys and cover each class, skill and supported action',() => {
  assert.deepEqual(Object.keys(words.RU).sort(),Object.keys(words.EN).sort());
  for (const locale of ['RU','EN']) {
    for (const key of [...classes.map(value => 'class' + value),...skills,'RULE','ASK','cancel','roll','saveSheet']) {
      assert.equal(typeof words[locale][key],'string',key);
    }
  }
  assert.equal(classes.length,12);
  assert.equal(skills.length,18);
});

test('recovery rejects foreign and malformed operation formats',() => {
  const cmd = commandFor(draft(),'ACCEPT',{},null,operation);
  assert.deepEqual(validateRecovery(cmd),cmd);
  for (const patch of [{operation:'bad'},{expected:-1},{seat:'gm'},{verb:'RESULT'},{input:[]},{extra:true}]) {
    assert.throws(() => validateRecovery({...cmd,...patch}),/INVALID_RECOVERY/);
  }
});

test('DOM modules delegate all network ownership to the campaign client',async () => {
  for (const name of ['campaign-recovery-wait.mjs','campaign.mjs','campaign-view.mjs','campaign-forms.mjs','campaign-sheet.mjs','campaign-check-display.mjs','campaign-wind.mjs','campaign-gear.mjs','campaign-training.mjs','campaign-combat.mjs','campaign-combat-effects.mjs','campaign-creation-draft.mjs','campaign-mobility.mjs','campaign-martial.mjs','campaign-martial-contract.mjs','campaign-martial-words.mjs','campaign-rage.mjs','campaign-rage-contract.mjs','campaign-rage-words.mjs']) {
    const source = await readFile(new URL('../src/browser/' + name,import.meta.url),'utf8');
    assert.doesNotMatch(source,/\bfetch\s*\(/,name);
    assert.doesNotMatch(source,/innerHTML|insertAdjacentHTML/,name);
    assert.ok(source.split('\n').length <= 250,name);
  }
});

test('classSkillsFor restricts sheet skill choices to SRD 5.2.1 legal skills per class',() => {
  const barb = classSkillsFor('BARBARIAN');
  assert.equal(barb.length,6);
  assert.equal(barb.includes('ARCANA'),false);
  assert.equal(barb.includes('ATHLETICS'),true);
  const cleric = classSkillsFor('CLERIC');
  assert.equal(cleric.length,5);
  assert.equal(cleric.includes('STEALTH'),false);
  assert.equal(cleric.includes('RELIGION'),true);
  assert.equal(classSkillsFor('BARD').length,18);
});

test('resume rejects older revisions and same-revision changes of privacy identity',async () => {
  const current = draft(7,2);
  for (const stale of [draft(6,2),{...current,seat:'p1'},{phase:'HANDOFF',revision:7,seat:'p2'},null]) {
    const queue = [response(current),response(stale)];
    const client = new CampaignClient({fetcher:async () => queue.shift()});
    assert.equal(await client.resume(),true);
    assert.equal(await client.resume(),false);
    assert.equal(client.fault,'INVALID_RESPONSE');
    assert.equal(client.view,current);
    assert.equal(await client.command('ACCEPT'),false);
  }
});

test('weapon choices stay paired and contain no client-computed equipment mechanics',() => {
  const values = {strength:15,weapon:'weapon:dagger',weaponAbility:'DEX',damage:99,price:0,proficient:true};
  const selected = sheetInput(values);
  assert.deepEqual([selected.weapon,selected.weaponAbility],['weapon:dagger','DEX']);
  for (const key of ['damage','price','proficient']) assert.equal(Object.hasOwn(selected,key),false);
  for (const weapon of ['',undefined]) {
    const input = sheetInput({...values,weapon});
    assert.equal(Object.hasOwn(input,'weapon'),false);
    assert.equal(Object.hasOwn(input,'weaponAbility'),false);
  }
  for (const weaponAbility of ['',undefined,'INT']) assert.throws(() => sheetInput({...values,weaponAbility}),/INVALID_WEAPON_ABILITY/);
});

test('weapon projections and legal orders are validated without leaking them into HANDOFF',() => {
  const view = {...draft(),phase:'PLAY',recent:[],decisions:{},weaponOptions:[{id:'weapon:dagger',finesse:true}],
    equippedWeapon:{id:'weapon:dagger',ability:'DEX',instanceId:'held-p1'}};
  assert.equal(validateCampaignView(view),view);
  for (const weaponOptions of [null,{},[{id:'dagger',finesse:true}],[{id:'weapon:dagger',finesse:'true'}],
    [{id:'weapon:dagger',finesse:true},{id:'weapon:dagger',finesse:true}]]) {
    assert.throws(() => validateCampaignView({...view,weaponOptions}),/INVALID_RESPONSE/);
  }
  for (const equippedWeapon of [{id:'weapon:club',ability:'STR',instanceId:'x'},
    {...view.equippedWeapon,ability:'INT'},{...view.equippedWeapon,instanceId:''}]) {
    assert.throws(() => validateCampaignView({...view,equippedWeapon}),/INVALID_RESPONSE/);
  }
  assert.throws(() => validateCampaignView({...view,weaponOptions:[{id:'weapon:dagger',finesse:false}]}),/INVALID_RESPONSE/);
  for (const key of ['weaponOptions','equippedWeapon']) {
    assert.throws(() => validateCampaignView({phase:'HANDOFF',revision:2,seat:'p1',[key]:null}),/INVALID_RESPONSE/);
  }
});

test('resume clears stale pending operation on HANDOFF, seat change, or newer revision while keeping same-turn retry',async () => {
  const storage = retained();
  let mode = 'offline';
  const basePlay = {...draft(5,2),phase:'PLAY',seat:'p1',recent:[],decisions:{}};
  const client = new CampaignClient({storage,fetcher:async (_,request) => {
    const body = JSON.parse(request.body);
    if (!body.operation) {
      if (mode === 'same') return response(basePlay);
      if (mode === 'handoff') return response({phase:'HANDOFF',revision:6,seat:'p2'});
      if (mode === 'newer') return response({...basePlay,revision:6});
      return response(basePlay);
    }
    throw Error('offline');
  }});
  await client.resume();
  assert.equal(await client.command('SPEAK',{line:{seat:'p1',kind:'FREE',words:'Секретный ход'},confirmed:true}),false);
  assert.ok(client.pending);
  mode = 'same';
  assert.equal(await client.resume(),true);
  assert.ok(client.pending);
  mode = 'handoff';
  assert.equal(await client.resume(),true);
  assert.equal(client.pending,null);
  assert.equal(storage.getItem('p2campaignOperation'),'null');
});
