import {CLASS_CATALOG} from './classes.ts'
import type {Action} from './contract.ts'
import {hasIntentNegation} from './intent-language.ts'

const normalize=(text:string)=>text.toLocaleLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim()
/** Resolve an explicitly offered permanent HP choice using canonical class/level/method.
 * Labels never participate. Supplied dice and fixed totals must match source mechanics.
 */
export function recognizeHitPointChoice(actions:Pick<Action,'id'>[],text:string,constitutionScore?:number):{id:string}|undefined {
 const choices=actions.filter(a=>/^pilot:hp:[a-z-]+:\d+:(?:roll|fixed)$/u.test(a.id))
 if(!choices.length||/[?？]/u.test(text)||hasIntentNegation(text)||/[-−]\s*\d/u.test(text))return
 const clean=text.trim(),value=normalize(clean)
 const exact=choices.filter(a=>a.id===clean)
 if(exact.length)return exact.length===1?{id:exact[0].id}:undefined
 const roll=/^(?:(?:я )?(?:бросаю|бросить|кидаю|кинуть) кость хитов|(?:i )?roll (?:the |my |a )?hit (?:point )?die)$/u
 const fixed=/^(?:(?:я )?(?:беру|взять|выбираю|выбрать) (?:фиксированн(?:ое (?:значение|среднее)|ые хиты)|среднее (?:значение )?хитов)|(?:i )?(?:choose|take) (?:the )?fixed (?:value|hp|hit points))$/u
 const named=/^(?:хиты|hit points) (.+) (\d+) (бросить d(\d+)|roll d(\d+)|фиксированно (\d+)|fixed (\d+))$/u.exec(value)
 let method:'roll'|'fixed'|undefined=roll.test(value)?'roll':fixed.test(value)?'fixed':undefined
 let identity:string|undefined
 if(named){
  const cls=CLASS_CATALOG.find(c=>[c.id,c.name.ru,c.name.en].some(name=>normalize(name)===named[1]))
  if(!cls)return
  method=/^(?:бросить|roll)/u.test(named[3])?'roll':'fixed'
  const supplied=Number(named[4]??named[5]??named[6]??named[7])
  if(method==='roll'){if(supplied!==cls.hitDie)return}
  else {
   if(constitutionScore===undefined||!Number.isInteger(constitutionScore)||constitutionScore<1||constitutionScore>30)return
   const fixedGain=Math.max(1,cls.hitDie/2+1+Math.floor((constitutionScore-10)/2))
   if(supplied!==fixedGain)return
  }
  identity=`pilot:hp:${cls.id}:${Number(named[2])}:${method}`
 }
 const matching=method?choices.filter(a=>identity?a.id===identity:a.id.endsWith(':'+method)):[]
 return matching.length===1?{id:matching[0].id}:undefined
}
