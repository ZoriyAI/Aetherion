import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame,beginEncounter,act,legalActions,type RNG} from '../src/game.ts';
import {buildCharacter} from '../src/classes.ts';
import {initPilot} from '../src/progression.ts';
import {buildWorldRoster} from '../src/world-roster.ts';
import {classCombatActions,ensureClassCombat,classHasConcentration,classEnsnaringRestrained,classHuntersMarkHitDamage,loseClassConcentration,type ClassGame} from '../src/class-actions.ts';
import {adversary} from '../src/encounter-actors.ts';
import type {Config} from '../src/contract.ts';
const low:RNG=lo=>lo;
const noRoll:RNG=()=>{throw Error('Unexpected roll before declared decision');};
const config:Config={locale:'en-US',setting:'fantasy',heroName:'Ranger proof',archetype:'MARKSMAN',classId:'ranger',speciesId:'dwarf',backgroundId:'sage',tone:'heroic',worldPrompt:'Crystal city',lines:'',veils:'',strictDnd2024:true};
function fixture(level=1):ClassGame{
 const worldRoster=buildWorldRoster(config,'ranger-proof');let g=initPilot(createGame({...config,worldRoster},low)) as ClassGame;
 g.pilot!.sheet=buildCharacter({classId:'ranger',level,origin:{speciesId:'dwarf',backgroundId:'sage'}});g.hero.level=level;g.hero.stats={...g.pilot!.sheet.abilities};g.hero.hp=g.hero.maxHp=1000;
 g=beginEncounter(g,'high',low) as ClassGame;g.enemy!.zone=0;g.enemy!.hp=g.enemy!.maxHp=1000;g.enemy!.ac=10;g.enemy!.bonus=-100;g.enemy!.damage=1;g.enemy!.intent='strike';g.enemy!.actor=adversary('warden',level,0);g.enemy!.actor.abilities.str=10;g.enemy!.actor.trained=[];
 g.pilot!.sheet.equipment={armor:null,shield:false,weapon:'dagger',hands:1};g.equipped=[];g.modifiers={};ensureClassCombat(g);return g;
}
const has=(g:ClassGame,id:string)=>legalActions(g).some(a=>a.id===id);
function strike(g:ClassGame,face=10){return act(act(g,'attack',undefined,(lo,hi)=>hi===20?face:lo),'roll',undefined,low) as ClassGame;}

test('Ensnaring Strike: only immediate weapon hit admits decision; no slot or save before accepting',()=>{
 let g=fixture();assert.equal(has(g,'class:ranger:ensnaring-strike'),false);const slots=[...g.pilot!.sheet.slots.standard];
 g=strike(g);assert.ok(has(g,'class:ranger:ensnaring-strike'));assert.deepEqual(g.pilot!.sheet.slots.standard,slots);assert.equal(g.pending,undefined);
 const unchanged=JSON.stringify(g);classCombatActions(g);assert.equal(JSON.stringify(g),unchanged);
 g=act(g,'class:end-turn',undefined,noRoll) as ClassGame;assert.equal(g.enemy!.round,1);assert.equal(g.classCombat!.ensnaringStrike,undefined);assert.deepEqual(g.pilot!.sheet.slots.standard,slots);
 assert.equal(has(strike(fixture(),1),'class:ranger:ensnaring-strike'),false);
 const unarmed=fixture();unarmed.pilot!.sheet.equipment!.weapon=null;assert.equal(has(strike(unarmed),'class:ranger:ensnaring-strike'),false);
});

test('Ensnaring Strike: cast spends BA and slot, then target STR save, damage only at target turn start; Athletics uses Action',()=>{
 let g=strike(fixture());const hp=g.enemy!.hp;
 g=act(g,'class:ranger:ensnaring-strike',undefined,low) as ClassGame;assert.equal(g.bonusUsed,true);assert.equal(g.pilot!.sheet.slots.standard[0],1);assert.equal(g.enemy!.hp,hp);assert.equal(g.pending!.kind,'class:ensnaring-strike');assert.equal(g.pending!.bonus,0);
 g.hero.inspiration=true;assert.equal(has(g,'reveal-roll'),false);
 assert.equal(has({...g,pending:{...g.pending!,revealed:true}},'inspiration-reroll'),false);
 assert.equal(has({...g,pending:{...g.pending!,roller:undefined}},'reveal-roll'),false);
 g=act(g,'roll',undefined,noRoll) as ClassGame;assert.equal(classEnsnaringRestrained(g,'main'),true);assert.equal(g.enemy!.hp,hp);assert.ok(classHasConcentration(g));
 g=act(g,'class:end-turn',undefined,(lo,hi)=>hi===20?20:lo) as ClassGame;assert.equal(g.enemy!.hp,hp-1);assert.equal(g.classCombat!.ensnaringStrike,undefined);assert.ok(g.chronicle.some(s=>s.includes('Athletics 20 + 0')));assert.equal(g.hero.hp,1000);
});

