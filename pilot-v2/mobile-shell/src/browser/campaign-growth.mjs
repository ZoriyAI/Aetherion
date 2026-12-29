import {scholarSkills,scholarOptionsFor} from './campaign-skill-contract.mjs';
import {checkDevelopment} from './campaign-check-display.mjs';
import {skills,classes} from './campaign-words.mjs';
import {fightingStyleInput,fightingStyleDecision} from './campaign-style-contract.mjs';
import {growthStyleChoice} from './campaign-style.mjs';
import {growthWords} from './campaign-growth-words.mjs';
import {fifthDecision,validateFifth,fifthRecord} from './campaign-fifth-growth.mjs';
import {fourthInput,fourthDecision,validateFourth,fourthRecord} from './campaign-fourth-growth.mjs';
// ADR-0127: the third award retains the first award fields and requires an explicit subclass.
const subclassId = value => typeof value === 'string' && ['RU','EN'].every(locale =>
  Object.hasOwn(growthWords[locale],'growthSubclass' + value) && Object.hasOwn(growthWords[locale],'growthSubclass' + value + 'Help'));
const positive = value => Number.isSafeInteger(value) && value > 0;
// ADR-0081: the server evaluates public achievements and owns every HP roll.
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join(',') === keys;
const named = value => typeof value === 'string' && Boolean(value.trim());
export function growthInput(input) {
  if (Object.hasOwn(input ?? {},'abilities')) return fourthInput(input);
  if (Object.hasOwn(input ?? {},'subclass')) return exact(input,'decision,subclass')
    && ['FIXED','ROLL'].includes(input.decision) && subclassId(input.subclass);
  if (input?.decision === 'SCHOLAR') return exact(input,'decision,skill') && scholarSkills.includes(input.skill);
  if (input?.decision === 'EXPERTISE') return exact(input,'decision,skills') && skillList(input.skills,2,2);
  return fightingStyleInput('GROWTH',input) && exact(input,Object.hasOwn(input ?? {},'fightingStyle') ? 'decision,fightingStyle' : 'decision')
    && ['REVIEW','FIXED','ROLL'].includes(input.decision);
}
function skillList(values,min,max) {
  return Array.isArray(values) && values.length >= min && values.length <= max
    && new Set(values).size === values.length && values.every(value => skills.includes(value));
}
function idle(view) {
  return view?.phase === 'PLAY' && view.sheet && !view.finale && !view.pending && !view.plan
    && !view.activity && !view.rest && !view.rally && !view.parley && !view.pack?.offer
    && (!view.battle || view.battle.ended) && (!view.runtime || view.runtime.currentHp > 0 && !view.runtime.death.dead);
}
export function growthDecision(view, verb, input) {
  if (verb !== 'GROWTH') return true;
  if (!growthInput(input) || !idle(view) || !fightingStyleDecision(view,verb,input)) return false;
  if (input.decision === 'SCHOLAR') return view.growth?.mode === 'EARNED'
    && view.company?.heroes?.find(hero => hero.seat === view.seat)?.basis === 'WIZARD'
    && view.growth.scholarOptions?.includes(input.skill) === true && scholarOptionsFor(view.sheet).includes(input.skill);
  if (input.decision === 'EXPERTISE') return view.growth?.mode === 'EARNED'
    && input.skills.every(skill => view.growth.expertiseOptions?.includes(skill));
  const g = view.growth, third = g?.third;
  if (g?.level >= 4) return fifthDecision(g,input);
  if (g?.level === 3) return fourthDecision(g,input);
  if (g?.level === 2 && third) {
    if (third.basis !== activeBasis(view) || !classes.includes(third.basis) || !subclassId(third.subclass)) return false;
    return input.decision === 'REVIEW' ? third.mode === 'REVIEW' : third.mode === 'CHOOSE' && input.subclass === third.subclass;
  }
  return !Object.hasOwn(input,'subclass') && !Object.hasOwn(input,'abilities') && (input.decision === 'REVIEW' ? g?.mode === 'REVIEW' : g?.mode === 'CHOOSE');
}
const activeBasis = view => view.company?.heroes?.find(hero => hero.seat === view.seat)?.basis;
function validGain(award,die,fixedGain,rollGains = null) {
  if (!positive(award.gain)) return false;
  if (award.face === null) return award.gain === fixedGain;
  return Number.isSafeInteger(award.face) && award.face >= 1 && award.face <= die
    && (rollGains === null || award.gain === rollGains[award.face - 1]);
}
function validateThird(view,g) {
  if (!Object.hasOwn(g,'third')) { if (g.level >= 3) throw Error('INVALID_RESPONSE'); return; }
  const third = g.third;
  if (g.level < 2 || g.mode !== 'EARNED' || !exact(third,'basis,evidence,face,fixedGain,gain,mode,rollGains,subclass')
    || third.basis !== activeBasis(view) || !classes.includes(third.basis) || !subclassId(third.subclass) || !positive(third.fixedGain)
    || !Array.isArray(third.rollGains) || third.rollGains.length !== g.die
    || Array.from(third.rollGains).some(value => !positive(value)) || !['WAIT','LOCKED','REVIEW','CHOOSE','EARNED'].includes(third.mode)
    || (third.mode === 'EARNED') !== (g.level >= 3)
    || (['CHOOSE','EARNED'].includes(third.mode) ? !named(third.evidence) : third.evidence !== null)
    || (third.mode === 'EARNED' ? !validGain(third,g.die,third.fixedGain,third.rollGains) : third.face !== null || third.gain !== null)
    || ['WAIT','REVIEW','CHOOSE'].includes(third.mode) && !idle(view)) throw Error('INVALID_RESPONSE');
}
export function validateGrowthView(view) {
  if (!Object.hasOwn(view,'growth')) return;
  const g = view.growth;
  const options = g?.expertiseOptions, chosen = g?.expertiseChosen;
  const scholarOptions = g?.scholarOptions, scholarChosen = g?.scholarChosen;
  const extras = ['expertiseOptions','expertiseChosen','scholarOptions','scholarChosen'].filter(key => g?.[key] !== undefined);
  const extra = extras.map(key => ',' + key).join('');
  const wizard = view.company?.heroes?.find(hero => hero.seat === view.seat)?.basis === 'WIZARD';
  const eligible = wizard && view.sheet ? scholarOptionsFor(view.sheet) : [];
  if (extras.length > 1 || (scholarOptions !== undefined || scholarChosen !== undefined)
    && (!wizard || g.mode !== 'EARNED' || !eligible.length
      || scholarOptions !== undefined && (!Array.isArray(scholarOptions) || scholarOptions.length !== eligible.length
        || new Set(scholarOptions).size !== scholarOptions.length || scholarOptions.some(skill => !eligible.includes(skill)))
      || scholarChosen !== undefined && !eligible.includes(scholarChosen))) throw Error('INVALID_RESPONSE');
  const keys = ('die,evidence,face,fixedGain,gain,level,mode,modifier' + extra + (Object.hasOwn(g ?? {},'third') ? ',third' : '') + (Object.hasOwn(g ?? {},'fourth') ? ',fourth' : '') + (Object.hasOwn(g ?? {},'fifth') ? ',fifth' : '') + (Object.hasOwn(g ?? {},'rollGains') ? ',rollGains' : '')).split(',').sort().join(',');
  if (view.phase !== 'PLAY' || !view.sheet || view.finale
    || !exact(g,keys) || options !== undefined && (g.mode !== 'EARNED' || !skillList(options,2,18))
    || chosen !== undefined && (g.mode !== 'EARNED' || !skillList(chosen,2,2))
    || ![1,2,3,4,5].includes(g.level) || !['REVIEW','WAIT','CHOOSE','EARNED','LOCKED'].includes(g.mode)
    || ![6,8,10,12].includes(g.die) || !Number.isSafeInteger(g.modifier) || g.modifier < -5 || g.modifier > 5
    || Object.hasOwn(g,'rollGains') && (!Array.isArray(g.rollGains) || g.rollGains.length !== g.die
      || Array.from(g.rollGains).some(value => !positive(value)))
    || !positive(g.fixedGain)
    || !(g.evidence === null || named(g.evidence))) throw Error('INVALID_RESPONSE');
  if (g.mode === 'EARNED') {
    if (g.level < 2 || !named(g.evidence) || !validGain(g,g.die,g.fixedGain,g.rollGains ?? null)) throw Error('INVALID_RESPONSE');
  } else if (g.level !== 1 || g.face !== null || g.gain !== null
    || ['REVIEW','WAIT'].includes(g.mode) && g.evidence !== null
    || g.mode === 'CHOOSE' && !named(g.evidence)) throw Error('INVALID_RESPONSE');
  if (['REVIEW','WAIT','CHOOSE'].includes(g.mode) && !idle(view)) throw Error('INVALID_RESPONSE');
  validateThird(view,g);
  validateFourth(view,g,idle(view));
  validateFifth(g,idle(view));
}
export function growthRecord(parent,env) {
  const {client,add,t} = env;
  const g = client.view.growth;
  if (!g || client.view.phase !== 'PLAY') return;
  const record = add(parent,'section'); record.id = 'growth-record'; record.setAttribute('data-mode',g.mode);
  add(record,'h3',t('growthTitle'));
  const hero = client.view.company.heroes.find(hero => hero.seat === client.view.seat);
  add(record,'p',hero.character).id = 'growth-hero';
  add(record,'p',t('growthLevel') + ': ' + g.level);
  if (g.third) add(record,'h4',t('growthFirstAward'));
  add(record,'p',t('growth' + g.mode)).setAttribute('role','status');
  if (g.evidence !== null) {
    add(record,'strong',t('growthEvidence'));
    add(record,'blockquote',checkDevelopment(g.evidence,t)).id = 'growth-evidence';
  }
  if (g.mode === 'REVIEW') growthButton(env,'review','growthReview','REVIEW');
  if (g.mode === 'CHOOSE') growthChoice(record,env,g);
  if (g.mode === 'EARNED') {
    const result = add(record,'section'); result.id = 'growth-result';
    add(result,'strong',t(g.face === null ? 'growthFixedResult' : 'growthRollResult'));
    if (g.face !== null) add(result,'p',t('growthFace') + ': ' + g.face);
    add(result,'p',t('growthGain') + ': +' + g.gain);
    add(result,'p',t('growthResultPreserved'));
    if (g.expertiseChosen) add(result,'p',t('growthExpertise') + ': ' + g.expertiseChosen.map(t).join(', '));
    if (g.expertiseOptions && idle(client.view)) expertiseForm(record,env,g.expertiseOptions,'EXPERTISE');
    if (g.scholarChosen) add(result,'p',t('growthScholar') + ': ' + t(g.scholarChosen));
    if (g.scholarOptions?.length && idle(client.view)) expertiseForm(record,env,g.scholarOptions,'SCHOLAR');
  }
  if (g.third) thirdRecord(record,env,g);
  if (g.fourth) fourthRecord(record,env,g);
  if (g.fifth) fifthRecord(record,{...env,growthAllowed:input => growthDecision(client.view,'GROWTH',input)},g);
  add(record,'p',t('growthBoundary'),'hint');
}
function thirdRecord(parent,env,g) {
  const {add,t} = env, third = g.third;
  const record = add(parent,'section'); record.id = 'growth-third'; record.setAttribute('data-mode',third.mode);
  add(record,'h3',t('growthThirdTitle'));
  const choiceInput = third.mode === 'CHOOSE' ? subclassChoice(record,env,third) : null;
  add(record,'p',t('class' + activeBasis(env.client.view)));
  add(record,'p',t('growthThird' + third.mode)).setAttribute('role','status');
  if (!choiceInput) add(record,'strong',t('growthSubclass' + third.subclass));
  add(record,'p',t('growthSubclass' + third.subclass + 'Help'));
  if (third.evidence !== null) {
    add(record,'strong',t('growthEvidence'));
    add(record,'blockquote',checkDevelopment(third.evidence,t)).id = 'growth-third-evidence';
  }
  if (third.mode === 'REVIEW') growthButton(env,'third-review','growthReview','REVIEW');
  if (third.mode === 'CHOOSE') growthChoice(record,env,g,third,choiceInput);
  if (third.mode === 'EARNED') {
    const result = add(record,'section'); result.id = 'growth-third-result';
    add(result,'strong',t(third.face === null ? 'growthFixedResult' : 'growthRollResult'));
    if (third.face !== null) add(result,'p',t('growthFace') + ': ' + third.face);
    add(result,'p',t('growthGain') + ': +' + third.gain);
    add(result,'p',t('growthResultPreserved'));
  }
}
function expertiseForm(parent,env,options,decision) {
  const {add,button,t,send,client} = env;
  const form = add(parent,'form'), group = add(form,'fieldset');
  const scholar = decision === 'SCHOLAR';
  form.id = scholar ? 'scholar-form' : 'bard-expertise-form';
  add(group,'legend',t(scholar ? 'growthScholar' : 'growthExpertise'));
  add(group,'p',t(scholar ? 'growthScholarHelp' : 'growthExpertiseHelp'));
  const inputs = options.map(skill => {
    const label = add(group,'label','','check'), input = add(label,'input');
    input.type = scholar ? 'radio' : 'checkbox'; input.name = scholar ? 'scholarSkill' : 'expertiseSkill'; input.value = skill;
    add(label,'span',t(skill));
    return input;
  });
  const submit = button(form,scholar ? 'growthScholarSave' : 'growthExpertiseSave',null,true);
  const selected = () => inputs.filter(input => input.checked).map(input => input.value);
  const input = () => scholar ? {decision,skill:selected().length === 1 ? selected()[0] : ''} : {decision,skills:selected()};
  const update = () => { submit.disabled = !growthDecision(client.view,'GROWTH',input()); };
  for (const input of inputs) input.onchange = update;
  update();
  form.onsubmit = event => { event.preventDefault(); update(); if (!submit.disabled) send('GROWTH',input()); };
}
function growthChoice(parent,env,g,third = null,choiceInput = null) {
  const {add,t} = env;
  const fixedGain = third ? third.fixedGain : g.fixedGain;
  add(parent,'p',t(third ? 'growthThirdChoiceHelp' : 'growthChoiceHelp')).id = 'growth-choice-help';
  add(parent,'p',t('growthFixedOffer') + ': +' + fixedGain);
  const roll = t('oneDie') + g.die;
  add(parent,'p',t('growthRollOffer') + ': ' + roll);
  const rollGains = third ? third.rollGains : g.rollGains;
  if (rollGains) projectedRollTable(parent,env,rollGains);
  add(parent,'p',t('growthPreserved'));
  if (!third) add(parent,'p',t('growthDefer'),'hint');
  const styleInput = third ? choiceInput : growthStyleChoice(parent,env);
  const hero = env.client.view.company.heroes.find(hero => hero.seat === env.client.view.seat).character;
  const prefix = third ? 'third-' : '';
  const fixed = growthButton(env,prefix + 'fixed',third ? 'growthThirdFixed' : 'growthFixed','FIXED',styleInput);
  const rolled = growthButton(env,prefix + 'roll',third ? 'growthThirdRoll' : 'growthRoll','ROLL',styleInput);
  add(fixed,'span',hero + ' · +' + fixedGain); add(rolled,'span',hero + ' · ' + roll);
  if (third) styleInput.bind([fixed,rolled]);
}
function projectedRollTable(parent,{add,t},gains) {
  const detail = add(parent,'details'); detail.id = 'growth-roll-table';
  add(detail,'summary',t('growthRollTable'));
  const table = add(detail,'table'), head = add(table,'tr');
  add(head,'th',t('growthFace')); add(head,'th',t('growthGain'));
  for (const [index,gain] of gains.entries()) {
    const row = add(table,'tr'); add(row,'td',String(index + 1)); add(row,'td','+' + gain);
  }
}
function subclassChoice(parent,{add,button,t},third) {
  const group = add(parent,'fieldset'); group.id = 'growth-subclass';
  add(group,'legend',t('growthSubclassChoice'));
  add(group,'p',t('growthSubclassHelp'));
  const label = add(group,'label','','check'), radio = add(label,'input');
  radio.type = 'radio'; radio.name = 'growthSubclass'; radio.value = third.subclass; radio.checked = false;
  add(label,'span',t('growthSubclass' + third.subclass));
  const step = add(group,'p'); step.id = 'growth-subclass-step'; step.setAttribute('role','status'); step.setAttribute('aria-live','polite');
  const clear = button(group,'growthSubclassClear',() => { radio.checked = false; radio.onchange(); });
  clear.id = 'growth-subclass-clear'; clear.className = 'secondary';
  const input = () => radio.checked ? {subclass:radio.value} : null;
  input.bind = controls => {
    radio.onchange = () => {
      for (const control of controls) control.disabled = !radio.checked;
      step.textContent = t(radio.checked ? 'growthSubclassReady' : 'growthSubclassPending');
      group.setAttribute('data-step',radio.checked ? '2' : '1'); clear.hidden = !radio.checked;
    }; radio.onchange();
  };
  return input;
}
function growthButton({button,actions,send}, action, label, decision, styleInput = null) {
  const control = button(actions,label,() => {
    const choice = styleInput ? styleInput() : {};
    if (choice !== null) send('GROWTH',{decision,...choice});
  });
  control.setAttribute('data-action','growth-' + action);
  control.setAttribute('aria-describedby',decision === 'REVIEW' ? 'growth-record'
    : 'growth-hero growth-choice-help' + (styleInput ? action.startsWith('third-') ? ' growth-subclass' : ' growth-fighting-style' : ''));
  return control;
}
