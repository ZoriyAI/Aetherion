import test from 'node:test';
import assert from 'node:assert/strict';
import { combatSheetV10 } from '../src/encounter-sheet.ts';
import { createGame } from '../src/game.ts';
import type { Game } from '../src/game.ts';
import { buildCharacter, classToArchetype, CLASS_CATALOG } from '../src/classes.ts';
import type { ClassId } from '../src/classes.ts';
import type { PilotState } from '../src/progression.ts';
import { createArtifactState, frostWand, valorBanner, dawnAmulet } from '../src/artifacts.ts';
import { computeHeroMetricsV10 } from '../engine/encounter_director_v10.ts';

type PilotGame=Game & {pilot:PilotState};
const actual={ac:19,atkBonus:8,damageBonus:7,attacksPerAction:2,weaponDice:[1,12] as [number,number]};
function character(id:ClassId,level=5):PilotGame {
 const g=createGame({locale:'en-US',setting:'fantasy',heroName:'Sheet test',classId:id,archetype:classToArchetype(id),tone:'heroic',worldPrompt:'',lines:'',veils:''}) as PilotGame;
 const sheet=buildCharacter({classId:id,level});
 g.pilot={sheet,gear:createArtifactState(),nextClassId:id,combatSerial:0};
 g.hero.level=level;g.hero.stats={...sheet.abilities};g.hero.maxHp=sheet.maxHp;g.hero.hp=sheet.maxHp;
 g.hero.resource=10;g.hero.maxResource=10;g.role.slots=[4,3,2];g.tempHP=11;
 return g;
}

test('all twelve classes map real capacity and exact supplied current attacks without mutating the game',()=>{
 for(const def of CLASS_CATALOG)for(const level of [1,3,5,8]){
  const g=character(def.id,level),before=structuredClone(g);
  const h=combatSheetV10(g,actual);
  assert.equal(h.cls,def.name.en);assert.equal(h.level,level);assert.equal(h.maxHp,g.hero.maxHp);assert.equal(h.tempHp,11);
  assert.equal(h.ac,19);assert.equal(h.atkBonus,8);assert.equal(h.attacksPerAction,2);
  assert.deepEqual(h.weaponDice,{count:1,sides:12,flat:7});assert.equal(h.potions,2);
  assert.deepEqual(g,before);
  const metrics=computeHeroMetricsV10(h,14,6,true);
  assert.ok(Number.isFinite(metrics.edpr)&&Number.isFinite(metrics.ehpRaw));
 }
});

test('class burst, bonus and healing dice preserve v10 templates with real stat and weapon overrides',()=>{
 const mod=(g:PilotGame,key:'str'|'dex'|'cha'|'int'|'wis')=>Math.floor((g.pilot.sheet.abilities[key]-10)/2);
 for(const id of CLASS_CATALOG.map(c=>c.id)){
  const g=character(id),h=combatSheetV10(g,actual);
  const expected:Record<ClassId,{count:number;sides:number;flat:number}>={
   barbarian:{count:2,sides:12,flat:11},bard:{count:5,sides:6,flat:mod(g,'cha')},
   cleric:{count:6,sides:6,flat:0},druid:{count:6,sides:6,flat:2},fighter:{count:2,sides:12,flat:14},
   monk:{count:3,sides:8,flat:mod(g,'dex')*2},paladin:{count:4,sides:8,flat:14},
   ranger:{count:2,sides:8,flat:11},rogue:{count:4,sides:6,flat:11},
   sorcerer:{count:8,sides:6,flat:2},warlock:{count:4,sides:10,flat:mod(g,'cha')*2},wizard:{count:8,sides:6,flat:1},
  };
  assert.deepEqual(h.burstDice,expected[id],id);
  if(id==='rogue')assert.deepEqual(h.bonusDice,{count:3,sides:6});
  if(id==='ranger')assert.deepEqual(h.bonusDice,{count:1,sides:6});
  if(id==='fighter')assert.deepEqual(h.healDice,{count:1,sides:10,flat:5});
  if(id==='monk')assert.deepEqual(h.healDice,{count:1,sides:10,flat:mod(g,'dex')+5});
  if(id==='paladin')assert.deepEqual(h.healDice,{count:0,sides:4,flat:25});
  if(['bard','cleric','druid','ranger'].includes(id))assert.equal(h.healDice.flat,mod(g,id==='bard'?'cha':'wis'));
 }
});

