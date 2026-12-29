import {fact,personLabel} from './campaign-forms.mjs';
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
    if (!exactKeys(proposal,'feet,from,kind,minutes,returning,starter,to')
      || !named(proposal.from) || proposal.from !== view.world?.place || !named(proposal.to) || proposal.to === proposal.from
      || !Number.isSafeInteger(proposal.feet) || proposal.feet < 300 || proposal.feet > 3000 || proposal.feet % 300 !== 0
      || !Number.isSafeInteger(proposal.minutes) || proposal.minutes !== proposal.feet / 300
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
    for (const key of ['from','to','feet','minutes']) fact(parent,'walk' + key[0].toUpperCase() + key.slice(1),proposal[key],env);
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
    button(actions,key,() => send(verb,{})).setAttribute('aria-describedby','journey-help');
  }
}
