import test from 'node:test'
import assert from 'node:assert/strict'
import {makeScene,createActor} from '../src/table-scene.ts'
import {prepareDevice,combatProposal,deviceActions,queuePlan,decidePlan} from '../src/shared-device.ts'
import {beginPartyCombat,partyCombatStep} from '../src/party-combat.ts'
import {buildWorldRoster} from '../src/world-roster.ts'
import {matchCombatAction,type CombatIntentTarget} from '../src/table-combat-intent.ts'
import type {Config} from '../src/contract.ts'

function scene(locale:Config['locale']='ru-RU',cls:'fighter'|'cleric'='fighter',dagger=false){
 const cfg:Config={heroName:'Кассандра',archetype:'SUPPORT',classId:cls,speciesId:'human',backgroundId:'wayfarer',locale,setting:'fantasy',worldPrompt:'Порт',tone:'dramatic',lines:'',veils:'',strictDnd2024:true}
 cfg.worldRoster=buildWorldRoster(cfg,'voice-world')
 const s=makeScene(cfg,1,true);prepareDevice(s,2)
 s.actors.p1=createActor(s,{heroName:'Кассандра',classId:cls,speciesId:'human',backgroundId:'acolyte',playerRealName:'Анна'})
 s.actors.p2=createActor(s,{heroName:'Торин',classId:'fighter',speciesId:'dwarf',backgroundId:'soldier',playerRealName:'Илья'})
 if(dagger)s.actors.p1.pilot!.sheet.equipment={armor:'leather',shield:false,weapon:'dagger',hands:1}
 s.actors.p1.pilot!.sheet.abilities.dex=30
 s.phase='combat';s.combat=beginPartyCombat(s.actors,(lo)=>lo);s.floor='p1'
 assert.equal(s.combat.state.initiative[s.combat.state.activeIndex].actorId,'p1')
 return s
}
function expectAction(s:ReturnType<typeof scene>,text:string,id:string){
 const before=structuredClone(s),proposal=combatProposal(s,'p1',text)
 assert.ok('action' in proposal,`${text}: ${JSON.stringify(proposal)}`)
 assert.equal(proposal.action,id,text)
 assert.equal(proposal.stake,deviceActions(s,'p1').find(a=>a.id===id)!.label)
 assert.deepEqual(s,before,'proposing never mutates game state')
 return proposal
}
const targets:CombatIntentTarget[]=[{id:'p1',name:'Кассандра',side:'party',seat:1},{id:'p2',name:'Торин',side:'party',seat:2},{id:'g',name:'Дозорный шлюза',side:'enemy'},{id:'m',name:'Маг у ворот',side:'enemy'}]
const menu=['attack:g','attack:m','throw:g','cast:healing-word:p1','cast:healing-word:p2','cast:cure-wounds:p2','cast:fire-bolt:g','cast:magic-missile:g','inspire:p2','end-turn'].map(id=>({id,label:'Menu '+id}))
const pick=(text:string,actions=menu,people=targets)=>matchCombatAction(text,actions,people,'p1')?.id

test('author A3-P0-02 exact repro: natural Russian guard attack and end turn are proposals',()=>{
 // Same public scene, party, seed and two literal phrases as the submitted repro.
 const s=scene();let idx=0;const rolls=[20,18,1,1,10,10]
 s.actors.p1.config.heroName='Торин';s.actors.p1.pilot!.sheet.abilities.dex=12
 s.actors.p2.config.heroName='Кассандра';s.combat=beginPartyCombat(s.actors,()=>rolls[idx++]??10)
 s.floor=s.combat.state.initiative[s.combat.state.activeIndex].actorId
 assert.equal(s.floor,'p1')
 expectAction(s,'Атакую дозорного','attack:npc-guard')
 expectAction(s,'Завершаю ход','end-turn')
})

test('RU and EN commands use current legal attack, guard/mage public names and exact labels',()=>{
 const ru=scene('ru-RU','fighter',true);expectAction(ru,'Я атакую стража!','attack:npc-guard')
 expectAction(ru,'Ударяю дозорного','attack:npc-guard')
 const action=deviceActions(ru,'p1').find(a=>a.id==='throw:npc-mage')!
 expectAction(ru,action.label,action.id)
 const en=scene('en-US','fighter',true);expectAction(en,'I attack the guard','attack:npc-guard')
 expectAction(en,'throw a dagger at the gate mage','throw:npc-mage')
 for(const text of ['Завершить ход','Заканчиваю свой ход','End my turn','I finish my turn','Pass turn'])expectAction(ru,text,'end-turn')
})

