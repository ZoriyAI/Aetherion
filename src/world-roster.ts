import type {Config} from './contract.ts'
import type {WorldRoster} from './world-contract.ts'
import {BACKGROUNDS,CLASS_CATALOG,ORIGIN_FEATS} from './classes.ts'
import {PHB_2024_CLASS_SKELETONS,PHB_2024_SPECIES_SKELETONS,validateDiegeticProjection,validateWorldClassCard,validateWorldSpeciesCard} from '../engine/diegetic_world_metamorphosis_v15.ts'
import type {DiegeticEntry,MechanicalInvariant,DamageType} from '../engine/diegetic_world_metamorphosis_v15.ts'
import {CLASS_STORIES,SPECIES_TRAITS,SPECIES_NAMES,BACKGROUND_NAMES,FEATURE_NAMES,SPELL_ALIASES} from './roster-content.ts'
import {composeContext,DAMAGE_TYPES} from './roster-context.ts'

const FEAT_NAMES:Record<string,readonly [string,string]>={alert:['Бдительный дозор','Vigilant watch'],crafter:['Искусные руки','Practiced hands'],healer:['Полевая помощь','Field care'],lucky:['Счастливый случай','Fortunate break'],'magic-initiate':['Начальная подготовка воздействий','Initial effect training'],musician:['Общий ритм','Shared rhythm'],'savage-attacker':['Решительный удар','Decisive blow'],skilled:['Широкая подготовка','Broad training'],'tavern-brawler':['Ближняя сноровка','Close quarters knack'],tough:['Запас выносливости','Endurance reserve']}
const ABILITY_NAMES:Record<string,readonly [string,string]>={STR:['СИЛ','STR'],DEX:['ЛОВ','DEX'],CON:['ТЕЛ','CON'],INT:['ИНТ','INT'],WIS:['МДР','WIS'],CHA:['ХАР','CHA']}

