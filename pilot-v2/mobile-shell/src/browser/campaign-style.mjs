import {fightingStyles,growthStyleEligible} from './campaign-style-contract.mjs';
import {fightingStyleFeedback,fightingStyleStatus,projectedStyleEquipment} from './campaign-style-feedback.mjs';
function styleExplanations(parent,{add,t},prefix,selected = null) {
  for (const id of selected ? [selected] : fightingStyles) {
    add(parent,'strong',t('fightingStyle' + id));
    add(parent,'p',t('fightingStyle' + id + 'Help')).id = prefix + '-' + id;
    if (id === 'GREAT_WEAPON_FIGHTING') add(parent,'p',t('fightingStyleWeaponLimits')).id = prefix + '-limits';
  }
}
function styleChoice(parent,{add,t},values,prefix,{equipment,options,currentStyle,growth}) {
  const group = add(parent,'fieldset'); group.id = prefix;
  add(group,'legend',t('fightingStyle'));
  const label = add(group,'label'), select = add(label,'select');
  select.name = 'fightingStyle'; select.id = prefix + '-select'; select.setAttribute('aria-label',t('fightingStyle'));
  const choices = [['',t(currentStyle ? 'fightingStyleKeep' : 'fightingStyleNone')],
    ...fightingStyles.map(id => [id,t('fightingStyle' + id)])];
  for (const [value,text] of choices) { const option = add(select,'option',text); option.value = value; }
  select.value = values.fightingStyle ?? '';
  const feedback = add(group,'p'); feedback.id = prefix + '-help'; feedback.setAttribute('aria-live','polite');
  const update = () => { feedback.textContent = t(fightingStyleFeedback(values.fightingStyle || currentStyle,equipment(),options)); };
  select.onchange = () => { values.fightingStyle = select.value; update(); };
  const details = add(group,'details'); details.id = prefix + '-details'; details.open = false;
  add(details,'summary',t('fightingStyleDetails'));
  add(details,'p',t(growth ? 'fightingStyleGrowthHelp' : 'fightingStyleSheetHelp'));
  styleExplanations(details,{add,t},prefix);
  select.setAttribute('aria-describedby',feedback.id); update();
  return update;
}
export function sheetStyleChoice(parent,{kit,values,t,basis,weaponOptions}) {
  if (basis !== 'FIGHTER') return null;
  return styleChoice(parent,{...kit,t},values,'sheet-fighting-style',{equipment:() => values,options:weaponOptions,currentStyle:null,growth:false});
}
export function currentFightingStyle(parent,{add,t},view,basis) {
  if (!view.sheet || !['FIGHTER','PALADIN','RANGER'].includes(basis)) return;
  const record = add(parent,'details'); record.id = 'current-fighting-style'; record.open = false;
  const style = view.sheet.fightingStyle;
  const summary = add(record,'summary');
  if (!style) { summary.textContent = t('fightingStyleAbsent'); return; }
  record.setAttribute('data-style',style);
  const feedback = fightingStyleFeedback(style,projectedStyleEquipment(view),view.weaponOptions);
  summary.textContent = t('fightingStyle' + style) + ' · ' + t(fightingStyleStatus(feedback));
  add(record,'p',t(feedback)).id = 'current-style-help';
  styleExplanations(record,{add,t},'current-style',style);
}
export function growthStyleChoice(parent,env) {
  const {client,state,add,t} = env, view = client.view;
  if (!growthStyleEligible(view)) return null;
  let values = {seat:view.seat,revision:view.revision,fightingStyle:''};
  if (state) {
    if (state.growthStyle?.seat === view.seat && state.growthStyle.revision === view.revision) values = state.growthStyle;
    else state.growthStyle = values;
  }
  styleChoice(parent,{add,t},values,'growth-fighting-style',{equipment:() => projectedStyleEquipment(view),
    options:view.weaponOptions,currentStyle:view.sheet.fightingStyle,growth:true});
  return () => values.fightingStyle ? {fightingStyle:values.fightingStyle} : {};
}
