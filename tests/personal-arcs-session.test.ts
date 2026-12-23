import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {createGame,type RNG} from '../src/game.ts'
import {startSession,sessionAct,sessionView,type Session} from '../src/session.ts'
import {buildWorldRoster} from '../src/world-roster.ts'
import {classToArchetype,type ClassId} from '../src/classes.ts'
import {openStore} from '../src/store.ts'
import type {Config} from '../src/contract.ts'
const low:RNG=lo=>lo,high:RNG=(_lo,hi)=>hi
function fresh(prompt:string,classId:ClassId='wizard',locale:Config['locale']='en-US'){
 const cfg:Config={heroName:'Independent hero',worldPrompt:prompt,locale,classId,speciesId:'human',backgroundId:'sage',originBonuses:{con:2,int:1},culturePath:'defy',setting:'fantasy',archetype:classToArchetype(classId),tone:'heroic',lines:'',veils:'',scope:'oneshot',worldId:randomUUID()}
 cfg.worldRoster=buildWorldRoster(cfg,cfg.worldId!)
 return startSession(createGame(cfg))
}
function travel(source:Session,target:string){
 let g=source;const start=g.node,queue=[[start]],seen=new Set([start]);let route:string[]|undefined
 while(queue.length){const path=queue.shift()!,id=path.at(-1)!;if(id===target){route=path;break}for(const n of g.graph.find(n=>n.id===id)?.links||[]){if(!seen.has(n)&&(n!=='spire'||target==='spire')){seen.add(n);queue.push([...path,n])}}}
 assert.ok(route,'route exists to '+target)
 for(const next of route.slice(1)){assert.ok(sessionView(g).actions.some(a=>a.id==='travel:'+next),'travel offered to '+next);g=sessionAct(g,'travel:'+next,undefined,high)}
 return g
}
function check(source:Session,id:string,rng:RNG){let g=sessionAct(source,id,undefined,rng);assert.ok(g.pending);g=sessionAct(g,'reveal-roll',undefined,rng);assert.ok(g.pending?.revealed);return sessionAct(g,'accept-roll',undefined,rng)}
test('Cassandra actual object failures preserve three executable clue entrances and objective',()=>{
 const initial=travel(fresh('Find my brother at the station and identify the airlock operator.'),'archive')
 let g=check(initial,'object:pick_lock',low)
 assert.equal(g.objects!.archive!.locked,true);assert.equal(g.turnResolution!.delta_time_min,10);assert.equal(g.turnResolution!.delta_threat,1);assert.equal(g.turnResolution!.xp_awarded,0)
 g=check(g,'object:force',low);assert.equal(g.objects!.archive!.locked,true)
 assert.deepEqual(g.personalArc!.attemptedActions,['arc:brother-lock','arc:brother-force'])
 const failed=g
 for(const [node,id,rng]of [['observatory','arc:brother-telemetry',high],['market','arc:brother-witness',high],['forge','arc:brother-receipt',high]]as const){
  let branch=travel(failed,node);const beforeSupplies=branch.hero.supplies
  assert.ok(sessionView(branch).actions.some(a=>a.id===id))
  branch=id==='arc:brother-receipt'?sessionAct(branch,id):check(branch,id,rng)
  assert.equal(branch.personalArc!.goalAchieved,true);assert.match(sessionView(branch).objective,/Personal goal achieved/)
  if(id==='arc:brother-receipt')assert.equal(branch.hero.supplies,beforeSupplies-1)
  assert.throws(()=>sessionAct(branch,id),/unavailable|Unavailable/)
 }
 const service=travel(failed,'forge'),start=service.minutes
 const done=sessionAct(service,'arc:brother-service');assert.equal(done.minutes-start,10);assert.equal(done.personalArc!.goalAchieved,true)
})
test('arc hidden check survives JSON, reveal and Inspiration reroll, with one final authoritative result',()=>{
 let g=travel(fresh('Find my brother at the station and identify the airlock operator.'),'observatory')
 g=sessionAct(g,'arc:brother-telemetry',undefined,low)
 const pending=structuredClone(g.pending),before=g.minutes;const publicView=sessionView(g)
 assert.equal(publicView.lastRoll,undefined);assert.equal((publicView as unknown as Record<string,unknown>).pending,undefined)
 const encoded=JSON.stringify(publicView);assert.ok(!encoded.includes('worldFactBinding'));assert.ok(!encoded.includes('epilogueBranches'));assert.ok(!encoded.includes('keyNpcs'));assert.ok(!encoded.includes('alternativePaths'));assert.equal(publicView.personalArc?.clues.length,0)
 g=JSON.parse(JSON.stringify(g));assert.deepEqual(g.pending,pending)
 g=sessionAct(g,'reveal-roll');assert.equal(g.lastRoll!.face,1);assert.equal(g.minutes,before);assert.ok(sessionView(g).actions.some(a=>a.id==='inspiration-reroll'))
 g=sessionAct(g,'inspiration-reroll',undefined,high)
 assert.equal(g.lastRoll!.face,20);assert.equal(g.hero.inspiration,false);assert.equal(g.pending,undefined);assert.equal(g.personalArc!.goalAchieved,true)
 assert.throws(()=>sessionAct(g,'inspiration-reroll'),/unavailable|Unavailable/)
 const restored=JSON.parse(JSON.stringify(g));assert.deepEqual(sessionView(restored).personalArc,sessionView(g).personalArc)
})
test('mother align failure stays failure and real alternate payment records a distinct outcome',()=>{
 let g=travel(fresh('I seek my mother’s voice in the underground Echo Well.'),'observatory'),xp=g.xp,minutes=g.minutes
 g=check(g,'align',low)
 assert.equal(g.personalArc!.goalAchieved,false);assert.equal(g.xp,xp);assert.equal(g.minutes-minutes,10);assert.ok(g.lastRoll&&!g.lastRoll.success);assert.equal(g.turnResolution!.status,'fail');assert.equal(g.turnResolution!.xp_awarded,0);assert.equal(g.turnResolution!.delta_time_min,10);assert.equal(g.turnResolution!.delta_threat,1)
 g=travel(g,'market');g=sessionAct(g,'arc:mother-plate')
 assert.equal(g.personalArc!.goal,'compromised');assert.match(sessionView(g).objective,/Personal resolution recorded/)
})
test('actual wizard cantrip creates the sister pattern without rolling, and suppression/source are enforced',()=>{
 const initial=travel(fresh('Recover my sister’s memory from a living bridge.'),'observatory')
 assert.ok(sessionView(initial).actions.some(a=>a.id==='cast:minor-illusion'))
 const before=initial.minutes,slots=structuredClone(initial.pilot!.sheet.spellcasting),g=sessionAct(initial,'cast:minor-illusion',undefined,()=>{throw new Error('Illusion must not roll')})
 assert.equal(g.pending,undefined);assert.equal(g.personalArc!.goalAchieved,true);assert.equal(g.illusion!.kind,'image');assert.equal(g.illusion!.sourceClass,'wizard');assert.equal(g.illusion!.expiresAtMinute-g.illusion!.createdAtMinute,1);assert.ok(Math.abs(g.minutes-before-0.1)<1e-8);assert.deepEqual(g.pilot!.sheet.spellcasting,slots)
 const blocked=structuredClone(initial);blocked.flags.push('antimagic');assert.ok(!sessionView(blocked).actions.some(a=>a.id==='cast:minor-illusion'));assert.throws(()=>sessionAct(blocked,'cast:minor-illusion'),/unavailable|Unavailable/)
 const unlearned=structuredClone(initial);unlearned.classCombat!.loadout.wizard=[];assert.throws(()=>sessionAct(unlearned,'cast:minor-illusion'),/unavailable|Unavailable/)
 const missingMaterial=structuredClone(initial);missingMaterial.pilot!.sheet.equipment!.material=undefined;assert.ok(!sessionView(missingMaterial).actions.some(a=>a.id==='cast:minor-illusion'));assert.throws(()=>sessionAct(missingMaterial,'cast:minor-illusion'),/unavailable|Unavailable/)
 const silent=structuredClone(initial);silent.flags.push('silence');assert.ok(sessionView(silent).actions.some(a=>a.id==='cast:minor-illusion'),'2024 Minor Illusion has S+M, without V')
 const fighter=travel(fresh('Recover my sister’s memory from a living bridge.','fighter'),'observatory');assert.ok(!sessionView(fighter).actions.some(a=>a.id==='cast:minor-illusion'))
})
test('a real lethal encounter yields personal epilogue and clears active personal objectives',()=>{
 let g=travel(fresh('Find my brother at the station and identify the airlock operator.'),'forge')
 g=sessionAct(g,'arc:brother-service');g=sessionAct(g,'fight',undefined,high)
 for(let n=0;n<100&&g.phase!=='epilogue';n++){
  const actions=sessionView(g).actions
  const id=g.pending?'roll':g.phase==='death'?'death-save':actions.some(a=>a.id==='dodge')?'dodge':actions.find(a=>a.id==='guard')?.id
  assert.ok(id,'a legal defensive or death-saving action exists')
  g=sessionAct(g,id,undefined,g.phase==='death'?low:high)
 }
 assert.equal(g.phase,'epilogue');assert.match(g.outcome!,/brother.*found alive|brother is found alive/i);assert.match(g.outcome!,/operator/);assert.ok(g.flags.includes('personal-arc-epilogue'))
 const v=sessionView(g);assert.equal(v.objective,v.outcome);assert.ok(!v.actions.some(a=>a.id.startsWith('arc:')))
})
test('real store Session0/prepare/forge/check/restart/duplicate persists personal resolution without hidden facts in view',async()=>{
 const dir=join('.local','personal-arcs-store-'+randomUUID());mkdirSync(dir,{recursive:true});const path=join(dir,'qa.sqlite')
 let store=openStore(path);const campaign_id=randomUUID(),player_id=randomUUID();let version=0
 const req=(type:string,extra:Record<string,unknown>={})=>({type,campaign_id,player_id,turn_id:randomUUID(),state_version:version,action:'',...extra})
 try{
  const created=await store.draft(req('SESSION_CREATE',{locale:'en-US',player_count:1,config:{worldFirst:true,locale:'en-US',worldPrompt:'Find my brother at an engineering station and identify its airlock operator.',tone:'heroic',scope:'oneshot',lines:'',veils:''}}))
  const prepared=await store.draft(req('PREPARE_WORLD',{config:created.config,offline:true}))
  const hero={...prepared.config,heroName:'Protocol hero',classId:'wizard',speciesId:'human',backgroundId:'sage',culturePath:'defy',originBonuses:{con:2,int:1},abilityMode:'standard'}
  let reply=await store.handle(req('FORGE',{config:hero,offline:true}));version=reply.state_version
  assert.equal(reply.view.personalArc!.goalAchieved,false)
  const step=async(id:string)=>{reply=await store.handle(req('TURN',{action:id}));version=reply.state_version;return reply}
  async function moveTo(role:string){
   const nodes=reply.view.nodes,current=nodes.find(n=>n.current)!.id,target=nodes.find(n=>n.id===role)!.id,queue=[[current]],seen=new Set([current]);let route:string[]|undefined
   while(queue.length){const path=queue.shift()!,id=path.at(-1)!;if(id===target){route=path;break}for(const next of nodes.find(n=>n.id===id)!.links){if(!seen.has(next)&&next!=='spire'){seen.add(next);queue.push([...path,next])}}}
   assert.ok(route);for(const id of route.slice(1))await step('travel:'+id)
  }
  await moveTo('observatory');await step('arc:brother-telemetry');assert.ok(reply.view.pendingRoll)
  const db=new DatabaseSync(path);db.exec('PRAGMA journal_mode=PERSIST; PRAGMA temp_store=MEMORY');const read=()=>JSON.parse(String(db.prepare('SELECT state FROM campaigns WHERE id=?').get(campaign_id)!.state)) as Session
  const hidden=read().pending!.face;assert.equal(reply.view.lastRoll,undefined)
  store.close();store=openStore(path);reply=await store.handle(req('RESUME'));version=reply.state_version;assert.equal(read().pending!.face,hidden)
  await step('reveal-roll');assert.equal(reply.view.lastRoll!.face,hidden);await step('accept-roll')
  if(!reply.view.personalArc!.goalAchieved){await moveTo('forge');const command=req('TURN',{action:'arc:brother-service'});reply=await store.handle(command);version=reply.state_version;const before=read();const duplicated=await store.handle(command);assert.equal(duplicated.result,'duplicate');assert.deepEqual(read(),before)}
  assert.equal(reply.view.personalArc!.goalAchieved,true)
  const saved=read().personalArc!;assert.ok(saved.contract.worldFactBinding.en);assert.ok(saved.contract.keyNpcs.length)
  assert.ok(!JSON.stringify(reply.view).includes('worldFactBinding'));assert.ok(!JSON.stringify(reply.view).includes('epilogueBranches'))
  store.close();store=openStore(path);const resumed=await store.handle(req('RESUME'));assert.equal(resumed.view.personalArc!.goalAchieved,true);assert.equal(read().personalArc!.goalAchieved,true);db.close()
 }finally{store.close()}
})