test('explicit spell names, RU declined ally names, self and numbered seats select exact legal spells',()=>{
 const s=scene('ru-RU','cleric'),c=s.combat!
 for(const id of ['p1','p2']){c.state.actors[id].hp=1;s.actors[id].hero.hp=1}
 expectAction(s,'Лечащее слово Торину','cast:healing-word:p2')
 expectAction(s,'Кастую Лечащее слово на Торина','cast:healing-word:p2')
 expectAction(s,'Healing Word on seat 2','cast:healing-word:p2')
 expectAction(s,'Лечащее слово себе','cast:healing-word:p1')
 expectAction(s,'Healing Word myself','cast:healing-word:p1')
 assert.equal(pick('Лечащее слово Кассандре'),'cast:healing-word:p1')
 assert.equal(pick('Лечение ран Торину'),'cast:cure-wounds:p2')
 assert.equal(pick('Вдохновляю Торина'),'inspire:p2')
 assert.equal(pick('Огненный снаряд дозорному'),'cast:fire-bolt:g')
 assert.equal(pick('Cast Magic Missile at the guard'),'cast:magic-missile:g')
})

test('missing or ambiguous targets, generic healing and compound/uncertain speech always clarify',()=>{
 for(const text of ['Атакую','Attack','Лечащее слово','Лечу Торина','Heal Torin','Атакую неизвестного','Атакую дозорного и мага','Атакую дозорного, затем завершаю ход','Атакую дозорного или мага','Если атакую дозорного','Может атакую дозорного','Атакую дозорного?','Не атакую дозорного','Не лечу Торина, Лечащее слово Торину',"I don't attack the guard",'Never attack guard','I would attack guard','Атакую дозорного без магии'])assert.equal(pick(text),undefined,text)
 const namesakes=[...targets,{id:'g2',name:'Дозорный моста',side:'enemy'}]
 assert.equal(pick('Атакую дозорного',menu,namesakes),undefined,'unavailable namesake still makes target ambiguous')
 assert.equal(pick('Атакую дозорного шлюза',menu,namesakes),'attack:g')
 assert.equal(pick('Лечащее слово Торина',menu,[...targets,{id:'p3',name:'Торин',side:'party',seat:3}]),undefined)
 assert.equal(pick('Лечащее слово место 2',menu,[...targets,{id:'p3',name:'Торин',side:'party',seat:3}]),'cast:healing-word:p2')
})

test('no implicit thrown weapon, damaging spell, healing spell or target substitution',()=>{
 assert.equal(pick('Атакую дозорного',menu.filter(a=>!a.id.startsWith('attack:'))),undefined)
 assert.equal(pick('Лечащее слово Торину',menu.filter(a=>a.id!=='cast:healing-word:p2')),undefined)
 assert.equal(pick('Лечащее слово',menu.filter(a=>a.id==='cast:healing-word:p2')),undefined)
 assert.equal(pick('Бросаю кинжал в мага'),undefined,'range does not permit this throw')
 assert.equal(pick('Атакую Торина'),undefined,'an ally is never substituted by an enemy')
 assert.equal(pick('Лечащее слово дозорному'),undefined,'an enemy is never substituted by an ally')
 assert.equal(pick('Атакую дозорного', [...menu, {id:'attack:g',label:'duplicate'}]),undefined)
})

test('wrong seat, reaction window, spent action, unavailable spell and non-combat reject safely',()=>{
 const s=scene(),before=structuredClone(s)
 assert.ok('clarification' in combatProposal(s,'p2','Завершаю ход'));assert.deepEqual(s,before)
 partyCombatStep(s.combat!,s.actors,'p1','dodge',(lo)=>lo)
 assert.ok('clarification' in combatProposal(s,'p1','Атакую дозорного'))
 assert.ok('clarification' in combatProposal(s,'p1','Лечащее слово Торину'))
 expectAction(s,'Завершаю ход','end-turn')
 s.combat!.window={id:'test-window',trigger:'attack_hit',eligible:['p1'],options:{p1:[]}}
 assert.ok('clarification' in combatProposal(s,'p1','Завершаю ход'))
 s.phase='explore';assert.ok('clarification' in combatProposal(s,'p1','Уклонение'))
})

test('typed/PTT shared proposal queues without spending; cancel preserves resources and confirmation spends once',()=>{
 const s=scene('ru-RU','cleric'),c=s.combat!,fail=(m:string):never=>{throw Error(m)}
 c.state.actors.p2.hp=1;s.actors.p2.hero.hp=1
 const before=structuredClone({combat:s.combat,actors:s.actors})
 const proposal=expectAction(s,'Лечащее слово Торину','cast:healing-word:p2')
 queuePlan(s,'p1',1,'Лечащее слово Торину',proposal,fail)
 assert.deepEqual({combat:s.combat,actors:s.actors},before)
 const id=s.shared!.plans[0].id;decidePlan(s,['p1','p2'],1,id,false,fail)
 assert.deepEqual({combat:s.combat,actors:s.actors},before)
 queuePlan(s,'p1',1,'Лечащее слово Торину',proposal,fail)
 const accepted=s.shared!.plans[0].id,slots=c.profiles.p1.standardSlots[0]
 decidePlan(s,['p1','p2'],1,accepted,true,fail)
 assert.ok(s.actors.p2.hero.hp>1);assert.equal(c.profiles.p1.standardSlots[0],slots-1)
 const committed=structuredClone({combat:s.combat,actors:s.actors})
 assert.throws(()=>decidePlan(s,['p1','p2'],1,accepted,true,fail),/proposal/)
 assert.deepEqual({combat:s.combat,actors:s.actors},committed)
})
