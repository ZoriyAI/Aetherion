/** RAW 2024 Help: Assist an Attack Roll.
 * https://www.dndbeyond.com/sources/dnd/br-2024/rules-glossary#HelpAction
 * Enemy within 5 feet of helper; next attack by any ally before helper's next
 * turn. No ally proximity, weapon, sight or proficiency requirement is invented.
 * The canonical CombatState.help owns both attack and ability-check assistance.
 */
import type {PartyCombat} from './party-combat.ts';
import type {ActionIntent} from '../packages/rules-engine/combat.ts';
import {gridDistanceFt,euclideanDistanceFt} from '../packages/rules-engine/tactical-grid.ts';

function helpDistance(c:PartyCombat,helperId:string,targetId:string):number{
 const scene=c.tacticalScene,helper=scene?.tokens[helperId],enemy=scene?.tokens[targetId];
 if(!scene||!helper||!enemy)throw new RangeError('Help requires existing authoritative tactical positions');
 return scene.distanceMetric==='euclidean'?euclideanDistanceFt(helper,enemy):gridDistanceFt(helper,enemy);
}
export function partyHelpTargets(c:PartyCombat,helperId:string):string[]{
 const helper=c.state.actors[helperId];if(!helper)throw new RangeError('Unknown helper');
 return Object.values(c.state.actors).filter(enemy=>enemy.side!==helper.side&&!enemy.dead&&enemy.hp>0&&helpDistance(c,helperId,enemy.id)<=5).map(enemy=>enemy.id);
}
export function partyHelpIntent(c:PartyCombat,helperId:string,targetId:string):Extract<ActionIntent,{action:'Help';kind:'attack'}>{
 if(!partyHelpTargets(c,helperId).includes(targetId))throw new RangeError('Help distraction requires an enemy within 5 feet');
 return {action:'Help',kind:'attack',targetId,targetDistance:helpDistance(c,helperId,targetId),assistancePossible:true};
}
export function partyHelpChoices(c:PartyCombat,helperId:string,locale:'ru-RU'|'en-US'){
 return partyHelpTargets(c,helperId).map(targetId=>({id:`help:${targetId}`,
  label:locale==='en-US'?`Help · distract ${c.profiles[targetId].name}`:`Помощь · отвлечь: ${c.profiles[targetId].name}`,
  detail:locale==='en-US'?'Action. Enemy within 5 ft of you; the next attack by an ally against it has Advantage until the start of your next turn.':'Действие. Враг в пределах 5 фт от вас; следующая атака союзника по нему получает преимущество до начала вашего следующего хода.'}));
}
