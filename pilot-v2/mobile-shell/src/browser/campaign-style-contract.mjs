// ADR-0119: stable rule identities; absence never grants a style to an old sheet.
export const fightingStyles = ['DEFENSE','GREAT_WEAPON_FIGHTING'];
export const fightingStyleId = value => fightingStyles.includes(value);
const ownsStyle = value => Object.hasOwn(value ?? {},'fightingStyle');
const activeBasis = view => Array.isArray(view?.company?.heroes)
  ? view.company.heroes.find(hero => hero.seat === view.seat)?.basis : undefined;
export function fightingStyleInput(verb,input) {
  if (['CREATE','EDIT'].includes(verb) && Array.isArray(input?.heroes) && input.heroes.some(ownsStyle)) return false;
  if (!ownsStyle(input)) return true;
  return fightingStyleId(input.fightingStyle) && (verb === 'SHEET'
    || verb === 'GROWTH' && ['FIXED','ROLL'].includes(input.decision));
}
export function growthStyleEligible(view) {
  return view?.phase === 'PLAY' && Boolean(view.sheet) && view.growth?.mode === 'CHOOSE' && view.growth.level === 1
    && ['FIGHTER','PALADIN','RANGER'].includes(activeBasis(view));
}
export function fightingStyleDecision(view,verb,input) {
  if (!fightingStyleInput(verb,input)) return false;
  if (!ownsStyle(input)) return true;
  return verb === 'SHEET' ? view?.phase === 'PLAY' && !view.sheet && activeBasis(view) === 'FIGHTER'
    : growthStyleEligible(view);
}
export function validateFightingStyleView(view) {
  if (ownsStyle(view) || Array.isArray(view.company?.heroes) && view.company.heroes.some(ownsStyle)) throw Error('INVALID_RESPONSE');
  if (!ownsStyle(view.sheet)) return;
  const basis = activeBasis(view);
  if (view.phase !== 'PLAY' || !fightingStyleId(view.sheet.fightingStyle)
    || !['FIGHTER','PALADIN','RANGER'].includes(basis)
    || basis !== 'FIGHTER' && view.growth && ![2,3,4,5].includes(view.growth.level)) throw Error('INVALID_RESPONSE');
}
