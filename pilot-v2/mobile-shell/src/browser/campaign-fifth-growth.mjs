// ADR-0134: Kotlin owns eligibility, proficiency and every projected HP gain.
import {checkDevelopment} from './campaign-check-display.mjs';
const exact = (value,keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join(',') === keys;
const positive = value => Number.isSafeInteger(value) && value > 0;
export function fifthDecision(g,input) {
  return g.level === 4 && exact(input,'decision') && Boolean(g.fifth)
    && (input.decision === 'REVIEW' ? g.fifth.mode === 'REVIEW'
      : ['FIXED','ROLL'].includes(input.decision) && g.fifth.mode === 'CHOOSE');
}
export function validateFifth(g,idle) {
  if (!Object.hasOwn(g,'fifth')) { if (g.level === 5) throw Error('INVALID_RESPONSE'); return; }
  const f = g.fifth;
  if (![4,5].includes(g.level) || g.mode !== 'EARNED' || g.fourth?.mode !== 'EARNED'
    || !exact(f,'evidence,face,fixedGain,gain,mode,proficiency,rollGains')
    || !['WAIT','REVIEW','LOCKED','CHOOSE','EARNED'].includes(f.mode)
    || f.proficiency !== 3 || !positive(f.fixedGain) || !Array.isArray(f.rollGains)
    || f.rollGains.length !== g.die || Array.from(f.rollGains).some(value => !positive(value))
    || (f.mode === 'EARNED') !== (g.level === 5)
    || (['CHOOSE','EARNED'].includes(f.mode) ? typeof f.evidence !== 'string' || !f.evidence.trim() : f.evidence !== null)
    || ['WAIT','REVIEW','CHOOSE'].includes(f.mode) && !idle
    || (f.mode !== 'EARNED' ? f.face !== null || f.gain !== null
      : !positive(f.gain) || (f.face === null ? f.gain !== f.fixedGain
        : !Number.isSafeInteger(f.face) || f.face < 1 || f.face > g.die || f.gain !== f.rollGains[f.face - 1]))) throw Error('INVALID_RESPONSE');
}
export function fifthRecord(parent,env,g) {
  const {add,t,button,actions,send,client} = env, f = g.fifth;
  const record = add(parent,'section'); record.id = 'growth-fifth'; record.setAttribute('data-mode',f.mode);
  add(record,'h3',t('growthFifthTitle'));
  add(record,'p',t('growthFifth' + f.mode)).setAttribute('role','status');
  add(record,'p',t('growthFifthProficiency') + ': +' + f.proficiency);
  const basis = client.view.company.heroes.find(hero => hero.seat === client.view.seat).basis;
  add(record,'p',t('growthFifth' + basis));
  if (f.evidence !== null) {
    add(record,'strong',t('growthEvidence'));
    add(record,'blockquote',checkDevelopment(f.evidence,t)).id = 'growth-fifth-evidence';
  }
  const control = decision => {
    const node = button(actions,decision === 'REVIEW' ? 'growthReview' : decision === 'FIXED' ? 'growthThirdFixed' : 'growthThirdRoll',() => {
      if (env.growthAllowed({decision})) send('GROWTH',{decision});
    });
    node.setAttribute('data-action','growth-fifth-' + decision.toLowerCase());
    node.setAttribute('aria-describedby','growth-hero growth-fifth');
  };
  if (f.mode === 'REVIEW') control('REVIEW');
  if (f.mode === 'CHOOSE') fifthChoice(record,env,g,control);
  if (f.mode === 'EARNED') fifthResult(record,env,f);
}
function fifthChoice(record,{add,t},g,control) {
  const f = g.fifth;
  add(record,'p',t('growthFifthHelp'));
  add(record,'p',t('growthFixedOffer') + ': +' + f.fixedGain);
  add(record,'p',t('growthRollOffer') + ': ' + t('oneDie') + g.die);
  const detail = add(record,'details'); detail.id = 'growth-fifth-roll-table';
  add(detail,'summary',t('growthRollTable'));
  const table = add(detail,'table'), head = add(table,'tr');
  add(head,'th',t('growthFace')); add(head,'th',t('growthGain'));
  for (const [index,gain] of f.rollGains.entries()) {
    const row = add(table,'tr'); add(row,'td',String(index + 1)); add(row,'td','+' + gain);
  }
  add(record,'p',t('growthPreserved')); add(record,'p',t('growthDefer'),'hint');
  control('FIXED'); control('ROLL');
}
function fifthResult(record,{add,t},f) {
  const result = add(record,'section'); result.id = 'growth-fifth-result';
  add(result,'strong',t(f.face === null ? 'growthFixedResult' : 'growthRollResult'));
  if (f.face !== null) add(result,'p',t('growthFace') + ': ' + f.face);
  add(result,'p',t('growthGain') + ': +' + f.gain);
  add(result,'p',t('growthResultPreserved'));
}
