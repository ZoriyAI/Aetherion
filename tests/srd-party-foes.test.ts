import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {SRD_PARTY_FOE_KEYS,SRD_PARTY_FOES,srdPartyFoe,createSrdPartyFoe,attachSrdPartyFoe} from '../src/srd-party-foes.ts';
import {SuddenEventsEngine} from '../packages/rules-engine/events.ts';
import {createCombatState,makeCombatant} from '../packages/rules-engine/combat.ts';
import {partyMonsterAction} from '../src/party-monsters.ts';
import {initializeSrdCatalog,closeSrdCatalog} from '../src/srd-catalog/runtime.ts';
import type {PartyCombat} from '../src/party-combat.ts';

const low=(min:number)=>min;
const review=readFileSync(new URL('../docs/srd-review/entities.monster.jsonl',import.meta.url),'utf8').trim().split('\n').map(line=>JSON.parse(line));
function canonical(value:unknown):unknown{
 if(Array.isArray(value))return value.map(canonical);
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b,'en')).map(([k,v])=>[k,canonical(v)]));
 return value;
}
function fixture(key:string){
 const foe=createSrdPartyFoe(key,'npc-foe','en-US');
 const state=createCombatState([makeCombatant({id:'hero',side:'party',dexterity:30,strength:10,speed:30,hp:100,maxHp:100}),makeCombatant({id:'npc-foe',side:'enemy',dexterity:10,strength:10,speed:30,hp:1,maxHp:1})],low,['hero','npc-foe']);
 const c:PartyCombat={schemaVersion:1,locale:'en-US',state,profiles:{hero:structuredClone(foe.profile),'npc-foe':structuredClone(foe.profile)},positions:{hero:0,'npc-foe':5},players:['hero'],queue:[],casts:{},shields:[],slow:{},guiding:{},mockery:{},log:[],auraBaseSpeeds:{hero:30,'npc-foe':30}};
 return {c,foe};
}
test('each executable identity is pinned to the verified public review row and PDF page, CR, XP, stats and full attack list',()=>{
 for(const key of SRD_PARTY_FOE_KEYS){
  const foe=srdPartyFoe(key),row=review.find(r=>r.entityKey===foe.provenance.reviewEntityKey);
  assert.ok(row,key);
  assert.equal(row.content_sha256,foe.provenance.reviewContentSha256);
  const {content_sha256,...payload}=row;
  assert.equal(createHash('sha256').update(JSON.stringify(canonical(payload))).digest('hex'),content_sha256,'review content independently verifies');
  assert.ok(row.provenance.some((p:{page?:number;pdfSha256?:string})=>p.page===foe.provenance.page&&p.pdfSha256===foe.provenance.pdfSha256));
  const m=row.mechanics;
  const cr=foe.cr.includes('/')?Number(foe.cr.split('/')[0])/Number(foe.cr.split('/')[1]):Number(foe.cr);
  assert.equal(cr,row.cr);assert.equal(foe.xp,m.xp);assert.equal(foe.armorClass,m.ac);assert.equal(foe.maxHitPoints,m.hp);assert.equal(foe.hitDice,m.hitDice);
  assert.deepEqual(foe.abilities,m.abilities);assert.deepEqual({walk:foe.speedFeet},m.speeds);assert.equal(foe.creatureType.toLowerCase(),m.creatureType);
  assert.deepEqual(foe.actions.map(a=>a.name).sort(),m.actions.filter((a:{name:string})=>a.name!=='Multiattack').map((a:{name:string})=>a.name).sort());
  for(const action of foe.actions){
   const source=m.actions.find((a:{name:string})=>a.name===action.name).desc;
   assert.match(source,new RegExp(`\\+${action.effect.bonus}(?:,| )`));
   assert.ok(source.includes(`${action.effect.count}d${action.effect.sides} + ${action.effect.flat}`),`${key}:${action.id} damage dice`);
   if(action.effect.ranged)assert.ok(source.includes(`${action.effect.range}/${action.effect.longRange}`));
   else assert.match(source,/reach 5 ft\./);
  }
 }
});
test('exact XP has no name-based aliases and unsupported complete stat blocks remain unavailable',()=>{
 assert.deepEqual(Object.fromEntries(SRD_PARTY_FOE_KEYS.map(k=>[k,[srdPartyFoe(k).cr,srdPartyFoe(k).xp]])),{guard:['1/8',25],bandit:['1/8',25],scout:['1/2',100],'guard-captain':['4',1100],'riding-horse':['1/4',50],ogre:['2',450],berserker:['2',450]});
 for(const key of ['Guard','npc-guard','tough','axe-beak','__proto__','constructor',''])assert.throws(()=>srdPartyFoe(key),/Unknown explicit/);
 assert.throws(()=>createSrdPartyFoe('guard','  '),/actor identity/);
});
test('definitions and created instances cannot mutate the source or another instance; localization and serializable facts survive',()=>{
 assert.ok(Object.isFrozen(SRD_PARTY_FOES.scout.actions[0].effect));
 const first=createSrdPartyFoe('guard','one'),second=createSrdPartyFoe('guard','two','en-US');
 first.profile.weapon.flat=99;first.block.abilities.str=1;first.ammunition.spear.remaining=0;
 assert.equal(second.profile.name,'Guard');assert.equal(first.profile.name,'Стражник');assert.equal(second.profile.weapon.flat,1);assert.equal(second.block.abilities.str,13);assert.equal(srdPartyFoe('guard').ammunition.spear.remaining,1);
 assert.deepEqual(JSON.parse(JSON.stringify(second)),second);
});
test('attach installs exact defenses, skills, speed and fresh weapon/spell profiles through the existing monster adapter',()=>{
 for(const key of SRD_PARTY_FOE_KEYS){
  const {c,foe}=fixture(key);c.profiles['npc-foe'].spells.shield={classId:'wizard',ability:'int',bonus:2,dc:10};
  attachSrdPartyFoe(c,'npc-foe',key);
  const a=c.state.actors['npc-foe'];
  assert.equal(a.maxHp,foe.maxHitPoints);assert.equal(a.hp,foe.maxHitPoints);assert.equal(a.speed,foe.speedFeet);assert.deepEqual(a.checkBonuses,foe.skills);
  assert.equal(a.stealthBonus,foe.skills.stealth??Math.floor((foe.abilities.dex-10)/2));assert.equal(c.profiles['npc-foe'].ac,foe.armorClass);assert.deepEqual(c.profiles['npc-foe'].spells,{});assert.deepEqual(c.profiles['npc-foe'].saves,foe.savingThrows);
  assert.equal(a.attacksPerAction,foe.multiattack?2:1);assert.equal(c.auraBaseSpeeds!['npc-foe'],foe.speedFeet);assert.deepEqual(c.monsters!['npc-foe'].block,foe.block);
  assert.throws(()=>attachSrdPartyFoe(c,'hero',key),/existing enemy/);
 }
});
test('Guard retains melee and thrown spear; all sources expose their real ammo quantities, unknown arrows stay null',()=>{
 const guard=createSrdPartyFoe('guard','guard');assert.equal(guard.block.actions.length,1);assert.equal(guard.block.actions[0].effect.meleeOrRanged,true);
 assert.deepEqual([guard.profile.weapon.ranged,guard.profile.weapon.range,guard.profile.dagger.ranged,guard.profile.dagger.range,guard.profile.dagger.longRange],[false,5,true,20,60]);
 assert.equal(guard.ammunition.spear.remaining,1);assert.equal(srdPartyFoe('guard-captain').ammunition.javelin.remaining,6);assert.equal(srdPartyFoe('ogre').ammunition.javelin.remaining,3);
 assert.equal(srdPartyFoe('scout').ammunition.longbow.remaining,null);assert.equal(srdPartyFoe('bandit').ammunition['light-crossbow'].remaining,null);
 assert.equal(srdPartyFoe('ogre').senses.darkvisionFeet,60);assert.equal(srdPartyFoe('guard-captain').initiativeBonus,4);
});
test('Scout and Captain retain every ordered two-attack choice and execute individual dice-bearing actions',()=>{
 for(const key of ['scout','guard-captain']){
  const {c,foe}=fixture(key);attachSrdPartyFoe(c,'npc-foe',key);
  const weapons=partyMonsterAction(c,'npc-foe',low)!;assert.equal(weapons.length,2);assert.equal(weapons[0].name,foe.actions[0].name);
  const engine=new SuddenEventsEngine(low),plans=foe.block.multiattack!;
  assert.equal(plans.length,4);
  const patterns=new Set(plans.map(plan=>engine.multiattack(foe.block,engine.createMonster(foe.block,false),plan.id).actions.map(a=>a.id).join(',')));
  const [a,b]=foe.actions.map(a=>a.id);assert.deepEqual(patterns,new Set([`${a},${a}`,`${b},${b}`,`${a},${b}`,`${b},${a}`]));
 }
});
test('Berserker retains the complete Bloodied Frenzy grant and exact Greataxe; its conditional execution belongs to the shared engine',()=>{
 const foe=createSrdPartyFoe('berserker','berserker');assert.equal(foe.block.traits.bloodiedFrenzy,true);assert.equal(foe.traits.bloodiedFrenzy,true);
 assert.deepEqual(foe.block.savingThrows,{str:3,dex:1,con:3,int:-1,wis:0,cha:-1});assert.equal(foe.senses.passivePerception,10);
 assert.deepEqual(foe.block.actions[0].effect,{name:'Greataxe',count:1,sides:12,flat:3,bonus:5,type:'slashing',range:5,longRange:5,ranged:false});
 const {c}=fixture('berserker');attachSrdPartyFoe(c,'npc-foe','berserker');assert.equal((c.monsters!['npc-foe'].block.traits as typeof foe.traits).bloodiedFrenzy,true);
 assert.deepEqual(foe.ammunition,{});assert.deepEqual(foe.languages,['Common']);assert.equal(foe.block.multiattack,undefined);
});
test('explicit adapters work without a loaded catalog',()=>{
 for(const key of SRD_PARTY_FOE_KEYS)assert.equal(createSrdPartyFoe(key,key).key,key);
});
test('all seven adapters agree with the full read-only SQLite catalog',{skip:!process.env.AETHERION_REVIEW_DB},()=>{
 const catalog=initializeSrdCatalog(process.env.AETHERION_REVIEW_DB);assert.ok(catalog);
 try{for(const key of SRD_PARTY_FOE_KEYS){assert.ok(catalog.getMonsterBySlug(key),key);const {c}=fixture(key);attachSrdPartyFoe(c,'npc-foe',key);assert.equal(c.monsters!['npc-foe'].block.source,srdPartyFoe(key).source);}}
 finally{closeSrdCatalog();}
});
