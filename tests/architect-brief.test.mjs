import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {architectBrief} from '../scripts/architect-brief.mjs'
const sha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()
test('working revisions are pinned separately from releases',()=>{
 const text=architectBrief(['--commit',sha])
 assert.ok(text.includes('/tree/'+sha))
 assert.match(text,/релиз не объявлен/)
 for(const s of ['25 000 000','15 000 000','docs/srd-review','план расширения','без склейки','главы 5, 7, 8','страницу PDF','AAA-референсы','каждого игрока','D-01…D-28','R01…R20','10 условий','TABLETOP-BLUEPRINT-REVIEW-RU.md'])assert.ok(text.includes(s),s)
})
test('never substitute main, short IDs, revision expressions or arbitrary arguments',()=>{
 for(const args of [[],['main'],['v1.0.0','HEAD'],['--commit','0123456'],['--commit','HEAD'],['v1.0.0^'],['--commit',sha,'junk']])assert.throws(()=>architectBrief(args))
})
