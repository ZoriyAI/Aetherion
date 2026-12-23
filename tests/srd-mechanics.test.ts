import test,{after,before} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {initializeSrdCatalog,closeSrdCatalog,srdCatalog} from '../src/srd-catalog/runtime.ts';
import {CHARACTER_WEAPONS,CHARACTER_ARMOR,characterArmorClass,equipmentArmorTiming} from '../src/character-equipment.ts';
import {PARTY_SPELLS,RITUAL_SPELLS,selectedPartySpells,canCastAsRitual} from '../src/party-spells.ts';
import {buildCharacter} from '../src/classes.ts';
import {creatureIdentity,encounterIdentity} from '../src/encounter-actors.ts';
import {attachPartyMonster} from '../src/party-monsters.ts';
import {createGame} from '../src/game.ts';
import {startSession} from '../src/session.ts';
import {beginPartyCombat} from '../src/party-combat.ts';
import type {IMonsterStatblock} from '../packages/rules-engine/events.ts';
import type {PartyWeapon} from '../src/party-combat-rules.ts';
const root=fileURLToPath(new URL('../',import.meta.url));
let fixturePath:string;
before(()=>{
 const retained=mkdtempSync(join(tmpdir(),'aetherion-srd-mechanics-'));
 execFileSync(process.execPath,['scripts/sync-srd-2024.mjs','--source=seed',`--out=${retained}`],{cwd:root,encoding:'utf8'});
 fixturePath=join(retained,'aetherion-srd-2024.sqlite');
 initializeSrdCatalog(fixturePath);
});
after(()=>closeSrdCatalog());

