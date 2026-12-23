/** Shield (PHB2024): https://www.dndbeyond.com/spells/2619019-shield */
import type {Game} from './game.ts';
import {isClassCombat, ensureClassCombat} from './class-actions.ts';
import {spendCharacterSlot,spendClassResource} from './classes.ts';
import {characterEquipment,CHARACTER_ARMOR} from './character-equipment.ts';
import {conditionEffects,type Condition} from '../packages/rules-engine/index.ts';
export type ShieldPayment={kind:'free';resource:string}|{kind:'slot';level:number;pool:'standard'|'pact'};
/** The actual global turn is represented by the suspended packet continuation. */
export function shieldPayments(g:Game,ownTurn:boolean):ShieldPayment[]{
 if(!isClassCombat(g)||g.reactionUsed||g.hero.hp<=0||g.flags.some(f=>['antimagic','emp_antimagic','silence'].includes(f)))return [];
 const s=g.pilot!.sheet,e=characterEquipment(s);
 if(s.active.rage||!conditionEffects([...g.hero.conditions,...s.conditions] as Condition[],Math.max(g.hero.exhaustion,s.exhaustion)).canReact)return [];
 if(e.armor&&!s.armorProficiencies.includes(CHARACTER_ARMOR[e.armor].training)||e.shield&&!s.armorProficiencies.includes('shield'))return [];
 const shared=e.material?.form==='quarterstaff'&&e.weapon==='quarterstaff';
 if(2-Number(e.shield)-Number(e.weapon!==null)-Number(e.material?.access==='held'&&!shared)<1)return [];
 const state=ensureClassCombat(g),payments:ShieldPayment[]=[];
 let known=s.classes.some(c=>['wizard','sorcerer'].includes(c.classId)&&state.loadout[c.classId]?.includes('shield'));
 for(const [choice,resource] of [[s.origin.magicInitiate,'magic-initiate-free'],[s.origin.humanMagicInitiate,`magic-initiate-free:${s.origin.humanMagicInitiate?.list}`]] as const){
  if(choice?.spell!=='shield')continue;known=true;
  if((s.resources[resource]?.remaining??0)>0)payments.push({kind:'free',resource});
 }
 if(!known||ownTurn&&s.slotUsedThisTurn)return payments;
 for(let i=0;i<s.slots.standard.length;i++)if(s.slots.standard[i]>0)payments.push({kind:'slot',level:i+1,pool:'standard'});
 if(s.slots.pact.remaining>0)payments.push({kind:'slot',level:s.slots.pact.level,pool:'pact'});
 return payments;
}
export function shieldPaymentId(p:ShieldPayment):string{return p.kind==='free'?`reaction:shield:free:${p.resource}`:`reaction:shield:${p.pool}:${p.level}`;}
export function castSoloShield(g:Game,id:string,ownTurn:boolean):void{
 const p=shieldPayments(g,ownTurn).find(p=>shieldPaymentId(p)===id);
 if(!p||!isClassCombat(g))throw new RangeError('Shield unavailable');
 if(p.kind==='free')g.pilot!.sheet=spendClassResource(g.pilot!.sheet,p.resource);
 else {
  // An enemy turn has its own slot allowance, independent of the prior hero turn.
  if(!ownTurn)g.pilot!.sheet.slotUsedThisTurn=false;
  g.pilot!.sheet=spendCharacterSlot(g.pilot!.sheet,p.level,p.pool);
 }
 g.reactionUsed=true;g.shieldActive=true;g.shieldExpiresAtMinute=g.minutes+.1;
}
