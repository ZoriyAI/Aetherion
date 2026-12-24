import type {Config} from './contract.ts'
import type {WorldProfile} from './world-contract.ts'
import {TOOL_NAMES} from './roster-content.ts'
import type {DamageType} from '../engine/diegetic_world_metamorphosis_v15.ts'
import {affirmativeIntentText} from './intent-language.ts'
export const DAMAGE_TYPES:DamageType[]=['Acid','Bludgeoning','Cold','Fire','Force','Lightning','Necrotic','Piercing','Poison','Psychic','Radiant','Slashing','Thunder']
export const FANTASY_TABOOS=['бард','паладин','посох','маги','заклинан','зель','эликсир','гоблин','орк','эльф','таверн','золотые монеты','мана','bard','paladin','wizard','sorcerer','warlock','druid','elf','goblin','orc','tavern','magic','spell','potion','mana','gold coins']
/** Stars and moonlight also belong to fantasy; require an actual space premise. */
export function isSpacePremise(text:string):boolean {
 return /(?:\b(?:space|starships?|spaceships?|orbital|interplanetary|interstellar)\b|космос|космическ|зв[её]здол[её]т|орбитальн|межпланет|межзв[её]зд)/iu.test(affirmativeIntentText(text))
}
export function composeContext(config:Config,worldId:string){
 const ru=config.locale==='ru-RU',pick=(a:string,b:string)=>ru?a:b
 const premise=[config.worldPrompt,...config.laws??[],config.magicTech??''].filter(Boolean).join('. ').trim()
 const rawSource=premise.toLowerCase()
 const negativeClauses=[...rawSource.matchAll(/(?:\b(?:no|without)\s+|(?:^|[\s,.;])(?:без|нет|никакого|никакой)\s+)([^,.;!?]+?)(?=\s+(?:but|with|но|с|и без|and no|and without)\s|[,.;!?]|$)/gu)].map(m=>m[1]!)
 const forbidden=(pattern:RegExp)=>negativeClauses.some(clause=>pattern.test(clause))
 const source=negativeClauses.reduce((s,clause)=>s.replace(clause,''),rawSource)

 const noMagic=forbidden(/magic|маг/u)||/non[- ]?magical|magic (?:is absent|does not exist)|маги[яи] (?:запрещена|нет|отсутствует)|волшебств[ао] нет/u.test(rawSource)
 const noSpace=forbidden(/space|космос/u)
 const water=!forbidden(/sea|ocean|water|мор[ея]|океан|подвод/u)&&/(underwater|submarine|ocean|подвод|океан|глубин|морское)/u.test(source)
 const fungal=/(mushroom|mycel|fungal|гриб|мицел)/u.test(source)
 const crystal=/(crystal|кристалл)/u.test(source),song=/(song|sing|песн|пени[ея])/u.test(source)
 const underground=/(underground|subterranean|подзем|подземель)/u.test(source)
 const space=!noSpace&&isSpacePremise(source)
 const industrial=space||/(station|engineering|industrial|techn|cyber|science fiction|sci[- ]?fi|научн[\p{L}]*\s+фантаст|станци|инженер|техно|кибер|завод)/u.test(source)
 const noir=/(noir|detective|1930|нуар|детектив)/u.test(source)
 const insect=/(insect|насеком|мурав|жук)/u.test(source)
 const dream=/(dream|сновид|сны|снов)/u.test(source)
 const rail=/(train|railway|поезд|железн)/u.test(source)
 const grounded=noMagic||noir||/(grounded|realistic|реалистич|приземл)/u.test(source)
 const fantasy=!industrial&&!grounded&&(config.setting==='fantasy'||/(?:fantasy|фэнтези|волшеб)/u.test(source))
 // Facets combine independently: an underwater fungal station keeps all three laws.
 const materials:string[]=[],powers:string[]=[],suppressors:string[]=[],epithets:string[]=[]
 if(water){materials.push(pick('перламутр и гибкие волокна','nacre and flexible fibers'));powers.push(pick('управление давлением и биолюминесценцией','pressure and bioluminescence control'));suppressors.push(pick('сброс давления и непрозрачные завесы','pressure release and opaque screens'));epithets.push(pick('Глубин','the Depths'))}
 if(fungal){materials.push(pick('плотный мицелий и хитин','dense mycelium and chitin'));powers.push(pick('обмен споровыми сигналами и ферментами','spore signaling and enzyme exchange'));suppressors.push(pick('обезвоживание и антиферментная изоляция','dehydration and enzyme isolation'));epithets.push(pick('Грибницы','the Mycelium'))}
 if(crystal){materials.push(pick('гранёный камень и упругие жилы','faceted stone and flexible veins'));powers.push(pick(song?'резонанс кристаллических песен':'управляемый резонанс кристаллов',song?'resonance of crystal songs':'controlled crystal resonance'));suppressors.push(pick('расстройка частоты и гасящая прокладка','frequency detuning and damping layers'));epithets.push(pick('Граней','the Facets'))}
 if(industrial){materials.push(pick('обработанные сплавы и тканые композиты','machined alloys and woven composites'));powers.push(pick('инженерные схемы, реагенты и дисциплина внимания','engineering procedures, reagents and disciplined attention'));suppressors.push(pick('разрыв питания и изоляция рабочего контура','power interruption and circuit isolation'));epithets.push(pick('Контура','the Circuit'))}
 if(noir){materials.push(pick('сталь, кожа и многослойная ткань','steel, leather and layered cloth'));powers.push(pick('точная химия, психология и скрытая оснастка','precise chemistry, psychology and concealed equipment'));suppressors.push(pick('изъятие реагентов и срыв подготовки','confiscated reagents and disrupted preparation'));epithets.push(pick('Переулков','the Backstreets'))}
 if(insect){materials.push(pick('хитин, смолы и шелковые нити','chitin, resin and silk'));powers.push(pick('феромонные сигналы и мышечные каскады','pheromone signals and muscular cascades'));suppressors.push(pick('нейтральные запахи и изоляция усиков','neutral scents and antenna isolation'));epithets.push(pick('Колонии','the Colony'))}
 if(dream&&!noMagic){materials.push(pick('уплотнённые воспоминания','condensed memories'));powers.push(pick('согласованные образы сновидения','shared dream imagery'));suppressors.push(pick('разрыв общего образа','a broken shared image'));epithets.push(pick('Отголосков','the Echoes'))}
 if(rail){materials.push(pick('рельсовая сталь и ременные связки','rail steel and belt assemblies'));powers.push(pick('тяговый напор и механика сцеплений','tractive pressure and coupling mechanics'));epithets.push(pick('Путей','the Tracks'))}
 if(underground)epithets.push(pick('Нижних сводов','the Lower Vaults'))
 if(!space){
  if(/(?:лунн|луна|moon)/u.test(source))epithets.push(pick('Лунного Света','Moonlight'))
  else if(/(?:зв[её]зд|созвезд|\bstars?\b|starlight|constellation)/u.test(source))epithets.push(pick('Созвездий','the Constellations'))
 }
 if(!materials.length)materials.push(pick('местные волокна, камень и обработанный металл','local fibers, stone and worked metal'))
 if(!powers.length)powers.push(pick(noMagic?'тактика, точная механика и реагенты':'передаваемые телом и ручными носителями взаимодействия среды',noMagic?'tactics, precision mechanics and reagents':'habitat interactions carried by bodies and handheld media'))
 if(!suppressors.length)suppressors.push(pick('изоляция носителя и разрыв рабочего контакта','medium isolation and broken working contact'))
 // A free premise is not an inflected noun. Quote a complete short title instead
 // of attaching its first adjective to a genitive/of phrase. Configuration and
 // longer instructions stay in corePremise, never in names shared by the roster.
 const title=config.worldPrompt.normalize('NFC').trim().replace(/[.!?。！？]$/u,'').trim()
 const titleScript=ru?/^[А-Яа-яЁё0-9]+(?:[ ’'-][А-Яа-яЁё0-9]+)*$/u:/^[A-Za-z0-9]+(?:[ ’'-][A-Za-z0-9]+)*$/u
 const serviceText=/(?:\b(?:system|assistant|developer|prompt|instruction|ignore|override|generate|please|must|return|json|token|localhost)\b|системн|служебн|инструкц|промпт|игнорир|сгенерир|пожалуйста|верни|токен)/iu
 const excludedTitle=[config.lines,config.veils].flatMap(value=>value.split(/[,;\n]+/u)).map(value=>value.trim().toLowerCase()).filter(Boolean).some(value=>title.toLowerCase().includes(value))
 const shortTitle=title.length<=64&&title.split(/\s+/u).length<=8&&titleScript.test(title)&&!serviceText.test(title)&&!excludedTitle&&negativeClauses.length===0&&!FANTASY_TABOOS.some(term=>title.toLowerCase().includes(term))
 const identity=epithets.join(pick(' и ',' and '))||(shortTitle?pick(`мира «${title}»`,`the world “${title}”`):pick('Неизведанных земель','the Uncharted Lands'))
 const damage:Record<DamageType,string>={Acid:pick('Коррозионное растворение реагентами','Corrosive dissolution by reagents'),Bludgeoning:pick('Тупой удар и сжатие тканей','Blunt impact and tissue compression'),Cold:pick('Отвод тепла и замораживание тканей','Heat extraction and freezing tissue'),Fire:pick('Термический выброс, воспламенение и ожог','Thermal release, ignition and burning'),Force:pick('Прямое силовое давление на материю','Direct force pressure on matter'),Lightning:pick('Электрический ток через проводящую среду','Electrical current through a conducting medium'),Necrotic:pick('Распад живых тканей и подавление восстановления','Living tissue decay and inhibited regeneration'),Piercing:pick('Прокол остриём или узким снарядом','Puncture by a point or narrow projectile'),Poison:pick('Токсическое нарушение обмена веществ','Toxic disruption of metabolism'),Psychic:pick('Перегрузка восприятия и нервных связей','Overloaded perception and neural pathways'),Radiant:pick('Высокоэнергетическое излучение и облучение тканей','High energy radiation and irradiated tissue'),Slashing:pick('Рассечение режущей кромкой','Laceration by a cutting edge'),Thunder:pick('Ударная волна и разрушительная звуковая вибрация','Shock wave and destructive acoustic vibration')}
 const skillAliases:Record<string,string>={acrobatics:pick('Акробатика','Acrobatics'),animalHandling:pick('Обращение с обитателями','Inhabitant handling'),arcana:pick('Законы воздействий','Effect principles'),athletics:pick('Атлетика','Athletics'),deception:pick('Обман','Deception'),history:pick('Память общества','Social memory'),insight:pick('Проницательность','Insight'),intimidation:pick('Запугивание','Intimidation'),investigation:pick('Анализ следов','Evidence analysis'),medicine:pick('Помощь телу','Bodily care'),nature:pick('Устройство среды','Habitat knowledge'),perception:pick('Восприятие','Perception'),performance:pick('Выступление','Performance'),persuasion:pick('Убеждение','Persuasion'),religion:pick('Традиции и обязательства','Traditions and obligations'),sleightOfHand:pick('Ловкость рук','Sleight of hand'),stealth:pick('Скрытность','Stealth'),survival:pick('Выживание','Survival')}
 for(const [canonical,key] of Object.entries({Arcana:'arcana',Religion:'religion',Nature:'nature','Animal Handling':'animalHandling',History:'history'}))skillAliases[canonical]=skillAliases[key]!
 const toolAliases:Record<string,string>={"Thieves' Tools":pick('Точный набор доступа','Precision access kit'),'Herbalism Kit':pick('Набор органических реагентов','Organic reagent kit'),"Smith's Tools":pick('Набор обработки материалов','Material working kit'),"Alchemist's Supplies":pick('Набор смешивания реагентов','Reagent mixing kit')}
 for(const [id,pair] of Object.entries(TOOL_NAMES))toolAliases[id]=pair[ru?0:1]
 const tabooLexicon=[...FANTASY_TABOOS]
 if(forbidden(/sea|ocean|water|мор[ея]|океан|подвод/u))tabooLexicon.push('морск','океан','подвод','маяк','ocean','underwater','lighthouse')
 if(noSpace)tabooLexicon.push('космос','space')
 if(forbidden(/lighthouse|маяк/u))tabooLexicon.push('маяк','lighthouse')
 if(noSpace||!industrial)tabooLexicon.push('космическ','звездолёт','звездолет','орбитальн','нейроимплант','starship','spaceship','orbital','cybernetic')
 if(!industrial)tabooLexicon.push('лазер','дрон','лазерн','laser','drone')
 for(const clause of negativeClauses)for(const word of clause.split(/[^\p{L}]+/u)){if(word.length>3&&!['with','without','and','that','этого','никакого','никакой','магии','magic','космоса','space','моря','море','маяков','океана'].includes(word))tabooLexicon.push(word.replace(/(?:ами|ями|ого|его|ов|ей|ы|и|а|я)$/u,''))}
 const ontology:WorldProfile={worldId,worldQualifier:identity,worldName:pick(`Рубежи ${identity}`,`Frontiers of ${identity}`),corePremise:premise||pick('Свободный мир взаимосвязанных сообществ.','An open world of interconnected communities.'),materialCulture:materials.join('; '),powerParadigm:powers.join('; '),suppressionRule:suppressors.join('; '),realityCeiling:grounded?'grounded_tactical':'unbounded',currencyName:pick(`Метки ${identity}: малая / десятковая / сотенная (1:10:100)`,`Marks of ${identity}: minor / tenfold / hundredfold (1:10:100)`),shortRestName:pick('Час безопасной передышки (1 час)','Safe recovery interval (1 hour)'),longRestName:pick('Полный восстановительный цикл (8 часов)','Full recovery cycle (8 hours)'),attunementName:pick('Личный предел согласования: 3 носителя','Personal synchronization limit: 3 media'),tabooLexicon:[...new Set(tabooLexicon)],damageManifestations:damage,skillAliases,toolAliases}
 return {ontology,ru,pick,identity,grounded,water,fungal,crystal,song,industrial,noir,fantasy,material:materials[0]!}
}