test('three audited motives reach distinct personal outcomes through real scene actions',()=>{
 const whale=travel(fresh('Sky whales and thunder sails. Restore their song.'),'observatory')
 const tuned=check(whale,'arc:song-tune',high),damaged=check(whale,'arc:song-tune',low)
 const clear=sessionAct(travel(tuned,'spire'),'arc:song-release'),distorted=sessionAct(travel(damaged,'spire'),'arc:song-release')
 assert.equal(clear.personalArc!.goal,'achieved');assert.equal(distorted.personalArc!.goal,'compromised')
 const mother=travel(fresh('Find my mother’s voice in the underground Echo Well.'),'observatory')
 assert.equal(check(mother,'arc:mother-align',high).personalArc!.goal,'achieved')
 assert.equal(sessionAct(travel(mother,'market'),'arc:mother-plate').personalArc!.goal,'compromised')
 const healer=travel(fresh('A trial for the healer who saved the children.'),'forge')
 const evidence=travel(check(healer,'arc:healer-sample',high),'spire')
 const acquitted=sessionAct(evidence,'arc:healer-acquit'),exiled=sessionAct(evidence,'arc:healer-exile')
 assert.equal(acquitted.personalArc!.goal,'achieved');assert.equal(exiled.personalArc!.goal,'compromised')
 assert.notDeepEqual(acquitted.personalArc,exiled.personalArc)
})

test('escalated threat preserves the core emergency objective ahead of the personal goal',()=>{
 let g=fresh('Find my brother at the station and identify the airlock operator.')
 const personal=sessionView(g).objective
 for(const node of ['harbor','archive','market','forge','observatory','sanctuary']){g=travel(g,node);g=check(g,'search',low)}
 assert.equal(g.clock,6)
 assert.notEqual(sessionView(g).objective,personal)
 assert.ok(!sessionView(g).objective.includes('Personal clues found:'))
})
