const ruHealingCost = '1 бонусное действие + 1 ячейка заклинания 1-го круга. Нужна речь; свободная рука не требуется.';
const enHealingCost = '1 Bonus Action + 1 level-1 spell slot. Speech is required; no free hand is needed.';
const ruFireCost = '1 действие. Заговор: ячейка не расходуется. Нужны речь и свободная рука.';
const enFireCost = '1 action. Cantrip: no spell slot spent. Speech and a free hand are required.';
export const spellWords = {
  RU: {
    referenceCards:'Справка по оружию и заклинаниям',
    referenceHelp:'Описания из каталога SRD 2024. Чтение не тратит ресурсы. В игре пока доступны не все возможности из описаний.',
    spells:'Заклинания (необязательно)', selectedSpells:'Выбранные заклинания',
    spellChoiceHelp:'Отметьте заклинания для своего героя и подтвердите лист. Выбор здесь не сотворяет заклинание и не расходует ресурсы.',
    'spell:healing-word':'Лечащее слово', HEALING_WORD:'Лечащее слово',
    'spell:fire-bolt':'Огненный снаряд', FIRE_BOLT:'Огненный снаряд',
    'spell:healing-wordCost':ruHealingCost, HEALING_WORDCost:ruHealingCost,
    'spell:fire-boltCost':ruFireCost, FIRE_BOLTCost:ruFireCost,
    HEALING_WORDHelp:'Видимая живая цель в пределах 60 футов, в том числе при 0 хитов. Восстановление: 2к4 + модификатор заклинателя, до максимума хитов. Нажмите кнопку с выбранной целью, чтобы сотворить заклинание; реплика сама по себе его не применяет.',
    FIRE_BOLTHelp:'Известный противник в пределах 120 футов. Дальняя атака заклинанием: при попадании 1к10 огненного урона. Видящий дееспособный враг в пределах 5 футов создаёт помеху. Нажмите кнопку с выбранной целью, чтобы совершить атаку.',
    healingWordFullHp:'У вашего героя полные хиты: лечение себя восстановит 0 хитов. Бонусное действие и ячейка всё равно потратятся. Применяйте, только если это ваш выбор.',
  },
  EN: {
    referenceCards:'Weapon and spell reference',
    referenceHelp:'Descriptions from the SRD 2024 catalog. Reading costs no resources. Some options described here are not yet playable.',
    spells:'Spells (optional)', selectedSpells:'Selected spells',
    spellChoiceHelp:'Select spells for your own hero and confirm the sheet. Choosing here does not cast a spell or spend resources.',
    'spell:healing-word':'Healing Word', HEALING_WORD:'Healing Word',
    'spell:fire-bolt':'Fire Bolt', FIRE_BOLT:'Fire Bolt',
    'spell:healing-wordCost':enHealingCost, HEALING_WORDCost:enHealingCost,
    'spell:fire-boltCost':enFireCost, FIRE_BOLTCost:enFireCost,
    HEALING_WORDHelp:'A visible living target within 60 feet, including at 0 Hit Points. Healing: 2d4 + spellcasting modifier, up to maximum Hit Points. Press the button with your chosen target to cast; speech alone does not cast this spell.',
    FIRE_BOLTHelp:'A known foe within 120 feet. Ranged spell attack: 1d10 Fire damage on a hit. A capable enemy that can see you within 5 feet imposes Disadvantage. Press the button with your chosen target to attack.',
    healingWordFullHp:'Your hero has full Hit Points: healing yourself restores 0 HP. The Bonus Action and spell slot will still be spent. Cast only if that is your choice.',
  },
};
