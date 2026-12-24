import {createHash} from 'node:crypto'
import {installCampaignSchema} from './campaign-schema.ts'
import {isConcept as matchesConcept} from './query.ts'
import type Database from 'better-sqlite3'

export type ObserverTruth = 'confirmed_yes'|'confirmed_no'|'unknown'|'not_applicable'
export type CatalogObserver = {role:'generator'|'gm'}|{role:'public'}|{role:'player';actorId:string}
export type ObserverPart = {partId:string;roleConceptId:string;materialConceptId:string|null;materialTruth:ObserverTruth;structural:boolean}
export type ObserverName = {en:string;ru:string}
/** Apparent fields are authored public descriptions, never inferred from hidden catalog prose. */
export type ObserverInstance = {
 instanceId:string;locationId:string;entityId:string;name:ObserverName
 visibility:'public'|'actors'|'hidden';visibleToActorIds:string[]
 apparentTypeConceptIds:string[];apparentParts:ObserverPart[]
 typeConceptIds:string[];parts:ObserverPart[]
 magicNature:ObserverTruth;activeMagicEffect:ObserverTruth;magicSuppressed:boolean
}
export type ObserverKnowledge = {
 identityKnown?:boolean;magicNature?:ObserverTruth;activeMagicEffect?:ObserverTruth;name?:ObserverName
 typeConceptIds?:string[];parts?:ObserverPart[]
}
export type ObserverAlias = {instanceId:string;scope:'campaign'|'personal';actorId?:string;locale:'en'|'ru';name:string;active?:boolean}
export type ProjectedObserverInstance = {
 instanceId:string;entityId?:string;name:ObserverName;aliases:ObserverName
 typeConceptIds:string[];parts:ObserverPart[];magicNature:ObserverTruth;activeMagicEffect:ObserverTruth
}
export type ObserverFilters = {
 typeConceptId?:string;structuralMaterialConceptId?:string;anyPartMaterialConceptId?:string
 includeUnknownMaterial?:boolean;magicFilter?:'explicitly_non_magical'|'active_magic_effect_only'|'any'
 name?:string;locale?:'en'|'ru'
}
const truthStates:readonly string[]=['confirmed_yes','confirmed_no','unknown','not_applicable']
function nonempty(value:string){if(typeof value!=='string'||!value.trim())throw new Error('observer_identity_required')}
function truth(value:ObserverTruth){if(!truthStates.includes(value))throw new Error('invalid_observer_truth')}
function validateParts(parts:ObserverPart[]){
 const ids=new Set<string>()
 for(const p of parts){nonempty(p.partId);nonempty(p.roleConceptId);truth(p.materialTruth)
  if(ids.has(p.partId)||typeof p.structural!=='boolean'||(p.materialTruth==='confirmed_yes'&&!p.materialConceptId))throw new Error('invalid_observer_part')
  if(p.materialConceptId!==null)nonempty(p.materialConceptId)
  ids.add(p.partId)
 }
}
function cloneParts(parts:ObserverPart[]):ObserverPart[]{return parts.map(p=>({partId:p.partId,roleConceptId:p.roleConceptId,materialConceptId:p.materialConceptId,materialTruth:p.materialTruth,structural:p.structural}))}
/** Pure allowlist projection. The observer role/actor must come from authenticated server context. */
export function projectObserverInstance(instance:ObserverInstance,observer:CatalogObserver,knowledge:ObserverKnowledge={},aliases:ObserverAlias[]=[]):ProjectedObserverInstance|undefined{
 if(!['player','public','gm','generator'].includes(observer.role))throw new Error('invalid_observer_role')
 const player=observer.role==='player'||observer.role==='public'
 if(observer.role==='public'){
  if(instance.visibility!=='public')return undefined
  knowledge={}
 }
 if(observer.role==='player'){nonempty(observer.actorId)
  if(instance.visibility==='hidden'||(instance.visibility==='actors'&&!instance.visibleToActorIds.includes(observer.actorId)))return undefined
 }
 const knownIdentity=!player||knowledge.identityKnown===true
 const knownName=player?knowledge.name:undefined
 const name={en:knownName?.en??instance.name.en,ru:knownName?.ru??instance.name.ru}
 const names={en:'',ru:''}
 // Campaign and personal aliases are scoped by the repository before this boundary;
 // this additional actor check keeps the pure function safe for mixed alias inputs.
 for(const scope of ['campaign','personal'] as const){
  for(const a of aliases){
   if(a.instanceId!==instance.instanceId||a.scope!==scope||a.active===false)continue
   if(a.scope==='personal'&&(observer.role!=='player'||a.actorId!==observer.actorId))continue
   names[a.locale]=a.name
  }
 }
 return {
  instanceId:instance.instanceId,...(knownIdentity?{entityId:instance.entityId}:{}),name,aliases:names,
  typeConceptIds:[...(!player?instance.typeConceptIds:knowledge.typeConceptIds??instance.apparentTypeConceptIds)],
  parts:cloneParts(!player?instance.parts:knowledge.parts??instance.apparentParts),
  magicNature:player?knowledge.magicNature??'unknown':instance.magicNature,
  activeMagicEffect:player?knowledge.activeMagicEffect??'unknown':instance.magicSuppressed?'confirmed_no':instance.activeMagicEffect
 }
}
/** Every predicate consumes projected values only. Unknown is never a negative observation. */
export function filterObserverInstances(items:ProjectedObserverInstance[],filters:ObserverFilters={},isConcept:(child:string,parent:string)=>boolean=matchesConcept):ProjectedObserverInstance[]{
 return items.filter(item=>{
  if(filters.typeConceptId&&!item.typeConceptIds.some(c=>isConcept(c,filters.typeConceptId!)))return false
  for(const [concept,structural] of [[filters.structuralMaterialConceptId,true],[filters.anyPartMaterialConceptId,false]] as const){
   if(!concept)continue
   const parts=item.parts.filter(p=>!structural||p.structural)
   const match=parts.some(p=>p.materialTruth==='confirmed_yes'&&p.materialConceptId!==null&&isConcept(p.materialConceptId,concept))
   const unknown=parts.length===0||parts.some(p=>p.materialTruth==='unknown')
   if(!match&&!(filters.includeUnknownMaterial&&unknown))return false
  }
  if(filters.magicFilter==='explicitly_non_magical'&&(item.magicNature!=='confirmed_no'||item.activeMagicEffect!=='confirmed_no'))return false
  if(filters.magicFilter==='active_magic_effect_only'&&item.activeMagicEffect!=='confirmed_yes')return false
  if(filters.name){const locale=filters.locale??'ru';const norm=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/ё/g,'е')
   const needle=norm(filters.name);if(!norm(item.name[locale]).includes(needle)&&!norm(item.aliases[locale]).includes(needle))return false
  }
  return true
 })
}

