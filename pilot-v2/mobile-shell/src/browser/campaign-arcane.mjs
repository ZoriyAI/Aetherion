import {arcaneDecision} from './campaign-arcane-contract.mjs';

export function arcaneControls(parent,env) {
  const {client,state,add,t,send} = env, view = client.view, offer = view.rest?.arcane;
  if (!offer) { state.arcane = null; return; }
  const identity = view.seat + ':' + view.revision;
  if (state.arcane?.identity !== identity) state.arcane = {identity,values:{}};
  const values = state.arcane.values;
  const form = add(parent,'form'); form.id = 'arcane-form';
  const group = add(form,'fieldset'); add(group,'legend',t('arcaneRecovery'));
  add(group,'p',t('arcaneHelp')).id = 'arcane-help';
  const budget = add(group,'p',t('arcaneBudget') + ' · ' + offer.budget); budget.id = 'arcane-budget';
  const controls = offer.slots.map(slot => {
    const key = String(slot.circle);
    const label = add(group,'label',t('circle') + ' ' + key + ' · ' + t('arcaneUsed') + ' ' + slot.used);
    const control = add(label,'select'); control.id = 'arcane-circle-' + key; control.name = 'circle-' + key;
    for (let n=0;n<=Math.min(slot.used,Math.floor(offer.budget / slot.circle));n++) {
      const option = add(control,'option',String(n)); option.value = String(n);
    }
    control.value = values[key] ?? '0';
    return [key,control];
  });
  const status = add(group,'p'); status.id = 'arcane-cost'; status.setAttribute('role','status');
  const submit = add(form,'button',t('arcaneApply')); submit.type = 'submit'; submit.id = 'arcane-apply';
  submit.setAttribute('aria-describedby','arcane-help arcane-budget arcane-cost');
  const input = () => ({recover:Object.fromEntries(controls.map(([key,control]) => [key,Number(control.value)]).filter(([,n]) => n > 0))});
  const update = () => {
    const selection = input(), cost = Object.entries(selection.recover).reduce((sum,[key,n]) => sum + Number(key) * n,0);
    status.textContent = t('arcaneCost') + ' · ' + cost + ' / ' + offer.budget;
    submit.disabled = !arcaneDecision(view,'REST_FINISH',selection);
  };
  for (const [key,control] of controls) control.onchange = () => { values[key] = control.value; update(); };
  update();
  form.onsubmit = event => { event.preventDefault(); update(); if (!submit.disabled && form.reportValidity()) send('REST_FINISH',input()); };
}
