// SRD 5.2.1 p.21: Standard Array by Class; p.83: background ability choices.
export const abilityKeys = Object.freeze(['strength','dexterity','constitution','intelligence','wisdom','charisma']);
export const standardArray = Object.freeze([15,14,13,12,10,8]);
export const pointBuyCosts = Object.freeze({8:0,9:1,10:2,11:3,12:4,13:5,14:7,15:9});
export const pointBuyBudget = 27;
export function pointBuySpent(base) {
  if (!Array.isArray(base) || base.length!==6 || !base.every(score=>Number.isInteger(score)&&Object.hasOwn(pointBuyCosts,score))) throw Error('INVALID_POINT_BUY');
  return base.reduce((spent,score)=>spent+pointBuyCosts[score],0);
}
function legalDraftBase(draft) {
  if (draft?.generation==='POINT_BUY') return pointBuySpent(draft.base)<=pointBuyBudget;
  return legalStandardBase(draft?.base);
}
export function choosePointBuy(values) {
  if (!legalStandardBase(values.abilityDraft?.base) && values.abilityDraft?.generation!=='POINT_BUY') throw Error('INVALID_POINT_BUY');
  values.abilityDraft.generation='POINT_BUY';applyAbilityScores(values);
}
export function setPointBuyScore(values,key,score) {
  const draft=values.abilityDraft,index=abilityKeys.indexOf(key);
  if (draft?.generation!=='POINT_BUY' || index<0 || !Number.isInteger(score) || !Object.hasOwn(pointBuyCosts,score)) throw Error('INVALID_POINT_BUY');
  const next=[...draft.base];next[index]=score;
  if (pointBuySpent(next)>pointBuyBudget) return false;
  draft.base=next;applyAbilityScores(values);return true;
}
const rows = {
  BARBARIAN:[15,13,14,10,12,8], BARD:[8,14,12,13,10,15], CLERIC:[14,8,13,10,15,12],
  DRUID:[8,12,14,13,15,10], FIGHTER:[15,14,13,8,10,12], MONK:[12,15,13,10,14,8],
  PALADIN:[15,10,13,8,12,14], RANGER:[12,15,13,8,14,10], ROGUE:[12,15,13,14,10,8],
  SORCERER:[10,13,14,8,12,15], WARLOCK:[8,14,13,12,10,15], WIZARD:[8,12,13,15,14,10],
};
export const backgroundAbilities = Object.freeze({
  ACOLYTE:Object.freeze(['intelligence','wisdom','charisma']),
  CRIMINAL:Object.freeze(['dexterity','constitution','intelligence']),
  SAGE:Object.freeze(['constitution','intelligence','wisdom']),
  SOLDIER:Object.freeze(['strength','dexterity','constitution']),
});
const backgrounds = {BARBARIAN:'SOLDIER',BARD:'ACOLYTE',CLERIC:'ACOLYTE',DRUID:'SAGE',FIGHTER:'SOLDIER',MONK:'SOLDIER',
  PALADIN:'SOLDIER',RANGER:'SOLDIER',ROGUE:'CRIMINAL',SORCERER:'ACOLYTE',WARLOCK:'ACOLYTE',WIZARD:'SAGE'};
export function standardScoresFor(basis) {
  if (!Object.hasOwn(rows,basis)) throw Error('UNKNOWN_CLASS');
  return [...rows[basis]];
}
export function standardBackgroundFor(basis) { standardScoresFor(basis); return backgrounds[basis]; }
export function recommendedBonuses(base,background) {
  const allowed = backgroundAbilities[background];
  if (!allowed) throw Error('INVALID_BACKGROUND');
  const ranked = [...allowed].sort((a,b) => base[abilityKeys.indexOf(b)] - base[abilityKeys.indexOf(a)]);
  return {mode:'TWO_ONE',primary:ranked[0],secondary:ranked[1]};
}
export function legalStandardBase(base) {
  return Array.isArray(base) && base.length === 6 && base.every(Number.isInteger)
    && [...base].sort((a,b) => b-a).every((score,index) => score === standardArray[index]);
}
export function abilityBonuses(draft,background) {
  if (!legalDraftBase(draft)) throw Error(draft?.generation==='POINT_BUY'?'INVALID_POINT_BUY':'INVALID_STANDARD_ARRAY');
  const allowed = backgroundAbilities[background];
  if (!allowed) throw Error('INVALID_BACKGROUND');
  const result = Object.fromEntries(abilityKeys.map(key => [key,0]));
  if (draft.mode === 'THREE_ONES') for (const key of allowed) result[key] = 1;
  else if (draft.mode === 'TWO_ONE' && allowed.includes(draft.primary) && allowed.includes(draft.secondary) && draft.primary !== draft.secondary) {
    result[draft.primary] = 2; result[draft.secondary] = 1;
  } else throw Error('INVALID_BACKGROUND_BONUSES');
  return result;
}
export function applyAbilityScores(values) {
  const draft = values.abilityDraft;
  const bonuses = abilityBonuses(draft,values.background);
  abilityKeys.forEach((key,index) => { values[key] = draft.base[index] + bonuses[key]; });
  return bonuses;
}
export function initializeAbilities(values,basis) {
  if (values.abilityDraft?.basis !== basis) {
    const base = standardScoresFor(basis);
    values.background = Object.hasOwn(backgroundAbilities,values.background) ? values.background : standardBackgroundFor(basis);
    values.abilityDraft = {basis,base,generation:'STANDARD',background:values.background,...recommendedBonuses(base,values.background)};
  }
  if (values.abilityDraft.background !== values.background) {
    Object.assign(values.abilityDraft,{background:values.background,...recommendedBonuses(values.abilityDraft.base,values.background)});
  }
  applyAbilityScores(values);
  return values.abilityDraft;
}
export function swapAbilityScore(values,key,score) {
  const index = abilityKeys.indexOf(key), draft = values.abilityDraft;
  if (draft?.generation==='POINT_BUY' || index < 0 || !legalStandardBase(draft?.base) || !standardArray.includes(score)) throw Error('INVALID_STANDARD_ARRAY');
  const other = draft.base.indexOf(score);
  [draft.base[index],draft.base[other]] = [draft.base[other],draft.base[index]];
  applyAbilityScores(values);
}
export function resetAbilityScores(values,basis) {
  const base = standardScoresFor(basis);
  values.abilityDraft = {basis,base,generation:'STANDARD',background:values.background,...recommendedBonuses(base,values.background)};
  applyAbilityScores(values);
}
export function standardArrayInput(values) {
  if (!values.abilityDraft) return {};
  const expected = {...values};
  applyAbilityScores(expected);
  if (abilityKeys.some(key => !Number.isInteger(values[key]) || values[key] !== expected[key] || values[key] > 20)) throw Error('INVALID_ABILITY_SCORES');
  if(values.abilityDraft.generation==='POINT_BUY') {
    if(pointBuySpent(values.abilityDraft.base)!==pointBuyBudget) throw Error('INVALID_POINT_BUY_BUDGET');
    return {pointBuy:[...values.abilityDraft.base]};
  }
  return {standardArray:[...values.abilityDraft.base]};
}