/** Additive campaign-side schema. All keys include campaign identity; no catalog DB is written. */
export function installObserverSchema(db:Database.Database):void{
 installCampaignSchema(db,`CREATE TABLE catalog_observer_instances(
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),instance_id TEXT NOT NULL,location_id TEXT NOT NULL,
  truth_json TEXT NOT NULL CHECK(json_valid(truth_json)),PRIMARY KEY(campaign_id,instance_id));
 CREATE INDEX catalog_observer_by_location ON catalog_observer_instances(campaign_id,location_id,instance_id);
 CREATE TABLE catalog_observer_knowledge(
  campaign_id TEXT NOT NULL,actor_id TEXT NOT NULL,instance_id TEXT NOT NULL,
  knowledge_json TEXT NOT NULL CHECK(json_valid(knowledge_json)),PRIMARY KEY(campaign_id,actor_id,instance_id),
  FOREIGN KEY(campaign_id,instance_id) REFERENCES catalog_observer_instances(campaign_id,instance_id));
 CREATE TABLE catalog_observer_aliases(
  campaign_id TEXT NOT NULL,instance_id TEXT NOT NULL,scope TEXT NOT NULL CHECK(scope IN ('campaign','personal')),
  actor_id TEXT NOT NULL,locale TEXT NOT NULL CHECK(locale IN ('en','ru')),name TEXT NOT NULL,
  active INTEGER NOT NULL CHECK(active IN (0,1)),PRIMARY KEY(campaign_id,instance_id,scope,actor_id,locale),
  CHECK((scope='campaign' AND actor_id='') OR (scope='personal' AND length(actor_id)>0)),
  FOREIGN KEY(campaign_id,instance_id) REFERENCES catalog_observer_instances(campaign_id,instance_id));`)
}
export function openCatalogObserver(db:Database.Database,verifyCampaign:(campaignId:string)=>unknown=()=>undefined){
 installObserverSchema(db)
 function upsertInstance(campaignId:string,instance:ObserverInstance){
  nonempty(campaignId);verifyCampaign(campaignId);nonempty(instance.instanceId);nonempty(instance.locationId);nonempty(instance.entityId)
  if(!['public','actors','hidden'].includes(instance.visibility)||typeof instance.magicSuppressed!=='boolean')throw new Error('invalid_observer_instance')
  nonempty(instance.name.en);nonempty(instance.name.ru);instance.visibleToActorIds.forEach(nonempty);instance.typeConceptIds.forEach(nonempty);instance.apparentTypeConceptIds.forEach(nonempty)
  const prior=db.prepare("SELECT json_extract(truth_json,'$.entityId') AS entityId FROM catalog_observer_instances WHERE campaign_id=? AND instance_id=?").get(campaignId,instance.instanceId) as {entityId:string}|undefined
  if(prior&&prior.entityId!==instance.entityId)throw Error('observer_instance_identity_changed')
  truth(instance.magicNature);truth(instance.activeMagicEffect);validateParts(instance.parts);validateParts(instance.apparentParts)
  db.prepare(`INSERT INTO catalog_observer_instances(campaign_id,instance_id,location_id,truth_json) VALUES(?,?,?,?)
   ON CONFLICT(campaign_id,instance_id) DO UPDATE SET location_id=excluded.location_id,truth_json=excluded.truth_json`).run(campaignId,instance.instanceId,instance.locationId,JSON.stringify(instance))
 }
 function setKnowledge(campaignId:string,actorId:string,instanceId:string,knowledge:ObserverKnowledge){
  nonempty(campaignId);verifyCampaign(campaignId);nonempty(actorId);nonempty(instanceId)
  if(knowledge.name){nonempty(knowledge.name.en);nonempty(knowledge.name.ru)}
  if(knowledge.identityKnown!==undefined&&typeof knowledge.identityKnown!=='boolean')throw new Error('invalid_observer_knowledge')
  if(knowledge.magicNature!==undefined)truth(knowledge.magicNature)
  if(knowledge.activeMagicEffect!==undefined)truth(knowledge.activeMagicEffect)
  knowledge.typeConceptIds?.forEach(nonempty);if(knowledge.parts)validateParts(knowledge.parts)
  db.prepare(`INSERT INTO catalog_observer_knowledge(campaign_id,actor_id,instance_id,knowledge_json) VALUES(?,?,?,?)
   ON CONFLICT(campaign_id,actor_id,instance_id) DO UPDATE SET knowledge_json=excluded.knowledge_json`).run(campaignId,actorId,instanceId,JSON.stringify(knowledge))
 }
 function mergeKnowledge(campaignId:string,actorId:string,instanceId:string,patch:ObserverKnowledge){
  nonempty(campaignId);verifyCampaign(campaignId);nonempty(actorId);nonempty(instanceId)
  const row=db.prepare('SELECT knowledge_json FROM catalog_observer_knowledge WHERE campaign_id=? AND actor_id=? AND instance_id=?').get(campaignId,actorId,instanceId) as {knowledge_json:string}|undefined
  setKnowledge(campaignId,actorId,instanceId,{...(row?JSON.parse(row.knowledge_json):{}),...patch})
 }
 function setAlias(campaignId:string,alias:ObserverAlias){
  nonempty(campaignId);verifyCampaign(campaignId);nonempty(alias.instanceId);nonempty(alias.name)
  if(!['campaign','personal'].includes(alias.scope)||!['en','ru'].includes(alias.locale)||(alias.active!==undefined&&typeof alias.active!=='boolean'))throw Error('invalid_observer_alias')
  if(alias.scope==='personal')nonempty(alias.actorId??'')
  db.prepare(`INSERT INTO catalog_observer_aliases(campaign_id,instance_id,scope,actor_id,locale,name,active) VALUES(?,?,?,?,?,?,?)
   ON CONFLICT(campaign_id,instance_id,scope,actor_id,locale) DO UPDATE SET name=excluded.name,active=excluded.active`)
   .run(campaignId,alias.instanceId,alias.scope,alias.scope==='personal'?alias.actorId:'',alias.locale,alias.name,alias.active===false?0:1)
 }
 function query(campaignId:string,locationId:string,observer:CatalogObserver,filters:ObserverFilters={},isConcept?:(child:string,parent:string)=>boolean){
  nonempty(campaignId);verifyCampaign(campaignId);nonempty(locationId);if(observer.role==='player')nonempty(observer.actorId)
  const rows=db.prepare('SELECT instance_id,truth_json FROM catalog_observer_instances WHERE campaign_id=? AND location_id=? ORDER BY instance_id').all(campaignId,locationId) as {instance_id:string;truth_json:string}[]
  const knowledge=db.prepare('SELECT knowledge_json FROM catalog_observer_knowledge WHERE campaign_id=? AND actor_id=? AND instance_id=?')
  const aliasRows=db.prepare(`SELECT instance_id AS instanceId,scope,actor_id AS actorId,locale,name FROM catalog_observer_aliases
   WHERE campaign_id=? AND instance_id=? AND active=1 AND (scope='campaign' OR (scope='personal' AND actor_id=?)) ORDER BY scope,locale`)
  const projected:ProjectedObserverInstance[]=[]
  for(const row of rows){
   const actorId=observer.role==='player'?observer.actorId:''
   const k=observer.role==='player'?knowledge.get(campaignId,actorId,row.instance_id) as {knowledge_json:string}|undefined:undefined
   const aliases=aliasRows.all(campaignId,row.instance_id,actorId) as ObserverAlias[]
   const item=projectObserverInstance(JSON.parse(row.truth_json),observer,k?JSON.parse(k.knowledge_json):{},aliases)
   if(item)projected.push(item)
  }
  return filterObserverInstances(projected,filters,isConcept)
 }
 return {upsertInstance,setKnowledge,mergeKnowledge,setAlias,query}
}
export type CatalogObserverStore=ReturnType<typeof openCatalogObserver>

