import {BACKGROUNDS, CLASS_CATALOG, ORIGIN_FEATS, SPECIES} from './classes.ts'
import {CLASSES, ITEMS} from './rules-content.ts'
import {SKILLS} from './systems.ts'
import type {WorldRoster} from './world-contract.ts'

const normalize=(id:string)=>id.toLowerCase().replace(/[_ -]/g,'')
const escape=(text:string)=>text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
type Replacement={source:string,target:string}

/** A per-roster, server-only translator. Never serialize aliases, taboo words or ontology. */
export class WorldDisplayLexicon {
 readonly roster:WorldRoster
 private readonly names=new Map<string,string>()
 private readonly replacements=new Map<string,Replacement>()
 private readonly protectedNames=new Set<string>()
 private readonly pattern:RegExp
 constructor(roster:WorldRoster){
  this.roster=roster
  for(const entry of [...roster.classes,...roster.species,...roster.backgrounds,...roster.lexicon])this.names.set(normalize(entry.canonicalId),entry.diegeticName)
  const add=(source:string|undefined,target:string|undefined)=>{
   if(!source?.trim()||!target?.trim()||source.toLowerCase()===target.toLowerCase())return
   this.replacements.set(source.toLowerCase(),{source,target})
  }
  for(const entry of roster.lexicon)for(const source of entry.aliases??[])add(source,entry.diegeticName)
  for(const c of CLASS_CATALOG){
   const target=this.name('class:'+c.id)
   add(c.name.ru,target);add(c.name.en,target)
   for(const f of c.features){const name=this.name('feat:'+f.id);add(f.name.ru,name);add(f.name.en,name)}
  }
  for(const c of SPECIES){const name=this.name('species:'+c.id);add(c.name.ru,name);add(c.name.en,name)}
  for(const c of BACKGROUNDS){const name=this.name('background:'+c.id);add(c.name.ru,name);add(c.name.en,name)}
  for(const c of ORIGIN_FEATS){const name=this.name('origin-feat:'+c.id,'feat:'+c.id);add(c.name.ru,name);add(c.name.en,name)}
  for(const [id,item]of Object.entries(ITEMS)){const name=this.name('item:'+id);add(item.name.ru,name);add(item.name.en,name)}
  for(const [id,c]of Object.entries(CLASSES)){const name=this.name('action:skill:'+id.toUpperCase());add(c.skill.ru.split(' · ')[0],name);add(c.skill.en.split(' · ')[0],name)}
  for(const skill of SKILLS){const name=this.skill(skill.id);add(skill.name.ru,name);add(skill.name.en,name)}
  for(const [id,name]of Object.entries(roster.ontology.toolAliases))add(id,name)
  const o=roster.ontology
  const ru=/[а-яё]/iu.test(o.worldName),tr=(r:string,e:string)=>ru?r:e
  for(const source of ['Gold','Золото','золотые монеты','gold coins'])add(source,o.currencyName)
  for(const source of ['Short rest','Короткий отдых','короткого отдыха','коротком отдыхе','короткий отдых'])add(source,o.shortRestName)
  for(const source of ['Long rest','Длинный отдых','длинного отдыха','длинном отдыхе','длинный отдых'])add(source,o.longRestName)
  for(const source of ['Attunement','настройка артефактов','настройки','настройка'])add(source,o.attunementName)
  for(const source of ['Magic action','Магическое действие','Magic','Магия'])add(source,o.powerParadigm)
  for(const source of ['Spell slots','Spell slot','Slot','Slots','Ячейка заклинаний','Ячейки заклинаний','Ячейки'])add(source,this.name('resource:spell_slots')??tr('Заряды','Charges'))
  for(const source of ['Spell','Spells','Заклинание','Заклинания','Заклинаний'])add(source,tr('Воздействие','Effect'))
  for(const source of ['Cantrip','Заговор'])add(source,tr('Приём без заряда','Effect without a charge'))
  for(const source of ['Magical light','Магический свет'])add(source,tr('Освещение','Illumination'))
  if(ru)for(const [source,target]of Object.entries({Bonus:'Бонус',Free:'Свободно',Concentration:'Концентрация',Resistance:'Сопротивление'}))add(source,target)
  for(const source of ['Эфир','Aether'])add(source,o.powerParadigm)
  for(const [id,name]of Object.entries(o.damageManifestations)){add('damage:'+id.toLowerCase(),name);add(id,name)}
  const protectedNames=[...this.names.values(),o.powerParadigm,o.currencyName,o.shortRestName,o.longRestName,o.attunementName,...Object.values(o.damageManifestations),...Object.values(o.skillAliases),...Object.values(o.toolAliases)].filter(Boolean)
  for(const name of protectedNames)this.protectedNames.add(name.toLowerCase())
  const sources=[...new Set([...protectedNames,...[...this.replacements.values()].map(r=>r.source)])].sort((a,b)=>b.length-a.length)
  this.pattern=new RegExp(`(?<![\\p{L}\\p{N}_])(?:${sources.map(escape).join('|')})(?![\\p{L}\\p{N}_])`,'giu')
 }
 name(...ids:string[]):string|undefined{
  for(const id of ids){const name=this.names.get(normalize(id));if(name)return name}
 }
 skill(id:string):string|undefined{
  return Object.entries(this.roster.ontology.skillAliases).find(([key])=>normalize(key.replace(/^skill:/,''))===normalize(id))?.[1]??this.name('skill:'+id)
 }
 text(text:string):string{
  if(!text)return text
  // One pass prevents generated text from being translated again by an alias for another entry.
  // Protect existing world names as well, including names that contain a canonical alias.
  return text.replace(this.pattern,match=>this.protectedNames.has(match.toLowerCase())?match:this.replacements.get(match.toLowerCase())?.target??match)
 }
}
