import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {architectBrief} from '../scripts/architect-brief.mjs'
const sha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()
test('working revisions are pinned separately from releases',()=>{
 const text=architectBrief(['--commit',sha])
 assert.ok(text.includes('/tree/'+sha))
 assert.match(text,/релиз не объявлен/)
 for(const s of ['25 000 000','docs/srd-review','план расширения','главы 5, 7, 8','страницу PDF','AAA-референсы','каждого игрока','D-01…D-28','R01…R20','10 условий','TABLETOP-BLUEPRINT-REVIEW-RU.md'])assert.ok(text.includes(s),s)
})
test('never substitute main, short IDs, revision expressions or arbitrary arguments',()=>{
 for(const args of [[],['main'],['v1.0.0','HEAD'],['--commit','0123456'],['--commit','HEAD'],['v1.0.0^'],['--commit',sha,'junk']])assert.throws(()=>architectBrief(args))
})

test('one total budget covers three cumulative audits, even for older targets',()=>{
 const refs=[['--commit',sha]]
 const tags=execFileSync('git',['tag','--list','v0.1.0-alpha.6'],{encoding:'utf8'}).trim()
 if(tags) refs.push([tags])
 for(const args of refs){
  const text=architectBrief(args)
  const target=execFileSync('git',['rev-parse',args.at(-1)+'^{commit}'],{encoding:'utf8'}).trim()
  assert.ok(text.includes('/tree/'+target))
  assert.ok(text.includes('/blob/'+sha+'/docs/ARCHITECT-FULL-TABLE-REVIEW-RU.md'))
  assert.doesNotMatch(text,/15 000 000|несколько (?:независимых|самостоятельно распаковываемых) ZIP|@TAG@/iu)
  for(const required of ['Проход I.', 'Проход II.', 'Проход III.', 'B = A + P1', 'C = B + P2',
   'A + P1 + P2 + P3','passes/coverage.csv','patches/series.json','evidence_I,evidence_II,evidence_III',
   'Суммарный лимит','size <= 25000000','один ZIP','BUG-01…13','INCOMPLETE']) assert.ok(text.includes(required),required)
 }
})
