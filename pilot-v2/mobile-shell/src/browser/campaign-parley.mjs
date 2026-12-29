import {fact,personLabel} from './campaign-forms.mjs';
const named = value => typeof value === 'string' && Boolean(value.trim());
export const parleyDecision = (verb,input) => ['CONFIRM','CANCEL','CONTINUE'].includes(verb)
  && input && typeof input === 'object' && !Array.isArray(input) && Object.keys(input).length === 0;
export function validateParleyView(view) {
  if (!Object.hasOwn(view,'parley')) return;
  const proposal = view.parley;
  const people = view.people ?? (view.world ? [view.world] : []);
  if (view.phase !== 'PLAY' || view.battle !== null || view.pending !== null || view.activity !== null
    || view.rest || view.plan || view.rally || view.pack?.offer
    || !proposal || Object.keys(proposal).sort().join(',') !== 'ceasefire,kind,person,words'
    || !['INFLUENCE','TRUCE_VOTE'].includes(proposal.kind)
    || !named(proposal.person) || !people.some(person => person.person === proposal.person)
    || !named(proposal.words) || typeof proposal.ceasefire !== 'boolean'
    || proposal.kind === 'TRUCE_VOTE' && !proposal.ceasefire) throw Error('INVALID_RESPONSE');
}
export function parleyOffer(parent,env) {
  const {client,add,t,button,actions,send} = env;
  const proposal = client.view.parley;
  const vote = proposal.kind === 'TRUCE_VOTE';
  add(parent,'h3',t(vote ? 'parleyVote' : 'parleyInfluence'));
  fact(parent,'person',personLabel(client.view,proposal.person),env);
  add(parent,'blockquote',proposal.words);
  add(parent,'p',t(proposal.ceasefire ? 'parleyCeasefire' : 'parleyRequest'));
  add(parent,'p',t(vote ? 'parleyVoteHelp' : 'parleyInfluenceHelp')).id = 'parley-help';
  add(parent,'p',t(vote ? 'parleyVoteCost' : 'parleyInfluenceCost')).id = 'parley-cost';
  for (const [verb,key] of [['CANCEL',vote ? 'declineParleyVote' : 'cancelParley'],['CONFIRM',vote ? 'confirmParleyVote' : 'confirmParley']]) {
    button(actions,key,() => send(verb,{})).setAttribute('aria-describedby','parley-help parley-cost');
  }
}
