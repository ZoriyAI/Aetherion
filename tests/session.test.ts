import {soloFixtureJson} from './fixtures/tactical-state.ts';
import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {createGame,beginEncounter,type Game} from '../src/game.ts'
import {classToArchetype,CLASS_CATALOG} from '../src/classes.ts'
import {startSession,sessionAct,sessionView} from '../src/session.ts'
import {openStore} from '../src/store.ts'
import type {Config} from '../src/contract.ts'
const cfg:Config={heroName:'Эра',setting:'fantasy',tone:'heroic',worldPrompt:'Острова над морем',lines:'',veils:'',locale:'ru-RU',archetype:'CASTER',classId:'wizard',gravityG:0}
function disk(initial:Game){
 const dir=join('.local','test-session-'+randomUUID());mkdirSync(dir,{recursive:true})
 const file=join(dir,'campaign.sqlite')
 const game=openStore(file), db=new DatabaseSync(file)
 db.exec('PRAGMA journal_mode=PERSIST; PRAGMA temp_store=MEMORY')
 const campaign_id=randomUUID(),player_id=randomUUID()
 db.prepare('INSERT INTO campaigns (id,owner,state_version,state) VALUES(?,?,1,?)').run(campaign_id,player_id,soloFixtureJson(campaign_id,initial))
 const request=(action:string,state_version:number)=>({campaign_id,player_id,type:action?'TURN':'RESUME',action,state_version,turn_id:randomUUID()})
 return {game,db,campaign_id,request,file}
}
test('All twelve classes survive the public create, persistence and resume boundary with 18 skills',async()=>{
 const store=openStore(':memory:')
 try{
 for(const {id} of CLASS_CATALOG){
  const req={type:'CREATE',config:{...cfg,classId:id},offline:true,player_id:randomUUID(),campaign_id:randomUUID(),turn_id:randomUUID(),action:'',state_version:0}
  const reply=await store.handle(req)
  assert.equal(reply.view.sheet?.classId,id);assert.equal(reply.view.archetype,classToArchetype(id))
  assert.equal(Object.keys(reply.view.skillSheet).length,18)
  assert.equal(reply.view.gravityG,0);assert.equal(reply.view.seed,undefined)
  assert.deepEqual((await store.handle({...req,type:'RESUME',turn_id:randomUUID()})).view,reply.view)
 }
 }finally{store.close()}
})
test('Lock defers world changes until combat ends. Invalid patches and duplicates do not advance state.',async()=>{
 const scene=beginEncounter(startSession(createGame(cfg)),'low',min=>min)
 const {game,db,campaign_id,request}=disk(scene)
 try{
 const patch={id:randomUUID(),node:'archive',description:{ru:'Прилив ушёл.',en:'The tide receded.'}}
 assert.deepEqual(game.worldPatch(campaign_id,patch),{queued:true,applied:false,version:1})
 assert.throws(()=>game.worldPatch(campaign_id,{...patch,hp:999}))
 assert.equal((await game.handle(request('move',1))).state_version,2)
 assert.equal(db.prepare('SELECT status FROM active_combats').get()?.status,'active')
 const req=request('flee',2)
 const answer=await game.handle(req)
 assert.equal(answer.state_version,3);assert.equal(answer.view.phase,'explore')
 const current=JSON.parse(String(db.prepare('SELECT state FROM campaigns').get()!.state)) as Game
 assert.deepEqual(current.graph.find(n=>n.id==='archive')?.desc,patch.description)
 assert.equal(db.prepare('SELECT status FROM active_combats').get()?.status,'finished')
 assert.equal(db.prepare('SELECT status FROM deferred_patches').get()?.status,'applied')
 assert.equal((await game.handle(req)).result,'duplicate')
 assert.deepEqual(game.worldPatch(campaign_id,patch),{queued:false,applied:false,version:3})
 assert.deepEqual(game.worldPatch(campaign_id,{...patch,id:randomUUID(),node:'unknown'}),{queued:false,applied:false,version:3})
 }finally{db.close();game.close()}
})
test('Archive object rolls survive a disk restart without disclosing or rerolling the stored face',async()=>{
 const scene=startSession(createGame(cfg));scene.node='archive'
 const {game,db,request,file}=disk(scene)
 let store=game
 try{
 const pending=await game.handle(request('object:pick_lock',1))
 assert.ok(pending.view.pendingRoll);assert.equal('face' in pending.view.pendingRoll,false)
 const saved=db.prepare('SELECT server_results_json FROM pending_rolls').get()
 const stored=JSON.parse(String(saved!.server_results_json))
 assert.equal(stored.length,1)
 game.close();store=openStore(file)
 assert.deepEqual((await store.handle(request('',2))).view,pending.view)
 await assert.rejects(store.handle(request('object:loot',2)),/unavailable/)
 const reveal=request('roll',2),answer=await store.handle(reveal)
 assert.equal(answer.view.lastRoll?.face,stored[0]);assert.equal((await store.handle(reveal)).result,'duplicate')
 assert.equal(db.prepare('SELECT COUNT(*) as n FROM processed_turns').get()?.n,2)
 assert.equal(db.prepare('SELECT status FROM pending_rolls').get()?.status,'resolved')
 }finally{db.close();store.close()}
})
test('A strongbox yields exactly once and gravity changes a counterweight push',()=>{
 let s=startSession(createGame(cfg));s.node='archive'
 s=sessionAct(s,'object:pick_lock',undefined,(_lo,hi)=>hi)
 s=sessionAct(s,'roll')
 const coins=s.hero.gold
 s=sessionAct(s,'object:loot')
 assert.equal(s.hero.gold,coins+5);assert.throws(()=>sessionAct(s,'object:loot'))
 s.node='observatory'
 assert.match(sessionAct(sessionAct(s,'object:push',undefined,(_lo,hi)=>hi),'roll').gm,/10 футов/)
 s.config.gravityG=1
 const normal=sessionAct(sessionAct(s,'object:push',undefined,(_lo,hi)=>hi),'roll')
 assert.match(normal.gm,/5 футов/)
 assert.equal(sessionView(normal).actions.some(a=>a.id==='object:push'),false)
})

