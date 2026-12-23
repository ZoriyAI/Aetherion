import {randomUUID} from 'node:crypto'
import {
 assignSeatHero, createTableSession, findSilentSeatForSpotlight, handlePttVoiceIntent,
 setHostWorld, openPrivacyCurtain, revealPrivacyCurtain, type SharedTableState, type SeatIndex
} from '../engine/shared_phone_table_orchestrator_v16.ts'
import type {Action} from './contract.ts'
import type {Scene,HeroRequest} from './table-scene.ts'
import {sceneActions,resolveExploration,stepCombat,announce} from './table-scene.ts'
import {partyCombatView} from './party-combat.ts'
import {matchCombatAction} from './table-combat-intent.ts'
import {influenceAction} from './table-influence.ts'
import type {TableIntentProposal} from './table-intent.ts'
import {PARTY_SPELLS} from './party-combat-rules.ts'

type Plan={seat:SeatIndex,id:string,action:string,text:string,stake:string}
export type SharedDevice={table:SharedTableState,plans:Plan[],narrationSeq?:number}
const ru=(s:Scene)=>s.config.locale==='ru-RU'
export function prepareDevice(s:Scene,count:number){
 const c=s.config
 const table=setHostWorld(createTableSession(count as SeatIndex,'shared_device',c.strictDnd2024!==false),{
  worldId:c.worldId!,settingTag:c.setting,worldPrompt:c.worldPrompt,laws:c.laws,linesAndVeils:[c.lines,c.veils].filter(Boolean).join('\n')})
 s.shared={table,plans:[],narrationSeq:1}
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
 const actions=deviceActions(s,p)
 const decline={clarification:ru(s)?'Уточните действие и цель. Выберите доступный вариант на панели героя.':'Specify your action and target or choose an available action.'}
 if(!actions.length||s.phase!=='combat'||!s.combat)return decline
 const participants=partyCombatView(s.combat,s.actors,p).participants
 const players=Object.keys(s.actors)
 const targets=participants.map(t=>({id:t.id,name:t.name,side:t.side,...(players.includes(t.id)?{seat:players.indexOf(t.id)+1}:{})}))
 const weapon=s.combat.weaponsStowed?.includes(p)?'Unarmed Strike':s.combat.profiles[p].weapon.name
 const action=matchCombatAction(statement,actions,targets,p,{weapon})
 return action?{action:action.id,stake:[action.label,action.detail].filter(Boolean).join(' · ')}:decline
}
/** A declaration already names the ordinary action and its target. Optional
 * resources and area risks remain separate decisions, never inferred payments. */
export function directCombatDeclaration(s:Scene,p:string,proposal:TableIntentProposal):proposal is Extract<TableIntentProposal,{action:string}>{
 if(s.config.strictDnd2024!==true||s.phase!=='combat'||!s.combat||s.combat.window||s.floor!==p||s.proposal||s.shared?.plans.length||!('action' in proposal))return false
 const action=partyCombatView(s.combat,s.actors,p).actions.find(a=>a.id===proposal.action)
 if(!action)return false
 if(/^(?:end-turn|dodge|dash|disengage|extinguish-burning|start-order:death-first|start-order:burning-first|end-order:effects-first|end-order:hazard-first|stand|stow-weapon|draw-weapon|stow-focus|draw-focus|end-concentration)$/.test(action.id))return true
 const [kind,selection]=action.id.split(':')
 if(kind==='attack'||kind==='throw'){const target=s.combat.state.actors[selection];return !!target&&target.side!==s.combat.state.actors[p].side}
 // A specifically named cantrip has no hidden spell-slot or class-use choice.
 const spell=kind==='cast'?PARTY_SPELLS[selection]:undefined
 return !!spell&&spell.level===0&&!spell.area
}
export function conflict(plans:Plan[]){
 const active=plans.map(p=>p.action)
 return active.some(a=>a==='force'||a==='encounter')&&active.some(a=>['listen','inspect','sneak','negotiate'].includes(a))
}
export function queuePlan(s:Scene,p:string,seat:SeatIndex,text:string,proposal:TableIntentProposal,fail:(message:string)=>never){
 const device=s.shared!
 if(device.plans.some(q=>q.seat===seat))return fail('proposal')
 if('clarification' in proposal){announce(s,proposal.clarification);return}
 const action=deviceActions(s,p).find(a=>a.id===proposal.action)??influenceAction(s,p,proposal.action)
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
 if(!deviceActions(s,p).some(a=>a.id===plan.action)&&!influenceAction(s,p,plan.action))return fail('unavailable')
 if(s.phase==='explore'){
  if(s.help&&s.help.ally!==p)s.help=undefined
  s.floor=p
  resolveExploration(s,ids,p,plan.action)
 }else if(s.phase==='combat'&&s.floor===p&&!s.combat?.window)stepCombat(s,p,plan.action)
 else return fail('not_your_turn')
 if(s.phase!=='explore'){device.plans=[];device.table.pendingIntents=[]}
}
/** Legacy scenes start from the durable campaign version, never capped history.
 * The next public emission persists a dedicated sequence in the same commit. */
export function publicNarrationSequence(s:Scene,legacyVersion=0):number{
 const seq=s.shared?.narrationSeq??legacyVersion;
 if(!Number.isSafeInteger(seq)||seq<0)throw new Error('narration_sequence_invalid');
 return seq;
}
export function commitPublicNarration(s:Scene,legacyVersion:number,emitted:boolean):void{
 if(!s.shared)return;
 const seq=publicNarrationSequence(s,legacyVersion);
 if(emitted&&seq===Number.MAX_SAFE_INTEGER)throw new Error('narration_sequence_exhausted');
 s.shared.narrationSeq=seq+Number(emitted);
}
export function publicDevice(s:Scene,ids:string[],legacyVersion=0){
 const device=s.shared!,table=device.table
 const reactions=ids.flatMap((id,i)=>{
  if(!s.combat?.window||!s.combat.window.eligible.includes(id))return []
  const w=partyCombatView(s.combat,s.actors,id).window
  if(!w?.options.length)return []
  return [{seat:i+1,trigger:w.trigger,kind:w.kind,consumesReaction:w.consumesReaction,window_id:w.id,expires_at_ms:s.deadline?.at??null,options:w.options}]
 })
 const spotlight=s.phase==='explore'?findSilentSeatForSpotlight(table,Date.now())?.seatIndex:null
 return {table_mode:'shared_device',narration_seq:publicNarrationSequence(s,legacyVersion),reactions,plans:device.plans,conflict:conflict(device.plans),spotlight:spotlight??null,
  actions:device.plans.some(a=>ids[a.seat-1]===s.floor)?[]:deviceActions(s,s.floor)}
}
// The private body never enters a ROOM_SYNC, a model prompt or narration.
export function privateInfo(s:Scene,player:string,seat:SeatIndex){
 const lines=s.observations?.[player]??[]
 const curtain=openPrivacyCurtain(s.shared!.table,seat,s.actors[player]?.config.heroName??'',JSON.stringify(lines))
 const visible=revealPrivacyCurtain(curtain).privacyCurtain!
 return {type:'PRIVATE_INFO',seat_index:seat,observations:JSON.parse(visible.secretText) as string[]}
}
