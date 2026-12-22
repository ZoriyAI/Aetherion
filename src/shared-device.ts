import {randomUUID} from 'node:crypto'
import {
 assignSeatHero, createTableSession, findSilentSeatForSpotlight, handlePttVoiceIntent,
 setHostWorld, openPrivacyCurtain, revealPrivacyCurtain, type SharedTableState, type SeatIndex
} from '../engine/shared_phone_table_orchestrator_v16.ts'
import type {Action} from './contract.ts'
import type {Scene,HeroRequest} from './table-scene.ts'
import {sceneActions,resolveExploration,stepCombat,announce} from './table-scene.ts'
import {partyCombatView} from './party-combat.ts'
import {hasIntentNegation} from './intent-language.ts'
import type {TableIntentProposal} from './table-intent.ts'

type Plan={seat:SeatIndex,id:string,action:string,text:string,stake:string}
export type SharedDevice={table:SharedTableState,plans:Plan[]}
const ru=(s:Scene)=>s.config.locale==='ru-RU'
export function prepareDevice(s:Scene,count:number){
 const c=s.config
 const table=setHostWorld(createTableSession(count as SeatIndex,'shared_device',c.strictDnd2024!==false),{
  worldId:c.worldId!,settingTag:c.setting,worldPrompt:c.worldPrompt,laws:c.laws,linesAndVeils:[c.lines,c.veils].filter(Boolean).join('\n')})
 s.shared={table,plans:[]}
 s.gm=ru(s)?table.gmLastSpeech:'The world is ready. Player one, introduce your hero and choose a calling.'
}
export function seatProfile(s:Scene,p:string,seat:SeatIndex,hero:HeroRequest){
 const device=s.shared!,g=s.actors[p],name=hero.playerRealName
 if(typeof name!=='string'||!name.trim()||name.length>60)throw new Error('player_name')
 const role=s.config.worldRoster!.classes.find(c=>c.canonicalId==='class:'+g.config.classId)!
 device.table=assignSeatHero(device.table,seat,{playerRealName:name.trim(),heroName:g.config.heroName,canonicalClassId:role.canonicalId,
  displayClassName:role.diegeticName,canonicalSpeciesId:'species:'+g.config.speciesId,backgroundId:'background:'+g.config.backgroundId,
  maxHp:g.hero.maxHp,ac:g.hero.ac})
 s.gm=ru(s)?device.table.gmLastSpeech:`${name.trim()} plays ${g.config.heroName}, ${role.diegeticName}. HP ${g.hero.maxHp}, AC ${g.hero.ac}.`
}
export function deviceActions(s:Scene,p:string):Action[]{
 if(!p||!s.actors[p])return []
 if(s.phase==='combat'&&s.combat&&!s.combat.window&&p===s.floor)return partyCombatView(s.combat,s.actors,p).actions
 if(s.phase!=='explore')return []
 // A found route can be used without revealing its contents to the shared screen.
 return sceneActions({...s,floor:p},p).map(a=>a.id==='reveal'||a.id==='open'?{id:a.id,label:a.label}:a)
}
export function combatProposal(s:Scene,p:string,statement:string):TableIntentProposal{
 const clean=(text:string)=>text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()
 const text=clean(statement)
 const actions=deviceActions(s,p)
 const decline={clarification:ru(s)?'Уточните действие и цель. Выберите доступный вариант на панели героя.':'Specify your action and target or choose an available action.'}
 if(!text||hasIntentNegation(statement)||/[?？]/u.test(statement))return decline
 const exact=actions.filter(a=>clean(a.label)===text)
 if(exact.length===1)return {action:exact[0].id,stake:exact[0].label}
 const ids:Record<string,RegExp>={dodge:/^(уклонение|уклоняюсь|dodge)$/,dash:/^(рывок|dash)$/,disengage:/^(отход|отхожу|disengage)$/,end:/^(завершаю ход|конец хода|end turn)$/}
 const action=actions.find(a=>ids[a.id]?.test(text))
 return action?{action:action.id,stake:action.label}:decline
}
export function conflict(plans:Plan[]){
 const active=plans.map(p=>p.action)
 return active.some(a=>a==='force'||a==='encounter')&&active.some(a=>['listen','inspect','sneak','negotiate'].includes(a))
}
export function queuePlan(s:Scene,p:string,seat:SeatIndex,text:string,proposal:TableIntentProposal,fail:(message:string)=>never){
 const device=s.shared!
 if(device.plans.some(q=>q.seat===seat))return fail('proposal')
 if('clarification' in proposal){announce(s,proposal.clarification);return}
 const action=deviceActions(s,p).find(a=>a.id===proposal.action)
 if(!action)return fail('unavailable')
 const draft=handlePttVoiceIntent(device.table,{seatIndex:seat,transcript:text,nowMs:Date.now(),bargeIn:true})
 device.table=draft.state
 // Keep the submitted text and derived action separate. Only the server picks the stake.
 device.plans.push({seat,id:randomUUID(),action:action.id,text,stake:proposal.stake})
 if(conflict(device.plans))announce(s,ru(s)?'Силовой план выдаст скрытный. Обсудите, чью заявку подтвердить первой.':'Force would expose the quiet approach. Decide whose plan goes first.')
 else announce(s,ru(s)?'Обсудите ставку. До подтверждения мы ничего не тратим.':'Review the stakes. Nothing is spent until you confirm.')
}
export function decidePlan(s:Scene,ids:string[],seat:SeatIndex,id:string|undefined,accept:boolean|undefined,fail:(message:string)=>never){
 const device=s.shared!,p=ids[seat-1]
 const plan=device.plans.find(plan=>plan.seat===seat&&plan.id===id)
 if(!plan||typeof accept!=='boolean')return fail('proposal')
 device.plans=device.plans.filter(q=>q!==plan)
 device.table.pendingIntents=device.table.pendingIntents.filter(i=>i.seatIndex!==seat)
 if(!accept){announce(s,ru(s)?'Заявка отменена. Ресурсы сохранены.':'Plan cancelled. No resources spent.');return}
 if(!deviceActions(s,p).some(a=>a.id===plan.action))return fail('unavailable')
 if(s.phase==='explore'){
  if(s.help&&s.help.ally!==p)s.help=undefined
  s.floor=p
  resolveExploration(s,ids,p,plan.action)
 }else if(s.phase==='combat'&&s.floor===p&&!s.combat?.window)stepCombat(s,p,plan.action)
 else return fail('not_your_turn')
 if(s.phase!=='explore'){device.plans=[];device.table.pendingIntents=[]}
}
export function publicDevice(s:Scene,ids:string[]){
 const device=s.shared!,table=device.table
 const reactions=ids.flatMap((id,i)=>{
  if(!s.combat?.window||!s.combat.window.eligible.includes(id))return []
  const w=partyCombatView(s.combat,s.actors,id).window
  if(!w?.options.length)return []
  return [{seat:i+1,trigger:w.trigger,window_id:w.id,expires_at_ms:s.deadline?.at??null,options:w.options}]
 })
 const spotlight=s.phase==='explore'?findSilentSeatForSpotlight(table,Date.now())?.seatIndex:null
 return {table_mode:'shared_device',reactions,plans:device.plans,conflict:conflict(device.plans),spotlight:spotlight??null,
  actions:device.plans.some(a=>ids[a.seat-1]===s.floor)?[]:deviceActions(s,s.floor)}
}
// The private body never enters a ROOM_SYNC, a model prompt or narration.
export function privateInfo(s:Scene,player:string,seat:SeatIndex){
 const lines=s.observations?.[player]??[]
 const curtain=openPrivacyCurtain(s.shared!.table,seat,s.actors[player]?.config.heroName??'',JSON.stringify(lines))
 const visible=revealPrivacyCurtain(curtain).privacyCurtain!
 return {type:'PRIVATE_INFO',seat_index:seat,observations:JSON.parse(visible.secretText) as string[]}
}
