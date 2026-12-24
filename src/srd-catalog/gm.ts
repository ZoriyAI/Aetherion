import {catalogPublicKey,catalogReferenceTargets} from '../catalog-v2/runtime.ts'
import type {LookupResolution} from '../srd-adapter/srd-lookup-disambiguator.ts'
import {marketLink} from '../catalog-v2/market.ts'
import {facetedReference} from '../catalog-v2/selection.ts'
import type {View} from '../contract.ts'
import {srdCatalog,srdSnapshot} from './runtime.ts'

/** A question can never spend an item, action or reaction. */
export function rulesReference(locale:View['locale'],line:string):string|undefined {
 const match=/^(?:srd|срд|справка по правилам|rules reference|что делает|what does)\s*[:—-]?\s+(.{1,96})$/iu.exec(line.trim())
 if(!match)return
 const catalog=srdCatalog(),ru=locale==='ru-RU'
 if(!catalog)return ru?'Локальный справочник не подключён.':'The local reference is unavailable.'
 const query=match[1].replace(/[?!.]+$/u,'').replace(/\s+do$/iu,'').trim()
 const filtered=facetedReference(query,locale)
 if(filtered!==undefined)return filtered
 const key=/^[a-z_]+:[a-z0-9_-]+$/i.test(query)?query.toLowerCase():undefined
 let lookup:LookupResolution
 if(key){
  const aliases=catalogReferenceTargets(key)
  const ids=aliases?.length?aliases:[key]
  const choices=ids.map(id=>{
   const publicKey=catalogPublicKey(id)
   const entry=publicKey&&catalog.repository.publicReference(publicKey)
   return entry?{id,entry}:undefined
  }).filter(c=>c!==undefined)
  // An incomplete projection cannot turn a one-to-many link into a single match.
  if(!choices.length||choices.length!==ids.length)return ru?'В этом снимке SRD запись не найдена.':'No entry in this SRD snapshot.'
  if(choices.length>1)return (ru?'Справочник · Уточните запись. ':'Reference · Choose an entry. ')+
   choices.map(({entry,id})=>(ru&&entry.nameRu||entry.nameEn)+' ('+id+')').join(', ')
  lookup={status:'resolved',matchMode:'exact',detectedIntent:null,entity:choices[0].entry,needsClarification:false}
 }else lookup=catalog.repository.lookup(query,locale)
 const prefix=lookup.status==='resolved'&&lookup.entity.entityType==='rule_taxonomy'&&lookup.entity.payload.referenceOnly&&lookup.entity.payload.tags?'SRD 5.2.1 · ':'SRD '+srdSnapshot()!.srdVersion+' · '
 if(lookup.status==='not_found')return ru?'В этом снимке SRD запись не найдена.':'No entry in this SRD snapshot.'
 if(lookup.status==='ambiguous'){
  const choices=lookup.candidates.map(c=>{
   const name=ru&&c.nameRu||c.nameEn
   const type=c.entityType==='market'?(ru?'товар':'market offer'):c.entityType==='spell'?(ru?'заклинание':'spell'):['rule','rule_taxonomy'].includes(c.entityType)?(ru?'правило':'rule'):
    c.entityType==='monster'?(ru?'существо':'creature'):c.entityType==='magic_item'?(ru?'магический предмет':'magic item'):
    c.entityType==='language'?(ru?'язык':'language'):c.entityType==='hazard'?(ru?'опасность':'hazard'):(ru?'предмет':'item')
   const price=c.payload.costCp, dice=c.payload.damageDice
   const details=[type]
   const hint=(ru?c.shortHintRu:c.shortHintEn).trim()
   if(hint&&hint!==type)details.push(hint)
   if(c.entityType==='rule_taxonomy'&&Array.isArray(c.payload.tags)){
    const hint=ru?c.payload.descriptionRu:c.payload.descriptionEn
    if(typeof hint==='string')details.push(hint.split(/[.!?]/u)[0].slice(0,96))
   }
   if(typeof price==='number')details.push(String(price)+(ru?' мм':' cp'))
   if(typeof dice==='string')details.push(dice)
   return name+' ('+details.join(', ')+')'
  })
  return prefix+(ru?'Уточните запись. ':'Choose an entry. ')+choices.join(', ')
 }
 const {entityType,nameRu,nameEn,payload}=lookup.entity
 if(lookup.matchMode==='fts_fallback')return prefix+(ru?'Возможно, вы имели в виду «'+(nameRu||nameEn)+'»?':'Did you mean “'+nameEn+'”?')
 const facts=(payload.referenceFacts??{}) as Record<string,unknown>
 const data:Record<string,unknown>={...facts,...payload}
 const fields=[prefix+(ru&&nameRu||nameEn)]
 if(entityType==='spell'){
  if(typeof data.level==='number')fields.push((ru?'Круг ':'Level ')+data.level)
  if(data.ritual)fields.push(ru?'ритуал':'ritual')
  if(data.concentration)fields.push(ru?'концентрация':'concentration')
 }else if(entityType==='monster'){
  if(typeof data.ac==='number')fields.push((ru?'КД ':'AC ')+data.ac)
  if(typeof data.hp==='number')fields.push((ru?'ХП ':'HP ')+data.hp)
 }else if(entityType==='market'){
  if(typeof data.cp==='number')fields.push((ru?'базовая цена ':'base cost ')+data.cp+(ru?' мм':' cp'))
  if(typeof data.lb==='number')fields.push(data.lb+(ru?' фнт':' lb'))
 }else if(entityType==='rule'){
  const hint=ru?lookup.entity.shortHintRu:lookup.entity.shortHintEn
  if(hint)fields.push(hint)
 }else if(entityType==='rule_taxonomy'){
  const detail=ru?data.summaryRu??data.descriptionRu:data.summaryEn??data.descriptionEn
  if(typeof detail==='string'&&detail)fields.push(detail)
 }else{
  if(typeof data.costCp==='number')fields.push((ru?'базовая цена ':'base cost ')+data.costCp+(ru?' мм':' cp'))
  if(typeof data.weightLb==='number')fields.push(data.weightLb+(ru?' фнт':' lb'))
  if(entityType==='armor'&&typeof data.baseAc==='number')fields.push((ru?'КД ':'AC ')+(data.isBonusAc?'+':'')+data.baseAc)
  if(entityType==='weapon'&&typeof data.damageDice==='string'){
   fields.push(data.damageDice)
   const mastery=catalog.getTaxonomy('weapon_mastery',locale).find(x=>x.slug===data.mastery)
   if(mastery)fields.push(mastery.displayName)
  }
 }
 if(/^что делает\s|^what does\s/iu.test(line.trim())&&!['rule_taxonomy','rule'].includes(entityType)){
  const description=ru?data.descriptionRu:data.descriptionEn
  if(typeof description==='string'&&description)fields.push(description)
  else fields.push(ru?'Описания на русском в этом справочнике пока нет.':'No description in this snapshot.')
 }
 return fields.join(' · ')
}

