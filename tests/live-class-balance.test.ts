import test from 'node:test'
import assert from 'node:assert/strict'
import {CLASS_CATALOG} from '../src/classes.ts'
import {sessionView} from '../src/session.ts'
import {createBalanceEncounter} from '../src/game.ts'
import type {Game,RNG} from '../src/game.ts'
import {createClassBalanceAdapter,outcomeSummary,runTrial,seededRng,wilson95,type Status} from '../scripts/live-balance.ts'
import {aggregateLiveBalance} from '../scripts/aggregate-live-balance.ts'

test('all twelve live class fixtures initialize L1–L8 before initiative with earned selections',()=>{
 for(const definition of CLASS_CATALOG)for(let level=1;level<=8;level++){
  const adapter=createClassBalanceAdapter(definition.id,level,'boss'),g=adapter.create(seededRng(20261222+level)),v=sessionView(g)
  assert.equal(v.sheet?.classId,definition.id)
  assert.equal(v.sheet?.totalLevel,level)
  assert.equal(v.sheet?.pendingFeats.length,0,`${definition.id} L${level} has an unresolved ASI`)
  assert.equal(v.sheet?.pendingSubclass.length,0)
  assert.equal(v.sheet?.classes.length,1)
  assert.equal(v.sheet?.classes[0].level,level)
  assert.equal(g.enemy?.difficulty,'boss')
  assert.deepEqual(adapter.actions(g).map(a=>a.id).sort(),sessionView(g).actions.map(a=>a.id).sort(),'The narrow action reader must preserve the complete admitted combat command set')
  assert.equal(v.sheet?.origin.speciesId,'human')
  assert.ok(v.sheet?.origin.humanFeatId)
 }
})

test('every attempted outcome remains in the denominator and unavailable attempts block completeness',()=>{
 const counts:Record<Status,number>={won:2,lost:3,diversion:4,timeout:5,'no-result':6,error:7,unavailable:8}
 const s=outcomeSummary(counts,35)
 assert.equal(s.attempted,27);assert.equal(s.completed,9);assert.equal(s.unresolved,18)
 assert.equal(s.winRate,2/27);assert.equal(s.completedWinRate,2/9);assert.equal(s.verificationComplete,false)
 assert.ok(s.wilson95&&s.wilson95[0]<=2/27&&s.wilson95[1]>=2/27)
 assert.throws(()=>outcomeSummary(counts,34),/partition/)
 assert.equal(outcomeSummary({won:2,lost:1,diversion:1,timeout:0,'no-result':0,error:0,unavailable:0},4).verificationComplete,true)
})

function fixedAdapter(change:(g:Game)=>Game,available=true){return {
 create:(rng:RNG)=>{const g=createBalanceEncounter('STRIKER',1,'moderate',rng);g.hero.hp=g.hero.maxHp;g.phase='combat';return g},
 actions:()=>available?[{id:'attack',label:'Attack'}]:[],act:change
}}
test('the real trial loop counts terminal win/loss/diversion/error/unavailable and exactly 300 limit steps',()=>{
 const outcomes:[Status,ReturnType<typeof fixedAdapter>][]=[
  ['won',fixedAdapter(g=>({...g,enemy:undefined,flags:[...g.flags,'warden']}))],
  ['lost',fixedAdapter(g=>({...g,phase:'epilogue'}))],
  ['diversion',fixedAdapter(g=>({...g,enemy:undefined}))],
  ['no-result',fixedAdapter(g=>g,false)],
  ['error',fixedAdapter(()=>{throw new Error('Isolated fixture transition failure')})],
  ['timeout',fixedAdapter(g=>g)]
 ]
 for(const [expected,adapter]of outcomes){const result=runTrial(adapter,42,'live',300);assert.equal(result.status,expected);if(expected==='timeout')assert.equal(result.steps,300)}
 for(const [expected,adapter]of outcomes.filter(([status])=>['won','lost','diversion'].includes(status)))assert.equal(runTrial(adapter,42,'live',1).status,expected,'A terminal outcome on exactly the action limit must retain its classification')
 const unavailable=fixedAdapter(g=>g);unavailable.create=rng=>({...createBalanceEncounter('STRIKER',1,'moderate',rng),enemy:undefined})
 assert.equal(runTrial(unavailable,42,'live',300).status,'unavailable')
 const adapter=createClassBalanceAdapter('fighter',1,'moderate'),first=runTrial(adapter,20261222,'live',300),again=runTrial(adapter,20261222,'live',300)
 assert.deepEqual(first,again,'Same engine, class and seed produce the same complete trace')
 assert.ok(first.totalDraws>=first.initializationDraws&&first.initializationDraws>0)
})

