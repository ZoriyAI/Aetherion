// Equipment facts come from the draft or the active observer projection, never from names.
export function fightingStyleFeedback(style,equipment,options = []) {
  if (!style) return 'fightingStyleAbsent';
  if (style === 'DEFENSE') return equipment.armor ? 'fightingStyleArmor'
    : equipment.shield ? 'fightingStyleShieldOnly' : 'fightingStyleNoArmor';
  if (equipment.shield) return 'fightingStyleShieldHand';
  if (!equipment.weapon) return 'fightingStyleNoWeapon';
  const weapon = options.find(option => option.id === equipment.weapon);
  if (typeof weapon?.versatile !== 'boolean') return 'fightingStyleUnknownWeapon';
  return weapon.versatile ? 'fightingStyleTwoHands' : 'fightingStyleOtherWeapon';
}
export function projectedStyleEquipment(view) {
  return {...view.sheet,weapon:view.equippedWeapon?.id ?? ''};
}
export function fightingStyleStatus(feedback) {
  if (feedback === 'fightingStyleArmor') return 'fightingStyleArmorStatus';
  if (feedback === 'fightingStyleTwoHands') return 'fightingStyleTwoHandsStatus';
  return feedback === 'fightingStyleUnknownWeapon' ? 'fightingStyleUnknownStatus' : 'fightingStyleInactiveStatus';
}
