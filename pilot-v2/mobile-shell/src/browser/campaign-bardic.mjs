import {fontControls} from './campaign-font.mjs';
import {bardicDecision} from './campaign-bardic-contract.mjs';
import {formKit} from './campaign-forms.mjs';

export function bardicControls(parent,env) {
  fontControls(parent,env);
  const {client,state,add,t,button} = env, view = client.view;
  for (const [kind,value] of [['grant',view.bardicGrant],['held',view.bardicDie]]) {
    if (!value) continue;
    const status = add(parent,'section'); status.id = 'bardic-' + kind; status.setAttribute('role','status');
    add(status,'h3',t('BARDIC_INSPIRATION'));
    if (kind === 'grant') {
      const hero = view.company.heroes.find(hero => hero.seat === value.target);
      add(status,'p',t('bardicGranted') + ' · ' + hero.character);
    } else add(status,'p',t('bardicHeld'));
    add(status,'p',t('bardicDie') + ' · ' + t('oneDie') + value.sides);
    add(status,'p',t('bardicExpires') + ' · ' + Math.ceil((value.expiresAt - view.minute * 60) / 60));
  }
  if (view.bardicResult) {
    const result = add(parent,'section'); result.id = 'bardic-result'; result.setAttribute('role','status');
    add(result,'h3',t('BARDIC_INSPIRATION'));
    add(result,'p',t('die') + ' +' + view.bardicResult.face);
    add(result,'p',t(view.bardicResult.success ? 'success' : 'failure'));
  }
  if (!view.canBardicTargets?.length) { state.bardic = null; return; }
  const box = add(parent,'section'); box.id = 'bardic-controls';
  add(box,'h3',t('BARDIC_INSPIRATION'));
  const pool = view.runtime.resources.find(pool => pool.pool === 'BARDIC_INSPIRATION');
  add(box,'p',t('bardicLeft') + ' · ' + pool.left + ' / ' + pool.maximum).id = 'bardic-stock';
  add(box,'p',t('bardicCost')).id = 'bardic-cost';
  add(box,'p',t('bardicHelp')).id = 'bardic-help';
  const identity = view.seat + ':' + view.revision;
  if (state.bardic?.identity !== identity) state.bardic = {identity,open:false};
  if (!state.bardic.open) {
    const open = button(box,'BARDIC_INSPIRATION',() => { state.bardic.open = true; env.draw(); });
    open.id = 'bardic-open'; open.setAttribute('aria-describedby','bardic-stock bardic-cost bardic-help');
    return;
  }
  const {add:make,select,button:formButton} = formKit(env.document,t,state.bardic);
  const form = make(box,'form'); form.id = 'bardic-form';
  const targets = view.canBardicTargets;
  const label = target => targets.filter(t => t.name === target.name).length > 1
    ? target.name + ' · ' + t(target.id) : target.name;
  const target = select(form,'target','bardicTarget',[['',t('bardicChoose')],...targets.map(v => [v.id,label(v)])]);
  target.id = 'bardic-target';
  const wrap = make(form,'label',t('bardicPerceive')), check = make(wrap,'input');
  check.type = 'checkbox'; check.id = 'bardic-perceive'; check.checked = state.bardic.perceivableAndWithin60Feet === true;
  const submit = formButton(form,'bardicSubmit',null,true); submit.id = 'bardic-submit';
  submit.setAttribute('aria-describedby','bardic-stock bardic-cost bardic-help');
  const input = () => ({target:target.value,perceivableAndWithin60Feet:check.checked === true});
  const update = () => {
    state.bardic.target = target.value;
    state.bardic.perceivableAndWithin60Feet = check.checked === true;
    submit.disabled = !bardicDecision(view,'BARDIC_INSPIRATION',input());
  };
  target.onchange = check.onchange = update; update();
  formButton(form,'handsCancel',() => { state.bardic = null; env.draw(); }).id = 'bardic-cancel';
  form.onsubmit = event => { event.preventDefault(); update();
    if (!submit.disabled && form.reportValidity()) env.send('BARDIC_INSPIRATION',input()); };
}

export function bardicOffer(parent,{client,add,t,button,actions,send}) {
  const view = client.view, box = add(parent,'section'); box.id = 'bardic-offer';
  add(box,'h3',t('BARDIC_INSPIRATION'));
  add(box,'p',t('bardicPending')).setAttribute('role','status');
  add(box,'p',t('bardicDie') + ' · ' + t('oneDie') + view.bardicOffer.sides).id = 'bardic-die';
  if (view.bardicOffer.kind === 'ATTACK') {
    add(box,'p',t('bardicAttack') + ' · ' + t('dc') + ' ' + view.bardicOffer.dc);
    add(box,'p',t('die') + ' ' + view.bardicOffer.roll + ' · ' + t('total') + ' ' + view.bardicOffer.total).id = 'bardic-total';
  } else {
    add(box,'p',t('skill') + ': ' + t(view.plan.skill) + ' · ' + t('dc') + ' ' + view.plan.dc);
    add(box,'p',t('dice') + ' ' + view.bardicOffer.dice.join(' · ') + ' · ' + t('die') + ' ' + view.bardicOffer.roll
      + ' · ' + t('total') + ' ' + view.bardicOffer.total).id = 'bardic-total';
  }
  add(box,'p',t('bardicDecisionHelp')).id = 'bardic-decision-help';
  for (const [key,use] of [['bardicUse',true],['bardicDecline',false]]) {
    const control = button(actions,key,() => send('BARDIC_DECISION',{use}));
    control.id = use ? 'bardic-use' : 'bardic-decline';
    control.setAttribute('aria-describedby','bardic-die bardic-total bardic-decision-help');
  }
}
