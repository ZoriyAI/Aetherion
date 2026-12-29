import {backgroundSkills,proficientSkillsFor} from './campaign-skill-contract.mjs';
import {selectedOrigin} from './campaign-origin-rules.mjs';
import {abilityKeys,abilityBonuses} from './campaign-ability-standard.mjs';
// Player-facing explanations belong to the sheet, not to the rules engine.
const words = {
  RU: {
    intro:'Это настройки героя первого уровня. Готовый вариант уже выбран: можно сразу принять лист или изменить отдельные поля. Изменения вступят в силу после принятия.',
    skills:'Владение даёт +2 к проверке навыка на первом уровне. Без владения тоже можно пробовать; успех решают ситуация и бросок.',
    expertise:'Компетентность удваивает бонус владения: +4 вместо +2 к двум выбранным навыкам. Выберите из уже освоенных.',
    selected:'Выбрано',of:'из',bonus:'Бонус +2 к проверкам',expertBonus:'Бонус +4 к проверкам',
    background:'Предыстория даёт два владения навыками и определяет, какие характеристики можно повысить. Смена предыстории пересчитает её бонусы.',
    origin:'Выбранное происхождение',training:'Подготовка в выбранной истории',currentBackground:'Предыстория этого листа',
    originIndependent:'Эти преимущества даёт выбранная подготовка, а не народ. Можно сменить предысторию: изменятся два навыка и доступные повышения характеристик; происхождение героя сохранится.',
    originChanged:'Вы выбрали другую подготовку для листа. Исходная история героя сохранена.',
    increases:'Повышения от текущей предыстории',example:'Пример применения',
    granted:'Навыки от предыстории',overlap:'Повтор с предысторией не добавляет второй бонус. Можно выбрать другой навык класса',
    ability:'В проверках используется модификатор, а не всё число: например, 14 даёт +2. Повышение характеристики влияет на связанные проверки; итог уже учитывает предысторию.',
    armor:'Доспех влияет на класс защиты (КЗ): чем он выше, тем труднее попасть по герою. Без обучения доспеху страдают проверки Силы и Ловкости и нельзя колдовать; некоторые доспехи мешают скрытности или замедляют.',
    shield:'Щит занимает руку. Он даёт +2 КЗ при наличии обучения щитам; для защиты монаха щит не подходит.',
    defense:'Обычная защита использует доспех, а без него — 10 + модификатор Ловкости. Защита варвара добавляет Телосложение без доспеха; монаха — Мудрость без доспеха и щита.',
    armorConflict:'Для защиты без доспеха выберите «Нет» в доспехах или верните обычную защиту.',
    shieldConflict:'Защита монаха требует убрать щит или выбрать обычную защиту.',
    weapon:'Выбранное оружие будет в руке героя. Характеристика оружия влияет на попадание и урон: Сила, либо Ловкость для доступного фехтовального оружия.',
    order:'Орден меняет обучение и возможности класса. Защитник / Страж дают обучение воинскому оружию и тяжёлым / средним доспехам соответственно; Чудотворец / Маг усиливают проверки тайных и религиозных / природных знаний.',
  },
  EN: {
    intro:'These are your level-one hero’s settings. A ready choice is selected: accept it now or adjust individual fields. Changes take effect when you accept the sheet.',
    skills:'Proficiency adds +2 to a skill check at level one. You can also try without proficiency; the situation and roll decide success.',
    expertise:'Expertise doubles proficiency: +4 instead of +2 for two selected skills. Choose skills you already have proficiency in.',
    selected:'Selected',of:'of',bonus:'+2 to checks',expertBonus:'+4 to checks',
    background:'Your background grants two skill proficiencies and determines which abilities can be increased. Changing it recalculates its increases.',
    origin:'Chosen origin',training:'Training in the chosen story',currentBackground:'This sheet’s background',
    originIndependent:'These benefits come from the chosen training, not the people. Changing the background changes its two skills and eligible ability increases; your hero’s origin remains.',
    originChanged:'You chose different training for the sheet. Your hero’s original story is preserved.',
    increases:'Increases from the current background',example:'Example of use',
    granted:'Skills from your background',overlap:'Repeating a background skill adds no second bonus. You can choose a different class skill',
    ability:'Checks use the modifier, not the whole score: for example, 14 gives +2. Increasing a score affects related checks; the total already includes background increases.',
    armor:'Armor affects Armor Class (AC): higher AC makes the hero harder to hit. Wearing armor without training hinders Strength and Dexterity checks and prevents spellcasting; some armor hinders Stealth or slows you down.',
    shield:'A shield occupies a hand. With shield training it adds +2 AC; it cannot be used with Monk defense.',
    defense:'Standard defense uses armor, or 10 + Dexterity modifier without it. Barbarian defense adds Constitution without armor; Monk defense adds Wisdom without armor or a shield.',
    armorConflict:'For unarmored defense, choose “None” for armor or return to standard defense.',
    shieldConflict:'Monk defense requires removing the shield or choosing standard defense.',
    weapon:'The selected weapon will be held by your hero. Its ability affects attack and damage: Strength, or Dexterity for an available Finesse weapon.',
    order:'An order changes class training and features. Protector / Warden grant martial weapons and heavy / medium armor training respectively; Thaumaturge / Magician improve Arcana and Religion / Nature checks.',
  },
};
const skills = {
  ACROBATICS:['Равновесие и акробатические трюки.','Balance and acrobatic stunts.'],
  ANIMAL_HANDLING:['Успокоить животное, понять его поведение.','Calm an animal or understand its behavior.'],
  ARCANA:['Разобраться в магии и её следах.','Understand magic and its traces.'],
  ATHLETICS:['Карабкаться, прыгать, плыть против течения.','Climb, jump, or swim against a current.'],
  DECEPTION:['Убедительно солгать или скрыть намерения.','Lie convincingly or hide your intentions.'],
  HISTORY:['Вспомнить события, народы и предания.','Recall events, peoples, and historical lore.'],
  INSIGHT:['Разобраться в чувствах и намерениях собеседника.','Read someone’s emotions and intentions.'],
  INTIMIDATION:['Воздействовать угрозой или давлением.','Influence through threats or pressure.'],
  INVESTIGATION:['Сопоставить улики и сделать вывод.','Connect clues and draw conclusions.'],
  MEDICINE:['Оценить раны, оказать первую помощь.','Assess injuries and provide first aid.'],
  NATURE:['Вспомнить знания о природе и существах.','Recall knowledge of nature and creatures.'],
  PERCEPTION:['Заметить или услышать что-то вокруг.','Notice or hear something around you.'],
  PERFORMANCE:['Выступить, спеть или сыграть роль.','Perform, sing, or act.'],
  PERSUASION:['Договориться доводами и добрым словом.','Negotiate through reason and goodwill.'],
  RELIGION:['Вспомнить верования, обряды и священные знаки.','Recall beliefs, rites, and sacred symbols.'],
  SLEIGHT_OF_HAND:['Ловко спрятать или незаметно переместить предмет.','Conceal or move an object with deft hands.'],
  STEALTH:['Тихо двигаться и прятаться.','Move quietly and hide.'],
  SURVIVAL:['Найти следы и путь в дикой местности.','Track and find your way in the wild.'],
};
const abilities = {
  strength:['Сила: физическое усилие и атаки оружием от Силы.','Strength: physical effort and Strength-based weapon attacks.'],
  dexterity:['Ловкость: скрытность, равновесие, инициатива и часть защиты.','Dexterity: stealth, balance, initiative, and some defenses.'],
  constitution:['Телосложение: запас здоровья, выносливость и концентрация.','Constitution: hit points, endurance, and concentration.'],
  intelligence:['Интеллект: память, знания и расследование.','Intelligence: memory, knowledge, and investigation.'],
  wisdom:['Мудрость: внимание, понимание людей и выживание.','Wisdom: awareness, reading people, and survival.'],
  charisma:['Харизма: общение, убеждение, обман и выступления.','Charisma: conversation, persuasion, deception, and performance.'],
};
export const sheetHelpText = locale => words[locale === 'RU' ? 'RU' : 'EN'];
export const skillPurpose = (key,locale) => skills[key]?.[locale === 'RU' ? 0 : 1] ?? '';
export const abilityPurpose = (key,locale) => abilities[key]?.[locale === 'RU' ? 0 : 1] ?? '';
export function fieldHint(parent,control,kit,text,key) {
  const hint=kit.add(parent,'p',text,'sheet-field-help');
  hint.id='sheet-help-'+key;
  control.setAttribute('aria-describedby',hint.id);
  return hint;
}

