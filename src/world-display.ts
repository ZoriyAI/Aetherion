import type {View,Action} from './contract.ts'
import type {WorldRoster} from './world-contract.ts'
import type {ClassCharacter} from './classes.ts'
import type {ArtifactState} from './artifacts.ts'
import type {SkillEntry} from './systems.ts'
import {CLASS_CATALOG,ORIGIN_FEATS} from './classes.ts'
import {WorldDisplayLexicon} from './display-lexicon.ts'

export type WorldDisplay={
 worldName:string
 className:string
 classes:{name:string,subclass?:string,level:number}[]
 speciesName?:string
 backgroundName?:string
 originFeatName?:string
 originFeatures:string[]
 speciesTraits:string[]
 currencyName:string
 currencyDetail:string
 shortRestName:string
 longRestName:string
 attunementName:string
 powerName:string
 resources:{name:string,remaining:number,max:number,recovery:string}[]
 slots:{name:string,level:number,remaining:number,max:number,recovery:string}[]
 terms:Record<string,string>
}
type DisplayView=View&{sheet?:ClassCharacter,gear?:ArtifactState,skillSheet?:Record<string,SkillEntry>,worldDisplay?:WorldDisplay}

/** Translate presentation only. Input aliases are never returned to player or model. */
export function projectWorldText(text:string,roster:WorldRoster):string{
 return new WorldDisplayLexicon(roster).text(text)
}

