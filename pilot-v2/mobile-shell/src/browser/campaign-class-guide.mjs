// Presentation only: SRD 5.2.1 classes pp.28–82; campaign admission is server-owned.
// Runtime references: CampaignCastingCatalog, CampaignBattleCure, CampaignTraining,
// CampaignBardic, CampaignHands, CampaignSneak and CampaignArcaneRecovery.
// These previews describe available choices, not spells or proficiencies already granted.
const guides = {
  BARBARIAN: {
    RU: [
      'Первобытная сила питает вашу Ярость. Она даёт вам могущество и стойкость.',
      'Ярость стоит бонусного действия и применения. При попадании оружием или безоружным ударом через Силу даёт +2 к урону. Даёт сопротивление дробящему, колющему и рубящему урону.',
      'Сила помогает бить и применять Атлетику. Телосложение даёт здоровье. Ловкость и Телосложение улучшают защиту без доспеха.',
    ],
    EN: [
      'Primal power fuels your Rage. It gives you might and resilience.',
      'Rage costs a Bonus Action and a use. On a hit with a weapon or Unarmed Strike using Strength, add +2 damage. Resist Bludgeoning, Piercing and Slashing damage.',
      'Strength helps attacks and Athletics. Constitution adds health. Dexterity and Constitution improve Unarmored Defense.',
    ],
    terms: ['RAGE','ATHLETICS','INTIMIDATION','PERCEPTION','SURVIVAL'],
  },
  BARD: {
    RU: [
      'Вы вплетаете магию в слова и музыку. Ваше искусство вдохновляет других.',
      'Давайте другим героям Вдохновение барда. Можете выбрать Лечащее слово и подготовить Лечение ран. Эти заклинания тратят ячейку.',
      'Харизма усиливает магию, вдохновение и общение. Ловкость помогает защите. Телосложение даёт здоровье.',
    ],
    EN: [
      'You weave magic through words and music. Your art inspires others.',
      'Give other heroes Bardic Inspiration. You can choose Healing Word and prepare Cure Wounds. These spells spend a spell slot.',
      'Charisma strengthens magic, inspiration and conversation. Dexterity helps defense. Constitution adds health.',
    ],
    terms: ['BARDIC_INSPIRATION','spell:healing-word','spell:cure-wounds','PERFORMANCE','PERSUASION'],
  },
  CLERIC: {
    RU: [
      'Вы обращаетесь к божеству через молитву. Его сила помогает вам исцелять и сражаться.',
      'Выберите божественный орден. Вам доступны Священное пламя, Лечащее слово и подготовка Лечения ран. Оба лечащих заклинания тратят ячейку.',
      'Мудрость усиливает заклинания, Проницательность и Медицину. Телосложение даёт здоровье.',
    ],
    EN: [
      'You reach out to a deity through prayer. Divine power helps you heal and fight.',
      'Choose a Divine Order. You can choose Sacred Flame and Healing Word, and prepare Cure Wounds. Both healing spells spend a spell slot.',
      'Wisdom strengthens spells, Insight and Medicine. Constitution adds health.',
    ],
    terms: ['spell:sacred-flame','spell:healing-word','spell:cure-wounds','RELIGION','INSIGHT'],
  },
  DRUID: {
    RU: [
      'Вы черпаете магию в природе. Знание живого мира помогает вам лечить и находить путь.',
      'Выберите первозданный орден. Вам доступны Ядовитые брызги, Лечащее слово и подготовка Лечения ран. Превращений в зверей пока нет.',
      'Мудрость усиливает магию, Восприятие и Выживание. Телосложение даёт здоровье.',
    ],
    EN: [
      'You draw magic from nature. Knowing the living world helps you heal and find your way.',
      'Choose a Primal Order. You can choose Poison Spray and Healing Word, and prepare Cure Wounds. Beast transformations are not available yet.',
      'Wisdom strengthens magic, Perception and Survival. Constitution adds health.',
    ],
    terms: ['spell:poison-spray','spell:healing-word','spell:cure-wounds','NATURE','SURVIVAL'],
  },
  FIGHTER: {
    RU: [
      'Военная подготовка учит вас владеть оружием и доспехами. В бою вы полагаетесь на выучку.',
      'Выбирайте оружие и оружейное мастерство. Носите освоенный доспех. Второе дыхание восстанавливает ваше здоровье.',
      'Сила помогает в ближнем бою и Атлетике. Ловкость подходит для стрельбы и фехтовального оружия. Телосложение даёт здоровье.',
    ],
    EN: [
      'Martial training teaches you to use weapons and armor. You trust your training in a fight.',
      'Choose weapons and Weapon Mastery. Wear armor you are trained with. Second Wind restores your health.',
      'Strength helps melee attacks and Athletics. Dexterity suits ranged and Finesse weapons. Constitution adds health.',
    ],
    terms: ['SECOND_WIND','ATHLETICS','PERCEPTION','INSIGHT'],
  },
  MONK: {
    RU: [
      'Вы тренируете тело и дух. Дисциплина раскрывает вашу внутреннюю силу.',
      'Для подходящих атак можно выбрать Ловкость и кость боевых искусств. Вы можете нанести бонусный безоружный удар. Ваша особая защита работает без доспеха и щита.',
      'Ловкость помогает атаковать и защищаться. Мудрость улучшает защиту без доспеха и Проницательность. Телосложение даёт здоровье.',
    ],
    EN: [
      'You train body and spirit. Discipline unlocks your inner power.',
      'Eligible attacks can use Dexterity and your Martial Arts die. You can make a Bonus Action Unarmed Strike. Your Unarmored Defense works without armor or a Shield.',
      'Dexterity helps attacks and defense. Wisdom improves Unarmored Defense and Insight. Constitution adds health.',
    ],
    terms: ['ACROBATICS','ATHLETICS','INSIGHT','STEALTH'],
  },
  PALADIN: {
    RU: [
      'Вы следуете клятве и своим убеждениям. Они питают вашу божественную магию и воинскую решимость.',
      'Сражайтесь оружием с мастерством. Возложение рук лечит касанием. Можете подготовить Лечение ран и потратить ячейку на его применение.',
      'Сила помогает владеть оружием и применять Атлетику. Харизма усиливает магию и убеждение. Телосложение даёт здоровье.',
    ],
    EN: [
      'You follow your oath and convictions. They fuel your divine magic and martial resolve.',
      'Fight with weapons and Weapon Mastery. Lay on Hands heals by touch. You can prepare Cure Wounds and spend a spell slot to cast it.',
      'Strength helps weapons and Athletics. Charisma strengthens magic and persuasion. Constitution adds health.',
    ],
    terms: ['LAY_ON_HANDS','spell:cure-wounds','ATHLETICS','PERSUASION'],
  },
  RANGER: {
    RU: [
      'Вы знаете дикие места и охотничье ремесло. Природная магия дополняет вашу выучку.',
      'Исследуйте местность и сражайтесь оружием с мастерством. Можете подготовить Лечение ран. Метка охотника пока недоступна.',
      'Ловкость помогает стрелять и скрываться. Мудрость усиливает магию, Восприятие и Выживание. Телосложение даёт здоровье.',
    ],
    EN: [
      'You know the wilderness and the craft of hunting. Primal magic complements your training.',
      'Explore and fight with weapons and Weapon Mastery. You can prepare Cure Wounds. Hunter’s Mark is not available yet.',
      'Dexterity helps ranged attacks and stealth. Wisdom strengthens magic, Perception and Survival. Constitution adds health.',
    ],
    terms: ['spell:cure-wounds','SURVIVAL','PERCEPTION','STEALTH','NATURE'],
  },
  ROGUE: {
    RU: [
      'Вы действуете скрытно и ловите удобный момент. Сноровка и мастерство навыков помогают вам добиваться своего.',
      'Выберите компетентность в двух освоенных навыках и оружейное мастерство. Коварная атака добавляет урон, когда выполнены её условия.',
      'Ловкость помогает стрелять и владеть фехтовальным оружием. Она усиливает Скрытность и Ловкость рук. Интеллект помогает в Расследовании.',
    ],
    EN: [
      'You move quietly and seize the right moment. Skill and expertise help you get things done.',
      'Choose Expertise in two proficient skills and select Weapon Mastery. Sneak Attack adds damage when its conditions are met.',
      'Dexterity helps ranged and Finesse weapons, Stealth and Sleight of Hand. Intelligence helps Investigation.',
    ],
    terms: ['SNEAK_ATTACK','STEALTH','SLEIGHT_OF_HAND','INVESTIGATION'],
  },
  SORCERER: {
    RU: [
      'Вы направляете врождённую магию. Её источник уже живёт внутри вас.',
      'Можете выбрать Огненный снаряд, Луч холода, Электрошок, Ядовитые брызги и Волшебную стрелу. Стрела тратит ячейку. Усиление врождённой магии и метамагия пока недоступны.',
      'Харизма усиливает заклинания и общение. Телосложение даёт здоровье. Ловкость помогает защищаться без доспеха.',
    ],
    EN: [
      'You channel innate magic. Its source already lives within you.',
      'You can choose Fire Bolt, Ray of Frost, Shocking Grasp, Poison Spray and Magic Missile. Magic Missile spends a spell slot. Innate Sorcery and Metamagic are not available yet.',
      'Charisma strengthens spells and conversation. Constitution adds health. Dexterity helps you defend without armor.',
    ],
    terms: ['spell:fire-bolt','spell:ray-of-frost','spell:shocking-grasp','spell:poison-spray','spell:magic-missile','ARCANA','PERSUASION'],
  },
  WARLOCK: {
    RU: [
      'Договор с таинственной сущностью дарует вам магию. Вы получаете силу от покровителя.',
      'Выберите Потусторонний разряд и Ядовитые брызги. Можно подготовить Адское возмездие — ответ огнём после урона за реакцию и ячейку договора. Воззвания пока недоступны.',
      'Харизма усиливает заклинания и общение. Телосложение даёт здоровье. Ловкость помогает защищаться в лёгком доспехе.',
    ],
    EN: [
      'A pact with a mysterious entity grants you magic. You draw power from your patron.',
      'Choose Eldritch Blast and Poison Spray. Prepare Hellish Rebuke to answer damage with fire using a Reaction and Pact Magic slot. Eldritch Invocations are not available yet.',
      'Charisma strengthens spells and conversation. Constitution adds health. Dexterity helps you defend in Light armor.',
    ],
    terms: ['spell:eldritch-blast','spell:poison-spray','spell:hellish-rebuke','ARCANA','DECEPTION'],
  },
  WIZARD: {
    RU: [
      'Вы изучаете магию и записываете заклинания в книгу. Ваша сила растёт из знаний и подготовки.',
      'Можете выбрать Огненный снаряд, Луч холода, Электрошок, Ядовитые брызги и Волшебную стрелу. После короткого отдыха Магическое восстановление может вернуть потраченную ячейку.',
      'Интеллект усиливает заклинания, Магию и Расследование. Ловкость помогает защите без доспеха. Телосложение даёт здоровье.',
    ],
    EN: [
      'You study magic and record spells in a spellbook. Knowledge and preparation build your power.',
      'You can choose Fire Bolt, Ray of Frost, Shocking Grasp, Poison Spray and Magic Missile. After a Short Rest, Arcane Recovery can restore a spent spell slot.',
      'Intelligence strengthens spells, Arcana and Investigation. Dexterity helps defense without armor. Constitution adds health.',
    ],
    terms: ['spell:fire-bolt','spell:ray-of-frost','spell:shocking-grasp','spell:poison-spray','spell:magic-missile','ARCANA','INVESTIGATION'],
  },
};

/** A fresh, canonical-class guide; world names are resolved by the caller. */
export function classGuide(basis, locale) {
  if (typeof basis !== 'string' || !Object.hasOwn(guides,basis)) throw Error('UNKNOWN_CLASS');
  if (locale !== 'RU' && locale !== 'EN') throw Error('UNKNOWN_LOCALE');
  const [identity,play,ability] = guides[basis][locale];
  return {identity,play,ability,terms:[...guides[basis].terms]};
}
