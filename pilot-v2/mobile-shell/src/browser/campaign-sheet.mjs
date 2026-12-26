import {skills} from './campaign-words.mjs';
import {formKit} from './campaign-forms.mjs';

const abilities = ['strength','dexterity','constitution','intelligence','wisdom','charisma'];
const armor = ['PADDED','LEATHER','STUDDED_LEATHER','HIDE','CHAIN_SHIRT','SCALE_MAIL','BREASTPLATE','HALF_PLATE','RING_MAIL','CHAIN_MAIL','SPLINT','PLATE'];

export function sheetInput(values) {
  return {...Object.fromEntries(abilities.map(key => [key,Number(values[key])])),
    classSkills:values.classSkills ?? [],background:values.background,expertise:values.expertise ?? [],
    armor:values.armor || null,shield:values.shield === true,defense:values.defense,order:values.order};
}

function checks(parent, key, list, kit, values, t) {
  const group = kit.add(parent,'fieldset');
  kit.add(group,'legend',t(key));
  for (const skill of list) {
    const label = kit.add(group,'label','','check');
    const input = kit.add(label,'input');
    input.type = 'checkbox';
    input.name = key;
    input.value = skill;
    input.checked = values[key]?.includes(skill) === true;
    kit.add(label,'span',t(skill));
    input.onchange = () => {
      const chosen = new Set(values[key]);
      if (input.checked) chosen.add(skill); else chosen.delete(skill);
      values[key] = [...chosen];
    };
  }
}

export function characterSheet(parent, ctx) {
  const {client,state,t,document,send} = ctx;
  const basis = client.view.company.heroes.find(hero => hero.seat === client.view.seat).basis;
  const values = state.sheets[client.view.seat] ??= {...client.view.sheet};
  const kit = formKit(document,t,values);
  const detail = kit.add(parent,'details');
  detail.open = !client.view.sheet;
  kit.add(detail,'summary',t('sheet'));
  kit.add(detail,'p',t('sheetHelp'));
  if (client.view.stats) {
    for (const key of ['hp','ac','proficiency']) {
      kit.add(detail,'strong',t(key));
      kit.add(detail,'p',String(client.view.stats[key]));
    }
  }
  if (client.view.sheet) return confirmedSheet(detail,client.view.sheet,kit,t);
  const form = sheetFields(detail,kit,values,t,basis);
  kit.button(form,'saveSheet',null,true);
  form.onsubmit = event => {
    event.preventDefault();
    if (form.reportValidity()) send('SHEET',sheetInput(values));
  };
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

function sheetFields(detail, kit, values, t, basis) {
  const form = kit.add(detail,'form');
  for (const key of abilities) {
    const input = kit.field(form,key,key,{type:'number'});
    input.min = '1'; input.max = '20'; input.step = '1'; input.inputMode = 'numeric';
  }
  kit.select(form,'background','background',[['',t('choose')],...['ACOLYTE','CRIMINAL','SAGE','SOLDIER'].map(key => [key,t(key)])]);
  checks(form,'classSkills',skills,kit,values,t);
  if (basis === 'ROGUE') checks(form,'expertise',skills,kit,values,t);
  kit.select(form,'armor','armor',[['',t('none')],...armor.map(key => [key,t(key)])],true);
  const shield = kit.add(form,'label','','check');
  const shieldInput = kit.add(shield,'input');
  shieldInput.type = 'checkbox'; shieldInput.name = 'shield'; shieldInput.checked = values.shield === true;
  shieldInput.onchange = () => { values.shield = shieldInput.checked; };
  kit.add(shield,'span',t('shield'));
  const defenses = ['STANDARD',...(['BARBARIAN','MONK'].includes(basis) ? [basis] : [])];
  kit.select(form,'defense','defense',[['',t('choose')],...defenses.map(key => [key,t(key)])]);
  const orders = basis === 'CLERIC' ? ['PROTECTOR','THAUMATURGE'] : basis === 'DRUID' ? ['WARDEN','MAGICIAN'] : ['NONE'];
  kit.select(form,'order','order',[['',t('choose')],...orders.map(key => [key,t(key)])]);
  return form;
}