test('retained primary reports aggregate exactly, reject lost cells/incorrect intervals, and keep drift as HOLD',()=>{
 const rows=CLASS_CATALOG.flatMap(c=>[1,2,3,4,5,6,7,8].map(level=>({seed:20261222,cohort:'class-v15',identity:c.id,level,difficulty:'boss',requested:50,attempted:50,outcomes:{won:20,lost:20,diversion:10,timeout:0,'no-result':0,error:0,unavailable:0},winRate:.4,wilson95:wilson95(20,50),target:[.45,.73] as [number,number],pointEstimateWithinTarget:false,roundOneDowns:0,roundOneDownTrials:0,deathEntries:0,actions:{attack:60},initialState:{fixture:true}})))
 const shard={sourceHashes:{'src/game.ts':'a'.repeat(64)},sourceUnchanged:true,configuration:{runs:50,seeds:[20261222],levels:[1,2,3,4,5,6,7,8],difficulties:['boss'],cohorts:['class-v15'],classIds:CLASS_CATALOG.map(c=>c.id),maxSteps:300,policy:'live'},rows}
 const result=aggregateLiveBalance([shard],['artifacts/isolated-primary.json'])
 assert.equal(result.totals.won,1920);assert.equal(result.nonVictories,2880);assert.equal(result.configuration.requested,4800)
 assert.deepEqual(result.intervals,{below95:0,above95:0,overlaps95:96,unavailable:0})
 assert.ok(result.rows.every(row=>!Object.hasOwn(row,'initialState')))
 assert.equal(result.measurementStatus,'PASS')
 const legacyRows=rows.map(row=>({...row,outcomes:{...row.outcomes,lost:18,stabilized_defeat_0hp:2}}))
 const legacy=aggregateLiveBalance([{...shard,rows:legacyRows}],['artifacts/old-stable-format.json'])
 assert.equal(legacy.totals.lost,1920);assert.equal(legacy.stabilizedDefeats,192);assert.equal(legacy.completed,4800)
 assert.equal(legacy.rows[0].outcomes.lost,18,'Original evidence remains unchanged')
 const currentRows=rows.map(row=>({...row,stabilizedDefeats:2}))
 const current=aggregateLiveBalance([{...shard,rows:currentRows}],['artifacts/current-subset-format.json'])
 assert.deepEqual(current.totals,legacy.totals);assert.equal(current.stabilizedDefeats,192);assert.equal(current.completed,4800)
 assert.throws(()=>aggregateLiveBalance([{...shard,rows:rows.map(row=>({...row,stabilizedDefeats:21}))}],['artifacts/invalid-subset.json']),/subset/)
 assert.equal(aggregateLiveBalance([{...shard,sourceUnchanged:false}],['artifacts/isolated-primary.json']).measurementStatus,'HOLD')
 assert.throws(()=>aggregateLiveBalance([{...shard,rows:rows.slice(1)}],['artifacts/isolated-primary.json']),/complete/)
 assert.throws(()=>aggregateLiveBalance([{...shard,rows:[...rows,rows[0]]}],['artifacts/isolated-primary.json']),/Duplicate/)
 const incorrect=structuredClone(rows);incorrect[0].wilson95=[0,1]
 assert.throws(()=>aggregateLiveBalance([{...shard,rows:incorrect}],['artifacts/isolated-primary.json']),/interval/)
 assert.throws(()=>aggregateLiveBalance([shard],['/absolute-primary.json']),/relative/)
})
