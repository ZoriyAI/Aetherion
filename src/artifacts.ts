import { resolveMagicItemLastCharge2024 } from '../engine/dnd2024_core_mechanics_v13.ts';
/** Pure, serializable v6 item mechanics. The caller owns turns, saves and target damage. */
export type ArtifactRarity = 'common'|'uncommon'|'rare'|'veryRare'|'legendary';
export type ArtifactRNG = (min:number,max:number)=>number;
export type AuraEmitter = {
  radiusFt:number; acBonus?:number; saveBonus?:number; dimLightFt?:number;
  resistances?:string[]; immunities?:string[];
  tempHp?:{amount:number|'proficiency';frequency:'combat'|'turn'};
};
export type Artifact = {
  id:string;templateId:string;name:string;rarity:ArtifactRarity;requiresAttunement:boolean;
  charges?:number;maxCharges?:number;destroyed?:boolean;consumed?:boolean;
  recharge?:{triggers:('dawn'|'reactor')[];dice:number;sides:number;bonus:number};
  spell?:{id:string;damageDice:number;dieSides:number;damageType:string;slowFt:number;maxChargesPerCast:number;saveDC?:number};
  aura?:AuraEmitter;passive?:{acBonus?:number;saveBonus?:number};
  scroll?:{spellId:string;spellLevel:number};
  curse?:{revealed:boolean;bound:boolean};
  sentience?:{purpose:string;egoCharisma:number;alignment:string};
};
export type ArtifactState = {
  items:Artifact[];attunedIds:string[];auraUses:Record<string,string>;
  lastRecharge:{dawn:number|null;reactor:number|null};
};
export class ArtifactError extends Error {
  readonly code:string;
  constructor(code:string){super(code);this.name='ArtifactError';this.code=code;}
}
const requireRule=(ok:unknown,code:string):void=>{if(!ok)throw new ArtifactError(code);};
const integer=(n:number,min=0,max=Number.MAX_SAFE_INTEGER):boolean=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const identity=(id:string):boolean=>typeof id==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,119}$/.test(id);
const rarities:ArtifactRarity[]=['common','uncommon','rare','veryRare','legendary'];
const roll=(rng:ArtifactRNG,min:number,max:number):number=>{const n=rng(min,max);requireRule(integer(n,min,max),'invalid-rng');return n;};
const dice=(rng:ArtifactRNG,count:number,sides:number):number=>Array.from({length:count},()=>roll(rng,1,sides)).reduce((a,b)=>a+b,0);
const active=(state:ArtifactState,item:Artifact):boolean=>!item.destroyed&&!item.consumed&&(!item.requiresAttunement||state.attunedIds.includes(item.id));
function validateArtifact(item:Artifact):void {
  requireRule(identity(item.id)&&identity(item.templateId),'invalid-item-id');
  requireRule(typeof item.name==='string'&&!!item.name.trim()&&rarities.includes(item.rarity)&&typeof item.requiresAttunement==='boolean','invalid-item');
  if(item.charges!==undefined||item.maxCharges!==undefined)requireRule(integer(item.maxCharges!,1,10000)&&integer(item.charges!,0,item.maxCharges),'invalid-charges');
  if(item.spell){const s=item.spell;requireRule(identity(s.id)&&integer(s.damageDice,1,100)&&integer(s.dieSides,2,100)&&integer(s.slowFt,0,1000)&&integer(s.maxChargesPerCast,1,item.maxCharges)&&typeof s.damageType==='string'&&!!s.damageType,'invalid-spell');if(s.saveDC!==undefined)requireRule(integer(s.saveDC,1,50),'invalid-save-dc');requireRule(item.charges!==undefined,'spell-needs-charges');}
  if(item.recharge){const r=item.recharge;requireRule(item.charges!==undefined&&r.triggers.length>0&&r.triggers.every(x=>x==='dawn'||x==='reactor')&&integer(r.dice,0,100)&&integer(r.sides,2,100)&&integer(r.bonus,0,10000),'invalid-recharge');}
  if(item.aura){const a=item.aura;requireRule(Number.isFinite(a.radiusFt)&&a.radiusFt>=0,'invalid-aura');for(const value of [a.acBonus,a.saveBonus,a.dimLightFt])if(value!==undefined)requireRule(integer(value,0,1000),'invalid-aura');
    if(a.tempHp){requireRule((a.tempHp.amount==='proficiency'||integer(a.tempHp.amount,1,1000))&&['combat','turn'].includes(a.tempHp.frequency),'invalid-temp-hp-aura');requireRule(a.tempHp.frequency!=='turn'||rarities.indexOf(item.rarity)>=2,'regenerating-aura-rarity');}
    for(const list of [a.resistances,a.immunities])if(list)requireRule(Array.isArray(list)&&list.every(x=>typeof x==='string'&&!!x.trim()),'invalid-aura-type');
  }
  if(item.passive)for(const value of [item.passive.acBonus,item.passive.saveBonus])if(value!==undefined)requireRule(integer(value,0,1000),'invalid-passive');
  if(item.scroll)requireRule(identity(item.scroll.spellId)&&integer(item.scroll.spellLevel,0,9)&&!item.requiresAttunement,'invalid-scroll');
  if(item.sentience)requireRule(integer(item.sentience.egoCharisma,1,30)&&typeof item.sentience.purpose==='string'&&!!item.sentience.purpose.trim()&&typeof item.sentience.alignment==='string'&&!!item.sentience.alignment.trim(),'invalid-sentience');
}
function validateState(state:ArtifactState):void {
  requireRule(Array.isArray(state.items)&&Array.isArray(state.attunedIds)&&!!state.lastRecharge&&!!state.auraUses,'invalid-artifact-state');
  const ids=new Set<string>();for(const item of state.items){validateArtifact(item);requireRule(!ids.has(item.id),'duplicate-item-id');ids.add(item.id);}
  requireRule(state.attunedIds.length<=3&&new Set(state.attunedIds).size===state.attunedIds.length,'attunement-cap');
  const templates=new Set<string>();for(const id of state.attunedIds){const item=state.items.find(x=>x.id===id);requireRule(item?.requiresAttunement&&!item.destroyed&&!item.consumed,'invalid-attunement');requireRule(!templates.has(item!.templateId),'duplicate-attunement');templates.add(item!.templateId);}
  for(const trigger of ['dawn','reactor'] as const)requireRule(state.lastRecharge[trigger]===null||integer(state.lastRecharge[trigger]!), 'invalid-recharge-event');
  requireRule(Object.values(state.auraUses).every(x=>typeof x==='string'),'invalid-aura-state');
}
function find(state:ArtifactState,id:string):Artifact {validateState(state);const item=state.items.find(x=>x.id===id);requireRule(item,'missing-item');return item!;}
const copy=(state:ArtifactState):ArtifactState=>{validateState(state);return structuredClone(state);};
function usable(state:ArtifactState,id:string,antiMagic=false):Artifact {const item=find(state,id);requireRule(!antiMagic,'antimagic');requireRule(active(state,item),'inactive-item');return item;}
const character=(level:number,pb?:number):void=>{requireRule(integer(level,1,20),'invalid-level');if(pb!==undefined)requireRule(integer(pb,2,6),'invalid-proficiency');};

