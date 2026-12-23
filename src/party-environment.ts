import {gainExhaustion2024} from '../packages/rules-engine/journey.ts';
/** Scene-authored environment facts. No action declaration creates terrain,
 * a creature's weight, a breathing state, or a wild-magic result table.
 * SRD5.2 pp178,182,195; world profile zone policy: project specification21.
 */
import type {PartyCombat} from './party-combat.ts';
import type {Session} from './session.ts';
import type {RNG} from './game.ts';
import {conditionEffects,movementSpeed,rollDice,type Condition} from '../packages/rules-engine/index.ts';
import {createWorldPhysicsProfile,zoneEffects,magicZoneEffects,flightEffects,thinIceEffects,exhaustionEffects,resolveHazardExposure,resolveFalling,type IWorldPhysicsProfile,type EnvironmentalHazard,type WorldDamageType} from './world-physics.ts';
import {setPartyHazards} from './party-monster-hazards.ts';
import {hydratePartyGrid} from './party-grid.ts';
import {partySpellSave,refreshPartyAuraSpeeds} from './party-spell-effects.ts';
export type PartyEnvironmentDamage={kind:'damage';count:number;sides:4|6|8|10|12|20|100;type:WorldDamageType};
export type PartyEnvironmentFacts={source:string;profile?:Partial<IWorldPhysicsProfile>;actors?:Record<string,{totalWeightLb?:number;constitutionModifier?:number;constitutionScore?:number;adaptedToFrigidWater?:boolean;flight?:{altitudeFeet:number;hover:boolean;magicalFlight?:boolean}}>;thinIce?:{id:string;source:string;x:number;y:number;toleranceLb:number}[];exposures?:{id:string;source:string;actorIds:string[];hazard:Exclude<EnvironmentalHazard,'suffocation'>;saveDC:number;everyOwnTurns:number;levels:number}[];wildMagicTable?:{source:string;rows:{min:number;max:number;effects:PartyEnvironmentDamage[]}[]}};
export type PartyEnvironmentState={environment?:{facts:PartyEnvironmentFacts;profile:IWorldPhysicsProfile;brokenIce:string[];immersed:Record<string,{iceId:string;ownTurns:number}>;exposureTurns:Record<string,number>;lastExposureTurn:Record<string,number>;magicCasts:string[]}};
type Hurt=(id:string,amount:number,type:WorldDamageType,source:string)=>number;
const finite=(n:number,min=0)=>{if(!Number.isFinite(n)||n<min)throw new RangeError('Invalid authored environment number');};
const source=(s:string)=>{if(typeof s!=='string'||!s.trim())throw new RangeError('Environment requires an authored source');};
export function configurePartyEnvironment(c:PartyCombat,actors:Record<string,Session>,facts:PartyEnvironmentFacts){
 source(facts.source);const profile=createWorldPhysicsProfile(facts.profile);
 if(profile.zoneModifiers.some(v=>!['emp_antimagic','vacuum','toxic_fog','wild_magic_surge'].includes(v))||new Set(profile.zoneModifiers).size!==profile.zoneModifiers.length)throw new RangeError('Invalid zone modifiers');
 for(const [id,a] of Object.entries(facts.actors??{})){
  if(!Object.hasOwn(c.state.actors,id))throw new RangeError('Unknown environment actor');
  if(a.totalWeightLb!==undefined)finite(a.totalWeightLb);
  if(a.constitutionScore!==undefined&&(!Number.isInteger(a.constitutionScore)||a.constitutionScore<1||a.constitutionScore>30))throw new RangeError('Invalid Constitution score');
  if(a.adaptedToFrigidWater!==undefined&&typeof a.adaptedToFrigidWater!=='boolean')throw new RangeError('Frigid adaptation must be explicit');
  if(a.constitutionScore!==undefined&&actors[id]&&a.constitutionScore!==actors[id].pilot!.sheet.abilities.con)throw new RangeError('Constitution contradicts actual sheet');
  if(a.constitutionModifier!==undefined&&(!Number.isInteger(a.constitutionModifier)||a.constitutionModifier< -5||a.constitutionModifier>10))throw new RangeError('Invalid actual Constitution modifier');
  if(a.flight){finite(a.flight.altitudeFeet);if(a.flight.altitudeFeet%5)throw new RangeError('Flight altitude must align with tactical grid');if(typeof a.flight.hover!=='boolean'||a.flight.magicalFlight!==undefined&&typeof a.flight.magicalFlight!=='boolean')throw new RangeError('Flight facts must be explicit');}
 }
 const ids=new Set<string>();
 for(const ice of facts.thinIce??[]){source(ice.id);source(ice.source);if(ids.has(ice.id))throw new RangeError('Duplicate ice identity');ids.add(ice.id);for(const n of [ice.x,ice.y])if(!Number.isSafeInteger(n)||n%5)throw new RangeError('Ice must align with tactical grid');finite(ice.toleranceLb,30);if(ice.toleranceLb>300||ice.toleranceLb%10)throw new RangeError('Thin ice tolerance must be a retained 3d10 × 10 roll');}
 ids.clear();for(const e of facts.exposures??[]){source(e.id);source(e.source);if(ids.has(e.id))throw new RangeError('Duplicate exposure');ids.add(e.id);if(!['extreme-cold','extreme-heat','toxic-fog'].includes(e.hazard)||!e.actorIds.length||new Set(e.actorIds).size!==e.actorIds.length||e.actorIds.some(id=>!Object.hasOwn(c.state.actors,id)))throw new RangeError('Invalid exposure actors or hazard');finite(e.saveDC);if(!Number.isSafeInteger(e.everyOwnTurns)||e.everyOwnTurns<1||!Number.isInteger(e.levels)||e.levels<1||e.levels>6)throw new RangeError('Exposure requires authored cadence and levels');}
 if(profile.zoneModifiers.includes('toxic_fog')&&!facts.exposures?.some(e=>e.hazard==='toxic-fog'))throw new RangeError('Toxic fog requires authored exposure DC and cadence');
 if(profile.zoneModifiers.includes('wild_magic_surge')){
  const table=facts.wildMagicTable;if(!table)throw new RangeError('Wild magic requires a complete authored supported effect table');source(table.source);
  let next=1;for(const row of table.rows){if(row.min!==next||!Number.isInteger(row.max)||row.max<row.min||row.max>100)throw new RangeError('Wild magic table must cover d100 once in order');next=row.max+1;if(!Array.isArray(row.effects))throw new RangeError('Wild magic effects required');for(const effect of row.effects){if(effect.kind!=='damage'||!Number.isInteger(effect.count)||effect.count<1||effect.count>100||![4,6,8,10,12,20,100].includes(effect.sides)||!Object.hasOwn(profile.damageTypeAliases,effect.type))throw new RangeError('Unsupported authored wild magic effect');}}if(next!==101)throw new RangeError('Incomplete wild magic table');
 }
 if(zoneEffects(profile).hazards.includes('suffocation'))for(const id of Object.keys(c.state.actors))if(!actors[id]&&facts.actors?.[id]?.constitutionModifier===undefined)throw new RangeError('Vacuum requires actual Constitution for every NPC');
 // All admission checks precede mutation; repeating observations never refills breath.
 if(c.environment)throw new RangeError('Encounter environment already configured');
 c.environment={facts:structuredClone(facts),profile,brokenIce:[],immersed:{},exposureTurns:{},lastExposureTurn:{},magicCasts:[]};
 if(zoneEffects(profile).hazards.includes('suffocation'))for(const id of Object.keys(c.state.actors))setPartyHazards(c,actors,id,{holdingBreath:true,constitutionModifier:facts.actors?.[id]?.constitutionModifier},facts.source);
}
export function partyEnvironmentMagicAllowed(c:PartyCombat){return !c.environment||!zoneEffects(c.environment.profile).resourceSpendingBlocked&&!magicZoneEffects(c.environment.profile,{expendedSpellSlot:false}).spellSuppressed;}
export function partyEnvironmentSpellCommitted(c:PartyCombat,id:string,castId:string,expendedSpellSlot:boolean,rng:RNG,hurt:Hurt){
 const env=c.environment;if(!env||!expendedSpellSlot||env.magicCasts.includes(castId))return;
 env.magicCasts.push(castId);const projected=zoneEffects(env.profile),result=magicZoneEffects(env.profile,{expendedSpellSlot,...(projected.wildMagicSurge&&!projected.resourceSpendingBlocked?{d20Roll:rollDice(rng,1,20)}:{})});
 if(result.wildMagicSurgeTriggered){const face=rollDice(rng,1,100),table=env.facts.wildMagicTable!,row=table.rows.find(r=>face>=r.min&&face<=r.max)!;c.log.push(`${c.profiles[id].name}: ${c.locale==='en-US'?'Wild Magic':'Дикая магия'} d100=${face} · ${table.source}`);for(const effect of row.effects)hurt(id,rollDice(rng,effect.count,effect.sides),effect.type,table.source);}
}
function setExhaustion(c:PartyCombat,actors:Record<string,Session>,id:string,value:number){
 const a=c.state.actors[id],p=c.profiles[id],old=exhaustionEffects(a.exhaustion,a.speed),next=exhaustionEffects(value,a.speed),delta=next.d20Penalty-old.d20Penalty;a.exhaustion=value;
 p.weapon.bonus-=delta;p.dagger.bonus-=delta;p.conSave-=delta;for(const ability of Object.keys(p.saves) as (keyof typeof p.saves)[])p.saves[ability]-=delta;for(const spell of Object.values(p.spells))spell.bonus-=delta;
 if(next.dead){a.dead=true;a.concentrating=null;a.readied=null;}
 if(actors[id]){actors[id].hero.exhaustion=value;actors[id].pilot!.sheet.exhaustion=value;}refreshPartyAuraSpeeds(c);
}
export function partyEnvironmentEnd(c:PartyCombat,actors:Record<string,Session>,id:string,rng:RNG){
 const env=c.environment,a=c.state.actors[id];if(!env||a.dead)return;
 const immersion=env.immersed[id],iceKey=`frigid-water:${id}`;
 if(immersion&&env.lastExposureTurn[iceKey]!==c.state.turn){
  env.lastExposureTurn[iceKey]=c.state.turn;immersion.ownTurns++;const score=actors[id]?.pilot?.sheet.abilities.con??env.facts.actors?.[id]?.constitutionScore;
  if(score===undefined)throw new RangeError('Frigid water requires actual Constitution score');
  const p=c.profiles[id],immune=p.resistances.includes('cold')||p.immunities?.includes('cold')||env.facts.actors?.[id]?.adaptedToFrigidWater;
  if(immersion.ownTurns%10===0&&immersion.ownTurns>score*10&&!immune){const save=partySpellSave(c,id,'con',10,rng);if(!save.success)setExhaustion(c,actors,id,gainExhaustion2024(a.exhaustion,1,a.speed).level);}
 }
 for(const e of env.facts.exposures??[]){const key=`${e.id}:${id}`;if(!e.actorIds.includes(id)||env.lastExposureTurn[key]===c.state.turn)continue;env.lastExposureTurn[key]=c.state.turn;const count=(env.exposureTurns[key]??0)+1;env.exposureTurns[key]=count;if(count%e.everyOwnTurns)continue;
  const save=partySpellSave(c,id,'con',e.saveDC,rng),result=resolveHazardExposure(e.hazard,{exhaustion:a.exhaustion,saveTotal:save.total,saveDC:e.saveDC,levels:e.levels});if(result.failed)setExhaustion(c,actors,id,result.exhaustion);
 }
}
/** Called after every queued transition, so Grappled/Prone/Unconscious caused
 * by a reaction or forced movement is observed before the next queued move. */
