import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import Database from 'better-sqlite3';
import {NativeRepository} from '../src/srd-adapter/runtime-repository.ts';

function fixture() {
  const file=join(mkdtempSync(join(tmpdir(),'aetherion-reviewed-aliases-')),'snapshot.sqlite');
  const writer=new Database(file);writer.pragma('journal_mode=PERSIST');writer.pragma('temp_store=MEMORY');
  writer.exec(`CREATE TABLE entities(entity_key TEXT PRIMARY KEY,domain TEXT,slug TEXT,name_en TEXT,name_ru TEXT,
    desc_en TEXT,desc_ru TEXT,category TEXT,subcategory TEXT,license TEXT,active INTEGER,
    mechanics_json TEXT,provenance_json TEXT,tags_json TEXT)`);
  const insert=writer.prepare('INSERT INTO entities VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  const add=(domain,slug,en,ru,category=domain,tags=[],hidden=false)=>insert.run(
    `${domain}:${slug}`,domain,slug,en,ru,`English reference for ${en}.`,`Русская справка: ${ru}.`,
    category,'general','CC-BY-4.0',1,JSON.stringify(hidden?{hidden:true}:{}),
    JSON.stringify({nameRu:'local-ru-glossary',descRu:'local-ru-glossary'}),JSON.stringify(tags));
  add('magic_item','flame-tongue-battleaxe','Flame Tongue (Battleaxe)','Язык пламени (боевой топор)');
  add('magic_item','manual-of-bodily-health','Manual of Bodily Health','Справочник телесного здоровья');
  add('magic_item','manual-of-gainful-exercise','Manual of Gainful Exercise','Справочник полезных упражнений');
  add('rule_taxonomy','rule-ability-check','Ability Check','Проверка характеристики','rule',['reference-only']);
  add('rule_taxonomy','rule-ability-score-and-modifier','Ability Score and Modifier','Значение и модификатор характеристики','rule',['reference-only']);
  add('rule_taxonomy','rule-armor-class','Armor Class','Класс доспеха','rule',['reference-only']);
  add('rule_taxonomy','fighter-action-surge','Action Surge','Всплеск действий','class_feature',['reference-only','fighter']);
  add('rule_taxonomy','barbarian-subclass','Barbarian Subclass','Подкласс Варвара','class_feature',['reference-only','barbarian']);
  for(const actor of ['barbarian','fighter','wizard'])
    add('rule_taxonomy',`${actor}-ability-score-improvement`,'Ability Score Improvement','Увеличение характеристики','class_feature',['reference-only',actor]);
  add('rule_taxonomy','feat-ability-score-improvement','Ability Score Improvement','Увеличение характеристики','feat',['reference-only']);
  add('rule_taxonomy','magic-action','Magic','Магия','action',['reference-only']);
  add('rule_taxonomy','arcana-skill','Arcana','Магия','skill',['reference-only']);
  add('rule_taxonomy','common-language','Common Language','Общий (язык)','language',['reference-only']);
  add('rule_taxonomy','common-sign-language','Common Sign Language','Общий язык жестов (язык)','language',['reference-only']);
  add('monster','animated-armor','Animated Armor','Оживлённый доспех');
  add('monster','adult-bronze-dragon','Adult Bronze Dragon','Взрослый бронзовый дракон');
  add('monster','rust-monster','Rust Monster','Ржавильщик');
  add('monster','private-creature','Private Creature','Скрытое существо','monster',[],true);
  add('armor','shield','Shield','Щит');add('spell','shield','Shield','Щит');
  writer.close();
  const before=readFileSync(file),db=new Database(file,{readonly:true});
  return {repo:new NativeRepository(db),close(){db.close();assert.deepEqual(readFileSync(file),before);}};
}
function exact(repo,query,key,locale='ru-RU') {
  const result=repo.lookup(query,locale);
  assert.equal(result.status,'resolved',query);
  assert.notEqual(result.matchMode,'fts_fallback',query);
  assert.equal(result.entity.entityKey,key,query);
  return result;
}

