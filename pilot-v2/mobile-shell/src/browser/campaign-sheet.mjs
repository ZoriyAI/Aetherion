import {speciesSummary,speciesImpact,speciesWords} from './campaign-species.mjs';
import {backgroundSkills} from './campaign-skill-contract.mjs';
import {featureNames} from './hero-feature-names.mjs';
import {concentrationName,spellSlots} from './campaign-check-display.mjs';
import {secondWindAction} from './campaign-wind.mjs';
import {startingMoney,goldInput} from './campaign-purchase.mjs';
import {referenceSheet} from './campaign-reference.mjs';
import {trainingSummary,trainingFields} from './campaign-training.mjs';
import {carriedEquipment} from './campaign-gear.mjs';
import {skills} from './campaign-words.mjs';
import {formKit} from './campaign-forms.mjs';
import {abilityFields} from './campaign-ability-fields.mjs';
import {readySheetChoices} from './campaign-ability-defaults.mjs';
import {standardArrayInput} from './campaign-ability-standard.mjs';
import {readySheetSummary} from './campaign-ability-summary.mjs';
import {sheetHelpText,fieldHint,sheetSkillFields,defenseHelp,originSheetHelp} from './campaign-sheet-help.mjs';
import {fightingStyleId} from './campaign-style-contract.mjs';
import {currentFightingStyle} from './campaign-style.mjs';
const abilities = ['strength','dexterity','constitution','intelligence','wisdom','charisma'];
const armor = ['PADDED','LEATHER','STUDDED_LEATHER','HIDE','CHAIN_SHIRT','SCALE_MAIL','BREASTPLATE','HALF_PLATE','RING_MAIL','CHAIN_MAIL','SPLINT','PLATE'];
const classSkillsByBasis = {
  BARBARIAN:['ANIMAL_HANDLING','ATHLETICS','INTIMIDATION','NATURE','PERCEPTION','SURVIVAL'],
  BARD:skills,
  CLERIC:['HISTORY','INSIGHT','MEDICINE','PERSUASION','RELIGION'],
  DRUID:['ANIMAL_HANDLING','ARCANA','INSIGHT','MEDICINE','NATURE','PERCEPTION','RELIGION','SURVIVAL'],
  FIGHTER:['ACROBATICS','ANIMAL_HANDLING','ATHLETICS','HISTORY','INSIGHT','INTIMIDATION','PERSUASION','PERCEPTION','SURVIVAL'],
  MONK:['ACROBATICS','ATHLETICS','HISTORY','INSIGHT','RELIGION','STEALTH'],
  PALADIN:['ATHLETICS','INSIGHT','INTIMIDATION','MEDICINE','PERSUASION','RELIGION'],
  RANGER:['ANIMAL_HANDLING','ATHLETICS','INSIGHT','INVESTIGATION','NATURE','PERCEPTION','STEALTH','SURVIVAL'],
  ROGUE:['ACROBATICS','ATHLETICS','DECEPTION','INSIGHT','INTIMIDATION','INVESTIGATION','PERCEPTION','PERSUASION','SLEIGHT_OF_HAND','STEALTH'],
  SORCERER:['ARCANA','DECEPTION','INSIGHT','INTIMIDATION','PERSUASION','RELIGION'],
  WARLOCK:['ARCANA','DECEPTION','HISTORY','INTIMIDATION','INVESTIGATION','NATURE','RELIGION'],
  WIZARD:['ARCANA','HISTORY','INSIGHT','INVESTIGATION','MEDICINE','NATURE','RELIGION'],
};
const skillCounts = {BARBARIAN:2,BARD:3,CLERIC:2,DRUID:2,FIGHTER:2,MONK:2,PALADIN:2,RANGER:3,ROGUE:4,SORCERER:2,WARLOCK:2,WIZARD:2};
export function classSkillsFor(basis) {
  if (!Object.hasOwn(classSkillsByBasis,basis)) throw Error('UNKNOWN_CLASS');
  return [...classSkillsByBasis[basis]];
}
export function classSkillCount(basis) { classSkillsFor(basis); return skillCounts[basis]; }
function retainedChoices(values,key,allowed) {
  values[key] = [...new Set(values[key] ?? [])].filter(value => allowed.includes(value));
}
export function sheetInput(values, spellOptions = []) {
  if (!goldInput(values)) throw Error('INVALID_STARTING_GOLD');
  if (Object.hasOwn(values,'fightingStyle') && values.fightingStyle !== '' && !fightingStyleId(values.fightingStyle)) throw Error('INVALID_FIGHTING_STYLE');
  const spells = [...new Set(values.spells ?? [])].filter(id => spellOptions.includes(id));
  if (values.weapon && !['STR','DEX'].includes(values.weaponAbility)) throw Error('INVALID_WEAPON_ABILITY');
  return {...Object.fromEntries(abilities.map(key => [key,Number(values[key])])),...standardArrayInput(values),
    classSkills:values.classSkills ?? [],background:values.background,expertise:values.expertise ?? [],
    armor:values.armor || null,shield:values.shield === true,defense:values.defense,order:values.order,
    ...(Object.keys(values.featureNames ?? {}).length ? {featureNames:values.featureNames} : {}),
    ...(values.classGold === true ? {classGold:true} : {}), ...(values.backgroundGold === true ? {backgroundGold:true} : {}),
    ...(spells.length ? {spells} : {}),
    ...(values.fightingStyle ? {fightingStyle:values.fightingStyle} : {}),
    ...(values.preparedCureWounds === true ? {preparedCureWounds:true} : {}),
    ...(values.masteries?.length ? {masteries:[...new Set(values.masteries)]} : {}),
    ...(values.weapon ? {weapon:values.weapon,weaponAbility:values.weaponAbility} : {})};
}
export function characterSheet(parent, ctx) {
  const {client,state,t,document,send} = ctx;
  const basis = client.view.company.heroes.find(hero => hero.seat === client.view.seat).basis;
  const values = state.sheets[client.view.seat] ??= {...client.view.sheet};
  const kit = formKit(document,t,values);
  currentFightingStyle(parent,{...kit,t},client.view,basis);
  const detail = kit.add(parent,'details');
  detail.open = !client.view.sheet;
  kit.add(detail,'summary',t('sheet'));
  if (client.view.sheet) kit.add(detail,'p',t('sheetHelp'));
  const hero=client.view.company.heroes.find(hero=>hero.seat===client.view.seat);
  const species=speciesSummary(hero,client.view.company.worldTerms,state.locale);
  if(species) {
    const copy=speciesWords[state.locale==='EN'?'EN':'RU'];
    kit.add(detail,'strong',copy.species);kit.add(detail,'p',species,'sheet-species');
    kit.add(detail,'p',speciesImpact(hero,state.locale),'species-impact');
    kit.add(detail,'p',copy.boundary,'species-boundary');
  }
  if (client.view.sheet) featureNames(detail, {client, values, kit, t});
  if (!Object.hasOwn(classSkillsByBasis,basis)) {
    kit.add(detail,'p',t('unknownClass')).setAttribute('role','alert');
    return;
  }
  if (client.view.stats) {
    for (const key of ['hp','ac','proficiency']) {
      kit.add(detail,'strong',t(key));
      kit.add(detail,'p',String(client.view.stats[key]));
    }
  }
  if (Object.hasOwn(client.view,'purseCp')) { kit.add(detail,'strong',t('purseCp')); kit.add(detail,'p',String(client.view.purseCp)); }
  if (client.view.runtime) runtimeSheet(detail,client.view.runtime,kit,t);
  if (client.view.canSecondWind === true) secondWindAction(detail,{...ctx,...kit});
  if (client.view.sheet) equippedWeapon(detail,client.view.equippedWeapon,kit,t);
  if (client.view.preparedCureWounds === true) kit.add(detail,'p',t('preparedCure'));
  if (client.view.selectedSpells?.length) {
    kit.add(detail,'strong',t('selectedSpells'));
    for (const id of client.view.selectedSpells) kit.add(detail,'p',t(id));
  }
  if (client.view.sheet) {
    originSheetHelp(detail,{kit,view:client.view,values:client.view.sheet,basis,locale:state.locale,t});
    referenceSheet(detail,client.view,state.locale,kit,t);
    confirmedSheet(detail,client.view.sheet,kit,t);
    trainingSummary(detail,client.view.training,kit,t);
    carriedEquipment(detail,ctx,kit);
    return;
  }
  readySheetChoices(values,basis,client.view,classSkillsFor(basis),classSkillCount(basis));
  kit.add(detail,'p',sheetHelpText(state.locale).intro,'ready-note');
  const refreshOrigin=originSheetHelp(detail,{kit,view:client.view,values,basis,locale:state.locale,t});
  const {form,readiness} = sheetFields(detail,kit,values,t,basis,client.view.weaponOptions ?? [],state.locale,
    client.view.company.heroes.find(hero=>hero.seat===client.view.seat),client.view.spellOptions??[]);
  if (refreshOrigin) for (const event of ['input','change','click']) form.addEventListener(event,refreshOrigin);
  if (client.view.featureOptions?.length) {
    const optional=kit.add(form,'details');
    optional.id='sheet-feature-names';
    kit.add(optional,'summary',sheetHelpText(state.locale).rename);
    featureNames(optional,{client,values,kit,t});
  }
  startingMoney(form,client.view,values,kit,t);
  preparationField(form,kit,values,t,client.view.canPrepareCure === true);
  spellFields(form,kit,values,t,client.view.spellOptions ?? []);
  trainingFields(form,client.view.training,kit,values,t);
  readiness.update();
  kit.button(form,'saveSheet',null,true);
  form.onsubmit = event => {
    event.preventDefault();
    if (form.reportValidity()) send('SHEET',sheetInput(values,client.view.spellOptions ?? []));
  };
}

