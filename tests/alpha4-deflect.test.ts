import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCharacter, classToArchetype } from '../src/classes.ts';
import type { ClassId } from '../src/classes.ts';
import { act, createGame, createBalanceHero, legalActions } from '../src/game.ts';
import { initPilot, type PilotState } from '../src/progression.ts';
import { buildWorldRoster } from '../src/world-roster.ts';
import {randomUUID} from 'node:crypto'
import {mkdirSync,mkdtempSync} from 'node:fs'
import Database from 'better-sqlite3'
import {openStore} from '../src/store.ts'
import type {ClassGame} from '../src/class-actions.ts'
import type {Config} from '../src/contract.ts'
const low=(min:number)=>min,high=(_min:number,max:number)=>max;
function game(id:ClassId,level=1):ClassGame{
 const config:Config={locale:'en-US',setting:'fantasy',strictDnd2024:true,heroName:'Class',archetype:classToArchetype(id),classId:id,speciesId:'dwarf',backgroundId:'sage',tone:'heroic',worldPrompt:'A city of crystal',lines:'',veils:'',scope:'oneshot'};
 const g=initPilot(createGame({...config,worldRoster:buildWorldRoster(config,'class-action-world')},low)) as ClassGame;
 g.pilot!.sheet=buildCharacter({classId:id,level,origin:{speciesId:'dwarf',backgroundId:'sage'}});g.hero.level=level;g.hero.stats={...g.pilot!.sheet.abilities};g.hero.maxHp=g.pilot!.sheet.maxHp;g.hero.hp=g.hero.maxHp;
 g.enemy={name:{ru:'Цель',en:'Target'},hp:1000,maxHp:1000,ac:15,bonus:0,damage:1,phase:1,round:1,zone:0,intent:'strike',stunned:0,mark:0,resistance:0,legendary:0,partialControl:0,difficulty:'low',saveDC:10,cr:0,arena:false,controlPenalty:0,totalDPR:1,legendaryDamage:0};g.phase='combat';g.pilot!.combatSerial=1;return g;
}

