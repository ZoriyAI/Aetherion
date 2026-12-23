import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createStrictBastion,
  maintainBastion,
  resolveBastionChoice,
  rollBastionEvent2024,
  bastionTreasureRequirement,
  settleBastionProjects,
  type BastionRng,
} from '../packages/rules-engine/bastion.ts';
import {createGame,advance} from '../src/game.ts';
import {startSession,sessionAct,sessionView} from '../src/session.ts';
import {bastionActions,bastionView,actBastion} from '../src/campaign-bastion.ts';
import {heroGold} from '../src/economy-purse.ts';

const seq = (...faces: number[]): BastionRng => (lo, hi) => {
  const v = faces.shift();
  assert.ok(v !== undefined && v >= lo && v <= hi, `Expected ${lo}..${hi}, got ${v}`);
  return v;
};

test('BUG-A5-01: Refugees pay 1d6*100 GP and camp outside walls if no basic facility housing (DMG 2024 p. 350 / RUS PDF p. 160)', () => {
  const s = createStrictBastion({ id: 'b1', level: 5, day: 0, catalogIds: ['barrack', 'armory'] });
  // Trigger refugees (d100=84 in dmg2024) + 2d4=5 refugees
  maintainBastion(s, 7, seq(84, 2, 3));
  assert.equal(s.pendingEvent?.id, 'refugees');
  // Without basic housing: camps outside walls AND pays 4*100 GP = 40000 cp
  const paidCp = resolveBastionChoice(s, 7, 'shelter', 0, seq(4));
  assert.equal(paidCp, 40000);
  assert.equal(s.pendingEvent, undefined);
  assert.deepEqual(s.rewards.at(-1), { id: 'refugees_camped_outside', quantity: 5, day: 7 });
});

test('BUG-A5-03: record the exact Ch. 7 requirement without fabricating an unidentified item (RUS PDF 161–162)', () => {
  const s = createStrictBastion({ id: 'b2', level: 5, day: 0, catalogIds: ['barrack', 'armory'] });
  maintainBastion(s, 7, seq(99, 99)); // Treasure, subtable roll 99 -> Rare Magic Item
  assert.equal(s.pendingEvent?.id, 'treasure');
  resolveBastionChoice(s, 7, 'claim', 0, () => { throw new Error('no roll'); });
  assert.equal(s.pendingEvent, undefined);
  assert.deepEqual(s.rewards, []);
  assert.deepEqual(s.deferredContent?.[0].requirement, {kind:'magic_item',rarity:'rare'});
  assert.equal(s.deferredContent?.[0].status,'awaiting_canonical_item');

  const s2 = createStrictBastion({ id: 'b3', level: 5, day: 0, catalogIds: ['barrack', 'armory'] });
  maintainBastion(s2, 7, seq(80)); // Magical Discovery
  assert.equal(s2.pendingEvent?.id, 'magical_discovery');
  resolveBastionChoice(s2, 7, 'potion', 0, () => { throw new Error('no roll'); });
  assert.equal(s2.pendingEvent, undefined);
  assert.deepEqual(s2.rewards, []);
  assert.deepEqual(s2.deferredContent?.[0].requirement, {kind:'magic_item',rarity:'uncommon',category:'potion'});
});

const quiet=()=>{throw new Error('No roll expected');};
const home=()=>createStrictBastion({id:'audit-home',level:5,day:0,catalogIds:['barrack','armory']});
function owner(locale:'ru-RU'|'en-US'='en-US'){
 let g=startSession(createGame({heroName:'Bastion audit owner',setting:'fantasy',tone:'heroic',worldPrompt:'',lines:'',veils:'',locale,archetype:'STRIKER',classId:'fighter',strictDnd2024:true}));
 g.hero.level=5;
 while(sessionView(g).actions.some(a=>a.id.startsWith('pilot:hp:'))){const choice=sessionView(g).actions.find(a=>a.id.startsWith('pilot:hp:')&&a.id.endsWith(':fixed'))!;g=sessionAct(g,choice.id,undefined,quiet);}
 g.minutes=7*1440;
 g.journey={pace:'Normal',accountedMinute:g.minutes,bastion:home(),bastionOffer:{enabled:true,id:'audit-home',homeNode:g.node,facilities:[]}};
 return g;
}

