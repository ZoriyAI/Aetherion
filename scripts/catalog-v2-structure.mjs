import {z} from 'zod'

const key=z.string().min(1)
const evidence=z.object({
 entityKey:key,sourceHash:z.string().regex(/^[0-9a-f]{64}$/),
 field:z.enum(['descriptionEn','nameEn']),excerpt:key,
 rationale:z.object({ru:key,en:key}).strict()
}).strict()
const structureSchema=z.object({
 version:z.literal(1),scope:z.object({ru:key,en:key}).strict(),
 parts:z.array(z.object({entityKey:key,partId:key,roleId:key,materialId:key.nullable(),structural:z.boolean(),evidence}).strict()),
 relations:z.array(z.object({source:key,kind:z.literal('is_a'),target:key,evidence}).strict())
}).strict()

/** Reviewed static facts only. Never infer whole facets or create instance relationships. */
export function populateCatalogStructure(db,rows,legacy,registry,input){
 const data=structureSchema.parse(input)
 const sources=new Map(rows.map(r=>[r.entityKey,r]))
 const concepts=new Map(registry.concepts.map(c=>[c.concept_id,c.axis_id]))
 const seen=new Set()
 const sourceFor=(evidence,entityKey)=>{
  const source=sources.get(entityKey)
  if(!source||evidence.entityKey!==entityKey||source.content_sha256!==evidence.sourceHash)
   throw Error('stale structure evidence '+entityKey)
  if(source.license!=='CC-BY-4.0'||!source.provenance.length||!source[evidence.field]?.includes(evidence.excerpt))
   throw Error('unverified structure evidence '+entityKey)
  return source
 }
 const unique=id=>{if(seen.has(id))throw Error('duplicate structure '+id);seen.add(id)}
 // Validate the entire overlay before writing even one graph row.
 for(const p of data.parts){
  unique(JSON.stringify(['part',p.entityKey,p.partId]))
  sourceFor(p.evidence,p.entityKey)
  if(p.evidence.field!=='descriptionEn'||!legacy.has(p.entityKey)||concepts.get(p.roleId)!=='part_role'||
    (p.materialId!==null&&concepts.get(p.materialId)!=='material'))throw Error('invalid part '+p.entityKey)
 }
 for(const r of data.relations){
  unique(JSON.stringify(['relation',r.source,r.kind,r.target]))
  const source=sourceFor(r.evidence,r.source),target=sources.get(r.target)
  if(!legacy.has(r.source)||!target||!legacy.has(r.target)||r.source===r.target)
   throw Error('invalid relation '+r.source)
  // Current reviewed relations are named magic weapon variants, never spells or effects.
  if(source.domain!=='magic_item'||source.category!=='weapon'||target.domain!=='weapon'||
    r.evidence.field!=='nameEn'||r.evidence.excerpt!==source.nameEn||
    !source.nameEn.toLowerCase().includes(target.nameEn.toLowerCase()))throw Error('unsupported base weapon relation '+r.source)
 }
 const part=db.prepare('INSERT INTO entity_parts(entity_id,part_id,role_id,material_id,structural) VALUES(?,?,?,?,?)')
 const partEvidence=db.prepare('INSERT INTO entity_part_evidence VALUES(?,?,?,?,?,?,?,?)')
 const relation=db.prepare('INSERT INTO entity_relations(source,kind,target) VALUES(?,?,?)')
 const relationEvidence=db.prepare('INSERT INTO entity_relation_evidence VALUES(?,?,?,?,?,?,?,?,?)')
 const proof=(e,source)=>[legacy.get(e.entityKey),e.sourceHash,e.field,e.excerpt,JSON.stringify(source.provenance),JSON.stringify(e.rationale)]
 db.transaction(()=>{
  for(const p of data.parts){
   part.run(legacy.get(p.entityKey),p.partId,p.roleId,p.materialId,Number(p.structural))
   partEvidence.run(legacy.get(p.entityKey),p.partId,...proof(p.evidence,sources.get(p.entityKey)))
  }
  for(const r of data.relations){
   relation.run(legacy.get(r.source),r.kind,legacy.get(r.target))
   relationEvidence.run(legacy.get(r.source),r.kind,legacy.get(r.target),...proof(r.evidence,sources.get(r.source)))
  }
 })()
 return {parts:data.parts.length,relations:data.relations.length}
}