/** Resolve a catalog name only to an action the engine already offered.
 * In particular "cast Shield" cannot equip a shield or start a reaction window. */
export function offeredCatalogAction(view:Pick<View,'actions'|'locale'>,text:string){
 if(!/^(?:кастую|сотворяю|надеваю|экипирую|cast|equip|don)\s+[^?;!\n]{1,90}$/iu.test(text))return
 const result=srdCatalog()?.repository.lookup(text,view.locale)
 if(!result||result.status!=='resolved'||result.matchMode==='fts_fallback')return
 const {slug,entityType}=result.entity
 const actions=view.actions.filter(({id})=>entityType==='spell'?
   id==='spell:'+slug||id==='cast:'+slug||(id.startsWith('class:spell:')&&id.endsWith(':'+slug))||
   (slug==='shield'&&id.startsWith('reaction:shield:')):
   id==='equipment:equip:'+slug||id==='equipment:don:'+slug)
 return actions.length===1?{id:actions[0].id}:{id:'say',text}
}

/** Supply only public facts for legally offered actions. No descriptions or untrusted content go to the model. */
export function publicRuleFacts(view:Pick<View,'actions'|'locale'>,includeNames=false){
 const catalog=srdCatalog()
 if(!catalog)return
 const facts=[]
 for(const {id} of view.actions){
  const spell=/^class:spell:[a-z-]+:([a-z-]+)$/.exec(id)
  if(spell){
   const row=catalog.getSpellBySlug(spell[1],view.locale)
   if(row)facts.push({action:id,...(includeNames?{catalogName:row.displayName}:{}),level:row.data.level,ritual:row.data.ritual,concentration:row.data.concentration})
  }
  const shop=/^market:buy(?::([a-z-]+))?$/.exec(id)
  if(shop){
   const target=marketLink(shop[1]??'potion')
   if(!target)continue
   const {slug}=target
   const row=catalog.getItemBySlug(slug,view.locale)
   if(row&&row.data.kind!=='magic_item'&&row.data.kind===target.domain)facts.push({action:id,...(includeNames?{catalogName:row.displayName}:{}),baseCostCp:row.data.costCp,weightLb:row.data.weightLb})
  }
  if(facts.length===12)break
 }
 return facts.length?facts:undefined
}
