// ADR-0133: the server owns legal ASI options, all HP gains and defence projections.
import {checkDevelopment} from './campaign-check-display.mjs';
const abilities = ['STR','DEX','CON','INT','WIS','CHA'];
const exact = (value,keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join(',') === keys;
const positive = value => Number.isSafeInteger(value) && value > 0;
const pair = value => Array.isArray(value) && value.length === 2
  && abilities.includes(value[0]) && abilities.includes(value[1]) && abilities.indexOf(value[0]) <= abilities.indexOf(value[1]);
const samePair = (a,b) => a[0] === b[0] && a[1] === b[1];
export function fourthInput(input) {
  return exact(input,'abilities,decision') && ['FIXED','ROLL'].includes(input.decision) && pair(input.abilities);
}
export function fourthDecision(g,input) {
  const fourth = g.fourth;
  if (g.level !== 3 || !fourth) return false;
  return input.decision === 'REVIEW' ? exact(input,'decision') && fourth.mode === 'REVIEW'
    : fourthInput(input) && fourth.mode === 'CHOOSE' && fourth.options.some(option => samePair(option.abilities,input.abilities));
}
function optionValid(option,die) {
  const scores = value => Array.isArray(value) && value.length === 2 && value.every(score => positive(score) && score <= 20);
  return exact(option,'abilities,armorClass,fixedGain,rollGains,scoresAfter,scoresBefore') && pair(option.abilities)
    && scores(option.scoresBefore) && scores(option.scoresAfter)
    && (option.abilities[0] !== option.abilities[1]
      || option.scoresBefore[0] === option.scoresBefore[1] && option.scoresAfter[0] === option.scoresAfter[1])
    && positive(option.fixedGain) && Array.isArray(option.rollGains) && option.rollGains.length === die
    && Array.from(option.rollGains).every(positive) && positive(option.armorClass);
}
export function validateFourth(view,g,idle) {
  if (!Object.hasOwn(g,'fourth')) { if (g.level === 4) throw Error('INVALID_RESPONSE'); return; }
  const f = g.fourth;
  if (g.level < 3 || g.mode !== 'EARNED' || !exact(f,'evidence,face,gain,mode,options')
    || !['WAIT','REVIEW','LOCKED','CHOOSE','EARNED'].includes(f.mode)
    || !Array.isArray(f.options) || f.options.some(option => !optionValid(option,g.die))
    || new Set(f.options.map(option => option.abilities.join(','))).size !== f.options.length
    || (f.mode === 'EARNED') !== (g.level === 4)
    || (['CHOOSE','EARNED'].includes(f.mode) ? typeof f.evidence !== 'string' || !f.evidence.trim() : f.evidence !== null)
    || ['WAIT','REVIEW','CHOOSE'].includes(f.mode) && !idle) throw Error('INVALID_RESPONSE');
  if (f.mode !== 'EARNED') {
    if (f.face !== null || f.gain !== null) throw Error('INVALID_RESPONSE');
    return;
  }
  const option = f.options[0];
  if (f.options.length !== 1 || !positive(f.gain)
    || (f.face === null ? f.gain !== option.fixedGain
      : !Number.isSafeInteger(f.face) || f.face < 1 || f.face > g.die || f.gain !== option.rollGains[f.face - 1])) throw Error('INVALID_RESPONSE');
}
function describeOption(parent,option,{add,t}) {
  for (const index of option.abilities[0] === option.abilities[1] ? [0] : [0,1]) {
    const line = add(parent,'p'); add(line,'strong',t(option.abilities[index]));
    add(line,'span',' · ' + option.scoresBefore[index] + ' → ' + option.scoresAfter[index]);
  }
  add(parent,'p',t('growthFixedOffer') + ': +' + option.fixedGain);
  add(parent,'p',t('growthFourthArmor') + ': ' + option.armorClass);
}
export function fourthRecord(parent,env,g) {
  const {add,t,button,actions,send} = env, f = g.fourth;
  const record = add(parent,'section'); record.id = 'growth-fourth'; record.setAttribute('data-mode',f.mode);
  add(record,'h3',t('growthFourthTitle'));
  const unavailable = f.mode === 'CHOOSE' && f.options.length === 0;
  if (!unavailable) add(record,'p',t('growthFourth' + f.mode)).setAttribute('role','status');
  if (f.evidence !== null) {
    add(record,'strong',t('growthEvidence'));
    add(record,'blockquote',checkDevelopment(f.evidence,t)).id = 'growth-fourth-evidence';
  }
  if (f.mode === 'REVIEW') {
    const review = button(actions,'growthReview',() => send('GROWTH',{decision:'REVIEW'}));
    review.setAttribute('data-action','growth-fourth-review'); review.setAttribute('aria-describedby','growth-fourth');
  }
  if (f.mode === 'CHOOSE' && !unavailable) fourthChoice(record,env,g);
  if (f.mode === 'EARNED') {
    const result = add(record,'section'); result.id = 'growth-fourth-result';
    add(result,'strong',t('growthFourthChoice')); describeOption(result,f.options[0],env);
    add(result,'p',t(f.face === null ? 'growthFixedResult' : 'growthRollResult'));
    if (f.face !== null) add(result,'p',t('growthFace') + ': ' + f.face);
    add(result,'p',t('growthGain') + ': +' + f.gain);
    add(result,'p',t('growthResultPreserved'));
  }
  if (f.options.length === 0) add(record,'p',t('growthFourthEmpty'));
}
function fourthChoice(parent,env,g) {
  const {add,t,button,actions,send} = env, f = g.fourth;
  const group = add(parent,'fieldset'); group.id = 'growth-fourth-choice';
  add(group,'legend',t('growthFourthChoice'));
  add(group,'p',t('growthFourthHelp')).id = 'growth-fourth-help';
  const step = add(group,'p'); step.id = 'growth-fourth-step'; step.setAttribute('role','status'); step.setAttribute('aria-live','polite');
  let first = null, selected = null;
  const firstSummary = add(group,'div'); firstSummary.id = 'growth-fourth-first-summary';
  const firstName = add(firstSummary,'strong');
  const firstChoices = add(group,'div'); firstChoices.id = 'growth-fourth-first-choices';
  const partnerChoices = add(group,'div'); partnerChoices.id = 'growth-fourth-partners';
  add(partnerChoices,'p',t('growthFourthPartnerHelp'));
  const optionFor = second => f.options.find(option => option.abilities[0] === first && option.abilities[1] === second
    || option.abilities[1] === first && option.abilities[0] === second);
  const radioChoice = (container,name,key) => {
    const label = add(container,'label','','check'), radio = add(label,'input');
    radio.type = 'radio'; radio.name = name; radio.value = key; radio.checked = false;
    radio.setAttribute('aria-describedby','growth-fourth-help');
    const description = add(label,'span'); add(description,'strong',t(key));
    return {radio,description};
  };
  const firstRadios = abilities.map(key => {
    const {radio,description} = radioChoice(firstChoices,'growthFirstAbility',key);
    radio.disabled = !f.options.some(option => option.abilities.includes(key));
    add(description,'span',' — ' + t('growthFourthHelp' + key));
    radio.onchange = () => { if (!radio.disabled) { first = key; selected = null; update(); } };
    return radio;
  });
  const partners = abilities.map(key => {
    const {radio,description} = radioChoice(partnerChoices,'growthSecondAbility',key), effect = add(description,'span');
    radio.onchange = () => { const option = optionFor(key); if (option) { selected = option; update(); } };
    return {radio,effect};
  });
  const changeFirst = button(firstSummary,'growthFourthChangeFirst',() => { first = null; selected = null; update(); });
  changeFirst.id = 'growth-fourth-change-first'; changeFirst.className = 'secondary';
  const changeSecond = button(group,'growthFourthChangeSecond',() => { selected = null; update(); });
  changeSecond.id = 'growth-fourth-change-second'; changeSecond.className = 'secondary';
  const preview = add(parent,'section'); preview.id = 'growth-fourth-preview'; preview.setAttribute('aria-live','polite');
  const clear = button(parent,'growthFourthClear',() => { first = null; selected = null; update(); });
  clear.id = 'growth-fourth-clear'; clear.className = 'secondary';
  const control = decision => {
    const node = button(actions,decision === 'FIXED' ? 'growthThirdFixed' : 'growthThirdRoll',() => {
      if (selected) send('GROWTH',{decision,abilities:[...selected.abilities]});
    });
    node.setAttribute('data-action','growth-fourth-' + decision.toLowerCase());
    node.setAttribute('aria-describedby','growth-hero growth-fourth-step growth-fourth-preview'); return node;
  };
  const controls = [control('FIXED'),control('ROLL')];
  const update = () => {
    for (const control of controls) control.disabled = selected === null;
    firstChoices.hidden = first !== null; firstSummary.hidden = first === null;
    firstName.textContent = first === null ? '' : t('growthFourthFirst') + ': ' + t(first);
    partnerChoices.hidden = first === null || selected !== null; changeSecond.hidden = selected === null;
    for (const radio of firstRadios) radio.checked = radio.value === first;
    for (const {radio,effect} of partners) {
      radio.checked = selected !== null && optionFor(radio.value) === selected;
      radio.disabled = !optionFor(radio.value);
      effect.textContent = ' — ' + t(first === radio.value ? 'growthFourthSame' : 'growthFourthSplit');
    }
    clear.hidden = first === null; preview.hidden = selected === null; preview.textContent = '';
    step.textContent = t(selected ? 'growthFourthReady' : first ? 'growthFourthPartner' : 'growthFourthPending');
    if (!selected) return;
    add(preview,'h4',t('growthFourthPreview')); describeOption(preview,selected,env);
    add(preview,'p',t('growthRollOffer') + ': ' + t('oneDie') + g.die);
    const detail = add(preview,'details'); detail.id = 'growth-fourth-roll-table';
    add(detail,'summary',t('growthRollTable'));
    const table = add(detail,'table'), head = add(table,'tr'); add(head,'th',t('growthFace')); add(head,'th',t('growthGain'));
    for (const [index,gain] of selected.rollGains.entries()) {
      const row = add(table,'tr'); add(row,'td',String(index + 1)); add(row,'td','+' + gain);
    }
  };
  add(parent,'p',t('growthPreserved')); add(parent,'p',t('growthDefer'),'hint'); update();
}
