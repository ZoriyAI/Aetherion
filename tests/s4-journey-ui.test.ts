import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {restPanel,crossingPanel,bastionPanel,journeyPanels,journeyPanelMarkup} from '../web/s4-journey.js'
import {createGame,view} from '../src/game.ts'
import {declareTimedRest} from '../src/rest-declaration.ts'
import {startSession} from '../src/session.ts'
const cfg={heroName:'Rest UI QA',locale:'en-US' as const,setting:'fantasy',tone:'heroic',worldPrompt:'Frontier town',lines:'',veils:'',archetype:'CASTER' as const,classId:'warlock' as const,speciesId:'human' as const,backgroundId:'sage' as const,strictDnd2024:true}
test('S4-06 renders actual timed rest projection and exact server choices',()=>{
 const initial=startSession(createGame(cfg,lo=>lo))
 const result=declareTimedRest(initial,'I rest for two hours until my watch',lo=>lo)
 assert.ok(result&&!('error' in result))
 const actual=view(result as typeof initial),html=restPanel(actual)
 assert.match(html,/data-s4="06"/);assert.match(html,/2 h 0 min/);assert.match(html,/6 h 0 min/)
 assert.match(html,/data-s4-choice="rest:continue"/);assert.match(html,/data-s4-choice="rest:abandon"/)
 assert.doesNotMatch(html,/data-s4-choice="long-rest"/)
})
test('S4-06 public role cannot read hero resources and escapes observed facts',()=>{
 const html=restPanel({locale:'en-US',location:'<script>alert(1)</script>',rest:{role:'other_players',restedMinutes:120,remainingMinutes:360,status:'resting',interruptions:[]},hero:{hp:1234567,maxHp:7654321},rules:{hitDice:998877},actions:[]})
 assert.doesNotMatch(html,/1234567|7654321|998877|<script>/);assert.match(html,/&lt;script&gt;/)
})
for(const locale of ['ru-RU','en-US'])test('S4-07 live crossing and S4-08 live Bastion '+locale,()=>{
 const crossing={kind:'fall',spanFeet:18,runUpFeet:10,standingFeet:7,runningFeet:14,heightFeet:30,liquid:true,breathRounds:30,canReact:true,source:'River'}
 const jump=crossingPanel({locale,crossing,actions:[{id:'crossing:athletics',label:'Athletics <ready>'},{id:'crossing:decline',label:'Decline'}]})
 assert.match(jump,/data-s4="07"/);assert.match(jump,/DC 15|СЛ 15/);assert.match(jump,/crossing:athletics/);assert.match(jump,/&lt;ready&gt;/)
 assert.doesNotMatch(jump,/data-confirm|data-aim|type="range"|Tasha/)
 const bastion=bastionPanel({locale,heroName:'Owner',bastion:{name:'Tower',defenders:4,nextTurnDay:14,facilities:[{id:'workshop',name:{ru:'Мастерская',en:'Workshop'}}]},actions:[{id:'journey:bastion:maintain',label:'Maintain'}]})
 assert.match(bastion,/data-s4="08"/);assert.match(bastion,/Tower/);assert.match(bastion,/journey:bastion:maintain/)
 assert.match(bastion,locale==='ru-RU'?/Мастерская/:/Workshop/)
})
test('S4 panels require real projection and never add unavailable actions',()=>{
 assert.equal(journeyPanels({locale:'en-US'}),'')
 const html=crossingPanel({locale:'en-US',crossing:{kind:'fall',heightFeet:20},actions:[]})
 assert.doesNotMatch(html,/data-s4-choice/)
 assert.throws(()=>journeyPanelMarkup('en-US',{kind:'07',role:'attacker',title:'bad'} as any))
})
test('S4-06–08 skins are the exact supplied clean layers',()=>{
 const css=readFileSync(new URL('../web/s4.css',import.meta.url),'utf8')
 for(const id of ['06','07','08'])for(const device of ['pc','iphone']){
  assert.ok(readFileSync(new URL('../web/assets/s4/'+id+'-'+device+'.png',import.meta.url)).length>1000)
  assert.ok(css.includes('/assets/s4/'+id+'-'+device+'.png'))
 }
})

test('S4 rest never masks combat or a required roll; ordinary legal actions remain available',()=>{
 const base={locale:'en-US',rest:{restedMinutes:120,remainingMinutes:360,status:'resting',interruptions:[]},actions:[{id:'rest:continue',label:'Resume'},{id:'travel:market',label:'Travel'}]}
 assert.equal(journeyPanels({...base,phase:'combat'}),'')
 assert.equal(journeyPanels({...base,pendingRoll:{label:'Athletics'}}),'')
 assert.match(journeyPanels(base),/data-s4-choice="travel:market"/)
})

test('S4-08 preserves all29 catalog options and a visible close control',()=>{
 const actions=Array.from({length:29},(_,i)=>({id:'journey:bastion:select:'+i,label:'Facility '+i}))
 const html=bastionPanel({locale:'en-US',bastion:{role:'owner',name:'Tower',actions},actions:[...actions,{id:'bastion:close',label:'Close'},{id:'travel:market',label:'Continue'}]})
 for(const a of actions)assert.ok(html.includes('data-s4-choice="'+a.id+'"'))
 assert.match(html,/s4-journey-close" data-s4-choice="bastion:close"/)
 assert.match(html,/data-s4-choice="travel:market"/)
})

test('S4-08 selected real facility names are visible before founding',()=>{
 for(const locale of ['ru-RU','en-US']){
  const html=bastionPanel({locale,bastion:{role:'owner',name:'Tower',facilities:[],selectedFacilities:[{id:'barrack',definition:{nameRu:'Казармы',nameEn:'Barrack'}},{id:'garden~food',definition:{nameRu:'Сад',nameEn:'Garden'}}]},actions:[]})
  assert.match(html,locale==='ru-RU'?/Казармы · Сад/:/Barrack · Garden/)
 }
})

test('S4-08 event narrative comes from the actual last-turn identifier in both locales',()=>{
 for(const locale of ['ru-RU','en-US']){
  const html=bastionPanel({locale,bastion:{role:'owner',name:'Tower',lastTurn:{kind:'all_is_well',day:7,rolls:[{sides:100,value:22}]},facilities:[]},actions:[]})
  assert.match(html,locale==='ru-RU'?/Событие: Всё спокойно/:/Event: All Is Well/)
  assert.doesNotMatch(html,/value:22|all_is_well/)
 }
})