test('existing weapon record consumers resolve five real catalog entries without turning Thrown into a ranged weapon',()=>{
 for(const id of ['dagger','longsword','rapier','greatsword','longbow'] as const){
  const catalog=srdCatalog()!.getItemBySlug(id)!;assert.equal(catalog.kind,'weapon');
  const weapon=CHARACTER_WEAPONS[id];assert.equal(weapon.name,catalog.nameEn);
  assert.equal(`${weapon.count}d${weapon.sides}`,(catalog.data as {damageDice:string}).damageDice);
 }
 assert.equal(CHARACTER_WEAPONS.dagger.ranged,false);assert.equal(CHARACTER_WEAPONS.dagger.range,5);
 assert.equal(CHARACTER_WEAPONS.longbow.range,150);assert.equal(CHARACTER_WEAPONS.longbow.longRange,600);
 assert.equal(CHARACTER_WEAPONS.longsword.versatileSides,10);
 assert.equal(CHARACTER_WEAPONS.greatclub.mastery,'push','Missing partial-catalog entries retain their explicit official table');
});
test('real character AC uses exact armor identities and shield training; Shield timing follows official Utilize action',()=>{
 const fighter=buildCharacter({classId:'fighter',level:5,abilities:{str:16,dex:14,con:14,int:10,wis:12,cha:8},equipment:{armor:'chain-shirt',weapon:'longsword',hands:1,shield:true}});
 assert.equal(characterArmorClass(fighter),17);assert.equal(CHARACTER_ARMOR.leather.base,11);
 assert.equal(equipmentArmorTiming('shield')?.donTime,'1 Utilize Action');assert.equal(equipmentArmorTiming('shield')?.doffTime,'1 Utilize Action');
 assert.equal(equipmentArmorTiming('plate'),null);
});
test('real prepared-spell selection and ritual lifecycle read verified matching components, level and concentration',()=>{
 const wizard=buildCharacter({classId:'wizard',level:5});
 assert.deepEqual(selectedPartySpells(wizard,'wizard',3,['fireball','shield','detect-magic']),['fireball','shield']);
 assert.equal(PARTY_SPELLS.fireball.level,3);assert.deepEqual(PARTY_SPELLS.fireball.components,['V','S','M']);
 assert.equal(PARTY_SPELLS.fireball.dice,8);assert.equal(PARTY_SPELLS.fireball.sides,6);
 assert.equal(RITUAL_SPELLS['detect-magic'].concentration,10);assert.equal(canCastAsRitual('detect-magic',false),true);
 assert.equal(canCastAsRitual('detect-magic',true),false);assert.equal(PARTY_SPELLS.shield.cost,'reaction');
 assert.throws(()=>selectedPartySpells(wizard,'wizard',2,['fireball']),/Illegal or unsupported/);
});
function encounter(){
 const g=startSession(createGame({heroName:'SRD mechanics QA',archetype:'CASTER',classId:'wizard',locale:'en-US',strictDnd2024:true,setting:'fantasy',tone:'heroic',worldPrompt:'City',lines:'',veils:''},lo=>lo));
 g.pilot!.sheet=buildCharacter({classId:'wizard',level:5});return {g,c:beginPartyCombat({hero:g},lo=>lo)};
}
test('active encounter identity honors explicit SRD Fey binding and rejects type conflicts without name inference',()=>{
 const {g}=encounter();assert.equal(encounterIdentity(g,'warden').creatureType,'Humanoid');
 assert.deepEqual(creatureIdentity({creatureType:'Fey',source:'srd-catalog:goblin-warrior'}),{creatureType:'Fey',source:'srd-catalog:goblin-warrior'});
 assert.throws(()=>creatureIdentity({creatureType:'Humanoid',source:'srd-catalog:goblin-warrior'}),/SRD mechanics conflict/);
 assert.throws(()=>creatureIdentity({creatureType:'Humanoid',source:'srd-catalog:unknown'}),/Unavailable explicit SRD monster/);
});
test('explicit monster adapter reads catalog core stats, preserves executable effects and rejects mismatched authored HP before mutation',()=>{
 const {c}=encounter(),entry=srdCatalog()!.getMonsterBySlug('goblin-warrior')!.data;
 const effect:PartyWeapon={name:'Retained adapter fixture only',count:1,sides:4,flat:0,bonus:2,range:5,longRange:5,type:'piercing',ranged:false};
 const block:IMonsterStatblock<PartyWeapon>={id:'npc-guard',name:'Retained mechanics adapter fixture',source:'srd-catalog:goblin-warrior',creatureType:'Fey',size:'Small',armorClass:entry.ac,maxHitPoints:entry.hp,abilities:{...entry.abilities},savingThrows:{str:-1,dex:2,con:0,int:0,wis:-1,cha:-1},initiativeBonus:2,speeds:{Walk:30},damageImmunities:[],damageResistances:[],damageVulnerabilities:[],conditionImmunities:[],traits:{},actions:[{id:'fixture',name:effect.name,effect}]};
 const before=structuredClone(c.state.actors['npc-guard']);
 assert.throws(()=>attachPartyMonster(c,'npc-guard',{...block,maxHitPoints:entry.hp+1}),/maxHitPoints/);
 assert.deepEqual(c.state.actors['npc-guard'],before);
 attachPartyMonster(c,'npc-guard',block);assert.equal(c.state.actors['npc-guard'].maxHp,entry.hp);assert.equal(c.profiles['npc-guard'].creatureType,'Fey');
 assert.deepEqual(c.monsters!['npc-guard'].block.actions,block.actions);assert.deepEqual(c.state.actors['npc-mage'].reactionFeatures,[]);
 assert.equal(c.profiles['npc-mage'].protectiveMagic,undefined);assert.equal(c.state.actors['npc-mage'].maxHp,32);
});
test('catalog can close and reinitialize without stale values or loss of existing API keys',()=>{
 const keys=Object.keys(CHARACTER_WEAPONS);closeSrdCatalog();assert.equal(CHARACTER_WEAPONS.longbow.range,150);
 initializeSrdCatalog(resolve(fixturePath));assert.deepEqual(Object.keys(CHARACTER_WEAPONS),keys);assert.equal(PARTY_SPELLS.fireball.range,150);
});