export function partyEnvironmentRefresh(c:PartyCombat,actors:Record<string,Session>,rng:RNG,hurt:Hurt){
 const env=c.environment;if(!env)return;const scene=hydratePartyGrid(c);
 for(const [id,facts] of Object.entries(env.facts.actors??{})){
  const a=c.state.actors[id],flight=facts.flight;if(!flight||flight.altitudeFeet===0)continue;
  const effects=conditionEffects(a.conditions,a.exhaustion),falls=flightEffects({flying:true,prone:a.conditions.includes('Prone')||effects.incapacitated,speedFeet:movementSpeed(a.speed,a.conditions,a.exhaustion),hover:flight.hover}).falls;
  if(falls){const height=flight.altitudeFeet;flight.altitudeFeet=0;const result=resolveFalling(env.profile,height,rng),dealt=hurt(id,result.damage,result.type,env.facts.source);if(dealt>0&&!a.conditions.includes('Prone'))a.conditions.push('Prone');c.log.push(`${c.profiles[id].name}: ${c.locale==='en-US'?'fall':'падение'} ${height} ft`);}
 }
 for(const ice of env.facts.thinIce??[]){
  const occupants=Object.values(scene.tokens).filter(t=>t.x>=ice.x&&t.x<ice.x+10&&t.y>=ice.y&&t.y<ice.y+10&&!(env.facts.actors?.[t.id]?.flight?.altitudeFeet));
  if(!occupants.length)continue;let breaks=env.brokenIce.includes(ice.id);
  if(!breaks){if(occupants.some(t=>env.facts.actors?.[t.id]?.totalWeightLb===undefined))throw new RangeError('Thin ice requires actual creature and equipment weight for every occupant');const weight=occupants.reduce((sum,t)=>sum+env.facts.actors![t.id].totalWeightLb!,0);breaks=thinIceEffects({totalWeightLb:weight,toleranceLb:ice.toleranceLb}).breaks;if(breaks)env.brokenIce.push(ice.id);}
  if(breaks)for(const token of occupants){if(env.immersed[token.id])continue;if(!actors[token.id]&&env.facts.actors?.[token.id]?.constitutionScore===undefined)throw new RangeError('Frigid water requires actual Constitution score');env.immersed[token.id]={iceId:ice.id,ownTurns:0};(c.movementEnvironment??={})[token.id]={source:ice.source,mode:'swim'};if(c.hazards?.[token.id]?.burning)setPartyHazards(c,actors,token.id,{burning:false},ice.source);c.log.push(`${c.profiles[token.id].name}: ${c.locale==='en-US'?'ice breaks; immersed in frigid water':'лёд проломлен; погружение в ледяную воду'}`);}
 }
}

