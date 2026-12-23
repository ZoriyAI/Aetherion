import {sessionAct,type Session} from './session.ts'
import type {Game,RNG} from './game.ts'
import {hasIntentNegation} from './intent-language.ts'
const numbers:Record<string,number>={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,один:1,одну:1,два:2,две:2,три:3,четыре:4,пять:5,шесть:6,семь:7,восемь:8}
export function timedRestMinutes(line:string){
 const value=line.toLowerCase().replace(/ё/g,'е').trim().replace(/[.!]+$/u,'')
 if(hasIntentNegation(line)||/[?？]/u.test(line))return undefined
 const match=/^(?:(?:я )?(?:начинаю (?:долгий|длинный) отдых|отдыхаю)(?: на)? ([\p{L}\d]+) (час|часа|часов|минуту|минуты|минут)(?: до (?:своей )?вахты)?|(?:i )?(?:begin (?:a )?long rest|rest) for ([\p{L}\d]+) (hours?|minutes?)(?: until (?:my )?watch)?)$/u.exec(value)
 if(!match)return undefined
 const token=match[1]??match[3],n=/^\d+$/u.test(token)?Number(token):numbers[token]
 if(!Number.isSafeInteger(n)||n<1)return undefined
 const minutes=n*(/^(?:час|hour)/u.test(match[2]??match[4])?60:1)
 return minutes<=1440?minutes:undefined
}
/** Timed downtime is an explicit spoken duration, never a client-invented event. */
export function declareTimedRest(source:Game,line:string,rng?:RNG):Game|{error:string}|undefined{
 const minutes=timedRestMinutes(line)
 if(minutes===undefined)return undefined
 if(source.config.strictDnd2024!==true)return {error:'unavailable'}
 try{return sessionAct(source as Session,source.longRest?'rest:continue':'long-rest',line,rng)}catch{return {error:'unavailable'}}
}