function spellFields(form, kit, values, t, options) {
  retainedChoices(values,'spells',options);
  if (!options.length) return;
  const group = kit.add(form,'fieldset');
  kit.add(group,'legend',t('spells'));
  kit.add(group,'p',t('spellChoiceHelp'));
  const inputs = [];
  for (const id of options) {
    const label = kit.add(group,'label','','check');
    const input = kit.add(label,'input');
    input.type = 'checkbox'; input.name = 'spells'; input.value = id; input.checked = values.spells.includes(id);
    inputs.push(input);
    input.onchange = () => { values.spells = inputs.filter(item => item.checked).map(item => item.value); };
    kit.add(label,'span',t(id));
    kit.add(group,'p',t(id + 'Cost'));
  }
}
function preparationField(form, kit, values, t, admitted) {
  if (!admitted) { values.preparedCureWounds = false; return; }
  const label = kit.add(form,'label','','check');
  const input = kit.add(label,'input');
  input.type = 'checkbox'; input.name = 'preparedCureWounds'; input.checked = values.preparedCureWounds === true;
  input.onchange = () => { values.preparedCureWounds = input.checked; };
  kit.add(label,'span',t('prepareCure'));
  kit.add(form,'p',t('cureCost'));
}

function confirmedSheet(detail, sheet, kit, t) {
  for (const key of abilities) {
    kit.add(detail,'strong',t(key));
    kit.add(detail,'p',String(sheet[key]));
  }
  for (const key of ['background','armor','defense','order']) {
    kit.add(detail,'strong',t(key));
    kit.add(detail,'p',t(sheet[key] ?? 'none'));
  }
  for (const key of ['classSkills','expertise']) {
    kit.add(detail,'strong',t(key));
    for (const value of sheet[key]) kit.add(detail,'p',t(value));
  }
  if (sheet.shield) kit.add(detail,'p',t('shield'));
}

