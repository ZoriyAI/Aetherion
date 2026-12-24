import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,realpathSync,mkdirSync,mkdtempSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join,resolve} from 'node:path'
import Database from 'better-sqlite3'
import {stableJson} from './export-srd-review.mjs'
import {registry,REGISTRY_SHA256} from '../src/catalog-v2/registry.ts'
import {openVerifiedCatalog} from '../src/catalog-v2/runtime.ts'
import {populateCatalogStructure} from './catalog-v2-structure.mjs'

const file=name=>new URL('../'+name,import.meta.url)
const json=name=>JSON.parse(readFileSync(file('data/catalog-v2/'+name+'.json'),'utf8'))
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const bool=v=>{if(typeof v!=='boolean')throw Error('unknown boolean');return Number(v)}

function verifiedSource(){
 const files=new Map()
 const sums=readFileSync(file('docs/srd-review/SHA256SUMS'),'utf8')
 for(const line of sums.trimEnd().split('\n')){
  const m=/^([0-9a-f]{64})  ([a-zA-Z0-9_.-]+)$/.exec(line)
  if(!m||files.has(m[2]))throw Error('bad source manifest')
  const bytes=readFileSync(file('docs/srd-review/'+m[2]))
  if(hash(bytes)!==m[1])throw Error('source hash mismatch '+m[2])
  files.set(m[2],bytes.toString())
 }
 const manifest=JSON.parse(files.get('manifest.json'))
 const read=name=>files.get(name).trimEnd().split('\n').map(line=>{
  const {content_sha256,...r}=JSON.parse(line)
  if(hash(stableJson(r))!==content_sha256)throw Error('review digest mismatch '+r.entityKey)
  return {...r,content_sha256}
 })
 const rows=Object.entries(manifest.counts.byDomain).flatMap(([domain,count])=>{
  const batch=read('entities.'+domain+'.jsonl')
  if(batch.length!==count||batch.some(r=>r.domain!==domain||!r.entityKey.startsWith(domain+':')||r.license!=='CC-BY-4.0'))throw Error('invalid projection '+domain)
  return batch
 })
 const books=read('canonical-reference.jsonl')
 if(books.length!==manifest.counts.canonicalReference)throw Error('missing canonical cards')
 return {rows,books,manifest,reviewSha256:hash(sums)}
}
function populate(db,source){
 const {rows,books,manifest,reviewSha256}=source
 const meta=db.prepare('INSERT INTO catalog_meta VALUES(?,?)')
 for(const [key,value] of Object.entries({registrySha256:REGISTRY_SHA256,reviewSha256,
  catalogSnapshotSha256:manifest.catalogSnapshotSha256,unifiedSnapshotSha256:manifest.unifiedSnapshotSha256}))meta.run(key,value)
 const axes=db.prepare('INSERT INTO vocab_axes VALUES(?,?)')
 for(const a of registry.axes)axes.run(a.axis_id,a.allows_multiple)
 const concepts=new Map(registry.concepts.map(c=>[c.concept_id,c]))
 const concept=db.prepare('INSERT INTO concepts VALUES(?,?,?,?,?)'),inserted=new Set()
 function add(c,path=new Set()){
  if(inserted.has(c.concept_id))return
  if(path.has(c.concept_id))throw Error('cyclic concept')
  if(c.parent)add(concepts.get(c.parent),path.add(c.concept_id))
  concept.run(c.concept_id,c.axis_id,c.parent,c.ru,c.en);inserted.add(c.concept_id)
 }
 for(const c of registry.concepts)add(c)
 const relations=db.prepare('INSERT INTO relation_types VALUES(?,?)')
 for(const r of registry.relations_spec)relations.run(r.relation_type,bool(r.acyclic))
 const entity=db.prepare('INSERT INTO catalog_entities VALUES(?,?,?,?,?,?,?,?,?)')
 const monster=db.prepare('INSERT INTO mech_monsters(entity_id,cr,ac,hp,walk_ft,swim_ft,fly_ft) VALUES(?,?,?,?,?,?,?)')
 const equipment=db.prepare('INSERT INTO mech_equipment VALUES(?,?,?,?,?,?,?,?)')
 const spell=db.prepare('INSERT INTO mech_spells(entity_id,level,ritual,concentration,casting_time) VALUES(?,?,?,?,?)')
 const facet=db.prepare('INSERT INTO entity_facets VALUES(?,?,?)')
 const corrections=json('domain-corrections'),links=json('reviewed-links')
 const legacy=new Map()
 for(const r of rows){
  const key=r.entityKey,domain=corrections[key]??r.domain,m=r.mechanics
  const id=domain===r.domain?key:domain+':'+r.slug
  if(legacy.has(key))throw Error('repeated legacy key')
  legacy.set(key,id)
  const magic=domain==='magic_item'?'confirmed_yes':['rule_taxonomy','spell'].includes(domain)?'not_applicable':'unknown'
  entity.run(id,key,domain,r.category,r.nameRu,r.nameEn,r.admission.status,magic,r.content_sha256)
  const tag=concept=>facet.run(id,concepts.get(concept).axis_id,concept)
  tag('domain:'+domain)
  if(r.rarity)tag('rarity:'+r.rarity)
  if(domain==='monster'){
   monster.run(id,r.cr,m.ac,m.hp,m.speeds.walk??null,m.speeds.swim??null,m.speeds.fly??null)
   tag('ctype:'+m.creatureType);tag('size:'+m.size)
   for(const env of r.environments)tag('env:'+env)
  }else if(domain==='spell'){
   spell.run(id,m.level,bool(m.ritual),bool(m.concentration),m.castingTime)
   tag('school:'+m.school)
  }else if(domain==='rule_taxonomy'){
   if(concepts.has('rulekind:'+r.category))tag('rulekind:'+r.category)
  }else{
   const damage=m.damageDice
   if(damage!=null&&!/^(?:[1-9][0-9]*d(?:4|6|8|10|12|20)|[1-9][0-9]*)$/.test(damage))throw Error('invalid damage '+id)
   const fixed=damage!=null&&!damage.includes('d')
   equipment.run(id,domain,r.costCp,r.weightLb,m.baseAc??null,fixed?null:damage??null,fixed?Number(damage):null,m.mastery??null)
   if(m.damageType)tag('dmg:'+m.damageType)
   if(domain==='armor')tag(r.category==='shield'?'obj:shield':'obj:armor_piece')
   else if(domain==='weapon')tag('obj:weapon')
   else if(concepts.has('obj:'+r.category))tag('obj:'+r.category)
  }
 }
 for(const key of Object.keys(corrections))if(!legacy.has(key))throw Error('stale correction '+key)
 const card=db.prepare('INSERT INTO canonical_reference_books VALUES(?,?,?)')
 const alias=db.prepare('INSERT INTO canonical_key_aliases VALUES(?,?)')
 const offer=db.prepare('INSERT INTO trade_offers VALUES(?,?)')
 const unresolved=[],many=[]
 for(const r of books){
  const key=r.entityKey
  card.run(key,r.taxonomy.l3,r.content_sha256)
  const targets=links[key]??(legacy.has(key)?[key]:[])
  if(r.domain==='market'){
   if(targets.length>1)throw Error('ambiguous offer')
   offer.run(key,targets.length?legacy.get(targets[0]):null)
  }else for(const target of targets)alias.run(key,legacy.get(target))
  if(!targets.length)unresolved.push(key)
  if(targets.length>1)many.push(key)
 }
 const structureBytes=readFileSync(file('data/catalog-v2/reviewed-structure.json'))
 const structure=populateCatalogStructure(db,rows,legacy,registry,JSON.parse(structureBytes.toString()))
 meta.run('structureSha256',hash(structureBytes))
 const bookKeys=new Set(books.map(r=>r.entityKey))
 for(const [key,targets] of Object.entries(links)){
  if(!targets.length||targets.some(t=>!legacy.has(t)))throw Error('missing link target '+key)
  if(!bookKeys.has(key)){
   if(!key.startsWith('market:')||targets.length!==1)throw Error('unreviewed link '+key)
   offer.run(key,legacy.get(targets[0]))
  }
 }
 return {entities:rows.length,books:books.length,...structure,structureSha256:hash(structureBytes),unresolved,many}
}
export function buildCatalogV2(base){
 const source=verifiedSource()
 mkdirSync(base,{recursive:true})
 const dir=mkdtempSync(join(base,'candidate-'))
 const path=join(dir,'catalog-v2.sqlite')
 const db=new Database(path)
 let counts
 try{
  db.pragma('journal_mode=PERSIST');db.pragma('temp_store=MEMORY');db.pragma('foreign_keys=ON');db.pragma('synchronous=FULL')
  if(db.pragma('foreign_keys',{simple:true})!==1)throw Error('foreign keys disabled')
  counts=db.transaction(()=>{
   db.exec(readFileSync(file('src/catalog-v2/schema.sql'),'utf8'))
   return populate(db,source)
  })()
 }finally{db.close()}
 const sha256=hash(readFileSync(path))
 const receipt={sha256,registrySha256:REGISTRY_SHA256,reviewSha256:source.reviewSha256,...counts}
 openVerifiedCatalog(path,sha256,{snapshotSha256:source.manifest.catalogSnapshotSha256,bilingualSha256:source.manifest.unifiedSnapshotSha256}).close()
 writeFileSync(join(dir,'verified.json'),JSON.stringify(receipt,null,2)+'\n',{flag:'wx'})
 return {path,...receipt}
}
if(process.argv[1]&&realpathSync(process.argv[1])===fileURLToPath(import.meta.url))
 console.log(JSON.stringify(buildCatalogV2(resolve(process.argv[2]??fileURLToPath(file('.local/catalog-v2')))),null,2))
