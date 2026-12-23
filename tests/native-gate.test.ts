import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import {nativeTestDb} from './support/native-test-db.ts';
import { toNative, validateAetherionSpellContract } from '../src/srd-adapter/combat-contract-gate.ts';
import { normalizeSpellToAetherion, normalizeSpellCastingTime, classifyDurationKind } from '../src/srd-adapter/normalizers.ts';
import { SpellSchema, MonsterSchema, type SrdEntity } from '../src/srd-catalog/schema.ts';
import { beginSpellCast, completeSpellCast } from '../packages/rules-engine/spells.ts';

const spell = (change:Record<string,unknown>={}) => SpellSchema.parse({kind:'spell',slug:'fixture-spell',nameEn:'Fixture spell',sourceDocument:'srd-5.2.1',license:'CC-BY-4.0',srdVersion:'5.2.1',level:1,school:'abjuration',castingTime:'action',range:'60 feet',components:['V'],duration:'Instantaneous',classes:['wizard'],descriptionEn:'Isolated cast admission metadata.',...change});
const monster = () => MonsterSchema.parse({kind:'monster',slug:'fixture-creature',nameEn:'Fixture creature',sourceDocument:'srd-5.2.1',license:'CC-BY-4.0',srdVersion:'5.2.1',size:'medium',creatureType:'beast',alignment:'Unaligned',cr:0.25,xp:50,ac:12,hp:11,hitDice:'2d8+2',speeds:{walk:40},abilities:{str:14,dex:15,con:12,int:3,wis:12,cha:6},actions:[{name:'Bite',desc:'Melee Attack Roll: +4, reach 5 ft. 5 (1d6 + 2) Piercing damage. The target also has the Prone condition.'}],provenance:{upstream:{initiative_bonus:2,saving_throws:{strength:2,dexterity:2,constitution:1,intelligence:-4,wisdom:1,charisma:-2},traits:[],actions:[{name:'Bite',action_type:'ACTION',desc:'Melee Attack Roll: +4, reach 5 ft. 5 (1d6 + 2) Piercing damage. The target also has the Prone condition.',attacks:[{name:'Bite attack',reach:5,to_hit_mod:4,damage_die_count:1,damage_die_type:'D6',damage_bonus:2,damage_type:'piercing'}]}]}}});
function assertCodes(result:ReturnType<typeof toNative>) {assert.notEqual(result.status,'accepted');if(result.status!=='accepted'){assert.ok(result.issues.length);for(const code of result.issues)assert.match(code,/^[A-Z][A-Z0-9_]*$/);}}

test('native gate rejects invalid license/schema and refuses unknown casting metadata with short codes',()=>{
  assert.deepEqual(toNative({...spell(),license:'OGL-1.0a'} as unknown as SrdEntity),{status:'rejected',issues:['SRD_LICENSE_INVALID']});
  assertCodes(toNative({...spell(),level:11}));
  for(const change of [{castingTime:'whenever convenient'},{castingTime:'reaction'}])assertCodes(toNative(spell(change)));
  for(const change of [{range:'Special'},{range:'Unlimited'},{duration:'Until dispelled'}])assert.equal(toNative(spell(change)).status,'accepted');
});

test('spell discriminators cannot excuse invalid numbers, unknown kinds or inconsistent casting modes',()=>{
 const base=normalizeSpellToAetherion(spell());
 const invalid:Array<Partial<typeof base>>=[
  {rangeKind:'special',range:-1},{rangeKind:'sight',range:Infinity},{rangeKind:'unlimited',range:0},
  {rangeKind:'unknown',range:60},{rangeKind:'self',range:5},{rangeKind:'touch',range:null},
  {durationKind:'special',duration:-1},{durationKind:'until_dispelled',duration:0},
  {durationKind:'unknown',duration:0},{durationKind:'instantaneous',duration:1},{durationKind:'timed',duration:0},
  {castingTimeMinutes:Infinity},{castingTimeMinutes:0},{castingTimeMinutes:1},
  {combatCastable:false,cost:'action'},{concentrationRequired:true,concentration:null},
  {castingModes:[]},{castingModes:[{id:'overgrowth',cost:'action',castingTimeMinutes:0.1,combatCastable:true},{id:'overgrowth',cost:null,castingTimeMinutes:480,combatCastable:false}]},
  {castingModes:[{id:'overgrowth',cost:'action',castingTimeMinutes:0.1,combatCastable:true},{id:'enrichment',cost:'action',castingTimeMinutes:480,combatCastable:true}]},
 ];
 for(const change of invalid)assert.ok(validateAetherionSpellContract({...base,...change}).length,JSON.stringify(change));
 for(const duration of ['Instantaneous','10 minutes','Until dispelled','Until dispelled or triggered','Special']){
  const normalized=normalizeSpellToAetherion(spell({duration}));
  assert.equal(normalized.durationKind,classifyDurationKind(duration));
  assert.deepEqual(validateAetherionSpellContract(normalized),[]);
 }
 for(const duration of ['0 minutes','until dispelled and do whatever','special eventually','forever','1 hour or 0 minutes','up to special','up to until dispelled','up to instantaneous'])assertCodes(toNative(spell({duration})));
 assertCodes(toNative(spell({duration:'Concentration, up to 1 minute',concentration:false})));
});