/** Stop walking at the first square whose ice loses support, including squares
 * crossed on a longer move. A jump remains airborne until its landing. */
export function partyEnvironmentMovementDestination(c:PartyCombat,id:string,to:number){
 const env=c.environment;if(!env||env.immersed[id]||env.facts.actors?.[id]?.flight?.altitudeFeet)return to;const scene=hydratePartyGrid(c),token=scene.tokens[id],direction=Math.sign(to-token.x);
 for(let x=token.x+direction*5;direction&&Math.abs(x-token.x)<=Math.abs(to-token.x);x+=direction*5)for(const ice of env.facts.thinIce??[]){if(x<ice.x||x>=ice.x+10||token.y<ice.y||token.y>=ice.y+10)continue;
  if(env.brokenIce.includes(ice.id))return x;const ids=[id,...Object.values(scene.tokens).filter(t=>t.id!==id&&t.x>=ice.x&&t.x<ice.x+10&&t.y>=ice.y&&t.y<ice.y+10&&!env.facts.actors?.[t.id]?.flight?.altitudeFeet).map(t=>t.id)];
  if(ids.some(actor=>env.facts.actors?.[actor]?.totalWeightLb===undefined))throw new RangeError('Thin ice requires actual creature and equipment weight for every occupant');
  if(thinIceEffects({totalWeightLb:ids.reduce((sum,actor)=>sum+env.facts.actors![actor].totalWeightLb!,0),toleranceLb:ice.toleranceLb}).breaks)return x;
 }return to;
}
