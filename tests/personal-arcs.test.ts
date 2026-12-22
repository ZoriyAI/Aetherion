import test from 'node:test'
import assert from 'node:assert/strict'
import {createPersonalArc,inferArcMotive,noteArcEvent,personalArcActions,personalArcEpilogue,resolvePersonalArc,type ArcMotive} from '../src/personal-arcs.ts'
const config=(worldPrompt:string,heroName='Another player')=>({heroName,worldPrompt,lines:'',locale:'en-US' as const})
const motives:[ArcMotive,string,string][]=[
 ['whale-song','Небесные киты и паруса из грома. Хочу вернуть песню.','Sky whales and thunder sails. Restore their song.'],
 ['mother-voice','Ищу голос матери в подземном Колодце Эха.','I seek my mother’s voice in an underground echo well.'],
 ['healer-trial','Суд над целительницей, спасавшей детей.','A trial for the healer who saved the children.'],
 ['sister-memory','Ищу память сестры в живом мосту.','Recover my sister’s memory from a living bridge.'],
 ['missing-brother','Ищу брата на станции и оператора шлюза.','Find my brother at the station and identify the airlock operator.']
]
test('five motives are recognized in both languages, independently from the hero name',()=>{
 for(const [motive,ru,en]of motives)for(const prompt of [ru,en]){
  assert.equal(inferArcMotive(prompt),motive)
  const state=createPersonalArc(config(prompt,'Completely unrelated name'))
  assert.equal(state.contract.motive,motive);assert.equal(state.hero_name,'Completely unrelated name')
  assert.ok(state.personal_goal);assert.equal(state.goalAchieved,false)
  for(const ending of Object.values(state.contract.epilogueBranches)){assert.ok(ending.ru.length>20);assert.ok(ending.en.length>20)}
 }
 assert.equal(inferArcMotive('A forest mystery with my own goal.'),'personal-goal')
 assert.equal(createPersonalArc(config('A forest mystery.','Мира')).contract.motive,'personal-goal')
 assert.equal(inferArcMotive('Without a brother at a station. A healer trial.'),'healer-trial')
})
test('generic personal goal preserves the actual player concept and explicit forbidden themes',()=>{
 const state=createPersonalArc({...config('A forest mystery.'),playerConcept:'Recover the stolen family charter',lines:'без моря;без космоса'})
 assert.equal(state.personal_goal,'Recover the stolen family charter');assert.deepEqual(state.forbidden_themes,['без моря','без космоса'])
 assert.ok(personalArcEpilogue(state,{victory:true}).en.includes('Recover the stolen family charter'))
})
test('arc reducers are immutable and require authoritative consistent check results',()=>{
 const initial=createPersonalArc(config(motives[4][2])),before=structuredClone(initial)
 assert.throws(()=>resolvePersonalArc(initial,'arc:brother-lock'),/Authoritative/)
 assert.throws(()=>resolvePersonalArc(initial,'arc:brother-lock',{success:true,total:9}),/contradicts/)
 assert.throws(()=>resolvePersonalArc(initial,'arc:unknown'),/unavailable/)
 const failed=resolvePersonalArc(initial,'arc:brother-lock',{success:false,total:9})
 assert.deepEqual(initial,before)
 assert.equal(failed.state.goal,'open');assert.equal(failed.resolution.status,'fail');assert.equal(failed.resolution.delta_time_min,10);assert.equal(failed.resolution.delta_threat,1);assert.equal(failed.resolution.xp_awarded,0)
 assert.deepEqual(failed.resolution.unlocked_clues,[]);assert.throws(()=>resolvePersonalArc(failed.state,'arc:brother-lock',{success:true,total:20}),/unavailable/)
})
test('Cassandra retains three independent alternatives after both container failures',()=>{
 let state=createPersonalArc(config(motives[4][2]))
 for(const id of ['arc:brother-lock','arc:brother-force'])state=resolvePersonalArc(state,id,{success:false,total:9}).state
 for(const [id,evidence,clue]of [
  ['arc:brother-telemetry',{success:true,total:13},'telemetry'],
  ['arc:brother-witness',{success:true,total:14},'testimony'],
  ['arc:brother-receipt',{paidSupplies:1},'receipt']
 ]as const){
  assert.ok(personalArcActions(state).some(a=>a.id===id))
  const result=resolvePersonalArc(state,id,evidence)
  assert.equal(result.state.goalAchieved,true);assert.ok(result.state.clues.includes(clue));assert.ok(personalArcEpilogue(result.state,{victory:true}).en.includes('Shift 7'))
 }
 assert.throws(()=>resolvePersonalArc(state,'arc:brother-receipt'),/payment/)
 const trade=resolvePersonalArc(state,'arc:brother-receipt',{paidSupplies:1})
 assert.equal(trade.resolution.status,'success_at_cost');assert.deepEqual(trade.resolution.consumed_resources,[{resource:'supplies',amount:1}])
})
test('failed mother tuning never awards XP or falsely completes the goal',()=>{
 const state=createPersonalArc(config(motives[1][1]))
 const result=resolvePersonalArc(state,'arc:mother-align',{success:false,total:9})
 assert.equal(result.state.goalAchieved,false);assert.equal(result.resolution.xp_awarded,0);assert.equal(result.resolution.delta_time_min,10);assert.equal(result.resolution.delta_threat,1)
 assert.match(result.narration.ru,/треск/);assert.doesNotMatch(result.narration.ru,/Кольца совпадают/)
 const compromise=resolvePersonalArc(result.state,'arc:mother-plate',{paidSupplies:1})
 assert.equal(compromise.state.goal,'compromised');assert.match(personalArcEpilogue(compromise.state,{victory:true}).ru,/личном кристалле/)
 assert.throws(()=>resolvePersonalArc(result.state,'arc:mother-refugees'),/rescue/)
 assert.equal(resolvePersonalArc(result.state,'arc:mother-refugees',{refugeesRescued:true}).state.goalAchieved,true)
})
test('failed witness opens a lead, not forged court evidence; physical sample independently acquits',()=>{
 let state=createPersonalArc(config(motives[2][2]))
 const result=resolvePersonalArc(state,'arc:healer-witness',{success:false,total:9});state=result.state
 assert.equal(result.resolution.delta_threat,1);assert.ok(state.clues.includes('ledger-lead'));assert.ok(!personalArcActions(state).some(a=>a.id==='arc:healer-acquit'))
 state=resolvePersonalArc(state,'arc:healer-sample',{success:true,total:13}).state
 const acquit=resolvePersonalArc(state,'arc:healer-acquit').state
 const exile=resolvePersonalArc(state,'arc:healer-exile').state
 assert.match(personalArcEpilogue(acquit,{victory:true}).en,/acquits/);assert.match(personalArcEpilogue(exile,{victory:true}).en,/exiles/)
 assert.match(personalArcEpilogue(createPersonalArc(config(motives[2][2])),{victory:false}).en,/execution/)
})
test('sister bargain failure has its own memory cost; illusion requires an actual spell cast',()=>{
 let state=createPersonalArc(config(motives[3][2]))
 const result=resolvePersonalArc(state,'arc:sister-bargain',{success:false,total:13});state=result.state
 assert.equal(result.resolution.historyPenalty,1);assert.equal(state.historyPenalty,1);assert.equal(state.goalAchieved,false);assert.doesNotMatch(result.narration.ru,/Командор|Эхо/)
 assert.throws(()=>resolvePersonalArc(state,'arc:sister-pattern'),/spell cast/)
 const restored=resolvePersonalArc(state,'arc:sister-pattern',{spellCast:'minor-illusion'}).state
 assert.equal(restored.goalAchieved,true);assert.match(personalArcEpilogue(restored,{victory:true}).en,/memory intact/)
 const bypass=resolvePersonalArc(state,'arc:sister-rope',{success:true,total:14}).state
 assert.equal(bypass.goal,'compromised');assert.match(personalArcEpilogue(bypass,{victory:true}).en,/cost/)
})
test('whale tuning failure unlocks bearing with threat and supports different ending choices',()=>{
 const initial=createPersonalArc(config(motives[0][2]))
 const failed=resolvePersonalArc(initial,'arc:song-tune',{success:false,total:9})
 assert.deepEqual(failed.resolution.unlocked_clues,['jammer']);assert.equal(failed.resolution.delta_threat,1)
 const distorted=resolvePersonalArc(failed.state,'arc:song-release').state
 assert.equal(distorted.goal,'compromised')
 const mercy=resolvePersonalArc(failed.state,'arc:song-mercy',{success:true,total:14}).state
 assert.equal(mercy.goalAchieved,true);assert.match(personalArcEpilogue(mercy,{victory:true}).en,/spared/)
 const tuned=resolvePersonalArc(initial,'arc:song-tune',{success:true,total:14}).state
 assert.equal(resolvePersonalArc(tuned,'arc:song-release').state.goalAchieved,true)
 assert.notDeepEqual(personalArcEpilogue(distorted,{victory:true}),personalArcEpilogue(mercy,{victory:true}))
})
test('existing object events update evidence without time, threat or XP side effects',()=>{
 let mother=createPersonalArc(config(motives[1][2]))
 mother=noteArcEvent(mother,'align_failed');assert.equal(mother.goalAchieved,false);assert.deepEqual(mother.clues,[])
 mother=noteArcEvent(mother,'align_succeeded');assert.equal(mother.goalAchieved,true)
 assert.deepEqual(noteArcEvent(mother,'align_succeeded'),mother,'event observation is idempotent')
 let brother=createPersonalArc(config(motives[4][2]))
 brother=noteArcEvent(noteArcEvent(brother,'lockpick_failed'),'force_failed')
 assert.equal(brother.goalAchieved,false)
 for(const id of ['arc:brother-telemetry','arc:brother-witness','arc:brother-receipt'])assert.ok(personalArcActions(brother).some(a=>a.id===id))
 assert.equal(noteArcEvent(brother,'lock_opened').goalAchieved,true)
 assert.deepEqual(noteArcEvent(brother,'counterweight_moved'),brother,'counterweight does not invent a personal clue')
})
test('personal arc actions respect node ownership and stop after a completed personal resolution',()=>{
 const state=createPersonalArc(config(motives[4][2]))
 assert.deepEqual(personalArcActions(state,'archive').map(a=>a.id),['arc:brother-lock','arc:brother-force'])
 const resolved=resolvePersonalArc(state,'arc:brother-telemetry',{success:true,total:13}).state
 assert.deepEqual(personalArcActions(resolved),[])
})
