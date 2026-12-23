import {initializeSrdCatalog,closeSrdCatalog,bilingualSrd,srdSnapshot} from '../src/srd-catalog/runtime.ts'
import {CHARACTER_ARMOR,CHARACTER_WEAPONS} from '../src/character-equipment.ts'
import {PARTY_SPELLS,RITUAL_SPELLS} from '../src/party-spells.ts'

try {
 const db=initializeSrdCatalog()
 const index=bilingualSrd()
 if(!db||!index)throw new Error('No bilingual SRD snapshot. Run npm run srd:build:seed or npm run srd:sync:2024.')
 const mechanics={}
 for(const [name,table] of Object.entries({armor:CHARACTER_ARMOR,weapons:CHARACTER_WEAPONS,spells:PARTY_SPELLS,rituals:RITUAL_SPELLS})){
  const records=Object.values(table)
  mechanics[name]=records.length
 }
 const report=index.getCompletenessReport()
 const ms=[]
 for(let i=0;i<510;i++){
  const t=performance.now()
  if(!db.getItemBySlug('longsword','ru-RU'))throw new Error('Missing longsword')
  if(i>=10)ms.push(performance.now()-t)
 }
 ms.sort((a,b)=>a-b)
 console.log(JSON.stringify({identity:srdSnapshot(),report,mechanics,lookup:{query:'getItemBySlug(longsword,ru-RU)',sampleCount:ms.length,unit:'ms',p50:ms[249],p95:ms[474],max:ms.at(-1)}},null,2))
 if(process.argv.includes('--require-bilingual')&&!report.bilingualReady)process.exitCode=2
}finally{closeSrdCatalog()}
