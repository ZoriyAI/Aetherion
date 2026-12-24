import {CHARACTER_WEAPONS} from './character-equipment.ts'
import type {Action} from './contract.ts'
import type {WorldRoster} from './world-contract.ts'
import type {ClassId} from './classes.ts'
import {CLASS_CATALOG,BACKGROUNDS,SPECIES} from './classes.ts'
import type {DiegeticEntry} from '../engine/diegetic_world_metamorphosis_v15.ts'

const normalize=(text:string)=>text.normalize('NFKC').toLowerCase().replaceAll('ё','е').replace(/[«»“”"']/gu,'').replace(/\s+/gu,' ').trim()
function occurrences(text:string,phrase:string):{start:number,end:number}[]{
 const needle=normalize(phrase),found:{start:number,end:number}[]=[];if(!needle)return found
 let from=0
 while(from<=text.length){const index=text.indexOf(needle,from);if(index<0)break
  const before=[...text.slice(0,index)].at(-1)??'',after=[...text.slice(index+needle.length)][0]??''
  if(!/[\p{L}\p{N}_]/u.test(before)&&!/[\p{L}\p{N}_]/u.test(after))found.push({start:index,end:index+needle.length})
  from=index+needle.length
 }
 return found
}
const boundary=(phrase:string)=>({test:(text:string)=>occurrences(text,phrase).length>0})
const negative=/(?<![\p{L}\p{N}_])(?:не|ни|not|never|dont|don't|do not)(?![\p{L}\p{N}_])/u
const command=/(?<![\p{L}\p{N}_])(?:применяю|примени|использую|используй|активирую|активируй|кастую|кастуй|колдую|сотворяю|сотвори|накладываю|наложи|выпиваю|выпей|пью|пей|бью|ударяю|ударь|атакую|атакуй|стреляю|выстрели|бросаю|брось|включаю|включи|лечу|исследую|изучаю|осматриваю|выбираю|cast|casting|use|apply|activate|drink|drinking|quaff|sip|attack|strike|hit|fire|shoot|investigate|study|inspect|choose)(?![\p{L}\p{N}_])|(?:хочу|давай)\s+(?:применить|использовать|активировать|выпить|кастовать|сотворить|атаковать)/u
type CommandDomain='spell'|'consume'|'attack'|'observe'|'generic'
function commandDomain(verb:string):CommandDomain {
 if(/(?:каст|колду|сотвор|наклады|налож|cast)/u.test(verb))return 'spell'
 if(/(?:выпи|выпе|пью|пей|drink|quaff|sip)/u.test(verb))return 'consume'
 if(/(?:бью|удар|атак|стреля|выстрел|attack|strike|hit|fire|shoot)/u.test(verb))return 'attack'
 if(/(?:исслед|изуч|осматр|investigate|study|inspect|выбира|choose)/u.test(verb))return 'observe'
 return 'generic'
}
const weaponIds=new Set([...Object.keys(CHARACTER_WEAPONS),'starterWeapon','blade'])
function belongsToDomain(entry:DiegeticEntry,domain:CommandDomain):boolean {
 const [kind,...parts]=entry.canonicalId.split(':'),id=parts.join(':')
 if(domain==='spell')return kind==='spell'
 if(domain==='consume')return kind==='item'&&(entry.physicalForm==='consumable_external'||id==='potion'||id==='potion_healing')
 if(domain==='attack')return kind==='item'&&weaponIds.has(id)
 return domain==='generic'
}
const reported=/(?:^|[\s:])(?:npc|нпс|мастер|ведущий|рассказчик)(?:[\s,:]|$)|(?:говорит|сказал|сказала|says|said)\s*[:«“"']/iu
const clauses=(text:string)=>normalize(text).split(/[,;.!?]|\s+(?:а|но|but|instead|rather than)\s+/u).map(v=>v.trim()).filter(Boolean)
function positiveClauses(text:string){return clauses(text).filter(clause=>{
 const match=command.exec(clause);if(!match)return false
 const prefix=clause.slice(0,match.index).trim()
 return /^(?:(?:я|i|please|пожалуйста|теперь|затем|then)\s*)*$/u.test(prefix)&&!negative.test(clause.slice(0,match.index+match[0].length))
})}
function actionsFor(entry:DiegeticEntry,available:Action[]):Action[]{
 const [kind,...segments]=entry.canonicalId.split(':'),id=segments.join(':')
 if(kind==='spell')return available.filter(a=>a.spellId===(id==='hunter-mark'?'hunters-mark':id)||a.id===id||a.id===`class:${id}`||a.id===`spell:${id}`||a.id===`cast:${id}`||a.id.startsWith('class:spell:')&&a.id.endsWith(`:${id}`))
 if(kind==='feat')return available.filter(a=>a.id===id||a.id.startsWith('class:')&&!a.id.startsWith('class:spell:')&&a.id.endsWith(`:${id}`))
 if(kind==='item'){
  if(id==='potion'||id==='potion_healing')return available.filter(a=>a.id==='potion')
  if(weaponIds.has(id))return available.filter(a=>a.id==='attack'&&a.weaponId===id)
  // An item with multiple charge choices requires a deliberate choice, never the first one.
  return available.filter(a=>a.id===`item:${id}`||a.id.startsWith(`pilot:cast:${id}:`))
 }
 return []
}
/** Resolves an explicit player command, then authorizes it only against this turn's actions. */
export function resolveWorldCommand(input:string,roster:WorldRoster,available:Action[]):{id:string}|{error:'unavailable_spell'|'clarification'}|undefined {
 if(!input.trim())return
 if(reported.test(input))return
 const positive=positiveClauses(input)
 if(!positive.length)return negative.test(normalize(input))?{error:'clarification'}:undefined
 const candidates=new Map<string,DiegeticEntry>();let missingSpell=false,needsClarification=false,genericAttack=false
 for(const clause of positive){
  const verb=command.exec(clause)!,domain=commandDomain(verb[0]);const body=clause.slice(verb.index+verb[0].length)
  if(domain==='observe')continue
  // "Use something other than X" and "use not X" cannot authorize X.
  if(negative.test(body))continue
  // This seam returns one action only; a coordinated second command must not
  // disappear while the first command spends a resource.
  if([...body.matchAll(new RegExp(command.source,'gu'))].some(next=>/(?:^|\s)(?:and|и|then|затем)(?:\s+(?:i|я))?\s*$/u.test(body.slice(0,next.index)))){needsClarification=true;continue}
  const entries=roster.lexicon.filter(entry=>/^(?:spell|item|feat):/u.test(entry.canonicalId))
  const matches=(entries:DiegeticEntry[])=>entries.flatMap(entry=>[entry.diegeticName,...entry.aliases??[]].flatMap(name=>occurrences(body,name).map(span=>({...span,entry}))))
  // Verb mechanics constrain the search before name specificity is compared.
  const hits=matches(entries.filter(entry=>belongsToDomain(entry,domain)))
  const excluded=domain==='generic'?[]:matches(entries.filter(entry=>!belongsToDomain(entry,domain)))
  // A named target is not another spell/item choice. Prepositions inside complete
  // names ("lay on hands", for example) remain part of those names.
  const target=/\s(?:at|on|against|towards?|into|на|по|против|в|во|к)\s/gu
  const targetStart=[...body.matchAll(target)].find(preposition=>![...hits,...excluded].some(hit=>hit.start<=preposition.index+1&&hit.end>preposition.index+preposition[0].length-1))?.index??body.length
  const objectHits=hits.filter(hit=>hit.start<targetStart),wrongDomain=excluded.filter(hit=>hit.start<targetStart)
  if(!objectHits.length){
   if(domain==='spell')missingSpell=true
   else if(domain==='attack'&&!body.trim())genericAttack=true
   else if(domain==='consume'||domain==='attack'||wrongDomain.length)needsClarification=true
   continue
  }
  // Do not reinterpret a complete incompatible name as its shorter embedded alias.
  if(objectHits.some(hit=>wrongDomain.some(other=>other.start<=hit.start&&other.end>=hit.end&&(other.start<hit.start||other.end>hit.end)))){needsClarification=true;continue}
  for(const hit of objectHits){
   // A specific multiword name owns its span; a shorter embedded alias cannot steal it.
   if(objectHits.some(other=>other.start<=hit.start&&other.end>=hit.end&&(other.start<hit.start||other.end>hit.end)))continue
   const entry=hit.entry
   const identity=entry.canonicalId==='item:potion_healing'?'item:potion':entry.canonicalId==='spell:hunter-mark'?'spell:hunters-mark':entry.canonicalId
   candidates.set(identity,entry)
  }
 }
 if(needsClarification)return {error:'clarification'}
 if(missingSpell)return {error:'unavailable_spell'}
 if(genericAttack){
  if(candidates.size)return {error:'clarification'}
  const attacks=available.filter(a=>a.id==='attack')
  return attacks.length===1?{id:attacks[0]!.id}:{error:'clarification'}
 }
 if(!candidates.size)return
 if(candidates.size>1)return {error:'clarification'}
 const entry=[...candidates.values()][0]!,actions=actionsFor(entry,available)
 if(entry.canonicalId.startsWith('item:')&&weaponIds.has(entry.canonicalId.slice(5))&&!actions.length){
  // The public error code predates weapons and maps to SoloUnavailableAbility.
  return {error:available.some(a=>a.id==='attack'&&a.weaponId!==undefined)?'unavailable_spell':'clarification'}
 }
 if(actions.length===1)return {id:actions[0]!.id}
 return {error:actions.length>1?'clarification':'unavailable_spell'}
}

function inflections(name:string):string[]{
 const clean=normalize(name),words=clean.split(' '),last=words.pop()!
 if(!/^[а-я]+$/u.test(last))return [clean]
 const prefix=words.length?words.join(' ')+' ':''
 // Restricted noun case endings support canonical class names without substring matches.
 if(/[бвгджзйклмнпрстфхцчшщ]$/u.test(last))return [clean,...['а','ом','у','е'].map(end=>prefix+last.replace(/й$/u,'')+end)]
 if(last.endsWith('а'))return [clean,...['у','ы','ой','е'].map(end=>prefix+last.slice(0,-1)+end)]
 return [clean]
}
/** Only explicit personal choices select roster cards; narration and NPC roles have no authority. */
export function resolveWorldSelection(text:string,roster:WorldRoster):{classId?:ClassId,speciesId?:string,backgroundId?:string} {
 if(reported.test(text))return {}
 const source=normalize(text)
 const choice=/(?<![\p{L}\p{N}_])(?:(?:я\s+)?(?:выбираю|беру|буду|играю за)|(?:мой|моя|мое)\s+(?:класс|вид|происхождение|предыстория)|(?:i\s+)?(?:choose|select|play as)|my\s+(?:class|species|background))(?![\p{L}\p{N}_])/u
 const selected:string[]=[];let choiceContext=false
 for(const clause of clauses(source)){const m=choice.exec(clause)
  if(m){choiceContext=true;if(!negative.test(clause.slice(0,m.index+m[0].length)))selected.push(clause.slice(m.index+m[0].length))}
  else if(choiceContext)selected.push(clause)
 }
 if(!selected.length)return {}
 const ids={classId:new Set<ClassId>(),speciesId:new Set<string>(),backgroundId:new Set<string>()}
 for(const body of selected){if(negative.test(body))continue
  const groups=[['classId',roster.classes,CLASS_CATALOG],['speciesId',roster.species,SPECIES],['backgroundId',roster.backgrounds,BACKGROUNDS]] as const
  let remaining=body
  // Protect complete world names before matching shorter canonical aliases inside them.
  for(const [kind,cards] of groups)for(const card of cards)if(boundary(card.diegeticName).test(body)){
   (ids[kind] as Set<string>).add(card.canonicalId.split(':')[1]!);remaining=remaining.replaceAll(normalize(card.diegeticName),' ')
  }
  for(const [kind,cards,catalog] of groups)for(const card of cards){const id=card.canonicalId.split(':')[1]!,canonical=catalog.find(c=>c.id===id)
   if(canonical&&[canonical.name.ru,canonical.name.en].some(n=>inflections(n).some(form=>boundary(form).test(remaining))))(ids[kind] as Set<string>).add(id)
  }
 }
 if(Object.values(ids).some(values=>values.size>1))return {}
 return {...ids.classId.size?{classId:[...ids.classId][0]}:{},...ids.speciesId.size?{speciesId:[...ids.speciesId][0]}:{},...ids.backgroundId.size?{backgroundId:[...ids.backgroundId][0]}:{}}
}