export function createArtifactState(items:Artifact[]=[]):ArtifactState {
  const ids=new Set<string>();for(const item of items){validateArtifact(item);requireRule(!ids.has(item.id),'duplicate-item-id');ids.add(item.id);}
  return {items:structuredClone(items),attunedIds:[],auraUses:{},lastRecharge:{dawn:null,reactor:null}};
}

export function attuneArtifact(state:ArtifactState,id:string,context:{shortRestCompleted:boolean;level:number}):ArtifactState {
  const item=find(state,id);character(context.level);requireRule(context.shortRestCompleted,'attunement-needs-short-rest');requireRule(item.requiresAttunement&&!item.destroyed&&!item.consumed,'cannot-attune');
  if(state.attunedIds.includes(id))return copy(state);
  requireRule(state.attunedIds.length<3,'attunement-cap');
  requireRule(!state.attunedIds.some(key=>find(state,key).templateId===item.templateId),'duplicate-attunement');
  requireRule(!(item.aura?.tempHp?.frequency==='turn'&&context.level<5),'regenerating-aura-level');
  const next=copy(state);next.attunedIds.push(id);const own=find(next,id);if(own.curse)own.curse.bound=true;return next;
}

export function unattuneArtifact(state:ArtifactState,id:string):ArtifactState {
  const item=find(state,id);requireRule(!item.curse?.bound,'curse-bound');const next=copy(state);next.attunedIds=next.attunedIds.filter(x=>x!==id);return next;
}

