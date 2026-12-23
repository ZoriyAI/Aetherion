import {buildSrdEncounter} from './party-encounter.ts'
import type {PartyEnvironmentFacts} from './party-environment.ts'
import type {EncounterOpening} from './encounter-opening.ts'
import type {SharedDevice} from './shared-device.ts'
import {randomInt,randomUUID} from 'node:crypto'
import {classToArchetype, CLASS_CATALOG} from './classes.ts'
import type {Config, Action} from './contract.ts'
import {createGame} from './game.ts'
import {startSession, sessionAct, type Session} from './session.ts'
import {pilotActions} from './progression.ts'
import {proficiency, testBonus, rollD20, type Skill,type RNG} from '../packages/rules-engine/index.ts'
import {actJourney,journeyActions} from './campaign-journey.ts'
import {beginPartyCombat, partyCombatOutcome, partyCombatStep, partyCombatView, type PartyCombat} from './party-combat.ts'
import {makeTableWorld,currentTableNode,isGateScene,tableWorldActions,tableWorldTravel,completeTableLocation,resolveTableWorld,advanceTableThreat,type TableWorld} from './table-world.ts'
import {influenceMenu,influenceAction,resolveInfluence,type TableInfluenceState} from './table-influence.ts'
import {tableRitualActions,resolveTableRitual} from './table-rituals.ts'
import {tableAmbientLight,tableSight} from './table-visibility.ts'
import {tableMarketActions,actTableMarket} from './table-market.ts'
import {masteryTrainingActions,actMasteryTraining} from './party-mastery.ts'

export type HeroRequest = Pick<Config, 'heroName'|'classId'|'speciesId'|'backgroundId'> & {playerRealName?:string}
export type Scene = {
 encounterOpening?:EncounterOpening,
 /** One encounter of trusted server-authored facts; never populated by a player intent. */
 encounterEnvironment?:PartyEnvironmentFacts,
 s4RitualEvents?:import('./table-ritual-detail.ts').TableRitualEvent[],
 locales?:Record<string,Config['locale']>,rostersByLocale?:Partial<Record<Config['locale'],NonNullable<Config['worldRoster']>>>,
 campaign?:TableWorld,
 shared?:SharedDevice,reactionSeconds?:number,lastPublicRoll?:{id:string,faces:number[]},
 config:Config,level:number,offline:boolean,actors:Record<string,Session>,phase:'lobby'|'explore'|'combat'|'won'|'lost',
 floor:string,requests:string[],gm:string,log:string[],combat?:PartyCombat,
 observations?:Record<string,string[]>,privateRoutes?:Record<string,string>,
 influence?:TableInfluenceState,
 solution?:string,progress:string[],alarm:number,help?:{ally:string,skill:Skill},
 proposal?:{id:string,actor:string,text:string,stake:string,action:string},
 deadline?:{id:string,at:number}
}
/** Presentation only: cached decision labels are affordances, never historical stakes or log text. */
export function localizeTableDecisions(s:Scene){
 if(!s.combat?.window)return
 const ru=s.config.locale==='ru-RU'
 const labels:Record<string,[string,string]>={
  shield:['Щит · реакция, ячейка ≥ 1, +5 КД','Shield · reaction, slot ≥ 1, +5 AC'],
  counterspell:['Контрзаклинание · реакция, ячейка ≥ 3','Counterspell · reaction, slot ≥ 3'],
  opportunity:['Провоцированная атака · реакция','Opportunity Attack · reaction'],
  ready:['Выполнить подготовленное действие · реакция','Release readied action · reaction']
 }
 for(const [player,options]of Object.entries(s.combat.window.options))for(const option of options){
  const label=labels[option.id]
  if(label)option.label=label[ru?0:1]
  else if(option.id==='bardic-inspiration'){
   const sides=s.combat.inspiration?.[player]?.sides
   if(sides)option.label=ru?`Вдохновение барда: добавить d${sides} после провала · без реакции`:`Bardic Inspiration: add d${sides} after failure · no Reaction`
  }
 }
}
export function makeScene(config:Config,level:number,offline:boolean):Scene {
 return {config,level,offline,reactionSeconds:0,campaign:makeTableWorld(config),actors:{},phase:'lobby',floor:'',requests:[],gm:config.locale==='ru-RU'?'Займите места и подготовьте героев.':'Take your seats and prepare your heroes.',log:[],progress:[],alarm:0}
}
const text=(s:Scene,ru:string,en:string)=>s.config.locale==='ru-RU'?ru:en
export function announce(s:Scene,line:string){s.gm=line;s.log=[...s.log,line].slice(-60)}
export function createActor(s:Scene,hero:HeroRequest){
 const roster=s.config.worldRoster!
 const def=CLASS_CATALOG.find(c=>c.id===hero?.classId)
 const bg=roster.backgrounds.find(b=>b.canonicalId==='background:'+hero?.backgroundId)
 if(!def||!bg||!roster.species.some(sp=>sp.canonicalId==='species:'+hero?.speciesId)
    ||typeof hero.heroName!=='string'||!hero.heroName.trim()||hero.heroName.length>60)throw new Error('character_choice')
 const boosts=[...bg.abilities].sort((a,b)=>def.defaultStats[b]-def.defaultStats[a])
 const config:Config={...s.config,heroName:hero.heroName.trim(),classId:def.id,archetype:classToArchetype(def.id),speciesId:hero.speciesId,
  backgroundId:hero.backgroundId,abilityMode:'standard',culturePath:'follow',originBonuses:{[boosts[0]]:2,[boosts[1]]:1}}
 const base=createGame(config)
 base.hero.level=s.level
 let actor=startSession(base)
 // Party quick-start uses the same legal level and training choices as the solo sheet.
 for(let i=0;i<32;i++){
  const options=pilotActions(actor)
  const next=options.find(a=>a.id.startsWith('pilot:subclass:'))??options.find(a=>a.id==='pilot:asi:'+def.key)
   ??options.find(a=>/^pilot:(asi|origin-skill|origin-feat|origin-tool|proficiency|expertise):/.test(a.id))
  if(!next)break
  actor=sessionAct(actor,next.id)
 }
 // Ward belongs to authored solo games only.
 actor.tempHP=0
 return actor
}

