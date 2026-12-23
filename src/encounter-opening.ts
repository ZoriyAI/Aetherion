/** A GM/rules-authored account of awareness when combat starts. Surprise is not
 * a condition and never removes an action, a turn, or a Reaction (PHB2024 p23).
 * The existing initiative function remains the sole dice/modifier authority. */
export type InitiativeCircumstance={surprised?:boolean;advantage?:boolean;disadvantage?:boolean;reason:string};
export type EncounterOpening=Record<string,InitiativeCircumstance>;
export function validateEncounterOpening(opening:EncounterOpening|undefined,participants:readonly string[]):void{
 for(const [id,circumstance] of Object.entries(opening??{})){
  if(!participants.includes(id))throw new RangeError('Unknown encounter opening participant: '+id);
  if(!circumstance||typeof circumstance.reason!=='string'||!circumstance.reason.trim())throw new RangeError('Encounter awareness requires its actual source');
  for(const key of ['surprised','advantage','disadvantage'] as const)if(circumstance[key]!==undefined&&typeof circumstance[key]!=='boolean')throw new TypeError('Invalid initiative circumstance: '+key);
 }
}