test('Large target gets two STR dice; successful save ends spell and old concentration stays ended',()=>{
 let g=fixture();g.classCombat!.huntersMark={target:'main',targetCombatId:g.pilot!.combatSerial,expiresMinute:g.minutes+60};g.enemy!.actor!.size='Large';g=strike(g);assert.equal(has(g,'class:ranger:ensnaring-strike'),true);
 g=act(g,'class:ranger:ensnaring-strike',undefined,(lo,hi)=>hi===20?20:lo) as ClassGame;assert.equal(g.pending!.rawFaces!.length,2);assert.equal(g.classCombat!.huntersMark,undefined);
 g=act(g,'roll',undefined,noRoll) as ClassGame;assert.equal(g.classCombat!.ensnaringStrike,undefined);assert.equal(classHasConcentration(g),false);
});

test('Ensnaring persists snapshot, expires exactly, and drop concentration releases target',()=>{
 let g=strike(fixture());g=act(g,'class:ranger:ensnaring-strike',undefined,low) as ClassGame;g=act(g,'roll',undefined,noRoll) as ClassGame;
 g=JSON.parse(JSON.stringify(g));assert.equal(classEnsnaringRestrained(g,'main'),true);g.minutes=g.classCombat!.ensnaringStrike!.expiresMinute;assert.equal(classEnsnaringRestrained(g,'main'),false);
 g.minutes-=.1;loseClassConcentration(g);assert.equal(classEnsnaringRestrained(g,'main'),false);
});

test('Hunter’s Mark is separate Force damage and a mark never attaches to another encounter main',()=>{
 let g=fixture();g.enemy!.actor!.defenses={immunities:['force']};g=act(g,'class:ranger:hunters-mark',undefined,noRoll) as ClassGame;const hp=g.enemy!.hp;
 assert.equal(g.pilot!.sheet.resources['hunters-mark-free'].remaining,1);g=strike(g);assert.equal(hp-g.enemy!.hp,3);
 const saved=JSON.parse(JSON.stringify(g)) as ClassGame;saved.pilot!.combatSerial++;assert.equal(classHuntersMarkHitDamage(saved,noRoll,false),0);assert.equal(classHasConcentration(saved),true);
});

test('Hunter’s Mark transfer after 0HP costs only BA on same turn and expiry removes stale mark',()=>{
 let g=fixture();g.enemy!.minion={name:{ru:'Цель',en:'Target'},hp:100,maxHp:100,ac:10,bonus:-100,damage:1,stunned:0,actor:adversary('sentry',1,0)};
 g=act(g,'class:ranger:hunters-mark',undefined,noRoll) as ClassGame;g.bonusUsed=false;g.enemy!.hp=1;g=strike(g);assert.equal(g.classCombat!.huntersMark!.dropped,true);g.combatTarget='minion';assert.ok(has(g,'class:ranger:hunters-mark-transfer'));
 const free=g.pilot!.sheet.resources['hunters-mark-free'].remaining,slots=[...g.pilot!.sheet.slots.standard];g=act(g,'class:ranger:hunters-mark-transfer',undefined,noRoll) as ClassGame;assert.equal(g.classCombat!.huntersMark!.target,'minion');assert.equal(g.pilot!.sheet.resources['hunters-mark-free'].remaining,free);assert.deepEqual(g.pilot!.sheet.slots.standard,slots);
 g.minutes=g.classCombat!.huntersMark!.expiresMinute;assert.equal(classHasConcentration(g),false);assert.equal(classHuntersMarkHitDamage(g,noRoll,false),0);
});

