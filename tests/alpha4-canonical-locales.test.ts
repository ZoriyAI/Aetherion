import {strict as assert} from 'node:assert'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {renderCatalog,verifyUsage} from '../scripts/sync-locales.mjs'

const load=()=>JSON.parse(readFileSync(new URL('../locales/canonical/ui.json', import.meta.url),'utf8'))

test('Web and all Unreal outputs are regenerated from the same canonical messages',()=>{
 const outputs=renderCatalog(load())
 assert.equal(Object.keys(outputs).length,6)
 for(const [name,text] of Object.entries(outputs)){
  assert.equal(readFileSync(new URL('../'+name,import.meta.url),'utf8'),text,name)
 }
 const combat=readFileSync(new URL('../unreal/Content/Localization/Tables/ST_UI_Combat.csv',import.meta.url),'utf8')
 assert.match(combat,/^SpellSlotsRemaining,".*\|plural\(/m)
 assert.match(combat,/^SpellSlotsRemainingOne,"\{Count\} slot"$/m)
 assert.match(combat,/^SpellSlotsRemainingOther,"\{Count\} slots"$/m)
})
test('generation rejects wrong player vs hero roles, missing plurals and case-folded native ID collisions',()=>{
 const changed=load()
 changed.entries.PrivateCurtainTitle['ru-RU']='Сообщение · {PlayerName}'
 assert.throws(()=>renderCatalog(changed),/argument mismatch/)
 const partial=load()
 delete partial.entries.SpellSlotsRemaining['ru-RU'].few
 assert.throws(()=>renderCatalog(partial),/plural forms/)
 const collision=load()
 collision.entries.SpellSlotsRemainingONE=collision.entries.EndTurn
 assert.throws(()=>renderCatalog(collision),/Duplicate UI key/)
})
test('static audit rejects unused messages, missing literals and inline bilingual helpers',()=>{
 const doc={entries:{Label:{},EndTurn:{nativeUse:'Combat commandlet'}}}
 assert.deepEqual(verifyUsage(doc,{'view.js':"ui('Label')"}),['EndTurn'])
 assert.throws(()=>verifyUsage(doc,{'view.js':"ui('DoesNotExist')"}),/unknown UI key/)
 assert.throws(()=>verifyUsage(doc,{'view.js':"uiPair('Мир','World')"}),/bypasses/)
 assert.throws(()=>verifyUsage(doc,{'view.js':''}),/Unused UI key/)
})
