// Literal messages only; Kotlin owns legality and effects.
export const gearWords = {
  RU: {
    pack:'Вещи героя', packHelp:'Заменить оружие и предложить предмет другому герою можно вне схватки и незавершённого действия. Получатель решает сам.',
    held:'В руке', stowed:'В вещах', stowWeapon:'Убрать оружие', equipWeapon:'Взять в руку', offerWeapon:'Предложить предмет', recipient:'Кому предложить',
    gearOffer:'Вам предлагают оружие', offeredBy:'Кто предлагает', offeredWeapon:'Предмет', acceptGear:'Принять в вещи', declineGear:'Отказаться от предмета',
    gearOfferHelp:'Принятый предмет останется в вещах. Затем вы сами выберете оружие в руке. До ответа остальные действия недоступны.',
    masteries:'Оружейное мастерство (необязательно)', masteryHelp:'Выберите любые доступные виды оружия в пределах лимита. Обучение не выдаёт предмет и не передаётся вместе с ним.',
    masteryLimit:'Выберите не больше указанного числа видов оружия.', selectedMasteries:'Освоенные виды оружия', masteryEffects:'Действующие эффекты мастерства', effectSource:'Источник',
    SAP:'Ослабление', VEX:'Досаждение', SLOW:'Замедление', NICK:'Выпад', TOPPLE:'Опрокидывание', PUSH:'Отталкивание',
    PUSH5:'Оттолкнуть ударом на 5 футов', PUSH10:'Оттолкнуть ударом на 10 футов',
    SAPHelp:'При попадании цель получает помеху к следующему броску атаки до начала следующего хода источника.',
    VEXHelp:'При попадании с уроном источник получает преимущество к следующей атаке по этой цели до конца своего следующего хода.',
    SLOWHelp:'При попадании с уроном скорость цели уменьшается на 10 футов до начала следующего хода источника. Повторные эффекты не складываются.',
    NICKHelp:'Дополнительная атака лёгким оружием в рамках действия Атака пока недоступна. Выбор обучения её не включает.',
    TOPPLEHelp:'При попадании цель делает спасбросок Телосложения (Сл 8 + бонус мастерства + модификатор характеристики атаки). Провал: цель сбита с ног.',
    PUSHHelp:'При попадании можно оттолкнуть цель Большого размера или меньше прямо от себя на свободное место. Выберите доступное расстояние.',
    ACCEPT_SAP:'Реакция оружием: ослабление', ACCEPT_VEX:'Реакция оружием: досаждение', ACCEPT_SLOW:'Реакция оружием: замедление', ACCEPT_TOPPLE:'Реакция оружием: опрокидывание',

  },
  EN: {
    pack:'Hero belongings', packHelp:'Change held weapons and offer an item to another hero outside combat and unfinished actions. The recipient decides.',
    held:'Held', stowed:'Stowed', stowWeapon:'Stow weapon', equipWeapon:'Hold weapon', offerWeapon:'Offer item', recipient:'Offer to',
    gearOffer:'An offered weapon', offeredBy:'Offered by', offeredWeapon:'Item', acceptGear:'Accept into belongings', declineGear:'Decline item',
    gearOfferHelp:'An accepted item is stowed. You then choose which weapon to hold. Other actions are unavailable until you decide.',
    masteries:'Weapon Mastery (optional)', masteryHelp:'Choose any available weapon kinds up to the limit. Training grants no item and does not transfer with a weapon.',
    masteryLimit:'Choose no more than the stated number of weapon kinds.', selectedMasteries:'Mastered weapon kinds', masteryEffects:'Active mastery effects', effectSource:'Source',
    SAP:'Sap', VEX:'Vex', SLOW:'Slow', NICK:'Nick', TOPPLE:'Topple', PUSH:'Push',
    PUSH5:'Weapon attack: push 5 feet', PUSH10:'Weapon attack: push 10 feet',
    SAPHelp:'On a hit, the target has Disadvantage on its next attack roll before the start of the source’s next turn.',
    VEXHelp:'On a hit that deals damage, the source has Advantage on its next attack against this target before the end of its next turn.',
    SLOWHelp:'On a hit that deals damage, the target’s Speed is reduced by 10 feet until the start of the source’s next turn. Repeated effects do not stack.',
    NICKHelp:'The Light additional attack as part of the Attack action is not yet available. Selecting training does not enable it.',
    TOPPLEHelp:'On a hit, the target makes a Constitution save (DC 8 + Proficiency Bonus + attack ability modifier). Failure: the target is Prone.',
    PUSHHelp:'On a hit, push a Large or smaller target straight away into a free space. Choose an available distance.',
    ACCEPT_SAP:'Weapon Reaction: Sap', ACCEPT_VEX:'Weapon Reaction: Vex', ACCEPT_SLOW:'Weapon Reaction: Slow', ACCEPT_TOPPLE:'Weapon Reaction: Topple',

  },
};
