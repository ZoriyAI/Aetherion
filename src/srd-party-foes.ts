/** Explicit executable adapters, checked against the complete named SRD 5.2.1
 * stat blocks and docs/srd-review/entities.monster.jsonl. Text/native admission
 * never grants an effect. See LICENSE-SRD-5.2.1-CC-BY-4.0.txt for attribution.
 */
import type {PartyCombat} from './party-combat.ts';
import type {PartyProfile,PartyWeapon} from './party-combat-rules.ts';
import {attachPartyMonster} from './party-monsters.ts';
import {srdMonster,assertSrdOverlap} from './srd-mechanics.ts';
import type {Ability,Skill} from '../packages/rules-engine/index.ts';
import type {IMonsterStatblock,MonsterSize,CreatureType} from '../packages/rules-engine/events.ts';

export const SRD_PARTY_FOE_KEYS=['guard','bandit','scout','guard-captain','riding-horse','ogre','berserker'] as const;
export type SrdPartyFoeKey=typeof SRD_PARTY_FOE_KEYS[number];
const PDF='https://media.dndbeyond.com/compendium-images/srd/5.2/SRD_CC_v5.2.1.pdf';
const PDF_SHA256='8974902d109d6e63672d7c490bde9ccf052410503d9cfa768237154fbc5e3d87';
type Stats=Record<Ability,number>;
export type SrdPartyFoe={
 key:SrdPartyFoeKey;nameEn:string;nameRu:string;cr:string;xp:number;source:string;
 provenance:{document:'SRD 5.2.1';url:string;pdfSha256:string;page:number;reviewEntityKey:string;reviewContentSha256:string};
 creatureType:CreatureType;size:MonsterSize;sizeOptions:MonsterSize[];armorClass:number;maxHitPoints:number;hitDice:string;
 abilities:Stats;savingThrows:Stats;initiativeBonus:number;speedFeet:number;proficiencyBonus:2;
 skills:Partial<Record<Skill,number>>;senses:{passivePerception:number;darkvisionFeet?:number};
 languages:string[];gear:{name:string;quantity:number}[];
 ammunition:Record<string,{kind:'thrown'|'ammunition';remaining:number|null}>;
 traits:{bloodiedFrenzy?:true};
 actions:{id:string;name:string;effect:PartyWeapon}[];
 multiattack?:IMonsterStatblock<PartyWeapon>['multiattack'];
};
const stats=(str:number,dex:number,con:number,int:number,wis:number,cha:number):Stats=>({str,dex,con,int,wis,cha});
const melee=(name:string,count:number,sides:number,flat:number,bonus:number,type:PartyWeapon['type']):PartyWeapon=>({name,count,sides,flat,bonus,type,range:5,longRange:5,ranged:false});
const ranged=(name:string,count:number,sides:number,flat:number,bonus:number,type:PartyWeapon['type'],range:number,longRange:number,thrown=false):PartyWeapon=>({name,count,sides,flat,bonus,type,range,longRange,ranged:true,...(thrown?{meleeOrRanged:true}:{})});
const action=(id:string,effect:PartyWeapon)=>({id,name:effect.name,effect});
/** All ordered combinations are retained; the server actor policy chooses one. */
const twoAttacks=(first:string,second:string):NonNullable<SrdPartyFoe['multiattack']>=>[
 {id:'multiattack',attacks:[{actionId:first,count:2}]},
 {id:'multiattack-ranged',attacks:[{actionId:second,count:2}]},
 {id:'multiattack-mixed',attacks:[{actionId:first,count:1},{actionId:second,count:1}]},
 {id:'multiattack-mixed-reversed',attacks:[{actionId:second,count:1},{actionId:first,count:1}]},
];
type AuthoredFoe=Omit<SrdPartyFoe,'key'|'source'|'provenance'|'proficiencyBonus'|'creatureType'|'size'|'sizeOptions'|'speedFeet'|'skills'|'senses'|'languages'|'gear'|'ammunition'|'traits'>&Partial<Pick<SrdPartyFoe,'creatureType'|'size'|'sizeOptions'|'speedFeet'|'skills'|'senses'|'languages'|'gear'|'ammunition'|'traits'>>;
function define(key:SrdPartyFoeKey,page:number,reviewContentSha256:string,authored:AuthoredFoe):SrdPartyFoe{
 return {key,source:`SRD5.2.1 p${page} ${authored.nameEn} CR${authored.cr}`,provenance:{document:'SRD 5.2.1',url:PDF,pdfSha256:PDF_SHA256,page,reviewEntityKey:`monster:${key}`,reviewContentSha256},proficiencyBonus:2,creatureType:'Humanoid',size:'Medium',sizeOptions:['Medium','Small'],speedFeet:30,skills:{},senses:{passivePerception:10},languages:['Common'],gear:[],ammunition:{},traits:{},...authored};
}
const authored:Record<SrdPartyFoeKey,SrdPartyFoe>={
 guard:define('guard',296,'fa8d1f60ff97bb7c28b1880781739af36e124f96f17539fc439f9155ac957e9c',{
  nameEn:'Guard',nameRu:'Стражник',cr:'1/8',xp:25,armorClass:16,maxHitPoints:11,hitDice:'2d8 + 2',abilities:stats(13,12,12,10,11,10),savingThrows:stats(1,1,1,0,0,0),initiativeBonus:1,
  skills:{perception:2},senses:{passivePerception:12},gear:[{name:'Chain Shirt',quantity:1},{name:'Shield',quantity:1},{name:'Spear',quantity:1}],
  actions:[action('spear',ranged('Spear',1,6,1,3,'piercing',20,60,true))],ammunition:{spear:{kind:'thrown',remaining:1}},
 }),
 bandit:define('bandit',261,'adfaa0319b9f4073d744b6fd5661aff49eaaa402bf31ed97e76ba630372e1e7e',{
  nameEn:'Bandit',nameRu:'Разбойник',cr:'1/8',xp:25,armorClass:12,maxHitPoints:11,hitDice:'2d8 + 2',abilities:stats(11,12,12,10,10,10),savingThrows:stats(0,1,1,0,0,0),initiativeBonus:1,
  languages:['Common',"Thieves’ Cant"],gear:[{name:'Leather Armor',quantity:1},{name:'Scimitar',quantity:1},{name:'Light Crossbow',quantity:1}],
  actions:[action('scimitar',melee('Scimitar',1,6,1,3,'slashing')),action('light-crossbow',ranged('Light Crossbow',1,8,1,3,'piercing',80,320))],ammunition:{'light-crossbow':{kind:'ammunition',remaining:null}},
 }),
 scout:define('scout',322,'62894f2e92ca334c04159c41f01b4f88bee4dcb12cfd3e89fb5a9554695e81e4',{
  nameEn:'Scout',nameRu:'Разведчик',cr:'1/2',xp:100,armorClass:13,maxHitPoints:16,hitDice:'3d8 + 3',abilities:stats(11,14,12,11,13,11),savingThrows:stats(0,2,1,0,1,0),initiativeBonus:2,
  skills:{nature:4,perception:5,stealth:6,survival:5},senses:{passivePerception:15},languages:['Common','one other language (GM choice)'],gear:[{name:'Leather Armor',quantity:1},{name:'Shortsword',quantity:1},{name:'Longbow',quantity:1}],
  actions:[action('shortsword',melee('Shortsword',1,6,2,4,'piercing')),action('longbow',ranged('Longbow',1,8,2,4,'piercing',150,600))],multiattack:twoAttacks('shortsword','longbow'),ammunition:{longbow:{kind:'ammunition',remaining:null}},
 }),
 'guard-captain':define('guard-captain',296,'15f9af918f5dc0a14ef67b7743b5822a5e91b134c615c0dc35cea468220e0992',{
  nameEn:'Guard Captain',nameRu:'Капитан стражи',cr:'4',xp:1100,armorClass:18,maxHitPoints:75,hitDice:'10d8 + 30',abilities:stats(18,14,16,12,14,13),savingThrows:stats(4,2,3,1,2,1),initiativeBonus:4,
  skills:{athletics:6,perception:4},senses:{passivePerception:14},gear:[{name:'Breastplate',quantity:1},{name:'Shield',quantity:1},{name:'Longsword',quantity:1},{name:'Javelin',quantity:6}],
  actions:[action('longsword',melee('Longsword',2,10,4,6,'slashing')),action('javelin',ranged('Javelin',3,6,4,6,'piercing',30,120,true))],multiattack:twoAttacks('longsword','javelin'),ammunition:{javelin:{kind:'thrown',remaining:6}},
 }),
 'riding-horse':define('riding-horse',360,'eb2330aa89a4fe50b372769d201825a3b13b39a129be467053f115725f865420',{
  nameEn:'Riding Horse',nameRu:'Ездовая лошадь',cr:'1/4',xp:50,armorClass:11,maxHitPoints:13,hitDice:'2d10 + 2',abilities:stats(16,13,12,2,11,7),savingThrows:stats(3,1,1,-4,0,-2),initiativeBonus:1,
  creatureType:'Beast',size:'Large',sizeOptions:['Large'],speedFeet:60,languages:[],actions:[action('hooves',melee('Hooves',1,8,3,5,'bludgeoning'))],
 }),
 ogre:define('ogre',312,'ef1fb138e92bd09b9f4cd0e52be8aa7582606a8df6454a21e5e59dd609a12a70',{
  nameEn:'Ogre',nameRu:'Огр',cr:'2',xp:450,armorClass:11,maxHitPoints:68,hitDice:'8d10 + 24',abilities:stats(19,8,16,5,7,7),savingThrows:stats(4,-1,3,-3,-2,-2),initiativeBonus:-1,
  creatureType:'Giant',size:'Large',sizeOptions:['Large'],speedFeet:40,senses:{passivePerception:8,darkvisionFeet:60},languages:['Common','Giant'],gear:[{name:'Greatclub',quantity:1},{name:'Javelin',quantity:3}],
  actions:[action('greatclub',melee('Greatclub',2,8,4,6,'bludgeoning')),action('javelin',ranged('Javelin',2,6,4,6,'piercing',30,120,true))],ammunition:{javelin:{kind:'thrown',remaining:3}},
 }),
 berserker:define('berserker',263,'cc668b2e9f48f48f43febf41b29c3ae8dc40619938adb034b31f4972b17c7d68',{
  nameEn:'Berserker',nameRu:'Берсерк',cr:'2',xp:450,armorClass:13,maxHitPoints:67,hitDice:'9d8 + 27',abilities:stats(16,12,17,9,11,9),savingThrows:stats(3,1,3,-1,0,-1),initiativeBonus:1,
  gear:[{name:'Greataxe',quantity:1},{name:'Hide Armor',quantity:1}],traits:{bloodiedFrenzy:true},actions:[action('greataxe',melee('Greataxe',1,12,3,5,'slashing'))],
 }),
};
function freeze<T>(value:T):T{if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}return value;}
export const SRD_PARTY_FOES:Readonly<Record<SrdPartyFoeKey,SrdPartyFoe>>=freeze(authored);
export function srdPartyFoe(key:string):SrdPartyFoe{
 if(!Object.hasOwn(SRD_PARTY_FOES,key))throw new RangeError(`Unknown explicit SRD party foe: ${key}`);
 return structuredClone(SRD_PARTY_FOES[key as SrdPartyFoeKey]);
}
/** Compare available catalog fields, without making a partial catalog mandatory
 * or interpreting its action prose as executable rules. */
