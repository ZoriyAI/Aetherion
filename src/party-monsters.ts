/** Explicit server-selected monster combat profiles. SRD5.2 pp254,302.
 * The gate is an owner-approved weaker setting variant, never the CR6 Mage.
 */
import type {PartyCombat} from './party-combat.ts';
import {boundSrdMonster,nativeFields,srdCreatureType,assertSrdOverlap} from './srd-mechanics.ts';
import type {PartyWeapon} from './party-combat-rules.ts';
import {SuddenEventsEngine,type IMonsterStatblock,type MonsterEventState} from '../packages/rules-engine/events.ts';
import type {RNG} from './game.ts';
import {conditionEffects} from '../packages/rules-engine/index.ts';
export type PartyMageProfile='gate-protective-v1'|'srd52-mage';
export type PartyMonsterRuntime={block:IMonsterStatblock<PartyWeapon>;state:MonsterEventState};
export const SRD_MAGE_CAPABILITIES={source:'SRD5.2 p302',implemented:['Arcane Burst','Multiattack','Protective Magic'],unavailable:['Detect Magic','Light','Mage Armor casting','Mage Hand','Prestidigitation','Fireball level4 2/day','Invisibility 2/day','Cone of Cold 1/day','Fly 1/day','Misty Step 3/day']} as const;
export function bloodiedFrenzy(c:PartyCombat,id:string):boolean{
 const actor=c.state.actors[id];
 return !!c.monsters?.[id]?.block.traits.bloodiedFrenzy&&actor.hp>0&&actor.hp*2<=actor.maxHp;
}
export function attachPartyMonster(c:PartyCombat,id:string,block:IMonsterStatblock<PartyWeapon>){
 if(!c.state.actors[id]||c.state.actors[id].side!=='enemy'||block.id!==id)throw new RangeError('Monster block must identify an existing enemy');
 if(!block.actions.length)throw new RangeError('Party monster requires an implemented action');
 const entry=boundSrdMonster(block.source);
 if(entry){
  // A catalog binding verifies authored executable adapters; text cannot grant
  // attacks, spells, proficiencies, recharge or reactions by name alone.
  assertSrdOverlap(entry.slug,'armorClass',block.armorClass,entry.ac);
  assertSrdOverlap(entry.slug,'maxHitPoints',block.maxHitPoints,entry.hp);
  assertSrdOverlap(entry.slug,'creatureType',block.creatureType,srdCreatureType(entry));
  if(!entry.sizeOptions?.some(size=>size===block.size.toLowerCase()))assertSrdOverlap(entry.slug,'size',block.size.toLowerCase(),entry.size);
  for(const ability of ['str','dex','con','int','wis','cha'] as const)assertSrdOverlap(entry.slug,ability,block.abilities[ability],entry.abilities[ability]);
  const speeds=Object.fromEntries(Object.entries(block.speeds).map(([key,value])=>[key.toLowerCase(),value]));
  assertSrdOverlap(entry.slug,'speeds',Object.entries(speeds).sort(),Object.entries(entry.speeds).sort());
  for(const field of ['damageImmunities','damageResistances','conditionImmunities'] as const)assertSrdOverlap(entry.slug,field,[...block[field]].map(v=>v.toLowerCase()).sort(),[...entry[field]].map(v=>v.toLowerCase()).sort());
  const native=nativeFields('monster',entry.slug);
  if(native){
   assertSrdOverlap(entry.slug,'nativeWalk',native.speeds.Walk,block.speeds.Walk);
   block={...block,speeds:{...native.speeds},armorClass:entry.ac,maxHitPoints:entry.hp,abilities:{...entry.abilities},creatureType:srdCreatureType(entry)};
  }else if(native===undefined)block={...block,armorClass:entry.ac,maxHitPoints:entry.hp,abilities:{...entry.abilities},creatureType:srdCreatureType(entry)};
 }
 const state=new SuddenEventsEngine().createMonster(block,false),a=c.state.actors[id],p=c.profiles[id];
 c.monsters??={};c.monsters[id]={block:structuredClone(block),state};
 Object.assign(a,{hp:block.maxHitPoints,maxHp:block.maxHitPoints,strength:block.abilities.str,dexterity:block.abilities.dex,speed:block.speeds.Walk??0,attacksPerAction:Math.max(1,...(block.multiattack??[]).map(m=>m.attacks.reduce((sum,v)=>sum+v.count,0)))});
 Object.assign(p,{ac:block.armorClass,saves:{...block.savingThrows},conSave:block.savingThrows.con,creatureType:block.creatureType,immunities:[...block.damageImmunities],resistances:[...block.damageResistances],vulnerabilities:[...block.damageVulnerabilities],weapon:structuredClone(block.actions[0].effect)});
}
export function configurePartyMage(c:PartyCombat,choice:PartyMageProfile){
 if(!['gate-protective-v1','srd52-mage'].includes(choice))throw new RangeError('Unknown explicit Mage profile');
 const p=c.profiles['npc-mage'],a=c.state.actors['npc-mage'];
 p.protectiveMagic={remaining:3,maximum:3,recharge:'long',source:'SRD5.2 p302 Protective Magic; '+choice};
 p.spells.shield={classId:'wizard',ability:'int',bonus:6,dc:14};p.spells.counterspell={classId:'wizard',ability:'int',bonus:6,dc:14};a.reactionFeatures=[...new Set([...a.reactionFeatures,'shield','counterspell'])];
 if(choice==='gate-protective-v1')return;
 p.name=c.locale==='en-US'?'Mage':'Маг';
 const weapon:PartyWeapon={name:'Arcane Burst',count:3,sides:8,flat:3,bonus:6,range:120,longRange:120,type:'force',ranged:true,meleeOrRanged:true};
 attachPartyMonster(c,'npc-mage',{id:'npc-mage',name:'Mage',source:'SRD5.2 p302 Mage CR6',creatureType:'Humanoid',size:'Medium',armorClass:15,maxHitPoints:81,abilities:{str:9,dex:14,con:11,int:17,wis:12,cha:11},savingThrows:{str:-1,dex:2,con:0,int:6,wis:4,cha:0},initiativeBonus:2,speeds:{Walk:30},damageImmunities:[],damageResistances:[],damageVulnerabilities:[],conditionImmunities:[],traits:{},actions:[{id:'arcane-burst',name:'Arcane Burst',effect:weapon}],multiattack:[{id:'multiattack',attacks:[{actionId:'arcane-burst',count:3}]}]});
 p.dagger={name:'Unarmed Strike',count:0,sides:4,flat:0,bonus:2,range:0,longRange:0,type:'bludgeoning',ranged:false};
 p.spells={shield:p.spells.shield,counterspell:p.spells.counterspell};p.standardSlots=[];p.pact={level:0,remaining:0};
}
function sync(c:PartyCombat,id:string){const r=c.monsters?.[id];if(!r)return;const a=c.state.actors[id];Object.assign(r.state,{hp:a.hp,dead:a.dead,conditions:[...a.conditions]});return r;}
export function partyMonsterStart(c:PartyCombat,id:string,rng:RNG){
 const r=sync(c,id);if(!r)return;
 const result=new SuddenEventsEngine(rng).startTurn(r.block,r.state,{actorId:id,turnOrdinal:c.state.turn},!!c.spellEffects?.some(e=>e.spellId==='chill-touch'&&e.targets.includes(id)));r.state=result.state;
 c.state.actors[id].hp=result.state.hp;c.state.actors[id].dead=result.state.dead;
 for(const row of result.recharge)c.log.push(c.locale==='en-US'?`${c.profiles[id].name}: Recharge d6 = ${row.face} · ${row.ready?'ready':'not ready'}`:`${c.profiles[id].name}: Перезарядка d6 = ${row.face} · ${row.ready?'готово':'не готово'}`);
}
export function partyMonsterAction(c:PartyCombat,id:string,rng:RNG):PartyWeapon[]|undefined{
 const r=sync(c,id);if(!r)return;
 const engine=new SuddenEventsEngine(rng),charged=r.block.actions.find(a=>a.recharge&&r.state.rechargeReady[a.id]);
 if(charged){const result=engine.useAction(r.block,r.state,charged.id);r.state=result.state;return [result.action.effect];}
 const multi=r.block.multiattack?.[0];if(multi){const result=engine.multiattack(r.block,r.state,multi.id);r.state=result.state;return result.actions.map(a=>a.effect);}
 const single=r.block.actions.find(a=>!a.recharge);if(!single)return [];const result=engine.useAction(r.block,r.state,single.id);r.state=result.state;return [result.action.effect];
}
export function partyMonsterLegendary(c:PartyCombat,ender:string,rng:RNG):{from:string;weapon:PartyWeapon}[]{
 const actions=[];
 for(const id of Object.keys(c.monsters??{})){
  const r=sync(c,id)!;if(id===ender||r.state.dead||r.state.lastLegendaryWindow>=c.state.turn||r.state.lastStartTurn>=c.state.turn)continue;
  const option=r.block.legendary?.actions.find(o=>o.cost<=r.state.legendaryRemaining&&(!o.maxUsesPerCycle||(r.state.legendaryActionUses[o.actionId]??0)<o.maxUsesPerCycle)&&(!r.block.actions.find(a=>a.id===o.actionId)!.recharge||r.state.rechargeReady[o.actionId]));if(!option)continue;
  if(!conditionEffects(r.state.conditions,c.state.actors[id].exhaustion).canAct)continue;
  const result=new SuddenEventsEngine(rng).legendaryAction(r.block,r.state,option.actionId,{actorId:ender,turnOrdinal:c.state.turn,phase:'end-turn'});r.state=result.state;actions.push({from:id,weapon:result.action.effect});
 }
 return actions;
}
/** Call only from the server's confirmed monster rest transition. */
export function restPartyMonsters(c:PartyCombat,kind:'short'|'long',rng:RNG){
 for(const id of Object.keys(c.monsters??{})){const r=sync(c,id)!;r.state=new SuddenEventsEngine(rng).rest(r.block,r.state,kind);}
 if(kind==='long')for(const p of Object.values(c.profiles))if(p.protectiveMagic)p.protectiveMagic.remaining=p.protectiveMagic.maximum;
}
