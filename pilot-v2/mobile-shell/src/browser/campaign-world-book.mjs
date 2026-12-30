import {martialWords} from './campaign-martial-words.mjs';
import {classGuide} from './campaign-class-guide.mjs';
import {recklessWords} from './campaign-reckless-words.mjs';
import {rageWords} from './campaign-rage-words.mjs';
import {classes, skills, words} from './campaign-words.mjs';
import {compareClass} from './campaign-class-comparison.mjs';
import {speciesKeys, speciesWords, speciesImpact} from './campaign-species.mjs';
import {backgroundSkills} from './campaign-skill-contract.mjs';

// Original short explanations: SRD 5.2.1 Skills table, spell entries and the
// executable CampaignCasting, CampaignBattleCure, Bardic, Hands and Sneak owners.
const explanations = {
  MARTIAL_ARTS:['RU','EN'].map(locale=>classGuide('MONK',locale).play+' '+martialWords[locale].martialHelp),
  FLURRY_OF_BLOWS:['RU','EN'].map(locale=>['martialFLURRYCost','martialFirstHelp','martialFlurryHelp'].map(key=>martialWords[locale][key]).join(' ')),
  RECKLESS_ATTACK:['RU','EN'].map(locale=>recklessWords[locale].recklessLevel+' '+recklessWords[locale].recklessHelp),
  RAGE:['RU','EN'].map(locale=>['RAGECost','rageEffects','rageLimits','rageMaintain','rageRecovery'].map(key=>rageWords[locale][key]).join(' ')),
  ATHLETICS:['Карабкаться, плыть и преодолевать препятствия силой.','Climb, swim and overcome physical obstacles with strength.'],
  ACROBATICS:['Сохранять равновесие и выполнять ловкие движения.','Keep your balance and perform agile movements.'],
  SLEIGHT_OF_HAND:['Незаметно действовать руками, прятать или подбирать небольшой предмет.','Use subtle hand movements to conceal or take a small object.'],
  STEALTH:['Скрывать себя и двигаться незаметно.','Conceal yourself and move without being noticed.'],
  ARCANA:['Вспоминать знания о магии, заклинаниях и иных планах.','Recall knowledge of magic, spells and other planes.'],
  HISTORY:['Вспоминать события прошлого, народы и традиции.','Recall past events, peoples and traditions.'],
  INVESTIGATION:['Разбирать улики и делать выводы о том, как что-то устроено.','Examine clues and deduce how something works.'],
  NATURE:['Вспоминать знания о растениях, животных, погоде и природных явлениях.','Recall knowledge of plants, animals, weather and natural phenomena.'],
  RELIGION:['Вспоминать знания о верованиях, обрядах и священных символах.','Recall knowledge of beliefs, rituals and sacred symbols.'],
  ANIMAL_HANDLING:['Успокаивать животных и понимать их поведение.','Calm animals and understand their behavior.'],
  INSIGHT:['Замечать намерения и настроение по поведению собеседника. Не читает мысли.','Judge intentions and mood from someone’s behavior. It does not read minds.'],
  MEDICINE:['Оценивать раны и болезнь, оказывать помощь. Само владение навыком не восстанавливает хиты.','Assess wounds and illness and give aid. Skill proficiency alone does not restore Hit Points.'],
  PERCEPTION:['Замечать звуки, следы присутствия и другие легко упускаемые детали.','Notice sounds, signs of a presence and easily missed details.'],
  SURVIVAL:['Идти по следам, ориентироваться и выживать в дикой местности.','Track, navigate and survive in the wilderness.'],
  DECEPTION:['Вводить в заблуждение словами и поведением.','Mislead through words and behavior.'],
  INTIMIDATION:['Влиять угрозой или устрашающим поведением.','Influence through threats or intimidating behavior.'],
  PERFORMANCE:['Развлекать публику музыкой, рассказом или другим выступлением.','Entertain through music, storytelling or another performance.'],
  PERSUASION:['Договариваться и убеждать доброжелательной речью. Не управляет чужим выбором.','Negotiate and persuade through friendly speech. It does not control someone’s choices.'],
  'spell:hellish-rebuke':['Подготовленное заклинание колдуна: реакция после урона от видимого существа в пределах 60 футов. Это существо делает спасбросок Ловкости: 2к10 урона огнём при провале, половина при успехе. Требует речи, свободной руки и ячейки договора 1-го круга; отказ сохраняет реакцию и ячейку. Полученный урон не отменяет. На уровнях 1 и 2 доступна 1 или 2 ячейки соответственно; короткий и долгий отдых возвращают их. За один ход можно потратить только одну ячейку заклинания.','A prepared Warlock spell: a Reaction after a visible creature within 60 feet damages you. That creature makes a Dexterity save, taking 2d10 Fire damage on a failure or half on a success. Requires speech, a free hand and a level-1 Pact Magic slot; declining preserves the Reaction and slot. Does not undo damage taken. Levels 1 and 2 provide 1 or 2 slots respectively; Short and Long Rests restore them. Only one spell slot may be spent on a turn.'],
  'spell:cure-wounds':['Восстанавливает хиты выбранному существу касанием. Требует действия, подготовленного заклинания, свободной руки и ячейки.','Restores Hit Points to a chosen creature by touch. Requires an action, preparation, a free hand and a spell slot.'],
  'spell:healing-word':['Восстанавливает хиты выбранной видимой цели на расстоянии. Требует бонусного действия и ячейки.','Restores Hit Points to a chosen visible target at range. Requires a Bonus Action and a spell slot.'],
  'spell:magic-missile':['Создаёт магические стрелы с силовым уроном без броска атаки. Выберите распределение стрел и ячейку перед сотворением.','Creates darts of Force damage without an attack roll. Choose the dart allocation and spell slot before casting.'],
  'spell:ray-of-frost':['Заговор: дальняя атака заклинанием до 60 футов. При попадании урон холодом и −10 футов к Скорости цели до начала следующего хода заклинателя. Требует действия, речи и свободной руки; ячейка не нужна.','Cantrip: a ranged spell attack within 60 feet. A hit deals Cold damage and reduces the target’s Speed by 10 feet until the start of the caster’s next turn. Requires an action, speech and a free hand; no spell slot.'],
  'spell:shocking-grasp':['Заговор: рукопашная атака заклинанием касанием до 5 футов. При попадании урон электричеством; цель не может совершать провоцированные атаки до начала своего следующего хода. Другие реакции доступны; металлический доспех не даёт преимущества. Требует действия, речи и свободной руки; ячейка не нужна.','Cantrip: a melee spell attack with a range of Touch, within 5 feet. A hit deals Lightning damage and prevents the target’s Opportunity Attacks until the start of its next turn. Other Reactions remain available; metal armor grants no Advantage. Requires an action, speech and a free hand; no spell slot.'],
  'spell:fire-bolt':['Заговор: дальняя атака заклинанием, при попадании наносит урон огнём. Ячейка не нужна.','Cantrip: a ranged spell attack that deals Fire damage on a hit. No spell slot is needed.'],
  'spell:eldritch-blast':['Заговор: дальняя атака заклинанием, при попадании наносит силовой урон. Ячейка не нужна.','Cantrip: a ranged spell attack that deals Force damage on a hit. No spell slot is needed.'],
  'spell:poison-spray':['Заговор: дальняя атака заклинанием, при попадании наносит урон ядом. Ячейка не нужна.','Cantrip: a ranged spell attack that deals Poison damage on a hit. No spell slot is needed.'],
  'spell:sacred-flame':['Заговор: цель совершает спасбросок Ловкости; при провале получает лучистый урон. Ячейка не нужна.','Cantrip: the target makes a Dexterity save and takes Radiant damage on a failure. No spell slot is needed.'],
  SECOND_WIND:['Восстанавливает собственные хиты воина. Расходует бонусное действие и применение умения.','Restores the Fighter’s own Hit Points. Spends a Bonus Action and a use of the feature.'],
  SNEAK_ATTACK:['Дополнительный урон плута при подходящем оружии и выполнении условий атаки. Одна лишь скрытность его не гарантирует.','Extra Rogue damage with an eligible weapon when attack conditions are met. Stealth alone does not guarantee it.'],
  BARDIC_INSPIRATION:['Даёт другому герою кость вдохновения для подходящей неудачной проверки. Расходует бонусное действие и применение; себя вдохновить нельзя.','Gives another hero an inspiration die for an eligible failed D20 Test. Spends a Bonus Action and a use; you cannot inspire yourself.'],
  LAY_ON_HANDS:['Лечит выбранное существо касанием за бонусное действие. Вы сами выбираете расход из оставшегося запаса лечения.','Heals a chosen creature by touch using a Bonus Action. Choose how much of the remaining healing pool to spend.'],
};
const text = {
 RU:{title:'Книга мира',intro:'Найдите знакомое имя или узнайте местное. Образ и проявление описывают мир; доступность действий и их результат определяют правила и лист героя.',search:'Поиск по имени мира или D&D',empty:'Ничего не найдено. Попробуйте другое имя или категорию.',all:'Всё',classes:'Классы',skills:'Навыки',spells:'Заклинания',features:'Умения',backgrounds:'Предыстории',weapons:'Оружие',armor:'Защита',species:'Виды',origins:'Происхождения',effect:'Что делает',appearance:'Как проявляется в мире',canonical:'По правилам D&D',strong:'Сильная сторона',weak:'Ограничения сейчас',hook:'Образ в мире',inspiration:'Источник образа',worldNames:'Названия мира',rulesNames:'Названия D&D',training:'Обучение',originBoundary:'История происхождения не назначает вид или класс и не гарантирует успех проверки.',skillBoundary:'Владение добавляет бонус мастерства к подходящей проверке; действие и необходимость броска зависят от ситуации.',backgroundBoundary:'Предыстория определяет доступное обучение и варианты повышения характеристик. Не выдаёт автоматический успех.',matches:'Найдено',speciesBoundary:speciesWords.RU.boundary},
 EN:{title:'World book',intro:'Find a familiar name or discover its local counterpart. Imagery and appearances describe the world; rules and your hero’s sheet determine legal actions and their results.',search:'Search world or D&D name',empty:'No matches. Try another name or category.',all:'All',classes:'Classes',skills:'Skills',spells:'Spells',features:'Features',backgrounds:'Backgrounds',weapons:'Weapons',armor:'Defense',species:'Species',origins:'Origins',effect:'What it does',appearance:'How it appears in the world',canonical:'D&D rules name',strong:'Strength',weak:'Current limits',hook:'In this world',inspiration:'Inspiration source',worldNames:'World names',rulesNames:'D&D names',training:'Training',originBoundary:'An origin story does not assign species or class and does not guarantee a successful check.',skillBoundary:'Proficiency adds the Proficiency Bonus to an eligible check; the action and need for a roll depend on the situation.',backgroundBoundary:'A background determines available training and ability increase choices. It does not grant automatic success.',matches:'Found',speciesBoundary:speciesWords.EN.boundary},
};
export const bookCategories=['classes','skills','spells','features','backgrounds','weapons','armor','species','origins'];
const nonempty=value=>typeof value==='string'&&value.trim().length>0;
const list=value=>Array.isArray(value)?value:[];
const normalize=value=>String(value).normalize('NFKC').toLocaleLowerCase().replaceAll('ё','е').trim();
function category(key){
 if(key.startsWith('class'))return 'classes';
 if(skills.includes(key))return 'skills';
 if(key.startsWith('spell:'))return 'spells';
 if(Object.hasOwn(backgroundSkills,key))return 'backgrounds';
 if(key.startsWith('weapon:'))return 'weapons';
 if(key==='shield'||/^(BREASTPLATE|CHAIN_MAIL|CHAIN_SHIRT|HALF_PLATE|HIDE|LEATHER|PADDED|PLATE|RING_MAIL|SCALE_MAIL|SPLINT|STUDDED_LEATHER)$/.test(key))return 'armor';
 return 'features';
}

