import type {Scene} from './table-scene.ts'
import {tableDecisionDetail} from './table-decision-detail.ts'
import {tableMarketView} from './table-market.ts'
import {tableRitualDetail} from './table-ritual-detail.ts'

/** Authenticated seat or the public face of a shared device. Never take a role
 * from the request. In particular, the host is a player, not the Keeper. */
export function tablePanels(scene:Scene, seat:string|null) {
 const locale=scene.config.locale
 const decision=scene.combat?tableDecisionDetail(scene.combat,seat,locale,scene.actors):null
 const viewer=seat?{kind:'player' as const,playerId:seat}:{kind:'public' as const}
 const rituals=tableRitualDetail(scene,viewer,scene.s4RitualEvents)
 const market=tableMarketView(scene,seat??undefined)
 return {
  ...(decision?{decision}:{}),
  ...(market?{market}:{}),
  ...((rituals.active.length||rituals.available.length||rituals.lastEvent)?{rituals}:{})
 }
}
export const privatePanelCommand=(id:string)=>/^(?:market:(?!open$)|ritual:|mastery:)/.test(id)
