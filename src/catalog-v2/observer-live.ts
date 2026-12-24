import {createHash} from 'node:crypto'
import type Database from 'better-sqlite3'
import type {Session} from '../session.ts'
import type {Scene} from '../table-scene.ts'
import type {CampaignCatalogPins} from './campaign-pins.ts'
import {observerInstanceReference} from './observer.ts'
import type {CatalogObserverStore,ObserverInstance,ObserverKnowledge,ObserverName} from './observer.ts'

export type PersonalObserverAlias={instanceId:string;locale:'ru-RU'|'en-US';name:string;active?:boolean}
type Entry={source:string;instance:ObserverInstance;knowledge:Record<string,ObserverKnowledge>}
const opaque=(campaign:string,kind:string,id:string)=>'live:'+createHash('sha256').update(JSON.stringify([campaign,kind,id])).digest('hex')
const bilingual=(name:string):ObserverName=>({ru:name,en:name})
function entry(campaign:string,source:string,id:string,location:string,name:ObserverName,actors:string[],visibility:ObserverInstance['visibility']='public'):Entry{
 return {source,instance:{instanceId:opaque(campaign,source,id),locationId:location,entityId:`world:${source}:${id}`,name,
  visibility,visibleToActorIds:visibility==='actors'?[...actors]:[],apparentTypeConceptIds:[],apparentParts:[],typeConceptIds:[],parts:[],
  magicNature:'unknown',activeMagicEffect:'unknown',magicSuppressed:false},knowledge:Object.fromEntries(actors.map(actor=>[actor,{}]))}
}
function actorEntries(campaign:string,g:Session,actor:string,location=g.node):Entry[]{
 const result:Entry[]=[]
 for(const npc of g.npcs)result.push(entry(campaign,'npc',npc.id,npc.node,npc.name,[actor]))
 for(const poi of g.pois)result.push(entry(campaign,'poi',poi.id,poi.node,poi.title,[actor],poi.state==='hidden'?'hidden':'public'))
 for(const [key,object]of Object.entries(g.objects??{})){
  const node=g.graph.find(n=>n.id===key)??g.graph.find(n=>n.role===key)
  if(!node)throw Error('observer_object_location_unknown')
  const item=entry(campaign,'object',object.id,node.id,bilingual(object.name),[actor])
  // The mechanics' material is hidden until a perception/Study result records it.
  result.push(item)
 }
 for(const artifact of g.pilot?.gear.items??[]){
  const item=entry(campaign,'artifact',actor+'/'+artifact.id,location,{ru:'Неопознанный предмет',en:'Unidentified item'},[actor],artifact.consumed||artifact.destroyed?'hidden':'actors')
  item.instance.entityId=artifact.templateId
  item.instance.magicNature='confirmed_yes'
  item.instance.magicSuppressed=(g.campaignArtifacts?.suppressed?.[artifact.id]??0)>g.minutes||g.flags.some(f=>f==='antimagic'||f==='emp_antimagic')
  // Identify is a completed engine result; possession, detection and a lack of aura
  // are insufficient evidence of identity or the absence of active magic.
  if(g.campaignRituals?.identified?.[artifact.id])item.knowledge[actor]={identityKnown:true,magicNature:'confirmed_yes',name:bilingual(artifact.name)}
  result.push(item)
 }
 return result
}
/** Runtime migration of source-owned instances. Replays preserve actor discoveries
 * and aliases; vanished sources become hidden without deleting historical evidence. */
