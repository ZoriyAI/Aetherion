import test from 'node:test';
import assert from 'node:assert/strict';
import {beginEncounter,createBalanceHero,type RNG,type Game} from '../src/game.ts';
import {startSession,sessionAct,type Session} from '../src/session.ts';
import {buildWorldRoster} from '../src/world-roster.ts';
import {ensureClassCombat} from '../src/class-actions.ts';
import {hydrateSoloGrid} from '../src/solo-grid.ts';
import {adversary,targetCreatureIdentity} from '../src/encounter-actors.ts';
import {buildCharacter} from '../src/classes.ts';
import {declareSoloWeapon} from '../src/solo-weapon-declaration.ts';
import type {Config} from '../src/contract.ts';

const low:RNG=lo=>lo,noRoll:RNG=()=>{throw Error('Unexpected dice');};
function duel():Session{
 const config:Config={locale:'ru-RU',setting:'fantasy',strictDnd2024:true,heroName:'Ива',archetype:'STRIKER',classId:'fighter',speciesId:'dwarf',backgroundId:'soldier',tone:'heroic',worldPrompt:'Frontier',lines:'',veils:''};
 const g=beginEncounter(startSession(createBalanceHero('STRIKER',3,low,0,{...config,worldRoster:buildWorldRoster(config,'weapon-declaration')})),'low',low) as Session;
 g.enemy!.zone=0;g.enemy!.hp=g.enemy!.maxHp=200;g.enemy!.name={ru:'Дозорный',en:'Sentry'};
 g.enemy!.minion={actor:adversary('sentry',3,0),name:{ru:'Прислужник',en:'Henchman'},hp:80,maxHp:80,ac:12,damage:2,stunned:0,bonus:0,adjacentToMain:true};
 ensureClassCombat(g);hydrateSoloGrid(g);return g;
}
function game(result:ReturnType<typeof declareSoloWeapon>):Session{assert.ok(result&&!('error' in result));return result as Session;}

test('Named minion and main attacks are one atomic legal Attack with server-owned pending dice in RU/EN',()=>{
 for(const [phrase,target] of [['Атакую прислужника','minion'],['Бью дозорного','main'],['I attack the henchman','minion'],['Attack the sentry','main']] as const){
  const g=duel();g.combatTarget=target==='main'?'minion':'main';
  const before=structuredClone(g),dice:number[]=[];
  const result=game(declareSoloWeapon(g,phrase,(lo,hi)=>{dice.push(hi);return lo;}));
  assert.deepEqual(g,before);assert.equal(result.version,g.version+1);assert.equal(result.combatTarget,target);
  assert.equal(result.pending?.kind,'attack');assert.equal(result.pending.face,1);assert.ok(dice.includes(20));
  assert.equal(result.enemy!.hp,g.enemy!.hp);assert.equal(result.enemy!.minion!.hp,g.enemy!.minion!.hp);
  assert.equal(result.pending.dc,target==='main'?g.enemy!.ac:g.enemy!.minion!.ac);
  assert.deepEqual(result.pilot!.sheet.slots,g.pilot!.sheet.slots);
  const resolved=sessionAct(result as Session,'roll',undefined,low);
  assert.equal(resolved.lastRoll?.success,false,'natural one must not auto-hit; Graze may still cause its legal miss damage');
 }
});

test('Two-target ambiguity, negation, unknown targets, conditionals and compound attacks clarify without dice or any mutation',()=>{
 const g=duel(),before=structuredClone(g);
 for(const phrase of ['Атакую','Атакую врага','Не атакую прислужника','Не буду атаковать прислужника','Я не атакую дозорного','Атакую дракона','Атакую дозорного и прислужника','Атакую дозорного или прислужника','Если дозорный подойдёт, атакую его','Атакую дозорного?','Attack','Do not attack the sentry','Attack the dragon','Attack both','If I can, attack the sentry','Attack the sentry and henchman']){
  assert.deepEqual(declareSoloWeapon(g,phrase,noRoll),{error:'clarification'},phrase);assert.deepEqual(g,before);
 }
 g.enemy!.minion=undefined;delete g.enemy!.tacticalScene;hydrateSoloGrid(g);
 assert.equal(game(declareSoloWeapon(g,'Атакую',low)).combatTarget,'main');
});

test('An unreachable named target, total cover, exhausted action or pending reaction never changes target or substitutes another action',()=>{
 for(const change of [
  (g:Session)=>{g.enemy!.tacticalScene!.tokens.minion.x=50;},
  (g:Session)=>{g.enemy!.zone=1;hydrateSoloGrid(g);},
  (g:Session)=>{g.classCombat!.normalActions=0;g.classCombat!.surgeActions=0;},
  (g:Session)=>{g.enemy!.minion!.hp=0;hydrateSoloGrid(g);},
  (g:Session)=>{g.pilot!.sheet.equipment!.weapon='longbow';g.pilot!.sheet.equipment!.hands=2;g.enemy!.tacticalScene!.tokens.minion.x=50;g.enemy!.tacticalScene!.tokens.minion.y=0;g.enemy!.tacticalScene!.obstacles.push({id:'wall',kind:'wall',x:25,y:0,widthFt:5,heightFt:10,cover:'total',blocksLineOfEffect:true});},
 ]){
  const g=duel();change(g);const before=structuredClone(g);
  assert.deepEqual(declareSoloWeapon(g,'Атакую прислужника',noRoll),{error:'clarification'});assert.deepEqual(g,before);
 }
 const g=duel(),pending=sessionAct(g,'attack',undefined,low),before=structuredClone(pending);
 assert.deepEqual(declareSoloWeapon(pending,'Атакую прислужника',noRoll),{error:'clarification'});assert.deepEqual(pending,before);
 const wizard=duel();wizard.config.classId='wizard';wizard.pilot!.sheet=buildCharacter({classId:'wizard',level:5,origin:{speciesId:'dwarf',backgroundId:'soldier'}});
 wizard.pilot!.sheet.equipment={armor:null,shield:false,weapon:null,hands:1};wizard.hero.ac=10;wizard.classCombat=undefined;ensureClassCombat(wizard);
 const reaction=sessionAct(wizard,'class:end-turn',undefined,(lo,hi)=>hi===20?12:lo);assert.ok(reaction.shieldWindow);
 const suspended=structuredClone(reaction);
 assert.deepEqual(declareSoloWeapon(reaction,'Атакую прислужника',noRoll),{error:'clarification'});assert.deepEqual(reaction,suspended);
 assert.deepEqual(declareSoloWeapon(reaction,'Завершаю ход',noRoll),{error:'clarification'});
});

