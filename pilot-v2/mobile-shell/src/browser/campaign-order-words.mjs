// These are the exact service phrases in CampaignOrders, PartyOrders and BattleClarification.
// Match only a full reply for this decision. Never parse or translate player or narrator prose.
const duel = {
  STRIKE: ["ударить без оружия", "make an Unarmed Strike"],
  WEAPON: ["атаковать оружием", "attack with your weapon"],
  WEAPON_2H: ["атаковать оружием двумя руками", "attack with your weapon in two hands"],
  APPROACH: ["шагнуть ближе", "step closer"],
  RETREAT: ["отступить на шаг", "step away"],
  DISENGAGE: ["использовать Отход", "take the Disengage action"],
  DASH: ["потратить действие на Рывок", "take the Dash action"],
  DODGE: ["потратить действие на Уклонение", "take the Dodge action"],
  END_TURN: ["завершить ход", "end your turn"],
  STAND: ["встать", "spend movement to stand up"],
  CURE_SELF: ["потратить действие и ячейку на лечение себя", "spend an action and a spell slot to heal yourself"],
  ACTION_SURGE: ["потратить одно применение Всплеска действий на дополнительное действие, кроме Магии", "spend one use of Action Surge for an extra action other than Magic"],
  SECOND_WIND: ["использовать Второе дыхание, потратив бонусное действие и одно применение", "spend a Bonus Action and one use of Second Wind"],
};
const mobility = {
  "CUNNING_DASH": [
    "использовать Хитрое действие для Рывка, потратив бонусное действие",
    "spend a Bonus Action on Cunning Action to Dash"
  ],
  "CUNNING_DISENGAGE": [
    "использовать Хитрое действие для Отхода, потратив бонусное действие",
    "spend a Bonus Action on Cunning Action to Disengage"
  ],
  "PATIENT_DEFENSE": [
    "использовать Терпеливую оборону для Отхода, потратив бонусное действие без очков сосредоточенности",
    "spend a Bonus Action on Patient Defense to Disengage without Focus Points"
  ],
  "PATIENT_DEFENSE_FOCUS": [
    "использовать Терпеливую оборону для Отхода и Уклонения, потратив бонусное действие и 1 очко сосредоточенности",
    "spend a Bonus Action and 1 Focus Point on Patient Defense to Disengage and Dodge"
  ],
  "STEP_OF_WIND": [
    "использовать Поступь ветра для Рывка, потратив бонусное действие без очков сосредоточенности",
    "spend a Bonus Action on Step of the Wind to Dash without Focus Points"
  ],
  "STEP_OF_WIND_FOCUS": [
    "использовать Поступь ветра для Рывка и Отхода с удвоением дальности прыжков на этот ход, потратив бонусное действие и 1 очко сосредоточенности",
    "spend a Bonus Action and 1 Focus Point on Step of the Wind to Dash, Disengage, and double jump distance for this turn"
  ]
};
Object.assign(duel,mobility);
const self = {
  ACTION_SURGE: ["Потратить одно применение Всплеска действий на дополнительное действие, кроме Магии?", "spend one use of Action Surge for an extra action other than Magic"],
  SECOND_WIND: ["Использовать Второе дыхание, потратив бонусное действие и одно применение?", "spend a Bonus Action and one use of Second Wind"],
  DISENGAGE: ["Использовать Отход и потратить действие?", "take the Disengage action"],
  DASH: ["Использовать Рывок и потратить действие?", "take the Dash action"],
  DODGE: ["Использовать Уклонение и потратить действие?", "take the Dodge action"],
  STAND: ["Встать, потратив часть перемещения?", "spend movement to stand up"],
  END_TURN: ["Завершить ход?", "end your turn"],
};
for(const [key,[ru,en]] of Object.entries(mobility)) self[key]=[ru[0].toUpperCase()+ru.slice(1)+'?',en];
const aimed = {
  WEAPON: ["Атака оружием", "attack with your weapon"],
  WEAPON_2H: ["Атака оружием двумя руками", "attack with your weapon in two hands"],
  STRIKE: ["Безоружный удар", "make an Unarmed Strike"],
  RETREAT: ["Шаг от цели", "step away"],
  APPROACH: ["Шаг к цели", "step closer"],
  HEALING_WORD: ["Лечащее слово с расходом бонусного действия и ячейки", "spend a Bonus Action and a spell slot on Healing Word"],
  RAY_OF_FROST: ["Луч холода с расходом действия без ячейки", "use an action to cast Ray of Frost without a spell slot"],
  SHOCKING_GRASP: ["Электрошок с расходом действия без ячейки", "use an action to cast Shocking Grasp without a spell slot"],
  FIRE_BOLT: ["Огненный снаряд с расходом действия без ячейки", "use an action to cast Fire Bolt without a spell slot"],
  ELDRITCH_BLAST: ["Потусторонний разряд с расходом действия без ячейки", "use an action to cast Eldritch Blast without a spell slot"],
  POISON_SPRAY: ["Ядовитые брызги с расходом действия без ячейки", "use an action to cast Poison Spray without a spell slot"],
  SACRED_FLAME: ["Священное пламя с расходом действия без ячейки, спасбросок Ловкости", "use an action to cast Sacred Flame without a spell slot (Dexterity save)"],
  CURE: ["Лечение ран с расходом действия и ячейки", "spend an action and a spell slot on Cure Wounds"],
  SAP: ["Атака с ослаблением", "attack with Sap"],
  SLOW: ["Атака с замедлением", "attack with Slow"],
  VEX: ["Атака с досаждением", "attack with Vex"],
  TOPPLE: ["Атака с опрокидыванием", "attack with Topple"],
  PUSH5: ["Атака с отталкиванием на 5 футов", "attack and push 5 feet"],
  PUSH10: ["Атака с отталкиванием на 10 футов", "attack and push 10 feet"],
  SAP_2H: ["Атака двумя руками с ослаблением", "attack two-handed with Sap"],
  TOPPLE_2H: ["Атака двумя руками с опрокидыванием", "attack two-handed with Topple"],
  PUSH5_2H: ["Атака двумя руками с отталкиванием на 5 футов", "attack two-handed and push 5 feet"],
  PUSH10_2H: ["Атака двумя руками с отталкиванием на 10 футов", "attack two-handed and push 10 feet"],
};

