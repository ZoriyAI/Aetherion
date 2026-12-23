import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import Database from 'better-sqlite3'
import {initializeSrdCatalog,closeSrdCatalog,srdSnapshot} from '../src/srd-catalog/runtime.ts'
import {rulesReference} from '../src/srd-catalog/gm.ts'
import {isValidBiome} from '../src/srd-unified/taxonomy-engine.ts'
import {packBase} from '../scripts/srd-reviewed-pack.mjs'

const dataset=name=>JSON.parse(readFileSync(new URL('../data/srd-2024/reviewed/'+name+'.json',import.meta.url)))
test('reviewed references stay separate from playable actions and provider metadata',()=>{
 const cards=dataset('table'), habitats=dataset('habitats')
 assert.equal(cards.length,623)
 assert.equal(new Set(cards.map(x=>x.category+':'+x.slug)).size,623)
 for(const c of cards) {
  assert.ok(c.nameEn && c.nameRu && c.descriptionEn && c.descriptionRu && c.page>0)
  assert.equal(c.mechanics,undefined)
 }
 for(const [k,n] of [['skill',18],['class',12],['subclass',12],['class-feature',174],['subclass-feature',58]])assert.equal(cards.filter(c=>c.category===k).length,n,k)
 assert.equal(Object.keys(habitats).length,328)
 for(const h of Object.values(habitats)) {
  assert.equal(h.edition,'2024')
  assert.equal(h.license,'CC-BY-4.0')
  assert.ok(h.habitat.length && h.habitat.every(v=>isValidBiome(v.type)))
 }
 for(const slug of ['giant-fly','giant-wasp','giant-centipede'])assert.equal(habitats[slug],undefined)
})

test('full reviewed database: every word pair resolves or asks for the correct clarification', {skip:!process.env.AETHERION_REVIEW_DB},()=>{
 const path=process.env.AETHERION_REVIEW_DB
 const service=initializeSrdCatalog(path)
 const db=new Database(path,{readonly:true,fileMustExist:true})
 try {
  assert.equal(srdSnapshot().snapshotSha256,packBase)
  const rows=db.prepare('select * from entities where active=1').all()
  assert.equal(rows.length,2282)
  let exact=0,clarify=0
  for(const x of rows)for(const locale of ['ru-RU','en-US']){
   assert.ok(x.desc_en && x.desc_ru && x.name_ru && x.name_en)
   const text=(x.domain==='monster'?'monster ':'')+(locale==='en-US'?x.name_en:x.name_ru)
   const target=x.domain==='rule_taxonomy'?'rule_taxonomy:'+x.category+':'+x.slug:x.entity_key
   const a=service.repository.lookup(text,locale)
   if(a.status==='ambiguous'){
    assert.ok(a.candidates.some(c=>c.entityKey===target),target)
    clarify++
   }else{
    assert.equal(a.status,'resolved',target)
    assert.notEqual(a.matchMode,'fts_fallback')
    assert.equal(a.entity.entityKey,target)
    exact++
   }
  }
  console.log(JSON.stringify({exact,clarify}))
  assert.equal(exact+clarify,4564)
  for(const [name,key] of [['Дубинка','weapon:club'],['Волшебная дубинка','spell:shillelagh'],['Уклонение','rule_taxonomy:action:action-dodge']]){
   const answer=service.repository.lookup(name,'ru-RU')
   assert.equal(answer.status,'resolved',name)
   assert.equal(answer.entity.entityKey,key)
  }
  const evasion=service.repository.lookup('Увёртливость','ru-RU')
  assert.equal(evasion.status,'ambiguous')
  assert.deepEqual(evasion.candidates.map(x=>x.entityKey).sort(),['monk','rogue'].map(c=>'rule_taxonomy:class_feature:class-feature-'+c+'-level-7-evasion'))
  assert.match(rulesReference('ru-RU','СРД Щит'),/Уточните/)
  assert.match(rulesReference('ru-RU','СРД класс Друид'),/Друид/)
  assert.match(rulesReference('ru-RU','СРД Навык Скрытность'),/Скрытность/)
  assert.ok(service.getMonsterBySlug('owlbear').data.environments.includes('forest'))
  assert.ok(service.findMonsters({environment:'underwater',query:'Aboleth'}).some(x=>x.slug==='aboleth'))
  assert.ok(!service.findMonsters({environment:'forest',query:'Aboleth'}).length)
  assert.ok(!service.findMonsters({environment:'forest,urban'}).length)
 }finally{db.close();closeSrdCatalog()}
})