/** Remove Curse breaks a binding; it does not erase the curse from the preserved item. */
export function breakCurseBinding(state:ArtifactState,id:string):ArtifactState {
  const item=find(state,id);requireRule(item.curse,'not-cursed');const next=copy(state);find(next,id).curse!.bound=false;next.attunedIds=next.attunedIds.filter(x=>x!==id);return next;
}

export function castChargedArtifact(state:ArtifactState,id:string,cost:number,context:{level:number;proficiency:number;spellAbilityModifier?:number;antiMagic?:boolean},rng:ArtifactRNG) {
  character(context.level,context.proficiency);const item=usable(state,id,context.antiMagic);requireRule(item.spell&&item.charges!==undefined,'not-charged-spell-item');const spell=item.spell!;
  requireRule(integer(cost,1,spell.maxChargesPerCast)&&item.charges!>=cost,'insufficient-charges');const mod=context.spellAbilityModifier??0;requireRule(integer(mod,-5,15),'invalid-spell-modifier');
  const damage=dice(rng,spell.damageDice+cost-1,spell.dieSides);
  const remaining=item.charges!-cost;const destructionRoll=remaining===0?roll(rng,1,20):null;
  const destroyed=destructionRoll!==null&&resolveMagicItemLastCharge2024(remaining,destructionRoll).itemDestroyed;
  const next=copy(state),own=find(next,id);own.charges=remaining;if(destroyed){own.destroyed=true;next.attunedIds=next.attunedIds.filter(x=>x!==id);}
  const defaultDC=item.rarity==='veryRare'||item.rarity==='legendary'?17:item.rarity==='rare'?15:13;
  return {state:next,damage,damageType:spell.damageType,slowFt:spell.slowFt,attackBonus:context.proficiency+mod,saveDC:spell.saveDC??defaultDC,destroyed,destructionRoll};
}

/** Trusted monotonic world-event ordinals make recharge replay-safe without a clock dependency. */
export function rechargeArtifacts(state:ArtifactState,event:{trigger:'dawn'|'reactor';ordinal:number},rng:ArtifactRNG):ArtifactState {
  validateState(state);
  requireRule(['dawn','reactor'].includes(event.trigger)&&integer(event.ordinal),'invalid-recharge-event');
  const last=state.lastRecharge[event.trigger];if(last!==null&&event.ordinal<=last)return copy(state);
  const next=copy(state);for(const item of next.items){validateArtifact(item);if(item.destroyed||item.consumed||!item.recharge?.triggers.includes(event.trigger))continue;
    const r=item.recharge;item.charges=Math.min(item.maxCharges!,item.charges!+dice(rng,r.dice,r.sides)+r.bonus);
  }next.lastRecharge[event.trigger]=event.ordinal;return next;
}

export function applyArtifactAuras(state:ArtifactState,context:{level:number;proficiency:number;distanceFt:number;combatId:string;turnId:string;antiMagic?:boolean;suppressedIds?:ReadonlySet<string>},existingTempHp:number) {
  validateState(state);
  character(context.level,context.proficiency);requireRule(Number.isFinite(context.distanceFt)&&context.distanceFt>=0&&integer(existingTempHp)&&identity(context.combatId)&&identity(context.turnId),'invalid-aura-context');
  const next=copy(state);let auraAC=0,auraSave=0,passiveAC=0,passiveSave=0,tempHp=existingTempHp,dimLightFt=0;
  const resistances=new Set<string>(),immunities=new Set<string>();
  if(!context.antiMagic)for(const item of next.items){validateArtifact(item);if(!active(next,item)||context.suppressedIds?.has(item.id))continue;
    if(context.distanceFt===0){passiveAC+=item.passive?.acBonus??0;passiveSave+=item.passive?.saveBonus??0;}
    const a=item.aura;if(!a||context.distanceFt>a.radiusFt)continue;
    auraAC=Math.max(auraAC,a.acBonus??0);auraSave=Math.max(auraSave,a.saveBonus??0);dimLightFt=Math.max(dimLightFt,a.dimLightFt??0);
    a.resistances?.forEach(x=>resistances.add(x));a.immunities?.forEach(x=>immunities.add(x));
    if(a.tempHp){const recurring=a.tempHp.frequency==='turn';if(recurring&&context.level<5)continue;
      const token=recurring?`turn:${context.combatId}:${context.turnId}`:`combat:${context.combatId}`;
      if(next.auraUses[item.id]!==token){const grant=a.tempHp.amount==='proficiency'?context.proficiency:a.tempHp.amount;tempHp=Math.max(tempHp,grant);next.auraUses[item.id]=token;}
    }
  }
  return {state:next,acBonus:Math.min(2,auraAC+passiveAC),saveBonus:Math.min(3,auraSave+passiveSave),tempHp,resistances:[...resistances].sort(),immunities:[...immunities].sort(),dimLightFt};
}