function sheetFields(detail, kit, values, t, basis, weaponOptions, locale, hero, spellOptions) {
  const form = kit.add(detail,'form');
  const help=sheetHelpText(locale);
  const readiness=readySheetSummary(form,{kit,values,t,locale,hero,spellOptions,weaponOptions});
  kit.add(form,'p',t('sheetHelp'),'sheet-limits');
  const refreshAbilities = abilityFields(form,{kit,values,t,basis,locale,changed:readiness.changed});
  const background = kit.select(form,'background','background',Object.keys(backgroundSkills).map(key => [key,t(key)]));
  sheetSkillFields(form,{kit,values,t,basis,locale,background,refreshAbilities,allowed:classSkillsFor(basis),count:classSkillCount(basis)});
  const armorChoice=kit.select(form,'armor','armor',[['',t('none')],...armor.map(key => [key,t(key)])],true);
  fieldHint(form,armorChoice,kit,help.armor,'armor');
  weaponFields(form,kit,values,t,weaponOptions,locale);
  const shield = kit.add(form,'label','','check');
  const shieldInput = kit.add(shield,'input');
  shieldInput.type = 'checkbox'; shieldInput.name = 'shield'; shieldInput.checked = values.shield === true;
  shieldInput.onchange = () => { values.shield = shieldInput.checked; };
  kit.add(shield,'span',t('shield'));
  fieldHint(form,shieldInput,kit,help.shield,'shield');
  const defenses = ['STANDARD',...(['BARBARIAN','MONK'].includes(basis) ? [basis] : [])];
  const defenseChoice=kit.select(form,'defense','defense',[['',t('choose')],...defenses.map(key => [key,t(key)])]);
  defenseHelp(form,{kit,values,locale,armorChoice,defenseChoice,shieldInput});
  const orders = basis === 'CLERIC' ? ['PROTECTOR','THAUMATURGE'] : basis === 'DRUID' ? ['WARDEN','MAGICIAN'] : ['NONE'];
  const order=kit.select(form,'order','order',[['',t('choose')],...orders.map(key => [key,t(key)])]);
  if(basis==='CLERIC'||basis==='DRUID')fieldHint(form,order,kit,help.order,'order');
  return {form,readiness};
}