test('Only an explicit legal End Turn executes; Smite decisions cannot be mistaken for turn completion',()=>{
 for(const phrase of ['Завершаю ход','I end my turn','Finish the turn']){
  const g=duel(),before=structuredClone(g),ended=game(declareSoloWeapon(g,phrase,low));
  assert.deepEqual(g,before);assert.equal(ended.version,g.version+1);assert.equal(ended.enemy!.round,g.enemy!.round+1);
 }
 const g=duel();g.classCombat!.smiteWindow={target:'main',critical:false,round:g.enemy!.round,combatId:g.pilot!.combatSerial,hitVersion:g.version,creature:targetCreatureIdentity(g)};
 assert.deepEqual(declareSoloWeapon(g,'Завершаю ход',noRoll),{error:'clarification'});
 assert.deepEqual(declareSoloWeapon(duel(),'Не завершаю ход',noRoll),{error:'clarification'});
 const outside=structuredClone(g);outside.enemy=undefined;outside.phase='explore';
 assert.equal(declareSoloWeapon(outside,'Завершаю ход',noRoll),undefined);
 assert.equal(declareSoloWeapon(outside,'Я не атакую, а исследую',noRoll),undefined);
});

test('Magic, reaction/bonus declarations and ordinary narration stay with their existing owners',()=>{
 const g=duel();
 for(const phrase of ['Бросаю огненный шар за врагов','Атакую огненным шаром прислужника','Attack the sentry with Fire Bolt','Готовлю атаку на дозорного','Атакую реакцией','Attack as an opportunity reaction','Bonus attack against the sentry','Я вижу, как дозорный атакует','I see the sentry attack','Осматриваю дверь'])
  assert.equal(declareSoloWeapon(g,phrase,noRoll),undefined,phrase);
});

test('Omitting the injection uses real server dice and still leaves resolution pending',()=>{
 const g=duel(),before=structuredClone(g),result=game(declareSoloWeapon(g,'Атакую прислужника'));
 assert.deepEqual(g,before);assert.equal(result.version,g.version+1);assert.equal(result.combatTarget,'minion');
 assert.equal(result.pending?.kind,'attack');assert.ok(Number.isInteger(result.pending.face)&&result.pending.face>=1&&result.pending.face<=20);
 assert.equal(result.enemy!.minion!.hp,before.enemy!.minion!.hp);
});

test('Explicit RU/EN weapon speech names a current weapon family without changing equipment or asking again',()=>{
 for(const phrase of ['Я атакую дозорного мечом.','Бью стражника мечом','Ударяю стража двуручным мечом','Рублю дозорного клинком','I attack the sentry with my sword','Hit the guard with a greatsword','Strike the sentry with the blade']){
  const g=duel(),before=structuredClone(g),result=game(declareSoloWeapon(g,phrase,low));
  assert.equal(result.combatTarget,'main',phrase);assert.equal(result.pending?.kind,'attack',phrase);
  assert.equal(result.version,g.version+1);assert.deepEqual(g,before);assert.deepEqual(result.pilot!.sheet.equipment,g.pilot!.sheet.equipment);
 }
 for(const [weapon,ru,en,hands] of [['dagger','кинжалом','dagger',1],['longbow','из длинного лука','longbow',2],['mace','булавой','mace',1],['quarterstaff','посохом','staff',1]] as const){
  const g=duel();g.pilot!.sheet.equipment={armor:null,shield:false,weapon,hands};
  for(const phrase of [`Атакую прислужника ${ru}`,`I attack the henchman with my ${en}`])assert.equal(game(declareSoloWeapon(g,phrase,low)).combatTarget,'minion',phrase);
 }
});

test('A wrong explicit weapon, negation, conflicting specification or namesake never falls back to another solo attack',()=>{
 const g=duel(),before=structuredClone(g);
 for(const phrase of ['Бью стражника кинжалом','Атакую дозорного длинным мечом','Атакую дозорного луком','I attack the sentry with my dagger','Attack the sentry with a longsword','Бью стражника мечом и кинжалом','Бью стражника не мечом','I do not attack the sentry with my sword','I attack the sentry without my sword','Бью дозорного мечом или клинком','Бью стражника мечом?']){
  assert.deepEqual(declareSoloWeapon(g,phrase,noRoll),{error:'clarification'},phrase);assert.deepEqual(g,before);
 }
 g.pilot!.sheet.equipment={armor:null,shield:false,weapon:null,hands:1};
 assert.deepEqual(declareSoloWeapon(g,'Бью дозорного мечом',noRoll),{error:'clarification'});
 assert.equal(game(declareSoloWeapon(g,'Бью дозорного кулаком',low)).pending?.kind,'attack');
 const ambiguous=duel();ambiguous.enemy!.minion!.name={ru:'Стражник',en:'Guard'};
 assert.deepEqual(declareSoloWeapon(ambiguous,'Бью стражника мечом',noRoll),{error:'clarification'});
});
