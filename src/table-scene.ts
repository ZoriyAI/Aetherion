import type {SharedDevice} from './shared-device.ts'
import {randomInt,randomUUID} from 'node:crypto'
import {classToArchetype, CLASS_CATALOG} from './classes.ts'
import type {Config, Action} from './contract.ts'
import {createGame} from './game.ts'
import {startSession, sessionAct, type Session} from './session.ts'
import {pilotActions} from './progression.ts'
import {proficiency, testBonus, rollD20, type Skill} from '../packages/rules-engine/index.ts'
import {beginPartyCombat, partyCombatOutcome, partyCombatStep, partyCombatView, type PartyCombat} from './party-combat.ts'

export type HeroRequest = Pick<Config, 'heroName'|'classId'|'speciesId'|'backgroundId'> & {playerRealName?:string}
export type Scene = {
 shared?:SharedDevice,reactionSeconds?:number,lastPublicRoll?:{id:string,faces:number[]},
 config:Config,level:number,offline:boolean,actors:Record<string,Session>,phase:'lobby'|'explore'|'combat'|'won'|'lost',
 floor:string,requests:string[],gm:string,log:string[],combat?:PartyCombat,
 observations?:Record<string,string[]>,privateRoutes?:Record<string,string>,
 solution?:string,progress:string[],alarm:number,help?:{ally:string,skill:Skill},
 proposal?:{id:string,actor:string,text:string,stake:string,action:string},
 deadline?:{id:string,at:number}
}
export function makeScene(config:Config,level:number,offline:boolean):Scene {
 return {config,level,offline,actors:{},phase:'lobby',floor:'',requests:[],gm:config.locale==='ru-RU'?'Займите места и подготовьте героев.':'Take your seats and prepare your heroes.',log:[],progress:[],alarm:0}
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
 inspect:{skill:'investigation',ability:'int',dc:12,ru:'Осмотреть затвор',en:'Inspect the gate',success:['Под слоем ржавчины видна аварийная защёлка.','A concealed release catches the light beneath the rust.']},
 negotiate:{skill:'persuasion',ability:'cha',dc:14,ru:'Убедить дозорного',en:'Negotiate',success:['Дозорный пропускает вас, но просит вывести его напарника.','The guard offers passage if you bring their partner back.']},
 force:{skill:'athletics',ability:'str',dc:15,ru:'Снять дверь с петель',en:'Force the gate',success:['Петля поддаётся. Теперь створку можно сдвинуть.','The hinge gives. You can now move the gate.']},
 sneak:{skill:'stealth',ability:'dex',dc:14,ru:'Обойти дозор',en:'Sneak past',success:['Под настилом вы нашли проход за спину дозорному.','A crawlway beneath the walkway leads past the guard.']}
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
 const actions:Action[]=[]
 const route=s.privateRoutes?.[id]??s.solution
 if(route)actions.push({id:'open',label:text(s,'Провести группу через шлюз','Lead everyone through the gate'),detail:route})
 if(s.privateRoutes?.[id]&&!s.solution)actions.push({id:'reveal',label:text(s,'Рассказать о находке','Reveal your discovery'),detail:s.privateRoutes[id]})
 for(const [key,c]of Object.entries(checks)){
  const risk=text(s,'Провал поднимет тревогу','Failure raises the alarm')
  actions.push({id:key,label:text(s,c.ru,c.en),detail:`${c.ability.toUpperCase()} · ${c.skill} · ${text(s,'СЛ','DC')} ${c.dc}. ${risk} (${s.alarm}/3).`})
 }
 const trained=Object.values(checks).filter(c=>s.actors[id].hero.skillProficiencies?.includes(c.skill))
 for(const [i,check] of trained.entries())actions.push({id:i===0?'help':'help:'+check.skill,
  label:text(s,'Помощь · '+check.ru,'Help · '+check.en),detail:text(s,'Следующий герой получает преимущество на эту проверку.','The next hero gains advantage on this check.')})
 actions.push({id:'encounter',label:text(s,'Вступить в бой','Roll initiative'),detail:text(s,'Дозор вступит в бой со всей группой.','The watch engages the whole party.')},
 {id:'pass',label:text(s,'Передать слово','Pass the floor')})
 return actions
}
export function resolveExploration(s:Scene,ids:string[],id:string,action:string){
 if(!sceneActions(s,id).some(a=>a.id===action))throw new Error('unavailable')
 const hero=s.actors[id].hero, name=s.actors[id].config.heroName
 if(action==='pass'){nextPlayer(s,ids);return}
 if(action==='reveal'){
  s.solution=s.privateRoutes![id]
  announce(s,name+' · '+s.solution)
  nextPlayer(s,ids);return
 }
 if(action==='open'){
  s.phase='won';s.floor=''
  announce(s,text(s,'Шлюз открыт. Вы проводите людей в укрытие до прихода воды.','The gate opens. You lead the refugees to shelter before the flood.'));return
 }
 if(action==='help'||action.startsWith('help:')){
  const skill=Object.values(checks).find(c=>hero.skillProficiencies?.includes(c.skill)&&(action==='help'||action==='help:'+c.skill))!.skill
  nextPlayer(s,ids)
  s.help={ally:s.floor,skill}
  announce(s,`${name} → ${s.actors[s.floor].config.heroName} · ${text(s,'Помощь','Help')} · ${skill}`);return
 }
 if(action!=='encounter'){
  const c=checks[action],trained=hero.skillProficiencies?.includes(c.skill)??false
  const bonus=testBonus(hero.stats[c.ability],hero.level,trained,hero.exhaustion)+(hero.expertiseSkills?.includes(c.skill)?proficiency(hero.level):0)
   +(!trained&&hero.jackOfAllTrades?Math.floor(proficiency(hero.level)/2):0)
  const aid=s.help?.ally===id&&s.help.skill===c.skill
  const faces:number[]=[]
  const face=rollD20((min,max)=>{const roll=randomInt(min,max+1);faces.push(roll);return roll},aid)
  const total=face+bonus
  const roll=`${name} · ${text(s,c.ru,c.en)} · d20 [${faces.join(', ')}] ${bonus>=0?'+':''}${bonus} = ${total} / ${c.dc}. `
  if(action==='listen'||action==='inspect'){
   const detail=total>=c.dc?text(s,...c.success):text(s,'Ничего определённого.','Nothing conclusive.')
   s.observations??={}
   s.observations[id]=[...s.observations[id]??[],roll+detail].slice(-30)
   if(total>=c.dc){s.privateRoutes??={};s.privateRoutes[id]=detail}
   else s.alarm++
   announce(s,name+' · '+text(s,c.ru,c.en)+text(s,'. Тревога ','. Alarm ')+s.alarm+'/3')
  }else if(total>=c.dc){
   if(!s.progress.includes(action))s.progress.push(action)
   s.solution=text(s,...c.success)
   announce(s,roll+s.solution)
  }else{
   s.alarm++
   announce(s,roll+text(s,'Часовой насторожился. Тревога ','The watch is suspicious. Alarm ')+s.alarm+'/3')
  }
  if(action!=='listen'&&action!=='inspect')s.lastPublicRoll={id:randomUUID(),faces}
  if(s.alarm<3){nextPlayer(s,ids);return}
 }
 s.combat=beginPartyCombat(s.actors)
 s.phase='combat';s.floor='';s.help=undefined;s.requests=[]
 announce(s,text(s,'Дозор преградил путь. Бросьте инициативу.','The watch bars your way. Roll initiative.'))
 finishCombatStep(s)
}
export function finishCombatStep(s:Scene){
 if(!s.combat)return
 const outcome=partyCombatOutcome(s.combat)
 if(outcome){s.phase=outcome;s.deadline=undefined;s.floor=''
  announce(s,outcome==='won'?text(s,'Дозор отступил. Шлюз свободен.','The watch falls back. The gate is clear.'):text(s,'Дозор обезоружил отряд.','The watch has overcome the party.'));return}
 const visible=partyCombatView(s.combat,s.actors,Object.keys(s.actors)[0])
 const window=s.combat.window
 if(!window||s.reactionSeconds===0)s.deadline=undefined
 else if(s.deadline?.id!==window.id)s.deadline={id:window.id,at:Date.now()+(s.reactionSeconds??120)*1000}
 s.floor=visible.active??''
}
export function stepCombat(s:Scene,id:string,action:string){
 partyCombatStep(s.combat!,s.actors,id,action)
 finishCombatStep(s)
}