test('complete reviewed names outrank scope and wrapper words inside those names',()=>{
  const {repo,close}=fixture();
  try {
    for(const [query,key] of [
      ['Язык пламени (боевой топор)','magic_item:flame-tongue-battleaxe'],
      ['СРД Язык пламени (боевой топор)','magic_item:flame-tongue-battleaxe'],
      ['Справочник телесного здоровья','magic_item:manual-of-bodily-health'],
      ['СРД Справочник полезных упражнений','magic_item:manual-of-gainful-exercise'],
      ['Ability Check','rule_taxonomy:rule:rule-ability-check'],
      ['Ability Score and Modifier','rule_taxonomy:rule:rule-ability-score-and-modifier'],
      ['Класс доспеха','rule_taxonomy:rule:rule-armor-class'],
      ['Action Surge','rule_taxonomy:class_feature:fighter-action-surge'],
      ['Подкласс Варвара','rule_taxonomy:class_feature:barbarian-subclass'],
    ]) exact(repo,query,key);
    const en=exact(repo,'Action Surge','rule_taxonomy:class_feature:fighter-action-surge','en-US');
    assert.equal(en.entity.payload.displayName,'Action Surge');assert.match(en.entity.payload.description,/English reference/);
    const ru=exact(repo,'Action Surge','rule_taxonomy:class_feature:fighter-action-surge','ru-RU');
    assert.equal(ru.entity.payload.displayName,'Всплеск действий');assert.match(ru.entity.payload.description,/Русская справка/u);
  } finally {close();}
});

test('one explicit monster intent survives armor-looking words and meaningful Monster suffixes',()=>{
  const {repo,close}=fixture();
  try {
    for(const [query,key] of [
      ['monster Animated Armor','monster:animated-armor'],['monster Оживлённый доспех','monster:animated-armor'],
      ['monster Взрослый бронзовый дракон','monster:adult-bronze-dragon'],['monster Rust Monster','monster:rust-monster'],
    ]) {
      const result=exact(repo,query,key);assert.equal(result.detectedIntent,'monster');
    }
    for(const query of ['Animated Armor','Взрослый бронзовый дракон','monster Private Creature','монстр Скрытое существо','monster Shield','cast Язык пламени (боевой топор)'])
      assert.equal(repo.lookup(query).status,'not_found',query);
  } finally {close();}
});

test('all same-name identities remain available; explicit scope and actor choose only matching records',()=>{
  const {repo,close}=fixture();
  try {
    for(const query of ['Ability Score Improvement','Увеличение характеристики']) {
      const result=repo.lookup(query);assert.equal(result.status,'ambiguous',query);
      assert.deepEqual(new Set(result.candidates.map(c=>c.entityKey)),new Set([
        'rule_taxonomy:class_feature:barbarian-ability-score-improvement',
        'rule_taxonomy:class_feature:fighter-ability-score-improvement',
        'rule_taxonomy:class_feature:wizard-ability-score-improvement',
        'rule_taxonomy:feat:feat-ability-score-improvement',
      ]));
    }
    exact(repo,'feat Ability Score Improvement','rule_taxonomy:feat:feat-ability-score-improvement','en-US');
    exact(repo,'умение Воин Увеличение характеристики','rule_taxonomy:class_feature:fighter-ability-score-improvement');
    exact(repo,'feature fighter Ability Score Improvement','rule_taxonomy:class_feature:fighter-ability-score-improvement','en-US');
    exact(repo,'Язык Общий','rule_taxonomy:language:common-language');
    exact(repo,'Действие Магия','rule_taxonomy:action:magic-action');
    exact(repo,'Навык Магия','rule_taxonomy:skill:arcana-skill');
    assert.equal(repo.lookup('Магия').status,'ambiguous');
    assert.equal(repo.lookup('Щит').status,'ambiguous');
    exact(repo,'cast Shield','spell:shield');exact(repo,'надеваю Щит','armor:shield');
  } finally {close();}
});