function skillChecks(parent, key, list, count, kit, values, t, changed = () => {}, locale = 'EN') {
  const help=sheetHelpText(locale);
  values[key]=[...new Set(values[key]??[])].filter(value=>list.includes(value));
  const group = kit.add(parent,'fieldset');
  kit.add(group,'legend',t(key));
  const explanation=kit.add(group,'p',key==='expertise'?help.expertise:help.skills,'sheet-field-help');
  explanation.id='sheet-help-'+key;
  const status = kit.add(group,'p');
  status.setAttribute('role','status');
  const inputs = [];
  const update = () => {
    const duplicates=key==='classSkills'?values[key].filter(skill=>(backgroundSkills[values.background]??[]).includes(skill)):[];
    status.textContent = help.selected+' '+values[key].length+' / '+count
      +(values[key].length?' · '+(key==='expertise'?help.expertBonus:help.bonus)+': '+values[key].map(t).join(', '):'')
      +(duplicates.length?' · '+help.overlap+': '+duplicates.map(t).join(', '):'');
    for (const input of inputs) input.setCustomValidity(values[key].length === count ? '' : t('chooseSkillCount'));
  };
  for (const skill of list) {
    const label = kit.add(group,'label','','check');
    const input = kit.add(label,'input');
    input.type = 'checkbox'; input.name = key; input.value = skill;
    input.checked = values[key].includes(skill);
    input.setAttribute('aria-describedby',explanation.id+' sheet-help-'+key+'-'+skill);
    inputs.push(input);
    const name=kit.add(label,'span',t(skill));
    const purpose=kit.add(name,'small',skillPurpose(skill,locale),'sheet-skill-help');
    purpose.id='sheet-help-'+key+'-'+skill;
    input.onchange = () => {
      values[key] = inputs.filter(item => item.checked).map(item => item.value);
      update(); changed();
    };
  }
  update();
  return update;
}
export function sheetSkillFields(form,{kit,values,t,basis,locale,background,refreshAbilities,allowed,count}) {
  const help=sheetHelpText(locale),granted=fieldHint(form,background,kit,'','background');
  const refreshBackground=()=>{granted.textContent=help.background+' '+help.granted+': '+backgroundSkills[values.background].map(t).join(', ')+'.';};
  const expertise=kit.add(form,'div');
  const refreshExpertise=()=>{
    expertise.replaceChildren();
    if(basis==='ROGUE')skillChecks(expertise,'expertise',proficientSkillsFor(values),2,kit,values,t,()=>{},locale);
    else values.expertise=[];
  };
  const refreshSkillHelp=skillChecks(form,'classSkills',allowed,count,kit,values,t,refreshExpertise,locale);
  form.append(expertise);
  background.addEventListener('change',()=>{refreshAbilities();refreshExpertise();refreshBackground();refreshSkillHelp();});
  refreshExpertise();refreshBackground();
}
export function defenseHelp(form,{kit,values,locale,armorChoice,defenseChoice,shieldInput}) {
  const help=sheetHelpText(locale);
  fieldHint(form,defenseChoice,kit,help.defense,'defense');
  const conflict=kit.add(form,'p','','sheet-choice-status');conflict.setAttribute('role','status');
  const validate=()=>{
    const message=values.defense!=='STANDARD'&&values.armor?help.armorConflict
      :values.defense==='MONK'&&values.shield?help.shieldConflict:'';
    defenseChoice.setCustomValidity(message);conflict.textContent=message;
  };
  for(const control of [armorChoice,defenseChoice,shieldInput])control.addEventListener('change',validate);
  validate();
}

export function originSheetHelp(parent,{kit,view,values,basis,locale,t}) {
  const origin=selectedOrigin(view,basis);
  if (!origin) return null;
  const help=sheetHelpText(locale),box=kit.add(parent,'details','','sheet-field-help');
  box.setAttribute('data-sheet-origin',origin.id);
  kit.add(box,'summary',help.origin+': '+origin.people+' · '+t(origin.background));
  kit.add(box,'p',origin.life);
  kit.add(box,'p',help.example+': '+origin.example);
  kit.add(box,'p',help.training+': '+t(origin.background));
  kit.add(box,'p',help.originIndependent);
  const status=kit.add(box,'p');status.setAttribute('role','status');
  const update=()=>{
    const bonuses=values.abilityDraft?abilityBonuses(values.abilityDraft,values.background):null;
    status.textContent=help.currentBackground+': '+t(values.background)+'. '
      +(values.background!==origin.background?help.originChanged+' ':'')
      +help.granted+': '+backgroundSkills[values.background].map(t).join(', ')+'. '
      +(bonuses?help.increases+': '+abilityKeys.filter(key=>bonuses[key]).map(key=>t(key)+' +'+bonuses[key]).join(', ')+'. ':'');
  };
  update();return update;
}
