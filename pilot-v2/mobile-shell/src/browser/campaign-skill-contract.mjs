// Shared sheet proficiency rules used by creation and advancement choices.
export const backgroundSkills = {ACOLYTE:['INSIGHT','RELIGION'],CRIMINAL:['SLEIGHT_OF_HAND','STEALTH'],
  SAGE:['ARCANA','HISTORY'],SOLDIER:['ATHLETICS','INTIMIDATION']};
export const proficientSkillsFor = values => [...new Set([...(values?.classSkills ?? []),...(backgroundSkills[values?.background] ?? [])])];
export const scholarSkills = ['ARCANA','HISTORY','INVESTIGATION','MEDICINE','NATURE','RELIGION'];
export const scholarOptionsFor = sheet => proficientSkillsFor(sheet).filter(skill => scholarSkills.includes(skill));
