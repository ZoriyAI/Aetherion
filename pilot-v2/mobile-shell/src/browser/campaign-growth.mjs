import {scholarSkills,scholarOptionsFor} from './campaign-skill-contract.mjs';
import {checkDevelopment} from './campaign-check-display.mjs';
import {skills} from './campaign-words.mjs';
import {fightingStyleInput,fightingStyleDecision} from './campaign-style-contract.mjs';
import {growthStyleChoice} from './campaign-style.mjs';
// ADR-0081: the server evaluates public achievements and owns every HP roll.
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join(',') === keys;
const named = value => typeof value === 'string' && Boolean(value.trim());
export function growthInput(input) {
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
  return input.decision === 'REVIEW' ? view.growth?.mode === 'REVIEW' : view.growth?.mode === 'CHOOSE';
}
// Species is a stable rule identity, independent of world names or the other player's sheet.
function hpPerLevel(view) {
  return view.company?.heroes?.find(hero=>hero.seat===view.seat)?.species==='DWARF'?1:0;
}
export function validateGrowthView(view) {
  if (!Object.hasOwn(view,'growth')) return;
  const g = view.growth, speciesHp = hpPerLevel(view);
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
  const keys = ('die,evidence,face,fixedGain,gain,level,mode,modifier' + extra).split(',').sort().join(',');
  if (view.phase !== 'PLAY' || !view.sheet || view.finale
    || !exact(g,keys) || options !== undefined && (g.mode !== 'EARNED' || !skillList(options,2,18))
    || chosen !== undefined && (g.mode !== 'EARNED' || !skillList(chosen,2,2))
    || ![1,2].includes(g.level) || !['REVIEW','WAIT','CHOOSE','EARNED','LOCKED'].includes(g.mode)
    || ![6,8,10,12].includes(g.die) || !Number.isSafeInteger(g.modifier) || g.modifier < -5 || g.modifier > 5
    || g.fixedGain !== Math.max(1,g.die / 2 + 1 + g.modifier) + speciesHp
    || !(g.evidence === null || named(g.evidence))) throw Error('INVALID_RESPONSE');
  if (g.mode === 'EARNED') {
    if (g.level !== 2 || !named(g.evidence) || !Number.isSafeInteger(g.gain) || g.gain < 1
      || (g.face === null ? g.gain !== g.fixedGain : !Number.isSafeInteger(g.face) || g.face < 1
        || g.face > g.die || g.gain !== Math.max(1,g.face + g.modifier) + speciesHp)) throw Error('INVALID_RESPONSE');
  } else if (g.level !== 1 || g.face !== null || g.gain !== null
    || ['REVIEW','WAIT'].includes(g.mode) && g.evidence !== null
    || g.mode === 'CHOOSE' && !named(g.evidence)) throw Error('INVALID_RESPONSE');
  if (['REVIEW','WAIT','CHOOSE'].includes(g.mode) && !idle(view)) throw Error('INVALID_RESPONSE');
}
export function growthRecord(parent,env) {
  const {client,add,t} = env;
  const g = client.view.growth;
  if (!g) return;
  const record = add(parent,'section'); record.id = 'growth-record'; record.setAttribute('data-mode',g.mode);
  add(record,'h3',t('growthTitle'));
  const hero = client.view.company.heroes.find(hero => hero.seat === client.view.seat);
  add(record,'p',hero.character).id = 'growth-hero';
  add(record,'p',t('growthLevel') + ': ' + g.level);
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
  add(record,'p',t('growthBoundary'),'hint');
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
function growthChoice(parent,env,g) {
  const {add,t} = env;
  add(parent,'p',t('growthChoiceHelp')).id = 'growth-choice-help';
  add(parent,'p',t('growthFixedOffer') + ': +' + g.fixedGain);
  const speciesHp=hpPerLevel(env.client.view);
  const roll = t('oneDie') + g.die + (g.modifier < 0 ? ' − ' : ' + ') + Math.abs(g.modifier)
    + (speciesHp?' + '+speciesHp:'');
  add(parent,'p',t('growthRollOffer') + ': ' + roll);
  add(parent,'p',t('growthPreserved'));
  add(parent,'p',t('growthDefer'),'hint');
  const styleInput = growthStyleChoice(parent,env);
  const hero = env.client.view.company.heroes.find(hero => hero.seat === env.client.view.seat).character;
  add(growthButton(env,'fixed','growthFixed','FIXED',styleInput),'span',hero + ' · +' + g.fixedGain);
  add(growthButton(env,'roll','growthRoll','ROLL',styleInput),'span',hero + ' · ' + roll);
}
function growthButton({button,actions,send}, action, label, decision, styleInput = null) {
  const control = button(actions,label,() => send('GROWTH',{decision,...(styleInput?.() ?? {})}));
  control.setAttribute('data-action','growth-' + action);
  control.setAttribute('aria-describedby',decision === 'REVIEW' ? 'growth-record'
    : 'growth-hero growth-choice-help' + (styleInput ? ' growth-fighting-style' : ''));
  return control;
}