export function openLiveCatalogObserver(db:Database.Database,observer:CatalogObserverStore,pins:CampaignCatalogPins){
 function reconcile(campaign:string,entries:Entry[]){
  if(!pins.verify(campaign))return
  const unique=new Map<string,Entry>()
  for(const item of entries){
   const prior=unique.get(item.instance.instanceId)
   if(prior){
    if(prior.instance.entityId!==item.instance.entityId||prior.instance.locationId!==item.instance.locationId)throw Error('observer_source_identity_conflict')
    Object.assign(prior.knowledge,item.knowledge)
   }else unique.set(item.instance.instanceId,item)
  }
  const existing=db.prepare("SELECT truth_json FROM catalog_observer_instances WHERE campaign_id=? AND instance_id LIKE 'live:%'").all(campaign) as {truth_json:string}[]
  for(const row of existing){const old=JSON.parse(row.truth_json) as ObserverInstance
   if(!unique.has(old.instanceId)&&old.visibility!=='hidden')observer.upsertInstance(campaign,{...old,visibility:'hidden',visibleToActorIds:[]})
  }
  for(const {instance,knowledge}of unique.values()){
   observer.upsertInstance(campaign,instance)
   for(const [actor,known]of Object.entries(knowledge))observer.mergeKnowledge(campaign,actor,instance.instanceId,known)
  }
 }
 function solo(campaign:string,g:Session,actor:string){if(!pins.verify(campaign))return;reconcile(campaign,actorEntries(campaign,g,actor))}
 function table(campaign:string,s:Scene){
  if(!pins.verify(campaign))return
  const entries:Entry[]=[],actors=Object.keys(s.actors)
  for(const [actor,g]of Object.entries(s.actors))entries.push(...actorEntries(campaign,g,actor,s.campaign?.current??g.node))
  // Graph POIs are authored public scene features. Node secrets are never copied.
  for(const node of s.campaign?.graph.nodes??[])entries.push(entry(campaign,'feature',node.id,node.id,node.poi,actors))
  for(const [location,npcs]of Object.entries(s.influence?.npcs??{}))for(const npc of npcs){
   const authored=entry(campaign,'npc',npc.id,location,npc.name,actors)
   const old=entries.findIndex(e=>e.instance.instanceId===authored.instance.instanceId)
   if(old>=0)entries[old]=authored;else entries.push(authored)
  }
  reconcile(campaign,entries)
 }
 function personalAlias(campaign:string,location:string,actor:string,input:unknown){
  if(!pins.verify(campaign))throw Error('observer_requires_catalog_v2')
  if(!input||typeof input!=='object'||Array.isArray(input))throw Error('invalid_observer_alias')
  const request=input as PersonalObserverAlias
  if(Object.keys(input).some(key=>!['instanceId','locale','name','active'].includes(key))||typeof request.instanceId!=='string'||
   !['ru-RU','en-US'].includes(request.locale)||typeof request.name!=='string'||!request.name.trim()||request.name.length>120||
   (request.active!==undefined&&typeof request.active!=='boolean'))throw Error('invalid_observer_alias')
  const target=observer.query(campaign,location,{role:'player',actorId:actor}).find(item=>observerInstanceReference(campaign,item.instanceId)===request.instanceId)
  if(!target)throw Error('observer_instance_not_visible')
  observer.setAlias(campaign,{instanceId:target.instanceId,scope:'personal',actorId:actor,locale:request.locale==='ru-RU'?'ru':'en',name:request.name.trim(),active:request.active})
 }
 /** Adapt existing views before they build inventory/action labels. This copy is
  * presentation-only: engine action IDs and the authoritative source stay intact. */
 function playerSession(campaign:string,source:Session,actor:string|null,location=source.node):Session{
  if(!pins.verify(campaign))return source
  const copy=structuredClone(source),role=actor?{role:'player' as const,actorId:actor}:{role:'public' as const}
  const seen=new Map(observer.query(campaign,location,role).map(item=>[item.instanceId,item]))
  const names=(kind:string,id:string)=>{const item=seen.get(opaque(campaign,kind,id));return item?{en:item.aliases.en||item.name.en,ru:item.aliases.ru||item.name.ru}:undefined}
  for(const npc of copy.npcs){const name=names('npc',npc.id);if(name)npc.name=name}
  for(const poi of copy.pois){const name=names('poi',poi.id);if(name)poi.title=name}
  for(const object of Object.values(copy.objects??{})){const name=names('object',object.id);if(name)object.name=name[copy.config.locale==='ru-RU'?'ru':'en']}
  for(const item of copy.pilot?.gear.items??[]){
   const name=actor?names('artifact',actor+'/'+item.id):undefined
   item.name=name?.[copy.config.locale==='ru-RU'?'ru':'en']??(copy.config.locale==='ru-RU'?'Неопознанный предмет':'Unidentified item')
  }
  return copy
 }
 function playerTable(campaign:string,source:Scene,actor:string|null):Scene{
  if(!pins.verify(campaign))return source
  const copy=structuredClone(source)
  for(const [owner,g]of Object.entries(copy.actors)){
   // Only the recipient's private equipment is eligible for identified names.
   copy.actors[owner]=playerSession(campaign,g,actor===owner?actor:null,copy.campaign?.current??g.node)
   if(actor!==owner){
    const visible=playerSession(campaign,g,actor,copy.campaign?.current??g.node)
    copy.actors[owner].npcs=visible.npcs;copy.actors[owner].pois=visible.pois;copy.actors[owner].objects=visible.objects
   }
  }
  if(copy.campaign){
   const role=actor?{role:'player' as const,actorId:actor}:{role:'public' as const}
   for(const item of observer.query(campaign,copy.campaign.current,role)){
    const node=copy.campaign.graph.nodes.find(n=>opaque(campaign,'feature',n.id)===item.instanceId)
    if(node)node.poi={en:item.aliases.en||item.name.en,ru:item.aliases.ru||item.name.ru}
   }
  }
  return copy
 }
 const atomicSolo=db.transaction(solo),atomicTable=db.transaction(table)
 return {solo:(...args:Parameters<typeof solo>)=>db.inTransaction?solo(...args):atomicSolo.immediate(...args),
  table:(...args:Parameters<typeof table>)=>db.inTransaction?table(...args):atomicTable.immediate(...args),personalAlias,playerSession,playerTable}
}
