/** Combat Encounter Difficulty, SRD 5.2.1 pp.202–203.
 * Spending and CR are book data. Which patrol to use and where it starts are
 * server-side encounter design choices, never a win-rate or damage adjustment. */
import {readFileSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import type {Session} from './session.ts';
import type {PartyCombat} from './party-combat.ts';
import {attachSrdPartyFoe,createSrdPartyFoe,SRD_PARTY_FOES,type SrdPartyFoe} from './srd-party-foes.ts';
import {makeCombatant} from '../packages/rules-engine/combat.ts';

export type EncounterDifficulty='low'|'moderate'|'high';
type RosterKey='guard'|'bandit'|'scout'|'berserker'|'guard-captain';
type Patrol='watch'|'raiders';
type Party=Record<string,Session>;
type Entry={id:string;key:RosterKey;xp:number;cr:string;source:string;provenance:SrdPartyFoe['provenance']};
export type SrdEncounter={difficulty:EncounterDifficulty;patrol:Patrol;budget:number;totalXp:number;foes:Entry[]};
export type SrdEncounterRuntime={srdEncounter?:SrdEncounter;monsterAmmunition?:Record<string,SrdPartyFoe['ammunition']>};
const table:Record<number,Record<EncounterDifficulty,number>>=JSON.parse(readFileSync(new URL('../scripts/party-benchmark-dmg.json',import.meta.url),'utf8')).perCharacterXp;

export function buildSrdEncounter(actors:Party,difficulty:EncounterDifficulty,patrol:Patrol='watch'):SrdEncounter{
 const participants=Object.values(actors);
 if(!participants.length||participants.length>4||!['low','moderate','high'].includes(difficulty)||!['watch','raiders'].includes(patrol))throw new RangeError('Invalid SRD party or difficulty');
 const levels=participants.map(g=>g.pilot?.sheet.totalLevel);
 const budget=levels.reduce<number>((sum,level)=>{
  if(level===undefined||!Number.isSafeInteger(level)||level<1||level>8)throw new RangeError('Unverified SRD encounter level');
  const xp=table[level]?.[difficulty];
  if(!Number.isSafeInteger(xp)||xp<=0)throw new RangeError('Invalid encounter XP table');
  return sum+xp;
 },0);
 // Only Medium humanoids with complete actions, no above-level monster, at most
 // two enemies per hero. For equal cost prefer a smaller number of opponents.
 const minLevel=Math.min(...levels as number[]);
 const choices:RosterKey[]=[];
 if(minLevel>=4)choices.push('guard-captain');
 if(minLevel>=2)choices.push('berserker');
 choices.push('scout',patrol==='watch'?'guard':'bandit');
 const byCost=new Map<number,RosterKey[]>([[0,[]]]);
 for(let i=0;i<2*participants.length;i++){
  for(const [cost,roster] of [...byCost]){
   if(roster.length!==i)continue;
   for(const key of choices){
    const next=cost+SRD_PARTY_FOES[key].xp;
    if(next<=budget&&!byCost.has(next))byCost.set(next,[...roster,key]);
   }
  }
 }
 const totalXp=Math.max(...byCost.keys());
 if(totalXp===0)throw new RangeError('No supported encounter within this budget');
 const foes=byCost.get(totalXp)!.map((key,index)=>{
  const {xp,cr,source,provenance}=SRD_PARTY_FOES[key];
  return {id:'npc-srd-'+(index+1),key,xp,cr,source,provenance:{...provenance}};
 });
 return {difficulty,patrol,budget,totalXp,foes};
}

export function assertSrdPlan(plan:SrdEncounter,actors:Party){
 if(!plan||!isDeepStrictEqual(buildSrdEncounter(actors,plan.difficulty,plan.patrol),plan))throw new RangeError('SRD encounter does not match the server roster');
}

export function srdFighter(row:Entry){
 const f=SRD_PARTY_FOES[row.key];
 return makeCombatant({id:row.id,side:'enemy',dexterity:f.abilities.dex,strength:f.abilities.str,
  initiativeGroup:'srd:'+row.key,initiativeBonus:f.initiativeBonus,speed:f.speedFeet,hp:f.maxHitPoints,maxHp:f.maxHitPoints});
}

export function localizeSrdFoes(combat:PartyCombat){
 const foes=combat.srdEncounter?.foes??[];
 for(const row of foes){
  const group=foes.filter(f=>f.key===row.key);
  const foe=SRD_PARTY_FOES[row.key];
  const name=combat.locale==='en-US'?foe.nameEn:foe.nameRu;
  combat.profiles[row.id].name=group.length>1?name+' '+(1+group.indexOf(row)):name;
 }
}

export function installSrdEncounter(combat:PartyCombat,plan:SrdEncounter){
 combat.srdEncounter=structuredClone(plan);
 combat.monsterAmmunition={};
 for(const row of plan.foes){
  const foe=attachSrdPartyFoe(combat,row.id,row.key);
  combat.monsterAmmunition[row.id]=structuredClone(foe.ammunition);
 }
 localizeSrdFoes(combat);
}

/** Validate immutable combat inputs before the first turn and on readback.
 * Current HP, ammunition and initiative position can already have changed. */
export function verifySrdEncounter(combat:PartyCombat,actors:Party){
 const plan=combat.srdEncounter;
 if(!plan)throw new RangeError('The authored encounter has no SRD XP identity');
 assertSrdPlan(plan,actors);
 const enemies=Object.values(combat.state.actors).filter(a=>a.side==='enemy').map(a=>a.id).sort();
 const expected=plan.foes.map(f=>f.id).sort();
 if(!isDeepStrictEqual(enemies,expected)||!isDeepStrictEqual(Object.keys(combat.monsters??{}).sort(),expected)||
    !isDeepStrictEqual(combat.players,Object.keys(actors))||
    !isDeepStrictEqual(combat.state.initiative.map(v=>v.actorId).sort(),[...combat.players,...expected].sort()))throw new RangeError('SRD roster substituted');
 for(const {id,key} of plan.foes){
  const {block,profile,initiativeBonus}=createSrdPartyFoe(key,id,combat.locale);
  const a=combat.state.actors[id],p=combat.profiles[id],roll=combat.state.initiative.find(i=>i.actorId===id);
  if(!isDeepStrictEqual(combat.monsters![id].block,block)||!a||!p||a.maxHp!==block.maxHitPoints||a.strength!==block.abilities.str||
    a.dexterity!==block.abilities.dex||a.initiativeBonus!==initiativeBonus||a.initiativeGroup!=='srd:'+key||
    !roll||!Number.isInteger(roll.face)||roll.face<1||roll.face>20||roll.total!==roll.face+initiativeBonus||
    p.ac!==block.armorClass||!isDeepStrictEqual(p.saves,profile.saves)||p.creatureType!==block.creatureType||
    !isDeepStrictEqual(p.weapon,profile.weapon)||!isDeepStrictEqual(p.dagger,profile.dagger)||
    a.attacksPerAction!==(block.multiattack?2:1)||Object.keys(p.spells).length||a.reactionFeatures.length)
   throw new RangeError('SRD combat profile drift: '+id);
 }
 return structuredClone(plan);
}
