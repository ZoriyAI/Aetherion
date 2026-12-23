import {noteRestExertion} from './campaign-rest.ts'
import {ensureHeroPurse,creditHeroCoins} from './economy-purse.ts'
import {ensureClassCombat,classKnowsSpell,classSpellComponentsAvailable,type ClassGame} from './class-actions.ts'
import {projectWorldView} from './world-display.ts'
import {societyView,initializeCulture} from './society.ts'
import {randomInt} from 'node:crypto'
import {legalActions,advance,elapseWorldMinutes,levelHitPointsRequired,modifier,type Game,type RNG} from './game.ts'
import {localLight} from './campaign-environment.ts'
import {initPilot,advancePilot,pilotView,syncArtifactProperties} from './progression.ts'
import {createWorldPhysicsProfile} from './world-physics.ts'
import {createSkillSheet,createWorldObject,interactWorldObject,type IWorldObject,type SkillId,type Ability} from './systems.ts'
import type {Action} from './contract.ts'
import {campaignRitualActions,campaignRitualAct,type CampaignRitualState} from './campaign-rituals.ts'
import {campaignArtifactActions,campaignArtifactAct,type CampaignArtifactState} from './campaign-artifacts.ts'

import {createPersonalArc,personalArcActions,resolvePersonalArc,noteArcEvent,personalArcEpilogue,type PersonalArcState,type ArcAction,type ArcResolution,type ArcEvidence} from './personal-arcs.ts'
export type Session=ClassGame & {campaignRituals?:CampaignRitualState;campaignArtifacts?:CampaignArtifactState;illusion?:{spellId:'minor-illusion',sourceClass:'wizard',targetNode:string,createdAtMinute:number,expiresAtMinute:number,rangeFeet:30,cubeFeet:5,kind:'image',pattern:'sister-memory'},objects?:Record<string,IWorldObject>,personalArc?:PersonalArcState,turnResolution?:ArcResolution&{action:string}}
const arcText=(g:Game,text:{ru:string,en:string})=>text[g.config.locale==='ru-RU'?'ru':'en']
const currentRole=(g:Game)=>g.graph.find(n=>n.id===g.node)?.role||g.node
const objectFor=(g:Session)=>g.objects?.[g.node]||g.objects?.[currentRole(g)]
function arcActions(g:Session):ArcAction[]{
 if(!g.personalArc||g.phase!=='explore'||g.pending||g.enemy||g.hero.hp<=0)return []
 return personalArcActions(g.personalArc,currentRole(g)).filter(a=>(!a.cost||g.hero.supplies>=a.cost.supplies)&&(!a.requires||g.pois.some(p=>p.kind==='rescue'&&p.state==='resolved'))&&!a.spell)
}
function canCastSisterPattern(g:Session){
 return Boolean(g.personalArc?.contract.motive==='sister-memory'&&g.personalArc.goal==='open'&&currentRole(g)==='observatory'&&g.phase==='explore'&&!g.enemy&&!g.pending&&g.hero.hp>0&&!g.flags.includes('antimagic')&&!g.flags.includes('emp_antimagic')&&!g.pilot?.sheet.active.rage&&classKnowsSpell(g,'wizard','minor-illusion')&&classSpellComponentsAvailable(g,'wizard','minor-illusion'))
}
function finishSession(g:Session,source?:Session):Session{
 ensureHeroPurse(g.hero)
 if(source?.pending&&!g.pending&&g.lastRoll&&!g.turnResolution){
  g.turnResolution={action:source.pending.kind,status:g.lastRoll.success?'success':'fail',delta_hp:g.hero.hp-source.hero.hp,delta_threat:g.clock-source.clock,delta_time_min:g.minutes-source.minutes,unlocked_clues:g.clues.filter(c=>!source.clues.includes(c)),consumed_resources:g.hero.supplies<source.hero.supplies?[{resource:'supplies',amount:source.hero.supplies-g.hero.supplies}]:[],xp_awarded:g.xp-source.xp,historyPenalty:0}
 }

 if(g.personalArc&&source?.pending?.kind==='align'&&!g.pending&&g.lastRoll){g.personalArc=noteArcEvent(g.personalArc,g.lastRoll.success?'align_succeeded':'align_failed')}
 if(g.personalArc&&g.phase==='epilogue'&&!g.flags.includes('personal-arc-epilogue')){
  const personal=arcText(g,personalArcEpilogue(g.personalArc,{victory:g.hero.hp>0,guardianSpared:g.flags.includes('mercy')||g.personalArc.completedActions.includes('arc:song-mercy')}))
  g.outcome=[g.outcome,personal].filter(Boolean).join(' · ');g.gm=personal;g.chronicle.push(personal);g.flags.push('personal-arc-epilogue')
 }
 return syncArtifactProperties(g)
}
function applyArc(g:Session,action:ArcAction,evidence:ArcEvidence){
 const result=resolvePersonalArc(g.personalArc!,action.id,evidence)
 g.personalArc=result.state
 for(const cost of result.resolution.consumed_resources){if(g.hero.supplies<cost.amount)throw new Error('Insufficient supplies');g.hero.supplies-=cost.amount}
 advance(g,result.resolution.delta_time_min,result.resolution.delta_threat)
 g.turnResolution={...result.resolution,action:action.id};g.gm=arcText(g,result.narration);g.chronicle.push(g.gm)
 for(const id of result.resolution.unlocked_clues){const c=g.personalArc.contract.clueChain.find(c=>c.id===id);if(c){const text=arcText(g,c.text);if(!g.clues.includes(text))g.clues.push(text)}}
}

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
 ensureHeroPurse(g.hero)
 initializeCulture(g)
 if(g.pilot?.sheet.classes.some(c=>c.classId==='wizard')&&!g.campaignRituals)g.campaignRituals={wizardBook:[],startingBookChoices:6}
 if(g.config.worldRoster&&!g.personalArc)g.personalArc=createPersonalArc(g.config)
 if(g.config.worldRoster&&g.pilot)ensureClassCombat(g)
 if(!g.config.classId)return g
 const tech=g.config.setting==='cyberpunk'
 g.objects={
  archive:createWorldObject({id:'lockbox',name:tech?t(g,'Контейнер курьера','Courier case'):t(g,'Ларец курьера','Courier strongbox'),material:'wood',size:'small',damageThreshold:3,locked:true,interactVerbs:['break','pick_lock','loot']}),
  observatory:createWorldObject({id:'counterweight',name:t(g,'Противовес','Counterweight'),material:'iron',size:'large',damageThreshold:10,interactVerbs:['push'],physicsTag:'conductive'})
 }
 return g
}
function exclusiveScene(g:Session){
 return g.bastionOpen||g.crossing?.kind==='jump'||g.crossing?.kind==='fall'||g.frontier?.chase?.status==='ongoing'
}
export function sessionView(g:Session){
 const v=pilotView(g),skillSheet=skillList(g,v.rules)
 const rituals=campaignRitualActions(g),items=campaignArtifactActions(g)
 if(g.campaignRituals?.casting||g.campaignArtifacts?.conflict)v.actions=g.campaignRituals?.casting?rituals:items
 else v.actions.push(...rituals,...items)
 const hour=Math.floor(g.minutes/60)%24,{light,source}=localLight(g)
 const lightIcon=source?'spark':light==='bright'?'sun':'moon'
 v.light=source==='lamp'?t(g,'Свет лампы','Lamplight'):source==='torch'?t(g,'Свет факела','Torchlight'):source==='magic'?t(g,'Магический свет','Magical light'):light==='bright'?t(g,'Дневной свет','Daylight'):light==='dim'?t(g,'Тусклый свет','Dim light'):t(g,'Ночная темнота','Night darkness')
 const obj=objectFor(g)
 if(obj&&g.phase==='explore'&&!g.pending&&!g.enemy&&!obj.looted){
  const add=(id:string,ru:string,en:string,detail:string,kind:Action['kind']='skill')=>v.actions.push({id:'object:'+id,label:t(g,ru,en),kind,detail})
  if(obj.id==='lockbox'){
   if(obj.locked){
    if(!g.personalArc?.attemptedActions.includes('arc:brother-lock'))add('pick_lock','Вскрыть замок','Pick the lock',obj.name+' · '+t(g,'Ловкость рук, СЛ 15','Sleight of Hand, DC 15'))
    if(g.personalArc?.contract.motive==='missing-brother'&&!g.personalArc.attemptedActions.includes('arc:brother-force'))add('force','Вскрыть контейнер силой','Force the container open',obj.name+' · '+t(g,'Сила (Атлетика), СЛ 15','Strength (Athletics), DC 15'))
    add('break','Разбить крышку','Smash the lid',obj.name+' · '+t(g,'КД ','AC ')+obj.ac+' · '+obj.hp+'/'+obj.maxHp+' HP','danger')
   }else add('loot','Забрать припасы','Collect supplies',obj.name,'item')
  }else add('push','Сдвинуть противовес','Move the counterweight',obj.name+' · '+t(g,'Сила (Атлетика), СЛ 15','Strength (Athletics), DC 15')+' · '+(g.config.gravityG??1)+' g')
 }
 if(canCastSisterPattern(g))v.actions.push({id:'cast:minor-illusion',label:t(g,'Воспроизвести узор сестры','Reproduce the sister’s pattern'),detail:t(g,'Малая иллюзия · действие · образ в пределах 30 фт · куб до 5 фт · 1 минута','Minor Illusion · action · image within 30 ft · up to a 5-foot cube · 1 minute'),kind:'skill'})
 for(const a of arcActions(g)){
  // Container checks already have their physical object controls.
  if(['arc:brother-lock','arc:brother-force'].includes(a.id))continue
  v.actions.push({id:a.id,label:arcText(g,a.label),detail:arcText(g,a.detail),kind:a.cost?'item':a.check?'skill':'social'})
 }
 if(g.personalArc){
  if(g.personalArc.historyPenalty){skillSheet.history.modifier-=g.personalArc.historyPenalty;skillSheet.history.passive=10+skillSheet.history.modifier}
  if(!levelHitPointsRequired(g)&&g.phase!=='epilogue'&&g.clock<6&&!g.flags.includes('front-escalated'))v.objective=g.personalArc.goal==='open'?g.personalArc.personal_goal+' · '+t(g,'Найдено личных улик: ','Personal clues found: ')+g.personalArc.clues.length:g.personalArc.personal_goal+' · '+t(g,g.personalArc.goalAchieved?'Личная цель достигнута. Продолжите историю мира.':'Личная развязка сохранена. Продолжите историю мира.',g.personalArc.goalAchieved?'Personal goal achieved. Continue the world’s story.':'Personal resolution recorded. Continue the world’s story.')
 }
 if(g.pending?.kind.startsWith('object:')||g.pending?.kind.startsWith('arc:'))v.actions=v.actions.filter(a=>['roll','reveal-roll','accept-roll','inspiration-reroll','inspiration-reroll:2'].includes(a.id))
 if(exclusiveScene(g))v.actions=legalActions(g)
 if(levelHitPointsRequired(g))v.actions=v.actions.filter(a=>a.id.startsWith('pilot:hp:'))
 const exposed={...v,...(g.campaignRituals?{campaignMagic:{presence:g.campaignRituals.presence,effects:g.campaignRituals.effects?.filter(e=>e.expiresAt>g.minutes),identified:g.campaignRituals.identified,readings:g.campaignRituals.readings,findings:g.campaignRituals.findings}}:{}),hour,lightIcon,skillSheet,society:societyView(g),...(g.personalArc?{personalArc:{hero_name:g.personalArc.hero_name,personal_goal:g.personalArc.personal_goal,goal:g.personalArc.goal,goalAchieved:g.personalArc.goalAchieved,clues:g.personalArc.clues.map(id=>g.personalArc!.contract.clueChain.find(c=>c.id===id)).filter(c=>c!==undefined).map(c=>({id:c.id,text:arcText(g,c.text)}))}}:{}),...(g.turnResolution?{turnResolution:structuredClone(g.turnResolution)}:{})}
 return g.config.worldRoster?projectWorldView(exposed,g.config.worldRoster) as typeof exposed:exposed
}
export function sessionAct(source:Session,id:string,text?:string,rng:RNG=secure):Session{
 source=initPilot(source);
 if(levelHitPointsRequired(source))return finishSession(advancePilot(source,id,text,rng),source)
 if(exclusiveScene(source)){
  if(id!=='say'&&!legalActions(source).some(a=>a.id===id))throw new Error('Resolve the current scene first')
  return finishSession(advancePilot(source,id,text,rng),source)
 }
 const ritual=campaignRitualAct(source,id,rng);if(ritual)return finishSession(ritual,source)
 const item=campaignArtifactAct(source,id,rng);if(item)return finishSession(item,source)
 if(source.campaignRituals?.casting||source.campaignArtifacts?.conflict)throw new Error('Resolve the current ritual or item conflict first')
 if(source.deflectWindow&&!id.startsWith('reaction:')&&id!=='say')throw new Error('Resolve the pending reaction first')
 if(id==='say'&&source.personalArc){const action=arcActions(source).find(a=>[a.id,arcText(source,a.label)].some(s=>s.toLocaleLowerCase()===(text||'').trim().toLocaleLowerCase()));if(action)id=action.id}
 if(id==='cast:minor-illusion'){
  if(!canCastSisterPattern(source))throw new Error('Minor Illusion unavailable: source, scene, or suppression')
  const g=structuredClone(source);g.version++;g.lastRoll=undefined;g.turnResolution=undefined
  const createdAtMinute=g.minutes;advance(g,0.1)
  g.illusion={spellId:'minor-illusion',sourceClass:'wizard',targetNode:g.node,createdAtMinute,expiresAtMinute:createdAtMinute+1,rangeFeet:30,cubeFeet:5,kind:'image',pattern:'sister-memory'}
  const action=personalArcActions(g.personalArc!).find(a=>a.id==='arc:sister-pattern');if(!action)throw new Error('Sister pattern unavailable')
  applyArc(g,action,{spellCast:'minor-illusion'});g.turnResolution!.delta_time_min=0.1
  return finishSession(g,source)
 }
 if(id.startsWith('arc:')||source.pending?.kind.startsWith('arc:')){
  const available=sessionView(source);if(!available.actions.some(a=>a.id===id))throw new Error('Unavailable personal arc action')
  const g=structuredClone(source);g.version++;g.turnResolution=undefined
  if(id.startsWith('arc:')){
   const action=arcActions(source).find(a=>a.id===id);if(!action)throw new Error('Unknown personal arc action')
   g.lastRoll=undefined
   if(action.check){const key=action.check.skill.replace(/[A-Z]/g,c=>'_'+c.toLowerCase()) as SkillId,face=rng(1,20);if(!Number.isInteger(face)||face<1||face>20)throw new Error('Invalid arc RNG')
    g.pending={kind:action.id,label:arcText(g,action.label),dc:action.check.dc,bonus:available.skillSheet[key].modifier,face,rawFaces:[face],damage:0,criticalDamage:0,advantage:0};g.gm=t(g,'Бросьте d20, чтобы раскрыть результат личного действия.','Roll a d20 to reveal the personal action’s result.');return g}
   applyArc(g,action,{...(action.cost?{paidSupplies:action.cost.supplies}:{}),...(action.requires?{refugeesRescued:true}:{}),...(action.spell?{spellCast:action.spell}:{})});return finishSession(g,source)
  }
  const pending=g.pending!,action=personalArcActions(g.personalArc!).find(a=>a.id===pending.kind);if(!action)throw new Error('Pending arc action unavailable')
  if(id==='inspiration-reroll'){const face=rng(1,20);if(!Number.isInteger(face)||face<1||face>20)throw new Error('Invalid arc RNG');pending.face=face;pending.rawFaces=[face];g.hero.inspiration=false}
  const total=pending.face+pending.bonus,success=total>=pending.dc
  g.lastRoll={label:pending.label,face:pending.face,rawFaces:pending.rawFaces,dc:pending.dc,bonus:pending.bonus,total,success}
  if(id==='reveal-roll'){pending.revealed=true;g.gm=t(g,'Оставить результат или потратить Вдохновение на переброс?','Keep the result or spend Inspiration to reroll?');return g}
  if(!['roll','accept-roll','inspiration-reroll'].includes(id))throw new Error('Unexpected personal arc roll action')
  g.pending=undefined;applyArc(g,action,{success,total});return finishSession(g,source)
 }
 if(!id.startsWith('object:')&&!source.pending?.kind.startsWith('object:')){
  const clean=structuredClone(source);clean.turnResolution=undefined
  return finishSession(advancePilot(clean,id,text,rng),source)
 }
 const available=sessionView(source)
 if(!available.actions.some(a=>a.id===id))throw new Error('Unavailable object action')
 const g=structuredClone(source),obj=objectFor(g)
 if(!obj||g.phase!=='explore'||g.enemy)throw new Error('Object outside active scene')
 g.version++
 g.lastRoll=undefined
 g.turnResolution=undefined
 const say=(ru:string,en:string)=>{g.gm=t(g,ru,en);g.chronicle.push(g.gm)}
 if(id==='object:pick_lock'||id==='object:force'||id==='object:break'||id==='object:push'){
  const lock=id==='object:pick_lock',force=id==='object:force',push=id==='object:push',check=lock||force||push
  const bonus=lock?available.skillSheet.sleight_of_hand.modifier:force||push?available.skillSheet.athletics.modifier:modifier(g.hero.stats.str)-g.hero.exhaustion*2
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
  const p=g.pending!,lock=p.kind==='object:pick_lock',force=p.kind==='object:force',total=p.face+p.bonus
  if(p.kind==='object:push'){
   const physics=createWorldPhysicsProfile({gravityG:g.config.gravityG??1,magicTechMode:g.config.setting==='cyberpunk'?'cyberware':'high_magic'})
   const success=total>=p.dc
   g.pending=undefined
   g.lastRoll={label:p.label,face:p.face,rawFaces:p.rawFaces,dc:p.dc,bonus:p.bonus,total,success}
   elapseWorldMinutes(g,physics.gravityG>1?10:2)
   if(success){
    const distance=interactWorldObject(obj,{verb:'push',distanceFeet:5},physics).distanceFeet
    obj.looted=true
    if(g.personalArc)g.personalArc=noteArcEvent(g.personalArc,'counterweight_moved')
    say(`Противовес сдвинулся на ${distance} футов.`,`The weight shifts ${distance} feet.`)
   }else say('Противовес не поддался. Попробуй другой подход.','The counterweight holds. Try another approach.')
   return g
  }
  const hit=lock||force?total>=p.dc:p.face===20||(p.face!==1&&total>=p.dc)
  const result=lock||force?interactWorldObject(obj,{verb:'pick_lock',checkTotal:total,dc:p.dc}):interactWorldObject(obj,{verb:'break',damage:hit?Math.max(0,p.damage+(p.face===20?p.criticalDamage:0)+modifier(g.hero.stats.str)):0,damageType:'bludgeoning'})
  Object.assign(obj,result.object)
  if(obj.hp===0)obj.locked=false
  g.pending=undefined
  g.lastRoll={label:p.label,face:p.face,rawFaces:p.rawFaces,dc:p.dc,bonus:p.bonus,total,success:result.success}
  if(g.personalArc&&(!obj.locked||lock||force)){g.personalArc=noteArcEvent(g.personalArc,!obj.locked?'lock_opened':lock?'lockpick_failed':'force_failed')}
  const failedCheck=(lock||force)&&!result.success
  if(force||!lock)noteRestExertion(g,failedCheck?10:lock||force?5:1)
  advance(g,failedCheck?10:lock||force?5:1,failedCheck?1:0)
  g.turnResolution={action:p.kind,status:result.success?'success':'fail',delta_hp:0,delta_time_min:failedCheck?10:lock||force?5:1,delta_threat:failedCheck?1:0,unlocked_clues:!obj.locked&&g.personalArc?.contract.motive==='missing-brother'?['transfer-log']:[],consumed_resources:[],xp_awarded:0,historyPenalty:0}
  if(!obj.locked)say('Крышка поддалась. Внутри лежат дорожные припасы и кошель.','The lid gives way. A purse and trail supplies lie inside.')
  else if(!hit)say('Замок держит. Попробуй другой способ, пока есть время.','The lock holds. Try another approach while you still have time.')
  else if(!result.damage)say('Крышка выдержала удар. Нужно нанести не менее 3 урона.','The lid shrugs off the blow. Deal at least 3 damage in one hit.')
  else say(`Крышка треснула. Прочность — ${obj.hp} из ${obj.maxHp}.`,`The lid cracks. Durability is ${obj.hp} of ${obj.maxHp}.`)
 }else if(id==='object:loot'){
  const result=interactWorldObject(obj,{verb:'loot'})
  if(!result.success)throw new Error('Locked or empty')
  Object.assign(obj,result.object)
  g.hero.supplies++;creditHeroCoins(g.hero,{cp:0,sp:0,ep:0,gp:5,pp:0});elapseWorldMinutes(g,1)
  say('В сумке теперь на один припас и пять монет больше.','You pocket one supply and five coins.')
 }else throw new Error('Unexpected action')
 return g
}

