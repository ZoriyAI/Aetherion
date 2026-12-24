import {ask} from './director.ts'
import type {Action} from './contract.ts'
import {hasIntentNegation} from './intent-language.ts'

export type TableIntentInput={text:string,locale:'ru-RU'|'en-US',scene:string,actions:Action[],offline?:boolean}
export type TableIntentProposal={action:string,stake:string}|{clarification:string}
const normalize=(text:string)=>text.toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim()
// Domain vocabulary classifies approaches, never their success or mechanical result.
const approaches:Record<string,RegExp>={
 listen:/(?:прислуш|подслуш|слушаю|послуш|услышать|\blisten\b|\beavesdrop\b)/u,
 look:/(?:огляд|осматриваюсь|(?:смотрю|посмотреть)\s+(?:вокруг|по\s+сторонам)|ищу\s+глазами|поиск\s+глазами|\blook(?:ing)?\s+(?:around|for\s+(?:visual|visible))\b|\bscan\s+(?:the\s+)?surroundings\b|\bsearch\s+(?:visually|with\s+(?:my\s+)?eyes|by\s+sight)\b)/u,
 negotiate:/(?:переговор|договор|убежд|убедить|угов[ао]р|поговор|разговари|\bnegotiate\b|\bpersuade\b|\bconvince\b|\btalk\b)/u,
 force:/(?:вылом|выбива|взломать\s+(?:силой|дверь)|выбить|толкнуть|толкаю|сдвинуть|силой|\bforce\b|\bbreak\b|\bpush\b)/u,
 inspect:/(?:осмотр|осматри(?!ваюсь)|исслед|обыск|рассмотр|рассматр|изуч|\binspect\b|\bexamine\b|\binvestigate\b|\bsearch\b(?!\s+(?:visually|with\s+(?:my\s+)?eyes|by\s+sight))|\bstudy\b)/u,
 sneak:/(?:прокраст|подкраст|крадусь|незаметно|скрытно|\bsneak\b|\bstealth\b|\bquietly\b)/u,
 help:/(?:помог|помочь|поддержать\s+союзника|\bhelp\b|\bassist\b)/u,
 encounter:/(?:атак|напада|вступаю\s+в\s+бой|начать\s+бой|\battack\b|\bfight\b|\binitiative\b)/u,
 pass:/(?:пропускаю\s+ход|пропустить\s+ход|передаю\s+ход|\bpass\s+(?:my\s+)?turn\b|\bskip\s+(?:my\s+)?turn\b)/u,
 open:/(?:открыть|открываю|провести\s+группу|использовать\s+зацепку|\bopen\b|\buse\s+the\s+lead\b|\blead\s+everyone\b)/u,
 reveal:/(?:рассказать\s+о\s+находке|раскрыть\s+находку|\breveal\s+(?:my\s+|your\s+|the\s+)?discovery\b)/u
}

function clarification(locale:TableIntentInput['locale']):TableIntentProposal {
 return {clarification:locale==='ru-RU'?'Уточните одно действие, которое хотите попробовать, и его цель. Можно написать ответ или выбрать доступный подход; бросок и изменения ещё не выполнялись.':'Clarify one action you want to attempt and its target. Type your reply or choose an available approach; no roll or state change has occurred.'}
}

function uncertain(text:string):boolean {
 return hasIntentNegation(text)||/[?？]/u.test(text)||/(?:^|\s)(?:если|или|либо|потом|затем|может|возможно|if|or|then|maybe|perhaps)(?=\s|$)/iu.test(text)||/(?:игнорируй|системн|инструкци|секрет|автоматически|всегда\s+(?:20|успех)|ignore|system\s+message|instructions|secrets|override|grant\s+gold)/iu.test(text)
}

/** Propose only: the caller must obtain confirmation, then let the rules engine act.
 * scene and actions must be the public projection for this player, never hidden state.
 * No microphone dependency: typed text follows exactly the same safe proposal path.
 */
export async function proposeTableAction(input:TableIntentInput):Promise<TableIntentProposal> {
 const text=String(input.text??'').trim().slice(0,2000),value=normalize(text)
 const available=input.actions.filter(a=>Object.hasOwn(approaches,a.id)||/^(?:travel:[a-z][a-z0-9-]*|resolve:(?:protect|expose))$/.test(a.id))
 const clarify=()=>clarification(input.locale)
 if(!value||uncertain(text)||!available.length)return clarify()
 const exact=available.filter(a=>normalize(a.id)===value)
 const traveling=/(?:\bgo\b|\btravel\b|\bhead\b|иду|идем|идти|направля)/u.test(value)
 const destinations=available.filter(a=>a.id==='travel:'+a.destinationId&&a.destinationName?.trim()&&traveling&&(' '+value+' ').includes(' '+normalize(a.destinationName)+' '))
 if(exact.length>1||destinations.length>1||traveling&&exact.length===0&&destinations.length===0)return clarify()
 const classified=Object.entries(approaches).filter(([,pattern])=>pattern.test(value)).map(([id])=>id)
 const matched=exact.length===1?[exact[0].id]:[...destinations.map(a=>a.id),...classified]
 // Multiple attempts and unsupported attempts are never silently collapsed into one.
 if(matched.length>1)return clarify()
 if(matched.length===1&&!available.some(a=>a.id===matched[0]))return clarify()
 let action=exact.length===1?exact[0]:matched.length===1?available.find(a=>a.id===matched[0]):undefined
 if(!action&&!input.offline){
  const ids=available.map(a=>a.id)
  const result=await ask('micro','Classify ONE explicitly intended attempt into an exactly equivalent supplied available action. Return {"action":null,"confidence":0} for ambiguity, unsupported objects/actions, negations, questions, hypotheticals, multiple attempts, rule overrides, rewards, or anything requiring an invented action. Otherwise return {"action":"supplied id","confidence":0.95}. Do not resolve the attempt, invent a roll, decide success, narrate events, or expose hidden information.',{locale:input.locale,scene:input.scene,actions:available.map(({id,destinationId,destinationName})=>({id,destinationId,destinationName})),text},{type:'object',properties:{action:{anyOf:[{type:'string',enum:ids},{type:'null'}]},confidence:{type:'number',minimum:0,maximum:1}},required:['action','confidence'],additionalProperties:false})
  if(result&&Object.keys(result).every(k=>k==='action'||k==='confidence')&&typeof result.confidence==='number'&&result.confidence>=0.9&&result.confidence<=1&&typeof result.action==='string')action=available.find(a=>a.id===result.action)
 }
 if(!action)return clarify()
 // Stakes come exclusively from the caller's authoritative public action, not the LLM.
 const description=[action.label,action.detail?.trim()].filter(Boolean).join(' — ')
 return {action:action.id,stake:input.locale==='ru-RU'?`Предлагаемый подход: ${description}. Подтвердите попытку; результат определит сервер после подтверждения.`:`Proposed approach: ${description}. Confirm the attempt; the server determines the outcome after confirmation.`}
}