/** The wire carries only the localized player-visible names. Never forward
 * instance identifiers, original template keys or knowledge records. */
export function sceneObjectNames(store:CatalogObserverStore,campaign:string,location:string,actor:string|null,locale:string){
 const lang=locale==='ru-RU'?'ru':'en'
 const items=store.query(campaign,location,actor?{role:'player',actorId:actor}:{role:'public'})
 return items.map(item=>item.aliases[lang]||item.name[lang])
}

/** Stable opaque identities allow a recipient to name an observed instance. Truth,
 * template IDs, parts and knowledge records never cross this wire boundary. */
export function observerInstanceReference(campaign:string,instance:string){
 return 'observed:'+createHash('sha256').update(JSON.stringify([campaign,instance])).digest('hex')
}
export function sceneInstanceView(store:CatalogObserverStore,campaign:string,location:string,actor:string|null,locale:string){
 const lang=locale==='ru-RU'?'ru':'en'
 return store.query(campaign,location,actor?{role:'player',actorId:actor}:{role:'public'}).map(item=>({
  id:observerInstanceReference(campaign,item.instanceId),name:item.aliases[lang]||item.name[lang],magicNature:item.magicNature,activeMagicEffect:item.activeMagicEffect
 }))
}
export type SceneInstanceView=ReturnType<typeof sceneInstanceView>
