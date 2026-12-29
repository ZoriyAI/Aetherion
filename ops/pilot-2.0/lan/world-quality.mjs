// Shared editorial domain policy. These checks use the supplied world, never a setting classifier.
export const worldMeaningCheck=[
  'Check every action as actor, verb, each direct object and the world law that permits it.',
  'For a shared verb with coordinated objects, test the verb separately against each coordinated object; grammatical agreement alone does not establish meaning.',
  'If the action fits only part of a list, split the predicates and choose the ordinary precise action for each object.',
  'Preserve every explicit player or premise world law, including unusual physical or magical laws; do not replace them with real-world assumptions.',
  'Use established world facts and actual class capabilities. Never invent a mechanism or explanation, extra power, resource or rule to rescue an unsupported phrase. When the cause is unknown, keep the description at the supported observable level.',
].join(' ');

export const peopleIdentityCheck=[
  'Each title must be a recognizable name of a people, lineage or local community, understandable without its description.',
  'A bare vague adjective, comparison or unspecified remainder is not an identity. If no distinct local name is supported, use a plain people name or a clear resident name grounded in the supplied locality.',
  'A player explicitly naming a people is authoritative even when that name is ordinarily a vague adjective. Generic phrases mentioning different peoples do not establish a people named Different.',
  'Preserve supported identities and let descriptions explain their traits; never replace the name with an empty definition or invent ancestry, culture or mechanics to fill a gap.',
].join(' ');

// Only content-free standalone descriptors. This is not a grammatical ban on
// substantivized adjectives, which can be real local names, nor a list of world peoples.
const vagueTitles={
  RU:new Set(['разные','различные','другие','прочие','иные','обычные','некие','некоторые','всякие']),
  EN:new Set(['different','various','varied','diverse','other','others','ordinary','normal','some','miscellaneous']),
};
export const emptyPeopleIdentity=(title,locale)=>vagueTitles[locale]?.has(title.normalize('NFKC').trim().toLowerCase())??false;

// A name must be asserted as an identity, not merely occur in ordinary prose.
// Quoted/named forms also admit lower-case author spellings. Bare forms require
// a capitalized proper name after the people type, not an adjective before it.
export function namedPeopleIdentity(title,premise,locale) {
  if(typeof premise!=='string')return false;
  const name=title.normalize('NFKC').trim().replace(/[.*+?^${}()|[\]\\]/gu,'\\$&');
  const type=locale==='RU'?'(?:народ(?:ы|а|ом)?|род(?:ы|а|ом)?|община|общины|племя|племена|раса|расы)':
    '(?:people|peoples|folk|lineage|community|clan)';
  const naming=locale==='RU'?'(?:называют|называется|называются|зовут|зовётся|зовутся|по имени|под названием)':
    '(?:(?:(?:are|is) )?(?:called|named)|known as)';
  const afterType=new RegExp('(?<!\\p{L})'+type+'(?:\\s+(?<naming>'+naming+'))?\\s+(?<quote>[«“"\'])?(?<name>'+name+')(?!\\p{L})','giu');
  for(const match of premise.normalize('NFKC').matchAll(afterType)) {
    if(match.groups.naming || match.groups.quote || /^[\p{Lu}]/u.test(match.groups.name))return true;
  }
  const definition=locale==='RU'?'(?:—|–|-|это)': '(?:are|is)';
  const beforeType=new RegExp('(?<!\\p{L})(?<quote>[«“"\'])?(?<name>'+name+')[»”"\']?\\s+'+definition+'\\s+(?:(?:a|the)\\s+)?'+type+'(?!\\p{L})','giu');
  for(const match of premise.normalize('NFKC').matchAll(beforeType)) {
    if(match.groups.quote || /^[\p{Lu}]/u.test(match.groups.name))return true;
  }
  return false;
}

const factWords=text=>(typeof text==='string'?text:'').normalize('NFKC').toLowerCase().replaceAll('ё','е').match(/[\p{L}\p{N}]+/gu)??[];
export function verbatimPlayerLaw(principle,premise) {
  const words=factWords(principle);
  return words.length>0 && (' '+factWords(premise).join(' ')+' ').includes(' '+words.join(' ')+' ');
}

// This deliberately catches only a direct polarity edit with otherwise equal
// words. It cannot prove semantic equivalence of arbitrary paraphrases.
export function directNegationInversion(before,after,locale) {
  const expand=text=>locale==='EN'?text.toLowerCase().replaceAll('’',"'")
    .replace(/\b(?:cannot|can't)\b/gu,'can not').replace(/\bwon't\b/gu,'will not')
    .replace(/\b([a-z]+)n't\b/gu,'$1 not'):text;
  const left=factWords(expand(before)),right=factWords(expand(after));
  const negative=new Set(locale==='RU'?['не','никогда']:['not','never']);
  const without=words=>words.filter(word=>!negative.has(word)).join(' ');
  return left.join(' ')!==right.join(' ') && without(left)===without(right) &&
    (left.some(word=>negative.has(word)) || right.some(word=>negative.has(word)));
}
