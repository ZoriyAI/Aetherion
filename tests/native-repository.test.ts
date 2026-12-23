import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import Database from 'better-sqlite3';
import {NativeRepository} from '../src/srd-adapter/runtime-repository.ts';

function fixture(withBooks=false){
 const path=join(mkdtempSync(join(tmpdir(),'aetherion-native-repository-')),'snapshot.sqlite');
 const writable=new Database(path);writable.pragma('journal_mode=PERSIST');writable.pragma('temp_store=MEMORY');
 writable.exec(`CREATE TABLE items(slug TEXT PRIMARY KEY,kind TEXT,name_en TEXT,name_ru TEXT,license TEXT,active INTEGER,payload_json TEXT);
 CREATE TABLE spells(slug TEXT PRIMARY KEY,name_en TEXT,name_ru TEXT,level INTEGER,license TEXT,active INTEGER,payload_json TEXT);
 CREATE TABLE monsters(slug TEXT PRIMARY KEY,name_en TEXT,name_ru TEXT,license TEXT,active INTEGER,payload_json TEXT);
 CREATE TABLE taxonomies(kind TEXT,slug TEXT,name_en TEXT,name_ru TEXT,summary_en TEXT,summary_ru TEXT,license TEXT,active INTEGER,payload_json TEXT);
 CREATE TABLE srd_native(kind TEXT,slug TEXT,status TEXT,value_json TEXT,active INTEGER,PRIMARY KEY(kind,slug));
 CREATE TABLE entities(entity_key TEXT PRIMARY KEY,domain TEXT,slug TEXT,name_en TEXT,name_ru TEXT,desc_en TEXT,desc_ru TEXT,category TEXT,subcategory TEXT,license TEXT,active INTEGER,mechanics_json TEXT,provenance_json TEXT);
 CREATE TABLE assistant_field_edits(id INTEGER PRIMARY KEY,entity_key TEXT,field TEXT,value_json TEXT);`);
 const license='CC-BY-4.0';
 const item=writable.prepare('INSERT INTO items VALUES (?,?,?,?,?,?,?)');
 item.run('shield','armor','Shield','Щит',license,1,JSON.stringify({kind:'armor',slug:'shield',nameEn:'Shield',baseAc:2,isBonusAc:true,descriptionEn:'A protective shield.',raw:{secret:'DO_NOT_EXPOSE'},privateNotes:'DO_NOT_EXPOSE'}));
 item.run('bag-of-holding','magic_item','Bag of Holding','Сумка хранения',license,1,JSON.stringify({kind:'magic_item',slug:'bag-of-holding',descriptionEn:'A magical bag.',rarity:'uncommon',provenance:{upstream:{secret:'DO_NOT_EXPOSE'}}}));
 item.run('old-gear','gear','Old Gear','Старая вещь',license,0,JSON.stringify({slug:'old-gear'}));
 const spell=writable.prepare('INSERT INTO spells VALUES (?,?,?,?,?,?,?)');
 for(const [slug,name,level] of [['shield','Shield',1],['fire-shield','Fire Shield',4],['reference-spell','Reference Spell',1],['web-one','Web',1],['web-two','Web',2]] as const)spell.run(slug,name,'',level,license,1,JSON.stringify({kind:'spell',slug,nameEn:name,level,descriptionEn:`Public description of ${name}.`,raw_json:'DO_NOT_EXPOSE'}));
 const monster=writable.prepare('INSERT INTO monsters VALUES (?,?,?,?,?,?)');
 monster.run('owlbear','Owlbear','Совомедведь',license,1,JSON.stringify({kind:'monster',slug:'owlbear',nameEn:'Owlbear',creatureType:'monstrosity',ac:13,hp:59,descriptionEn:'A public SRD monster.',secretPlan:'DO_NOT_EXPOSE'}));
 monster.run('private-npc','Private NPC','Тайный НПС',license,1,JSON.stringify({kind:'monster',slug:'private-npc',hidden:true,hp:900,descriptionEn:'DO_NOT_EXPOSE'}));
 writable.prepare('INSERT INTO taxonomies VALUES (?,?,?,?,?,?,?,?,?)').run('condition','poisoned','Poisoned','Отравленный','A public condition.','Публичное состояние.',license,1,JSON.stringify({kind:'condition',slug:'poisoned',summaryEn:'A public condition.'}));
 const entity=writable.prepare('INSERT INTO entities VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)');
 entity.run('spell:shield','spell','shield','Shield','Щит (заклинание)','Reviewed shield description.','Проверенное описание заклинания.','leveled_1_3','abjuration',license,1,'{}',JSON.stringify({nameRu:'local-ru-glossary',descRu:'local-ru-glossary'}));
 entity.run('hazard:cold','hazard','cold','Cold Hazard','Морозная опасность','A public cold hazard.','Одобренное описание морозной опасности.','environmental_hazard','general',license,1,'{}',JSON.stringify({_fields:{nameRu:{sourceId:'local-ru-glossary'},descRu:{sourceId:'local-ru-glossary'}}}));
 entity.run('gear:unreviewed','gear','unreviewed','Unreviewed Item','Непринятый перевод','Public English description.','Непринятое русское описание.','adventuring_gear','general',license,1,'{}','{}');
 entity.run('rule_taxonomy:poisoned','rule_taxonomy','poisoned','Poisoned','Отравленный','A public condition.','Одобренное описание состояния.','condition','general',license,1,'{}',JSON.stringify({nameRu:'local-ru-glossary',descRu:'local-ru-glossary'}));
 const native=writable.prepare('INSERT INTO srd_native VALUES (?,?,?,?,?)');
 native.run('spell','shield','accepted',JSON.stringify({id:'shield',kind:'spell',cost:'reaction',level:1,components:['V','S'],area:null,castingTimeMinutes:0.1,executionScope:'cast-metadata',effectExecutable:false,raw_json:'DO_NOT_EXPOSE',provenance:{secret:'DO_NOT_EXPOSE'}}),1);
 native.run('monster','owlbear','accepted',JSON.stringify({id:'owlbear',name:'Owlbear',kind:'monster',maxHitPoints:59,armorClass:13,weaponProfiles:[{name:'Rend',count:2,sides:8,raw:{secret:'DO_NOT_EXPOSE'}}],executionScope:'statblock-metadata',effectExecutable:false,raw:{secret:'DO_NOT_EXPOSE'}}),1);
 native.run('armor','shield','accepted',JSON.stringify({id:'shield',kind:'armor',shield:{bonusAc:2,raw_json:'DO_NOT_EXPOSE'},market:{cp:1000,lb:6}}),1);
 native.run('spell','reference-spell','reference',null,1);native.run('spell','inactive-native','accepted',JSON.stringify({id:'inactive-native',kind:'spell'}),0);
 if(withBooks){
  item.run('leather-armor','armor','Leather Armor','Кожаный доспех',license,1,JSON.stringify({kind:'armor',slug:'leather-armor',baseAc:11,descriptionEn:'Verified leather armor.'}));
  writable.prepare('INSERT INTO taxonomies VALUES (?,?,?,?,?,?,?,?,?)').run('weapon_mastery','cleave','Cleave','Рассекающее','Verified mastery.','Проверенное мастерство.',license,1,JSON.stringify({kind:'weapon_mastery',slug:'cleave'}));
  writable.exec(`CREATE TABLE aetherion_native_entities(entity_key TEXT PRIMARY KEY,entity_type TEXT,slug TEXT,name_en TEXT,name_ru TEXT,name_en_norm TEXT,name_ru_norm TEXT,short_hint_ru TEXT,short_hint_en TEXT,source_system TEXT,source_priority INTEGER,taxonomy_json TEXT,book_citation_json TEXT,aetherion_native_json TEXT,raw_json TEXT,content_hash TEXT,updated_at TEXT,record_hash TEXT,admission_status TEXT);`);
  const book=writable.prepare('INSERT INTO aetherion_native_entities VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  const addBook=(key:string,type:string,slug:string,en:string,ru:string,payload:Record<string,unknown>,taxonomy:Record<string,string>={})=>book.run(key,type,slug,en,ru,en.toLowerCase(),ru.toLowerCase(),'Книжная справка','Book reference','canonical-books-2024',100,JSON.stringify(taxonomy),JSON.stringify({edition:'Retained fixture',status:'REFERENCE'}),JSON.stringify(payload),JSON.stringify({secret:'DO_NOT_EXPOSE'}),'fixture-payload-hash','retained-fixture','fixture-record-hash','reference');
  addBook('spell:shield','spell','shield','Shield','Щит',{id:'shield',en:'Shield',ru:'Щит',level:1,cost:'reaction',classes:['sorcerer','wizard'],duration:0,sides:4,type:'force'});
  addBook('armor:shield','armor','shield','Shield','Щит',{id:'shield',bonusAc:2,donTime:'1 Action',doffTime:'1 Action'});
  addBook('market:shield','market','shield','Shield','Щит',{id:'shield',cp:1000,lb:6});
  addBook('armor:leather','armor','leather','Leather','Кожаный доспех',{id:'leather',base:11,training:'light'},{l1:'equipment',l2:'armor',l3:'light'});
  addBook('rule:mastery-cleave','rule','mastery-cleave','Cleave','Прорубание',{id:'mastery-cleave',kind:'weapon_mastery',summaryRu:'Дополнительная атака по второй цели.'},{l1:'rules',l2:'weapon_mastery',l3:'cleave'});
  addBook('rule:light','rule','light','Light','Свет',{id:'light',kind:'weapon_property',ru:'Свет',hintRu:'Свойство оружия Лёгкое.'},{l1:'rules',l2:'weapon_property',l3:'light'});
  addBook('monster:book-private','monster','book-private','Book Private NPC','Тайный книжный НПС',{id:'book-private',hidden:true,maxHitPoints:999});
 }
 assert.throws(()=>new NativeRepository(writable),/readonly/);writable.close();
 const before=readFileSync(path),db=new Database(path,{readonly:true,fileMustExist:true});return {path,before,db,repo:new NativeRepository(db)};
}

test('all exact homonyms survive raw/native/bilingual deduplication and qualified names',()=>{
 const {repo,db}=fixture();try{
  const both=repo.lookup('СРД Щит','ru-RU');assert.equal(both.status,'ambiguous');if(both.status==='ambiguous')assert.deepEqual(both.candidates.map(c=>c.entityKey),['armor:shield','spell:shield']);
  const spell=repo.lookup('Shield (spell)','en-US');assert.equal(spell.status,'resolved');if(spell.status==='resolved')assert.equal(spell.entity.entityKey,'spell:shield');
  const armor=repo.lookup('SRD item Shield','en-US');assert.equal(armor.status,'resolved');if(armor.status==='resolved')assert.equal(armor.entity.entityKey,'armor:shield');
  const sameDomain=repo.lookup('SRD spell Web','en-US');assert.equal(sameDomain.status,'ambiguous');if(sameDomain.status==='ambiguous')assert.equal(sameDomain.candidates.length,2);
  assert.equal(repo.lookup('SRD monster Shield').status,'not_found');
 }finally{db.close();}
});
test('reference-only magic items, spells, taxonomies and approved bilingual entries stay searchable',()=>{
 const {repo,db}=fixture();try{
  assert.equal(repo.lookup('SRD Bag of Holding').status,'resolved');assert.equal(repo.getEquipmentBySlug('magic_item','bag-of-holding'),null);
  assert.equal(repo.lookup('SRD Reference Spell').status,'resolved');assert.equal(repo.getSpellBySlug('reference-spell'),null);
  const taxonomy=repo.lookup('СРД состояние Отравленный');assert.equal(taxonomy.status,'resolved');if(taxonomy.status==='resolved')assert.equal(taxonomy.entity.entityKey,'rule_taxonomy:condition:poisoned');
  const hazard=repo.lookup('Морозная опасность','ru-RU');assert.equal(hazard.status,'resolved');if(hazard.status==='resolved')assert.equal(hazard.entity.payload.description,'Одобренное описание морозной опасности.');
  assert.equal(repo.lookup('Непринятый перевод').status,'not_found');assert.equal(repo.lookup('Unreviewed Item','en-US').status,'resolved');
 }finally{db.close();}
});
test('implicit NPC requests remain hidden and explicit catalog requests expose only public fields',()=>{
 const {repo,db}=fixture();try{
  assert.equal(repo.lookup('SRD Owlbear','en-US').status,'not_found');
  const explicit=repo.lookup('SRD monster Owlbear','en-US');assert.equal(explicit.status,'resolved');if(explicit.status==='resolved'){assert.equal(explicit.entity.payload.hp,59);assert.equal(JSON.stringify(explicit).includes('DO_NOT_EXPOSE'),false);}
  assert.equal(repo.lookup('SRD monster Private NPC').status,'not_found');
  const shield=repo.lookup('cast Shield');assert.equal(JSON.stringify(shield).includes('DO_NOT_EXPOSE'),false);
 }finally{db.close();}
});
test('native getters use only accepted active rows and retain admitted profiles without raw/private fields',()=>{
 const {repo,db}=fixture();try{
  const spell=repo.getSpellBySlug('shield')!;assert.equal(spell.cost,'reaction');assert.equal(spell.castingTimeMinutes,0.1);assert.equal(spell.area,null);
  const monster=repo.getMonsterBySlug('owlbear')!;assert.equal(monster.maxHitPoints,59);assert.ok('weaponProfiles' in monster);
  const armor=repo.getEquipmentBySlug('armor','shield')!;assert.equal(armor.shield!.bonusAc,2);
  assert.equal(JSON.stringify([spell,monster,armor]).includes('DO_NOT_EXPOSE'),false);
  assert.equal(repo.getSpellBySlug('inactive-native'),null);assert.equal(repo.getSpellBySlug('missing'),null);assert.equal(repo.getEquipmentBySlug('weapon','shield'),null);
 }finally{db.close();}
});
test('lookup cache is immutable per readonly handle and repeated queries prepare no SQL',()=>{
 const {repo,db}=fixture();try{
  const first=repo.lookup('cast Shield');assert.equal(first.status,'resolved');if(first.status==='resolved')first.entity.payload.description='MUTATED';
  const prepare=db.prepare;db.prepare=()=>{throw new Error('Unexpected query after cached candidate load');};
  try{const second=new NativeRepository(db).lookup('cast Shield');assert.equal(second.status,'resolved');if(second.status==='resolved')assert.notEqual(second.entity.payload.description,'MUTATED');assert.equal(repo.lookup('SRD item Shield').status,'resolved');}
  finally{db.prepare=prepare;}
  assert.equal(db.open,true,'Repository must not close caller-owned handle');
 }finally{db.close();}
});
test('literal hostile input, inactive rows and unknown names do not mutate the SQLite snapshot',()=>{
 const {repo,db,path,before}=fixture();try{
  for(const query of ["' OR 1=1 --",'%%%','SRD Old Gear','SRD definitely-not-here'])assert.equal(repo.lookup(query).status,'not_found',query);
  assert.throws(()=>repo.lookup('x'.repeat(513)),/query/);
 }finally{db.close();}assert.deepEqual(readFileSync(path),before);
});


test('optional book layer adds three exact Shield domains with action-specific resolution',()=>{
 const {repo,db}=fixture(true);try{
  for(const query of ['СРД Щит','SRD Shield']){
   const result=repo.lookup(query);assert.equal(result.status,'ambiguous',query);
   if(result.status==='ambiguous')assert.deepEqual(result.candidates.map(c=>c.entityKey),['armor:shield','market:shield','spell:shield']);
  }
  for(const [query,key] of [['надеваю Щит','armor:shield'],['покупаю Щит','market:shield'],['buy Shield','market:shield'],['cast Shield','spell:shield']] as const){
   const result=repo.lookup(query);assert.equal(result.status,'resolved',query);if(result.status==='resolved')assert.equal(result.entity.entityKey,key,query);
  }
  const result=repo.lookup('cast Shield');if(result.status==='resolved'){
   assert.equal(result.entity.payload.referenceOnly,true);assert.deepEqual((result.entity.payload.referenceFacts as Record<string,unknown>).classes,['sorcerer','wizard']);
  }
  assert.equal(repo.getSpellBySlug('shield')!.cost,'reaction');assert.equal(repo.getSpellBySlug('shield')!.sides,undefined,'Unverified book sides never enter admitted native getters');
  assert.equal(JSON.stringify(repo.lookup('SRD Shield')).includes('DO_NOT_EXPOSE'),false);
  assert.equal(repo.lookup('SRD monster Book Private NPC').status,'not_found');
 }finally{db.close();}
});
test('known armor and mastery aliases merge while Light property displays its corrected meaning',()=>{
 const {repo,db}=fixture(true);try{
  const leather=repo.lookup('Кожаный доспех');assert.equal(leather.status,'resolved');if(leather.status==='resolved')assert.equal(leather.entity.entityKey,'armor:leather-armor');
  assert.equal(repo.lookup('Leather Armor').status,'resolved');assert.equal(repo.lookup('Leather').status,'resolved');
  for(const query of ['Cleave','Рассекающее','Прорубание','mastery-cleave']){
   const result=repo.lookup(query);assert.equal(result.status,'resolved',query);if(result.status==='resolved')assert.equal(result.entity.entityKey,'rule_taxonomy:weapon_mastery:cleave');
  }
  for(const query of ['СРД правило Свет','СРД правило Лёгкое']){
   const result=repo.lookup(query);assert.equal(result.status,'resolved',query);if(result.status==='resolved'){assert.equal(result.entity.nameRu,'Лёгкое');assert.equal(result.entity.payload.displayName,'Лёгкое');assert.equal((result.entity.payload.referenceFacts as Record<string,unknown>).kind,'weapon_property');}
  }
  const raw=db.prepare("SELECT name_ru,aetherion_native_json FROM aetherion_native_entities WHERE entity_key='rule:light'").get() as {name_ru:string;aetherion_native_json:string};assert.equal(raw.name_ru,'Свет');assert.equal(JSON.parse(raw.aetherion_native_json).ru,'Свет','Owner-directed display alias must not modify immutable source facts');
 }finally{db.close();}
});
