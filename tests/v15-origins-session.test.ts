import test from 'node:test';
import assert from 'node:assert/strict';
import { CLASS_CATALOG, classToArchetype, type ClassId } from '../src/classes.ts';
import { createBalanceHero, beginEncounter } from '../src/game.ts';
import { startSession, sessionAct, sessionView, type Session } from '../src/session.ts';
import { buildWorldRoster } from '../src/world-roster.ts';
import type { Config } from '../src/contract.ts';
import type { RNG } from '../src/game.ts';
const low:RNG=min=>min;
const high:RNG=(_min,max)=>max;
function combat(classId:ClassId,level=3,tier:'low'|'boss'='low'):Session{
 const cfg:Config={locale:'en-US',setting:'fantasy',heroName:'Integration',classId,archetype:classToArchetype(classId),speciesId:'dwarf',backgroundId:'sage',scope:'oneshot',tone:'heroic',worldPrompt:'A city grown from resonant crystal',lines:'',veils:''};
 cfg.worldRoster=buildWorldRoster(cfg,`session-${classId}`);
 const g=startSession(createBalanceHero(cfg.archetype,level,low,0,cfg));
 return beginEncounter(g,tier,low) as Session;
}
const ids=(g:Session)=>sessionView(g).actions.map(a=>a.id);
function doAction(g:Session,id:string,rng:RNG=low){assert.ok(ids(g).includes(id),`Missing ${id}: ${ids(g).join(',')}`);return sessionAct(g,id,undefined,rng);}
function resolve(g:Session,rng:RNG=low){return g.pending?doAction(g,'roll',rng):g;}
test('all twelve real session combats expose their own sources and reject legacy role skill grants',()=>{
 for(const def of CLASS_CATALOG){let g=combat(def.id);const choices=ids(g);assert.ok(choices.includes('attack'));assert.ok(!choices.includes('skill'));assert.ok(!choices.includes('guiding-bolt'));assert.ok(!choices.includes('second-wind'));assert.throws(()=>sessionAct(g,'skill',undefined,low),/unavailable/i);
  const source=g;g=resolve(doAction(g,'attack'));assert.equal(g.version,source.version+2);assert.deepEqual(sessionView(JSON.parse(JSON.stringify(g)) as Session),sessionView(g));assert.equal(source.pending,undefined);assert.equal(g.buffs.summon,0);
 }
});
test('class-specific spell attacks and saves resolve through committed session rolls with real enemy save bonuses',()=>{
 const cases:[ClassId,string][]=[['bard','vicious-mockery'],['cleric','sacred-flame'],['sorcerer','fire-bolt'],['warlock','eldritch-blast'],['wizard','fire-bolt']];
 for(const [id,spell]of cases){let g=combat(id);if(id!=='bard')g=doAction(g,'class:equipment:stow-weapon');const action=`class:spell:${id}:${spell}`;g=doAction(g,action);assert.ok(g.pending);const saved=JSON.parse(JSON.stringify(g)) as Session;assert.deepEqual(sessionView(saved),sessionView(g));
  if(['bard','cleric'].includes(id)){assert.ok(g.classCombat?.pending?.kind==='save');assert.ok(!ids(g).some(a=>a.startsWith('inspiration-reroll')));assert.ok(!ids(g).includes('reveal-roll'));}
  g=resolve(saved);assert.equal(g.pending,undefined);assert.ok(g.lastRoll);assert.ok(g.enemy||g.phase==='explore');
 }
});
test('Barbarian Rage, Ranger mark, Monk bonus attacks and Rogue Cunning Action run through sessionAct',()=>{
 let barbarian=combat('barbarian');barbarian=doAction(barbarian,'class:barbarian:rage');assert.ok(barbarian.pilot!.sheet.active.rage);assert.equal(barbarian.pilot!.sheet.resources.rage.remaining,2);assert.ok(ids(barbarian).includes('attack'));barbarian=resolve(doAction(barbarian,'attack'));
 let ranger=combat('ranger');const hp=ranger.enemy!.hp;ranger=doAction(ranger,'class:ranger:hunters-mark');assert.equal(ranger.pilot!.sheet.resources['hunters-mark-free'].remaining,1);assert.equal(ranger.enemy!.hp,hp);ranger=resolve(doAction(ranger,'attack'));assert.equal(ranger.enemy!.hp,hp);
 let monk=combat('monk');monk=doAction(monk,'move');const monkEnemyHp=monk.enemy!.hp;monk=resolve(doAction(monk,'class:monk:flurry-of-blows'));assert.equal(monk.enemy!.hp,monkEnemyHp);assert.equal(monk.pilot!.sheet.resources.focus.remaining,2);assert.ok(ids(monk).includes('attack'));
 let rogue=combat('rogue');const round=rogue.enemy!.round;rogue=doAction(rogue,'class:rogue:dash');assert.equal(rogue.enemy!.round,round);assert.ok(rogue.bonusUsed);assert.equal(rogue.buffs.summon,0);
});
test('Druid conjures Produce Flame with a Bonus Action before a real spell attack',()=>{
 let g=combat('druid');assert.ok(!ids(g).includes('class:spell:druid:produce-flame'));g=doAction(g,'class:equipment:stow-weapon');g=doAction(g,'class:druid:produce-flame');assert.ok(g.bonusUsed);g=doAction(g,'class:spell:druid:produce-flame');assert.equal(g.pending!.kind,'class:produce-flame');g=resolve(g);assert.equal(g.pending,undefined);
});
test('Fighter and Paladin recover damage from real enemy attacks using their own feature resources',()=>{
 for(const [id,feature,resource]of [['fighter','second-wind','second-wind'],['paladin','lay-on-hands','lay-on-hands']] as const){let g=combat(id);g=doAction(g,'guard',(min,max)=>max===20?19:min);if(g.shieldWindow)g=doAction(g,'reaction:take-hit');assert.ok(g.hero.hp<g.hero.maxHp&&g.hero.hp>0);const before=g.hero.hp,remaining=g.pilot!.sheet.resources[resource].remaining;g=doAction(g,`class:${id}:${feature}`);assert.ok(g.hero.hp>before);assert.ok(g.pilot!.sheet.resources[resource].remaining<remaining);assert.ok(ids(g).includes('attack'));}
});
test('Action Surge preserves the first real Attack action and actual slots reset admission on the next turn',()=>{
 let fighter=combat('fighter');const round=fighter.enemy!.round;fighter=doAction(fighter,'class:fighter:action-surge');fighter=resolve(doAction(fighter,'attack'));assert.equal(fighter.enemy!.round,round);fighter=resolve(doAction(fighter,'attack'));assert.equal(fighter.enemy!.round,round+1);
 let cleric=combat('cleric');cleric=doAction(cleric,'class:equipment:stow-weapon');const slots=cleric.pilot!.sheet.slots.standard[0];cleric=resolve(doAction(cleric,'class:spell:cleric:guiding-bolt'));assert.equal(cleric.pilot!.sheet.slots.standard[0],slots-1);cleric=doAction(cleric,'class:spell:cleric:guiding-bolt');assert.equal(cleric.pilot!.sheet.slots.standard[0],slots-2);assert.ok(cleric.pending);
});
test('a real critical melee hit opens the immediate Divine Smite window through sessionAct',()=>{
 let g=combat('paladin',3,'boss');
 while(g.enemy!.zone!==0){if(ids(g).includes('move'))g=doAction(g,'move');if(g.enemy!.zone!==0)g=doAction(g,'guard');}
 const uses=g.pilot!.sheet.resources['divine-smite-free'].remaining;g=doAction(g,'attack',high);assert.equal(g.pending!.face,20);g=resolve(g);assert.ok(g.classCombat!.smiteWindow?.critical);assert.deepEqual(ids(g).sort(),['class:end-turn','class:paladin:divine-smite'].sort());
 const before=g.enemy!.hp;g=doAction(g,'class:paladin:divine-smite');assert.equal(g.pilot!.sheet.resources['divine-smite-free'].remaining,uses-1);assert.ok(!g.enemy||g.enemy.hp<before);assert.equal(g.classCombat?.smiteWindow,undefined);
});
