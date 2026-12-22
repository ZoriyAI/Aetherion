import {societyView} from './society.ts'
import {randomInt} from 'node:crypto'
import {elapseWorldMinutes,modifier,type Game,type RNG} from './game.ts'
import {initPilot,advancePilot,pilotView} from './progression.ts'
import {createWorldPhysicsProfile} from './world-physics.ts'
import {createSkillSheet,createWorldObject,interactWorldObject,type IWorldObject,type SkillId,type Ability} from './systems.ts'
import type {Action} from './contract.ts'

type Session=Game & {objects?:Record<string,IWorldObject>}
const t=(g:Game,ru:string,en:string)=>g.config.locale==='ru-RU'?ru:en
const secure:RNG=(lo,hi)=>randomInt(lo,hi+1)
function skillList(g:Game,rules:ReturnType<typeof pilotView>['rules']){
 const normalize=(s:string)=>s.replace(/[A-Z]/g,l=>'_'+l.toLowerCase()) as SkillId
 const sheet=createSkillSheet({abilities:g.hero.stats as Record<Ability,number>,proficiencyBonus:rules?.proficiency??2,proficientSkills:rules?.skills.map(normalize),expertiseSkills:g.hero.expertiseSkills?.map(normalize)})
 for(const entry of Object.values(sheet)){
  if(g.hero.jackOfAllTrades&&!entry.proficient)entry.modifier+=Math.floor((rules?.proficiency??2)/2)
  entry.modifier-=2*g.hero.exhaustion
  entry.passive=10+entry.modifier
 }
 return sheet
}
export function startSession(source:Game):Session{
 const g:Session=initPilot(source)
 if(!g.config.classId)return g
 const tech=g.config.setting==='cyberpunk'
 g.objects={
  archive:createWorldObject({id:'lockbox',name:tech?t(g,'Контейнер курьера','Courier case'):t(g,'Ларец курьера','Courier strongbox'),material:'wood',size:'small',damageThreshold:3,locked:true,interactVerbs:['break','pick_lock','loot']}),
  observatory:createWorldObject({id:'counterweight',name:t(g,'Противовес','Counterweight'),material:'iron',size:'large',damageThreshold:10,interactVerbs:['push'],physicsTag:'conductive'})
 }
 return g
}
export function sessionView(g:Session){
 const v=pilotView(g),skillSheet=skillList(g,v.rules)
 const hour=Math.floor(g.minutes/60)%24,daylight=hour>=6&&hour<18
 const lightIcon=g.buffs.light?'spark':daylight?'sun':'moon'
 v.light=g.buffs.light?t(g,'Магический свет','Magical light'):daylight?t(g,'Дневной свет','Daylight'):g.config.setting==='cyberpunk'?t(g,'Неоновая полутьма','Neon twilight'):t(g,'Ночная темнота','Night darkness')
 const obj=g.objects?.[g.node]
 if(obj&&g.phase==='explore'&&!g.pending&&!g.enemy&&!obj.looted){
  const add=(id:string,ru:string,en:string,detail:string,kind:Action['kind']='skill')=>v.actions.push({id:'object:'+id,label:t(g,ru,en),kind,detail})
  if(obj.id==='lockbox'){
   if(obj.locked){
    add('pick_lock','Вскрыть замок','Pick the lock',obj.name+' · '+t(g,'Ловкость рук, СЛ 15','Sleight of Hand, DC 15'))
    add('break','Разбить крышку','Smash the lid',obj.name+' · '+t(g,'КД ','AC ')+obj.ac+' · '+obj.hp+'/'+obj.maxHp+' HP','danger')
   }else add('loot','Забрать припасы','Collect supplies',obj.name,'item')
  }else add('push','Сдвинуть противовес','Move the counterweight',obj.name+' · '+t(g,'Сила (Атлетика), СЛ 15','Strength (Athletics), DC 15')+' · '+(g.config.gravityG??1)+' g')
 }
 if(g.pending?.kind.startsWith('object:'))v.actions=v.actions.filter(a=>['roll','reveal-roll','accept-roll','inspiration-reroll','inspiration-reroll:2'].includes(a.id))
 return {...v,hour,lightIcon,skillSheet,society:societyView(g)}
}
export function sessionAct(source:Session,id:string,text?:string,rng:RNG=secure):Session{
 if(!id.startsWith('object:')&&!source.pending?.kind.startsWith('object:'))return advancePilot(source,id,text,rng)
 const available=sessionView(source)
 if(!available.actions.some(a=>a.id===id))throw new Error('Unavailable object action')
 const g=structuredClone(source),obj=g.objects?.[g.node]
 if(!obj||g.phase!=='explore'||g.enemy)throw new Error('Object outside active scene')
 g.version++
 g.lastRoll=undefined
 const say=(ru:string,en:string)=>{g.gm=t(g,ru,en);g.chronicle.push(g.gm)}
 if(id==='object:pick_lock'||id==='object:break'||id==='object:push'){
  const lock=id==='object:pick_lock',push=id==='object:push',check=lock||push
  const bonus=lock?available.skillSheet.sleight_of_hand.modifier:push?available.skillSheet.athletics.modifier:modifier(g.hero.stats.str)-g.hero.exhaustion*2
  const face=rng(1,20),damage=check?0:rng(1,8)
  g.pending={kind:id,label:available.actions.find(a=>a.id===id)!.label,dc:check?15:obj.ac,bonus,face,rawFaces:[face],damage,criticalDamage:check?0:rng(1,8),advantage:0}
  g.gm=t(g,'Брось d20. Замок займёт пять минут; противовес требует проверки Силы.','Roll a d20. The lock takes five minutes; the counterweight requires a Strength check.')
  return g
 }
 if(id==='reveal-roll'){
  const p=g.pending!;p.revealed=true
  g.lastRoll={label:p.label,face:p.face,rawFaces:p.rawFaces,dc:p.dc,bonus:p.bonus,total:p.face+p.bonus,success:p.kind==='object:break'?p.face===20||(p.face!==1&&p.face+p.bonus>=p.dc):p.face+p.bonus>=p.dc}
  g.gm=t(g,'Оставить результат или потратить Вдохновение на переброс?','Keep the result or spend Inspiration to reroll?')
  return g
 }
 if(id==='inspiration-reroll'){
  const p=g.pending!;p.face=rng(1,20);p.rawFaces=[p.face];g.hero.inspiration=false
 }
 if(['roll','accept-roll','inspiration-reroll'].includes(id)){
  const p=g.pending!,lock=p.kind==='object:pick_lock',total=p.face+p.bonus
  if(p.kind==='object:push'){
   const physics=createWorldPhysicsProfile({gravityG:g.config.gravityG??1,magicTechMode:g.config.setting==='cyberpunk'?'cyberware':'high_magic'})
   const success=total>=p.dc
   g.pending=undefined
   g.lastRoll={label:p.label,face:p.face,rawFaces:p.rawFaces,dc:p.dc,bonus:p.bonus,total,success}
   elapseWorldMinutes(g,physics.gravityG>1?10:2)
   if(success){
    const distance=interactWorldObject(obj,{verb:'push',distanceFeet:5},physics).distanceFeet
    obj.looted=true
    say(`Противовес сдвинулся на ${distance} футов.`,`The weight shifts ${distance} feet.`)
   }else say('Противовес не поддался. Попробуй другой подход.','The counterweight holds. Try another approach.')
   return g
  }
  const hit=lock?total>=p.dc:p.face===20||(p.face!==1&&total>=p.dc)
  const result=lock?interactWorldObject(obj,{verb:'pick_lock',checkTotal:total,dc:p.dc}):interactWorldObject(obj,{verb:'break',damage:hit?Math.max(0,p.damage+(p.face===20?p.criticalDamage:0)+modifier(g.hero.stats.str)):0,damageType:'bludgeoning'})
  Object.assign(obj,result.object)
  if(obj.hp===0)obj.locked=false
  g.pending=undefined
  g.lastRoll={label:p.label,face:p.face,rawFaces:p.rawFaces,dc:p.dc,bonus:p.bonus,total,success:result.success}
  elapseWorldMinutes(g,lock?5:1)
  if(!obj.locked)say('Крышка поддалась. Внутри лежат дорожные припасы и кошель.','The lid gives way. A purse and trail supplies lie inside.')
  else if(!hit)say('Замок держит. Попробуй другой способ, пока есть время.','The lock holds. Try another approach while you still have time.')
  else if(!result.damage)say('Крышка выдержала удар. Нужно нанести не менее 3 урона.','The lid shrugs off the blow. Deal at least 3 damage in one hit.')
  else say(`Крышка треснула. Прочность — ${obj.hp} из ${obj.maxHp}.`,`The lid cracks. Durability is ${obj.hp} of ${obj.maxHp}.`)
 }else if(id==='object:loot'){
  const result=interactWorldObject(obj,{verb:'loot'})
  if(!result.success)throw new Error('Locked or empty')
  Object.assign(obj,result.object)
  g.hero.supplies++;g.hero.gold+=5;elapseWorldMinutes(g,1)
  say('В сумке теперь на один припас и пять монет больше.','You pocket one supply and five coins.')
 }else throw new Error('Unexpected action')
 return g
}

