import type {Action} from './contract.ts'
import {hasIntentNegation} from './intent-language.ts'
import {PARTY_SPELLS} from './party-combat-rules.ts'

export type CombatIntentTarget={id:string,name:string,side:string,seat?:number}
const clean=(text:string)=>text.toLowerCase().replace(/ё/gu,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim()
const words=(text:string)=>clean(text).split(' ').filter(Boolean)
// Finite grammatical forms, never arbitrary prefix/fuzzy matching of identities.
function forms(word:string):string[]{
 if(!/^[а-я]+$/u.test(word))return [word]
 let suffixes:string[],stem:string
 if(/(?:ый|ой)$/u.test(word)){stem=word.slice(0,-2);suffixes=['ый','ой','ого','ому','ым','ом']}
 else if(word.endsWith('ий')){stem=word.slice(0,-2);suffixes=['ий','его','ему','им','ем']}
 else if(word.endsWith('а')){stem=word.slice(0,-1);suffixes=['а','ы','и','е','у','ой','ою']}
 else if(word.endsWith('я')){stem=word.slice(0,-1);suffixes=['я','и','е','ю','ей']}
 else if(/[ьй]$/u.test(word)){stem=word.slice(0,-1);suffixes=[word.at(-1)!,'я','ю','ем','е']}
 else if(/[бвгджзклмнпрстфхцчшщ]$/u.test(word)){stem=word;suffixes=['','а','у','ом','е']}
 else return [word]
 return suffixes.map(s=>stem+s)
}
const targetGlue=new Set(['the','at','on','to','на','по','в','у','для'])
function nameWords(target:CombatIntentTarget):string[]{
 const result=words(target.name).filter(w=>!targetGlue.has(w)).flatMap(forms)
 // Translate a public role only when the public name actually supplies it.
 if(result.some(w=>/^(?:дозорный|страж|guard)$/u.test(w)))result.push(...['дозорный','страж','guard'].flatMap(forms))
 if(result.some(w=>/^(?:маг|mage)$/u.test(w)))result.push(...['маг','mage'].flatMap(forms))
 return result
}
function targetIds(text:string,targets:CombatIntentTarget[],self:string):string[]{
 const value=clean(text).replace(/^(?:на |по |для |at |on |to |the )+/u,'')
 if(/^(?:себя|себе|меня|мне|самого себя|самой себе|self|myself|me)$/u.test(value))return [self]
 const seat=/^(?:место|месту|места|игрок|игрока|игроку|seat|player)\s*([1-4])$/u.exec(value)
 if(seat)return targets.filter(t=>t.seat===Number(seat[1])).map(t=>t.id)
 const parts=words(value).filter(w=>!targetGlue.has(w))
 if(!parts.length)return []
 return targets.filter(t=>parts.every(w=>nameWords(t).includes(w))).map(t=>t.id)
}
const simple:Record<string,RegExp>={
 'end-turn':/^(?:завершаю|завершить|заканчиваю|закончить|пропускаю|пропустить) (?:свой )?ход$|^конец хода$|^(?:i )?(?:end|finish|skip|pass) (?:my |the )?turn$/u,
 dodge:/^(?:уклонение|уклоняюсь|уклониться|(?:i )?dodge)$/u,
 dash:/^(?:рывок|делаю рывок|(?:i )?dash)$/u,
 disengage:/^(?:отход|отхожу|отойти|(?:i )?disengage)$/u,
 stand:/^(?:встаю|встать|(?:i )?stand up)$/u
}
function unsafe(text:string):boolean{
 return hasIntentNegation(text)||/[?？;\n]/u.test(text)||/(?:^|[^\p{L}\p{N}])(?:если|или|либо|потом|затем|может|возможно|бы|if|or|then|maybe|perhaps|would|could)(?=$|[^\p{L}\p{N}])/iu.test(text)
}
/** Pure proposal selection. All candidates originate in the actor's current legal menu. */
export function matchCombatAction(statement:string,actions:(Action&{declarations?:string[]})[],targets:CombatIntentTarget[],self:string):Action|undefined{
 const text=clean(statement)
 if(!text||unsafe(statement))return
 const exact=actions.filter(a=>clean(a.label)===text)
 if(exact.length===1)return exact[0]
 // These aliases are supplied by the same server projection as the complete risk
 // statement. Ambiguous areas need clarification, never a guessed target set.
 const declaration=text.replace(/^(?:я |i )/u,'').replace(/^(?:применяю|использую|кастую|произношу|cast|use) /u,'').replace(/^(?:огненный шар|fireball) /u,'');
 const areas=actions.filter(a=>a.declarations?.some(label=>clean(label)===declaration));
 if(areas.length===1)return areas[0]
 const basic=actions.filter(a=>simple[a.id]?.test(text))
 if(basic.length===1)return basic[0]
 let value=text.replace(/^(?:я |i )/u,'').replace(/^(?:применяю|использую|кастую|произношу|cast|use) /u,'')
 const spellMatches=Object.values(PARTY_SPELLS).flatMap(spell=>[spell.ru,spell.en].flatMap(label=>{
  const name=clean(label)
  return value===name||value.startsWith(name+' ')?[{id:spell.id,target:value.slice(name.length).trim()}]:[]
 }))
 let candidates:Action[],targetText:string
 if(spellMatches.length){
  const spells=[...new Set(spellMatches.map(s=>s.id))]
  if(spells.length!==1)return
  targetText=spellMatches[0].target
  candidates=actions.filter(a=>a.id.startsWith(`cast:${spells[0]}:`))
 }else{
  const attack=/^(?:атакую|атаковать|бью|ударяю|ударить|рублю|attack|strike|hit)\s+(.+)$/u.exec(value)
  const thrown=/^(?:метаю кинжал|метнуть кинжал|бросаю кинжал|throw (?:a |my |the )?dagger(?: at)?)\s+(.+)$/u.exec(value)
  const inspire=/^(?:вдохновляю|вдохновение барда|inspire|bardic inspiration)\s+(.+)$/u.exec(value)
  const match=attack??thrown??inspire
  if(!match)return
  targetText=match[1]
  const kind=attack?'attack':thrown?'throw':'inspire'
  candidates=actions.filter(a=>a.id.startsWith(kind+':'))
 }
 const ids=targetIds(targetText,targets,self)
 // Resolve against all public identities before availability: an unavailable namesake
 // must not cause us to silently select the other creature.
 if(ids.length!==1)return
 const selected=candidates.filter(a=>a.id.split(':').at(-1)===ids[0])
 return selected.length===1?selected[0]:undefined
}
