import {registry} from './registry.ts'
import type {Concept,Domain} from './registry.generated.ts'
import {activeCatalogIdentity,selectTemplates} from './runtime.ts'

const norm=(v:string)=>v.normalize('NFKC').trim().toLowerCase().replaceAll('ё','е').replace(/\s+/gu,' ')
function termOf(term:string,domainOnly:boolean){
 const value=norm(term)
 const hits=registry.concepts.filter(c=>(c.axis_id==='domain')===domainOnly&&
  [c.concept_id,c.ru,c.en,...c.syn_ru??[],...c.syn_en??[],...c.abbr_ru??[],...c.abbr_en??[]].some(v=>norm(v)===value))
 return hits.length===1?hits[0]:undefined
}

/** Explicit facets in reference questions only. Never infer a command from the result. */
export function facetedReference(query:string,locale:string){
 const ru=locale==='ru-RU'
 if(/(?:^|[\s/,:;-])(?:активн(?:ая|ой|ую)\s+маги[яию]|active\s+magic)(?:$|[\s/,:;-])/iu.test(norm(query))){
  return ru
   ?'Справочник · Активная магия — это состояние конкретного предмета в сцене, а не признак шаблона каталога.'
   :'Reference · Active magic is a live state of a specific world instance, not a static catalog template facet.'
 }
 if(!activeCatalogIdentity()||!query.includes('/'))return
 const [type,...terms]=query.split('/'),domain=termOf(type,true)
 if(!domain||domain.code==='market_offer')return
 const negated=/^(?:без\s+|except\s+|exclude\s+|!\s*)/u
 const filters=terms.map(raw=>{
  const text=norm(raw),facet=termOf(text.replace(negated,''),false)
  return facet&&{id:facet.concept_id as Concept,exclude:negated.test(text)}
 })
 if(filters.length>8||filters.some(f=>!f))return ru?'Уточните признаки поиска.':'Please clarify the search criteria.'
 const results=selectTemplates({domain:domain.code as Exclude<Domain,'market_offer'>,all:filters.flatMap(c=>c&&!c.exclude?[c.id]:[]),exclude:filters.flatMap(c=>c?.exclude?[c.id]:[]),limit:8})
 if(!results?.length)return ru?'По этим признакам записей нет.':'No entries match these criteria.'
 return (ru?'Справочник · ':'Reference · ')+results.map(row=>ru?row.nameRu:row.nameEn).join(', ')
}

/** Environment hints may guide world prose only. Use a whole declared biome,
 * never a substring of the player's story, a negated wish or a creature name. */
export function worldHabitatHints(laws:readonly string[]){
 if(!activeCatalogIdentity())return
 const habitats=new Set<Concept>()
 for(const law of laws){
  const value=law.match(/^(?:биом|среда обитания|biome|habitat)\s*[:=]\s*(.+)$/iu)?.[1]
  if(!value)continue
  const habitat=termOf(value,false)
  if(habitat?.axis_id==='environment')habitats.add(habitat.concept_id as Concept)
 }
 if(!habitats.size)return
 return [...habitats].sort().slice(0,4).map(habitat=>({
  habitat,examples:selectTemplates({domain:'monster',all:[habitat],limit:6})!.map(r=>({ru:r.nameRu,en:r.nameEn}))
 }))
}