const hit=(min:number,max:number)=>max===20?18:min
const noRoll=()=>{throw new Error('Refusing a reaction must not reroll the committed hit')}
const ids=(g:ClassGame)=>legalActions(g).map(a=>a.id)
const focus=(g:ClassGame)=>g.pilot!.sheet.resources.focus.remaining
function duel(extra=false){
 const g=game('monk',6)
 // This Deflect fixture has already expended its independent Sage Shield casting.
 g.pilot!.sheet.resources['magic-initiate-free'].remaining=0
 const e=g.enemy!
 e.bonus=20;e.damageDice={count:1,sides:4,flat:2}
 if(extra)e.minion={name:{ru:'Страж',en:'Guard'},hp:10,maxHp:10,ac:10,bonus:20,damage:3,stunned:0,damageDice:e.damageDice,adjacentToMain:true}
 return g
}
test('A3-P2-01 • no forced expenditure, no packet reroll and no early new turn',()=>{
 const g=duel(),p=act(g,'guard',undefined,hit)
 assert.equal(p.hero.hp,g.hero.hp);assert.equal(p.enemy!.round,1)
 assert.equal(p.deflectWindow?.amount,3);assert.equal(p.reactionUsed,false)
 assert.deepEqual(ids(p),['reaction:deflect','reaction:take-hit'])
 assert.throws(()=>act(p,'attack',undefined,hit),/unavailable/)
 const healed=act(structuredClone(p),'reaction:take-hit',undefined,noRoll)
 assert.equal(healed.hero.hp,g.hero.hp-3);assert.equal(healed.enemy!.round,2)
 assert.equal(healed.deflectWindow,undefined);assert.throws(()=>act(healed,'reaction:deflect'))
})
test('Decline main hit, then deflect minion. Redirect costs exactly one Focus after the choice',()=>{
 const g=duel(true),p=act(g,'guard',undefined,hit),q=act(p,'reaction:take-hit',undefined,hit)
 assert.equal(q.deflectWindow?.after,'minion');assert.equal(q.hero.hp,g.hero.hp-3)
 const r=act(q,'reaction:deflect',undefined,low)
 assert.equal(r.deflectWindow?.stage,'redirect');assert.equal(r.reactionUsed,true)
 assert.equal(focus(r),focus(g));assert.ok(ids(r).includes('reaction:redirect:minion'))
 const kept=act(r,'reaction:keep-focus',undefined,noRoll)
 assert.equal(focus(kept),focus(g));assert.equal(kept.enemy!.minion!.hp,10)
 const redir=act(r,'reaction:redirect:minion',undefined,low)
 assert.equal(focus(redir),focus(g)-1);assert.ok(redir.enemy!.minion!.hp<10)
 assert.equal(redir.hero.hp,g.hero.hp-3);assert.equal(redir.enemy!.round,2)
 assert.equal(redir.reactionUsed,false);assert.equal(redir.deflectWindow,undefined)
})
test('Deflecting a main hit prevents a second reaction in the same round. Residual damage and movement resume once',()=>{
 const g=duel(true);g.enemy!.damageDice={count:1,sides:4,flat:15}
 const x=act(g,'guard',undefined,hit),y=act(x,'reaction:deflect',undefined,hit)
 assert.equal(y.enemy!.round,2);assert.equal(y.deflectWindow,undefined)
 assert.equal(y.hero.hp,g.hero.hp-16+7+Math.floor((g.hero.stats.dex-10)/2)-3)
 const z=act(duel(),'move',undefined,hit);assert.equal(z.deflectWindow?.after,'opportunity')
 const moved=act(act(z,'reaction:deflect',undefined,high),'reaction:keep-focus',undefined,noRoll)
 assert.equal(moved.enemy!.zone,1);assert.equal(moved.enemy!.round,1)
 assert.equal(moved.movementUsed,true);assert.equal(moved.reactionUsed,true)
})
test('Strict measurements do not equip automatic upgrades and radiant packets bypass low-level deflection',()=>{
 const hero=createBalanceHero('STRIKER',6,low,0,{strictDnd2024:true})
 assert.ok(!hero.equipped.some(item=>['blade','cloak'].includes(item)))
 const g=duel();g.enemy!.damage=0;g.enemy!.legendaryDamage=3
 const result=act(g,'guard',undefined,hit)
 assert.equal(result.deflectWindow,undefined);assert.ok(result.hero.hp<g.hero.hp)
})
test('SQLite restores the same pending hit. A stale or duplicate decline cannot inflict the damage twice',async()=>{
 mkdirSync('.local/alpha4',{recursive:true})
 const file=mkdtempSync('.local/alpha4/reaction-')+'/game.sqlite'
 const pending=act(duel(),'guard',undefined,hit)
 const cid=randomUUID(), pid=randomUUID()
 const msg=(type:string,action='')=>({type,campaign_id:cid,player_id:pid,state_version:1,turn_id:randomUUID(),action})
 openStore(file).close()
 const db=new Database(file);db.exec('PRAGMA journal_mode=PERSIST; PRAGMA temp_store=MEMORY;')
 db.prepare('INSERT INTO campaigns(id,owner,state_version,state) VALUES (?,?,?,?)').run(cid,pid,1,JSON.stringify(pending))
 db.close()
 const store=openStore(file)
 try{
  const resumed=await store.handle(msg('RESUME'))
  assert.deepEqual(resumed.view.actions.map((a:{id:string})=>a.id),ids(pending))
  const decline=msg('TURN','reaction:take-hit'),result=await store.handle(decline)
  assert.equal(result.state_version,2)
  assert.equal((await store.handle(decline)).result,'duplicate')
  assert.equal((await store.handle(msg('TURN','reaction:deflect'))).result,'stale')
 }finally{store.close()}
 const check=new Database(file,{readonly:true})
 const row=check.prepare('SELECT state FROM campaigns WHERE id=?').get(cid) as {state:string}
 const saved=JSON.parse(row.state)
 assert.equal(saved.hero.hp,pending.hero.hp-3);assert.equal(saved.enemy.round,2);assert.equal(saved.deflectWindow,undefined)
 check.close()
})