export function damageWithTempHp(hp:number,tempHp:number,damage:number):{hp:number;tempHp:number} {
  requireRule(integer(hp)&&integer(tempHp)&&integer(damage),'invalid-damage');return {hp:Math.max(0,hp-Math.max(0,damage-tempHp)),tempHp:Math.max(0,tempHp-damage)};
}

export function castArtifactScroll(state:ArtifactState,id:string,context:{maxSpellLevel:number;spellAbilityModifier:number;antiMagic?:boolean},rng:ArtifactRNG) {
  requireRule(integer(context.maxSpellLevel,0,9)&&integer(context.spellAbilityModifier,-5,15),'invalid-scroll-caster');const item=usable(state,id,context.antiMagic);requireRule(item.scroll,'not-scroll');
  const checked=item.scroll!.spellLevel>context.maxSpellLevel;const dc=checked?10+item.scroll!.spellLevel:null;const face=checked?roll(rng,1,20):null;const total=face===null?null:face+context.spellAbilityModifier;
  const next=copy(state);find(next,id).consumed=true;return {state:next,success:dc===null||total!>=dc,dc,roll:face,total};
}

export function resolveSentientConflict(item:Artifact,charismaSaveBonus:number,conflicting:boolean,rng:ArtifactRNG) {
  validateArtifact(item);requireRule(item.sentience&&integer(charismaSaveBonus,-20,50),'invalid-sentient-context');
  if(!conflicting)return {success:true,dc:null,roll:null,total:null};
  const dc=12+Math.floor((item.sentience!.egoCharisma-10)/2),face=roll(rng,1,20),total=face+charismaSaveBonus;return {success:total>=dc,dc,roll:face,total};
}

export const CRAFTING_COSTS={common:{gold:50,days:5},uncommon:{gold:200,days:10},rare:{gold:2000,days:50}} as const;
export function craftArtifact(state:ArtifactState,item:Artifact,resources:{gold:number;days:number;toolProficient:boolean}) {
  validateState(state);
  validateArtifact(item);requireRule(integer(resources.gold)&&integer(resources.days)&&resources.toolProficient,'crafting-tools');requireRule(Object.hasOwn(CRAFTING_COSTS,item.rarity),'unsupported-crafting-rarity');
  const cost=CRAFTING_COSTS[item.rarity as keyof typeof CRAFTING_COSTS];requireRule(resources.gold>=cost.gold&&resources.days>=cost.days,'crafting-resources');requireRule(!state.items.some(x=>x.id===item.id)&&!item.destroyed&&!item.consumed&&!item.curse?.bound,'invalid-crafted-item');
  const next=copy(state);next.items.push(structuredClone(item));return {state:next,gold:resources.gold-cost.gold,days:resources.days-cost.days};
}

export function frostWand(id:string,rarity:ArtifactRarity='uncommon'):Artifact {
  requireRule(['uncommon','rare','veryRare'].includes(rarity),'invalid-wand-rarity');const item:Artifact={id,templateId:'wand-frost-bolts',name:'Wand of Frost Bolts',rarity,requiresAttunement:true,charges:7,maxCharges:7,recharge:{triggers:['dawn'],dice:1,sides:6,bonus:1},spell:{id:'frost-bolt',damageDice:2,dieSides:6,damageType:'cold',slowFt:10,maxChargesPerCast:3}};validateArtifact(item);return item;
}
export function dawnAmulet(id:string):Artifact {return {id,templateId:'amulet-dawn',name:'Amulet of Dawn',rarity:'uncommon',requiresAttunement:true,aura:{radiusFt:10,saveBonus:1,dimLightFt:10}};}
export function valorBanner(id:string):Artifact {return {id,templateId:'banner-valor',name:'Banner of Valor',rarity:'rare',requiresAttunement:true,aura:{radiusFt:10,acBonus:1,immunities:['Frightened'],tempHp:{amount:'proficiency',frequency:'turn'}}};}