test('Plant Growth syntax stays bounded and nested fields cannot replace validated canonical facts',()=>{
 const castingTime='Action (Overgrowth) or 8 hours (Enrichment)';
 assert.equal(toNative(spell({slug:'plant-growth',castingTime})).status,'accepted');
 for(const raw of ['garbage '+castingTime,castingTime+' garbage',castingTime+' and Bonus Action',castingTime.replace('8 hours','9 hours')]){
  assert.throws(()=>normalizeSpellCastingTime(raw),/casting_time/);
  assertCodes(toNative(spell({slug:'plant-growth',castingTime:raw})));
 }
 for(const field of ['data','mechanics'])assertCodes(toNative(spell({[field]:{level:100,range:'Special',duration:'Until dispelled'}})));
 for(const raw of [null,undefined,[],1,'spell'])assertCodes(toNative(raw as unknown as SrdEntity));
});

test('native monster metadata preserves unmapped effects without granting executable actions',()=>{
  const result=toNative(monster());assert.equal(result.status,'accepted',JSON.stringify(result));
  if(result.status!=='accepted'||result.value.kind!=='monster')throw new Error('Fixture monster metadata was not admitted');
  assert.equal(result.value.executionScope,'statblock-metadata');assert.equal(result.value.effectExecutable,false);
  assert.equal(result.value.attacks[0].dice,1);assert.equal(result.value.attacks[0].sides,6);assert.equal(result.value.attacks[0].flat,2);
  assert.deepEqual(result.value.savingThrows,{str:2,dex:2,con:1,int:-4,wis:1,cha:-2});
  assert.ok(result.value.unsupportedEffects.includes('UNMAPPED_ATTACK_TEXT'));
  assert.match(result.value.actions[0].desc,/Prone/);
  assert.equal('effect' in result.value.actions[0],false);
  const incomplete=monster();incomplete.provenance!.upstream={actions:[]};assertCodes(toNative(incomplete));
  const conflicted=monster();const source=conflicted.provenance!.upstream as {actions:Array<{attacks:Array<Record<string,unknown>>}>};source.actions[0].attacks[0].damage_die_count=3;
  const rejected=toNative(conflicted);assertCodes(rejected);if(rejected.status!=='accepted')assert.ok(rejected.issues.includes('MONSTER_DAMAGE_CONFLICT'));
});

test('actual SQLite spell/monster records pass through one-record gate without changing the catalog',()=>{
  const file=nativeTestDb();
  assert.ok(existsSync(file),'Build the offline SRD catalog before exercising the native bridge');
  const snapshot=realpathSync(file);
  const digest=()=>createHash('sha256').update(readFileSync(snapshot)).digest('hex');const before=digest();
  const db=new Database(snapshot,{readonly:true,fileMustExist:true});let records=0,admittedSpells=0;
  try {
    for(const table of ['spells','monsters'])for(const row of db.prepare(`SELECT payload_json FROM ${table} WHERE active=1`).all() as Array<{payload_json:string}>){
      const entry=JSON.parse(row.payload_json) as SrdEntity;const result=toNative(entry);records++;
      const persisted=db.prepare("SELECT value_json,status FROM srd_native WHERE slug=? AND kind=? AND active=1").get(entry.slug,entry.kind) as {value_json:string|null;status:string};
      assert.equal(persisted.status,result.status,entry.slug);
      if(result.status!=='accepted'){assertCodes(result);assert.equal(persisted.value_json,null);continue;}
      const native=JSON.parse(persisted.value_json!);
      assert.equal(native.effectExecutable,false);
      if(entry.kind==='spell'&&entry.slug==='fireball'&&entry.provenance?.upstream)assert.deepEqual(native.area,{shape:'sphere',size:20});
      if(entry.kind==='monster')for(const weapon of native.weaponProfiles){
       assert.ok(Number.isInteger(weapon.count)&&weapon.count>=0&&weapon.longRange>=weapon.range);
      }
      assert.equal(result.value.effectExecutable,false);
      if(result.value.kind==='spell'){
        admittedSpells++;
        if(!result.value.combatCastable)continue;
        assert.ok(result.value.cost);const level=result.value.level;assert.notEqual(level,null);
        const state={actorId:'actual-catalog-proof',actionsRemaining:1,bonusActionAvailable:true,reactionAvailable:true,standardSlots:[1,1,1,1,1,1,1,1,1],pactSlots:{level:0,remaining:0},slotSpentOnTurn:null,conditions:[],exhaustion:0,raging:false,pendingCast:null};
        const payment=level===0?{kind:'slotless' as const}:{kind:'slot' as const,level:level!,pool:'standard' as const};
        const pending=beginSpellCast(state,{castId:entry.slug,turnId:'actual-catalog-proof-turn',spellId:native.id,spellLevel:level!,cost:native.cost,payment,components:native.components});
        const resolved=completeSpellCast(pending,entry.slug,'resolved');assert.equal(resolved.effectApplies,true);assert.equal(resolved.slotExpended,level!==0);
      }
    }
  } finally {db.close();}
  assert.ok(records>0);assert.ok(admittedSpells>0);assert.equal(digest(),before);
});
