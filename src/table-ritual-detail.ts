import type {Action} from './contract.ts';
import type {Scene} from './table-scene.ts';
import type {CampaignRitualState,RitualId} from './campaign-rituals.ts';
import {CAMPAIGN_RITUALS} from './campaign-rituals.ts';
import {tableRitualActions} from './table-rituals.ts';
import {partyCombatView} from './party-combat.ts';
import type {PartyMagicSession} from './party-spells.ts';

type Casting=NonNullable<CampaignRitualState['casting']>;
export type TableRitualViewer={kind:'public'}|{kind:'player';playerId:string}|{kind:'gm'};
export type TableRitualEvent={
 id:string;kind:'started'|'completed'|'interrupted'|'ended';casterId:string;spellId:RitualId;
 classId:Casting['classId'];startedAtMinute:number;requiredMinutes:number;atMinute:number;
 elapsedMinutes:number;slotCost:0;reason:'started'|'completed'|'voluntary'|'unknown';targetId?:string;
};
export type TableRitualTransition={action?:string;actorId?:string;outcome?:'completed'|'interrupted'};
const elapsed=(cast:Casting,minute:number)=>Math.max(0,minute-cast.startedAt);
const sameCast=(a:Casting|undefined,b:Casting|undefined)=>!!a&&!!b&&a.spellId===b.spellId&&a.classId===b.classId&&a.target===b.target&&a.startedAt===b.startedAt;

/** Capture only authoritative state transitions. An unexplained disappearance is
 * labelled ended, not a guessed failure or success. Caller outcomes must come
 * from the rule resolver, never from a client declaration or narration. */
export function captureTableRitualEvents(before:Scene,after:Scene,context:TableRitualTransition={}):TableRitualEvent[]{
 const events:TableRitualEvent[]=[];
 for(const id of new Set([...Object.keys(before.actors),...Object.keys(after.actors)])){
  const previous=before.actors[id],next=after.actors[id],old=previous?.campaignRituals?.casting,cast=next?.campaignRituals?.casting;
  if(sameCast(old,cast))continue;
  const push=(kind:TableRitualEvent['kind'],casting:Casting,reason:TableRitualEvent['reason'])=>{
   const minute=next?.minutes??previous.minutes;
   events.push({id:`${id}:${casting.startedAt}:${next?.version??previous.version}:${kind}`,kind,casterId:id,
    spellId:casting.spellId,classId:casting.classId,startedAtMinute:casting.startedAt,requiredMinutes:casting.requiredMinutes,
    atMinute:minute,elapsedMinutes:elapsed(casting,minute),slotCost:0,reason,...(casting.target?{targetId:casting.target}:{})});
  };
  if(old){
   const own=context.actorId===id;
   const explicit=own?context.outcome:undefined;
   const cancelled=own&&context.action==='ritual:cancel';
   const effect=next?.campaignRituals?.effects?.some(e=>e.spellId===old.spellId&&e.expiresAt>=old.startedAt+old.requiredMinutes+CAMPAIGN_RITUALS[old.spellId].duration);
   // Identify's result can remain equal after repeated successful casting. Its
   // changed durable result proves completion; equality requires resolver input.
   const identified=old.spellId==='identify'&&old.target&&next?.minutes>=old.startedAt+old.requiredMinutes&&
    next.campaignRituals?.identified?.[old.target]!==undefined&&JSON.stringify(previous.campaignRituals?.identified?.[old.target])!==JSON.stringify(next.campaignRituals.identified[old.target]);
   const completed=explicit==='completed'||explicit!=='interrupted'&&!cancelled&&(effect||identified);
   const interrupted=cancelled||explicit==='interrupted'||!!next&&elapsed(old,next.minutes)<old.requiredMinutes;
   push(completed?'completed':interrupted?'interrupted':'ended',old,completed?'completed':cancelled?'voluntary':'unknown');
  }
  if(cast)push('started',cast,'started');
 }
 return events;
}