const checks:Record<string,{skill:Skill,ability:string,dc:number,ru:string,en:string,success:[string,string]}> = {
 listen:{skill:'perception',ability:'wis',dc:13,ru:'Прислушаться',en:'Listen',success:['За дверью два коротких свистка. Вы узнали сигнал дозора.','Two short whistles behind the door reveal the watch signal.']},
 look:{skill:'perception',ability:'wis',dc:13,ru:'Искать зацепки глазами',en:'Look for visual clues',success:['У рамы шлюза заметен след, ведущий к обходному проходу.','A trace beside the gate frame points toward a bypass.']},
 inspect:{skill:'investigation',ability:'int',dc:12,ru:'Осмотреть затвор',en:'Inspect the gate',success:['Под слоем ржавчины видна аварийная защёлка.','A concealed release catches the light beneath the rust.']},
 negotiate:{skill:'persuasion',ability:'cha',dc:14,ru:'Убедить дозорного',en:'Negotiate',success:['Дозорный пропускает вас, но просит вывести его напарника.','The guard offers passage if you bring their partner back.']},
 force:{skill:'athletics',ability:'str',dc:15,ru:'Снять дверь с петель',en:'Force the gate',success:['Петля поддаётся. Теперь створку можно сдвинуть.','The hinge gives. You can now move the gate.']},
 sneak:{skill:'stealth',ability:'dex',dc:14,ru:'Обойти дозор',en:'Sneak past',success:['Под настилом вы нашли проход за спину дозорному.','A crawlway beneath the walkway leads past the guard.']}
}
function locationChecks(s:Scene):typeof checks {
 if(isGateScene(s))return checks
 const node=currentTableNode(s)!
 return {
  listen:{...checks.listen,ru:'Прислушаться к происходящему',en:'Listen to the surroundings',success:[node.secret.ru,node.secret.en]},
  look:{...checks.look,success:[node.secret.ru,node.secret.en]},
  inspect:{...checks.inspect,ru:'Исследовать: '+node.poi.ru,en:'Investigate: '+node.poi.en,success:[node.secret.ru,node.secret.en]},
  negotiate:{...checks.negotiate,ru:'Договориться с местными',en:'Negotiate with the locals',success:['Собеседники согласились помочь группе и её свидетелям.','The locals agree to help the party and its witnesses.']},
  force:{...checks.force,ru:'Проложить путь силой',en:'Force a way through',success:['Препятствие устранено, но шум выдаёт группу.','The obstacle gives way, but the noise exposes the party.']},
  sneak:{...checks.sneak,ru:'Найти скрытый подход',en:'Find a quiet approach',success:[`Незаметный путь ведёт к цели «${node.poi.ru}».`,`A quiet route leads to ${node.poi.en}.`]}
 }
}
export function nextPlayer(s:Scene,ids:string[],target?:string){
 const candidates=ids.filter(p=>p!==s.floor&&s.actors[p].hero.hp>0)
 if(target&&!candidates.includes(target))throw new Error('not_seated')
 const requester=s.requests.find(id=>candidates.includes(id))
 const next=target??requester??[...ids.slice(ids.indexOf(s.floor)+1),...ids].find(id=>candidates.includes(id))??s.floor
 s.requests=s.requests.filter(x=>x!==next)
 if(s.help?.ally===s.floor)s.help=undefined
 s.floor=next
}
export function sceneActions(s:Scene,id:string):Action[]{
 if(s.phase!=='explore'||s.floor!==id||s.proposal)return []
 const actions:Action[]=tableRitualActions(s,id)
 if(s.actors[id]?.campaignRituals?.casting)return actions
 if(currentTableNode(s)?.role==='market'&&s.actors[id]?.society?.shop)return [...tableMarketActions(s,id),...journeyActions(s.actors[id])]
 actions.push(...tableMarketActions(s,id))
 const activeChecks=locationChecks(s),completed=s.campaign?.completed.includes(s.campaign.current)
 const route=s.privateRoutes?.[id]??s.solution
 if(route&&!completed)actions.push({id:'open',label:isGateScene(s)?text(s,'Провести группу через шлюз','Lead everyone through the gate'):text(s,'Использовать зацепку и помочь группе','Use the lead to help the party'),detail:route})
 if(s.privateRoutes?.[id]&&!s.solution)actions.push({id:'reveal',label:text(s,'Рассказать о находке','Reveal your discovery'),detail:s.privateRoutes[id]})
 for(const [key,c]of Object.entries(activeChecks)){
  if(completed)break
  if(key==='negotiate'&&s.config.strictDnd2024===true)continue
  const strict=s.config.strictDnd2024===true
  const risk=strict&&(key==='listen'||key==='inspect'||key==='look')
   ?text(s,'При провале вы не получите определённых сведений.','On failure, you learn nothing conclusive.')
   :strict?text(s,'При провале противник насторожится, а угроза продвинется.','On failure, the opposition grows suspicious and the threat advances.')
   :text(s,`Провал поднимет тревогу (${s.alarm}/3).`,`Failure raises the alarm (${s.alarm}/3).`)
  const sight=strict&&key==='look'?tableSight(s,id):undefined
  const visibility=sight?!sight.visible?text(s,'Зрением не различить зацепки; попытка не удастся без броска.','You cannot see the clues; the attempt fails without a roll.'):sight.disadvantage?text(s,'Тусклый свет: помеха Внимательности по зрению.','Dim light: disadvantage on sight-based Perception.'):'':''
  actions.push({id:key,label:text(s,c.ru,c.en),detail:(sight&&!sight.visible?'':`${c.ability.toUpperCase()} · ${c.skill} · ${text(s,'СЛ','DC')} ${c.dc}. `)+[visibility,risk].filter(Boolean).join(' ')})
 }
 if(!completed&&s.config.strictDnd2024===true)actions.push(...influenceMenu(s))
 const trained=completed?[]:Object.values(activeChecks).filter((c,i,all)=>s.actors[id].hero.skillProficiencies?.includes(c.skill)&&all.findIndex(other=>other.skill===c.skill)===i)
 for(const [i,check] of trained.entries())actions.push({id:i===0?'help':'help:'+check.skill,
  label:text(s,'Помощь · '+check.ru,'Help · '+check.en),detail:text(s,'Следующий герой получает преимущество на эту проверку.','The next hero gains advantage on this check.')})
 if(!completed)actions.push({id:'encounter',label:text(s,'Вступить в бой','Roll initiative'),detail:isGateScene(s)?text(s,'Дозор вступит в бой со всей группой.','The watch engages the whole party.'):text(s,'Охрана отвечает всей группе; последствия боя останутся в кампании.','The opposition engages the whole party; battle consequences persist.')})
 actions.push(...tableWorldActions(s),...masteryTrainingActions(s.actors[id]),{id:'pass',label:text(s,'Передать слово','Pass the floor')})
 return actions
}
export function resolveExploration(s:Scene,ids:string[],id:string,action:string,rng:RNG=(min,max)=>randomInt(min,max+1)){
 if(action.startsWith('market:')){
  if(!sceneActions(s,id).some(a=>a.id===action))throw new Error('unavailable')
  announce(s,actTableMarket(s,id,action,rng));return
 }
 if(action.startsWith('mastery:')){if(!sceneActions(s,id).some(a=>a.id===action))throw new Error('unavailable');actMasteryTraining(s.actors[id],action);announce(s,s.actors[id].gm);return}
 if(action.startsWith('ritual:')){
  if(!sceneActions(s,id).some(a=>a.id===action))throw new Error('unavailable')
  announce(s,resolveTableRitual(s,id,action,rng));return
 }
 if(action.startsWith('influence:')){
  if(s.proposal||!influenceAction(s,id,action))throw new Error('unavailable')
  announce(s,resolveInfluence(s,id,action,rng));nextPlayer(s,ids);return
 }
 if(!sceneActions(s,id).some(a=>a.id===action))throw new Error('unavailable')
 const hero=s.actors[id].hero, name=s.actors[id].config.heroName
 if(action.startsWith('social:')){announce(s,text(s,'Опишите просьбу, собеседника и свой подход.','Describe your request, the NPC and your approach.'));return}
 if(action.startsWith('journey:')){actJourney(s.actors[s.floor],action,rng);announce(s,s.actors[s.floor].gm);return}
 if(action.startsWith('travel:')){announce(s,tableWorldTravel(s,ids,action.slice(7),rng));return}
 if(action==='resolve:protect'||action==='resolve:expose'){announce(s,resolveTableWorld(s,action.slice(8) as 'protect'|'expose'));return}
 if(action==='pass'){nextPlayer(s,ids);return}
 if(action==='reveal'){
  s.solution=s.privateRoutes![id]
  announce(s,name+' · '+s.solution)
  nextPlayer(s,ids);return
 }
 if(action==='open'){
  if(s.campaign){announce(s,completeTableLocation(s,s.campaign.approaches[s.campaign.current]??'discovery'));nextPlayer(s,ids);return}
  s.phase='won';s.floor=''
  announce(s,text(s,'Шлюз открыт. Вы проводите людей в укрытие до прихода воды.','The gate opens. You lead the refugees to shelter before the flood.'));return
 }
 if(action==='help'||action.startsWith('help:')){
  const skill=Object.values(locationChecks(s)).find(c=>hero.skillProficiencies?.includes(c.skill)&&(action==='help'||action==='help:'+c.skill))!.skill
  nextPlayer(s,ids)
  s.help={ally:s.floor,skill}
  announce(s,`${name} → ${s.actors[s.floor].config.heroName} · ${text(s,'Помощь','Help')} · ${skill}`);return
 }
 if(action!=='encounter'){
  const c=locationChecks(s)[action],trained=hero.skillProficiencies?.includes(c.skill)??false
  const sight=s.config.strictDnd2024===true&&action==='look'?tableSight(s,id):undefined
  if(sight&&!sight.visible){
   const detail=text(s,sight.reason==='blinded'?'Ослепление не позволяет разглядеть зацепки. Попытка не удалась без броска.':'Без подходящего зрения или света здесь ничего не разглядеть. Попытка не удалась без броска.',sight.reason==='blinded'?'Blinded: you cannot see the clues. The attempt failed without a roll.':'Without suitable vision or light you cannot see the clues. The attempt failed without a roll.')
   s.observations??={};s.observations[id]=[...s.observations[id]??[],detail].slice(-30);s.lastPublicRoll=undefined
   announce(s,name+' · '+text(s,c.ru,c.en)+text(s,'. Результат известен только герою.','. The result is known only to this hero.'));nextPlayer(s,ids);return
  }
  const bonus=testBonus(hero.stats[c.ability],hero.level,trained,hero.exhaustion)+(hero.expertiseSkills?.includes(c.skill)?proficiency(hero.level):0)
   +(!trained&&hero.jackOfAllTrades?Math.floor(proficiency(hero.level)/2):0)
  const aid=s.help?.ally===id&&s.help.skill===c.skill
  const faces:number[]=[]
  const face=rollD20((min,max)=>{const roll=rng(min,max);faces.push(roll);return roll},aid,sight?.disadvantage??false)
  const total=face+bonus
  const roll=`${name} · ${text(s,c.ru,c.en)} · d20 [${faces.join(', ')}] ${bonus>=0?'+':''}${bonus} = ${total} / ${c.dc}. `
  if(action==='listen'||action==='inspect'||action==='look'){
   s.lastPublicRoll=undefined
   const detail=total>=c.dc?text(s,...c.success):text(s,'Ничего определённого.','Nothing conclusive.')
   s.observations??={}
   s.observations[id]=[...s.observations[id]??[],roll+detail].slice(-30)
   if(total>=c.dc){s.privateRoutes??={};s.privateRoutes[id]=detail;if(s.campaign)s.campaign.approaches[s.campaign.current]=action}
   else if(s.config.strictDnd2024!==true){s.alarm++;advanceTableThreat(s)}
   announce(s,name+' · '+text(s,c.ru,c.en)+(s.config.strictDnd2024===true?text(s,'. Результат известен только герою.','. The result is known only to this hero.'):text(s,'. Тревога ','. Alarm ')+s.alarm+'/3'))
  }else if(total>=c.dc){
   if(!s.progress.includes(action))s.progress.push(action)
   s.solution=text(s,...c.success)
   if(s.campaign)s.campaign.approaches[s.campaign.current]=action
   announce(s,roll+s.solution)
  }else{
   s.alarm++
   advanceTableThreat(s)
   announce(s,roll+(s.config.strictDnd2024===true?text(s,'Противник насторожился. Угроза продвинулась.','The opposition is suspicious. The threat advances.'):text(s,'Противник насторожился. Тревога ','The opposition is suspicious. Alarm ')+s.alarm+'/3'))
  }
  if(action!=='listen'&&action!=='inspect'&&action!=='look')s.lastPublicRoll={id:randomUUID(),faces}
  // A failed check is not a universal combat trigger in D&D. Keep the authored
  // threshold in the non-strict profile; strict play retains consequences and choice.
  if(s.config.strictDnd2024===true||s.alarm<3){nextPlayer(s,ids);return}
 }
 // Retain the authored prologue and explicit surprise/environment facts keyed
 // to its actors. Beyond it, the server composes a patrol from the actual sheets.
 const node=currentTableNode(s)
 const usePatrol=s.config.strictDnd2024===true&&s.config.setting==='fantasy'&&s.campaign&&node&&
  node.id!==s.campaign.graph.start&&!s.encounterOpening&&!s.encounterEnvironment
 const encounter=usePatrol
  ?{srdEncounter:buildSrdEncounter(s.actors,node.role==='spire'?'high':node.role==='sanctuary'?'low':'moderate',
    node.role==='market'||node.role==='branch'?'raiders':'watch')}
  :{mageProfile:'gate-protective-v1' as const}
 s.combat=beginPartyCombat(s.actors,undefined,{...encounter,terrain:node?.terrain,lighting:tableAmbientLight(s,id),opening:s.encounterOpening,environment:s.encounterEnvironment})
 s.encounterOpening=undefined
 s.encounterEnvironment=undefined
 if(s.campaign){
  // Reducer window IDs restart within each encounter; persistence scopes them by battle too.
  s.campaign.battles++
  if(!isGateScene(s)&&!s.combat.srdEncounter){
   const roster=s.config.worldRoster!,guard=roster.lexicon.find(e=>e.canonicalId==='monster:guard'),mage=roster.lexicon.find(e=>e.canonicalId==='monster:mage')
   const guardName=guard?.diegeticName??text(s,'Охранник','Security guard'),mageName=mage?.diegeticName??text(s,'Специалист охраны','Security specialist')
   const priorGuard=s.combat.profiles['npc-guard'].name,priorMage=s.combat.profiles['npc-mage'].name
   s.combat.profiles['npc-guard'].name=guardName;s.combat.profiles['npc-mage'].name=mageName
   s.combat.log=s.combat.log.map(line=>line.replaceAll(priorGuard,guardName).replaceAll(priorMage,mageName))
  }
 }
 s.phase='combat';s.floor='';s.help=undefined;s.requests=[]
 const names=s.combat.srdEncounter?.foes.map(f=>s.combat!.profiles[f.id].name).join(', ')
 announce(s,names?text(s,`В бой вступают — ${names}. Бросаем инициативу.`,`Joining combat — ${names}. Roll initiative.`):isGateScene(s)?text(s,'Дозор преградил путь. Бросьте инициативу.','The watch bars your way. Roll initiative.'):text(s,'Противник отвечает на ваши действия. Начинается бой.','The opposition responds to your actions. Combat begins.'))
 finishCombatStep(s)
}
export function finishCombatStep(s:Scene){
 if(!s.combat)return
 const outcome=partyCombatOutcome(s.combat)
 if(outcome==='won'&&s.campaign){
  const line=completeTableLocation(s,'combat')
  s.combat=undefined;s.phase='explore';s.deadline=undefined;s.floor=Object.keys(s.actors).find(id=>s.actors[id].hero.hp>0)??''
  if(s.shared){s.shared.plans=[];s.shared.table.pendingIntents=[]}
  announce(s,line);return
 }
 if(outcome){s.phase=outcome;s.deadline=undefined;s.floor=''
  announce(s,outcome==='won'?text(s,'Дозор отступил. Шлюз свободен.','The watch falls back. The gate is clear.'):text(s,'Дозор обезоружил отряд.','The watch has overcome the party.'));return}
 const visible=partyCombatView(s.combat,s.actors,Object.keys(s.actors)[0])
 const window=s.combat.window
 // A defender must choose STR or DEX. A reaction timer cannot choose their save.
 if(!window||window.trigger==='grapple_defense'||s.reactionSeconds===0)s.deadline=undefined
 else if(s.deadline?.id!==window.id)s.deadline={id:window.id,at:Date.now()+(s.reactionSeconds??120)*1000}
 s.floor=visible.active??''
}
export function stepCombat(s:Scene,id:string,action:string){
 partyCombatStep(s.combat!,s.actors,id,action)
 finishCombatStep(s)
}