export function buildWorldRoster(config:Config,worldId:string):WorldRoster {
 if(!worldId.trim())throw new RangeError('WORLD_ID_REQUIRED')
 const ctx=composeContext(config,worldId),{ontology,pick,identity}=ctx
 const text=(pair:readonly [string,string])=>pair[ctx.ru?0:1]
 const named=(name:string)=>`${name} · ${identity}`
 const classes=CLASS_CATALOG.map(def=>{
  const story=CLASS_STORIES[def.id]!,skeleton=PHB_2024_CLASS_SKELETONS[`class:${def.id}`]!
  const categories=skeleton.armorTraining.map(x=>({Light:pick('лёгкая броня','light armor'),Medium:pick('средняя броня','medium armor'),Heavy:pick('тяжёлая броня','heavy armor'),Shield:pick('щит','shield'),None:pick('без брони','unarmored')})[x]).join(', ')
  const weapons=skeleton.weaponProficiencies.map(x=>({Simple:pick('простое оружие','simple weapons'),Martial:pick('воинское оружие','martial weapons'),Martial_Light:pick('лёгкое воинское оружие','light martial weapons'),Martial_Finesse_Light:pick('фехтовальное и лёгкое воинское оружие','finesse and light martial weapons')})[x]).join(', ')
  return {canonicalId:skeleton.canonicalId,diegeticName:named(text(story.name)),tagline:pick(`Своё место в обществе ${identity}; сила через ${ontology.powerParadigm}.`,`A place among ${identity}; strength through ${ontology.powerParadigm}.`),playerDescription:`${text(story.role)} ${pick('Местная подготовка опирается на','Local training uses')} ${ontology.powerParadigm}.`,combatStyle:text(story.combat),weaponsAndGear:pick(`${weapons}; ${categories}. Материалы: ${ontology.materialCulture}. Ручной рабочий носитель можно выбить; двуручная оснастка занимает обе руки. Освоено оружия на L1: ${skeleton.weaponMasteryL1}.`,`${weapons}; ${categories}. Materials: ${ontology.materialCulture}. A handheld working medium can be disarmed; two-handed equipment occupies both hands. Weapon masteries at L1: ${skeleton.weaponMasteryL1}.`),keySkills:[pick(`Основные: ${skeleton.primaryAbilities.map(a=>text(ABILITY_NAMES[a]!)).join(', ')} · кость хитов d${skeleton.hitDie}`,`Primary: ${skeleton.primaryAbilities.join(', ')} · hit die d${skeleton.hitDie}`),pick(`Спасброски: ${skeleton.savingThrows.map(a=>text(ABILITY_NAMES[a]!)).join(', ')}`,`Saving throws: ${skeleton.savingThrows.join(', ')}`),ontology.skillAliases.perception!,def.casterType==='martial'?ontology.skillAliases.athletics!:ontology.skillAliases.arcana!],signatureFeatures:story.features.map(text),subclassPreviews:def.subclasses.map((s,i)=>`${named(text(story.paths[i]!))}: ${pick('специализация с L3','specialization from L3')} · ${pick('путь','path')} ${i+1}`)}
 })
 const species=Object.values(PHB_2024_SPECIES_SKELETONS).map(s=>{
  const id=s.canonicalId.split(':')[1]!,size=s.sizeOptions.map(v=>v==='Medium'?pick('Средний','Medium'):pick('Маленький','Small')).join(' / ')
  const origin=ctx.industrial?pick('наследственная линия жителей, а не автономная машина','an inherited line of residents, rather than an autonomous machine'):ctx.fungal?pick('живая линия общего мицелия','a living lineage of the shared mycelium'):ctx.water?pick('потомки общин, приспособившихся к глубине','descendants of communities adapted to the depths'):ctx.crystal?pick('потомки поселений у резонирующих жил','descendants of settlements around resonant veins'):pick('линия местных сообществ с собственной историей','a lineage of local communities with its own history')
  return {canonicalId:s.canonicalId,diegeticName:named(text(SPECIES_NAMES[id]!)),appearanceAndOrigin:pick(`${origin}. Внешность отражает среду: ${ontology.materialCulture}; размер ${size}, скорость ${s.baseSpeedFt} фт, зрение в темноте ${s.darkvisionFt} фт.`,`${origin}. Appearance reflects the habitat: ${ontology.materialCulture}; size ${size}, speed ${s.baseSpeedFt} ft, darkvision ${s.darkvisionFt} ft.`),diegeticTraits:SPECIES_TRAITS[id]!.map(text),culturalGoodEvil:s.defaultGoodEvilTendency,culturalLawChaos:s.defaultLawChaosTendency,socialReputationSummary:pick(`Общественная репутация связана с историей общин ${identity}. Склонность культуры не определяет личную мораль: можно следовать ей или идти наперекор. Добрые поступки вопреки мрачной репутации усиливают рост доверия на 25%; предательство почитаемой линии усиливает потерю на 35%.`,`Public reputation follows the history of communities of ${identity}. Cultural tendencies do not dictate personal morality: follow them or defy them. Good deeds against a dark reputation amplify trust gains by 25%; betrayal by a respected lineage amplifies losses by 35%.`),startingNpcBias:Math.max(-15,Math.min(15,Math.round(s.defaultGoodEvilTendency/5)))}
 })
 const backgrounds=BACKGROUNDS.map(b=>{
  const pair=BACKGROUND_NAMES[b.id];if(!pair)throw new RangeError(`UNKNOWN_BACKGROUND_PROJECTION: ${b.id}`)
  const feat=FEAT_NAMES[b.featId];if(!feat)throw new RangeError(`UNKNOWN_ORIGIN_FEAT_PROJECTION: ${b.featId}`)
  return {canonicalId:`background:${b.id}`,diegeticName:named(text(pair)),playerDescription:pick(`Прошлая служба в обществе ${identity} научила вас работать с ресурсами и людьми. Связи прежней жизни дают причины отправиться в путь и обязательства перед теми, кто остался.`,`Past service among ${identity} taught you to work with resources and people. Old ties give you reasons to travel and obligations to those left behind.`),abilities:[...b.abilities],skills:b.skills.map(s=>ontology.skillAliases[s]??s),gear:pick(`${ontology.toolAliases[b.tool]}; рабочая сумка, дорожная одежда и оснастка из местных материалов: ${ontology.materialCulture}. Обычные ценности: 50 сотенных меток при выборе денежного набора.`,`${ontology.toolAliases[b.tool]}; work satchel, travel clothing and equipment made from local materials: ${ontology.materialCulture}. Standard value: 50 hundredfold marks when choosing the currency package.`),originFeat:text(feat)}
 })
 const lexicon:DiegeticEntry[]=[]
 const add=(id:string,ru:string,en:string,description:string,extra:Partial<DiegeticEntry>={})=>lexicon.push({canonicalId:id,diegeticName:named(pick(ru,en)),description,...extra})
 const held=pick(`Внешняя ручная оснастка; материал: ${ontology.materialCulture}. Требует свободной руки и может быть выбита.`,`External handheld equipment; material: ${ontology.materialCulture}. Requires a free hand and can be disarmed.`)
 add('item:quarterstaff',ctx.fungal?'Упругий стебель':ctx.water?'Перламутровая ударная штанга':ctx.crystal?'Резонансный стержень':ctx.noir?'Утяжелённая трость':'Ударная штанга',ctx.fungal?'Supple stem':ctx.water?'Nacre impact rod':ctx.crystal?'Resonance rod':ctx.noir?'Weighted cane':'Impact rod',pick('Внешний длинный ударный стержень. Одна или две руки, 1d6 / 1d8 дробящего урона; свойства оружия сохранены.','External long striking rod. One or two hands, 1d6 / 1d8 bludgeoning damage; weapon properties are preserved.'),{physicalForm:'handheld_versatile',aliases:['quarterstaff','staff','посох','посоха','посохом','посоху']})
 add('item:arcane_focus','Ручной согласователь','Handheld synchronizer',held,{physicalForm:'handheld_one_handed',aliases:['arcane focus','магическая фокусировка']})
 add('item:greatsword','Двуручная режущая рама','Two-handed cutting frame',held,{physicalForm:'handheld_two_handed',aliases:['greatsword','двуручный меч']})
 add('item:potion_healing',ctx.fantasy?'Восстанавливающий настой':'Восстанавливающая доза',ctx.fantasy?'Restorative draught':'Restorative dose',pick('Внешняя расходуемая доза. Бонусное действие: восстановить 2d4 + 2 хита.','An external consumable dose. Bonus action: regain 2d4 + 2 hit points.'),{physicalForm:'consumable_external',aliases:['potion of healing','healing potion','зелье лечения','зелья лечения','зельем лечения','эликсир','эликсира','эликсиром']})
 add('spell:fireball',ctx.water?'Термический фронт':ctx.fungal?'Жар спорового заряда':ctx.crystal?'Раскалённый резонанс':ctx.noir?'Термитный разрыв':'Тепловой выброс',ctx.water?'Thermal front':ctx.fungal?'Spore charge flare':ctx.crystal?'Incandescent resonance':ctx.noir?'Thermite burst':'Thermal release',pick('Сфера 20 фт, 8d6 огненного урона, спасбросок ЛОВ на половину. Термическое воспламенение; источник и доставка подчинены местным законам.','Sphere 20 ft, 8d6 fire damage, DEX save for half. Thermal ignition; source and delivery obey local laws.'),{damageKeywords:['thermal','ignition'],aliases:['fireball','огненный шар']})
 add('spell:counterspell','Срыв рабочего контура','Working circuit interruption',pick(`Реакция: ${ontology.suppressionRule}. Цель делает спасбросок ТЕЛ; при провале действие сорвано, заряд цели сохраняется.`,`Reaction: ${ontology.suppressionRule}. Target makes a CON save; failure disrupts the action while preserving its charge.`),{aliases:['counterspell','контрзаклинание']})
 add('spell:hold_person','Нервная блокировка','Neural lock',pick('Удержание подходящей живой цели с типом Humanoid; не применяется к автономной машине типа Construct.','Restrains an eligible living Humanoid target; does not apply to an autonomous Construct.'),{aliases:['hold person','удержание личности']})
 add('monster:security_construct','Самодействующая охранная рама','Self-acting security frame',pick('Автономный охранный механизм; тип существа Construct, исходный статблок подбирается по роли и опасности.','Autonomous security mechanism; creature type Construct, base statblock chosen by role and challenge.'),{creatureType:'Construct'})
 const runtimeItems:Record<string,readonly [string,string]>={starterWeapon:['Походное оружие','Travel weapon'],starterArmor:['Защитная одежда','Protective wear'],potion:ctx.fantasy?['Целебный настой','Healing draught']:['Аварийная доза','Emergency dose'],blade:['Сменная режущая грань','Replacement cutting edge'],cloak:['Скрывающая накидка','Concealing mantle'],charm:['Личный знак связи','Personal link token'],lens:['Наблюдательная линза','Observation lens'],'pilot-frost':['Охлаждающий разрядник','Cooling discharger'],'pilot-staff':['Зарядная штанга','Charged rod'],'pilot-amulet':['Защитный подвес','Protective pendant'],'pilot-banner':['Знак общего рубежа','Shared line standard']}
 for(const [id,names] of Object.entries(runtimeItems))add(`item:${id}`,names[0],names[1],id==='potion'?pick('Бонусное действие: восстановить 2d4 + 2 хита.','Bonus action: restore 2d4 + 2 hit points.'):['starterArmor','cloak','charm','lens','pilot-amulet'].includes(id)?pick(`Носимая оснастка из местных материалов: ${ontology.materialCulture}. Правила надевания и снятия сохраняются.`,`Worn equipment made from local materials: ${ontology.materialCulture}. Donning and removal rules are preserved.`):held,{physicalForm:id==='potion'?'consumable_external':['starterArmor'].includes(id)?'worn_armor':['cloak','charm','lens','pilot-amulet'].includes(id)?'worn_accessory':'handheld_one_handed'})
 const effects:Record<string,readonly [string,string]>={'guiding-bolt':['Направленный луч','Guiding beam'],'healing-word':['Сигнал восстановления','Recovery signal'],'shield-of-faith':['Защитный покров','Protective envelope'],'spiritual-weapon':['Управляемая ударная проекция','Directed striking projection'],'spirit-guardians':['Защитный периметр','Protective perimeter'],'cure-wounds':['Восстановление тканей','Tissue restoration'],'spiritual-strike':['Резонансный удар','Resonant strike'],'vicious-mockery':['Сбивающая реплика','Disruptive taunt'],'sacred-flame':['Обжигающий луч','Scorching beam'],'thorn-whip':['Хлёсткая связка','Lashing tether'],'produce-flame':['Ручной жар','Handheld heat'],'fire-bolt':['Термический снаряд','Thermal projectile'],'ray-of-frost':['Охлаждающий луч','Cooling beam'],'eldritch-blast':['Силовой импульс','Force impulse'],'hex':['Изматывающая метка','Attrition mark'],'sleep':['Усыпляющее воздействие','Sleep induction'],'dissonant-whispers':['Дезориентирующий шёпот','Disorienting whisper'],'entangle':['Сдерживающая сеть','Restraining mesh'],'moonbeam':['Вертикальный луч','Vertical beam'],'shield':['Мгновенная преграда','Instant barrier'],'magic-missile':['Самонаводящиеся импульсы','Seeking impulses'],'minor-illusion':['Ложный образ','False appearance'],'hunter-mark':['Приоритетная метка','Priority marker'],'ensnaring-strike':['Сдерживающий удар','Binding strike'],'hunters-mark':['Метка преследования','Pursuit marker']}
 for(const [id,names] of Object.entries(effects))add(`spell:${id}`,names[0],names[1],pick(`Подготовленное воздействие через ${ontology.powerParadigm}. Стоимость, дистанция и результат определяет сервер.`,`Prepared effect through ${ontology.powerParadigm}. Cost, range and outcome are determined by the server.`),{aliases:[id.replaceAll('-',' '),...SPELL_ALIASES[id]??[]]})
 const skills:Record<string,readonly [string,string]>={VANGUARD:['Предельный натиск','Maximum drive'],STRIKER:['Неослабный напор','Relentless pressure'],MARKSMAN:['Точный прорыв','Precision breach'],CASTER:['Разрыв равновесия','Equilibrium rupture'],SUPPORT:['Срочное восстановление','Urgent restoration'],SPECIALIST:['Отвлекающий двойник','Decoy double']}
 for(const [id,names] of Object.entries(skills))add(`action:skill:${id}`,names[0],names[1],pick('Классовое воздействие; расход действия и ресурса определяет сервер.','Class effect; action and resource expenditure are determined by the server.'))
 for(const c of classes){const def=CLASS_CATALOG.find(d=>`class:${d.id}`===c.canonicalId)!
  def.subclasses.forEach((sub,i)=>lexicon.push({canonicalId:`subclass:${def.id}:${sub.id}`,diegeticName:c.subclassPreviews[i]!.split(': ')[0]!,description:pick('Специализация с L3; исходная механика сохраняется.','Specialization from L3; original mechanics are preserved.')}))
 }
 for(const feat of ORIGIN_FEATS){const pair=FEAT_NAMES[feat.id]!;add(`origin-feat:${feat.id}`,`${pair[0]} — происхождение`,`${pair[1]} — origin`,pick('Черта происхождения; применяется механика выбранного канонического варианта.','Origin feat; applies the selected canonical option’s mechanics.'))}
 const featureIds=new Set<string>()
 for(const c of CLASS_CATALOG)for(const f of c.features){
  if(featureIds.has(f.id))continue
  featureIds.add(f.id)
  const pair=FEATURE_NAMES[f.id];if(!pair)throw new RangeError(`MISSING_FEATURE_PROJECTION: ${f.id}`)
  add(`feat:${f.id}`,`Техника: ${pair[0]}`,`Technique: ${pair[1]}`,pick(`Умение с L${f.level}; действует через ${ontology.powerParadigm}. Расход и ограничения определяет источник.`,`Feature from L${f.level}; operates through ${ontology.powerParadigm}. Cost and restrictions follow its source.`),{aliases:[f.name.ru,f.name.en]})
 }
 const resources:Record<string,readonly [string,string]>={'spell_slots':['Подготовленные заряды','Prepared charges'],'cleric-channel-divinity':['Резерв помощи','Aid reserve'],'paladin-channel-divinity':['Резерв обязательства','Commitment reserve'],'divine-smite-free':['Свободный усилитель','Free amplifier'],'hunters-mark-free':['Резерв меток','Marker reserve'],focus:['Сосредоточение тела','Bodily focus'],'sorcery-points':['Очки внутреннего напора','Internal drive points'],luck:['Очки счастливого случая','Fortunate break points'],'magic-initiate-free':['Начальный свободный заряд','Initial free charge']}
 for(const [id,pair] of Object.entries(resources))add(`resource:${id}`,pair[0],pair[1],pick('Количество и восстановление определяет канонический источник.','Capacity and recovery are determined by the canonical source.'))
 for(const [id,name] of [['short_rest',ontology.shortRestName],['long_rest',ontology.longRestName]])lexicon.push({canonicalId:`rest:${id}`,diegeticName:name!,description:name!})
 const roster={ontology,classes,species,backgrounds,lexicon}
 validateWorldRoster(roster)
 return roster
}

