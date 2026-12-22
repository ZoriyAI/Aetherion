/** Pilot archetype adapters for 2024 SRD abilities. Domain state is serializable. */
export type Concentration='spiritual-weapon'|'spirit-guardians'|'shield-of-faith'|null;
export type RoleState={slots:number[],slotUsed:boolean,concentration:Concentration,concentrationRounds:number,spiritualDice:number,rageRounds:number,secondWind:number};
export const supportSlots=(level:number):number[]=>[...([[2,0,0,0],[3,0,0,0],[4,2,0,0],[4,3,0,0],[4,3,2,0],[4,3,3,0],[4,3,3,1],[4,3,3,2]][Math.min(8,Math.max(1,level))-1])];
export const roleState=(level=1):RoleState=>({slots:supportSlots(level),slotUsed:false,concentration:null,concentrationRounds:0,spiritualDice:1,rageRounds:0,secondWind:level>=4?3:2});
export const slotCount=(r:RoleState)=>r.slots.reduce((a,b)=>a+b,0);
export const slotAvailable=(r:RoleState,minLevel=1)=>!r.slotUsed&&r.slots.some((n,i)=>i>=minLevel-1&&n>0);
export function spendSlot(r:RoleState,minLevel=1){const i=r.slots.findIndex((n,i)=>i>=minLevel-1&&n>0);if(r.slotUsed||i<0)throw new Error('No legal spell slot available this turn');r.slots[i]--;r.slotUsed=true;return i+1;}
export const rageUses=(level:number)=>level>=6?4:level>=3?3:2;
