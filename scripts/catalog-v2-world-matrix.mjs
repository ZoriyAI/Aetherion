// Reproduce the six-world audit against a matched, read-only SRD + v2 pair.
// Each table gets its own retained SQLite file. No player saves are opened.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import Database from 'better-sqlite3'
import {openStore} from '../src/store.ts'
import {initializeSrdCatalog,closeSrdCatalog} from '../src/srd-catalog/runtime.ts'
import {initializeCatalogV2,closeCatalogV2} from '../src/catalog-v2/runtime.ts'

const worlds = [
  { id: 'w1_high_fantasy_ru', locale: 'ru-RU', setting: 'fantasy', prompt: 'Высокое фэнтези: каменная цитадель на краю туманного фьорда.', laws: ['Biome: coastal'], magicTech: 'high-magic' },
  { id: 'w2_dieselpunk_nomagic_ru', locale: 'ru-RU', setting: 'scifi', prompt: 'Безмагический дизельпанк: стальные дирижабли, фабрики и синдикаты, магии нет.', laws: ['No magic'], magicTech: 'industrial-no-magic' },
  { id: 'w3_hard_scifi_en', locale: 'en-US', setting: 'scifi', prompt: 'Hard sci-fi orbital relay above a gas giant, zero magic, pure physics and drones.', laws: ['Zero-G', 'No magic'], magicTech: 'hard-scifi' },
  { id: 'w4_swamp_dark_en', locale: 'en-US', setting: 'fantasy', prompt: 'Dark mangrove swamp ruled by bog-cults and lantern barges.', laws: ['Biome: swamp'], magicTech: 'low-magic' },
  { id: 'w5_desert_relic_ru', locale: 'ru-RU', setting: 'fantasy', prompt: 'Стеклянная пустыня соляных караванов и древних обсерваторий.', laws: ['Biome: desert'], magicTech: 'relic-tech' },
  { id: 'w6_urban_noir_en', locale: 'en-US', setting: 'scifi', prompt: 'Rain-soaked neon megacity with detective precincts and syndicate vaults.', laws: ['Urban'], magicTech: 'noir-tech' },
]
const builds = [
 ['fighter','soldier'],['wizard','sage'],['cleric','acolyte'],
 ['rogue','criminal'],['bard','entertainer'],['barbarian','soldier'],
]
for (const key of ['AETHERION_SRD_DB','AETHERION_CATALOG_V2','AETHERION_CATALOG_V2_SHA256'])
 assert.ok(process.env[key],key+' required for a live v2 matrix')
mkdirSync('.local',{recursive:true})
const dir=mkdtempSync(resolve('.local/world-matrix-'))
const rows=[]
async function run(world,classId,backgroundId,speciesId){
 const file=join(dir,[world.id,classId,speciesId].join('-')+'.sqlite')
 const ids={campaign_id:randomUUID(),player_id:randomUUID()}
 const config={worldFirst:true,locale:world.locale,setting:world.setting,worldPrompt:world.prompt,
  tone:'heroic',scope:'campaign',laws:world.laws,magicTech:world.magicTech,lines:'',veils:'',strictDnd2024:true}
 const store=openStore(file)
 let before
 try{
  const initial=await store.table.create({...ids,type:'SESSION_CREATE',turn_id:randomUUID(),state_version:0,
   offline:true,player_count:1,table_mode:'shared_device',config})
  const seat={...ids,seat_token:initial.seat_token,seat_index:1}
  await store.table.handle({...seat,type:'SEAT_READY',turn_id:randomUUID(),state_version:initial.state_version,
   hero:{heroName:world.locale==='ru-RU'?'Арен':'Aren',playerRealName:'QA',classId,speciesId,backgroundId}})
  await store.table.handle({...seat,type:'TABLE_START',turn_id:randomUUID(),
   state_version:store.table.project(ids.campaign_id,ids.player_id).state_version})
  before=store.table.project(ids.campaign_id,ids.player_id)
 }finally{store.close()}
 const restored=openStore(file)
 let view
 try{view=restored.table.project(ids.campaign_id,ids.player_id)}finally{restored.close()}
 const db=new Database(file,{readonly:true,fileMustExist:true})
 let count
 try{
  count=db.prepare('SELECT count(*) FROM catalog_observer_instances WHERE campaign_id=?').pluck().get(ids.campaign_id)
 }finally{db.close()}
 const {hp,ac}=view.seats[0]
 assert.ok(count>0 && hp>0 && ac>0 && view.phase==='explore',file)
 assert.deepEqual([hp,ac,view.phase],[before.seats[0].hp,before.seats[0].ac,before.phase],file)
 return {world:world.id,classId,backgroundId,speciesId,hp,ac,instances:count}
}
try{
 initializeSrdCatalog()
 initializeCatalogV2()
 for(const [classId,backgroundId] of builds){
  let expected
  for(const world of worlds){
   const row=await run(world,classId,backgroundId,'human')
   expected??=[row.hp,row.ac]
   assert.deepEqual([row.hp,row.ac],expected,world.id+' '+classId)
   rows.push(row)
  }
 }
 assert.equal(rows.length,36)
 const mutations=[]
 for(const world of [worlds[0],worlds[2]]){
  const human=rows.find(row=>row.world===world.id && row.classId==='fighter')
  const dwarf=await run(world,'fighter','soldier','dwarf')
  assert.deepEqual([dwarf.hp,dwarf.ac],[human.hp+1,human.ac])
  mutations.push(dwarf)
 }
 const report={catalog:process.env.AETHERION_CATALOG_V2_SHA256,rows,mutations}
 writeFileSync(join(dir,'report.json'),JSON.stringify(report,null,2)+'\n')
 console.log(JSON.stringify({dir,worlds:worlds.length,builds:builds.length,restored:rows.length,mutations:mutations.length,
  minInstances:Math.min(...rows.map(r=>r.instances)),maxInstances:Math.max(...rows.map(r=>r.instances))}))
}finally{closeCatalogV2();closeSrdCatalog()}
