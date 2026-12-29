// Presentation of current campaign choices, never a grant of abilities or equipment.
// Sources: CharacterSheetClassRules, CampaignCastingCatalog, CampaignBattleCure,
// CampaignTraining, CampaignBardic, CampaignHands, CampaignSneak, CampaignArcaneRecovery
// and campaign-class-guide.mjs. Recheck these owners when campaign admission changes.
// Primary ability names: D&D 2024 Core Class Traits, SRD 5.2.1 pp.28–82;
// https://www.dndbeyond.com/sources/dnd/br-2024/character-classes
const comparisons = {
  BARBARIAN: {
    RU: ['Оружие и стойкость',
      'Ярость добавляет урон при попадании и стойкость. Много здоровья и защита без доспеха.',
      'Запас Ярости ограничен. Тяжёлый доспех мешает ей. Во время ярости нельзя творить заклинания.', 'Сила'],
    EN: ['Weapons and endurance',
      'Rage adds damage on a hit and resilience. High health and Unarmored Defense.',
      'Rage has limited uses. Heavy Armor prevents it. You cannot cast spells while raging.', 'Strength'],
  },
  BARD: {
    RU: ['Магия и поддержка',
      'Помогает другим героям вдохновением. Может выбрать лечащие заклинания.',
      'Вдохновение нельзя дать себе. Лечение расходует ячейки заклинаний.', 'Харизма'],
    EN: ['Magic and support',
      'Helps other heroes with inspiration. Can choose healing spells.',
      'Cannot inspire yourself. Healing spends spell slots.', 'Charisma'],
  },
  CLERIC: {
    RU: ['Молитва и лечение',
      'Может лечить союзников и атаковать Священным пламенем.',
      'Для лечения нужны выбранное заклинание и свободная ячейка.', 'Мудрость'],
    EN: ['Prayer and healing',
      'Can heal allies and attack with Sacred Flame.',
      'Healing needs a selected spell and an available spell slot.', 'Wisdom'],
  },
  DRUID: {
    RU: ['Магия природы',
      'Может лечить, атаковать ядом и выбирать навыки природы.',
      'Превращения в зверей пока недоступны. Лечение расходует ячейки.', 'Мудрость'],
    EN: ['Nature magic',
      'Can heal, attack with poison and choose nature skills.',
      'Beast transformations are not available yet. Healing spends spell slots.', 'Wisdom'],
  },
  FIGHTER: {
    RU: ['Оружие и доспехи',
      'Владеет всеми видами доспехов. Второе дыхание восстанавливает своё здоровье.',
      'Запас Второго дыхания ограничен. Заклинаний класса нет.', 'Сила или Ловкость'],
    EN: ['Weapons and armor',
      'Trained in every armor category. Second Wind restores your own health.',
      'Second Wind has limited uses. The class has no spells.', 'Strength or Dexterity'],
  },
  MONK: {
    RU: ['Безоружный бой',
      'Безоружные атаки с Ловкостью и дополнительный удар бонусным действием.',
      'Боевые искусства и особая защита требуют обходиться без доспеха и щита.', 'Ловкость и Мудрость'],
    EN: ['Unarmed combat',
      'Dexterity for unarmed attacks and an extra strike using your Bonus Action.',
      'Martial Arts and Unarmored Defense require no armor or Shield.', 'Dexterity and Wisdom'],
  },
  PALADIN: {
    RU: ['Оружие и лечение',
      'Тяжёлые доспехи, оружие и лечение касанием через Возложение рук.',
      'Запас Возложения рук ограничен. Для лечения им нужно коснуться цели.', 'Сила и Харизма'],
    EN: ['Weapons and healing',
      'Heavy armor, weapons and healing by touch through Lay on Hands.',
      'Lay on Hands has a limited pool and requires touching the target.', 'Strength and Charisma'],
  },
  RANGER: {
    RU: ['Стрельба и выживание',
      'Стрельба, навыки выживания и возможность подготовить Лечение ран.',
      'Метка охотника пока недоступна. Лечение расходует ячейку.', 'Ловкость и Мудрость'],
    EN: ['Archery and survival',
      'Ranged weapons, survival skills and the option to prepare Cure Wounds.',
      'Hunter’s Mark is not available yet. Healing spends a spell slot.', 'Dexterity and Wisdom'],
  },
  ROGUE: {
    RU: ['Скрытность и сноровка',
      'Усиленные навыки и дополнительный урон Коварной атаки при подходящих условиях.',
      'Коварная атака требует подходящего оружия и выгодных условий.', 'Ловкость'],
    EN: ['Stealth and skill',
      'Expertise in skills and extra Sneak Attack damage when its conditions are met.',
      'Sneak Attack needs an eligible weapon and favorable conditions.', 'Dexterity'],
  },
  SORCERER: {
    RU: ['Врождённая магия',
      'Может выбрать атаки огнём, ядом и Волшебной стрелой.',
      'Нет владения доспехами. Метамагия и усиление врождённой магии пока недоступны.', 'Харизма'],
    EN: ['Innate magic',
      'Can choose attacks with fire, poison and Magic Missile.',
      'No armor training. Metamagic and Innate Sorcery are not available yet.', 'Charisma'],
  },
  WARLOCK: {
    RU: ['Магия покровителя',
      'Бьёт издалека. Потусторонний разряд можно повторять каждый ход без расхода ячеек.',
      'Вблизи врага попасть труднее. Заклинания договора и воззвания пока недоступны.', 'Харизма'],
    EN: ['Patron magic',
      'Attacks at range with magic. Cast Eldritch Blast repeatedly without spending spell slots.',
      'Harder to hit near a foe. Pact-slot spells and Eldritch Invocations are not available yet.', 'Charisma'],
    aliases: {RU: ['Чернокнижник'], EN: []},
  },
  WIZARD: {
    RU: ['Изученная магия',
      'Может атаковать магией и вернуть потраченную ячейку после короткого отдыха.',
      'Нет владения доспехами. Магическое восстановление доступно не после каждого отдыха.', 'Интеллект'],
    EN: ['Studied magic',
      'Can attack with spells and recover a spent spell slot after a Short Rest.',
      'No armor training. Arcane Recovery is not available after every rest.', 'Intelligence'],
  },
};

/** Fresh localized comparison for a canonical class; aliases never change its identity. */
export function compareClass(basis, locale) {
  if (typeof basis !== 'string' || !Object.hasOwn(comparisons, basis)) throw Error('UNKNOWN_CLASS');
  if (locale !== 'RU' && locale !== 'EN') throw Error('UNKNOWN_LOCALE');
  const entry = comparisons[basis];
  const [style, strong, weak, attribute] = entry[locale];
  return {style, strong, weak, attribute, aliases: [...(entry.aliases?.[locale] ?? [])]};
}
