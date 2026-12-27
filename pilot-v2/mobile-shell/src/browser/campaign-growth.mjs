import {checkDevelopment} from './campaign-check-display.mjs';
// ADR-0081: the server evaluates public achievements and owns every HP roll.
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join(',') === keys;
const named = value => typeof value === 'string' && Boolean(value.trim());
export function growthInput(input) {
  return exact(input,'decision') && ['REVIEW','FIXED','ROLL'].includes(input.decision);
}
function idle(view) {
  return view?.phase === 'PLAY' && view.sheet && !view.finale && !view.pending && !view.plan
    && !view.activity && !view.rest && !view.rally && !view.parley && !view.pack?.offer
    && (!view.battle || view.battle.ended) && (!view.runtime || view.runtime.currentHp > 0 && !view.runtime.death.dead);
}
export function growthDecision(view, verb, input) {
  if (verb !== 'GROWTH') return true;
  if (!growthInput(input) || !idle(view)) return false;
  return input.decision === 'REVIEW' ? view.growth?.mode === 'REVIEW' : view.growth?.mode === 'CHOOSE';
}
export function validateGrowthView(view) {
  if (!Object.hasOwn(view,'growth')) return;
  const g = view.growth;
  if (view.phase !== 'PLAY' || !view.sheet || view.finale
    || !exact(g,'die,evidence,face,fixedGain,gain,level,mode,modifier')
    || ![1,2].includes(g.level) || !['REVIEW','WAIT','CHOOSE','EARNED','LOCKED'].includes(g.mode)
    || ![6,8,10,12].includes(g.die) || !Number.isSafeInteger(g.modifier) || g.modifier < -5 || g.modifier > 5
    || g.fixedGain !== Math.max(1,g.die / 2 + 1 + g.modifier)
    || !(g.evidence === null || named(g.evidence))) throw Error('INVALID_RESPONSE');
  if (g.mode === 'EARNED') {
    if (g.level !== 2 || !named(g.evidence) || !Number.isSafeInteger(g.gain) || g.gain < 1
      || (g.face === null ? g.gain !== g.fixedGain : !Number.isSafeInteger(g.face) || g.face < 1
        || g.face > g.die || g.gain !== Math.max(1,g.face + g.modifier))) throw Error('INVALID_RESPONSE');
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
  }
  add(record,'p',t('growthBoundary'),'hint');
}
function growthChoice(parent,env,g) {
  const {add,t} = env;
  add(parent,'p',t('growthChoiceHelp')).id = 'growth-choice-help';
  add(parent,'p',t('growthFixedOffer') + ': +' + g.fixedGain);
  const roll = t('oneDie') + g.die + (g.modifier < 0 ? ' − ' : ' + ') + Math.abs(g.modifier);
  add(parent,'p',t('growthRollOffer') + ': ' + roll);
  add(parent,'p',t('growthPreserved'));
  add(parent,'p',t('growthDefer'),'hint');
  const hero = env.client.view.company.heroes.find(hero => hero.seat === env.client.view.seat).character;
  add(growthButton(env,'fixed','growthFixed','FIXED'),'span',hero + ' · +' + g.fixedGain);
  add(growthButton(env,'roll','growthRoll','ROLL'),'span',hero + ' · ' + roll);
}
function growthButton({button,actions,send}, action, label, decision) {
  const control = button(actions,label,() => send('GROWTH',{decision}));
  control.setAttribute('data-action','growth-' + action);
  control.setAttribute('aria-describedby',decision === 'REVIEW' ? 'growth-record' : 'growth-hero growth-choice-help');
  return control;
}
