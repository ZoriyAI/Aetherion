import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, existsSync} from 'node:fs';
import {join} from 'node:path';
import Database from 'better-sqlite3';
import {createHash} from 'node:crypto';
import {NativeRepository} from '../src/srd-adapter/runtime-repository.ts';
import {resolveCandidatesWithDisambiguation} from '../src/srd-adapter/srd-lookup-disambiguator.ts';
import {initializeSrdCatalog, closeSrdCatalog} from '../src/srd-catalog/runtime.ts';
import {offeredCatalogAction, rulesReference} from '../src/srd-catalog/gm.ts';

const hash=file=>createHash('sha256').update(readFileSync(file)).digest('hex');
function fixture(){
 const dir=mkdtempSync(new URL('../.local/srd-v2-lookup-fixture-',import.meta.url).pathname),file=join(dir,'catalog.sqlite');
 const write=new Database(file);write.pragma('journal_mode=PERSIST');write.pragma('temp_store=MEMORY');
 write.exec(`CREATE TABLE items(slug TEXT,kind TEXT,name_en TEXT,name_ru TEXT,license TEXT,active INTEGER,payload_json TEXT);
 CREATE TABLE spells(slug TEXT,name_en TEXT,name_ru TEXT,level INTEGER,license TEXT,active INTEGER,payload_json TEXT);
 CREATE TABLE monsters(slug TEXT,name_en TEXT,name_ru TEXT,license TEXT,active INTEGER,payload_json TEXT);`);
 const item=write.prepare('INSERT INTO items VALUES (?,?,?,?,?,1,?)');
 item.run('shield','armor','Shield','Щит','CC-BY-4.0','{}');
 item.run('shield-one','magic_item','Shield, +1','Щит +1','CC-BY-4.0','{}');
 item.run('animated-shield','magic_item','Animated Shield','Оживлённый щит','CC-BY-4.0','{}');
 item.run('club','weapon','Club','Дубинка','CC-BY-4.0','{}');
 item.run('flame-tongue','magic_item','Flame Tongue','Язык пламени','CC-BY-4.0','{}');
 for(let i=0;i<15;i++)item.run('a-shield-cover-'+i,'gear','A Shield Cover '+i,'Чехол щита '+i,'CC-BY-4.0','{}');
 const spell=write.prepare('INSERT INTO spells VALUES (?,?,?,?,?,1,?)');
 for(const [slug,en,ru,level] of [['shield','Shield','Щит',1],['light','Light','Свет',0],['shillelagh','Shillelagh','Волшебная дубинка',0],['web-a','Web','Паутина',1],['web-b','Web','Паутина',2],['action-surge','Action Surge','Всплеск действий',1],['ability-check','Ability Check','Проверка характеристики',1],['shield-of-faith','Shield of Faith','Щит веры',1],['magic-weapon','Magic Weapon','Магическое оружие',2],['mage-armor','Mage Armor','Доспехи мага',1]])spell.run(slug,en,ru,level,'CC-BY-4.0',JSON.stringify({level}));
 const monster=write.prepare('INSERT INTO monsters VALUES (?,?,?,?,1,?)');
 monster.run('rust-monster','Rust Monster','Ржавильщик','CC-BY-4.0','{"hp":27,"secretPlan":"NEVER_PUBLISH"}');
 monster.run('private-shield','Private Shield','Тайный щит','CC-BY-4.0','{"hidden":true,"hp":999,"descriptionEn":"NEVER_PUBLISH"}');
 write.close();const before=hash(file),db=new Database(file,{readonly:true,fileMustExist:true});
 return {repo:new NativeRepository(db),finish(){db.close();assert.equal(hash(file),before);}};
}

test('domain abbreviations use the registry and preserve exact homonyms and full names',()=>{
 const {repo,finish}=fixture();try{
  for(const [query,key] of [['закл. Щит','spell:shield'],['зкл Щит','spell:shield'],['sp. Shield','spell:shield'],['СРД закл. Щит','spell:shield'],['spl: Shield','spell:shield'],['досп. Щит','armor:shield'],['arm Shield','armor:shield'],['закл: Свет','spell:light'],['ор Дубинка','weapon:club'],['wpn Club','weapon:club']]){
   const result=repo.lookup(query);assert.equal(result.status,'resolved',query);assert.equal(result.entity.entityKey,key,query);assert.equal(result.matchMode,'exact',query);
  }
  assert.equal(repo.lookup('Shield').status,'ambiguous');
  for(const query of ['Язык пламени','Flame Tongue','Action Surge','Ability Check','Shield of Faith','Magic Weapon','Mage Armor','Доспехи мага']){const result=repo.lookup(query);assert.equal(result.status,'resolved',query);assert.equal(result.matchMode,'exact',query);}
  const webs=repo.lookup('spell Web');assert.equal(webs.status,'ambiguous');assert.equal(webs.candidates.length,2);assert.match(webs.clarificationPromptEn,/Level 1/);assert.match(webs.clarificationPromptEn,/Level 2/);
 }finally{finish();}
});

