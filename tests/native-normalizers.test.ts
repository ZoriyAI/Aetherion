import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import Database from 'better-sqlite3';
import {normalizeSpellCastingTime,normalizeSpellRangeFt,normalizeDurationMinutes,normalizeDiceFormula,normalizeComponents,normalizeMonsterSpeeds,parseCostToCp,normalizeSpellToAetherion,normalizeMonsterToAetherion} from '../src/srd-adapter/normalizers.ts';
const spell={slug:'srd-2024_healing-word',name:'Healing Word',nameRu:'Лечащее слово',level:1,casting_time:'bonus_action',range:'60 feet',components:'V',duration:'Instantaneous',classes:['bard','cleric','druid'],damage_dice:'2d4',damage_type:'Radiant'};

test('casting variants normalize bounded syntax; whole-round casts never silently become one Action',()=>{
 for(const raw of ['bonus_action','bonus-action','bonusAction','1 bonus action','Бонусное действие'])assert.equal(normalizeSpellCastingTime(raw).cost,'bonusAction');
 assert.equal(normalizeSpellCastingTime('Action or Ritual').cost,'action');
 assert.equal(normalizeSpellCastingTime('1minute').castingTimeMinutes,1);assert.equal(normalizeSpellCastingTime('10 minutes').combatCastable,false);
 assert.equal(normalizeSpellCastingTime('1round').cost,null);assert.equal(normalizeSpellCastingTime('1round').combatCastable,false);
 assert.match(normalizeSpellCastingTime('1 reaction, which you take when you are hit by an attack roll').reactionTrigger!,/hit by an attack roll/);
 for(const raw of ['',null,'2 actions','Action and Bonus Action','bonus whenever desired'])assert.throws(()=>normalizeSpellCastingTime(raw),/casting_time/);
});
test('unknown durations, ranges and costs remain unknown; explicit zero and exact units survive',()=>{
 assert.deepEqual(normalizeSpellRangeFt(undefined),{rangeFt:null,rangeKind:'unknown'});
 assert.deepEqual(normalizeSpellRangeFt('Sight'),{rangeFt:null,rangeKind:'sight'});
 assert.deepEqual(normalizeSpellRangeFt('Special'),{rangeFt:null,rangeKind:'special'});
 assert.deepEqual(normalizeSpellRangeFt(5),{rangeFt:5,rangeKind:'ranged'});
 assert.deepEqual(normalizeSpellRangeFt('Touch'),{rangeFt:5,rangeKind:'touch'});
 assert.deepEqual(normalizeSpellRangeFt(0),{rangeFt:0,rangeKind:'unknown'});
 assert.equal(normalizeSpellRangeFt('1 mile').rangeFt,5280);
 assert.equal(normalizeDurationMinutes('Until dispelled').durationMinutes,null);
 assert.deepEqual(normalizeDurationMinutes(undefined,true),{durationMinutes:null,concentrationMinutes:null});
 assert.deepEqual(normalizeDurationMinutes('Concentration, up to 1 hour'),{durationMinutes:60,concentrationMinutes:60});
 assert.equal(normalizeDurationMinutes('instantaneous').durationMinutes,0);
 assert.equal(parseCostToCp(undefined),null);assert.equal(parseCostToCp('unknown'),null);assert.equal(parseCostToCp('0 gp'),0);assert.equal(parseCostToCp('1.5 gp'),150);assert.equal(parseCostToCp('0.1 cp'),null);
});
test('dice, spell components and speeds reject unsupported facts without fabricated dice or Walk speed',()=>{
 assert.deepEqual(normalizeDiceFormula('2d8 + 3'),{count:2,sides:8,flat:3});
 assert.deepEqual(normalizeDiceFormula('0'),{count:0,sides:null,flat:0});assert.throws(()=>normalizeDiceFormula(null));
 assert.throws(()=>normalizeComponents(['V','X']));assert.deepEqual(normalizeComponents('V, S'),['V','S']);
 assert.deepEqual(normalizeMonsterSpeeds({fly:'40 ft.'}),{Fly:40});assert.deepEqual(normalizeMonsterSpeeds({}),{});
 assert.deepEqual(normalizeMonsterSpeeds({walk:0}),{Walk:0});assert.throws(()=>normalizeMonsterSpeeds({walk:'unknown'}));
 assert.throws(()=>normalizeMonsterSpeeds({walk:30,unit:'meters'}));
});
test('kit samples and data/mechanics wrappers preserve explicit fields and never infer a damage type',()=>{
 const first=normalizeSpellToAetherion(spell);assert.equal(first.cost,'bonusAction');assert.equal(first.type,'radiant');assert.equal(first.dice,2);
 const fire={...spell,slug:'fireball',name:'Fireball',level:3,casting_time:'1 action',components:['V','S','M'],range:'150 feet',damage_dice:'8d6',damage_type:'Fire',save_ability:'Dexterity',classes:[{index:'wizard'},{key:'srd-2024_sorcerer'}]};
 assert.equal(normalizeSpellToAetherion({...spell,range:0,range_text:'Touch'}).rangeKind,'touch');
 const native=normalizeSpellToAetherion({data:fire});assert.equal(native.type,'fire');assert.equal(native.ability,'dex');assert.deepEqual(native.classes,['wizard','sorcerer']);
 const noDamage=normalizeSpellToAetherion({mechanics:{...spell,damage_dice:undefined,damage_type:undefined}});assert.equal(noDamage.dice,null);assert.equal(noDamage.sides,null);assert.equal(noDamage.type,null);
 const variable=normalizeSpellToAetherion({...spell,damage_dice:'1d6 + PB',damage_type:undefined});assert.equal(variable.dice,null);assert.equal(variable.diceFormulaRaw,'1d6 + PB');
 const m=normalizeMonsterToAetherion({slug:'srd-2024_adult-green-dragon',name:'Adult Green Dragon',size:'huge',type:'dragon',armor_class:[{value:19}],hit_points:207,strength:23,dexterity:12,constitution:21,intelligence:18,wisdom:15,charisma:18,speed:{walk:'40 ft.',fly:'80 ft.',swim:'40 ft.'}});
 assert.equal(m.armorClass,19);assert.equal(m.speeds.Walk,40);assert.equal(m.speeds.Fly,80);assert.equal(m.savingThrows.con,null);assert.equal(m.initiativeBonus,null);assert.equal(m.damageImmunities,null);
 const absent=normalizeMonsterToAetherion({});assert.equal(absent.armorClass,null);assert.equal(absent.maxHitPoints,null);assert.equal(absent.abilities.str,null);assert.deepEqual(absent.speeds,{});assert.equal(absent.creatureType,null);
});