test('Hunter’s Mark requires sight, free casts bypass used-slot turn, slot cast higher duration',()=>{
 const blind=fixture();blind.hero.conditions.push('Blinded');assert.equal(has(blind,'class:ranger:hunters-mark'),false);
 let g=fixture();g.pilot!.sheet.slotUsedThisTurn=true;assert.ok(has(g,'class:ranger:hunters-mark'));g=act(g,'class:ranger:hunters-mark',undefined,noRoll) as ClassGame;assert.equal(g.pilot!.sheet.slotUsedThisTurn,true);
 g=fixture(9);g.pilot!.sheet.resources['hunters-mark-free'].remaining=0;g.pilot!.sheet.slots.standard=[0,0,1];const start=g.minutes;g=act(g,'class:ranger:hunters-mark',undefined,noRoll) as ClassGame;assert.equal(g.classCombat!.huntersMark!.expiresMinute,start+480);assert.equal(g.pilot!.sheet.slotUsedThisTurn,true);
});

test('explicit slot choice preserves free Hunter’s Mark uses and Ensnaring upcast scales only periodic damage',()=>{
 let g=fixture(5);const free=g.pilot!.sheet.resources['hunters-mark-free'].remaining;g=act(g,'class:ranger:hunters-mark:2',undefined,noRoll) as ClassGame;assert.equal(g.pilot!.sheet.resources['hunters-mark-free'].remaining,free);assert.equal(g.pilot!.sheet.slots.standard[1],1);
 g=fixture(5);g.pilot!.sheet.mechanics.attacksPerAction=1;g=strike(g);assert.ok(has(g,'class:ranger:ensnaring-strike:2'));g=act(g,'class:ranger:ensnaring-strike:2',undefined,low) as ClassGame;assert.equal(g.classCombat!.ensnaringStrike!.dice,2);g=act(g,'roll',undefined,low) as ClassGame;if(g.pending)g=act(g,'roll',undefined,low) as ClassGame;const hp=g.enemy!.hp;g=act(g,'class:end-turn',undefined,low) as ClassGame;assert.equal(hp-g.enemy!.hp,2);assert.equal(g.classCombat!.ensnaringStrike!.dice,2);
});

test('Relentless Hunter skips damage concentration save; Precise Hunter and Foe Slayer use class levels',()=>{
 let g=fixture(20);g=act(g,'class:ranger:hunters-mark',undefined,noRoll) as ClassGame;assert.equal(classHuntersMarkHitDamage(g,(lo,hi)=>{assert.equal(hi,10);return 3;},true),6);
 g=act(g,'attack',undefined,(lo,hi)=>hi===20?10:lo) as ClassGame;assert.equal(g.pending!.rawFaces!.length,2);
});

test('multiclass spell attack receives marked Force on hit, including critical, never on a miss',()=>{
 for(const face of [1,10,20]){
  let g=fixture();g.pilot!.sheet=buildCharacter({classId:'ranger',classes:[{classId:'ranger',level:1,subclassId:null},{classId:'wizard',level:1,subclassId:null}],abilities:{str:8,dex:14,con:10,int:13,wis:15,cha:12},origin:{speciesId:'dwarf',backgroundId:'sage'}});g.pilot!.sheet.equipment={armor:null,shield:false,weapon:null,hands:1,material:{kind:'component-pouch',access:'carried',form:'pouch',valueGp:25}};g.hero.stats={...g.pilot!.sheet.abilities};ensureClassCombat(g);
  g=act(g,'class:ranger:hunters-mark',undefined,noRoll) as ClassGame;g.enemy!.actor!.defenses={immunities:['fire']};const hp=g.enemy!.hp;
  assert.ok(has(g,'class:spell:wizard:fire-bolt'));g=act(g,'class:spell:wizard:fire-bolt',undefined,(lo,hi)=>hi===20?face:lo) as ClassGame;g=act(g,'roll',undefined,low) as ClassGame;assert.equal(hp-g.enemy!.hp,face===1?0:face===20?2:1);
 }
});

test('taking damage rolls concentration for L12 mark but never for L13 Relentless Hunter',()=>{
 for(const level of [12,13]){
  let g=fixture(level);g.enemy!.minion=undefined;g=act(g,'class:ranger:hunters-mark',undefined,noRoll) as ClassGame;let d20=0;
  const incoming:RNG=(lo,hi)=>{if(hi===20){d20++;return 20;}return lo;};g=act(g,'class:end-turn',undefined,incoming) as ClassGame;if(g.shieldWindow)g=act(g,'reaction:take-hit',undefined,incoming) as ClassGame;
  assert.equal(d20,level===13?1:2,JSON.stringify({level,hp:g.hero.hp,pending:g.pending,gm:g.gm,deflect:g.deflectWindow,shield:g.shieldWindow}));assert.equal(classHasConcentration(g),level===13);assert.ok(g.hero.hp<1000);
 }
});
