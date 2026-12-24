import type {Action} from './contract.ts'
import {hasIntentNegation} from './intent-language.ts'
import {PARTY_SPELLS} from './party-combat-rules.ts'
import {CHARACTER_WEAPONS} from './character-equipment.ts'

export type CombatIntentTarget={id:string,name:string,side:string,seat?:number}
const clean=(text:string)=>text.toLowerCase().replace(/ё/gu,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim()
const words=(text:string)=>clean(text).split(' ').filter(Boolean)
// Speech aliases describe the equipped attack; they never select or equip an item.
const weaponAliases:Record<string,string[]>={
 greataxe:['секирой','большим топором','двуручным топором','топором'],
 greatsword:['двуручным мечом','большим мечом','мечом','клинком'],
 longsword:['длинным мечом','мечом','клинком'],shortsword:['коротким мечом','мечом','клинком'],
 rapier:['рапирой','мечом','клинком'],dagger:['кинжалом','клинком'],
 longbow:['длинным луком','из длинного лука','луком','из лука'],shortbow:['коротким луком','из короткого лука','луком','из лука'],
 greatclub:['большой дубиной','дубиной'],quarterstaff:['боевым посохом','посохом'],spear:['копьем'],mace:['булавой'],sickle:['серпом'],
 unarmed:['кулаком','кулаками','врукопашную','безоружным ударом'],
}
const weaponEnglish:Record<string,string[]>={
 greataxe:['greataxe','great axe','axe'],greatsword:['greatsword','great sword','sword','blade'],
 longsword:['longsword','long sword','sword','blade'],shortsword:['shortsword','short sword','sword','blade'],
 rapier:['rapier','sword','blade'],dagger:['dagger','blade'],longbow:['longbow','long bow','bow'],
 shortbow:['shortbow','short bow','bow'],greatclub:['greatclub','great club','club'],quarterstaff:['quarterstaff','staff'],spear:['spear'],mace:['mace'],sickle:['sickle'],
 unarmed:['fist','fists','unarmed strike','unarmed attack'],
}
const weaponPhrases=Object.keys(weaponAliases).flatMap(id=>[
 ...weaponAliases[id],...weaponEnglish[id],...weaponEnglish[id].flatMap(name=>['with '+name,'with my '+name,'with the '+name,'with a '+name]),
 ...(id==='unarmed'?['unarmed']:[]),
].map(phrase=>({id,phrase}))).sort((a,b)=>b.phrase.length-a.phrase.length)
/** Return only the target when a named weapon agrees with the actual attack.
 * Unknown suffixes stay in the target and fail ordinary identity resolution. */
export function weaponDeclarationTarget(phrase:string,weaponName:string|undefined):string|undefined{
 const actual=Object.entries(CHARACTER_WEAPONS).find(([_id,w])=>clean(w.name)===clean(weaponName??''))?.[0]
  ??(clean(weaponName??'')==='unarmed strike'?'unarmed':undefined)
 return weaponTargetById(phrase,actual)
}
function weaponTargetById(phrase:string,actual:string|undefined,displayName?:string):string|undefined{
 const value=clean(phrase)
 const named=actual&&displayName?[displayName,`with ${displayName}`,`with my ${displayName}`,`with the ${displayName}`,`with a ${displayName}`].map(phrase=>({id:actual,phrase:clean(phrase)})):[]
 const displayWords=words(displayName??''),valueWords=words(value)
 if(actual&&displayWords.length&&displayWords.every(w=>/^[а-я]+$/u.test(w))&&displayWords.every((word,index)=>forms(word).includes(valueWords[valueWords.length-displayWords.length+index]??''))){
  const suffix=valueWords.slice(-displayWords.length).join(' ')
  named.push({id:actual,phrase:suffix})
  if(valueWords.at(-displayWords.length-1)==='с')named.push({id:actual,phrase:'с '+suffix})
 }
 const matches=[...weaponPhrases,...named].filter(p=>value===p.phrase||value.endsWith(' '+p.phrase)).sort((a,b)=>b.phrase.length-a.phrase.length)
 const matched=matches[0]
 if(!matched)return value
 const canonical=weaponPhrases.filter(p=>p.phrase===matched.phrase)
 if(!actual||canonical.length&&!canonical.some(p=>p.id===actual)||!matches.some(p=>p.id===actual&&p.phrase===matched.phrase))return
 return value.slice(0,value.length-matched.phrase.length).trim()
}
const mechanicalWeapon=(id:unknown):string|undefined=>id===null||id==='unarmed'?'unarmed':typeof id==='string'&&Object.hasOwn(CHARACTER_WEAPONS,id)?id:undefined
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
const ordinals=[
 ['первый','first'],['второй','second'],['третий','третьего','третьему','third'],['четвертый','fourth'],
 ['пятый','fifth'],['шестой','sixth'],['седьмой','seventh'],['восьмой','eighth'],
]
function nameWords(target:CombatIntentTarget):string[]{
 const result=words(target.name).filter(w=>!targetGlue.has(w)).flatMap(forms)
 // Only the visible number is authoritative, never an internal actor suffix,
 // seat index, action order or the number of enemies currently in reach.
 const number=target.side==='enemy'&&/ (\d+)$/u.exec(clean(target.name))
 if(number&&ordinals[Number(number[1])-1])result.push(...ordinals[Number(number[1])-1].flatMap(forms))
 // Translate a public role only when the public name actually supplies it.
 if(result.some(w=>/^(?:дозорный|страж|стражник|guard|sentry)$/u.test(w)))result.push(...['дозорный','страж','стражник','guard','sentry'].flatMap(forms))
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
 'control-save:fail':/^(?:не сопротивляюсь|добровольно проваливаю спасбросок|i do not resist|fail the save voluntarily)$/u,
 'control-save:str':/^(?:спасбросок силы|выбираю силу|strength save|choose strength)$/u,
 'control-save:dex':/^(?:спасбросок ловкости|выбираю ловкость|dexterity save|choose dexterity)$/u,
 'control-size:Small':/^(?:мой размер маленький|маленький размер|my size is small|small size)$/u,
 'control-size:Medium':/^(?:мой размер средний|средний размер|my size is medium|medium size)$/u,
 'extinguish-burning':/^(?:тушу огонь на себе|ложусь и тушу огонь|качаюсь по земле чтобы потушить огонь|(?:i )?drop and roll|extinguish myself)$/u,
 'end-order:effects-first':/^(?:сначала эффекты|effects first)$/u,
 'end-order:hazard-first':/^(?:сначала удушье|suffocation first|hazard first)$/u,
 'start-order:death-first':/^(?:сначала спасбросок от смерти|death save first)$/u,
 'start-order:burning-first':/^(?:сначала урон от огня|burning first|fire damage first)$/u,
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
export function matchCombatAction(statement:string,actions:(Action&{declarations?:string[]})[],targets:CombatIntentTarget[],self:string,equipment?:{weapon:string,weaponId?:Action['weaponId']}):Action|undefined{
 const text=clean(statement)
 const expected=equipment&&('weaponId' in equipment?mechanicalWeapon(equipment.weaponId):mechanicalWeapon(equipment.weapon))
 const hasExpected=equipment&&('weaponId' in equipment||expected!==undefined)
 const agrees=(action:Action)=>{
  if(!action.id.startsWith('attack:')&&!action.id.startsWith('throw:'))return true
  const actual=mechanicalWeapon(action.weaponId)
  if('weaponId' in action&&actual===undefined)return false
  return !hasExpected||expected!==undefined&&actual===expected
 }
 actions=actions.filter(agrees)
 // This exact declaration is an affirmative choice to fail a save (SRD p7).
 // Its grammatical negation must not be mistaken for cancelling an action.
 if(simple['control-save:fail'].test(text)&&!/[?？;\n]/u.test(statement)){
  const choices=actions.filter(a=>a.id==='control-save:fail');if(choices.length===1)return choices[0];
 }
 if(!text||unsafe(statement))return
 // These aliases are supplied by the same server projection as the complete risk
 // statement. Ambiguous areas need clarification, never a guessed target set.
 const declaration=text.replace(/^(?:я |i )/u,'').replace(/^(?:применяю|использую|кастую|произношу|cast|use) /u,'').replace(/^(?:огненный шар|fireball) /u,'');
 const areas=actions.filter(a=>a.declarations?.some(label=>clean(label)===declaration));
 if(areas.length===1)return areas[0]
 const basic=actions.filter(a=>simple[a.id]?.test(text))
 if(basic.length===1)return basic[0]
 const jumpRu=/^(?:я )?(?:прыгаю|прыгнуть|прыжок) в (длину|высоту) (?:на )?(\d+) (?:фт|фут|фута|футов)(?: (вперед|назад))?(?: (с места|с разбега 10 (?:фт|футов)))?$/u.exec(text)
 const jumpEn=/^(?:i )?(long|high) jump (\d+) (?:ft|foot|feet)(?: (forward|backward))?(?: (standing|with (?:a )?10 (?:ft|foot|feet) run up))?$/u.exec(text)
 const jump=jumpRu??jumpEn
 if(jump){
  if(/[−-]\s*\d/u.test(statement))return
  const kind=['длину','long'].includes(jump[1])?'long':'high',distance=Number(jump[2]),direction=jump[3],runUp=jump[4]&&!(jump[4]==='standing'||jump[4]==='с места')?10:0
  // Direction/run-up are player decisions. Missing direction cannot silently
  // pick the only unblocked side or add a run-up which was never declared.
  if((kind==='long'||runUp>0)&&!direction)return
  const signed=distance*(['назад','backward'].includes(direction)?-1:1)
  const matches=actions.filter(a=>a.id===`jump:${kind}:${signed}:${runUp}`)
  return matches.length===1?matches[0]:undefined
 }
 let value=text.replace(/^(?:я |i )/u,'').replace(/^(?:применяю|использую|кастую|произношу|cast|use) /u,'')
 const spellMatches=Object.values(PARTY_SPELLS).flatMap(spell=>[spell.ru,spell.en].flatMap(label=>{
  const name=clean(label)
  return value===name||value.startsWith(name+' ')?[{id:spell.id,target:value.slice(name.length).trim()}]:[]
 }))
 let candidates:Action[],targetText:string,thrownWeapon:string|undefined
 if(spellMatches.length){
  const spells=[...new Set(spellMatches.map(s=>s.id))]
  if(spells.length!==1)return
  targetText=spellMatches[0].target
  candidates=actions.filter(a=>a.id.startsWith(`cast:${spells[0]}:`))
 }else{
  const approach=/^(?:(?:делаю )?шаг (?:к|ко)|(?:take (?:a |one )?)?step towards?)\s+(.+)$/u.exec(value)
  const light=/^(?:бью второй рукой|атакую вторым оружием|бью вторым оружием|attack with my offhand|offhand attack|strike with the other weapon)\s+(.+)$/u.exec(value)
  const attack=/^(?:атака|атакую|атаковать|бью|ударяю|ударить|рублю|наношу удар|attack|strike|hit)\s+(.+)$/u.exec(value)
  const thrown=/^(?:метаю|метнуть|бросаю) (?<weapon>кинжал|копье|оружие)(?: в| по)? (?<target>.+)$/u.exec(value)??/^throw (?:a |my |the )?(?<weapon>dagger|spear|weapon)(?: at)? (?<target>.+)$/u.exec(value)
  const inspire=/^(?:вдохновляю|вдохновение барда|inspire|bardic inspiration)\s+(.+)$/u.exec(value)
  const help=/^(?:отвлекаю|отвлечь|помощь против|distract|help against)\s+(.+)$/u.exec(value)
  const grapple=/^(?:захватываю|схватываю|беру в захват|grapple|grab)\s+(.+)$/u.exec(value)
  const push=/^(?:толкаю|отталкиваю|push)\s+(.+?)(?:\s+(?:от себя|away))?$/u.exec(value)??/^shove\s+(.+)\s+away$/u.exec(value)
  const prone=/^(?:сбиваю|сбить)\s+(.+)\s+с ног$/u.exec(value)??/^(?:shove|knock)\s+(.+)\s+(?:prone|down)$/u.exec(value)
  const release=/^(?:отпускаю|освобождаю|release|let go of)\s+(.+)$/u.exec(value)
  const escapeAth=/^(?:вырываюсь из захвата|escape from)\s+(.+)\s+(?:атлетикой|с помощью атлетики|using athletics)$/u.exec(value)
  const escapeAcr=/^(?:вырываюсь из захвата|escape from)\s+(.+)\s+(?:акробатикой|с помощью акробатики|using acrobatics)$/u.exec(value)
  const match=approach??light??attack??thrown??inspire??help??grapple??prone??push??release??escapeAth??escapeAcr
  if(!match)return
  targetText=match===thrown?thrown!.groups!.target:match[1]
  if(match===thrown)thrownWeapon=thrown!.groups!.weapon
  const kind=approach?'approach':light?'light-attack':attack?'attack':thrown?'throw':inspire?'inspire':help?'help':grapple?'grapple':prone?'shove-prone':push?'shove-push':release?'release-grapple':escapeAth?'escape-grapple:athletics':'escape-grapple:acrobatics'
  candidates=actions.filter(a=>a.id.startsWith(kind+':'))
 }
 if(thrownWeapon&&!['weapon','оружие'].includes(thrownWeapon)){
  const declared=['dagger','кинжал'].includes(thrownWeapon)?'dagger':'spear'
  candidates=candidates.filter(a=>mechanicalWeapon(a.weaponId)===declared)
 }
 if(candidates.some(a=>a.id.startsWith('attack:'))){
  const weapons=[...new Set(candidates.map(a=>mechanicalWeapon(a.weaponId)))]
  const actual=weapons.length===1?weapons[0]:undefined
  const target=weaponTargetById(targetText,actual,expected===actual?equipment?.weapon:undefined)
  if(target===undefined)return
  targetText=target
 }
 const ids=targetIds(targetText,targets,self)
 // Resolve against all public identities before availability: an unavailable namesake
 // must not cause us to silently select the other creature.
 if(ids.length!==1)return
 const selected=candidates.filter(a=>a.id.split(':').at(-1)===ids[0])
 return selected.length===1?selected[0]:undefined
}