test('structured Open5e attacks retain physical metadata, additional text and conflicting damage evidence',()=>{
 const attack={name:'Bite attack',to_hit_mod:4,reach:5,range:null,long_range:null,damage_die_count:1,damage_die_type:'D6',damage_bonus:2,damage_type:{key:'piercing'}};
 const monster={slug:'fixture',nameEn:'Retained fixture',creatureType:'beast',size:'small',ac:12,hp:7,abilities:{str:10,dex:10,con:10,int:3,wis:10,cha:3},speeds:{walk:30},traits:[],damageImmunities:[],damageResistances:[],damageVulnerabilities:[],conditionImmunities:[],provenance:{upstream:{saving_throws:{strength:0,dexterity:0,constitution:0,intelligence:-4,wisdom:0,charisma:-4},initiative_bonus:0,actions:[{name:'Bite',action_type:'ACTION',desc:'Melee Attack Roll: +4, reach 5 ft. 5 (1d6 + 2) Piercing damage.',attacks:[attack]}]}}};
 const n=normalizeMonsterToAetherion(monster);assert.equal(n.attacks[0].dice,1);assert.equal(n.attacks[0].bonus,4);assert.equal(n.attacks[0].type,'piercing');assert.deepEqual(n.unsupportedEffects,[]);assert.deepEqual(n.traits,{});assert.equal(n.initiativeBonus,0);
 const conditional=structuredClone(monster);conditional.provenance.upstream.actions[0].desc+=' The target has the Prone condition.';
 assert.ok(normalizeMonsterToAetherion(conditional).unsupportedEffects.includes('UNMAPPED_ATTACK_TEXT'));
 const conflict=structuredClone(monster);conflict.provenance.upstream.actions[0].attacks[0].damage_die_count=2;
 assert.ok(normalizeMonsterToAetherion(conflict).unsupportedEffects.includes('MONSTER_DAMAGE_CONFLICT'));
 const reference=normalizeMonsterToAetherion({...monster,provenance:{upstream:{actions:[{name:'Unparsed feature',desc:'The target is Grappled.',attacks:[]}]}}});assert.equal(reference.attacks.length,0);assert.ok(reference.unsupportedEffects.includes('TEXT_ONLY_ACTION'));
 assert.deepEqual(n.raw,monster,'Normalization must not modify source data');
});

const dbPath=process.env.AETHERION_NATIVE_TEST_DB??process.env.AETHERION_SRD_TEST_DB??'';
test('real typed SQLite rows expose Open5e provenance without seed defaults or erased conditional attacks',{skip:!dbPath},()=>{
 const db=new Database(dbPath,{readonly:true,fileMustExist:true});
 try{
  const load=(table:'spells'|'monsters',slug:string)=>JSON.parse((db.prepare(`SELECT payload_json FROM ${table} WHERE slug=?`).get(slug) as {payload_json:string}).payload_json);
  const healing=load('spells','healing-word'),h=normalizeSpellToAetherion(healing);assert.equal(h.cost,'bonusAction');assert.equal(h.dice,2);assert.equal(h.sides,4);assert.equal(h.type,null);
  const f=normalizeSpellToAetherion(load('spells','fireball'));assert.equal(f.dice,8);assert.equal(f.type,'fire');assert.equal(f.ability,'dex');
  const shield=normalizeSpellToAetherion(load('spells','shield'));assert.match(shield.reactionTrigger!,/hit by an attack roll/);assert.equal(shield.dice,null);
  const prayer=load('spells','prayer-of-healing');assert.equal(normalizeSpellToAetherion(prayer).castingTimeRaw,prayer.castingTime);
  const goblin=normalizeMonsterToAetherion(load('monsters','goblin-warrior'));assert.equal(goblin.savingThrows.dex,2);assert.equal(goblin.speeds.Walk,30);assert.equal(goblin.attacks.length,2);assert.ok(goblin.unsupportedEffects.includes('CONDITIONAL_DAMAGE_UNMAPPED'));
  const dragon=normalizeMonsterToAetherion(load('monsters','adult-green-dragon'));assert.ok(dragon.unsupportedEffects.includes('MONSTER_DAMAGE_CONFLICT'));assert.equal(dragon.attacks[0].extraDamage[0].dice,3);assert.match(dragon.actions.find(a=>a.name==='Rend')!.desc,/2d6/);
  const original=JSON.stringify(healing);normalizeSpellToAetherion(healing);assert.equal(JSON.stringify(healing),original);
 }finally{db.close();}
});
