import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import Database from 'better-sqlite3'
import {openStore} from '../src/store.ts'
import {adjudicateDeclaration} from '../src/director.ts'
import {sessionView,type Session} from '../src/session.ts'
import type {Config} from '../src/contract.ts'

const config=(locale:Config['locale']):Config=>({locale,setting:'fantasy',strictDnd2024:true,heroName:'QA',archetype:'STRIKER',classId:'fighter',speciesId:'human',backgroundId:'soldier',tone:'heroic',worldPrompt:'An old archive and a locked supply chest.',lines:'',veils:''})
async function fixture(locale:Config['locale'],locked=false){
 const file=join(mkdtempSync(join(tmpdir(),'aetherion-adjudication-solo-')),'proof.sqlite'),campaign_id=randomUUID(),player_id=randomUUID()
 let store=openStore(file)
 const request=(type:string,state_version=0,extra:Record<string,unknown>={})=>({type,campaign_id,player_id,turn_id:randomUUID(),state_version,action:'',...extra})
 await store.handle(request('CREATE',0,{config:config(locale),offline:true}))
 store.close()
 const db=new Database(file);db.pragma('journal_mode=PERSIST');db.pragma('temp_store=MEMORY')
 const read=()=>JSON.parse((db.prepare('SELECT state FROM campaigns WHERE id=?').get(campaign_id) as {state:string}).state) as Session
 const s=read();s.node='archive';s.visited.push('archive');s.objects!.archive.locked=locked
 db.prepare('UPDATE campaigns SET state=? WHERE id=?').run(JSON.stringify(s),campaign_id)
 store=openStore(file)
 return {request,read,store,db}
}
for(const locale of ['ru-RU','en-US'] as const)test(`actual SQLite ${locale}: available trivial interaction executes once without a die or repeat confirmation`,async()=>{
 const f=await fixture(locale)
 try{
  const before=f.read(),req=f.request('TURN',1,{action:'say',text:locale==='ru-RU'?'Забираю припасы':'I collect the supplies'})
  const answer=await f.store.handle(req),after=f.read()
  assert.equal(answer.adjudication?.verdict,'AUTO_SUCCESS');assert.equal(answer.adjudication?.action,'object:loot')
  assert.equal(after.pending,undefined);assert.equal(after.hero.supplies,before.hero.supplies+1);assert.equal(after.hero.gold,before.hero.gold+5);assert.equal(after.objects!.archive.looted,true)
  assert.equal(after.minutes,before.minutes+1);assert.deepEqual(after.hero.stats,before.hero.stats)
  assert.equal((await f.store.handle(req)).result,'duplicate');assert.deepEqual(f.read(),after)
  const resume=await f.store.handle(f.request('RESUME'));assert.deepEqual(resume.adjudication,answer.adjudication);assert.equal(resume.view.pendingRoll,undefined)
 }finally{f.store.close();f.db.close()}
})
for(const locale of ['ru-RU','en-US'] as const)test(`actual SQLite ${locale}: confirmed inaccessible object fails without a die or resource mutation`,async()=>{
 const f=await fixture(locale,true)
 try{
  const before=f.read(),answer=await f.store.handle(f.request('TURN',1,{action:'say',text:locale==='ru-RU'?'Забираю содержимое':'I take the contents'})),after=f.read()
  assert.equal(answer.adjudication?.verdict,'AUTO_FAIL');assert.equal(after.pending,undefined);assert.deepEqual(after.hero,before.hero);assert.deepEqual(after.objects,before.objects);assert.equal(after.minutes,before.minutes)
  assert.match(answer.view.gm,locale==='ru-RU'?/заперта/u:/locked/u)
 }finally{f.store.close();f.db.close()}
})

test('questions, alternative and compound attempts clarify while preserving actual pending danger checks',async()=>{
 const f=await fixture('en-US')
 try{
  let version=1
  for(const text of ['Do I take the supplies?','I search or attack','I search and attack','If I inspect the chest','Maybe I gather supplies']){
   const before=f.read(),answer=await f.store.handle(f.request('TURN',version++,{action:'say',text})),after=f.read()
   assert.equal(answer.adjudication?.verdict,'CLARIFY',text);assert.equal(after.pending,undefined);assert.deepEqual(after.hero,before.hero);assert.equal(after.minutes,before.minutes)
  }
  const checked=await f.store.handle(f.request('TURN',version,{action:'say',text:'I inspect the hinges for signs of tampering'}))
  assert.equal(checked.adjudication?.verdict,'ROLL_REQUIRED');assert.equal(checked.adjudication?.action,'search');assert.ok(checked.view.pendingRoll)
  const retained=f.read().pending
  assert.ok(retained?.face&&retained.face>=1&&retained.face<=20)
  assert.deepEqual((await f.store.handle(f.request('RESUME'))).view.pendingRoll,checked.view.pendingRoll)
 }finally{f.store.close();f.db.close()}
})

test('supported nonstandard attempts keep the engine path and impossibility is not guessed from words',async()=>{
 const f=await fixture('en-US')
 try{
  const s=f.read(),v=sessionView(s)
  const decision=await adjudicateDeclaration(v,'I balance the tuning fork on my nose',s)
  assert.equal(decision.verdict,'ROLL_REQUIRED')
  const answer=await f.store.handle(f.request('TURN',1,{action:'say',text:'I balance the tuning fork on my nose'}))
  assert.equal(answer.adjudication?.verdict,'ROLL_REQUIRED');assert.ok(answer.view.pendingRoll)
  assert.notEqual((await adjudicateDeclaration(v,'I fly across the moon',s)).verdict,'AUTO_FAIL')
  s.hero.conditions.push('Unconscious')
  const failed=await adjudicateDeclaration(sessionView(s),'I collect the supplies',s)
  assert.equal(failed.verdict,'AUTO_FAIL')
 }finally{f.store.close();f.db.close()}
})