/** Read-only projection. A mismatched world locale contributes no world text. */
export function buildWorldBookEntries(terms,locale,base){
 const ru=locale==='RU',t=text[locale];
 if(!t)throw Error('UNKNOWN_LOCALE');
 const world=terms?.locale===locale?terms:null;
 const entries=Object.entries(base).filter(([,label])=>nonempty(label)).map(([key,canonical])=>{
  const group=category(key),basis=group==='classes'?key.slice(5):null;
  const comparison=basis&&classes.includes(basis)?compareClass(basis,locale):null;
  const portrait=basis?world?.portraits?.[basis]:null,lore=basis?world?.lore?.[basis]:null;
  let effect=explanations[key]?.[ru?0:1]??'';
  if(comparison)effect=comparison.style;
  if(group==='backgrounds')effect=t.training+': '+backgroundSkills[key].map(id=>words[locale][id]).join(', ')+'. '+t.backgroundBoundary;
  if(group==='weapons')effect=equipmentDescriptions[locale][key]??(ru?'Оружие для атаки. Владение, хват и выбранное мастерство проверяются по листу героя.':'A weapon for attacks. Training, grip and chosen mastery are checked against your hero’s sheet.');
  if(group==='armor')effect=equipmentDescriptions[locale][key]??(ru?'Защита влияет на Класс Доспеха. Для использования требуется подходящее обучение.':'Defense affects Armor Class. Appropriate training is required.');
  return {key,category:group,canonical,name:nonempty(world?.names?.[key])?world.names[key]:canonical,effect,
   appearance:nonempty(world?.appearances?.[key])?world.appearances[key]:'',
   hook:nonempty(portrait?.hook)?portrait.hook:nonempty(lore?.hook)?lore.hook:'',
   path:nonempty(portrait?.path)?portrait.path:'',comparison,lore,
   note:group==='skills'?t.skillBoundary:'',aliases:comparison?.aliases??[]};
 });
 for(const id of speciesKeys){
  const item=world?.species?.[id],canonical=speciesWords[locale].names[id];
  entries.push({key:'species:'+id,category:'species',canonical,name:nonempty(item?.title)?item.title:canonical,effect:speciesWords[locale].descriptions[id],hook:nonempty(item?.description)?item.description:'',appearance:'',aliases:[],note:[speciesImpact({species:id,elvenLineage:id==='ELF'?'HIGH':undefined},locale),id==='ELF'?speciesWords[locale].lineageHelp:'',t.speciesBoundary].filter(Boolean).join(' ')});
 }
 list(world?.setting?.origins).forEach((origin,i)=>{
  if(!origin||typeof origin!=='object')return;
  const title=world.setting.peoples?.[i];
  if(!nonempty(title)&&!nonempty(origin.life))return;
  const background=Object.hasOwn(backgroundSkills,origin.background)?origin.background:null;
  const trained=background?backgroundSkills[background].map(id=>words[locale][id]).join(', '):'';
  entries.push({key:'origin:'+(origin.id??i),category:'origins',name:nonempty(title)?title:origin.life,canonical:background?base[background]:'',effect:origin.life??'',hook:'',appearance:'',aliases:[],note:[trained?t.training+': '+trained+'.':'',t.originBoundary].filter(Boolean).join(' ')});
 });
 return entries;
}
export function filterWorldBook(entries,query='',group='all'){
 const q=normalize(query);
 return entries.filter(entry=>(group==='all'||entry.category===group)&&(!q||normalize([entry.name,entry.canonical,...entry.aliases].join(' ')).includes(q)));
}
function field(parent,add,label,value){if(nonempty(value)){add(parent,'strong',label,'world-book-label');add(parent,'p',value);}}
/** Native details/search controls; returns the book element, never changes terms. */
export function renderWorldBook(parent,{terms,state,add,draw,base}){
 const locale=state.locale,t=text[locale];
 if(!t)return null;
 const entries=buildWorldBookEntries(terms,locale,base);
 const box=add(parent,'details','','world-terms world-book');
 box.open=Boolean(state.worldBookOpen);
 box.ontoggle=()=>{state.worldBookOpen=box.open;};
 add(box,'summary',t.title);
 const body=add(box,'div','','world-book-body');add(body,'p',t.intro,'world-book-intro');
 const toggle=add(body,'button',state.bookNames?t.worldNames:t.rulesNames,'world-book-toggle');toggle.type='button';
 toggle.setAttribute('aria-pressed',String(Boolean(state.bookNames)));
 const searchLabel=add(body,'label',t.search,'world-book-search');
 const search=add(searchLabel,'input');search.type='search';search.placeholder=t.search;search.value=state.worldBookQuery??'';search.autocomplete='off';
 const nav=add(body,'div','','world-book-categories');nav.setAttribute('role','group');nav.setAttribute('aria-label',ruLabel(locale,'Разделы книги','Book categories'));
 const status=add(body,'p','','world-book-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const results=add(body,'div','','world-book-results');
 let group=bookCategories.includes(state.worldBookCategory)?state.worldBookCategory:'classes';
 const buttons=new Map();
 for(const id of ['all',...bookCategories]){
  const count=entries.filter(entry=>id==='all'||entry.category===id).length;if(!count)continue;
  const button=add(nav,'button',t[id]+' · '+count);button.type='button';buttons.set(id,button);
  button.onclick=()=>{group=id;state.worldBookCategory=id;render();};
 }
 function render(){
  results.textContent='';
  for(const [id,button] of buttons)button.setAttribute('aria-pressed',String(id===group));
  const found=filterWorldBook(entries,search.value,group);
  status.textContent=t.matches+': '+found.length;
  if(!found.length){add(results,'p',t.empty);return;}
  for(const entry of found){
   const card=add(results,'details','','world-book-entry');card.setAttribute('data-world-term',entry.key);
   const summary=add(card,'summary');
   add(summary,'strong',state.bookNames?entry.canonical||entry.name:entry.name);
   const secondary=state.bookNames?entry.name:entry.canonical;
   if(secondary&&secondary!==(state.bookNames?entry.canonical:entry.name))add(summary,'span',secondary,'world-book-canonical');
   add(summary,'span',entry.comparison?.style??entry.effect,'world-book-preview');
   const content=add(card,'div','','world-book-entry-body');
   if(entry.canonical)field(content,add,t.canonical,entry.canonical);
   field(content,add,t.effect,entry.effect);
   if(entry.comparison){field(content,add,t.strong,entry.comparison.strong);field(content,add,t.weak,entry.comparison.weak);}
   field(content,add,t.hook,[entry.path,entry.hook].filter(Boolean).join(' · '));
   field(content,add,t.appearance,entry.appearance);
   if(entry.note)add(content,'p',entry.note,'world-book-boundary');
   if(Number.isSafeInteger(entry.lore?.pageId)&&entry.lore.pageId>0&&nonempty(entry.lore.sourceTitle)){
    const link=add(content,'a',t.inspiration+' · '+entry.lore.sourceTitle);link.href='https://'+(locale==='RU'?'ru':'en')+'.wikipedia.org/?curid='+entry.lore.pageId;link.target='_blank';link.rel='noopener noreferrer';
   }
  }
 }
 toggle.onclick=()=>{state.bookNames=!state.bookNames;state.worldBookOpen=true;toggle.textContent=state.bookNames?t.worldNames:t.rulesNames;toggle.setAttribute('aria-pressed',String(Boolean(state.bookNames)));render();if(draw)draw();};
 search.oninput=()=>{state.worldBookQuery=search.value;group='all';state.worldBookCategory='all';render();};
 if(terms?.locale===locale&&terms.setting){
  const setting=add(body,'details','','world-book-setting');add(setting,'summary',[terms.setting.world,terms.setting.era].filter(nonempty).join(' · '));
  const principles=add(setting,'ul');for(const principle of list(terms.setting.principles).filter(nonempty))add(principles,'li',principle);
 }
 render();return box;
}
const ruLabel=(locale,ru,en)=>locale==='RU'?ru:en;

// Display-only summaries generated from data/srd-2024/seed/{weapons,armor}.json.
// The domain catalog remains the authority for legality and numerical effects.
const equipmentDescriptions = {
  "RU": {
    "weapon:dagger": "При попадании наносит колющий урон. допускает Силу или Ловкость; лёгкое; можно метать. Снаряжение и обучение выбираются отдельно.",
    "weapon:longsword": "При попадании наносит рубящий урон. возможен хват двумя руками. Снаряжение и обучение выбираются отдельно.",
    "weapon:rapier": "При попадании наносит колющий урон. допускает Силу или Ловкость. Снаряжение и обучение выбираются отдельно.",
    "weapon:greatsword": "При попадании наносит рубящий урон. тяжёлое; нужны две руки. Снаряжение и обучение выбираются отдельно.",
    "weapon:longbow": "При попадании наносит колющий урон. тяжёлое; нужны две руки. Снаряжение и обучение выбираются отдельно.",
    "LEATHER": "Лёгкий доспех. Влияет на Класс Доспеха; учитываются обучение и надетое снаряжение.",
    "CHAIN_SHIRT": "Средний доспех. Влияет на Класс Доспеха; учитываются обучение и надетое снаряжение.",
    "CHAIN_MAIL": "Тяжёлый доспех. Влияет на Класс Доспеха; учитываются обучение и надетое снаряжение.",
    "shield": "Щит. Влияет на Класс Доспеха; учитываются обучение и надетое снаряжение."
  },
  "EN": {
    "weapon:dagger": "Deals Piercing damage on a hit. allows Strength or Dexterity; Light; can be thrown. Equipment and training are chosen separately.",
    "weapon:longsword": "Deals Slashing damage on a hit. can be used with two hands. Equipment and training are chosen separately.",
    "weapon:rapier": "Deals Piercing damage on a hit. allows Strength or Dexterity. Equipment and training are chosen separately.",
    "weapon:greatsword": "Deals Slashing damage on a hit. Heavy; requires two hands. Equipment and training are chosen separately.",
    "weapon:longbow": "Deals Piercing damage on a hit. Heavy; requires two hands. Equipment and training are chosen separately.",
    "LEATHER": "Light armor. Affects Armor Class; training and worn equipment are checked.",
    "CHAIN_SHIRT": "Medium armor. Affects Armor Class; training and worn equipment are checked.",
    "CHAIN_MAIL": "Heavy armor. Affects Armor Class; training and worn equipment are checked.",
    "shield": "Shield. Affects Armor Class; training and worn equipment are checked."
  }
};
