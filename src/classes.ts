import {characterEquipment, startingEquipment, validateEquipment} from './character-equipment.ts';
import {masteryCapacity} from './weapon-mastery-capacity.ts';
import type {CharacterEquipment} from './character-equipment.ts';
import { PHB_2024_SPECIES_SKELETONS } from '../engine/diegetic_world_metamorphosis_v15.ts';
import { SKILLS as CANONICAL_SKILLS } from '../packages/rules-engine/index.ts';
import type { Skill, DamageType } from '../packages/rules-engine/index.ts';
import {computeMulticlass2024} from '../engine/dnd2024_core_mechanics_v13.ts'
/** Pure, serializable 2024 character chassis. Rules: owner kit docs00/docs13;
 * official cross-check: https://www.dndbeyond.com/sources/dnd/br-2024/creating-a-character
 * and /character-classes. No IO, clock, random source, or hosted service.
 * Subclass names identify choices; a choice never silently grants unimplemented spells.
 */
import { ABILITIES, CONDITIONS, conditionEffects, modifier, proficiency } from '../packages/rules-engine/index.ts';
import type { Ability, Condition } from '../packages/rules-engine/index.ts';
export { CONDITIONS, conditionEffects };
export type { Ability, Condition };
export type ClassId = 'barbarian'|'bard'|'cleric'|'druid'|'fighter'|'monk'|'paladin'|'ranger'|'rogue'|'sorcerer'|'warlock'|'wizard';
export type Name = {ru:string;en:string};
export type AbilityScores = Record<Ability,number>;
export type Archetype = 'VANGUARD'|'STRIKER'|'MARKSMAN'|'CASTER'|'SUPPORT'|'SPECIALIST';
export type Armor = 'light'|'medium'|'heavy'|'shield';
export type FeatId = 'alert'|'crafter'|'healer'|'lucky'|'magic-initiate'|'musician'|'savage-attacker'|'skilled'|'tavern-brawler'|'tough';
export type ClassLevel = {classId:ClassId;level:number;subclassId?:string|null};
export type Feature = {id:string;name:Name;level:number};
export type ClassChassis = {
 id:ClassId;name:Name;hitDie:6|8|10|12;key:Ability;primaryAbilities:Ability[];
 casterType:'martial'|'full'|'half'|'pact';spellAbility:Ability|null;
 armor:Armor[];savingThrows:Ability[];archetype:Archetype;subclassLevel:3;
 subclasses:{id:string;name:Name}[];features:Feature[];defaultStats:AbilityScores;
};
const n=(ru:string,en:string):Name=>({ru,en});
const stats=(str:number,dex:number,con:number,int:number,wis:number,cha:number):AbilityScores=>({str,dex,con,int,wis,cha});
const f=(level:number,id:string,ru:string,en:string):Feature=>({level,id,name:n(ru,en)});
const sub=(id:string,ru:string,en:string)=>({id,name:n(ru,en)});
const chassis=(id:ClassId,name:Name,hitDie:ClassChassis['hitDie'],key:Ability,primaryAbilities:Ability[],casterType:ClassChassis['casterType'],spellAbility:Ability|null,armor:Armor[],savingThrows:Ability[],archetype:Archetype,defaultStats:AbilityScores,subclasses:ClassChassis['subclasses'],features:Feature[]):ClassChassis=>({id,name,hitDie,key,primaryAbilities,casterType,spellAbility,armor,savingThrows,archetype,subclassLevel:3,defaultStats,subclasses,features});
/** Public bilingual metadata: no private paths, prompts, world secrets, or save data. */
export const CLASS_CATALOG:ClassChassis[]=[
 chassis('barbarian',n('Варвар','Barbarian'),12,'str',['str'],'martial',null,['light','medium','shield'],['str','con'],'VANGUARD',stats(15,13,14,8,12,10),[sub('berserker','Берсерк','Berserker'),sub('wild-heart','Дикое сердце','Wild Heart'),sub('world-tree','Мировое древо','World Tree'),sub('zealot','Фанатик','Zealot')],[f(1,'rage','Ярость','Rage'),f(1,'barbarian-unarmored-defense','Защита без доспехов','Unarmored Defense'),f(1,'weapon-mastery','Мастерство оружия','Weapon Mastery'),f(2,'reckless-attack','Безрассудная атака','Reckless Attack'),f(2,'danger-sense','Чутьё опасности','Danger Sense'),f(5,'extra-attack','Дополнительная атака','Extra Attack'),f(5,'fast-movement','Быстрое передвижение','Fast Movement'),f(9,'brutal-strike','Жестокий удар','Brutal Strike')]),
 chassis('bard',n('Бард','Bard'),8,'cha',['cha'],'full','cha',['light'],['dex','cha'],'SUPPORT',stats(8,14,13,12,10,15),[sub('dance','Танец','Dance'),sub('glamour','Очарование','Glamour'),sub('lore','Знание','Lore'),sub('valor','Доблесть','Valor')],[f(1,'spellcasting','Использование заклинаний','Spellcasting'),f(1,'bardic-inspiration','Вдохновение барда','Bardic Inspiration'),f(2,'expertise','Компетентность','Expertise'),f(2,'jack-of-all-trades','Мастер на все руки','Jack of All Trades'),f(5,'font-of-inspiration','Источник вдохновения','Font of Inspiration')]),
 chassis('cleric',n('Жрец','Cleric'),8,'wis',['wis'],'full','wis',['light','medium','shield'],['wis','cha'],'SUPPORT',stats(12,13,14,8,15,10),[sub('life','Жизнь','Life'),sub('light','Свет','Light'),sub('trickery','Обман','Trickery'),sub('war','Война','War')],[f(1,'spellcasting','Использование заклинаний','Spellcasting'),f(1,'divine-order','Божественный порядок','Divine Order'),f(2,'channel-divinity','Божественный канал','Channel Divinity'),f(5,'sear-undead','Опаление нежити','Sear Undead'),f(10,'divine-intervention','Божественное вмешательство','Divine Intervention')]),
 chassis('druid',n('Друид','Druid'),8,'wis',['wis'],'full','wis',['light','shield'],['int','wis'],'SUPPORT',stats(8,13,14,12,15,10),[sub('land','Земля','Land'),sub('moon','Луна','Moon'),sub('sea','Море','Sea'),sub('stars','Звёзды','Stars')],[f(1,'spellcasting','Использование заклинаний','Spellcasting'),f(1,'primal-order','Первобытный порядок','Primal Order'),f(2,'wild-shape','Дикий облик','Wild Shape'),f(2,'wild-companion','Дикий спутник','Wild Companion'),f(5,'wild-resurgence','Дикое возрождение','Wild Resurgence')]),
 chassis('fighter',n('Воин','Fighter'),10,'str',['str','dex'],'martial',null,['light','medium','heavy','shield'],['str','con'],'STRIKER',stats(15,13,14,10,12,8),[sub('battle-master','Мастер боевых искусств','Battle Master'),sub('champion','Чемпион','Champion'),sub('eldritch-knight','Мистический рыцарь','Eldritch Knight'),sub('psi-warrior','Пси-воин','Psi Warrior')],[f(1,'second-wind','Второе дыхание','Second Wind'),f(1,'fighting-style','Боевой стиль','Fighting Style'),f(1,'weapon-mastery','Мастерство оружия','Weapon Mastery'),f(2,'action-surge','Всплеск действий','Action Surge'),f(2,'tactical-mind','Тактический ум','Tactical Mind'),f(5,'extra-attack','Дополнительная атака','Extra Attack'),f(9,'indomitable','Несгибаемый','Indomitable'),f(11,'two-extra-attacks','Две дополнительные атаки','Two Extra Attacks'),f(20,'three-extra-attacks','Три дополнительные атаки','Three Extra Attacks')]),
 chassis('monk',n('Монах','Monk'),8,'dex',['dex','wis'],'martial',null,[],['str','dex'],'STRIKER',stats(10,15,13,8,14,12),[sub('mercy','Милосердие','Mercy'),sub('shadow','Тень','Shadow'),sub('elements','Стихии','Elements'),sub('open-hand','Открытая ладонь','Open Hand')],[f(1,'martial-arts','Боевые искусства','Martial Arts'),f(1,'monk-unarmored-defense','Защита без доспехов','Unarmored Defense'),f(2,'monks-focus','Фокус монаха','Monk’s Focus'),f(2,'unarmored-movement','Движение без доспехов','Unarmored Movement'),f(3,'deflect-attacks','Отражение атак','Deflect Attacks'),f(5,'extra-attack','Дополнительная атака','Extra Attack'),f(5,'stunning-strike','Ошеломляющий удар','Stunning Strike')]),
 chassis('paladin',n('Паладин','Paladin'),10,'str',['str','cha'],'half','cha',['light','medium','heavy','shield'],['wis','cha'],'VANGUARD',stats(15,10,13,8,12,14),[sub('devotion','Преданность','Devotion'),sub('glory','Слава','Glory'),sub('ancients','Древние','Ancients'),sub('vengeance','Месть','Vengeance')],[f(1,'spellcasting','Использование заклинаний','Spellcasting'),f(1,'lay-on-hands','Наложение рук','Lay on Hands'),f(1,'weapon-mastery','Мастерство оружия','Weapon Mastery'),f(2,'divine-smite','Божественная кара','Divine Smite'),f(2,'fighting-style','Боевой стиль','Fighting Style'),f(3,'channel-divinity','Божественный канал','Channel Divinity'),f(5,'extra-attack','Дополнительная атака','Extra Attack'),f(6,'aura-of-protection','Аура защиты','Aura of Protection')]),
 chassis('ranger',n('Следопыт','Ranger'),10,'dex',['dex','wis'],'half','wis',['light','medium','shield'],['str','dex'],'MARKSMAN',stats(10,15,13,8,14,12),[sub('beast-master','Повелитель зверей','Beast Master'),sub('fey-wanderer','Странник фей','Fey Wanderer'),sub('gloom-stalker','Сумрачный охотник','Gloom Stalker'),sub('hunter','Охотник','Hunter')],[f(1,'spellcasting','Использование заклинаний','Spellcasting'),f(1,'favored-enemy','Избранный враг','Favored Enemy'),f(1,'weapon-mastery','Мастерство оружия','Weapon Mastery'),f(2,'deft-explorer','Искусный исследователь','Deft Explorer'),f(2,'fighting-style','Боевой стиль','Fighting Style'),f(5,'extra-attack','Дополнительная атака','Extra Attack')]),
 chassis('rogue',n('Плут','Rogue'),8,'dex',['dex'],'martial',null,['light'],['dex','int'],'SPECIALIST',stats(8,15,13,14,12,10),[sub('arcane-trickster','Мистический ловкач','Arcane Trickster'),sub('assassin','Убийца','Assassin'),sub('soulknife','Клинок души','Soulknife'),sub('thief','Вор','Thief')],[f(1,'sneak-attack','Скрытая атака','Sneak Attack'),f(1,'expertise','Компетентность','Expertise'),f(1,'weapon-mastery','Мастерство оружия','Weapon Mastery'),f(2,'cunning-action','Хитрое действие','Cunning Action'),f(5,'cunning-strike','Хитрый удар','Cunning Strike'),f(5,'uncanny-dodge','Невероятное уклонение','Uncanny Dodge'),f(7,'evasion','Увёртливость','Evasion'),f(7,'reliable-talent','Надёжный талант','Reliable Talent')]),
 chassis('sorcerer',n('Чародей','Sorcerer'),6,'cha',['cha'],'full','cha',[],['con','cha'],'CASTER',stats(8,14,13,12,10,15),[sub('aberrant','Аберрантное чародейство','Aberrant Sorcery'),sub('clockwork','Механическое чародейство','Clockwork Sorcery'),sub('draconic','Драконье чародейство','Draconic Sorcery'),sub('wild-magic','Дикая магия','Wild Magic')],[f(1,'spellcasting','Использование заклинаний','Spellcasting'),f(1,'innate-sorcery','Врождённое чародейство','Innate Sorcery'),f(2,'font-of-magic','Источник магии','Font of Magic'),f(2,'metamagic','Метамагия','Metamagic'),f(5,'sorcerous-restoration','Чародейское восстановление','Sorcerous Restoration')]),
 chassis('warlock',n('Колдун','Warlock'),8,'cha',['cha'],'pact','cha',['light'],['wis','cha'],'CASTER',stats(8,14,13,12,10,15),[sub('archfey','Архифея','Archfey'),sub('celestial','Небожитель','Celestial'),sub('fiend','Исчадие','Fiend'),sub('great-old-one','Великий Древний','Great Old One')],[f(1,'pact-magic','Магия договора','Pact Magic'),f(1,'eldritch-invocations','Таинственные воззвания','Eldritch Invocations'),f(2,'magical-cunning','Магическая хитрость','Magical Cunning'),f(9,'contact-patron','Связь с покровителем','Contact Patron'),f(11,'mystic-arcanum','Таинственный арканум','Mystic Arcanum')]),
 chassis('wizard',n('Волшебник','Wizard'),6,'int',['int'],'full','int',[],['int','wis'],'CASTER',stats(8,14,13,15,12,10),[sub('abjurer','Оградитель','Abjurer'),sub('diviner','Прорицатель','Diviner'),sub('evoker','Воплотитель','Evoker'),sub('illusionist','Иллюзионист','Illusionist')],[f(1,'spellcasting','Использование заклинаний','Spellcasting'),f(1,'spellbook','Книга заклинаний','Spellbook'),f(1,'arcane-recovery','Магическое восстановление','Arcane Recovery'),f(1,'ritual-adept','Знаток ритуалов','Ritual Adept'),f(2,'scholar','Учёный','Scholar'),f(5,'memorize-spell','Запоминание заклинания','Memorize Spell')]),
];
export const classDefinition=(id:ClassId):ClassChassis=>{const c=CLASS_CATALOG.find(c=>c.id===id);if(!c)throw new RangeError('Unknown class');return c;};
export const classToArchetype=(id:ClassId):Archetype=>classDefinition(id).archetype;
/** Mechanical identities and concise rule summaries; never substitute a world label for these IDs.
 * Feats: https://www.dndbeyond.com/posts/1785-the-backgrounds-and-origin-feats-in-the-2024
 * Background data: Wizards of the Coast PHB2024 in licensed Roll20 compendium,
 * https://roll20.net/compendium/dnd5e/Backgrounds:NAME?expansion=32231
 */