for(const housing of [false,true])test(`session owner can shelter refugees with housing=${housing}, payout once and no inventory injection`,()=>{
 let g=owner('ru-RU');(g.journey!.bastion as ReturnType<typeof home>).refugeeHousingAvailable=housing;
 const inventory=structuredClone(g.inventory),before=heroGold(g.hero);
 g=sessionAct(g,'bastion:open',undefined,quiet);
 g=sessionAct(g,'journey:bastion:maintain',undefined,seq(84,2,3));
 assert.ok(sessionView(g).actions.some(a=>a.id==='journey:bastion:decision:shelter'));
 g=sessionAct(g,'journey:bastion:decision:shelter',undefined,seq(4));
 assert.equal(heroGold(g.hero),before+400);
 assert.equal(bastionView(g)!.pendingEvent,null);
 assert.equal(bastionView(g)!.rewards.at(-1)?.id,housing?'refugees_sheltered':'refugees_camped_outside');
 assert.deepEqual(g.inventory,inventory);
 const saved=JSON.stringify(g);assert.throws(()=>sessionAct(g,'journey:bastion:decision:shelter',undefined,quiet),/unavailable|current scene/i);assert.equal(JSON.stringify(g),saved);
 g=sessionAct(g,'bastion:close',undefined,quiet);assert.equal(g.bastionOpen,false);assert.doesNotThrow(()=>sessionView(g));
});

test('declining refugees consumes no reward die and pays nothing',()=>{
 let g=owner();const before=heroGold(g.hero);
 g=sessionAct(g,'journey:bastion:maintain',undefined,seq(84,1,1));
 g=sessionAct(g,'journey:bastion:decision:decline',undefined,quiet);
 assert.equal(heroGold(g.hero),before);assert.deepEqual(bastionView(g)!.rewards,[]);assert.equal(bastionView(g)!.pendingEvent,null);
});

test('all treasure subtable boundaries retain the exact art value or magic rarity, never money or an item',()=>{
 const tiers=[[[1,40],{kind:'art',valueGp:25}],[[41,63],{kind:'art',valueGp:250}],[[64,73],{kind:'art',valueGp:750}],[[74,75],{kind:'art',valueGp:2500}],[[76,90],{kind:'magic_item',rarity:'common'}],[[91,98],{kind:'magic_item',rarity:'uncommon'}],[[99,100],{kind:'magic_item',rarity:'rare'}]] as const;
 for(const [faces,expected] of tiers)for(const face of faces){
  const s=home();maintainBastion(s,7,seq(99,face));
  assert.deepEqual(bastionTreasureRequirement(face),expected);
  assert.equal(resolveBastionChoice(s,7,'claim',0,quiet),0);assert.deepEqual(s.deferredContent![0].requirement,expected);assert.deepEqual(s.rewards,[]);
  const saved=JSON.stringify(s);assert.throws(()=>resolveBastionChoice(s,7,'claim',0,quiet),/No pending/);assert.equal(JSON.stringify(s),saved);
 }
 for(const invalid of [0,101,NaN,1.1])assert.throws(()=>bastionTreasureRequirement(invalid),/Invalid/);
});

for(const table of ['arcana','armaments','implements','relics'])test(`treasure exposes and persists Chapter 7 table ${table} without a fabricated grant`,()=>{
 let g=owner();const before=JSON.stringify(g.inventory),gold=heroGold(g.hero);
 g=sessionAct(g,'bastion:open',undefined,quiet);
 g=sessionAct(g,'journey:bastion:maintain',undefined,seq(99,99));
 const id='journey:bastion:decision:table-'+table;
 assert.ok(sessionView(g).actions.some(a=>a.id===id&&a.detail?.includes('not been determined or granted')));
 g=sessionAct(g,id,undefined,quiet);
 assert.deepEqual(bastionView(g)!.deferredContent[0].requirement,{kind:'magic_item',rarity:'rare',table});
 assert.equal(bastionView(g)!.pendingEvent,null);assert.deepEqual(bastionView(g)!.rewards,[]);
 assert.equal(JSON.stringify(g.inventory),before);assert.equal(heroGold(g.hero),gold);assert.match(g.gm,/not been determined or granted/);
 const saved=JSON.stringify(g);assert.throws(()=>sessionAct(g,id,undefined,quiet),/unavailable|current scene/i);assert.equal(JSON.stringify(g),saved);
 g=JSON.parse(saved);g=sessionAct(g,'bastion:close',undefined,quiet);assert.doesNotThrow(()=>sessionView(g));
 advance(g,7*1440,0,quiet);assert.ok(bastionActions(g).some(a=>a.id==='journey:bastion:maintain'));
});

test('art cannot be silently converted into money or a magic table, and unknown choice leaves event unchanged',()=>{
 let g=owner();g=sessionAct(g,'journey:bastion:maintain',undefined,seq(99,40));
 assert.ok(bastionActions(g).some(a=>a.id==='journey:bastion:decision:claim'));
 assert.equal(bastionActions(g).some(a=>a.id.includes('table-')),false);
 const state=g.journey!.bastion as ReturnType<typeof home>,saved=JSON.stringify(state);
 assert.throws(()=>resolveBastionChoice(state,7,'table-relics',0,quiet),/Art treasure/);assert.equal(JSON.stringify(state),saved);
 assert.throws(()=>actBastion(g,'journey:bastion:decision:some-other-owners-item',quiet),/unavailable/);assert.equal(JSON.stringify(state),saved);
});