function verifyCatalog(foe:SrdPartyFoe){
 const entry=srdMonster(foe.key);if(!entry)return;
 for(const [field,actual,expected] of [
  ['armorClass',foe.armorClass,entry.ac],['maxHitPoints',foe.maxHitPoints,entry.hp],['cr',Number(foe.cr.includes('/')?Number(foe.cr.split('/')[0])/Number(foe.cr.split('/')[1]):foe.cr),entry.cr],['xp',foe.xp,entry.xp],
  ['creatureType',foe.creatureType.toLowerCase(),entry.creatureType],['speeds',{walk:foe.speedFeet},entry.speeds],
 ] as const)assertSrdOverlap(foe.key,field,actual,expected);
 for(const ability of ['str','dex','con','int','wis','cha'] as const)assertSrdOverlap(foe.key,ability,foe.abilities[ability],entry.abilities[ability]);
 for(const field of ['damageImmunities','damageResistances','conditionImmunities'] as const)assertSrdOverlap(foe.key,field,[],entry[field]);
 if(!entry.sizeOptions?.some(size=>size===foe.size.toLowerCase())&&entry.size!==foe.size.toLowerCase())throw new RangeError(`SRD mechanics conflict: ${foe.key}.size`);
}
export function createSrdPartyFoe(key:string,id:string,locale:'ru-RU'|'en-US'='ru-RU'){
 if(!id.trim())throw new RangeError('SRD party foe requires an actor identity');
 if(!['ru-RU','en-US'].includes(locale))throw new RangeError('Unsupported SRD party foe locale');
 const foe=srdPartyFoe(key);verifyCatalog(foe);
 const block:IMonsterStatblock<PartyWeapon>&{traits:IMonsterStatblock<PartyWeapon>['traits']&SrdPartyFoe['traits']}={id,name:foe.nameEn,source:foe.source,creatureType:foe.creatureType,size:foe.size,armorClass:foe.armorClass,maxHitPoints:foe.maxHitPoints,abilities:foe.abilities,savingThrows:foe.savingThrows,initiativeBonus:foe.initiativeBonus,speeds:{Walk:foe.speedFeet},damageImmunities:[],damageResistances:[],damageVulnerabilities:[],conditionImmunities:[],traits:{...foe.traits},actions:foe.actions,...(foe.multiattack?{multiattack:foe.multiattack}:{})};
 const first=structuredClone(block.actions[0].effect),meleeWeapon=first.meleeOrRanged?{...first,ranged:false,range:5,longRange:5}:first;
 // PartyProfile.level is the existing PB bridge, not an asserted monster level:
 // all selected source blocks have PB +2. CR/XP remain their own exact identities.
 const profile:PartyProfile={name:locale==='en-US'?foe.nameEn:foe.nameRu,ac:foe.armorClass,level:1,conSave:foe.savingThrows.con,saves:{...foe.savingThrows},weapon:meleeWeapon,dagger:structuredClone(block.actions.find(a=>a.effect.ranged)?.effect??meleeWeapon),spells:{},standardSlots:[],pact:{level:0,remaining:0},immunities:[],resistances:[],vulnerabilities:[],creatureType:foe.creatureType};
 return {...foe,block,profile};
}
/** Attach before initiative/startTurn/pump; never overwrite a running actor. */
export function attachSrdPartyFoe(c:PartyCombat,id:string,key:string){
 const foe=createSrdPartyFoe(key,id,c.locale??'ru-RU');
 if(!c.state.actors[id]||c.state.actors[id].side!=='enemy')throw new RangeError('SRD party foe requires an existing enemy actor');
 c.profiles[id]=structuredClone(foe.profile);
 attachPartyMonster(c,id,foe.block);
 // The generic adapter installs the first attack verbatim. Keep melee reach
 // distinct from the thrown range for a melee-or-ranged weapon.
 c.profiles[id].weapon=structuredClone(foe.profile.weapon);
 Object.assign(c.state.actors[id],{checkBonuses:{...foe.skills},stealthBonus:foe.skills.stealth??Math.floor((foe.abilities.dex-10)/2)});
 if(c.auraBaseSpeeds)c.auraBaseSpeeds[id]=foe.speedFeet;
 return foe;
}
