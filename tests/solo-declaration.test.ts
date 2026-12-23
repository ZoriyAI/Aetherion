import test from 'node:test';
import assert from 'node:assert/strict';
import {createBalanceHero,beginEncounter,type RNG} from '../src/game.ts';
import {ensureClassCombat,classCombatActions} from '../src/class-actions.ts';
import {buildWorldRoster} from '../src/world-roster.ts';
import {startSession,sessionAct,type Session} from '../src/session.ts';
import {hydrateSoloGrid} from '../src/solo-grid.ts';
import {declareSoloFireball,spokenFireball} from '../src/solo-declaration.ts';
import type {Config} from '../src/contract.ts';

const low:RNG=lo=>lo;
const noRoll:RNG=()=>{throw Error('A declaration must not roll');};
function duel(locale:Config['locale']='ru-RU'){
 const config:Config={locale,setting:'fantasy',strictDnd2024:true,heroName:'Ива',archetype:'CASTER',classId:'wizard',speciesId:'dwarf',backgroundId:'soldier',tone:'heroic',worldPrompt:'Firelight',lines:'',veils:'',scope:'oneshot'};
 const g=beginEncounter(startSession(createBalanceHero('CASTER',7,low,0,{...config,worldRoster:buildWorldRoster(config,'declaration')})),'low',low) as Session;
 g.enemy!.hp=g.enemy!.maxHp=200;
 g.enemy!.name={ru:'Дозорный',en:'Sentry'};
 ensureClassCombat(g);hydrateSoloGrid(g);
 // Keep display names in the public fixture consistent with its source actor.
 g.enemy!.tacticalScene!.tokens.main.name=locale==='ru-RU'?'Дозорный':'Sentry';
 return g;
}
function unchanged(before:Session,after:Session){
 assert.deepEqual(after.pilot!.sheet.slots,before.pilot!.sheet.slots);
 assert.equal(after.pilot!.sheet.slotUsedThisTurn,before.pilot!.sheet.slotUsedThisTurn);
 assert.equal(after.classCombat!.normalActions,before.classCombat!.normalActions);
 assert.deepEqual(after.enemy,before.enemy);assert.deepEqual(after.hero,before.hero);
 assert.equal(after.minutes,before.minutes);assert.deepEqual(after.pending,before.pending);
 assert.deepEqual(after.classCombat!.pending,before.classCombat!.pending);
}
const suggested=(g:Session)=>classCombatActions(g).filter(a=>a.suggested);

test('RU/EN declarations propose only one current legal action; no dice, payment, HP or scene mutation',()=>{
 for(const [locale,phrases] of [
  ['ru-RU',['Бросаю огненный шар за врагов, не задень союзников','В центр группы','За дозорного']],
  ['en-US',["Cast fireball behind the enemies, don't hit allies",'In the center of the group','Behind the sentry']],
 ] as const){
  let g=duel(locale);g.npcs[0].helped=true;hydrateSoloGrid(g);
  for(const phrase of phrases){
   const source=structuredClone(g),after=declareSoloFireball(g,phrase) as Session;
   assert.ok(after,phrase);assert.deepEqual(g,source);unchanged(g,after);
   const choice=suggested(after);assert.equal(choice.length,1,phrase);
   assert.ok(choice[0].aim!.targets.includes('main'));
   if(/союзник|allies/u.test(phrase))assert.ok(!choice[0].aim!.targets.some(t=>t==='self'||t==='ally'));
   assert.match(after.gm,locale==='ru-RU'?/ячейкой|Рискнёте/:/spell slot|risk/);
   assert.doesNotMatch(choice[0].label,/\d|\b[XYZ]\b/);
   assert.equal(choice[0].aim!.slotLevel,3);
   g=after;
  }
 }
});

test('ordinary movement and cover descriptions do not declare an area spell',()=>{
 const g=duel();
 for(const phrase of ['За колонну','За дозорным прячусь','В центр комнаты','Behind the guard','I sprint behind cover']){
  assert.equal(declareSoloFireball(g,phrase),undefined);
 }
});

test('Bare Fireball asks for a place and every negative, ambiguous or accidental confirmation clears suggestion',()=>{
 const source=duel();
 const open=declareSoloFireball(source,'Огненный шар') as Session;
 assert.ok(open.classCombat!.fireballAim);assert.equal(suggested(open).length,0);unchanged(source,open);
 const good=declareSoloFireball(open,'За дозорного') as Session;
 assert.equal(suggested(good).length,1);
 for(const text of ['Да','Подтверждаю','Не бросаю огненный шар','За дозорного или в центр группы','За дозорного и атакую','Огненный шар 4 уровня за врагов','class:aim:fireball:25:3:standard','Fireball behind enemies without hurting allies','Огненный шар за врагами, кроме дозорного']){
  const next=declareSoloFireball(good,text) as Session;
  unchanged(good,next);assert.equal(suggested(next).length,0,text);assert.match(next.gm,/Уточните/);
 }
 for(const [locale,text] of [['ru-RU','Отмена'],['en-US','Cancel']] as const){
  const g=duel(locale),opened=sessionAct(g,'class:spell:wizard:fireball',undefined,noRoll);
  const next=declareSoloFireball(opened,text) as Session;
  assert.equal(next.classCombat!.fireballAim,undefined);unchanged(g,next);
 }
});

