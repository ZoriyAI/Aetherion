import { resolveVision2024, resolveWaterFallDamage2024, resolveExtremeTemperature2024, isFrigidWaterSafe2024, resolveWindAndRain2024 } from '../engine/world_physics_environment_v14.ts';
/** v7 server domain. Pure transitions; callers own admission, action economy and persistence.
 * Save/check inputs are final totals. Rules are the supplied v7 pilot policy.
 */
import { coverEffects, resolveFalling, resolvePush, type IWorldPhysicsProfile, type WorldDamageType, type WorldRng } from './world-physics.ts';
import { resolveGrappleOrShove2024, resolveObjectDamage2024, resolveUnderwaterAttack2024, hasToolSkillAdvantage2024, type ObjectMaterial as AuthorMaterial, type ObjectSize as AuthorSize, type DamageType as AuthorDamageType } from '../engine/dnd2024_core_mechanics_v13.ts';
import { concentrationDC, getConcentrationDC2024, resolveFinalDamage2024 } from '../packages/rules-engine/index.ts';
export type Ability = 'str'|'dex'|'con'|'int'|'wis'|'cha';
export type LocalizedName = {ru:string;en:string};
export const SKILLS = [
 ['athletics','str','Атлетика','Athletics'], ['acrobatics','dex','Акробатика','Acrobatics'],
 ['sleight_of_hand','dex','Ловкость рук','Sleight of Hand'], ['stealth','dex','Скрытность','Stealth'],
 ['arcana','int','Магия','Arcana'], ['history','int','История','History'], ['investigation','int','Анализ','Investigation'],
 ['nature','int','Природа','Nature'], ['religion','int','Религия','Religion'], ['animal_handling','wis','Уход за животными','Animal Handling'],
 ['insight','wis','Проницательность','Insight'], ['medicine','wis','Медицина','Medicine'], ['perception','wis','Внимательность','Perception'],
 ['survival','wis','Выживание','Survival'], ['deception','cha','Обман','Deception'], ['intimidation','cha','Запугивание','Intimidation'],
 ['performance','cha','Выступление','Performance'], ['persuasion','cha','Убеждение','Persuasion'],
].map(([id,ability,ru,en])=>({id,ability,name:{ru,en}})) as readonly {id:SkillId;ability:Ability;name:LocalizedName}[];
export type SkillId = 'athletics'|'acrobatics'|'sleight_of_hand'|'stealth'|'arcana'|'history'|'investigation'|'nature'|'religion'|'animal_handling'|'insight'|'medicine'|'perception'|'survival'|'deception'|'intimidation'|'performance'|'persuasion';
function number(value:number,name:string,min=-Infinity) {if(!Number.isFinite(value)||value<min)throw new RangeError(`${name} must be finite and >= ${min}`);return value;}
function integer(value:number,name:string,min=0,max=Number.MAX_SAFE_INTEGER) {number(value,name,min);if(!Number.isInteger(value)||value>max)throw new RangeError(`${name} must be an integer <= ${max}`);return value;}
export interface SkillEntry {id:SkillId;ability:Ability;name:LocalizedName;modifier:number;proficient:boolean;expertise:boolean;passive:number}
export function createSkillSheet(input:{abilities:Record<Ability,number>;proficiencyBonus:number;proficientSkills?:readonly SkillId[];expertiseSkills?:readonly SkillId[]}):Record<SkillId,SkillEntry> {
 integer(input.proficiencyBonus,'proficiencyBonus',0,6);
 for(const score of Object.values(input.abilities))integer(score,'ability score',1,30);
 for(const id of [...input.proficientSkills??[],...input.expertiseSkills??[]])if(!SKILLS.some(s=>s.id===id))throw new RangeError('Unknown skill');
 return Object.fromEntries(SKILLS.map(skill=>{const expertise=input.expertiseSkills?.includes(skill.id)??false;const proficient=expertise||(input.proficientSkills?.includes(skill.id)??false);const modifier=Math.floor((input.abilities[skill.ability]-10)/2)+input.proficiencyBonus*(expertise?2:proficient?1:0);return [skill.id,{...skill,name:{...skill.name},modifier,proficient,expertise,passive:10+modifier}];})) as Record<SkillId,SkillEntry>;
}
export function skillCheck(input:{skill:SkillEntry;faces:readonly number[];dc:number;toolProficient?:boolean;toolApplicable?:boolean;helperProficient?:boolean;disadvantage?:boolean}) {
 number(input.dc,'dc',0);const advantage=(hasToolSkillAdvantage2024(input.skill.proficient,!!input.toolProficient)&&!!input.toolApplicable)||!!input.helperProficient;
 const mode=advantage===!!input.disadvantage?'normal':advantage?'advantage':'disadvantage';const count=mode==='normal'?1:2;
 if(input.faces.length!==count)throw new Error(`Expected ${count} dice for ${mode}`);for(const die of input.faces)integer(die,'d20',1,20);
 const face=mode==='advantage'?Math.max(...input.faces):mode==='disadvantage'?Math.min(...input.faces):input.faces[0];const total=face+input.skill.modifier;
 return {mode,face,total,success:total>=input.dc};
}
export function groupCheck(totals:readonly number[],dc:number){if(totals.length<2||totals.length>4)throw new RangeError('Group requires 2..4 participants');number(dc,'dc',0);totals.forEach(t=>number(t,'total'));const successes=totals.filter(t=>t>=dc).length;return {successes,required:Math.ceil(totals.length/2),success:successes>=Math.ceil(totals.length/2)};}
export const OBJECT_MATERIAL_AC = {cloth:11,glass:13,wood:15,stone:17,iron:19,mithral:21,adamantine:23} as const;
export const OBJECT_VERBS = ['break','climb','cover','ignite','freeze','pick_lock','hack','push','loot'] as const;
export type ObjectVerb = typeof OBJECT_VERBS[number];
export type ObjectSize = 'tiny'|'small'|'medium'|'large'|'huge';
export interface IWorldObject {
 id:string;name:string;material:keyof typeof OBJECT_MATERIAL_AC;size:ObjectSize;ac:number;hp:number;maxHp:number;damageThreshold:number;
 coverProvided:'none'|'half'|'three_quarters'|'total';immunities:WorldDamageType[];vulnerabilities:WorldDamageType[];interactVerbs:ObjectVerb[];
 physicsTag?:'flammable'|'conductive'|'brittle_ice'|'explosive'|'magnetic';burning?:boolean;frozen?:boolean;locked?:boolean;looted?:boolean;
}
const AUTHOR_MATERIALS:Record<keyof typeof OBJECT_MATERIAL_AC,AuthorMaterial>={cloth:'Cloth',glass:'Crystal',wood:'Wood',stone:'Stone',iron:'Iron',mithral:'Mithral',adamantine:'Adamantine'};
const authorDamageType=(type:WorldDamageType):AuthorDamageType=>{if(!['acid','bludgeoning','cold','fire','force','lightning','necrotic','piercing','poison','psychic','radiant','slashing','thunder'].includes(type))throw new RangeError('Unknown damage type');return (type[0].toUpperCase()+type.slice(1)) as AuthorDamageType;};
const OBJECT_HP:Record<ObjectSize,number>={tiny:5,small:10,medium:18,large:27,huge:40};
export function createWorldObject(input:Pick<IWorldObject,'id'|'name'|'material'|'size'>&Partial<IWorldObject>):IWorldObject {
 if(!input.id.trim()||!input.name.trim()||!Object.hasOwn(OBJECT_MATERIAL_AC,input.material)||!Object.hasOwn(OBJECT_HP,input.size))throw new Error('Invalid world object identity/material/size');
 const defaults=input.size==='huge'?{objectAc:OBJECT_MATERIAL_AC[input.material],baseHp:OBJECT_HP.huge}:resolveObjectDamage2024({material:AUTHOR_MATERIALS[input.material],size:(input.size[0].toUpperCase()+input.size.slice(1)) as AuthorSize,resilient:true,damageThreshold:0,rawDamage:0,damageType:'Bludgeoning'});
 const maxHp=integer(input.maxHp??defaults.baseHp,'maxHp',1);const hp=integer(input.hp??maxHp,'hp',0,maxHp);
 const object:IWorldObject={...input,ac:integer(input.ac??defaults.objectAc,'ac',0),hp,maxHp,damageThreshold:integer(input.damageThreshold??0,'damageThreshold'),coverProvided:input.coverProvided??'none',immunities:[...new Set<WorldDamageType>(['poison','psychic',...input.immunities??[]])],vulnerabilities:[...new Set<WorldDamageType>([...(input.material==='cloth'?['fire' as const]:[]),...input.vulnerabilities??[]])],interactVerbs:[...input.interactVerbs??OBJECT_VERBS]};
 if(object.interactVerbs.some(v=>!OBJECT_VERBS.includes(v)))throw new Error('Unknown object verb');return object;
}
export function resolveDamage(input:{amount:number;type:WorldDamageType;flatModifier?:number;flatReduction?:number;damageThreshold?:number;saveForHalfSucceeded?:boolean;evasion?:boolean;immunities?:readonly WorldDamageType[];resistances?:readonly WorldDamageType[];vulnerabilities?:readonly WorldDamageType[]}) {
 integer(input.amount,'amount');integer(input.flatModifier??0,'flatModifier',-Number.MAX_SAFE_INTEGER);const immune=input.immunities?.includes(input.type)??false;
 const damage=resolveFinalDamage2024({rawDamage:input.amount,flatModifier:input.flatModifier,flatReduction:input.flatReduction,damageThreshold:input.damageThreshold,saveForHalfSucceeded:input.saveForHalfSucceeded,evasion:input.evasion,immune,resistant:input.resistances?.includes(input.type),vulnerable:input.vulnerabilities?.includes(input.type)});
 return {damage,immune};
}
export function damageWorldObject(object:IWorldObject,amount:number,type:WorldDamageType) {
 const copy=createWorldObject(object);integer(amount,'amount');const damageType=authorDamageType(type);
 // docs/20 and the existing live contract gate RAW damage before vulnerability.
 // The author helper reverses that order for cloth/fire; apply the gate here.
 const belowThreshold=amount<copy.damageThreshold;const immune=copy.immunities.includes(type);
 const authored=copy.size==='huge'?null:resolveObjectDamage2024({material:AUTHOR_MATERIALS[copy.material],size:(copy.size[0].toUpperCase()+copy.size.slice(1)) as AuthorSize,resilient:true,damageThreshold:0,rawDamage:amount,damageType});
 const result=authored===null?resolveDamage({amount,type,immunities:copy.immunities,vulnerabilities:copy.vulnerabilities}):resolveDamage({amount:authored.finalDamage,type,immunities:copy.immunities,vulnerabilities:copy.material==='cloth'?copy.vulnerabilities.filter(t=>t!=='fire'):copy.vulnerabilities});
 const damage=belowThreshold||immune?0:result.damage;
 return {object:{...copy,hp:Math.max(0,copy.hp-damage)},damage,belowThreshold,immune:result.immune,destroyed:copy.hp-damage<=0};
}
export interface WorldObjectInteraction {verb:ObjectVerb;damage?:number;damageType?:WorldDamageType;checkTotal?:number;dc?:number;distanceFeet?:number}
export function interactWorldObject(object:IWorldObject,input:WorldObjectInteraction,physics?:IWorldPhysicsProfile) {
 const copy=createWorldObject(object);if(!copy.interactVerbs.includes(input.verb))throw new Error('Object does not support this verb');
 if(input.checkTotal!==undefined)number(input.checkTotal,'checkTotal');if(input.dc!==undefined)number(input.dc,'dc',0);
 if(['climb','pick_lock','hack'].includes(input.verb)&&(input.dc===undefined||input.checkTotal===undefined))throw new Error('Interaction requires scene DC and final check total');
 const effects:string[]=[];let success=input.dc===undefined||input.checkTotal!==undefined&&input.checkTotal>=input.dc;let damage=0;let distanceFeet=0;
 if(copy.hp===0&&input.verb!=='loot')success=false;
 if(success)switch(input.verb){
 case 'break':{if(input.damage===undefined||input.damageType===undefined)throw new Error('Break requires resolved damage and type');const result=damageWorldObject(copy,input.damage,input.damageType);copy.hp=result.object.hp;damage=result.damage;success=damage>0;effects.push(result.destroyed?'destroyed':result.immune?'immune':result.belowThreshold?'below-threshold':'damaged');break;}
 case 'climb':effects.push('climbed');break;
 case 'cover':effects.push(`cover:${copy.coverProvided}`);break;
 case 'ignite':success=copy.physicsTag==='flammable'||copy.physicsTag==='explosive'||copy.material==='wood'||copy.material==='cloth';if(success){copy.burning=true;effects.push(copy.physicsTag==='explosive'?'ignition-requires-scene-explosion':'burning');}break;
 case 'freeze':copy.frozen=true;copy.burning=false;effects.push('frozen');break;
 case 'pick_lock':copy.locked=false;effects.push('unlocked');break;
 case 'hack':effects.push('hacked');break;
 case 'push':if(!physics)throw new Error('Push requires world physics');distanceFeet=resolvePush(physics,{kind:'push',baseFeet:input.distanceFeet??5}).distanceFeet;effects.push('pushed');break;
 case 'loot':success=!copy.locked&&!copy.looted;if(success){copy.looted=true;effects.push('looted');}break;
 }
 return {object:copy,success,effects,damage,distanceFeet,cover:coverEffects(copy.coverProvided==='three_quarters'?'three-quarters':copy.coverProvided)};
}
export function concentrationSaveDC(damage:number){integer(damage,'damage');return concentrationDC(damage);}
export function concentrationAfterDamage(damage:number,saveTotal:number){number(saveTotal,'saveTotal');const dc=getConcentrationDC2024(damage);return {required:dc!==null,dc,maintained:dc===null||saveTotal>=dc};}
export function resolveUnarmedControl(input:{kind:'grapple'|'shove';strengthModifier:number;proficiencyBonus:number;targetSaveAbility:'str'|'dex';targetSaveTotal:number;shoveMode?:'push'|'prone';eligible?:boolean;attackerSizeRank?:number;targetSizeRank?:number}) {
 integer(input.strengthModifier,'strengthModifier',-5,10);integer(input.proficiencyBonus,'proficiencyBonus',0,6);number(input.targetSaveTotal,'targetSaveTotal');if((input.attackerSizeRank===undefined)!==(input.targetSizeRank===undefined))throw new Error('Both creature sizes are required together');
 const attacker=integer(input.attackerSizeRank??2,'attackerSizeRank',0,5),target=integer(input.targetSizeRank??2,'targetSizeRank',0,5);
 const outcome=resolveGrappleOrShove2024(input.strengthModifier,input.proficiencyBonus,attacker,target,input.targetSaveTotal),dc=outcome.dc;
 const success=input.eligible!==false&&outcome.succeeded;return {dc,success,condition:success?(input.kind==='grapple'?'grappled':input.shoveMode==='prone'?'prone':null):null,speedFeet:success&&input.kind==='grapple'?0:null,disadvantageExceptGrappler:success&&input.kind==='grapple',pushFeet:success&&input.kind==='shove'&&input.shoveMode!=='prone'?5:0};
}
export interface SenseProfile {darkvision?:number;blindsight?:number;tremorsense?:number;truesight?:number}
export function lightingEffects(input:{light:'bright'|'dim'|'darkness';senses?:SenseProfile;distanceFeet:number;sharedGround?:boolean;targetGrounded?:boolean;targetBehindTotalCover?:boolean;targetInvisible?:boolean}) {
 number(input.distanceFeet,'distanceFeet',0);for(const range of Object.values(input.senses??{}))number(range,'sense range',0);
 if(!['bright','dim','darkness'].includes(input.light))throw new RangeError('Unknown light level');
 const within=(sense:keyof SenseProfile)=>(input.senses?.[sense]??-1)>=input.distanceFeet;
 const sense=within('blindsight')?'Blindsight':within('truesight')?'Truesight':within('darkvision')?'Darkvision':'Normal';
 const light={bright:'Bright',dim:'Dim',darkness:'Darkness'} as const;
 const vision=resolveVision2024(light[input.light],sense,sense!=='Normal',!!input.targetBehindTotalCover,!!input.targetInvisible);
 const tremor=within('tremorsense')&&!!input.sharedGround&&!!input.targetGrounded;
 return {blinded:vision.effectiveLight==='Darkness'&&!vision.canSeeTarget,perceptionDisadvantage:vision.perceptionDisadvantage,locatedByTremor:tremor,canSeeTarget:vision.canSeeTarget,effectiveLight:vision.effectiveLight};
}
export type V7Environment='extreme-cold'|'extreme-heat'|'frigid-water'|'slippery-ice'|'strong-wind'|'heavy-precipitation'|'underwater';
export function environmentEffects(input:{environment:V7Environment;temperatureC?:number;hasWater?:boolean;hour?:number;hourNumber?:number;constitutionScore?:number;minutes?:number;saveTotal?:number;resistances?:readonly WorldDamageType[];immunities?:readonly WorldDamageType[];armor?:'none'|'light'|'medium'|'heavy'}) {
 const {environment}=input;if(input.saveTotal!==undefined)number(input.saveTotal,'saveTotal');if(input.temperatureC!==undefined)number(input.temperatureC,'temperatureC');
 let dc:number|null=null;let cadence:'hour'|'minute'|'entry-or-turn'|null=null;let autoSuccess=false;let saveDisadvantage=false;let active=true;
 if(environment==='extreme-cold'){active=(input.temperatureC??-18)<=-18;dc=10;cadence='hour';autoSuccess=resolveExtremeTemperature2024('Cold',1,!!input.resistances?.includes('cold')||!!input.immunities?.includes('cold'),false,input.saveTotal??0).autoSucceed;}
 if(environment==='extreme-heat'){active=(input.temperatureC??38)>=38&&!input.hasWater;if(input.hour!==undefined&&input.hourNumber!==undefined)throw new Error('Choose zero-based hour or one-based hourNumber');const hourNumber=input.hourNumber===undefined?integer(input.hour??0,'hour')+1:integer(input.hourNumber,'hourNumber',1);const thermal=resolveExtremeTemperature2024('Heat',hourNumber,!!input.resistances?.includes('fire')||!!input.immunities?.includes('fire'),input.armor==='medium'||input.armor==='heavy',input.saveTotal??0);dc=thermal.autoSucceed?5+hourNumber-1:thermal.saveDc;cadence='hour';autoSuccess=thermal.autoSucceed;saveDisadvantage=thermal.hasDisadvantage;}
 if(environment==='frigid-water'){if(input.constitutionScore===undefined||input.minutes===undefined)throw new Error('Frigid water requires CON score and elapsed minutes');integer(input.constitutionScore,'CON score',1,30);number(input.minutes,'minutes',0);active=!isFrigidWaterSafe2024(input.constitutionScore,input.minutes,!!input.resistances?.includes('cold')||!!input.immunities?.includes('cold'));dc=10;cadence='minute';}
 if(environment==='slippery-ice'){dc=10;cadence='entry-or-turn';}
 const weather=resolveWindAndRain2024(environment==='strong-wind',environment==='heavy-precipitation');
 const failed=active&&!autoSuccess&&dc!==null&&input.saveTotal!==undefined&&input.saveTotal<dc;
 return {active,dc:active?dc:null,cadence:active?cadence:null,saveRequired:active&&dc!==null&&!autoSuccess&&input.saveTotal===undefined,autoSuccess,saveDisadvantage,exhaustionAdded:failed&&environment!=='slippery-ice'?1:0,prone:failed&&environment==='slippery-ice',difficultTerrain:environment==='slippery-ice',rangedWeaponDisadvantage:weather.rangedWeaponDisadv,extinguishesOpenFire:weather.openFlamesExtinguished,perceptionDisadvantage:weather.perceptionDisadv,lightlyObscured:environment==='heavy-precipitation',dispersesFog:environment==='strong-wind',fliersFallAtTurnEnd:weather.flyerMustLandOrFall,fireResistance:environment==='underwater'};
}
export function underwaterAttack(input:{kind:'melee'|'ranged';damageType:WorldDamageType;swimSpeed?:boolean;distanceFeet?:number;normalRangeFeet?:number}) {
 if(input.kind==='ranged'&&(input.distanceFeet===undefined||input.normalRangeFeet===undefined))throw new Error('Ranged underwater attack requires range');
 if(input.distanceFeet!==undefined)number(input.distanceFeet,'distanceFeet',0);if(input.normalRangeFeet!==undefined)number(input.normalRangeFeet,'normalRangeFeet',0);
 const result=resolveUnderwaterAttack2024({isRanged:input.kind==='ranged',isLongRange:input.kind==='ranged'&&input.distanceFeet!>input.normalRangeFeet!,damageType:authorDamageType(input.damageType),hasSwimSpeed:!!input.swimSpeed});
 return {disadvantage:result.hasDisadvantage,automaticMiss:result.autoMiss};
}
export function fallingIntoWater(profile:IWorldPhysicsProfile,input:{heightFeet:number;reactionAvailable:boolean;skill:'athletics'|'acrobatics';checkTotal:number},rng:WorldRng) {
 if(!['athletics','acrobatics'].includes(input.skill))throw new RangeError('Water fall requires Athletics or Acrobatics');number(input.checkTotal,'checkTotal');const falling=resolveFalling(profile,input.heightFeet,rng);const reactionSpent=input.reactionAvailable&&falling.damage>0;return {...falling,damage:resolveWaterFallDamage2024(falling.damage,reactionSpent,input.checkTotal),reactionSpent};
}
export function armorEffects(input:{kind:'none'|'light'|'medium'|'heavy';baseAC:number;dexterityModifier:number;strengthScore:number;requiredStrength?:13|15;proficient:boolean;shield?:boolean;shieldProficient?:boolean;stealthDisadvantage?:boolean}) {
 integer(input.baseAC,'baseAC',0);integer(input.dexterityModifier,'DEX modifier',-5,10);integer(input.strengthScore,'STR score',1,30);
 const untrained=input.kind!=='none'&&!input.proficient||!!input.shield&&input.shieldProficient===false;
 return {ac:input.baseAC+(input.kind==='heavy'?0:input.kind==='medium'?Math.min(2,input.dexterityModifier):input.dexterityModifier)+(input.shield?2:0),canCast:!untrained,strDexCheckDisadvantage:untrained,stealthDisadvantage:input.stealthDisadvantage??input.kind==='heavy',speedPenaltyFeet:input.requiredStrength&&input.strengthScore<input.requiredStrength?10:0};
}
export const CONSUMABLES=['alchemists-fire','acid','caltrops','ball-bearings','oil','net','healers-kit','holy-water'] as const;
export function useConsumable(input:{item:typeof CONSUMABLES[number];charges:number;saveTotal?:number;saveDC?:number;creatureType?:string;oilCoated?:boolean},rng:WorldRng) {
 integer(input.charges,'charges',0, input.item==='healers-kit'?10:Number.MAX_SAFE_INTEGER);if(input.charges===0)throw new Error('No charges');if(!CONSUMABLES.includes(input.item))throw new Error('Unknown consumable');
 const roll=(faces:number,count=1)=>Array.from({length:count},()=>integer(rng(1,faces),'die',1,faces)).reduce((a,b)=>a+b,0);
 const dc=input.item==='caltrops'?15:input.item==='ball-bearings'?10:input.item==='net'?input.saveDC:null;
 if(input.item==='net'&&dc===undefined)throw new Error('Net requires scene saveDC');if(dc!=null){number(dc,'dc',0);if(input.saveTotal===undefined)throw new Error('Consumable requires final DEX save total');number(input.saveTotal,'saveTotal');}
 const failed=dc!=null&&input.saveTotal!<dc;let damage=0;let type:WorldDamageType|null=null;let condition:string|null=null;let stabilized=false;
 switch(input.item){case 'alchemists-fire':condition='burning-1d4-per-turn';break;case 'acid':damage=roll(6,2);type='acid';break;case 'caltrops':damage=failed?1:0;type='piercing';condition=failed?'speed-0':null;break;case 'ball-bearings':condition=failed?'prone':null;break;case 'oil':condition='oil-coated';break;case 'net':condition=failed?'restrained':null;break;case 'healers-kit':stabilized=true;break;case 'holy-water':if(!input.creatureType)throw new Error('Holy water requires creature type');if(['undead','fiend'].includes(input.creatureType)){damage=roll(6,2);type='radiant';}break;}
 return {charges:input.charges-1,damage,type,condition,stabilized,dc:dc??null,oilFireBonus:input.item==='oil'?5:0};
}
export function alchemistsFireStartOfTurn(burning:boolean,rng:WorldRng){return burning?integer(rng(1,4),'die',1,4):0;}
export const MAGIC_ITEM_CATEGORIES=['Armor','Potions','Rings','Rods','Scrolls','Staffs','Wands','Weapons','Wondrous Items'] as const;
export function magicItemTemplate(input:{category:typeof MAGIC_ITEM_CATEGORIES[number];frontId:string;name:LocalizedName},profile:IWorldPhysicsProfile) {
 if(!MAGIC_ITEM_CATEGORIES.includes(input.category)||!input.frontId.trim()||!input.name.ru.trim()||!input.name.en.trim())throw new Error('Invalid magic item template');
 return {...input,name:{...input.name},worldMode:profile.magicTechMode,resourceFuelName:profile.resourceFuelName,damageAliases:{...profile.damageTypeAliases}};
}
export function partyScaling(size:number,tier:'standard'|'elite'|'boss'='standard') {
 integer(size,'party size',1,4);return {dprScale:1+0.68*(size-1),hpSynergy:1+0.05*(size-1),aoe:size>=3&&tier!=='standard',primaryFraction:size>=3&&tier!=='standard'?0.62:1,secondaryFraction:size>=3&&tier!=='standard'?0.48:0};
}
export function partyAttackDamage(baseDamage:number,size:number,tier:'standard'|'elite'|'boss') {integer(baseDamage,'baseDamage');const scale=partyScaling(size,tier);const damage=Math.floor(baseDamage*scale.dprScale);return {primary:Math.floor(damage*scale.primaryFraction),secondary:Math.floor(damage*scale.secondaryFraction)};}