for(const locale of ['ru-RU','en-US'] as const)for(const category of ['potion','scroll'])test(`magical discovery ${category} is actionable in ${locale}, defers exact uncommon choice and exits without items`,()=>{
 let g=owner(locale);const inventory=JSON.stringify(g.inventory),gold=heroGold(g.hero);
 g=sessionAct(g,'bastion:open',undefined,quiet);g=sessionAct(g,'journey:bastion:maintain',undefined,seq(80));
 const id='journey:bastion:decision:'+category;
 assert.ok(sessionView(g).actions.some(a=>a.id===id));
 g=sessionAct(g,id,undefined,quiet);
 assert.equal(bastionView(g)!.pendingEvent,null);assert.deepEqual(bastionView(g)!.rewards,[]);
 assert.deepEqual(bastionView(g)!.deferredContent[0].requirement,{kind:'magic_item',rarity:'uncommon',category});
 assert.equal(JSON.stringify(g.inventory),inventory);assert.equal(heroGold(g.hero),gold);
 assert.match(g.gm,locale==='ru-RU'?/ещё не определён и не выдан/:/not been determined or granted/);
 g=sessionAct(JSON.parse(JSON.stringify(g)),'bastion:close',undefined,quiet);assert.doesNotThrow(()=>sessionView(g));
});

test('guest pays at the actual seven-day departure through advance, including JSON reload, exactly once (RUS PDF 161)',()=>{
 let g=owner();const before=heroGold(g.hero);
 g=sessionAct(g,'journey:bastion:maintain',undefined,seq(73,2,3));
 assert.equal(heroGold(g.hero),before);assert.equal((g.journey!.bastion as ReturnType<typeof home>).guest!.dueDay,14);
 advance(g,6*1440,0,quiet);assert.equal(heroGold(g.hero),before);
 g=JSON.parse(JSON.stringify(g));advance(g,1440,0,quiet);assert.equal(heroGold(g.hero),before+300);
 const paid=heroGold(g.hero);advance(g,0,0,quiet);advance(g,1440,0,quiet);assert.equal(heroGold(g.hero),paid);
 const history=(g.journey!.bastion as ReturnType<typeof home>).history.filter(h=>h.kind==='completed:guest');assert.equal(history.length,1);assert.equal(history[0].moneyCp,30000);assert.equal(history[0].day,14);
});

test('the notable guest letter is available only after seven days, not a magic item or extra cash',()=>{
 const s=home();maintainBastion(s,7,seq(73,1));
 assert.equal(settleBastionProjects(s,13,quiet),0);assert.deepEqual(s.rewards,[]);
 assert.equal(settleBastionProjects(s,14,quiet),0);assert.deepEqual(s.rewards,[{id:'letter_of_introduction',quantity:1,day:14}]);
 settleBastionProjects(s,14,quiet);assert.equal(s.rewards.length,1);
});

test('table owner can resolve discovery while other actors cannot see or consume the private selection',async()=>{
 const {makeScene,sceneActions,resolveExploration}=await import('../src/table-scene.ts');
 const {projectTableBastion}=await import('../src/table-world.ts');
 const a=owner(),other=owner();other.journey=undefined;
 const scene=makeScene(a.config,1,true);scene.phase='explore';scene.floor='owner';scene.actors={owner:a,other};
 maintainBastion(a.journey!.bastion as ReturnType<typeof home>,7,seq(80));
 const id='journey:bastion:decision:scroll';
 assert.ok(sceneActions(scene,'owner').some(x=>x.id===id));assert.equal(sceneActions(scene,'other').some(x=>x.id===id),false);
 const saved=JSON.stringify(a);assert.throws(()=>resolveExploration(scene,['owner','other'],'other',id,quiet),/unavailable/);assert.equal(JSON.stringify(a),saved);
 resolveExploration(scene,['owner','other'],'owner',id,quiet);
 assert.equal(bastionView(a)!.deferredContent.length,1);assert.deepEqual(bastionView(a)!.rewards,[]);
 assert.equal(JSON.stringify(projectTableBastion(scene)).includes('awaiting_canonical_item'),false);
 assert.equal(JSON.stringify(projectTableBastion(scene,'other')).includes('awaiting_canonical_item'),false);
 assert.equal('deferredContent' in projectTableBastion(scene,'owner')!,true);
 assert.deepEqual(other.inventory,owner().inventory);
});

test('DMG 2024 EN (p. 350) and RUS (PDF p. 160) Bastion d100 tables have identical probability distributions and reject 0/101', () => {
  const count = (ver: 'dmg2024' | 'dmg2024-rus') => {
    const m: Record<string, number> = {};
    for (let i = 1; i <= 100; i++) {
      const id = rollBastionEvent2024(i, ver).id;
      m[id] = (m[id] ?? 0) + 1;
    }
    return m;
  };
  assert.deepEqual(count('dmg2024'), count('dmg2024-rus'));
  assert.throws(() => rollBastionEvent2024(0));
  assert.throws(() => rollBastionEvent2024(101));
});