export const ORIGIN_FEATS:{id:FeatId;name:Name;description:Name}[]=[
 {id:'alert',name:n('Бдительный','Alert'),description:n('Бонус мастерства к инициативе; обмен инициативой с согласным союзником.','Proficiency bonus to initiative; initiative swap with a willing ally.')},
 {id:'crafter',name:n('Ремесленник','Crafter'),description:n('Три ремесленных инструмента; скидка 20% на немагические покупки; быстрое изготовление.','Three artisan tool proficiencies; 20% nonmagical purchase discount; fast crafting.')},
 {id:'healer',name:n('Целитель','Healer'),description:n('Лечение набором целителя за кость хитов цели; переброс единиц лечения.','Healer’s kit healing spends the target’s Hit Die; reroll healing dice showing one.')},
 {id:'lucky',name:n('Везунчик','Lucky'),description:n('Очки удачи равны бонусу мастерства; преимущество на свой D20 Test или помеха атакующему.','Luck points equal proficiency bonus; advantage on your D20 Test or disadvantage to an attacker.')},
 {id:'magic-initiate',name:n('Посвящённый в магию','Magic Initiate'),description:n('Два заговора и заклинание I круга выбранного списка; бесплатное применение за длинный отдых.','Two cantrips and one level-one spell from the chosen list; one free casting per long rest.')},
 {id:'musician',name:n('Музыкант','Musician'),description:n('Три музыкальных инструмента; после отдыха исполнение даёт союзникам героическое вдохновение.','Three instrument proficiencies; a rest performance grants allies Heroic Inspiration.')},
 {id:'savage-attacker',name:n('Дикий атакующий','Savage Attacker'),description:n('Раз за ход при попадании оружием бросить его кости урона дважды и выбрать набор.','Once per turn on a weapon hit, roll its damage dice twice and choose one set.')},
 {id:'skilled',name:n('Умелый','Skilled'),description:n('Три владения навыками или инструментами на выбор.','Choose three skill or tool proficiencies.')},
 {id:'tavern-brawler',name:n('Трактирный боец','Tavern Brawler'),description:n('Безоружный урон d4, переброс единиц, импровизированное оружие и толчок раз за ход.','Unarmed d4 damage, reroll ones, improvised weapon proficiency, and a once-per-turn push.')},
 {id:'tough',name:n('Крепкий','Tough'),description:n('+2 максимальных хита за каждый уровень персонажа.','Two additional maximum hit points per character level.')},
];
export type BackgroundDefinition={id:string;name:Name;abilities:Ability[];featId:FeatId;skills:Skill[];tool:string;gear:string;equipmentGold:50;magicInitiateList?:MagicInitiateChoice['list'];source:string};
const background=(id:string,ru:string,en:string,abilities:Ability[],featId:FeatId,skills:Skill[],tool:string,gear:string,magicInitiateList?:MagicInitiateChoice['list']):BackgroundDefinition=>({id,name:n(ru,en),abilities,featId,skills,tool,gear,equipmentGold:50,...(magicInitiateList?{magicInitiateList}:{}),source:`https://roll20.net/compendium/dnd5e/Backgrounds:${en}?expansion=32231`});
/** PHB2024 alphabetical order. Gear describes option A; every row also permits 50 GP (B). */
export const BACKGROUNDS:BackgroundDefinition[]=[
 background('acolyte','Послушник','Acolyte',['int','wis','cha'],'magic-initiate',['insight','religion'],'calligraphers-supplies','Calligrapher’s supplies; prayer book; holy symbol; 10 parchment sheets; robe; 8 GP','cleric'),
 background('artisan','Ремесленник','Artisan',['str','dex','int'],'crafter',['investigation','persuasion'],'artisan-tools-choice','Chosen artisan’s tools; 2 pouches; traveler’s clothes; 32 GP'),
 background('charlatan','Шарлатан','Charlatan',['dex','con','cha'],'skilled',['deception','sleightOfHand'],'forgery-kit','Forgery kit; costume; fine clothes; 15 GP'),
 background('criminal','Преступник','Criminal',['dex','con','int'],'alert',['sleightOfHand','stealth'],'thieves-tools','2 daggers; thieves’ tools; crowbar; 2 pouches; traveler’s clothes; 16 GP'),
 background('entertainer','Артист','Entertainer',['str','dex','cha'],'musician',['acrobatics','performance'],'musical-instrument-choice','Chosen instrument; 2 costumes; mirror; perfume; traveler’s clothes; 11 GP'),
 background('farmer','Фермер','Farmer',['str','con','wis'],'tough',['animalHandling','nature'],'carpenters-tools','Sickle; carpenter’s tools; healer’s kit; iron pot; shovel; traveler’s clothes; 30 GP'),
 background('guard','Стражник','Guard',['str','int','wis'],'alert',['athletics','perception'],'gaming-set-choice','Spear; light crossbow; 20 bolts; chosen gaming set; hooded lantern; manacles; quiver; traveler’s clothes; 12 GP'),
 background('guide','Проводник','Guide',['dex','con','wis'],'magic-initiate',['stealth','survival'],'cartographers-tools','Shortbow; 20 arrows; cartographer’s tools; bedroll; quiver; tent; traveler’s clothes; 3 GP','druid'),
 background('hermit','Отшельник','Hermit',['con','wis','cha'],'healer',['medicine','religion'],'herbalism-kit','Quarterstaff; herbalism kit; bedroll; philosophy book; lamp; 3 oil flasks; traveler’s clothes; 16 GP'),
 background('merchant','Торговец','Merchant',['con','int','cha'],'lucky',['animalHandling','persuasion'],'navigators-tools','Navigator’s tools; 2 pouches; traveler’s clothes; 22 GP'),
 background('noble','Благородный','Noble',['str','int','cha'],'skilled',['history','persuasion'],'gaming-set-choice','Chosen gaming set; fine clothes; perfume; 29 GP'),
 background('sage','Мудрец','Sage',['con','int','wis'],'magic-initiate',['arcana','history'],'calligraphers-supplies','Quarterstaff; calligrapher’s supplies; history book; 8 parchment sheets; robe; 8 GP','wizard'),
 background('sailor','Моряк','Sailor',['str','dex','wis'],'tavern-brawler',['acrobatics','perception'],'navigators-tools','Dagger; navigator’s tools; rope; traveler’s clothes; 20 GP'),
 background('scribe','Писец','Scribe',['dex','int','wis'],'skilled',['investigation','perception'],'calligraphers-supplies','Calligrapher’s supplies; fine clothes; lamp; 3 oil flasks; 12 parchment sheets; 23 GP'),
 background('soldier','Солдат','Soldier',['str','dex','con'],'savage-attacker',['athletics','intimidation'],'gaming-set-choice','Spear; shortbow; 20 arrows; chosen gaming set; healer’s kit; quiver; traveler’s clothes; 14 GP'),
 background('wayfarer','Странник','Wayfarer',['dex','wis','cha'],'lucky',['insight','stealth'],'thieves-tools','2 daggers; thieves’ tools; gaming set; bedroll; 2 pouches; traveler’s clothes; 16 GP'),
];
export const backgroundDefinition=(id:string):BackgroundDefinition=>{const found=BACKGROUNDS.find(b=>b.id===id);if(!found)throw new RangeError('Unknown background');return found;};
/** Preserve the published ten skeletons including every trait, with no species ASI. */
export const SPECIES=[sub('human','Человек','Human'),sub('elf','Эльф','Elf'),sub('dwarf','Дварф','Dwarf'),sub('halfling','Полурослик','Halfling'),sub('gnome','Гном','Gnome'),sub('dragonborn','Драконорождённый','Dragonborn'),sub('goliath','Голиаф','Goliath'),sub('orc','Орк','Orc'),sub('tiefling','Тифлинг','Tiefling'),sub('aasimar','Аасимар','Aasimar')].map(entry=>({...entry,...structuredClone(PHB_2024_SPECIES_SKELETONS[`species:${entry.id}`])}));
export const speciesDefinition=(id:string)=>{const found=SPECIES.find(s=>s.id===id);if(!found)throw new RangeError('Unknown species');return found;};
export type MagicInitiateChoice={list:'cleric'|'druid'|'wizard';ability:'int'|'wis'|'cha';cantrips:[string,string];spell:string};
export type OriginInput={speciesId?:string;backgroundId?:string;bonuses?:Partial<AbilityScores>;magicInitiate?:MagicInitiateChoice|null;humanFeatId?:FeatId;humanMagicInitiate?:MagicInitiateChoice;speciesSkill?:Skill;skilledSkills?:Skill[];skilledTools?:string[]};
export type Origin={speciesId:string;backgroundId:string;bonuses:Partial<AbilityScores>;featId:FeatId;magicInitiate:MagicInitiateChoice|null;humanFeatId?:FeatId;humanMagicInitiate?:MagicInitiateChoice;speciesSkill?:Skill;skilledSkills?:Skill[];skilledTools?:string[]};
export const ORIGIN_TOOL_IDS=['alchemists-supplies','brewers-supplies','calligraphers-supplies','carpenters-tools','cartographers-tools','cobblers-tools','cooks-utensils','glassblowers-tools','jewelers-tools','leatherworkers-tools','masons-tools','painters-supplies','potters-tools','smiths-tools','tinkers-tools','weavers-tools','woodcarvers-tools','disguise-kit','forgery-kit','herbalism-kit','navigators-tools','poisoners-kit','thieves-tools','dice-set','dragonchess-set','playing-card-set','three-dragon-ante-set','bagpipes','drum','dulcimer','flute','horn','lute','lyre','pan-flute','shawm','viol'];
const ORIGIN_TOOL_RU=['Припасы алхимика','Припасы пивовара','Припасы каллиграфа','Инструменты плотника','Инструменты картографа','Инструменты сапожника','Кухонная утварь','Инструменты стеклодува','Инструменты ювелира','Инструменты кожевника','Инструменты каменщика','Припасы художника','Инструменты гончара','Инструменты кузнеца','Инструменты ремонтника','Инструменты ткача','Инструменты резчика по дереву','Набор для грима','Набор для фальсификации','Набор травника','Инструменты навигатора','Набор отравителя','Воровские инструменты','Игральные кости','Драконьи шахматы','Игральные карты','Ставка трёх драконов','Волынка','Барабан','Цимбалы','Флейта','Рожок','Лютня','Лира','Свирель','Шалмей','Виола'];
export function originToolName(id:string,locale:'ru-RU'|'en-US'):string{const i=ORIGIN_TOOL_IDS.indexOf(id);if(i<0)throw new RangeError('Unknown tool');return locale==='ru-RU'?ORIGIN_TOOL_RU[i]:id.replaceAll('-',' ');}
export type OriginMechanics={speedFt:number;darkvisionFt:number;resistances:DamageType[];savingThrowAdvantages:string[];resourceful:boolean;halflingLuck:boolean;dwarfHpPerLevel:number};
export function originMechanics(speciesId:string):OriginMechanics{
 const species=speciesDefinition(speciesId);
 return {speedFt:species.baseSpeedFt,darkvisionFt:species.darkvisionFt,resistances:speciesId==='aasimar'?['necrotic','radiant']:speciesId==='dwarf'?['poison']:[],savingThrowAdvantages:speciesId==='elf'?['charmed']:speciesId==='halfling'?['frightened']:speciesId==='dwarf'?['poisoned']:speciesId==='gnome'?['int','wis','cha']:[],resourceful:speciesId==='human',halflingLuck:speciesId==='halfling',dwarfHpPerLevel:speciesId==='dwarf'?1:0};
}
export type Resource={remaining:number;max:number;recovery:'short'|'long';shortRecovery?:number};
export type SlotState={casterLevel:number;standard:number[];standardMax:number[];pact:{level:number;remaining:number;max:number}};
export type BalanceBudget={hitDie:number;armorProf:number;casterTier:number;featureBudget:number};
export type MetaClass={name:Name;baseClassId:ClassId;subclassShardId:string;settingPhysicsTag:string;budget:BalanceBudget};
export type FeatSelection={classId:ClassId;level:number;abilityBonuses:Partial<AbilityScores>};
/** Missing entries are historical fixed HP, not unresolved choices in legacy saves. */
export type HitPointChoice={classId:ClassId;level:number}&({method:'pending';face?:never;constitutionModifier?:never}|{method:'fixed';face?:never;constitutionModifier?:number}|{method:'roll';face:number;constitutionModifier?:number});
export type ClassCharacter={
 schemaVersion:1;classId:ClassId;level:number;totalLevel:number;classes:ClassLevel[];equipment?:CharacterEquipment;
 baseAbilities:AbilityScores;abilities:AbilityScores;origin:Origin;feats:FeatId[];featSelections:FeatSelection[];hitPointChoices?:HitPointChoice[];
 skillProficiencies:Skill[];toolProficiencies:string[];originMechanics:OriginMechanics;
 proficiencyBonus:number;maxHp:number;hitDice:Record<string,number>;savingThrows:Ability[];armorProficiencies:Armor[];
 armorClassOptions:{id:string;value:number;allowsShield:boolean}[];features:Feature[];pendingSubclass:ClassId[];
 pendingFeats:{classId:ClassId;level:number;kind:'ability-score-improvement'|'epic-boon'}[];
 spellcasting:{classId:ClassId;ability:Ability;saveDC:number;attackBonus:number;maxSpellLevel:number}[];
 slots:SlotState;resources:Record<string,Resource>;slotUsedThisTurn:boolean;conditions:Condition[];exhaustion:number;
 active:{rage:boolean;innateSorcery:boolean};metaClass:MetaClass|null;
 mechanics:{attacksPerAction:number;sneakAttackDice:number;martialArtsDie:number;bardicInspirationDie:number;rageDamage:number;auraProtectionBonus:number;initiativeBonus:number;weaponMasteries:number;wildShapeTempHp:number};
};
export type CharacterInput={equipment?:CharacterEquipment;classId:ClassId;level?:number;classes?:ClassLevel[];abilities?:AbilityScores;origin?:OriginInput;subclassId?:string;metaClass?:MetaClass;featSelections?:FeatSelection[];hitPointChoices?:HitPointChoice[]};
const int=(v:number,min:number,max:number,label:string)=>{if(!Number.isSafeInteger(v)||v<min||v>max)throw new RangeError(`${label} must be ${min}..${max}`);return v;};
const levelOf=(classes:readonly ClassLevel[],id:ClassId)=>classes.find(c=>c.classId===id)?.level??0;
const unique=<T>(values:T[])=>[...new Set(values)];
const FULL_SLOTS:number[][]=[[],[2],[3],[4,2],[4,3],[4,3,2],[4,3,3],[4,3,3,1],[4,3,3,2],[4,3,3,3,1],[4,3,3,3,2],[4,3,3,3,2,1],[4,3,3,3,2,1],[4,3,3,3,2,1,1],[4,3,3,3,2,1,1],[4,3,3,3,2,1,1,1],[4,3,3,3,2,1,1,1],[4,3,3,3,2,1,1,1,1],[4,3,3,3,3,1,1,1,1],[4,3,3,3,3,2,1,1,1],[4,3,3,3,3,2,2,1,1]];
const THIRD_SLOTS:Record<number,number[]>={3:[2],4:[3],5:[3],6:[3],7:[4,2],8:[4,2],9:[4,2],10:[4,3],11:[4,3],12:[4,3],13:[4,3,2],14:[4,3,2],15:[4,3,2],16:[4,3,3],17:[4,3,3],18:[4,3,3],19:[4,3,3,1],20:[4,3,3,1]};
const thirdCaster=(c:ClassLevel)=>c.level>=3&&((c.classId==='fighter'&&c.subclassId==='eldritch-knight')||(c.classId==='rogue'&&c.subclassId==='arcane-trickster'));
function checkClasses(classes:readonly ClassLevel[]){
 if(!classes.length||classes.length>12)throw new RangeError('One to twelve distinct classes required');
 if(new Set(classes.map(c=>c.classId)).size!==classes.length)throw new RangeError('Duplicate class');
 let total=0;for(const c of classes){const def=classDefinition(c.classId);total+=int(c.level,1,20,'Class level');if(c.subclassId&&(c.level<3||!def.subclasses.some(s=>s.id===c.subclassId)))throw new RangeError('Subclass requires class level 3 and its own class');}
 int(total,1,20,'Total level');
}
export function spellSlotsFor(classes:readonly ClassLevel[]):SlotState{
 checkClasses(classes);
 const casters=classes.filter(c=>['full','half'].includes(classDefinition(c.classId).casterType)||thirdCaster(c));
 const total=(kind:'full'|'half'|'third')=>casters.reduce((sum,c)=>sum+((thirdCaster(c)?'third':classDefinition(c.classId).casterType)===kind?c.level:0),0)
 const combined=computeMulticlass2024({fullCasterLevels:total('full'),halfCasterLevels:total('half'),thirdCasterLevels:total('third'),extraAttackSources:0})
 // A single spellcasting class keeps its own table, including L1 Paladin and Ranger.
 const casterLevel=combined.effectiveCasterLevel
 const standard=Array<number>(9).fill(0)
 const row=casters.length>1?combined.spellSlots:casters.length===1&&thirdCaster(casters[0])?THIRD_SLOTS[casters[0].level]:FULL_SLOTS[casterLevel]
 ;(row??[]).forEach((count,i)=>standard[i]=count)
 const warlock=levelOf(classes,'warlock'),max=warlock===0?0:warlock===1?1:warlock<11?2:warlock<17?3:4;
 return {casterLevel,standard,standardMax:[...standard],pact:{level:warlock?Math.min(5,Math.ceil(warlock/2)):0,remaining:max,max}};
}
export function classBudget(id:ClassId):BalanceBudget{const c=classDefinition(id);return {hitDie:c.hitDie,armorProf:c.armor.reduce((s,a)=>s+({light:1,medium:2,heavy:3,shield:1}[a]),0),casterTier:({martial:0,half:1,pact:2,full:3}[c.casterType]),featureBudget:1};}
/** Component equality rejects trading a larger hit die for fewer proficiencies. */
export function validateMetaClass(meta:MetaClass):true{
 const base=classDefinition(meta.baseClassId),budget=classBudget(base.id);
 if(!meta.name?.ru?.trim()||!meta.name?.en?.trim()||!meta.settingPhysicsTag?.trim()||!base.subclasses.some(s=>s.id===meta.subclassShardId))throw new RangeError('Invalid meta-class identity or subclass shard');
 for(const key of Object.keys(budget) as (keyof BalanceBudget)[])if(meta.budget?.[key]!==budget[key])throw new RangeError(`Meta-class changes reference chassis ${key}`);
 return true;
}
export function composeMetaClass(baseClassId:ClassId,subclassShardId:string,settingPhysicsTag:string,name:Name):MetaClass{const meta={baseClassId,subclassShardId,settingPhysicsTag,name:{...name},budget:classBudget(baseClassId)};validateMetaClass(meta);return meta;}
function resolveOrigin(input:OriginInput|undefined,id:ClassId):Origin{
 const backgroundId=input?.backgroundId??(id==='wizard'?'sage':['barbarian','fighter','paladin'].includes(id)?'farmer':'wayfarer');
 const b=backgroundDefinition(backgroundId);
 const speciesId=input?.speciesId??'human';speciesDefinition(speciesId);
 const chosen=input?.bonuses??{[b.abilities.includes(classDefinition(id).key)?classDefinition(id).key:b.abilities[0]]:2,[b.abilities.find(a=>a!==(b.abilities.includes(classDefinition(id).key)?classDefinition(id).key:b.abilities[0]))!]:1};
 const entries=Object.entries(chosen);if(entries.some(([a,v])=>!b.abilities.includes(a as Ability)||!Number.isInteger(v)||v!<1||v!>2)||entries.reduce((s,[,v])=>s+v!,0)!==3||![2,3].includes(entries.length))throw new RangeError('Background boosts must be +2/+1 or +1/+1/+1 in its three abilities');
 let magicInitiate:MagicInitiateChoice|null=null;
 if(b.featId==='magic-initiate'||input?.humanFeatId==='magic-initiate'){
  magicInitiate=input?.magicInitiate??(b.magicInitiateList==='cleric'?{list:'cleric',ability:'wis',cantrips:['light','sacred-flame'],spell:'cure-wounds'}:b.magicInitiateList==='druid'?{list:'druid',ability:'wis',cantrips:['druidcraft','guidance'],spell:'cure-wounds'}:{list:'wizard',ability:'int',cantrips:['mage-hand','minor-illusion'],spell:'shield'});
  if(b.magicInitiateList&&magicInitiate.list!==b.magicInitiateList)throw new RangeError('Background fixes the Magic Initiate spell list');
  if(!['cleric','druid','wizard'].includes(magicInitiate.list)||!['int','wis','cha'].includes(magicInitiate.ability)||magicInitiate.cantrips.length!==2||new Set(magicInitiate.cantrips).size!==2||[...magicInitiate.cantrips,magicInitiate.spell].some(s=>typeof s!=='string'||!s.trim()||s.length>100))throw new RangeError('Magic Initiate needs a spell list, ability, two distinct cantrips and a level-one spell identity');
 }else if(input?.magicInitiate)throw new RangeError('Origin does not grant Magic Initiate');
 if(input?.humanFeatId&&(speciesId!=='human'||!ORIGIN_FEATS.some(f=>f.id===input.humanFeatId)||input.humanFeatId===b.featId&&!['skilled','magic-initiate'].includes(input.humanFeatId)))throw new RangeError('Human bonus origin feat must be a distinct origin feat');
 if(input?.speciesSkill&&(b.skills.includes(input.speciesSkill)||!Object.hasOwn(CANONICAL_SKILLS,input.speciesSkill)||!['human','elf'].includes(speciesId)||speciesId==='elf'&&!['insight','perception','survival'].includes(input.speciesSkill)))throw new RangeError('Invalid species skill proficiency');
 const skilledSkills=[...(input?.skilledSkills??[])],skilledTools=[...(input?.skilledTools??[])];
 if(skilledSkills.length+skilledTools.length>3*((b.featId==='skilled'?1:0)+(input?.humanFeatId==='skilled'?1:0))||new Set([...skilledSkills,...skilledTools]).size!==skilledSkills.length+skilledTools.length||skilledSkills.some(skill=>!Object.hasOwn(CANONICAL_SKILLS,skill)||b.skills.includes(skill)||skill===input?.speciesSkill)||skilledTools.some(tool=>!ORIGIN_TOOL_IDS.includes(tool)||tool===b.tool))throw new RangeError('Skilled grants three distinct new skills or tools');
 let humanMagicInitiate=input?.humanMagicInitiate;
 if(input?.humanFeatId==='magic-initiate'&&b.featId==='magic-initiate'){
  humanMagicInitiate??=b.magicInitiateList==='wizard'?{list:'cleric',ability:'wis',cantrips:['light','sacred-flame'],spell:'cure-wounds'}:{list:'wizard',ability:'int',cantrips:['mage-hand','minor-illusion'],spell:'shield'};
  if(humanMagicInitiate.list===magicInitiate?.list||!['cleric','druid','wizard'].includes(humanMagicInitiate.list)||!['int','wis','cha'].includes(humanMagicInitiate.ability)||humanMagicInitiate.cantrips.length!==2||new Set(humanMagicInitiate.cantrips).size!==2||[...humanMagicInitiate.cantrips,humanMagicInitiate.spell].some(id=>!id.trim()||id.length>100))throw new RangeError('Repeated Magic Initiate requires a different spell list and valid spell choices');
 }else if(humanMagicInitiate)throw new RangeError('Extra Magic Initiate choices require the repeated feat');
 return {speciesId,backgroundId,bonuses:{...chosen},featId:b.featId,magicInitiate:magicInitiate?{...magicInitiate,cantrips:[...magicInitiate.cantrips]}:null,...(input?.humanFeatId?{humanFeatId:input.humanFeatId}:{}),...(humanMagicInitiate?{humanMagicInitiate:structuredClone(humanMagicInitiate)}:{}),...(input?.speciesSkill?{speciesSkill:input.speciesSkill}:{}),...(skilledSkills.length?{skilledSkills}:{}),...(skilledTools.length?{skilledTools}:{})};
}
function meetsMulticlass(id:ClassId,a:AbilityScores){return id==='fighter'?a.str>=13||a.dex>=13:classDefinition(id).primaryAbilities.every(key=>a[key]>=13);}
function featLevels(id:ClassId){return unique([4,8,12,16,19,...(id==='fighter'?[6,14]:id==='rogue'?[10]:[])]).sort((a,b)=>a-b);}
/** Defaults are a legal Standard Array, background origin feat, and no invented subclass. */
export function buildCharacter(input:CharacterInput):ClassCharacter{
 const equipment=structuredClone(input.equipment??startingEquipment(input.classId));validateEquipment(equipment);
 const main=classDefinition(input.classId),classes=(input.classes??[{classId:input.classId,level:input.level??1,subclassId:input.subclassId??null}]).map(c=>({...c,subclassId:c.subclassId??null}));
 checkClasses(classes);if(classes[0].classId!==input.classId)throw new RangeError('Starting class must be first');
 const totalLevel=classes.reduce((s,c)=>s+c.level,0);if(input.classes&&input.level!==undefined&&input.level!==totalLevel)throw new RangeError('Level must equal class-level sum');
 const origin=resolveOrigin(input.origin,input.classId),baseAbilities={...(input.abilities??main.defaultStats)},abilities={...baseAbilities};
 for(const a of ABILITIES){int(baseAbilities[a],1,20,'Base ability');abilities[a]=Math.min(20,baseAbilities[a]+(origin.bonuses[a]??0));}
 const available=classes.flatMap(c=>featLevels(c.classId).filter(l=>l<=c.level).map(level=>({classId:c.classId,level,kind:level===19?'epic-boon' as const:'ability-score-improvement' as const})));
 const featSelections=(input.featSelections??[]).map(choice=>({...choice,abilityBonuses:{...choice.abilityBonuses}}));
 const seen=new Set<string>();for(const choice of featSelections){
  const identity=`${choice.classId}:${choice.level}`,entries=Object.entries(choice.abilityBonuses);
  if(seen.has(identity)||!available.some(f=>f.classId===choice.classId&&f.level===choice.level&&f.kind==='ability-score-improvement')||!entries.length||entries.reduce((s,[,v])=>s+v!,0)!==2||entries.some(([a,v])=>!ABILITIES.includes(a as Ability)||!Number.isInteger(v)||v!<1||v!>2))throw new RangeError('Invalid or duplicate ability-score improvement');
  for(const [a,v]of entries){const ability=a as Ability;if(abilities[ability]+v!>20)throw new RangeError('Ability-score improvement exceeds 20');abilities[ability]+=v!;}seen.add(identity);
 }
 if(classes.length>1&&classes.some(c=>!meetsMulticlass(c.classId,abilities)))throw new RangeError('Multiclass requires primary ability 13 for every class');
 const pb=proficiency(totalLevel),feats:FeatId[]=[origin.featId,...(origin.humanFeatId?[origin.humanFeatId]:[])],con=modifier(abilities.con),slots=spellSlotsFor(classes),resources:Record<string,Resource>={};
 const add=(id:string,max:number,recovery:Resource['recovery']='long',shortRecovery?:number)=>{resources[id]={remaining:max,max,recovery,...(shortRecovery===undefined?{}:{shortRecovery})};};
 const barb=levelOf(classes,'barbarian'),bard=levelOf(classes,'bard'),cleric=levelOf(classes,'cleric'),druid=levelOf(classes,'druid'),fighter=levelOf(classes,'fighter'),monk=levelOf(classes,'monk'),paladin=levelOf(classes,'paladin'),ranger=levelOf(classes,'ranger'),rogue=levelOf(classes,'rogue'),sorc=levelOf(classes,'sorcerer'),wizard=levelOf(classes,'wizard');
 if(barb)add('rage',barb>=17?6:barb>=12?5:barb>=6?4:barb>=3?3:2,'long',1);
 if(bard)add('bardic-inspiration',Math.max(1,modifier(abilities.cha)),bard>=5?'short':'long');
 if(cleric>=2)add('cleric-channel-divinity',cleric>=18?4:cleric>=6?3:2,'long',1);
 if(druid>=2)add('wild-shape',druid>=17?4:druid>=6?3:2,'long',1);
 if(fighter){add('second-wind',fighter>=10?4:fighter>=4?3:2,'long',1);if(fighter>=2)add('action-surge',fighter>=17?2:1,'short');if(fighter>=9)add('indomitable',fighter>=17?3:fighter>=13?2:1);}
 if(monk>=2)add('focus',monk,'short');
 if(paladin){add('lay-on-hands',5*paladin);if(paladin>=2)add('divine-smite-free',1);if(paladin>=3)add('paladin-channel-divinity',paladin>=11?3:2,'long',1);}
 if(ranger)add('hunters-mark-free',ranger>=17?6:ranger>=13?5:ranger>=9?4:ranger>=5?3:2);
 if(sorc){add('innate-sorcery',2);if(sorc>=2)add('sorcery-points',sorc);}
 if(wizard)add('arcane-recovery',1);
 if(feats.includes('lucky'))add('luck',pb);if(feats.includes('magic-initiate'))add('magic-initiate-free',1);if(origin.humanMagicInitiate)add(`magic-initiate-free:${origin.humanMagicInitiate.list}`,1);
 // PHB 2024 secondary-class training grants no equipment and no heavy armor.
 const secondaryArmor:Record<ClassId,Armor[]>={barbarian:['shield'],bard:['light'],cleric:['light','medium','shield'],druid:['light','shield'],fighter:['light','medium','shield'],monk:[],paladin:['light','medium','shield'],ranger:['light','medium','shield'],rogue:['light'],sorcerer:[],warlock:['light'],wizard:[]};
 const armor=unique(classes.flatMap((c,i)=>i===0?classDefinition(c.classId).armor:secondaryArmor[c.classId]));
 const acOptions=[{id:'unarmored',value:10+modifier(abilities.dex),allowsShield:true}];
 // Multiclass Unarmored Defense is acquired only once; formulas are alternatives, never additive.
 const defenseClass=classes.find(c=>c.classId==='barbarian'||c.classId==='monk')?.classId;
 if(defenseClass==='barbarian')acOptions.push({id:'barbarian-unarmored-defense',value:10+modifier(abilities.dex)+modifier(abilities.con),allowsShield:true});
 if(defenseClass==='monk')acOptions.push({id:'monk-unarmored-defense',value:10+modifier(abilities.dex)+modifier(abilities.wis),allowsShield:false});
 const features=classes.flatMap(c=>{const def=classDefinition(c.classId),features=def.features.filter(f=>f.level<=c.level).map(f=>({...f,name:{...f.name}}));const selected=def.subclasses.find(s=>s.id===c.subclassId);if(selected)features.push({id:`subclass:${c.classId}:${selected.id}`,name:{...selected.name},level:3});return features;});
 const hitPointChoices=input.hitPointChoices?.map(choice=>({...choice}));
 const hpChoices=new Map<string,HitPointChoice>();
 for(const choice of hitPointChoices??[]){
  const c=classes.find(c=>c.classId===choice.classId),key=`${choice.classId}:${choice.level}`;
  if(!c||!Number.isInteger(choice.level)||choice.level<1||choice.level>c.level||choice.classId===main.id&&choice.level===1||hpChoices.has(key)||!['pending','fixed','roll'].includes(choice.method))throw new RangeError('Invalid or duplicate Hit Point choice');
  if(choice.method==='roll')int(choice.face,1,classDefinition(choice.classId).hitDie,'Hit Point Die result');
  else if(choice.face!==undefined)throw new RangeError('Only a rolled Hit Point choice can have a face');
  const snapshot=(choice as {constitutionModifier?:number}).constitutionModifier;
  if(snapshot!==undefined){if(choice.method==='pending')throw new RangeError('Pending Hit Points cannot have a Constitution snapshot');int(snapshot,-5,5,'Hit Point Constitution modifier');}
  hpChoices.set(key,choice);
 }
 let maxHp=0;const hitDice:Record<string,number>={};
 for(const [i,c]of classes.entries()){
  const die=classDefinition(c.classId).hitDie;hitDice[`d${die}`]=(hitDice[`d${die}`]??0)+c.level;
  for(let level=1;level<=c.level;level++){
   const choice=hpChoices.get(`${c.classId}:${level}`);
   if(i===0&&level===1)maxHp+=Math.max(1,die+con);
   else if(choice?.method!=='pending'){
    const base=choice?.method==='roll'?choice.face:die/2+1,atSelection=choice?.constitutionModifier??con;
    maxHp+=Math.max(1,base+atSelection)+con-atSelection;
   }
  }
 }
 if(feats.includes('tough'))maxHp+=totalLevel*2;
 const speciesMechanics=originMechanics(origin.speciesId);maxHp+=totalLevel*speciesMechanics.dwarfHpPerLevel;
 if(input.metaClass){validateMetaClass(input.metaClass);if(input.metaClass.baseClassId!==input.classId)throw new RangeError('Meta-class base must match starting chassis');const selected=classes[0].subclassId;if(selected&&selected!==input.metaClass.subclassShardId)throw new RangeError('Meta-class shard differs from selected subclass');}
 return {schemaVersion:1,equipment,classId:main.id,level:totalLevel,totalLevel,classes,baseAbilities,abilities,origin,feats,featSelections,...(hitPointChoices?{hitPointChoices}:{}),skillProficiencies:unique([...backgroundDefinition(origin.backgroundId).skills,...(origin.speciesSkill?[origin.speciesSkill]:[]),...(origin.skilledSkills??[])]),toolProficiencies:unique([...(backgroundDefinition(origin.backgroundId).tool.endsWith('-choice')?[]:[backgroundDefinition(origin.backgroundId).tool]),...(origin.skilledTools??[])]),originMechanics:speciesMechanics,proficiencyBonus:pb,maxHp,hitDice,savingThrows:[...main.savingThrows],armorProficiencies:armor,armorClassOptions:acOptions,features,pendingSubclass:classes.filter(c=>c.level>=3&&!c.subclassId).map(c=>c.classId),pendingFeats:available.filter(f=>!seen.has(`${f.classId}:${f.level}`)),
  spellcasting:classes.flatMap(c=>{const def=classDefinition(c.classId),ability=thirdCaster(c)?'int':def.spellAbility;if(!ability)return [];const own=spellSlotsFor([c]);return [{classId:c.classId,ability,saveDC:8+pb+modifier(abilities[ability]),attackBonus:pb+modifier(abilities[ability]),maxSpellLevel:Math.max(own.standardMax.findLastIndex(n=>n>0)+1,own.pact.level)}];}),slots,resources,slotUsedThisTurn:false,conditions:[],exhaustion:0,active:{rage:false,innateSorcery:false},metaClass:input.metaClass?structuredClone(input.metaClass):null,
  mechanics:{attacksPerAction:fighter>=20?4:fighter>=11?3:classes.some(c=>['barbarian','fighter','monk','paladin','ranger'].includes(c.classId)&&c.level>=5)?2:1,sneakAttackDice:rogue?Math.ceil(rogue/2):0,martialArtsDie:monk?(monk>=17?12:monk>=11?10:monk>=5?8:6):0,bardicInspirationDie:bard?(bard>=15?12:bard>=10?10:bard>=5?8:6):0,rageDamage:barb?(barb>=16?4:barb>=9?3:2):0,auraProtectionBonus:paladin>=6?Math.max(1,modifier(abilities.cha)):0,initiativeBonus:modifier(abilities.dex)+(feats.includes('alert')?pb:0),weaponMasteries:classes.reduce((total,c)=>total+masteryCapacity(c.classId,c.level),0),wildShapeTempHp:druid>=2?druid:0}};
}
function rebuild(state:ClassCharacter,classes=state.classes,featSelections=state.featSelections):ClassCharacter{
 const next=buildCharacter({equipment:characterEquipment(state),classId:state.classId,classes,abilities:state.baseAbilities,origin:state.origin,featSelections,hitPointChoices:state.hitPointChoices,...(state.metaClass?{metaClass:state.metaClass}:{})});
 next.conditions=[...state.conditions];next.exhaustion=state.exhaustion;next.active={...state.active};next.slotUsedThisTurn=state.slotUsedThisTurn;
 next.slots.standard=next.slots.standardMax.map((max,i)=>Math.max(0,max-(state.slots.standardMax[i]-state.slots.standard[i])));
 next.slots.pact.remaining=Math.max(0,next.slots.pact.max-(state.slots.pact.max-state.slots.pact.remaining));
 for(const [id,r]of Object.entries(next.resources)){const prior=state.resources[id];if(prior)r.remaining=Math.max(0,r.max-(prior.max-prior.remaining));}
 return next;
}
export function chooseSubclass(state:ClassCharacter,classId:ClassId,subclassId:string):ClassCharacter{
 const c=state.classes.find(c=>c.classId===classId);if(!c||c.level<3)throw new RangeError('Subclass requires class level 3');if(c.subclassId)throw new RangeError('Subclass already chosen');
 return rebuild(state,state.classes.map(c=>c.classId===classId?{...c,subclassId}:c));
}
export function addClassLevel(state:ClassCharacter,classId:ClassId,subclassId?:string,hitPoints:'fixed'|'pending'='fixed'):ClassCharacter{
 classDefinition(classId);const classes=state.classes.map(c=>({...c})),existing=classes.find(c=>c.classId===classId);
 if(existing){existing.level++;if(subclassId){if(existing.subclassId&&existing.subclassId!==subclassId)throw new RangeError('Subclass cannot change');existing.subclassId=subclassId;}}else classes.push({classId,level:1,subclassId:subclassId??null});
 const next=hitPoints==='pending'?{...state,hitPointChoices:[...(state.hitPointChoices??[]),{classId,level:classes.find(c=>c.classId===classId)!.level,method:'pending' as const}]}:state;
 return rebuild(next,classes);
}
/** Settle one earned class level once. Randomness is supplied by the server boundary. */
export function chooseLevelHitPoints(state:ClassCharacter,classId:ClassId,level:number,method:'fixed'|'roll',face?:number):ClassCharacter{
 const choice=state.hitPointChoices?.find(c=>c.classId===classId&&c.level===level);
 if(choice?.method!=='pending')throw new RangeError('Hit Point choice is not pending');
 if(method!=='fixed'&&method!=='roll')throw new RangeError('Unknown Hit Point choice');
 if(method==='fixed'&&face!==undefined)throw new RangeError('Fixed Hit Points cannot have a die result');
 const selected:HitPointChoice=method==='roll'?{classId,level,method,face:int(face!,1,classDefinition(classId).hitDie,'Hit Point Die result'),constitutionModifier:modifier(state.abilities.con)}:{classId,level,method,constitutionModifier:modifier(state.abilities.con)};
 return rebuild({...state,hitPointChoices:state.hitPointChoices!.map(c=>c===choice?selected:c)});
}
export function chooseAbilityScoreImprovement(state:ClassCharacter,classId:ClassId,level:number,abilityBonuses:Partial<AbilityScores>):ClassCharacter{return rebuild(state,state.classes,[...state.featSelections,{classId,level,abilityBonuses}]);}
export function beginCharacterTurn(state:ClassCharacter):ClassCharacter{return {...structuredClone(state),slotUsedThisTurn:false};}
/** Both pools share the one-spell-slot-per-turn admission rule, including reactions. */
export function spendCharacterSlot(state:ClassCharacter,slotLevel:number,pool:'standard'|'pact'='standard'):ClassCharacter{
 int(slotLevel,1,9,'Slot level');if(!['standard','pact'].includes(pool))throw new RangeError('Unknown spell-slot pool');
 if(state.slotUsedThisTurn||!conditionEffects(state.conditions,state.exhaustion).canAct||state.active.rage)throw new RangeError('Cannot spend a spell slot now');
 const next=structuredClone(state);if(pool==='pact'){if(next.slots.pact.level!==slotLevel||next.slots.pact.remaining<1)throw new RangeError('No pact slot at requested level');next.slots.pact.remaining--;}else{if(next.slots.standard[slotLevel-1]<1)throw new RangeError('No spell slot at requested level');next.slots.standard[slotLevel-1]--;}
 next.slotUsedThisTurn=true;return next;
}
export function spendClassResource(state:ClassCharacter,id:string,amount=1):ClassCharacter{
 int(amount,1,100,'Resource amount');const r=Object.hasOwn(state.resources,id)?state.resources[id]:undefined;if(!r||r.remaining<amount||!conditionEffects(state.conditions,state.exhaustion).canAct)throw new RangeError('Class resource unavailable');
 const next=structuredClone(state);next.resources[id].remaining-=amount;return next;
}
export function activateClassFeature(state:ClassCharacter,id:'rage'|'innate-sorcery'):ClassCharacter{const next=spendClassResource(state,id);if(id==='rage')next.active.rage=true;else if(id==='innate-sorcery')next.active.innateSorcery=true;else throw new RangeError('Unknown active class feature');return next;}
export function restCharacter(state:ClassCharacter,kind:'short'|'long'):ClassCharacter{
 if(kind!=='short'&&kind!=='long')throw new RangeError('Unknown rest');const next=structuredClone(state);
 for(const r of Object.values(next.resources)){if(kind==='long'||r.recovery==='short')r.remaining=r.max;else if(r.shortRecovery)r.remaining=Math.min(r.max,r.remaining+r.shortRecovery);}
 next.slots.pact.remaining=next.slots.pact.max;if(kind==='long'){next.slots.standard=[...next.slots.standardMax];next.exhaustion=Math.max(0,next.exhaustion-1);}next.active={rage:false,innateSorcery:false};next.slotUsedThisTurn=false;return next;
}
export const CONDITION_CATALOG=CONDITIONS.map((id,i)=>({id,name:n(['Ослеплён','Очарован','Оглохший','Истощение','Испуган','Схвачен','Недееспособен','Невидим','Парализован','Окаменевший','Отравлен','Сбит с ног','Опутан','Ошеломлён','Без сознания'][i],id)}));

/** Rebuild from base scores so selecting an origin never stacks ASI or restores spent resources. */
export function chooseOriginOptions(state:ClassCharacter,choices:Partial<Pick<OriginInput,'humanFeatId'|'humanMagicInitiate'|'speciesSkill'|'skilledSkills'|'skilledTools'>>):ClassCharacter{
 if(choices.humanFeatId&&state.origin.humanFeatId||choices.speciesSkill&&state.origin.speciesSkill)throw new RangeError('Origin choice already selected');
 return rebuild({...state,origin:{...state.origin,...structuredClone(choices)}});
}
