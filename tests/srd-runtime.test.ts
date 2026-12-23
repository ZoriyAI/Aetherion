import test,{after,before} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {initializeSrdCatalog,closeSrdCatalog,srdSnapshot,srdCatalog,bindSrdSnapshot} from '../src/srd-catalog/runtime.ts'
import {offeredCatalogAction,publicRuleFacts,rulesReference} from '../src/srd-catalog/gm.ts'
import {campaignMarketQuote,marketDefinition} from '../src/campaign-market.ts'
import {createGame} from '../src/game.ts'
import {openStore} from '../src/store.ts'
import {startSession} from '../src/session.ts'

const cfg={heroName:'Ada',setting:'fantasy',tone:'heroic',worldPrompt:'Frontier routes',lines:'',veils:'',locale:'en-US' as const,archetype:'STRIKER' as const,classId:'fighter' as const,strictDnd2024:true}
const dir=mkdtempSync(join(tmpdir(),'aetherion-srd-loop-'))
const path=join(dir,'aetherion-srd-2024.sqlite')
before(()=>{
 execFileSync(process.execPath,['scripts/sync-srd-2024.mjs','--source=seed','--out='+dir])
 initializeSrdCatalog(path)
})
after(closeSrdCatalog)

test('Shield names three distinct records and a statement cannot invent a reaction',()=>{
 const repo=srdCatalog()!.repository
 const result=repo.lookup('СРД Щит','ru-RU')
 assert.equal(result.status,'ambiguous')
 assert.deepEqual(result.candidates.map(c=>c.entityKey).sort(),['armor:shield','market:shield','spell:shield'])
 for(const [text,key] of [['кастую Щит','spell:shield'],['надеваю Щит','armor:shield'],['покупаю Щит','market:shield'],['cast Shield','spell:shield']]){
  const selection=repo.lookup(text,'ru-RU')
  assert.equal(selection.status,'resolved',text)
  assert.equal(selection.entity.entityKey,key)
 }
 const action={id:'reaction:shield:standard:1',label:'Щит'}
 assert.deepEqual(offeredCatalogAction({locale:'ru-RU',actions:[action]},'кастую Щит'),{id:action.id})
 assert.deepEqual(offeredCatalogAction({locale:'ru-RU',actions:[]},'кастую Щит'),{id:'say',text:'кастую Щит'})
})
test('The GM can answer all three kinds of Shield locally. No hidden creature lookup or unsolicited roll.',()=>{
 assert.match(rulesReference('ru-RU','СРД Щит')!,/предмет.*заклинание/)
 assert.match(rulesReference('ru-RU','СРД заклинание Щит')!,/Круг 1/)
 assert.match(rulesReference('ru-RU','СРД предмет Щит')!,/КД \+2/)
 assert.match(rulesReference('en-US','SRD spell Shield')!,/Level 1/)
 assert.match(rulesReference('ru-RU','Справка по правилам Длинный меч')!,/1500 мм.*1d8/)
 assert.match(rulesReference('en-US','SRD Owlbear')!,/No entry/)
 assert.equal(rulesReference('ru-RU','Бью мечом'),undefined)
})
test('Commerce and narration share item facts. A catalog does not grant a spell, enemy data, or merchant stock.',()=>{
 const g=startSession(createGame(cfg))
 assert.equal(campaignMarketQuote(g,'longsword','buy','indifferent'),15)
 const catalog=srdCatalog()!, item=catalog.getItemBySlug('longsword')!
 assert.equal(marketDefinition('longsword').ru,item.nameRu)
 assert.equal(marketDefinition('leather').lb,10)
 assert.equal(marketDefinition('potion').cp,5000)
 const actions=['market:buy:longsword','class:spell:wizard:fireball','knowledge:owlbear'].map(id=>({id,label:id,kind:'item' as const}))
 assert.deepEqual(publicRuleFacts({locale:'en-US',actions}),[
  {action:actions[0].id,baseCostCp:1500,weightLb:3},
  {action:actions[1].id,level:3,ritual:false,concentration:false},
 ])
})
test('Public CREATE → spoken SRD request → duplicate → restart preserves time, HP and the exact snapshot',async()=>{
 const file=join(dir,'campaign.sqlite')
 const campaign_id=randomUUID(),player_id=randomUUID()
 const packet=(type:string,action:string,state_version:number)=>({type,action,state_version,campaign_id,player_id,turn_id:randomUUID(),offline:true})
 let store=openStore(file)
 const db=new DatabaseSync(file,{readOnly:true})
 const read=()=>JSON.parse(String(db.prepare('SELECT state FROM campaigns WHERE id=?').get(campaign_id)!.state))
 try{
  const first=await store.handle({...packet('CREATE','',0),config:cfg})
  const start=read()
  assert.equal(start.srdSnapshotSha256,srdSnapshot()!.snapshotSha256)
  const query={...packet('TURN','say',first.state_version),text:'SRD longsword'}
  const answer=await store.handle(query)
  assert.equal(answer.adjudication?.verdict,'REFERENCE')
  assert.match(answer.view.gm,/1500 cp/)
  assert.equal(answer.view.pendingRoll,undefined)
  assert.deepEqual(read().hero,start.hero)
  assert.equal(read().minutes,start.minutes)
  assert.equal((await store.handle(query)).result,'duplicate')
  store.close();store=openStore(file)
  const fresh=await store.handle(packet('RESUME','',answer.state_version))
  assert.equal(fresh.state_version,answer.state_version)
  assert.equal(fresh.view.gm,answer.view.gm)
  assert.equal(JSON.stringify(fresh.view).includes('srdSnapshotSha256'),false)
 }finally{db.close();store.close()}
})
test('A changed catalog cannot silently alter an established campaign; legacy state binds on write',()=>{
 const legacy:{srdSnapshotSha256?:string}={}
 bindSrdSnapshot(legacy)
 const identity=srdSnapshot()!.snapshotSha256
 assert.equal(legacy.srdSnapshotSha256,identity)
 const foreign={srdSnapshotSha256:'0'.repeat(64)}
 assert.throws(()=>bindSrdSnapshot(foreign),/srd_snapshot_mismatch/)
 assert.equal(foreign.srdSnapshotSha256,'0'.repeat(64))
 const bytes=readFileSync(path)
 closeSrdCatalog()
 try{
  assert.throws(()=>bindSrdSnapshot(legacy),/srd_snapshot_mismatch/)
  assert.throws(()=>initializeSrdCatalog(join(dir,'absent.sqlite')))
 }finally{initializeSrdCatalog(path)}
 assert.deepEqual(readFileSync(path),bytes)
})