test('casting and duration adapters accept equivalent book text and provider enums while rejecting unsupported semantics',async()=>{
 const {parseSrdCastingTime,srdDurationMinutes}=await import('../src/srd-mechanics.ts');
 for(const text of ['action','Action','1 Action'])assert.deepEqual(parseSrdCastingTime(text),{kind:'action',ritualOption:false});
 for(const text of ['bonus-action','Bonus Action','1 Bonus Action'])assert.deepEqual(parseSrdCastingTime(text),{kind:'bonusAction',ritualOption:false});
 for(const text of ['reaction','1 Reaction','1 Reaction, when you are hit by an attack roll'])assert.equal(parseSrdCastingTime(text).kind,'reaction');
 assert.deepEqual(parseSrdCastingTime('Action or Ritual'),{kind:'action',ritualOption:true});
 assert.deepEqual(parseSrdCastingTime('1minute'),{kind:'minutes',minutes:1,ritualOption:false});
 assert.deepEqual(parseSrdCastingTime('10minutes'),{kind:'minutes',minutes:10,ritualOption:false});
 assert.deepEqual(parseSrdCastingTime('1 hour or Ritual'),{kind:'minutes',minutes:60,ritualOption:true});
 assert.equal(srdDurationMinutes('instantaneous'),0);assert.equal(srdDurationMinutes('Instantaneous'),0);
 assert.equal(srdDurationMinutes('1 hour'),60);assert.equal(srdDurationMinutes('Concentration, up to 10 minutes'),10);
 assert.equal(srdDurationMinutes('1 round'),0.1);
 for(const text of ['2 Actions','Action and Bonus Action','Action or 1 hour','Reaction, or at will','until dawn'])assert.throws(()=>parseSrdCastingTime(text),/Unsupported SRD spell casting time/);
 assert.throws(()=>srdDurationMinutes('until dispelled'),/Unsupported SRD spell duration/);
});

test('every existing lazy mechanics reader remains usable with the real generated seed catalog',()=>{
 for(const book of [PARTY_SPELLS,RITUAL_SPELLS,CHARACTER_WEAPONS,CHARACTER_ARMOR])for(const id of Object.keys(book))assert.doesNotThrow(()=>book[id as keyof typeof book]);
});

test('complete provider database exercises all 33 matching spells, existing equipment and original canonical fields',
 {skip:!process.env.AETHERION_SRD_TEST_DB},async()=>{
 const {srdSpell}=await import('../src/srd-mechanics.ts');
 closeSrdCatalog();
 try{
  initializeSrdCatalog(process.env.AETHERION_SRD_TEST_DB!);
  for(const text of ['СРД Свет','СРД Полёт'])assert.equal(srdCatalog()!.repository.lookup(text,'ru-RU').status,'ambiguous',text);
  const original=srdCatalog()!.getSpellBySlug('fireball')!.data;
  for(const book of [PARTY_SPELLS,RITUAL_SPELLS])for(const id of Object.keys(book)){
   assert.ok(srdSpell(id),`Expected full provider match for ${id}`);
   assert.doesNotThrow(()=>book[id as keyof typeof book],id);
  }
  for(const book of [CHARACTER_WEAPONS,CHARACTER_ARMOR])for(const id of Object.keys(book))assert.doesNotThrow(()=>book[id as keyof typeof book],id);
  assert.equal(PARTY_SPELLS.shield.cost,'reaction');assert.equal(PARTY_SPELLS['divine-smite'].cost,'bonusAction');
  assert.equal(RITUAL_SPELLS.identify.minutes,1);assert.equal(RITUAL_SPELLS.identify.duration,0);
  assert.equal(RITUAL_SPELLS['comprehend-languages'].duration,60);
  assert.equal(srdSpell('blindness-deafness')!.slug,'blindnessdeafness');
  assert.deepEqual(srdCatalog()!.getSpellBySlug('fireball')!.data,original,'Runtime adaptation must not rewrite canonical or raw provider data');
  const {c}=encounter();assert.deepEqual(c.state.actors['npc-mage'].reactionFeatures,[]);assert.equal(c.state.actors['npc-mage'].maxHp,32);
 }finally{closeSrdCatalog();initializeSrdCatalog(fixturePath);}
});