const ITEM_INVARIANTS:Record<string,Omit<MechanicalInvariant,'canonicalId'>>={
 'item:quarterstaff':{requiresHandheld:true,disarmable:true},'item:arcane_focus':{requiresHandheld:true,disarmable:true},'item:greatsword':{requiresHandheld:true,disarmable:true,twoHanded:true},'spell:fireball':{damageType:'Fire'},'monster:security_construct':{creatureType:'Construct'}
}
const DAMAGE_EVIDENCE:Record<DamageType,RegExp>={Acid:/корроз|раствор|corros|dissol/u,Bludgeoning:/туп|удар|сжат|blunt|impact|compress/u,Cold:/замора|холод|охлаж|отвод тепла|freez|cold|heat extraction/u,Fire:/терми|ожог|горен|воспламен|тепл|thermal|burn|heat|ignit|thermite/u,Force:/силов|давлен|force|pressure/u,Lightning:/электр|разряд|electric|discharge/u,Necrotic:/распад|омертв|ткан|decay|necros|tissue/u,Piercing:/прокол|остри|punctur|point/u,Poison:/токс|яд|toxic|poison/u,Psychic:/нерв|псих|восприят|neural|psych|perception/u,Radiant:/излуч|облуч|radiat/u,Slashing:/рассеч|режущ|резан|lacerat|cut/u,Thunder:/звуков|вибрац|ударная волна|acoustic|vibrat|shock wave/u}
const REQUIRED_SKILLS=['acrobatics','animalHandling','arcana','athletics','deception','history','insight','intimidation','investigation','medicine','nature','perception','performance','persuasion','religion','sleightOfHand','stealth','survival']
const REQUIRED_TOOLS=["Thieves' Tools",'Herbalism Kit',"Smith's Tools","Alchemist's Supplies"]
// Full titles still participate in taboo and uniqueness checks. The exact
// world qualifier is presentation, never evidence for an effect or anatomy.
function mechanicalProjection(o:WorldRoster['ontology'],entry:DiegeticEntry):DiegeticEntry{
 const suffix=o.worldQualifier?' · '+o.worldQualifier:''
 return suffix&&entry.diegeticName.endsWith(suffix)?{...entry,diegeticName:entry.diegeticName.slice(0,-suffix.length)}:entry
}

