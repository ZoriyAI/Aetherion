import {equipment} from './campaign-equipment.mjs';
import {fact,personLabel} from './campaign-forms.mjs';
const residentIds = ['resident:opening','resident:second','resident:third'];
const copper = value => Number.isSafeInteger(value) && value >= 0;
export const weaponId = value => typeof value === 'string' && value.startsWith('weapon:')
  && Object.hasOwn(equipment.EN,value) && Object.hasOwn(equipment.RU,value);
const exactKeys = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join(',') === keys;
export function purchaseInput(input) {
  return exactKeys(input,'priceCp,seller,weapon') && residentIds.includes(input.seller)
    && weaponId(input.weapon) && copper(input.priceCp) && input.priceCp > 0;
}
export function purchaseFields(input) {
  return ['seller','weapon','priceCp'].some(key => Object.hasOwn(input,key));
}
export function goldInput(input) {
  return ['classGold','backgroundGold'].every(key => !Object.hasOwn(input,key) || input[key] === true)
    && !(input.classGold === true && (input.weapon || input.armor || input.shield));
}
export function legalPurchase(view, input) {
  const offer = view?.activity;
  return view?.phase === 'PLAY' && offer?.kind === 'BUY' && purchaseInput(input)
    && ['seller','weapon','priceCp'].every(key => offer[key] === input[key])
    && copper(view.purseCp) && view.purseCp >= offer.priceCp;
}
export function validatePurchaseView(view) {
  if (Object.hasOwn(view,'startingGold') && (view.phase !== 'PLAY' || view.sheet
    || !exactKeys(view.startingGold,'backgroundCp,classCp')
    || !copper(view.startingGold.classCp) || !copper(view.startingGold.backgroundCp))) throw Error('INVALID_RESPONSE');
  if (Object.hasOwn(view,'purseCp') && (view.phase !== 'PLAY' || !view.sheet || !copper(view.purseCp))) throw Error('INVALID_RESPONSE');
  const offer = view.activity;
  if (offer?.kind !== 'BUY') {
    if (offer && offer.kind !== 'HIRE' && purchaseFields(offer)) throw Error('INVALID_RESPONSE');
    return;
  }
  const people = view.people ?? (view.world ? [view.world] : []);
  if (view.phase !== 'PLAY' || !view.sheet || !Object.hasOwn(view,'purseCp')
    || !exactKeys(offer,'kind,person,priceCp,seller,weapon')
    || !purchaseInput({seller:offer.seller,weapon:offer.weapon,priceCp:offer.priceCp})
    || typeof offer.person !== 'string' || !offer.person.trim()
    || people[residentIds.indexOf(offer.seller)]?.person !== offer.person
    || view.rest || view.rally || view.pack?.offer || view.plan || view.battle && !view.battle.ended) throw Error('INVALID_RESPONSE');
}
export function purchaseOffer(parent, env) {
  const {client,add,t,button,actions,send} = env;
  const {seller,weapon,priceCp,person} = client.view.activity;
  fact(parent,'seller',personLabel(client.view,person,seller),env); fact(parent,'purchaseWeapon',t(weapon),env);
  fact(parent,'priceCp',priceCp,env); fact(parent,'purseCp',client.view.purseCp,env);
  const enough = client.view.purseCp >= priceCp;
  fact(parent,enough ? 'remainingCp' : 'missingCp',Math.abs(client.view.purseCp - priceCp),env);
  add(parent,'p',t(enough ? 'buyHelp' : 'insufficientFunds')).id = 'purchase-help';
  const input = {seller,weapon,priceCp};
  const confirm = button(actions,'confirmBuy',() => { if (legalPurchase(client.view,input)) send('CONFIRM',input); });
  confirm.disabled = !enough;
  confirm.setAttribute('aria-describedby','purchase-help');
}
export function startingMoney(form, view, values, kit, t) {
  if (!view.startingGold) { delete values.classGold; delete values.backgroundGold; return; }
  const group = kit.add(form,'fieldset');
  kit.add(group,'legend',t('purseCp')); kit.add(group,'p',t('goldHelp'));
  kit.add(group,'p',t('classGoldHelp')).id = 'class-gold-help';
  const controls = {};
  for (const [key,amount] of [['classGold','classCp'],['backgroundGold','backgroundCp']]) {
    fact(group,amount,view.startingGold[amount],{...kit,t});
    const label = kit.add(group,'label','','check');
    const input = kit.add(label,'input'); input.type = 'checkbox'; input.name = key;
    input.checked = values[key] === true; controls[key] = input;
    input.onchange = () => { if (input.checked) values[key] = true; else delete values[key]; update(); };
    kit.add(label,'span',t(key)); input.setAttribute('aria-describedby','class-gold-help');
  }
  const gear = [...form.querySelectorAll('select,input')].filter(input => ['weapon','armor','shield','weaponAbility'].includes(input.name));
  function update() {
    controls.classGold.disabled = values.classGold !== true && Boolean(values.weapon || values.armor || values.shield);
    controls.classGold.setCustomValidity(goldInput(values) ? '' : t('classGoldHelp'));
    for (const input of gear) input.disabled = values.classGold === true;
  }
  for (const input of gear) input.addEventListener('change',update);
  update();
}
