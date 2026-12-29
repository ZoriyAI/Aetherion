import {handsDecision,handsCost} from './campaign-hands-contract.mjs';
import {formKit,personLabel} from './campaign-forms.mjs';
export function handsControls(parent,env) {
  const {client,state,add,t,button} = env, view = client.view, offer = view.layOnHands;
  if (view.handsResult) {
    const result = view.handsResult, summary = add(parent,'section'); summary.id = 'hands-result'; summary.setAttribute('role','status');
    add(summary,'h3',t('LAY_ON_HANDS')); add(summary,'p',result.target);
    add(summary,'p',t('healed') + ': ' + result.healed + ' · ' + t('handsSpent') + ': ' + result.spent);
    add(summary,'p',t(result.cleansed ? 'handsCleansed' : 'handsNotCleansed'));
  }
  if (!offer) { state.hands = null; return; }
  const box = add(parent,'section'); box.id = 'hands-controls';
  add(box,'h3',t('LAY_ON_HANDS'));
  add(box,'p',t('handsLeft') + ': ' + offer.left + ' / ' + offer.maximum).id = 'hands-stock';
  add(box,'p',t('handsCost')).id = 'hands-cost';
  add(box,'p',t(offer.inCombat ? 'handsBattleCost' : 'handsQuietCost')).id = 'hands-timing';
  add(box,'p',t('handsHelp')).id = 'hands-help';
  const identity = view.seat + ':' + view.revision;
  if (state.hands?.identity !== identity) state.hands = {identity,open:false};
  if (!state.hands.open) {
    const open = button(box,'LAY_ON_HANDS',() => { state.hands.open = true; env.draw(); });
    open.id = 'hands-open'; open.disabled = offer.left === 0;
    open.setAttribute('aria-describedby','hands-stock hands-cost hands-timing hands-help'); return;
  }
  handsForm(box,env,state.hands,offer);
}
function handsForm(parent,env,values,offer) {
  const {client,document,t,send} = env, {add,select,field,button} = formKit(document,t,values);
  const form = add(parent,'form'); form.id = 'hands-form';
  const target = select(form,'target','handsTarget',[['',t('handsChoose')],...offer.targets.map(target => [target.id,targetLabel(target,offer.targets,t,client.view)])]);
  target.id = 'hands-target';
  const points = field(form,'points','handsPoints',{type:'number'}); points.id = 'hands-points'; points.min = '0'; points.max = String(offer.left); points.step = '1';
  const label = add(form,'label',t('handsCleanse')), cleanse = add(label,'input');
  cleanse.type = 'checkbox'; cleanse.id = 'hands-cleanse'; cleanse.name = 'cleanse'; cleanse.checked = values.cleanse === true;
  const submit = button(form,'handsSubmit',null,true); submit.id = 'hands-submit';
  submit.setAttribute('aria-describedby','hands-stock hands-cost hands-timing hands-help');
  const input = () => ({target:target.value,points:points.value.trim() === '' ? NaN : Number(points.value),cleanse:cleanse.checked === true});
  const update = () => { values.target = target.value; values.points = points.value; values.cleanse = cleanse.checked === true;
    submit.disabled = !handsDecision(client.view,'LAY_ON_HANDS',input()) || handsCost(input()) > offer.left; };
  target.onchange = points.oninput = cleanse.onchange = update; update();
  button(form,'handsCancel',() => { env.state.hands = null; env.draw(); }).id = 'hands-cancel';
  form.onsubmit = event => { event.preventDefault(); update();
    if (!submit.disabled && form.reportValidity()) send('LAY_ON_HANDS',input()); };
}

function targetLabel(target,targets,t,view) {
  const label = personLabel(view,target.name,target.id);
  if (targets.filter(item => item.name === target.name).length < 2) return label;
  const hero = /^p[1-4]$/.test(target.id);
  if (hero) return target.name + ' · ' + t('handsHero') + ' · ' + t(target.id);
  const order = ['resident:opening','resident:second','resident:third'].indexOf(target.id) + 1;
  return label + ' · ' + t('handsResident') + ' ' + order;
}
