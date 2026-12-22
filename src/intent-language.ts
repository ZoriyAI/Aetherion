/** Conservative linguistic filtering for heuristic action routing, never a rule or state authority.
 * An ambiguous negative clause stays ordinary speech; explicit affirmative alternatives remain eligible.
 */
const negator=/(?:^|[^\p{L}\p{N}])(?:не|нет|ни|без|никак[\p{L}]*|нельзя|not|no|never|without|cannot|(?:don|doesn|didn|can|couldn|won|wouldn|shouldn|mustn|isn|aren|wasn|weren|haven|hasn|hadn)['’]t)(?=$|[^\p{L}\p{N}])/iu
const clauses=/[.!?;\n]+|,\s*(?=(?:я|мы|i|we)(?=\s|$))|(?:^|\s)(?:но|а|зато|вместо\s+этого|but|instead|rather|however)(?=\s|$)/iu

export function hasIntentNegation(text:string):boolean {return negator.test(text)}

export function affirmativeIntentText(text:string):string {
 return text.split(clauses).map(s=>s.trim()).filter(s=>s&&!hasIntentNegation(s)).join(' ')
}
