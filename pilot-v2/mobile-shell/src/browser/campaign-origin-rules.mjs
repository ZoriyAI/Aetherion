import {abilityKeys,standardScoresFor,recommendedBonuses,abilityBonuses} from './campaign-ability-standard.mjs';
import {backgroundSkills} from './campaign-skill-contract.mjs';
// SRD 5.2.1 skill abilities, only for the four supported training backgrounds.
const skillAbilities = {INSIGHT:'wisdom',RELIGION:'intelligence',SLEIGHT_OF_HAND:'dexterity',STEALTH:'dexterity',
  ARCANA:'intelligence',HISTORY:'intelligence',ATHLETICS:'strength',INTIMIDATION:'charisma'};
const modifier = score => Math.floor((score-10)/2);
export function originOptions(setting,basis) {
  if (!setting?.origins) return [];
  const base=standardScoresFor(basis),primary=abilityKeys[base.indexOf(Math.max(...base))];
  return setting.origins.map((origin,index)=>{
    const bonuses=abilityBonuses({base,...recommendedBonuses(base,origin.background)},origin.background);
    const skills=[...backgroundSkills[origin.background]];
    const primaryIndex=abilityKeys.indexOf(primary);
    const primaryGain=modifier(base[primaryIndex]+bonuses[primary])-modifier(base[primaryIndex]);
    // Favor the class's strongest standard ability, then its other strong abilities,
    // then the actual two proficient check modifiers. Names never enter this calculation.
    const score=primaryGain*10000+bonuses[primary]*1000
      +abilityKeys.reduce((sum,key,i)=>sum+(base[i]-7)*bonuses[key],0)*10
      +skills.reduce((sum,skill)=>sum+modifier(base[abilityKeys.indexOf(skillAbilities[skill])]+bonuses[skillAbilities[skill]])+2,0);
    return {...origin,people:setting.peoples[index],bonuses,skills,primary,score};
  }).sort((a,b)=>b.score-a.score);
}
export function selectedOrigin(view,basis) {
  const hero=view.company?.heroes?.find(hero=>hero.seat===view.seat);
  if (!hero?.originId) return null;
  return originOptions(view.company?.worldTerms?.setting,basis).find(origin=>origin.id===hero.originId)??null;
}