test('in-domain fallback survives wrong-domain exact hits and more than ten irrelevant matches',()=>{
 const {repo,finish}=fixture();try{
  for(const query of ['magic item Shield','mi Shield','магпредм Щит']){
   const result=repo.lookup(query);assert.equal(result.status,'ambiguous',query);assert.equal(result.candidates.length,2,query);assert.ok(result.candidates.every(c=>c.entityType==='magic_item'));
  }
  const result=repo.lookup('кастую Дубинка');assert.equal(result.status,'resolved');assert.equal(result.entity.entityKey,'spell:shillelagh');assert.equal(result.matchMode,'fts_fallback');
  const armor=repo.lookup('Shield').candidates.find(c=>c.entityType==='armor');
  const spell={...armor,entityKey:'spell:other-shield',entityType:'spell',nameEn:'Other Shield'};
  const direct=resolveCandidatesWithDisambiguation('cast Shield',[armor],[spell]);assert.equal(direct.status,'resolved');assert.equal(direct.matchMode,'fts_fallback');assert.equal(direct.entity.entityKey,spell.entityKey);
 }finally{finish();}
});

test('domain narrowing never grants implicit monster visibility or returns hidden facts',()=>{
 const {repo,finish}=fixture();try{
  for(const query of ['Rust Monster','SRD Rust Monster','не кастую Щит',"' OR 1=1 --",'magic item Private Shield','mon Private Shield'])assert.equal(repo.lookup(query).status,'not_found',query);
  const explicit=repo.lookup('mon Rust Monster');assert.equal(explicit.status,'resolved');assert.equal(explicit.entity.entityKey,'monster:rust-monster');assert.doesNotMatch(JSON.stringify(explicit),/NEVER_PUBLISH/);
 }finally{finish();}
});

const real=new URL('../data/srd-2024/aetherion-srd-2024.sqlite',import.meta.url).pathname;
test('real readonly snapshot: abbreviations, magic shields, ambiguity, privacy, reference and offered-action boundary',{skip:!existsSync(real)},()=>{
 const before=hash(real),db=new Database(real,{readonly:true,fileMustExist:true}),repo=new NativeRepository(db);
 try{
  for(const [query,key] of [['закл. Щит','spell:shield'],['sp Shield','spell:shield'],['досп. Щит','armor:shield'],['закл: Свет','spell:light']]){
   const result=repo.lookup(query);assert.equal(result.status,'resolved',query);assert.equal(result.entity.entityKey,key,query);
  }
  const shields=repo.lookup('magic item Shield');assert.equal(shields.status,'ambiguous');assert.ok(shields.candidates.length>1);assert.ok(shields.candidates.every(c=>c.entityType==='magic_item'));
  assert.equal(repo.lookup('Shield').status,'ambiguous');assert.equal(repo.lookup('Свет').status,'ambiguous');
  assert.equal(repo.lookup('SRD Owlbear').status,'not_found');
  initializeSrdCatalog(real);
  const offered={locale:'ru-RU',actions:[{id:'class:spell:druid:shillelagh',label:'Волшебная дубинка'}]};
  assert.equal(offeredCatalogAction(offered,'кастую Дубинка'),undefined);
  assert.equal(offeredCatalogAction(offered,'закл. Дубинка'),undefined);
  assert.equal(offeredCatalogAction(offered,'не кастую Волшебная дубинка'),undefined);
  assert.match(rulesReference('ru-RU','СРД закл. Щит'),/Щит/);
  assert.match(rulesReference('en-US','SRD magic item Shield'),/Choose an entry.*magic item/);
  assert.match(rulesReference('ru-RU','СРД кастую Дубинка'),/Возможно/);
 }finally{closeSrdCatalog();db.close();assert.equal(hash(real),before);}
});
