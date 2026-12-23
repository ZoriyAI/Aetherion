/** Explicit actor hazards; no scene, terrain or breathing trigger is inferred.
 * SRD5.2 pp178,189. The room persists this state with its ordinary combat turn.
 */
import type {PartyCombat} from './party-combat.ts';
import type {Session} from './session.ts';
import type {RNG} from './game.ts';
import {refreshPartyAuraSpeeds} from './party-spell-effects.ts';
import {burningStartOfTurn,extinguishBurning,suffocationEndOfTurn,breathCapacityRounds} from './world-physics.ts';
export type PartyActorHazards={source:string;burning:boolean;suffocating:boolean;suffocationExhaustion:number;breath?:{capacityRounds:number;roundsRemaining:number};lastStartTurn?:number;lastEndTurn?:number};
export type PartyHazardChanges={burning?:boolean;suffocating?:boolean;holdingBreath?:boolean;constitutionModifier?:number};
function exhaustion(c:PartyCombat,actors:Record<string,Session>,id:string,value:number){
 const a=c.state.actors[id],delta=value-a.exhaustion,p=c.profiles[id];a.exhaustion=value;
 if(delta){p.weapon.bonus-=2*delta;p.dagger.bonus-=2*delta;p.conSave-=2*delta;for(const key of Object.keys(p.saves) as (keyof typeof p.saves)[])p.saves[key]-=2*delta;for(const spell of Object.values(p.spells))spell.bonus-=2*delta;}
 const g=actors[id];if(g){g.hero.exhaustion=value;g.pilot!.sheet.exhaustion=value;}
 if(value===6){a.dead=true;a.concentrating=null;a.readied=null;}
 refreshPartyAuraSpeeds(c);
}
/** suffocating=true means the caller has confirmed choking or expired breath.
 * Clear it only when the creature can breathe again; that removes its tracked
 * suffocation levels, preserving other exhaustion and never resurrecting it. */
export function setPartyHazards(c:PartyCombat,actors:Record<string,Session>,id:string,changes:PartyHazardChanges,source:string){
 if(!c.state.actors[id]||typeof source!=='string'||!source.trim())throw new RangeError('Hazard needs an actor and explicit source');
 for(const value of [changes.burning,changes.suffocating,changes.holdingBreath])if(value!==undefined&&typeof value!=='boolean')throw new RangeError('Hazard activity must be explicit');
 if(changes.holdingBreath&&changes.suffocating)throw new RangeError('Holding breath and already suffocating are distinct states');
 let capacity:number|undefined;
 if(changes.holdingBreath){
  const score=actors[id]?.pilot?.sheet.abilities.con;
  const actual=score===undefined?changes.constitutionModifier:Math.floor((score-10)/2);
  if(actual===undefined)throw new RangeError('Holding breath requires actual Constitution');
  if(score!==undefined&&changes.constitutionModifier!==undefined&&changes.constitutionModifier!==actual)throw new RangeError('Constitution modifier contradicts the actor sheet');
  capacity=breathCapacityRounds(actual);
  if(c.hazards?.[id]?.suffocating&&!c.hazards[id].breath&&changes.suffocating!==false)throw new RangeError('Cannot replenish breath without breathing');
 }
 c.hazards??={};const h=c.hazards[id]??={source,burning:false,suffocating:false,suffocationExhaustion:0};h.source=source;
 if(changes.burning!==undefined)h.burning=changes.burning;
 if(changes.suffocating===false||changes.holdingBreath===false){
  if(h.suffocationExhaustion)exhaustion(c,actors,id,Math.max(0,c.state.actors[id].exhaustion-h.suffocationExhaustion));
  h.suffocationExhaustion=0;h.suffocating=false;h.breath=undefined;
 }
 if(changes.suffocating!==undefined)h.suffocating=changes.suffocating;
 if(changes.suffocating===true)h.breath=undefined;
 if(capacity!==undefined&&!h.breath){
  // Repeating the same environmental observation cannot refill the lungs.
  h.breath={capacityRounds:capacity,roundsRemaining:capacity};
 }
}
export function partyBurningTick(c:PartyCombat,id:string,rng:RNG){
 const h=c.hazards?.[id];if(!h||!h.burning||c.state.actors[id].dead||h.lastStartTurn===c.state.turn)return;
 h.lastStartTurn=c.state.turn;return burningStartOfTurn(true,rng);
}
export function partySuffocationTick(c:PartyCombat,actors:Record<string,Session>,id:string){
 const h=c.hazards?.[id],a=c.state.actors[id];if(!h||!h.suffocating&&!h.breath||a.dead||h.lastEndTurn===c.state.turn)return;
 h.lastEndTurn=c.state.turn;const before=a.exhaustion,result=suffocationEndOfTurn(before,h.breath?.roundsRemaining);
 if(h.breath){h.breath.roundsRemaining=result.breathRoundsRemaining!;h.suffocating=result.suffocating!;}
 if(result.exhaustion===before)return;
 h.suffocationExhaustion+=result.exhaustion-before;exhaustion(c,actors,id,result.exhaustion);
 c.log.push(c.locale==='en-US'?`${c.profiles[id].name}: Suffocation · Exhaustion ${result.exhaustion}.`:`${c.profiles[id].name}: Удушье · Истощение ${result.exhaustion}.`);
}
export function partyExtinguish(c:PartyCombat,id:string){
 const h=c.hazards?.[id];if(!h?.burning)throw new RangeError('Actor is not burning');
 const result=extinguishBurning(h.burning,c.state.ledger.action===null);h.burning=result.burning;
 c.state.actors[id].conditions=[...new Set([...c.state.actors[id].conditions,'Prone' as const])];
}
