// ADR-0150: the server alone confirms and includes these dice in actual damage.
// This client contract neither derives eligibility nor inspects raw attack dice.
export const frenzyWords = {
  RU:{frenzyResult:'За первое попадание через Силу уже добавлено 2к6 урона.',
    frenzyCriticalResult:'Критическое попадание удвоило кости неистовства. В урон уже включены 4к6.',
    frenzyReady:'Если выберете безрассудную атаку во время ярости, первое попадание через Силу в этот ход добавит 2к6 урона. Промах бонус не тратит.',
    frenzySetup:'Для 2к6 к первому попаданию через Силу в свой ход сначала войдите в ярость, затем выберите безрассудную атаку.'},
  EN:{frenzyResult:'Damage already includes 2d6 for your first Strength hit.',
    frenzyCriticalResult:'The critical hit doubled your Frenzy dice. Damage already includes 4d6.',
    frenzyReady:'If you choose Reckless Attack while raging, your first Strength hit this turn adds 2d6 damage. A miss does not spend the bonus.',
    frenzySetup:'For 2d6 on your first Strength hit on your turn, enter Rage first, then choose Reckless Attack.'},
};
export function validFrenzyResult(battle) {
  return !!battle && [2,4].includes(battle.frenzyDice) && battle.hit===true
    && Number.isSafeInteger(battle.damage) && battle.damage>=0
    && !Object.hasOwn(battle,'spellSave') && !Object.hasOwn(battle,'potentCantrip')
    && !Object.hasOwn(battle,'rebukeResult') && !Object.hasOwn(battle,'sneak');
}
export function validateFrenzyView(view) {
  if(!Object.hasOwn(view?.battle??{},'frenzyDice'))return;
  if(view.phase!=='PLAY' || !validFrenzyResult(view.battle))throw Error('INVALID_RESPONSE');
}
export function frenzyResultKey(battle) {return battle.frenzyDice===4?'frenzyCriticalResult':'frenzyResult';}
export function frenzySpeech(view,locale,action) {
  if(view?.phase!=='PLAY' || view.finale || view.lastRoll || view.plan || view.battle?.rebuke
    || !Object.hasOwn(frenzyWords,locale) || !validFrenzyResult(view.battle))return '';
  const description=action?action.name+'. '+action.text+' ':'';
  return description+frenzyWords[locale][frenzyResultKey(view.battle)]
    +(locale==='RU'?' Итоговый урон — ':' Final damage — ')+view.battle.damage+'.';
}