/** The returned view is detached. Mechanical IDs, numbers and command availability are preserved. */
export function projectWorldView(view:View,roster:WorldRoster):View{
 const {worldRoster:_privateRoster,...publicView}=view
 const projected=structuredClone(publicView) as DisplayView
 const lex=new WorldDisplayLexicon(roster),text=(value:string)=>lex.text(value)
 const ru=view.locale==='ru-RU',tr=(ruText:string,enText:string)=>ru?ruText:enText
 const o=roster.ontology,sheet=projected.sheet
 const name=(id:string,fallback:string)=>lex.name(id)??text(fallback)
 const classes=(sheet?.classes??(view.classId?[{classId:view.classId,level:view.hero.level}]:[])).map(c=>{
  const definition=CLASS_CATALOG.find(d=>d.id===c.classId)
  const card=roster.classes.find(d=>d.canonicalId==='class:'+c.classId)
  const subclassId='subclassId'in c?c.subclassId:undefined
  const index=definition?.subclasses.findIndex(s=>s.id===subclassId)??-1
  const subclass=subclassId?lex.name(`subclass:${c.classId}:${subclassId}`,`subclass:${subclassId}`)??card?.subclassPreviews[index]:undefined
  return {name:card?.diegeticName??text(definition?.name[ru?'ru':'en']??c.classId),level:c.level,...(subclass?{subclass}:{})}
 })
 const origin=sheet?.origin
 const featureName=(id:string)=>{
  const aliases:Record<string,string>={'cleric-channel-divinity':'channel-divinity','paladin-channel-divinity':'channel-divinity','divine-smite-free':'divine-smite','hunters-mark-free':'favored-enemy','focus':'monks-focus','sorcery-points':'font-of-magic','luck':'lucky','magic-initiate-free':'magic-initiate'}
  const canonical=aliases[id]??id
  const feature=sheet?.features.find(f=>f.id===canonical)??CLASS_CATALOG.flatMap(c=>c.features).find(f=>f.id===canonical)??ORIGIN_FEATS.find(f=>f.id===canonical)
  return lex.name('resource:'+id,'feat:'+id,'feat:'+canonical,'origin-feat:'+id)??text(feature?.name[ru?'ru':'en']??id)
 }
 const recovery=(kind:'short'|'long')=>kind==='short'?o.shortRestName:o.longRestName
 const terms:Record<string,string>={}
 for(const id of sheet?.savingThrows??[])terms[id]=id
 for(const skill of Object.values(projected.skillSheet??{})){
  const alias=lex.skill(skill.id)
  if(alias)skill.name={ru:alias,en:alias}
  else skill.name={ru:text(skill.name.ru),en:text(skill.name.en)}
  terms[skill.id]=skill.name[ru?'ru':'en']
 }
 projected.worldDisplay={worldName:o.worldName,className:classes.map(c=>[c.name,c.subclass,c.level].filter(Boolean).join(' · ')).join(' / ')||tr('Герой','Hero'),classes,
  ...(origin||view.speciesId?{speciesName:name('species:'+(origin?.speciesId??view.speciesId),origin?.speciesId??view.speciesId!)}:{}),
  ...(origin||view.backgroundId?{backgroundName:name('background:'+(origin?.backgroundId??view.backgroundId),origin?.backgroundId??view.backgroundId!)}:{}),
  ...(origin?{originFeatName:featureName(origin.featId)}:{}),
  originFeatures:(sheet?.feats??[]).map(featureName),speciesTraits:roster.species.find(s=>s.canonicalId==='species:'+(origin?.speciesId??view.speciesId))?.diegeticTraits.map(text)??[],
  currencyName:o.currencyName.match(/^(.+?):\s+.*\(1:10:100\)$/u)?.[1]??o.currencyName,currencyDetail:o.currencyName,shortRestName:o.shortRestName,longRestName:o.longRestName,attunementName:o.attunementName,powerName:o.powerParadigm,
  resources:Object.entries(sheet?.resources??{}).map(([id,r])=>({name:featureName(id),remaining:r.remaining,max:r.max,recovery:[recovery(r.recovery),...(r.shortRecovery===undefined?[]:[`${o.shortRestName}: +${r.shortRecovery}`])].join(' · ')})),
  slots:[...(sheet?.slots.standard??[]).flatMap((remaining,i)=>(sheet?.slots.standardMax[i]??0)>0?[{name:lex.name('resource:spell_slots')??tr('Заряд','Charge'),level:i+1,remaining,max:sheet!.slots.standardMax[i],recovery:o.longRestName}]:[]),...(sheet?.slots.pact.max?[{name:name('feat:pact-magic',o.powerParadigm),...sheet.slots.pact,recovery:o.shortRestName}]:[])],terms}
 for(const key of ['chapter','gm','objective','location','light','time','outcome'] as const)if(projected[key]!==undefined)projected[key]=text(projected[key]!)
 projected.hero.resourceName=text(projected.hero.resourceName)
 projected.clock.name=text(projected.clock.name)
 projected.clues=projected.clues.map(text);projected.chronicle=projected.chronicle.map(text)
 const actionName=(action:Action)=>{
  if(action.aim)return text(action.label)
  const parts=action.id.split(':')
  if(parts[0]==='class'){
   const adapted=parts[1]==='spell'?lex.name('spell:'+parts[3]):lex.name('feat:'+parts[2],'spell:'+parts[2],'resource:'+parts[2])
   if(adapted)return adapted+(action.label.includes(' · ')?text(action.label.slice(action.label.indexOf(' · '))):'')
  }
  if(action.id==='short-rest')return o.shortRestName+action.label.slice(action.label.indexOf(' · ')>=0?action.label.indexOf(' · '):action.label.length)
  if(action.id==='long-rest')return o.longRestName+action.label.slice(action.label.indexOf(' · ')>=0?action.label.indexOf(' · '):action.label.length)
  if(action.id==='skill'){
   const adapted=lex.name('action:skill:'+view.archetype)
   if(adapted)return adapted+(action.label.includes(' · ')?text(action.label.slice(action.label.indexOf(' · '))):'')
  }
  if(action.id==='potion'){
   const adapted=lex.name('item:potion','item:potion_healing')
   if(adapted)return adapted+(action.economy==='bonus'?tr(' · бонус',' · bonus'):'')
  }
  if(parts[0]==='pilot'&&parts[1]==='subclass'){
   const definition=CLASS_CATALOG.find(c=>c.id===parts[2]),index=definition?.subclasses.findIndex(s=>s.id===parts[3])??-1
   const adapted=lex.name(`subclass:${parts[2]}:${parts[3]}`,`subclass:${parts[3]}`)??roster.classes.find(c=>c.canonicalId==='class:'+parts[2])?.subclassPreviews[index]
   if(adapted)return tr('Специализация: ','Specialization: ')+adapted
  }
  const spell=lex.name('action:'+action.id,'spell:'+({'faith':'shield-of-faith','spiritual-strike':'spiritual-weapon'}[action.id]??action.id),'feat:'+action.id)
  if(spell)return spell+(action.label.includes(' · ')?text(action.label.slice(action.label.indexOf(' · '))):'')
  return text(action.label)
 }
 projected.actions=projected.actions.map(a=>({...a,label:actionName(a),...(a.aim?{aim:{...a.aim,spellName:lex.name('spell:fireball')??text(a.aim.spellName)}}:{}),...(a.recommendation?{recommendation:{reason:text(a.recommendation.reason)}}:{}),...(a.detail?{detail:text(a.detail)}:{})}))
 projected.inventory=projected.inventory.map(item=>({...item,name:name('item:'+item.id,item.name)+((lex.name('item:'+item.id)&&/ ×\d+$/.test(item.name))?item.name.match(/ ×\d+$/)![0]:''),detail:text(item.detail)}))
 projected.nodes=projected.nodes.map(node=>({...node,name:text(node.name)}))
 projected.pois=projected.pois?.map(p=>({...p,title:text(p.title),hint:text(p.hint)}))
 projected.npcs=projected.npcs?.map(n=>({...n,name:text(n.name),goal:text(n.goal),attitude:text(n.attitude)}))
 projected.fronts=projected.fronts?.map(f=>({...f,name:text(f.name)}))
 if(projected.npc)projected.npc={...projected.npc,name:text(projected.npc.name),attitude:text(projected.npc.attitude)}
 if(projected.enemy){projected.enemy.name=text(projected.enemy.name);if(projected.enemy.intent)projected.enemy.intent=text(projected.enemy.intent);if(projected.enemy.minion)projected.enemy.minion.name=text(projected.enemy.minion.name)}
 if(projected.pendingRoll)projected.pendingRoll.label=text(projected.pendingRoll.label)
 if(projected.lastRoll)projected.lastRoll.label=text(projected.lastRoll.label)
 if(sheet){
  sheet.features=sheet.features.map(f=>({...f,name:{ru:featureName(f.id),en:featureName(f.id)}}))
  if(sheet.metaClass)sheet.metaClass.name={ru:text(sheet.metaClass.name.ru),en:text(sheet.metaClass.name.en)}
 }
 if(projected.gear)for(const item of projected.gear.items)item.name=name('item:'+item.id,item.name)
 if(projected.society){
  const society=projected.society
  if(society.culture)society.culture.name=text(society.culture.name)
  society.tags=society.tags.map(text);society.infamy=society.infamy.map(text);society.effects=society.effects.map(text)
  society.factions=society.factions.map(f=>({...f,name:text(f.name),attitude:text(f.attitude)}))
 }
 return projected
}
