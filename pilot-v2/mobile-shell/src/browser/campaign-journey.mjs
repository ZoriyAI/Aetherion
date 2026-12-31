import {fact,personLabel} from './campaign-forms.mjs';
// Protocol consistency only; Kotlin owns travel time and campaign effects (ADR-0159).
const paceFeetPerMinute = Object.freeze({SLOW:200,NORMAL:300,FAST:400});
const residentIds = ['resident:opening','resident:second','resident:third'];
const named = value => typeof value === 'string' && Boolean(value.trim());
const exactKeys = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join(',') === keys;
export const journeyActivity = view => ['WALK','AID'].includes(view?.activity?.kind);
export const journeyDecision = (verb, input) => ['CONFIRM','CANCEL'].includes(verb) && exactKeys(input,'');
export function validateJourneyView(view) {
  if (!journeyActivity(view)) return;
  if (view.phase !== 'PLAY' || view.rest || view.plan || view.rally || view.pack?.offer
    || view.battle && !view.battle.ended) throw Error('INVALID_RESPONSE');
  const proposal = view.activity;
  if (proposal.kind === 'WALK') {
    if (!exactKeys(proposal,'feet,from,kind,minutes,pace,returning,seconds,starter,to')
      || !named(proposal.from) || proposal.from !== view.world?.place || !named(proposal.to) || proposal.to === proposal.from
      || !Number.isSafeInteger(proposal.feet) || proposal.feet < 300 || proposal.feet > 3000 || proposal.feet % 300 !== 0
      || typeof proposal.pace !== 'string' || !Object.hasOwn(paceFeetPerMinute,proposal.pace)
      || !Number.isSafeInteger(proposal.minutes) || proposal.minutes < 0
      || !Number.isSafeInteger(proposal.seconds) || ![0,15,30,45].includes(proposal.seconds)
      || (proposal.minutes * 60 + proposal.seconds) * paceFeetPerMinute[proposal.pace] !== proposal.feet * 60
      || !view.company?.heroes.some(hero => hero.seat === proposal.starter)
      || typeof proposal.returning !== 'boolean') throw Error('INVALID_RESPONSE');
    return;
  }
  const people = view.people ?? (view.world ? [view.world] : []);
  if (!exactKeys(proposal,'kind,person,recipient,words') || !residentIds.includes(proposal.recipient)
    || !named(proposal.person) || people[residentIds.indexOf(proposal.recipient)]?.person !== proposal.person
    || !named(proposal.words) || view.pending?.seat !== view.seat || view.pending?.kind !== 'FREE'
    || view.pending.words !== proposal.words) throw Error('INVALID_RESPONSE');
}
export function journeyOffer(parent, env) {
  const {client,add,t,button,actions,send} = env;
  const proposal = client.view.activity;
  add(parent,'h3',t(proposal.kind));
  if (proposal.kind === 'WALK') {
    for (const key of ['from','to','feet']) fact(parent,'walk' + key[0].toUpperCase() + key.slice(1),proposal[key],env);
    fact(parent,'walkPace',t('walkPace' + proposal.pace),env);
    fact(parent,'walkDuration',proposal.minutes + ':' + String(proposal.seconds).padStart(2,'0'),env);
    add(parent,'p',t('walkEffect' + proposal.pace)).id = 'journey-effect';
    add(parent,'p',t('walkScope')).id = 'journey-scope';
    fact(parent,'walkStarter',client.view.company.heroes.find(hero => hero.seat === proposal.starter).character,env);
    add(parent,'p',t(proposal.returning ? 'walkReturn' : 'walkNew'));
    add(parent,'p',t('walkHelp'));
    add(parent,'p',t('walkConsent')).id = 'journey-help';
  } else {
    fact(parent,'person',personLabel(client.view,proposal.person,proposal.recipient),env);
    add(parent,'blockquote',proposal.words);
    add(parent,'p',t('aidHelp'));
    add(parent,'p',t('aidAdvice')).id = 'journey-help';
  }
  for (const [verb,key] of [['CANCEL',proposal.kind === 'WALK' ? 'declineWalk' : 'declineAid'],['CONFIRM',proposal.kind === 'WALK' ? 'confirmWalk' : 'confirmAid']]) {
    button(actions,key,() => send(verb,{})).setAttribute('aria-describedby',proposal.kind === 'WALK' ? 'journey-effect journey-scope journey-help' : 'journey-help');
  }
}
