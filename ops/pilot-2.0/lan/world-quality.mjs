// Shared editorial domain policy. These checks use the supplied world, never a setting classifier.
export const worldMeaningCheck=[
  'Check every action as actor, verb, each direct object and the world law that permits it.',
  'For a shared verb with coordinated objects, test the verb separately against each coordinated object; grammatical agreement alone does not establish meaning.',
  'If the action fits only part of a list, split the predicates and choose the ordinary precise action for each object.',
  'Preserve every explicit player or premise world law, including unusual physical or magical laws; do not replace them with real-world assumptions.',
  'Use established world facts and actual class capabilities. Never invent a mechanism or explanation, extra power, resource or rule to rescue an unsupported phrase. When the cause is unknown, keep the description at the supported observable level.',
  'A role hook describes a vocation, never a numeric benefit. Leave amounts, multipliers, odds, and limits to the rule sheet. Use idiomatic names, not invented compounds made by joining a place to an unrelated word.',
  'Describe what the hero tries, not an automatic result. Never predetermine that other characters obey, believe, surrender, or run away. The GM resolves their responses during play.',
].join(' ');

// Detect a claimed scale change near a capability, not numbers in the setting.
// Keep the original premise intact. Only the proposed hook goes back for repair.
const factor=/(?<![\p{L}\p{N}])(?:вдвое|втрое|вчетверо|впятеро|вдесятеро|в\s+(?:два|три|четыре|пять|десять|\d+)\s+раза?|у(?:дваива|траива|двои|трои)\p{L}*|(?:двой|трой)н\p{L}*|twice|doubles?|triples?|quadruples?|(?:two|three|four|five|ten|\d+)\s+times|\d+\s*[xх×]|[xх×]\s*\d+)(?![\p{L}\p{N}])/iu;
const capability=/(?<!\p{L})(?:сил[ауыое]|урон\p{L}*|скорост\p{L}*|защит\p{L}*|дальше|быстрее|сильнее|здоровь\p{L}*|дальност\p{L}*|damage|strength|speed|range|health|defen[cs]e|healing|attacks?|faster|stronger|farther|further)(?!\p{L})/iu;
const lifting=/(?<!\p{L})(?:поднима|поднят|тащ|перенос|нести|нес[её]т|грузоподъ[её]мност|lift|carr(?:y|ie)|haul)\p{L}*/iu;
const certain=/(?<!\p{L})(?:всегда|автоматически|гарантированно|одним (?:лишь )?(?:видом|словом|взглядом)|без (?:броска|проверки)|always|automatically|without a roll|at the (?:mere )?sight of you)(?!\p{L})/iu;
const combatOutcome=/(?<!\p{L})(?:попада(?:ет|ют|ешь|ть)|поража(?:ет|ют|ешь|ть)|нанос\p{L}* урон|hits?|strikes? true|deals? damage)(?!\p{L})/iu;
const socialOutcome=/(?<!\p{L})(?:убежда\p{L}*|запугива\p{L}*|обраща\p{L}* в бегство|подчиня\p{L}*|отступа\p{L}*|сда[еюё]т\p{L}*|persuades?|intimidates?|obeys?|flees?|surrenders?|believes?)(?!\p{L})/iu;
const attempt=/(?<!\p{L})(?:попыта\p{L}*|пыта\p{L}*|пробу\p{L}*|try|tries|attempts?)(?!\p{L})/iu;
export function claimsRuleOutcome(hook) {
  return hook.split(/[.!?,;…]+/u).some(clause=>
    (factor.test(clause) && (capability.test(clause) || lifting.test(clause))) ||
    (certain.test(clause) && (socialOutcome.test(clause) || combatOutcome.test(clause)) && !attempt.test(clause)));
}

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