function weaponFields(form, kit, values, t, options,locale) {
  if (values.weapon && !options.some(option => option.id === values.weapon)) {
    values.weapon = ''; values.weaponAbility = '';
  }
  const weapon = kit.select(form,'weapon','weapon',[['',t('unarmed')],...options.map(option => [option.id,t(option.id)])],true);
  kit.add(form,'p',t('weaponHelp'));
  fieldHint(form,weapon,kit,sheetHelpText(locale).weapon,'weapon');
  const choice = kit.add(form,'div');
  const refresh = () => {
    choice.replaceChildren();
    const option = options.find(option => option.id === values.weapon);
    if (!option) { values.weaponAbility = ''; return; }
    if (!['STR',...(option.finesse ? ['DEX'] : [])].includes(values.weaponAbility)) values.weaponAbility = '';
    kit.select(choice,'weaponAbility','weaponAbility',[['',t('choose')],['STR',t('STR')],...(option.finesse ? [['DEX',t('DEX')]] : [])]);
    kit.add(choice,'p',t('weaponGrip'));
  };
  weapon.addEventListener('change',() => { values.weaponAbility = ''; refresh(); });
  refresh();
}

function equippedWeapon(parent, weapon, kit, t) {
  kit.add(parent,'strong',t('weapon'));
  kit.add(parent,'p',t(weapon?.id ?? 'unarmed'));
  if (!weapon) return;
  kit.add(parent,'p',t('weaponGrip'));
  kit.add(parent,'strong',t('weaponAbility'));
  kit.add(parent,'p',t(weapon.ability));
}

function runtimeSheet(parent, runtime, kit, t) {
  const value = (key, text) => { kit.add(parent,'strong',t(key)); kit.add(parent,'p',String(text)); };
  value('currentHp',runtime.currentHp + ' / ' + runtime.maxHp);
  value('tempHp',runtime.tempHp);
  value('deathSuccesses',runtime.death.successes);
  value('deathFailures',runtime.death.failures);
  if (runtime.death.stable) kit.add(parent,'p',t('stable'));
  if (runtime.death.dead) kit.add(parent,'p',t('dead'));
  value('conditions',runtime.conditions.length ? runtime.conditions.map(key => t(key)).join(' · ') : t('none'));
  value('exhaustion',runtime.exhaustion);
  value('concentration',concentrationName(runtime.concentration,t));
  value('movementLeft',runtime.movementLeft);
  value('availableHitDice',runtime.availableHitDice.length ? runtime.availableHitDice.join(' · ') : t('none'));
  value('lastLongRest',runtime.lastLongRest ?? t('none'));
  spellSlots(parent,runtime.slots,kit,t,value);
  for (const resource of runtime.resources) value(resource.pool,resource.left + ' / ' + resource.maximum);
}