test('Objects off the current plane are proposed by their actual identity and ignite only after explicit reducer action',()=>{
 for(const [locale,phrase] of [['ru-RU','Поджигаю ящик'],['en-US','Ignite the crate']] as const){
  const g=duel(locale),scene=g.enemy!.tacticalScene!;
  scene.flammables.push({id:'side-crate',x:70,y:45,z:10,labelRu:'Ящик',labelEn:'Crate',ignited:false,wornOrCarried:false});
  const open=declareSoloFireball(g,phrase) as Session;
  unchanged(g,open);
  const [choice]=suggested(open);assert.ok(choice);assert.deepEqual(choice.aim!.ignitions,['side-crate']);
  assert.deepEqual(choice.aim!.targets,[]);assert.ok(choice.aim!.sideFt!==0);
  assert.match(open.gm,locale==='ru-RU'?/Спасбросков нет/:/No saving throws/);
  const confirmed=sessionAct(open,choice.id,undefined,low);
  assert.equal(confirmed.enemy!.tacticalScene!.flammables.find(o=>o.id==='side-crate')!.ignited,true);
  assert.equal(confirmed.pilot!.sheet.slots.standard[2],g.pilot!.sheet.slots.standard[2]-1);
  assert.equal(confirmed.pending,undefined);
 }
});

test('Distinct exact fire identities and cover remain separate outcomes, while payment is outside effectKey',()=>{
 const g=duel(),s=g.enemy!.tacticalScene!;
 s.flammables.push({id:'a',x:70,y:30,labelRu:'Ящик',labelEn:'Crate',ignited:false,wornOrCarried:false},
  {id:'b',x:70,y:-30,labelRu:'Ткань',labelEn:'Cloth',ignited:false,wornOrCarried:false});
 const open=sessionAct(g,'class:spell:wizard:fireball',undefined,noRoll),choices=classCombatActions(open).filter(a=>a.aim);
 const a=choices.find(a=>a.aim!.ignitions?.join()==='a')!,b=choices.find(a=>a.aim!.ignitions?.join()==='b')!;
 assert.ok(a);assert.ok(b);assert.notEqual(a.aim!.effectKey,b.aim!.effectKey);
 const higher=choices.find(c=>c.aim!.effectKey===a.aim!.effectKey&&c.aim!.slotLevel!==a.aim!.slotLevel);
 assert.ok(higher,'Payment must not be part of effectKey');
 s.obstacles.push({id:'save-cover',kind:'low_wall',x:30,y:0,widthFt:5,heightFt:5,cover:'three_quarters',blocksLineOfEffect:false});
 const withCover=sessionAct(g,'class:spell:wizard:fireball',undefined,noRoll);
 const covered=classCombatActions(withCover).filter(a=>a.aim?.targets.join()==='main'&&!a.aim.fires&&a.aim.slotLevel===3);
 const clear=covered.find(a=>(a.aim!.cover.main??0)===0),shielded=covered.find(a=>a.aim!.cover.main===5);
 assert.ok(clear);assert.ok(shielded);assert.notEqual(clear.aim!.effectKey,shielded.aim!.effectKey);
 const ambiguous=declareSoloFireball(open,'Поджигаю неизвестный предмет') as Session;
 assert.equal(suggested(ambiguous).length,0);
});

test('Clear safe spell declarations resolve one payment, without a second consent step',()=>{
 for(const [locale,command] of [['ru-RU','Бросаю огненный шар за врагов, не задень союзников'],['en-US',"Cast fireball behind the enemies, don't hit allies"]] as const){
  const source=duel(locale),original=structuredClone(source);
  const choices=spokenFireball(source,command)!;
  assert.ok(choices.game.classCombat!.fireballAim!.suggestedActionId);
  assert.equal(choices.castId,undefined);
  const paid=spokenFireball(source,command+(locale==='ru-RU'?', ячейкой 4-го уровня':' using a level 4 slot'))!;
  assert.match(paid.castId!,/:4:standard$/);
  assert.equal(spokenFireball(choices.game,locale==='ru-RU'?'Ячейка 9':'Slot 9')?.castId,undefined);
  assert.equal(spokenFireball(choices.game,'yes')?.castId,undefined);
  assert.deepEqual(source,original);
  source.pilot!.sheet.slots.standard[3]=0;
  assert.match(spokenFireball(source,command)!.castId!,/:3:standard$/);
  assert.equal(spokenFireball(source,command+'?')?.castId,undefined);
 }
});