const groupSuffix = [' Пока ничего не произошло.', ' Nothing has happened yet.'];
const duelPhrase = (ru,en) => [
  'Вы хотите '+ru+'? Пока ничего не произошло. Выберите действие или уточните намерение.',
  'Do you want to '+en+'? Nothing has happened yet. Select an action or clarify your intent.',
];
const groupPhrase = (ru,en) => [ru+groupSuffix[0], en+groupSuffix[1]];
const targetPhrase = (ru,en) => groupPhrase(ru+'. Цель — {0}?', 'Do you want to '+en+'? Target: {0}.');
const phrases = {
  aimAskHELP_STABILIZE: groupPhrase(
    'Потратить действие и попытаться стабилизировать союзника {0} в пределах 5 футов? Проверка Мудрости (Медицина), Сл 10. Действие расходуется при любом результате; хиты не восстанавливаются.',
    'Spend an action to try to stabilize {0} within 5 feet? Wisdom (Medicine) check, DC 10. The action is spent on either result; no Hit Points are restored.'),
  aimAskHELP_ATTACK: groupPhrase(
    'Потратить действие и отвлечь противника {0} в пределах 5 футов? Первый союзник, атакующий этого противника до начала вашего следующего хода, получит преимущество на этот бросок атаки.',
    'Spend an action to distract {0} within 5 feet? The first ally to attack that enemy before the start of your next turn has Advantage on that attack roll.'),
  orderAskDuel: ['Уточните одно допустимое действие в бою.', 'Please clarify one available combat action.'],
  orderAskParty: groupPhrase('Уточните действие и цель.', 'Please clarify the action and its target.'),
  orderAskSneak: ['Коварную атаку можно выбрать после подходящего попадания, до броска урона. Что вы хотите сделать?',
    'You can choose Sneak Attack after a qualifying hit, before rolling damage. What would you like to do?'],
};
for(const [key,args] of Object.entries(duel)) phrases['duelAsk'+key] = duelPhrase(...args);
for(const [key,[ru,en]] of Object.entries(self)) phrases['selfAsk'+key] = groupPhrase(ru,'Do you want to '+en+'?');
for(const [key,args] of Object.entries(aimed)) phrases['aimAsk'+key] = targetPhrase(...args);
export function orderWords(index) {
  return Object.fromEntries(Object.entries(phrases).map(([key,pair]) => [key,pair[index]]));
}

function exactReply(answer,t,key,name) {
  const render = text => text.replace('{0}',()=>name);
  if (phrases[key]?.some(text => render(text)===answer.reply)) return {...answer,reply:render(t(key))};
}

export function orderAnswer(view,t) {
  const {answer,battle} = view;
  if (view.phase!=='PLAY' || answer.kind!=='ASK' || answer.development!=='' || view.pending
      || !battle || battle.ended || battle.reaction || battle.next!==view.seat) return;
  const party = Array.isArray(battle.members);
  const generic = exactReply(answer,t,party ? 'orderAskParty' : 'orderAskDuel');
  if (generic) return generic;
  const hero = view.company?.heroes?.find(candidate=>candidate.seat===view.seat);
  if (hero?.basis==='ROGUE') {
    const help = exactReply(answer,t,'orderAskSneak');
    if (help) return help;
  }
  for (const order of battle.legal ?? []) {
    const colon = order.indexOf(':');
    if (party && colon>0) {
      const target = battle.members.find(member=>member.id===order.slice(colon+1));
      if (!target?.name) continue;
      const direct = exactReply(answer,t,'aimAsk'+order.slice(0,colon),target.name);
      if (direct) return direct;
    } else {
      const direct = exactReply(answer,t,(party ? 'selfAsk' : 'duelAsk')+order);
      if (direct) return direct;
    }
  }
}