export function validateWorldRoster(roster:WorldRoster):void {
 const errors:string[]=[],names=new Set<string>(),ids=new Set<string>(),o=roster.ontology
 const fail=(value:unknown,label:string)=>{if(typeof value!=='string'||!value.trim())errors.push(`EMPTY_FIELD: ${label}`)}
 const register=(entry:DiegeticEntry)=>{
  fail(entry.canonicalId,'canonicalId');fail(entry.diegeticName,`${entry.canonicalId}.diegeticName`);fail(entry.description,`${entry.canonicalId}.description`)
  if(ids.has(entry.canonicalId))errors.push(`DUPLICATE_ID: ${entry.canonicalId}`);ids.add(entry.canonicalId)
  const invariant={canonicalId:entry.canonicalId,...ITEM_INVARIANTS[entry.canonicalId]}
  const effect=mechanicalProjection(o,entry)
  const effectText=(effect.diegeticName+' '+effect.description).toLowerCase()
  const separate=effect!==entry&&!!invariant.damageType
  const result=validateDiegeticProjection(o,entry,separate?{...invariant,damageType:undefined}:invariant,names)
  errors.push(...result.errors);names.add(entry.diegeticName.trim().toLocaleLowerCase())
  if(separate)errors.push(...validateDiegeticProjection(o,effect,invariant).errors)
  if(entry.canonicalId.startsWith('item:')&&!entry.physicalForm)errors.push(`MISSING_ITEM_FORM: ${entry.canonicalId}`)
  if(entry.canonicalId.startsWith('monster:')&&!entry.creatureType)errors.push(`MISSING_CREATURE_TYPE: ${entry.canonicalId}`)
  if(entry.canonicalId.startsWith('monster:')&&/автономн|самодейств|autonomous|self-acting|\bdrone\b/u.test(effectText)&&entry.creatureType!=='Construct')errors.push(`CREATURE_TYPE_MISMATCH: autonomous mechanism ${entry.canonicalId}`)
  if((invariant.requiresHandheld||invariant.disarmable)&&!['handheld_one_handed','handheld_two_handed','handheld_versatile'].includes(entry.physicalForm??''))errors.push(`HAND_DISARM_INVARIANT: ${entry.canonicalId} requires an explicit handheld form`)
  if(invariant.twoHanded&&entry.physicalForm!=='handheld_two_handed')errors.push(`TWO_HANDED_INVARIANT: ${entry.canonicalId}`)
  if(invariant.creatureType&&entry.creatureType!==invariant.creatureType)errors.push(`CREATURE_TYPE_MISMATCH: ${entry.canonicalId}`)
  if(invariant.damageType&&!DAMAGE_EVIDENCE[invariant.damageType].test(effectText))errors.push(`DAMAGE_PHYSICS_MISSING: ${entry.canonicalId}`)
 }
 for(const field of ['worldId','worldName','corePremise','powerParadigm','suppressionRule','materialCulture','currencyName','shortRestName','longRestName','attunementName'] as const)fail(o[field],`ontology.${field}`)
 if(!['grounded_tactical','unbounded'].includes(o.realityCeiling))errors.push('INVALID_REALITY_CEILING')
 if(!Array.isArray(o.tabooLexicon)||o.tabooLexicon.some(t=>typeof t!=='string'||!t.trim()))errors.push('INVALID_TABOO_LEXICON')
 const ontologyText=[o.worldName,o.powerParadigm,o.suppressionRule,o.materialCulture,o.currencyName,o.shortRestName,o.longRestName,o.attunementName,...Object.values(o.skillAliases),...Object.values(o.toolAliases)].join(' ')
 errors.push(...validateDiegeticProjection(o,{canonicalId:'ontology',diegeticName:o.worldName,description:ontologyText},{canonicalId:'ontology'}).errors)
 for(const type of DAMAGE_TYPES){const value=o.damageManifestations[type];fail(value,`damageManifestations.${type}`);if(typeof value==='string'){
  errors.push(...validateDiegeticProjection(o,{canonicalId:`damage:${type}`,diegeticName:type,description:value},{canonicalId:`damage:${type}`,damageType:type}).errors)
  if(!DAMAGE_EVIDENCE[type].test(value.toLowerCase()))errors.push(`DAMAGE_PHYSICS_MISSING: ${type}`)
 }}
 if(Object.keys(o.damageManifestations).some(k=>!DAMAGE_TYPES.includes(k as DamageType)))errors.push('UNKNOWN_DAMAGE_MANIFESTATION')
 for(const key of REQUIRED_SKILLS)fail(o.skillAliases[key],`skillAliases.${key}`)
 for(const key of REQUIRED_TOOLS)fail(o.toolAliases[key],`toolAliases.${key}`)
 if(roster.classes.length!==12)errors.push('CLASS_COUNT: expected 12')
 for(const c of roster.classes){errors.push(...validateWorldClassCard(o,c).errors);fail(c.tagline,`${c.canonicalId}.tagline`)
  if(c.subclassPreviews.length!==4||c.subclassPreviews.some(v=>!v.trim())||new Set(c.subclassPreviews).size!==4)errors.push(`SUBCLASS_COUNT: ${c.canonicalId} requires 4 distinct previews`)
  for(const [field,values] of Object.entries({keySkills:c.keySkills,signatureFeatures:c.signatureFeatures}))if(values.some(v=>!v.trim()))errors.push(`EMPTY_FIELD: ${c.canonicalId}.${field}`)
  register({canonicalId:c.canonicalId,diegeticName:c.diegeticName,description:[c.tagline,c.playerDescription,c.combatStyle,c.weaponsAndGear,...c.keySkills,...c.signatureFeatures,...c.subclassPreviews].join(' ')})
 }
 for(const id of Object.keys(PHB_2024_CLASS_SKELETONS))if(!roster.classes.some(c=>c.canonicalId===id))errors.push(`MISSING_CLASS: ${id}`)
 if(roster.species.length!==10)errors.push('SPECIES_COUNT: expected 10')
 for(const s of roster.species){errors.push(...validateWorldSpeciesCard(o,s).errors)
  for(const axis of ['culturalGoodEvil','culturalLawChaos'] as const)if(!Number.isFinite(s[axis])||Math.abs(s[axis])>100)errors.push(`INVALID_MORAL_RANGE: ${s.canonicalId}`)
  if(!Number.isFinite(s.startingNpcBias)||Math.abs(s.startingNpcBias)>15)errors.push(`INVALID_NPC_BIAS: ${s.canonicalId}`)
  if(s.diegeticTraits.some(v=>!v.trim()))errors.push(`MISSING_SPECIES_TRAITS: ${s.canonicalId}`)
  register({canonicalId:s.canonicalId,diegeticName:s.diegeticName,description:[s.appearanceAndOrigin,s.socialReputationSummary,...s.diegeticTraits].join(' ')})
 }
 for(const id of Object.keys(PHB_2024_SPECIES_SKELETONS))if(!roster.species.some(s=>s.canonicalId===id))errors.push(`MISSING_SPECIES: ${id}`)
 if(roster.backgrounds.length!==16)errors.push('BACKGROUND_COUNT: expected 16')
 for(const b of roster.backgrounds){const canonical=BACKGROUNDS.find(v=>`background:${v.id}`===b.canonicalId)
  if(!canonical)errors.push(`UNKNOWN_BACKGROUND: ${b.canonicalId}`)
  else if(b.abilities.length!==canonical.abilities.length||b.abilities.some((v,i)=>v!==canonical.abilities[i]))errors.push(`BACKGROUND_ABILITY_DRIFT: ${b.canonicalId}`)
  if(b.skills.length!==2||b.skills.some(v=>!v.trim())||new Set(b.skills).size!==2)errors.push(`BACKGROUND_SKILLS: ${b.canonicalId}`)
  fail(b.originFeat,`${b.canonicalId}.originFeat`);fail(b.gear,`${b.canonicalId}.gear`)
  register({canonicalId:b.canonicalId,diegeticName:b.diegeticName,description:[b.playerDescription,b.gear,b.originFeat,...b.skills].join(' ')})
 }
 for(const b of BACKGROUNDS)if(!roster.backgrounds.some(v=>v.canonicalId===`background:${b.id}`))errors.push(`MISSING_BACKGROUND: ${b.id}`)
 for(const entry of roster.lexicon)register(entry)
 for(const id of Object.keys(ITEM_INVARIANTS))if(!roster.lexicon.some(e=>e.canonicalId===id))errors.push(`MISSING_LEXICON_ENTRY: ${id}`)
 for(const c of CLASS_CATALOG)for(const [i,s] of c.subclasses.entries()){
  const entry=roster.lexicon.find(e=>e.canonicalId===`subclass:${c.id}:${s.id}`),card=roster.classes.find(v=>v.canonicalId===`class:${c.id}`)
  if(!entry||!card?.subclassPreviews[i]?.startsWith(`${entry.diegeticName}: `))errors.push(`SUBCLASS_ORDER: ${c.id}:${s.id}`)
 }
 if(errors.length)throw new RangeError([...new Set(errors)].join('\n'))
}
