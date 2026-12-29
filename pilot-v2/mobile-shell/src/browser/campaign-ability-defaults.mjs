import {initializeAbilities} from './campaign-ability-standard.mjs';
import {selectedOrigin} from './campaign-origin-rules.mjs';
import {backgroundSkills,proficientSkillsFor} from './campaign-skill-contract.mjs';
const suggestedSkills = {
  BARBARIAN:['PERCEPTION','SURVIVAL'], BARD:['PERFORMANCE','PERSUASION','PERCEPTION'], CLERIC:['MEDICINE','PERSUASION'],
  DRUID:['PERCEPTION','SURVIVAL'], FIGHTER:['PERCEPTION','SURVIVAL'], MONK:['ACROBATICS','STEALTH'],
  PALADIN:['INSIGHT','PERSUASION'], RANGER:['PERCEPTION','STEALTH','SURVIVAL'],
  ROGUE:['PERCEPTION','ACROBATICS','INVESTIGATION','DECEPTION'], SORCERER:['ARCANA','PERSUASION'],
  WARLOCK:['ARCANA','DECEPTION'], WIZARD:['INVESTIGATION','RELIGION'],
};
// Ready equipment choices from the class starting kits; the server still owns admission and derived AC.
const suggestedArmor = {BARBARIAN:'HIDE',BARD:'LEATHER',CLERIC:'CHAIN_MAIL',DRUID:'LEATHER',FIGHTER:'CHAIN_MAIL',MONK:null,
  PALADIN:'CHAIN_MAIL',RANGER:'STUDDED_LEATHER',ROGUE:'LEATHER',SORCERER:null,WARLOCK:'LEATHER',WIZARD:null};
export function readySheetChoices(values,basis,view,allowed,count) {
  const fresh = !Object.hasOwn(values,'classSkills') && !Object.hasOwn(values,'background');
  if (!view.sheet && !Object.hasOwn(values,'background')) {
    const origin=selectedOrigin(view,basis);
    if (origin) values.background=origin.background;
  }
  initializeAbilities(values,basis);
  const background = backgroundSkills[values.background];
  values.classSkills ??= [...suggestedSkills[basis],...allowed].filter((skill,index,list) => allowed.includes(skill)
    && !background.includes(skill) && list.indexOf(skill) === index).slice(0,count);
  values.expertise ??= basis === 'ROGUE' ? proficientSkillsFor(values).slice(0,2) : [];
  values.defense ??= basis === 'MONK' ? 'MONK' : 'STANDARD';
  values.order ??= basis === 'CLERIC' ? 'PROTECTOR' : basis === 'DRUID' ? 'WARDEN' : 'NONE';
  if (!Object.hasOwn(values,'armor')) values.armor = values.classGold ? null : suggestedArmor[basis];
  values.shield ??= false;
  if (fresh && !view.sheet && basis === 'FIGHTER' && !Object.hasOwn(values,'fightingStyle')) values.fightingStyle = 'DEFENSE';
  if (fresh && !Object.hasOwn(values,'weapon') && !values.classGold) {
    const options = view.weaponOptions ?? [];
    const option = values.dexterity > values.strength ? options.find(option => option.finesse) ?? options[0] : options[0];
    values.weapon = option?.id ?? '';
    values.weaponAbility = option ? option.finesse && values.dexterity > values.strength ? 'DEX' : 'STR' : '';
  }
  values.spells ??= fresh ? [...(view.spellOptions ?? [])] : [];
  values.preparedCureWounds ??= fresh && view.canPrepareCure === true;
  values.masteries ??= fresh && view.training ? (view.training.selected.length ? [...view.training.selected] : view.training.options.slice(0,view.training.limit).map(option => option.id)) : [];
}