function legalActions(scene:Scene,id:string):Action[]{
 if(scene.phase==='explore')return scene.floor===id&&!scene.proposal?tableRitualActions(scene,id):[];
 if(scene.phase==='combat'&&scene.combat&&scene.combat.state.actors[id]){
  // The combat authority may hydrate/refresh its working actors. Project a clone
  // so reading a panel cannot change the persisted state or future legal actions.
  return partyCombatView(structuredClone(scene.combat),structuredClone(scene.actors),id).actions.filter(a=>a.id.startsWith('ritual:'));
 }
 return [];
}

/** Server-side recipient projection. Public/shared views never inherit an actor
 * object, action label, spellbook, slots, target item or private ritual result. */
export function tableRitualDetail(scene:Scene,viewer:TableRitualViewer,events:readonly TableRitualEvent[]=[]){
 const playerId=viewer.kind==='player'&&scene.actors[viewer.playerId]?viewer.playerId:undefined;
 const gm=viewer.kind==='gm',owner=playerId?scene.actors[playerId]:undefined;
 const spell=(id:RitualId)=>({id,name:scene.config.locale==='ru-RU'?CAMPAIGN_RITUALS[id].ru:CAMPAIGN_RITUALS[id].en});
 const active=Object.entries(scene.actors).flatMap(([casterId,actor])=>{
  const casting=actor.campaignRituals?.casting;if(!casting)return [];
  const own=casterId===playerId,minutes=elapsed(casting,actor.minutes);
  return [{casterId,casterName:actor.config.heroName,status:'casting' as const,
   timer:{startedAtMinute:casting.startedAt,requiredMinutes:casting.requiredMinutes,elapsedMinutes:minutes,remainingMinutes:Math.max(0,casting.requiredMinutes-minutes)},
   slotCost:0 as const,concentrationRequired:true as const,...(gm||own?{spell:spell(casting.spellId)}:{}),
   actions:own?structuredClone(legalActions(scene,casterId)):[]}];
 });
 const last=events.at(-1);
 const lastEvent=last?{kind:last.kind,casterId:last.casterId,casterName:scene.actors[last.casterId]?.config.heroName??last.casterId,
  atMinute:last.atMinute,elapsedMinutes:last.elapsedMinutes,slotCost:0 as const,
  ...(gm||last.casterId===playerId?{spell:spell(last.spellId)}:{})}:undefined;
 const available=owner?legalActions(scene,playerId!).filter(a=>!['ritual:complete','ritual:continue','ritual:cancel'].includes(a.id)):[];
 const role=gm?'gm_keeper' as const:owner&&(active.some(a=>a.casterId===playerId)||available.length)?'active_player' as const:'other_players' as const;
 return {role,active,available:structuredClone(available),...(lastEvent?{lastEvent}:{}),
  ...(owner?{private:{slots:structuredClone(owner.pilot?.sheet.slots??null),wizardBook:[...(owner.campaignRituals?.wizardBook??[])],
   prepared:structuredClone((owner as PartyMagicSession).partySpellLoadout??owner.classCombat?.loadout??{})}}:{}),
  ...(gm?{audit:{events:structuredClone(events),casters:Object.fromEntries(Object.entries(scene.actors).filter(([,a])=>a.campaignRituals?.casting).map(([id,a])=>[id,{
   casting:structuredClone(a.campaignRituals!.casting!),worldMinute:a.minutes,
   components:[...CAMPAIGN_RITUALS[a.campaignRituals!.casting!.spellId].components],
   slots:structuredClone(a.pilot?.sheet.slots??null),wizardBook:[...(a.campaignRituals?.wizardBook??[])],
   prepared:structuredClone((a as PartyMagicSession).partySpellLoadout??a.classCombat?.loadout??{}),
   legalActions:structuredClone(legalActions(scene,id))}]))}}:{})};
}