test('remaining class resources and runtime role slots constrain capability without refilling them',()=>{
 const fighter=character('fighter');fighter.pilot.sheet.resources['action-surge'].remaining=0;fighter.pilot.sheet.resources['second-wind'].remaining=1;
 const fh=combatSheetV10(fighter,actual);assert.equal(fh.burstUses,0);assert.equal(fh.healUses,1);
 const paladin=character('paladin');paladin.pilot.sheet.resources['lay-on-hands'].remaining=7;paladin.hero.resource=1;
 const ph=combatSheetV10(paladin,actual);assert.equal(ph.burstUses,1);assert.equal(ph.healDice.flat,7);assert.equal(ph.healUses,1);
 const monk=character('monk');monk.pilot.sheet.resources.focus.remaining=1;monk.reactionUsed=true;
 assert.equal(combatSheetV10(monk,actual).burstUses,1);assert.equal(combatSheetV10(monk,actual).healUses,0);
 const cleric=character('cleric');cleric.role.slots=[0,0,0];
 assert.equal(combatSheetV10(cleric,actual).burstUses,0);assert.equal(combatSheetV10(cleric,actual).healUses,0);
 const rogue=character('rogue');rogue.hero.resource=1;assert.equal(combatSheetV10(rogue,actual).burstUses,1);
 const warlock=character('warlock');warlock.pilot.sheet.slots.pact.remaining=0;
 assert.equal(combatSheetV10(warlock,actual).burstUses,0);
});

test('spent upper spell tiers change the available burst profile',()=>{
 const wizard=character('wizard');wizard.pilot.sheet.slots.standard=[2,0,0,0,0,0,0,0,0];
 assert.deepEqual(combatSheetV10(wizard,actual).burstDice,{count:3,sides:6,flat:1});
 wizard.pilot.sheet.slots.standard=[0,1,0,0,0,0,0,0,0];
 assert.deepEqual(combatSheetV10(wizard,actual).burstDice,{count:4,sides:6,flat:1});
 assert.equal(combatSheetV10(wizard,actual).burstUses,1);
});

test('rage and real resistance are active state; base damage includes its supplied bonus only once',()=>{
 const g=character('barbarian');
 assert.equal(combatSheetV10(g,actual).resistancePhys,false);
 g.pilot.sheet.active.rage=true;g.pilot.sheet.resources.rage.remaining=0;g.hero.resource=0;
 const h=combatSheetV10(g,actual);assert.equal(h.resistancePhys,true);assert.equal(h.burstUses,1);
 assert.equal(h.weaponDice.flat,7);assert.equal(h.burstDice.flat,9);
 g.pilot.sheet.active.rage=false;g.role.rageRounds=2;assert.equal(combatSheetV10(g,actual).resistancePhys,true);
 g.role.rageRounds=0;g.buffs.resistance=1;assert.equal(combatSheetV10(g,actual).resistancePhys,true);
});

test('only usable equipped artifacts contribute charges and recurring auras; aura grants do not stack',()=>{
 const g=character('wizard'),wand=frostWand('wand'),banner=valorBanner('banner'),amulet=dawnAmulet('amulet');
 wand.charges=2;banner.aura!.tempHp!.amount=5;
 g.pilot.gear.items=[wand,banner,amulet,frostWand('unattuned'),{...frostWand('destroyed'),destroyed:true},{...frostWand('consumed'),consumed:true}];
 g.pilot.gear.attunedIds=['wand','banner','amulet'];
 let h=combatSheetV10(g,actual);assert.equal(h.attunedItems.length,3);
 assert.deepEqual(h.attunedItems[0],{charges:2,wandDice:{count:2,sides:6,flat:0}});
 assert.equal(h.auraTempHpPerTurn,5);assert.equal(h.ac,actual.ac,'AC already includes actual aura modifiers');
 wand.charges=0;assert.equal(combatSheetV10(g,actual).attunedItems[0].charges,0);
 banner.aura!.resistances=['Bludgeoning','Piercing','Slashing'];assert.equal(combatSheetV10(g,actual).resistancePhys,true);
 g.hero.level=3;h=combatSheetV10(g,actual);assert.equal(h.auraTempHpPerTurn,0);
});

test('antimagic suppresses charged items, recurring auras and spell capacity',()=>{
 for(const flag of ['antimagic','emp_antimagic']){
  const g=character('cleric');g.flags.push(flag);g.pilot.gear.items=[frostWand('wand'),valorBanner('banner')];g.pilot.gear.attunedIds=['wand','banner'];
  const h=combatSheetV10(g,actual);assert.deepEqual(h.attunedItems,[]);assert.equal(h.auraTempHpPerTurn,0);assert.equal(h.burstUses,0);assert.equal(h.healUses,0);
 }
});

test('legacy saves without pilot state use the exact six archetype mappings and live resources',()=>{
 const names={VANGUARD:'Barbarian',STRIKER:'Fighter',MARKSMAN:'Ranger',CASTER:'Wizard',SUPPORT:'Cleric',SPECIALIST:'Rogue'} as const;
 for(const archetype of Object.keys(names) as (keyof typeof names)[]){
  const g=createGame({locale:'en-US',setting:'fantasy',heroName:'Legacy',archetype,tone:'heroic',worldPrompt:'',lines:'',veils:''});
  g.hero.resource=0;g.role.slots=[0,0,0];g.role.secondWind=0;
  const h=combatSheetV10(g,actual);assert.equal(h.cls,names[archetype]);assert.equal(h.burstUses,0);assert.equal(h.healUses,0);
 }
});
