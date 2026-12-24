import type Database from 'better-sqlite3'
import {z} from 'zod'
import {ConceptCodes,DomainCodes} from './registry.generated.ts'
import {registry} from './registry.ts'

const concept=z.enum(ConceptCodes)
const querySchema=z.object({
 domain:z.enum(DomainCodes).exclude(['market_offer']),
 categories:z.array(z.string().regex(/^[a-z0-9_]+$/)).min(1).max(64).optional(),
 all:z.array(concept).max(32).default([]),any:z.array(concept).max(32).default([]),exclude:z.array(concept).max(32).default([]),
 magicNature:z.enum(['confirmed_yes','confirmed_no','unknown','not_applicable']).optional(),
 admission:z.enum(['accepted','reference']).optional(),
 minSwimFt:z.int().positive().optional(),maxCr:z.number().min(0).max(30).optional(),
 maxCostCp:z.int().nonnegative().optional(),maxWeightLb:z.number().nonnegative().optional(),
 spellLevel:z.int().min(0).max(9).optional(),ritual:z.boolean().optional(),
 name:z.string().trim().min(1).max(128).optional(),limit:z.int().min(1).max(128).default(20)
}).strict()
export type CatalogQuery=z.input<typeof querySchema>
export type CatalogHit={
 entityId:string;domain:CatalogQuery['domain'];category:string;nameRu:string;nameEn:string
 admission:'accepted'|'reference';match:'criteria'|'exact'|'suggestion'
}
const normalized=(s:string)=>s.normalize('NFKC').toLowerCase().replaceAll('ё','е').replace(/\s+/gu,' ').trim()
const parents=new Map(registry.concepts.map(c=>[c.concept_id,c.parent]))
export function isConcept(child:string,ancestor:string){
 const seen=new Set<string>()
 let id:string|null=child
 while(id&&parents.has(id)&&!seen.has(id)){
  if(id===ancestor)return true
  seen.add(id)
  id=parents.get(id)??null
 }
 return false
}

/** Read-only catalog templates. An admission is never an authorization to execute an action.
 * Private world instances have a separate, observer-scoped query path. */
export function queryCatalog(db:Database.Database,input:CatalogQuery):CatalogHit[]{
 const q=querySchema.parse(input)
 const where=["e.admission IN ('accepted','reference')","e.domain=?"]
 const params:(string|number)[]=[q.domain]
 function filter(sql:string,value:string|number|undefined){
  if(value!==undefined){where.push(sql);params.push(value)}
 }
 filter('e.admission=?',q.admission)
 filter('e.magic_nature=?',q.magicNature)
 filter('e.category IN (SELECT value FROM json_each(?))',q.categories?JSON.stringify(q.categories):undefined)
 // Use the same transitive closure for inclusion and exclusion, before LIMIT.
 function facets(group:readonly string[],exclude=false){
  if(!group.length)return
  filter(`e.entity_id ${exclude?'NOT IN':'IN'} (
   WITH RECURSIVE descendants(id) AS (
    SELECT value FROM json_each(?) UNION SELECT c.concept_id FROM concepts c JOIN descendants d ON c.parent=d.id
   ) SELECT f.entity_id FROM entity_facets f JOIN descendants d ON f.concept_id=d.id
  )`,JSON.stringify(group))
 }
 for(const id of q.all)facets([id])
 facets(q.any)
 facets(q.exclude,true)
 filter('m.swim_ft>=?',q.minSwimFt)
 filter('m.cr<=?',q.maxCr)
 filter('a.base_cost_cp<=?',q.maxCostCp)
 filter('a.weight_lb<=?',q.maxWeightLb)
 filter('s.level=?',q.spellLevel)
 filter('s.ritual=?',q.ritual===undefined?undefined:Number(q.ritual))
 const sql=`SELECT e.entity_id AS entityId,e.domain,e.category,e.name_ru AS nameRu,e.name_en AS nameEn,e.admission
 FROM catalog_entities e
 LEFT JOIN mech_monsters m USING(entity_id)
 LEFT JOIN mech_equipment a USING(entity_id)
 LEFT JOIN mech_spells s USING(entity_id)
 WHERE ${where.join(' AND ')} ORDER BY e.entity_id`
 type Row=Omit<CatalogHit,'match'>
 const needle=q.name&&normalized(q.name)
 const exact:CatalogHit[]=[],suggestions:CatalogHit[]=[]
 for(const row of db.prepare(sql).iterate(...params) as Iterable<Row>){
  if(!needle){exact.push({...row,match:'criteria'});if(exact.length===q.limit)break;continue}
  const names=[normalized(row.nameRu),normalized(row.nameEn)]
  if(names.includes(needle))exact.push({...row,match:'exact'})
  else if(suggestions.length<q.limit&&names.some(n=>n.includes(needle)))suggestions.push({...row,match:'suggestion'})
 }
 return (exact.length?exact:suggestions).slice(0,q.limit)
}
