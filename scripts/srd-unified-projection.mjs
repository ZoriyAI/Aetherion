/** The typed engine and the bilingual index share one physical SQLite snapshot.
 * Never mistake a provider's English fallback for a translated Russian field.
 */
import {reviewedMonster,excludedItems} from '../src/srd-catalog/book-corrections.ts'
import {readFileSync} from 'node:fs'
import {mergeIncomingRecords,replaceUnifiedProjection} from './merge-unified-srd.mjs'
import {exportApprovedAssistantEdits,replayApprovedAssistantEdits} from './apply-assistant-patches.mjs'

const propertyKinds=new Set(['condition','damage_type','weapon_mastery'])
export function domainOf(row){return propertyKinds.has(row.kind)?'rule_taxonomy':row.kind}
export function localeLookup(bundle,overlay){
 const duplicates=new Set(),seen=new Set()
 for(const row of Object.values(bundle).flat()){
  if(seen.has(row.slug))duplicates.add(row.slug)
  seen.add(row.slug)
 }
 return row=>overlay.entries[row.kind+':'+row.slug]??overlay.entries[domainOf(row)+':'+row.slug]??
  (duplicates.has(row.slug)?undefined:overlay.entries[row.slug])
}
function taxonomy(row){
 if(row.kind==='spell')return [row.level===0?'cantrip':row.level<=3?'leveled_1_3':row.level<=6?'leveled_4_6':'leveled_7_9',row.school]
 if(row.kind==='monster')return [row.creatureType,row.cr<=4?'tier1_cr0_4':row.cr<=10?'tier2_cr5_10':row.cr<=16?'tier3_cr11_16':'tier4_cr17_30']
 if(propertyKinds.has(row.kind))return [row.kind,'general']
 if(row.kind==='weapon')return [row.category,row.mastery]
 if(row.kind==='armor'&&row.isBonusAc&&row.baseAc===2)return [row.category,'bonus_ac_2']
 return [row.category,row.kind==='magic_item'&&row.rarity?row.rarity:'general']
}
export function projectCanonicalRows(payload,lookup,sourceMode){
 const raw=[]
 for(const row of Object.values(payload).flat()){
  const ru=lookup(row)
  const [category,subcategory]=taxonomy(row)
  const {kind,slug,sourceDocument,license,nameEn,descriptionEn,summaryEn,srdVersion,
   sourceUrl,sourcePage,sourcePdfSha256,contentScope,provenance,weightLb,costCp,rarity,cr,environments,...facts}=row
  const domain=domainOf(row)
  const common={domain,slug,sourceDocument,license}
  const tags=[row.mastery,row.damageType,row.size,row.ritual?'ritual':null,row.concentration?'concentration':null].filter(Boolean)
  const base={
   ...common,sourceId:sourceMode==='open5e-v2'||sourceDocument==='srd-2024'?'open5e-v2':'wotc-srd-5.2.1',
   rulesetTier:srdVersion==='5.2'?'RAW_SRD_5_2':'RAW_SRD_5_2_1',
   nameEn,descEn:ru?.english??descriptionEn??summaryEn??'',category:ru?.category??category,subcategory,weightLb,costCp,rarity,cr,
   environments:environments??[],tags,mechanics:facts,
   provenance:JSON.parse(JSON.stringify({sourceUrl,sourcePage,sourcePdfSha256,contentScope,...provenance})),
  }
  raw.push(base)
  if(ru)raw.push({...common,sourceId:'local-ru-glossary',nameRu:ru.name,descRu:ru.summary??'',mechanics:{},provenance:ru.evidence})
 }
 return raw
}

// The distributed, reviewed PDF subset can enrich matching keys only.
// A missing field from Open5e is not evidence that a rule was removed.
const approved=new Map()
for(const file of ['weapons','gear','armor','spells','monsters','magic-items','taxonomies']){
 const rows=JSON.parse(readFileSync(new URL('../data/srd-2024/seed/'+file+'.json',import.meta.url),'utf8'))
 for(const row of rows){
  if(row.license!=='CC-BY-4.0'||row.sourceDocument!=='srd-5.2.1'||row.sourcePdfSha256!=='8974902d109d6e63672d7c490bde9ccf052410503d9cfa768237154fbc5e3d87')throw new Error('Unverified bundled PDF identity')
  if(row.slug==='rope-50-ft'&&row.kind==='gear')row.slug='rope'
  approved.set(row.kind+':'+row.slug,row)
 }
}
export function fillReviewedArmorTimings(bundle){
 return {...bundle,armor:bundle.armor.map(row=>{
  const source=approved.get('armor:'+row.slug)
  if(!source||row.nameEn!==source.nameEn||row.baseAc!==source.baseAc)return row
  return {...row,donTime:source.donTime,doffTime:source.doffTime,provenance:{...row.provenance,armorTiming:{document:source.sourceDocument,page:source.sourcePage,sha256:source.sourcePdfSha256}}}
 })}
}

export function buildBilingualIndex(db,payload,lookup,sourceMode,library){
 const corrected={...payload,magicItems:payload.magicItems.filter(r=>!excludedItems.has(r.slug)),monsters:payload.monsters.map(reviewedMonster)}
 const input=projectCanonicalRows(corrected,lookup,sourceMode)
 if(sourceMode==='open5e-v2'){
  const pdfRows=Object.values(corrected).flat().flatMap(row=>{
   const source=approved.get(row.kind+':'+row.slug)
   return source&&row.nameEn===source.nameEn?[source]:[]
  })
  input.push(...projectCanonicalRows({pdfRows},()=>undefined,'seed'))
 }
 if(library)input.push(...library.extra,...library.habitats)
 const {merged,rejected}=mergeIncomingRecords(input)
 if(rejected.length)throw new Error('Unified projection rejected licensed record: '+JSON.stringify(rejected[0]).slice(0,350))
 const keys=new Set(merged.map(row=>row.entityKey))
 const sourceRows=Object.values(corrected).flat()
 if(keys.size!==sourceRows.length+(library?.extra.length??0)/2||sourceRows.some(row=>!keys.has(domainOf(row)+':'+row.slug)))throw new Error('Unified projection identity or count mismatch')
 const matchedPdfRows=input.filter(row=>row.sourceId==='wotc-srd-5.2.1').length
 const journal=exportApprovedAssistantEdits(db)
 const {merged:reviewed,replayed,stale}=replayApprovedAssistantEdits(merged,journal)
 const {entityCount,gapCount,snapshotSha256}=replaceUnifiedProjection(db,reviewed)
 return {entityCount,gapCount,snapshotSha256,matchedPdfRows,...(library?{referenceCards:library.extra.length/2,reviewId:library.reviewId}:{}),replayed:Array.isArray(replayed)?replayed.length:replayed,stale:Array.isArray(stale)?stale.length:stale}
}
