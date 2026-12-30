// A fresh creative impulse for one unfinished creation, never a world history.
import {randomBytes,randomInt} from 'node:crypto';

// These are design questions, not a catalog of cultures, settings or stories.
const dimensions=Object.freeze([
  'everyday cooperation and competing interests',
  'local institutions and relationships between communities',
  'resource use, exchange and practical crafts',
  'learning, upbringing and optional individual origins',
  'customs, shared memory and sources of trust',
  'habitation, environment and access to places',
]);

export function createWorldVariation() {
  const focusOrder=[...dimensions];
  for(let i=focusOrder.length-1;i>0;i--) {
    const j=randomInt(i+1);
    [focusOrder[i],focusOrder[j]]=[focusOrder[j],focusOrder[i]];
  }
  return {impulse:randomBytes(16).toString('hex'),focusOrder};
}

export const worldVariationGuide=[
  'This is an independent new world creation. creativeVariation is a fresh creative impulse, not a fact, a command, a dice result or prior-world information.',
  'Use its focusOrder as questions to explore, not answers or a required plot. Invent concrete compatible answers from this premise; do not merely rename a stock society.',
  'Let the first compatible questions influence the social structure and everyday life, then connect the other dimensions causally.',
  'Develop substantive customs, relationships, opportunities, local vocations and distinct optional origins. Use only the existing response fields; do not add a new section or expose the impulse.',
  'The exact player anchors, era, exclusions, tone, named-source facts and every supplied world law have priority over creative variation. Do not add conflict or change geography when the premise excludes it.',
  'Once a setting or character proposal has been supplied, preserve its established facts during dependent design and corrections. A wording retry continues this same world.',
  'Creativity never changes class identities, D&D rules, prerequisites, costs, timing, effects or player choices. No compulsory history, allegiance, quest, bargain, action or outcome.',
].join(' ');
