import {moonbeamTick,moonbeamHeroMove,moonbeamEnemyMove,shiftMoonbeamFrame} from './solo-moonbeam.ts';
import {entangleEscape,entangleMovementAllowed,shiftEntangleFrame} from './solo-entangle.ts';
import {canLightLamp,placeLamp,takeSpentLamp} from './campaign-environment.ts'
import {bastionView} from './campaign-bastion.ts'
import {crossingActions,crossingView,offerHarborCrossing,jumpRoute,liquidLanding,type Crossing} from './campaign-crossing.ts'
import {createCampaignFrontier,campaignFrontierActions,actCampaignFrontier,completeFrontierLongRest,type CampaignFrontierState} from './campaign-frontier.ts'
import {startCampaignLongRest,creditLongRestMinutes,grantRestShortBenefits,interruptCampaignLongRest,noteRestExertion,recoverRestFeatures,longRestView,type CampaignLongRest} from './campaign-rest.ts'
import {timedRestMinutes} from './rest-declaration.ts'
import {validateEncounterOpening,type InitiativeCircumstance} from './encounter-opening.ts';
import {ensureHeroPurse,spendHeroCopper,creditHeroCoins,heroGold,purseView,type Purse2024,type PurseMigration} from './economy-purse.ts'
import {attackContext,canDodge,canHideHere,localLight,visualCheck,type CampaignEnvironment} from './campaign-environment.ts'
import {actJourney,journeyCheckAdvantage,journeyActions,journeyCanRecoverExhaustion,journeyTravelMinutes,settleJourneyTime,type CampaignJourneyState} from './campaign-journey.ts'
import {campaignMarketCount,campaignMarketConsume,campaignMarketInventoryView,campaignMarketEquipmentActions} from './campaign-market.ts'
import {campaignRitualConcentration,clearCampaignRitualConcentration} from './campaign-rituals.ts'
import {trapSeverityForLevel,triggerTrap} from './world-physics.ts'
import {bladeTrap,noticeBladeTrap,bladeTrapActions,bladeCacheDetail,beginBladeTrapAction,resolveBladeTrap} from './solo-traps.ts'
import {appendPurposeDie,recordEffectRoll} from './roll-purpose.ts'
import {combatSupport,recoverSupport,supportStrike,supportTurn,type SupportProfile} from './solo-support.ts'
import {hydrateSoloGrid,soloGridView,shiftSoloScenery,soloRouteAllowed} from './solo-grid.ts'
import {gridDistanceFt,euclideanDistanceFt,evaluateCover,coverBonus} from '../packages/rules-engine/tactical-grid.ts'
import {actor,adversary,encounterIdentity,distraction,targetSaveBonus,type Adversary,type CreatureIdentity} from './encounter-actors.ts'
import {shieldPayments,shieldPaymentId,castSoloShield} from './solo-shield.ts'
import {characterEquipment,CHARACTER_WEAPONS} from './character-equipment.ts'
import {classDefinition,spendClassResource,type ClassCharacter} from './classes.ts'
import {classCombatActions,queueClassCombatAction,resolveClassCombatPending,finishClassMainAction,classMainActionAvailable,classWeaponAttackBegan,classWeaponHitBonus,classHuntersMarkHitDamage,classHuntersMarkDamageProtected,openClassEnsnaringWindow,soloRestrained,classEnsnaringEnemyStart,openClassSmiteWindow,isClassCombat,classTurnDefense,canUseMartialArts,consumeClassAttackAdvantage,classMovementLocked,classHexHitDamage,classTargetDropped,classSneakAttackDamage,canDeflectAttack,classDeflectAttack,classAttackAdvantages,classHasConcentration,loseClassConcentration,type ClassActionHost} from './class-actions.ts'
import {affirmativeIntentText,hasIntentNegation} from './intent-language.ts'
import { spawnEncounterV10, avgDice, dprToDiceV10, type DiceSpec, type Difficulty as DirectorDifficulty } from '../engine/encounter_director_v10.ts';
import { combatSheetV10 } from './encounter-sheet.ts';
import { roleState, supportSlots, slotCount, slotAvailable, spendSlot, rageUses } from './rules-roles.ts';
import type { RoleState } from './rules-roles.ts';
import { cryptoRng, rollDiceNotation } from '../packages/rules-engine/dice.ts';
import { rollHealingSpell } from '../packages/rules-engine/spells.ts';
import { applyDamage } from '../packages/rules-engine/damage.ts';
import {validSetting} from './contract.ts'
import type { Config, View, Action, WorldSeed } from './contract.ts';
import { CLASSES, SHARDS, NODES, ITEMS, t, local } from './rules-content.ts';
import type { Text } from './rules-content.ts';
import {validateWorldGraph} from './world-graph.ts';
export type RNG = (min:number,max:number)=>number;
const secure:RNG = cryptoRng;
const statKeys=['str','dex','con','int','wis','cha'] as const;
export { modifier, proficiency, testBonus } from '../packages/rules-engine/index.ts';
import { modifier, proficiency, testBonus, resolveAttack, deathSave, rollD20, savingThrowBonus, resolveFinalDamage2024, initiative, passivePerception, spellSaveDC, soloWard, resolveWeaponMastery, WEAPON_MASTERIES, longRest, shortRestHealing, conditionEffects, attackAdvantage, skillBonus } from '../packages/rules-engine/index.ts';
import type { Condition, Ability, Skill, WeaponMastery } from '../packages/rules-engine/index.ts';
export const abilityBudget = (shards:string[],tier=1)=>{
 if(!shards.length||shards.length>3||shards.some(s=>!Object.hasOwn(SHARDS,s)))throw new Error('Invalid effect recipe');
 const power=shards.reduce((n,s)=>n+SHARDS[s as keyof typeof SHARDS].cost,0);
 if(power>10*tier)throw new Error('Effect recipe exceeds tier power budget');
 return power;
};
export type HeroModifiers={sourceId:string,weaponMastery?:WeaponMastery,hpBonus?:number,acBonus?:number,attackBonus?:number,damageBonus?:number,saveBonus?:number,hitDie?:6|8|10|12,extraAttacks?:number,uncommonCount?:number,rareCount?:number,wandItems?:number,auraItems?:number};
// Keep old saves playable. New area and on-hit saves carry explicit ownership.
function playerCanReroll(g:Game,p:Pending){
 if(p.roller)return p.roller==='hero';
 if(p.kind==='class:moonbeam')return g.classCombat?.moonbeamPending?.saves[0]?.target==='self';
 return !['class:entangle','class:ensnaring-strike','support:sacred'].includes(p.kind)&&g.classCombat?.pending?.kind!=='save';
}
type Pending={roller?:'hero'|'other',purpose?:import('./contract.ts').RollPurpose,supportFormula?:{count:number;sides:number},spellRayIndex?:number,weaponSequence?:{count:number;sides:number;remaining:number;repeatAdv:number;follow?:'nick'|'cleave';cleaveTarget?:'main'|'minion'},revealed?:boolean,rawFaces?:number[],kind:string,label:string,dc:number,bonus:number,face:number,damage:number,criticalDamage:number,bonusAction?:boolean,secondAttack?:{advantage?:number,reserveFace?:number,face:number,rawFaces?:number[],damage:number,criticalDamage:number},followUp?:{kind:'nick'|'cleave',target:'main'|'minion',face:number,rawFaces:number[],damage:number,criticalDamage:number},advantage:number};
type Enemy=import('./solo-grid.ts').SoloBoard & {creatureType?:CreatureIdentity["creatureType"],source?:string,actor?:Adversary,damageDice?:DiceSpec,legendaryDice?:DiceSpec,dexMod?:number,hasLairActionInit20?:boolean,name:Text,hp:number,maxHp:number,ac:number,bonus:number,damage:number,phase:number,round:number,zone:number,intent:string,stunned:number,mark:number,resistance:number,legendary:number,partialControl:number,difficulty:'low'|'moderate'|'high'|'boss',saveDC:number,cr:number,arena:boolean,phaseGateRound?:number,controlPenalty:number,sapped?:boolean,slowed?:number,prone?:boolean,totalDPR:number,legendaryDamage:number,minion?:{creatureType?:CreatureIdentity["creatureType"],source?:string,actor?:Adversary,damageDice?:DiceSpec,name:Text,hp:number,maxHp:number,ac:number,bonus:number,damage:number,stunned:number,sapped?:boolean,slowed?:number,prone?:boolean,adjacentToMain?:boolean}};
type POI={bladeTrap?:import('./world-physics.ts').WorldTrap,id:string,node:string,title:Text,hint:Text,passiveDC:number,activeDC:number,state:'hidden'|'noticed'|'resolved',kind:'clue'|'loot'|'hazard'|'rescue'};
type NPC={id:string,node:string,name:Text,goal:Text,secret:Text,attitude:number,intelligence:number,voice:string,willing:string[],hesitant:string[],unwilling:string[],blockedUntil:number,talked:boolean,helped:boolean};
type MapNode={terrain?:import('../packages/rules-engine/tactical-grid.ts').EncounterTerrain,lighting?:'bright'|'dim'|'darkness',id:string,name:Text,desc:Text,links:string[],secret:Text,poi:Text,role:string};
import {resolveHideAction2024} from '../engine/world_physics_environment_v14.ts'
import {type Society, deed, enterMarket, haggle, influence, marketActions, supportAtBoss, restPolicy, tradeAction, societyView} from './society.ts'
type AttackContinuation={readyChecked?:boolean,after:'main'|'legendary'|'hero-boundary'|'minion'|'opportunity',guard:boolean,controlled:boolean}
type DeflectWindow=AttackContinuation & {
 deferred?:{dice:DiceSpec;weakened:boolean}, shieldResolved?:boolean,
 stage:'reduce'|'redirect', amount:number, type:'physical'|'radiant', name:string, ranged:boolean, attack?:{face:number;bonus:number;ac:number}
}
export type Game={
 longRest?:CampaignLongRest,
 readyDeclaration?:boolean,soloReadied?:{trigger:'main'|'minion';target:'main'|'minion';round:number},soloReadyWindow?:{continuation:AttackContinuation;target:'main'|'minion'},soloReadyContinuation?:AttackContinuation,
 encounterOpening?:Partial<Record<'hero'|'enemy',InitiativeCircumstance>>,
 journey?:CampaignJourneyState,crossing?:Crossing,bastionOpen?:boolean,frontier?:CampaignFrontierState,
 environment?:CampaignEnvironment,
 campaignArtifacts?:import('./campaign-artifacts.ts').CampaignArtifactState,
 /** Committed attack dice wait here while the player decides on one hit. */
 smiteAttackContinuation?:{pending:Pending;nextAttack:number;readied?:AttackContinuation;target:"main"|"minion";combatId:number;round:number;retarget?:{index:number;target:'main'|'minion';dc:number;advantage:number}},
 deflectWindow?:DeflectWindow,
 shieldWindow?:DeflectWindow,shieldActive?:boolean,shieldExpiresAtMinute?:number,
 society?:Society,supportAllies?:SupportProfile[],hideSearchDC?:number,alignFailures?:number,
 /** End timestamp is explicit; lastLongRest remains the legacy start timestamp. */
 lastLongRestEndedAt?:number,shortRestDiceAvailable?:boolean,stable?:boolean,recoveryDueAtMinute?:number,
 conditionDurations?:{condition:string,expiresAtMinute:number}[],
 classCombat?:import('./class-actions.ts').ClassCombatState,
 config:Config,masteryState:{nickUsed:boolean,cleaveUsed:boolean,vexTarget:'main'|'minion'|null,vexExpiry:number},modifiers:Record<string,HeroModifiers>,tempHP:number,potionsUsed:number,combatTarget:'main'|'minion',lastBattle?:{hp:number,maxHp:number,level:number,rounds:number},role:RoleState,encountersSinceLongRest:number,combatCalibration:number,version:number,phase:View['phase'],chapter:string,node:string,graph:MapNode[],pois:POI[],npcs:NPC[],secrets:{text:Text,revealed:boolean}[],xp:number,milestones:string[],fronts:{id:string,title:Text,clock:number,max:number,resolved:boolean}[],frontWins:number,movementUsed:boolean,reactionUsed:boolean,ready:boolean,initiative:{hero:number,enemy:number},minutes:number,clock:number,lastLongRest:number,shortRests:number,
 hero:{expertiseSkills?:Skill[],skillProficiencies?:Skill[],jackOfAllTrades?:boolean,level:number,hp:number,maxHp:number,ac:number,resource:number,maxResource:number,stats:Record<string,number>,exhaustion:number,inspiration:boolean,gold:number,purse?:Purse2024,purseMigration?:PurseMigration,supplies:number,conditions:string[],hitDice:number},
 visited:string[],searched:string[],clues:string[],flags:string[],inventory:Record<string,number>,equipped:string[],reputation:number,socialBlockedUntil:number,
 enemy?:Enemy,pending?:Pending,lastRoll?:View['lastRoll'],death:{success:number,failure:number},buffs:{shield:number,resistance:number,summon:number,mark:number,light:boolean},bonusUsed:boolean,
 chronicle:string[],gm:string,outcome?:string,profile:{combat:number,social:number,exploration:number,tactics:number}
};
const cls=(g:Game)=>CLASSES[g.config.archetype.toLowerCase() as keyof typeof CLASSES];
const L=(g:Game,s:Text)=>local(s,g.config.locale).replaceAll('{boss}',local(g.config.seed?.boss.name||t('Астерион','Asterion'),g.config.locale)).replaceAll('{npc}',local(g.config.seed?.npc.name||t('Илара','Ilara'),g.config.locale));
const narrate=(g:Game,ru:string,en:string)=>{g.gm=L(g,t(ru,en));g.chronicle.push(g.gm);};
const node=(g:Game)=>g.graph.find(n=>n.id===g.node)!;
const scope=(g:Game)=>g.config.scope||'campaign';
const named=(g:Game,ru:string,en:string)=>L(g,t(ru,en));
const has=(g:Game,flag:string)=>g.flags.includes(flag);
const flag=(g:Game,f:string)=>{if(!has(g,f))g.flags.push(f);};
const bounded=(rng:RNG,min:number,max:number)=>{const n=rng(min,max);if(!Number.isInteger(n)||n<min||n>max)throw new Error('RNG outside declared range');return n;};
const dice=(rng:RNG,n:number,sides:number)=>Array.from({length:n},()=>bounded(rng,1,sides)).reduce((a,b)=>a+b,0);
const d20=(rng:RNG,adv=0)=>rollD20(rng,adv>0,adv<0);
function rolledFaces(rng:RNG,adv=0){const rawFaces=[bounded(rng,1,20)];if(adv)rawFaces.push(bounded(rng,1,20));return {rawFaces,face:adv>0?Math.max(...rawFaces):adv<0?Math.min(...rawFaces):rawFaces[0]};}
const bonus=(g:Game,key:string)=>testBonus(g.hero.stats[key],g.hero.level,true,g.hero.exhaustion);
const trainedSkills=(g:Game):Skill[]=>g.hero.skillProficiencies??({VANGUARD:['athletics','intimidation','perception'],STRIKER:['athletics','acrobatics'],MARKSMAN:['perception','survival','stealth'],CASTER:['arcana','investigation'],SUPPORT:['insight','medicine','persuasion'],SPECIALIST:['stealth','investigation','sleightOfHand']} as Record<Config['archetype'],Skill[]>)[g.config.archetype];
const checkBonus=(g:Game,skill:Skill)=>skillBonus(g.hero.stats as Record<Ability,number>,skill,g.hero.level,trainedSkills(g).includes(skill)?g.hero.expertiseSkills?.includes(skill)?'expertise':'proficient':'none',g.hero.exhaustion)+(!trainedSkills(g).includes(skill)&&g.hero.jackOfAllTrades?Math.floor(proficiency(g.hero.level)/2):0);
const heal=(g:Game,n:number)=>{g.hero.hp=Math.min(g.hero.maxHp,g.hero.hp+Math.max(0,n));if(g.hero.hp>0){g.stable=false;g.recoveryDueAtMinute=undefined;g.hero.conditions=g.hero.conditions.filter(c=>c!=='Unconscious');g.death={success:0,failure:0};}};
function applyPressure(g:Game,prior:number){
 if(prior<2&&g.clock>=2)g.chronicle.push(named(g,'Патрули усилили досмотр. Покупки подорожали на 15%.','Patrols have tightened checks. Purchases now cost 15% more.'))
 if(prior<4&&g.clock>=4&&!has(g,'route-closed')){
  // Only close a redundant connection. Neither a personal clue nor the exit can become unreachable.
  const byId=new Map(g.graph.map(n=>[n.id,n]))
  outer:for(const first of g.graph.filter(n=>n.role==='branch'))for(const id of first.links){
   const second=byId.get(id)
   if(!second?.links.includes(first.id)||id==='spire')continue
   const seen=new Set([first.id])
   for(const key of seen)for(const link of byId.get(key)?.links??[]){
    if((key===first.id&&link===id)||link==='spire')continue
    seen.add(link)
   }
   if(!seen.has(id))continue
   first.links=first.links.filter(l=>l!==id)
   second.links=second.links.filter(l=>l!==first.id)
   flag(g,'route-closed')
   g.chronicle.push(named(g,'Патруль перекрыл обход. ','A patrol has closed the detour. ')+L(g,first.name)+' ↔ '+L(g,second.name))
   break outer
  }
 }
 if(g.clock>=6&&!has(g,'front-escalated')){
  flag(g,'front-escalated')
  g.chronicle.push(named(g,'Начался штурм. Путь к финальной схватке открыт.','The assault has begun. The final confrontation is now accessible.'))
 }
}
function expireConditions(g:Game){const live=new Set((g.conditionDurations??[]).filter(e=>e.expiresAtMinute>g.minutes).map(e=>e.condition));const expired=new Set((g.conditionDurations??[]).filter(e=>e.expiresAtMinute<=g.minutes&&!live.has(e.condition)).map(e=>e.condition));g.hero.conditions=g.hero.conditions.filter(c=>!expired.has(c));if(g.conditionDurations)g.conditionDurations=g.conditionDurations.filter(e=>e.expiresAtMinute>g.minutes);}
function strictRestAllowed(g:Game){const ended=g.lastLongRestEndedAt??(g.lastLongRest<0?null:g.lastLongRest+480);return !g.longRest&&g.hero.hp>0&&(ended===null||g.minutes-ended>=960);}
function completeCampaignLongRest(g:Game,rest:CampaignLongRest,exhaustionBefore:number,canRecover:boolean){
  const rested=longRest({hp:g.hero.hp,maxHp:g.hero.maxHp,hitDice:g.hero.hitDice,level:g.hero.level,exhaustion:exhaustionBefore,lastLongRestEndedAt:g.lastLongRestEndedAt??(g.lastLongRest<0?null:g.lastLongRest+480)},rest.startedAtMinute);
  g.lastLongRest=rest.startedAtMinute;g.lastLongRestEndedAt=g.minutes;completeFrontierLongRest(g,`long:${g.lastLongRest}:${g.minutes}`);g.shortRestDiceAvailable=false;
  recoverSupport(g,true);heal(g,rested.hp-g.hero.hp);g.hero.hitDice=rested.hitDice;if(canRecover&&journeyCanRecoverExhaustion(g))g.hero.exhaustion=Math.min(6,rested.exhaustion+(g.hero.exhaustion-exhaustionBefore));g.tempHP=0;g.role=roleState(g.hero.level);loseClassConcentration(g);clearCampaignRitualConcentration(g);g.buffs.summon=0;g.encountersSinceLongRest=0;g.shortRests=0;g.phase='camp';flag(g,'rested');recoverRestFeatures(g,'long');g.longRest=undefined;
  narrate(g,'Долгий отдых завершён. Учтён дополнительный час за каждое прерывание; следующий отдых — через 16 часов.','Long Rest completed, including an additional hour for each interruption. The next rest may start in 16 hours.');
}
export const advance=(g:Game,n:number,threat=0,rng:RNG=secure)=>{if(g.config.strictDnd2024){const from=g.minutes;g.minutes+=n;settleJourneyTime(g,from,g.minutes,rng);recoverSupport(g);g.clock=Math.min(6,g.clock+threat);for(const f of g.fronts)if(!f.resolved)f.clock=Math.min(f.max,f.clock+threat);if(g.role.concentrationRounds){g.role.concentrationRounds=Math.max(0,g.role.concentrationRounds-Math.floor(n*10));if(!g.role.concentrationRounds)g.role.concentration=null;}expireConditions(g);return;}const previous=g.clock;const before=Math.floor(g.minutes/120);g.minutes+=n;recoverSupport(g);const elapsed=threat>0?0:Math.floor(g.minutes/120)-before;g.clock=Math.min(6,g.clock+threat+(scope(g)==='oneshot'?Math.floor(elapsed/2):elapsed));for(const f of g.fronts)if(!f.resolved)f.clock=Math.min(f.max,f.clock+threat+elapsed);applyPressure(g,previous);for(const f of g.fronts)if(f.clock>=f.max&&!has(g,'collapsed:'+f.id)){flag(g,'collapsed:'+f.id);if(f.id==='refugees')g.reputation=Math.max(-100,g.reputation-15);g.chronicle.push(L(g,t('Фронт достигает предела: ','A front reaches its limit: '))+L(g,f.title));}};
export function milestone(g:Game,id:string,xp:number){if(g.milestones.includes(id))return;g.milestones.push(id);g.xp+=xp;const thresholds=scope(g)==='oneshot'?[0,40,100,180,280]:[0,100,250,450,700];levelTo(g,Math.min(5,1+thresholds.slice(1).filter(n=>g.xp>=n).length));g.chapter=L(g,t(scope(g)==='sandbox'?'Открытые пути':scope(g)==='oneshot'?'Последний шанс':'Развивающаяся история',scope(g)==='sandbox'?'Open horizons':scope(g)==='oneshot'?'One last chance':'An unfolding story'))+' · '+g.milestones.length;}
function finalAvailable(g:Game){return g.clock>=6||has(g,'front-escalated')||scope(g)==='sandbox'||(scope(g)==='oneshot'?g.clues.length>0:g.milestones.length>=3);}

function levelTo(g:Game,n:number){while(g.hero.level<n){const prior=g.hero.level;g.hero.level++;if(g.hero.level===4||g.hero.level===8)g.hero.stats[cls(g).key]=Math.min(20,g.hero.stats[cls(g).key]+2);const gain=g.config.strictDnd2024&&'pilot' in g&&g.pilot&&g.config.classId?0:Math.floor(hitDieFor(g)/2)+1+modifier(g.hero.stats.con);g.hero.maxHp+=gain;g.hero.hp+=gain;g.hero.maxResource=3+g.hero.level;g.hero.resource=Math.min(g.hero.maxResource,g.hero.resource+2);g.hero.hitDice++;if(g.config.archetype==='SUPPORT'){const old=supportSlots(prior),next=supportSlots(g.hero.level);g.role.slots=next.map((n,i)=>g.role.slots[i]+n-old[i]);g.hero.maxResource=next.reduce((a,b)=>a+b,0);g.hero.resource=slotCount(g.role);}if(g.config.archetype==='VANGUARD'){g.hero.resource=Math.min(rageUses(g.hero.level),g.hero.resource+rageUses(g.hero.level)-rageUses(prior));g.hero.maxResource=rageUses(g.hero.level);}if(g.hero.level===4)g.role.secondWind++;}}
export function createGame(config:Config,rng:RNG=secure):Game{
 if(!['VANGUARD','STRIKER','MARKSMAN','CASTER','SUPPORT','SPECIALIST'].includes(config.archetype)||!['ru-RU','en-US'].includes(config.locale)||!validSetting(config.setting))throw new Error('Invalid campaign configuration');
 if(!config.heroName?.trim()||config.heroName.length>60||config.worldPrompt.length>2000||config.lines.length>1000||config.veils.length>1000)throw new Error('Invalid character or world description');
 const c=CLASSES[config.archetype.toLowerCase() as keyof typeof CLASSES];abilityBudget([...c.shards]);
 const stats=Object.fromEntries(statKeys.map((k,i)=>[k,c.stats[i]]));const hp=c.die+modifier(stats.con);
 const plannedGraph=config.seed?.graph?validateWorldGraph(config.seed.graph):null;
 const g:Game={masteryState:{nickUsed:false,cleaveUsed:false,vexTarget:null,vexExpiry:0},modifiers:{},tempHP:0,potionsUsed:0,combatTarget:'main',role:roleState(),encountersSinceLongRest:0,combatCalibration:0,config:{...config,heroName:config.heroName.trim()},version:1,phase:'explore',chapter:local(t('Начало пути','The journey begins'),config.locale),node:plannedGraph?.start||'harbor',graph:plannedGraph?.nodes||NODES.map(n=>({...structuredClone(n),links:[...n.links],role:n.id})),pois:[],npcs:[],secrets:[],xp:0,milestones:[],fronts:[{id:'tide',title:t('Чёрный прилив','Black tide'),clock:0,max:6,resolved:false},{id:'refugees',title:t('Исход беженцев','Refugee exodus'),clock:0,max:8,resolved:false}],frontWins:0,movementUsed:false,reactionUsed:false,ready:false,initiative:{hero:0,enemy:0},minutes:480,clock:0,lastLongRest:-10000,shortRests:0,hero:{level:1,hp,maxHp:hp,ac:c.ac,resource:4,maxResource:4,stats,exhaustion:0,inspiration:true,gold:25,purse:{cp:0,sp:0,ep:0,gp:25,pp:0},supplies:5,conditions:[],hitDice:1},visited:['harbor'],searched:[],clues:[],flags:[],inventory:{potion:2,starterWeapon:1,starterArmor:1},equipped:['starterWeapon','starterArmor'],reputation:0,socialBlockedUntil:0,death:{success:0,failure:0},buffs:{shield:0,resistance:0,summon:0,mark:0,light:false},bonusUsed:false,chronicle:[],gm:'',profile:{combat:0,social:0,exploration:0,tactics:0}};
 if(config.archetype==='SUPPORT'){g.hero.resource=2;g.hero.maxResource=2;}if(config.archetype==='VANGUARD'){g.hero.resource=2;g.hero.maxResource=2;}
 ensureHeroPurse(g.hero);refreshWard(g);initializeWorld(g);if(config.seed)applySeedInPlace(g,config.seed);noticePOIs(g);
 offerHarborCrossing(g);
 g.frontier=createCampaignFrontier(g);
 // A Bastion is a DM campaign offer. No automatic construction or retrofit to legacy saves.
 if(g.config.strictDnd2024&&g.config.scope!=='oneshot'){
  const capabilities:string[]=[];
  if(['wizard','warlock','sorcerer'].includes(config.classId??''))capabilities.push('arcane_or_tool_focus');
  if(['cleric','paladin','druid','ranger'].includes(config.classId??''))capabilities.push('holy_or_druidic_focus');
  g.journey={pace:'Normal',accountedMinute:g.minutes,bastionOffer:{enabled:true,homeNode:g.node,
   id:L(g,t('Бастион · ','Bastion · '))+g.config.heroName,facilities:[],capabilities}};
 }
 narrate(g,node(g).desc.ru,node(g).desc.en);return g;
}
function equippedWeapon(g:Game){
 if(!isClassCombat(g))return
 const key=g.pilot!.sheet.equipment?.weapon
 return key?CHARACTER_WEAPONS[key]:undefined
}
function weaponAbility(g:Game):Ability{
 if(g.config.strictDnd2024&&isClassCombat(g)){
  const weapon=equippedWeapon(g);
  return (weapon?.finesse||canUseMartialArts(g))&&g.hero.stats.dex>=g.hero.stats.str?'dex':weapon?.finesse?'str':weapon?.ability??'str'
 }
 if(!isClassCombat(g))return cls(g).key as Ability
 const c=g.config.classId
 return c==='barbarian'||c==='paladin'||c==='fighter'||c==='cleric'?'str':'dex'
}
function trainedSave(g:Game,key:Ability){
 if(g.config.classId)return classDefinition(g.config.classId).savingThrows.includes(key)
 return (key==='con'?['VANGUARD','STRIKER']:['STRIKER','MARKSMAN','SPECIALIST']).includes(g.config.archetype)
}
function meleeWeapon(g:Game){
 if(g.config.strictDnd2024&&isClassCombat(g))return !equippedWeapon(g)?.ranged
 return isClassCombat(g)?['barbarian','paladin','fighter','monk','cleric'].includes(g.config.classId!):['VANGUARD','STRIKER'].includes(g.config.archetype)
}
function mainWeapon(g:Game):[number,number]{
 if(g.config.strictDnd2024&&isClassCombat(g)){
  const weapon=equippedWeapon(g),twoHands=characterEquipment(g.pilot!.sheet).hands===2
  const base=weapon?(twoHands?weapon.versatileSides??weapon.sides:weapon.sides):1
  const die=canUseMartialArts(g)?Math.max(g.pilot!.sheet.mechanics.martialArtsDie,base):base
  return [weapon?.count??1,die]
 }
 if(isClassCombat(g)){
  const c=g.config.classId
  if(c==='monk')return [1,g.pilot!.sheet.mechanics.martialArtsDie]
  if(c==='fighter')return [2,6]
  if(c==='barbarian')return [1,12]
  if(c==='ranger'||c==='paladin')return [1,8]
  return [1,6]
 }
 const weaponDice:Record<Config['archetype'],[number,number]>={VANGUARD:[1,8],STRIKER:[2,6],MARKSMAN:[1,8],CASTER:[g.hero.level>=5?2:1,10],SUPPORT:[1,6],SPECIALIST:[1,6]};
 const mastery=activeMastery(g);
 if(g.config.archetype==='SUPPORT')return [g.hero.level>=5?2:1,8];
 return mastery==='nick'?[1,6]:mastery==='cleave'?[1,12]:mastery==='graze'?[2,6]:weaponDice[g.config.archetype];
}
function attacksPerAction(g:Game){
 if(!g.modifiers?.['pilot-chassis']&&['STRIKER','MARKSMAN','VANGUARD'].includes(g.config.archetype)&&g.hero.level>=5)return 2;
 return 1+modifierTotal(g,'extraAttacks');
}
function attackModifier(g:Game){return bonus(g,weaponAbility(g))+modifierTotal(g,'attackBonus')+(!g.config.strictDnd2024&&g.equipped.includes('blade')?1:0)+(!isClassCombat(g)&&g.config.archetype==='MARKSMAN'&&g.hero.level>=2?2:0);}
function hitModifier(g:Game){
 return modifier(g.hero.stats[weaponAbility(g)])+(!g.config.strictDnd2024&&g.equipped.includes('blade')?1:0)+modifierTotal(g,'damageBonus')+(!isClassCombat(g)&&g.role.rageRounds>0&&['VANGUARD','STRIKER'].includes(g.config.archetype)?2:0)+(has(g,'weakness')?2:0);
}
function queue(g:Game,kind:string,label:Text,dc:number,b:number,rng:RNG,adv=0,repeatAdv=adv){
 const [count,sides]=(kind==='attack'||kind==='readied-attack')?mainWeapon(g):[2,6];const {face,rawFaces}=rolledFaces(rng,adv);
 if(g.config.strictDnd2024){
  // A pending d20 is a commitment to this test only. The damage and any
  // further attacks depend on the final face, the target and reactions.
  g.pending={kind,label:L(g,label),dc,bonus:b,face,rawFaces,damage:0,criticalDamage:0,advantage:adv};
  if(kind==='attack'||kind==='readied-attack')g.pending.weaponSequence={count,sides,remaining:kind==='readied-attack'?0:attacksPerAction(g)-1,repeatAdv};
  return;
 }
 const damage=sides===1?1:dice(rng,count,sides),criticalDamage=sides===1?0:dice(rng,count,sides);
 g.pending={kind,label:L(g,label),dc,bonus:b,face,rawFaces,damage,criticalDamage,advantage:adv};
 if(kind==='attack'&&attacksPerAction(g)>1){const vex=activeMastery(g)==='vex'&&resolveAttack(face,b,dc).hit;const mode=vex?(repeatAdv<0?0:1):repeatAdv;const second=rolledFaces(rng,mode);g.pending.secondAttack={...second,advantage:mode,...(activeMastery(g)==='topple'&&mode===0?{reserveFace:bounded(rng,1,20)}:{}),damage:sides===1?1:dice(rng,count,sides),criticalDamage:sides===1?0:dice(rng,count,sides)};}
 if(kind==='attack'){const mastery=activeMastery(g);const firstHit=resolveAttack(face,b,dc).hit;const secondHit=g.pending.secondAttack&&resolveAttack(g.pending.secondAttack.face,b,dc).hit;const nick=mastery==='nick'&&!g.masteryState.nickUsed;const cleave=mastery==='cleave'&&!g.masteryState.cleaveUsed&&(firstHit||secondHit)&&g.enemy?.minion?.adjacentToMain&&g.enemy.hp>0&&g.enemy.minion.hp>0;if(nick||cleave){const follow=rolledFaces(rng,repeatAdv);g.pending.followUp={kind:nick?'nick':'cleave',target:nick?g.combatTarget:g.combatTarget==='main'?'minion':'main',...follow,damage:dice(rng,nick?1:count,nick?4:sides),criticalDamage:dice(rng,nick?1:count,nick?4:sides)};}}
}
function damageHero(g:Game,amount:number,rng:RNG,type:'physical'|'bludgeoning'|'radiant'|'cold'|'thunder'|'fire'='physical',deferConcentration?:(dc:number)=>void){
 const damageType=type==='physical'?'slashing':type;
 const resistant=Boolean(isClassCombat(g)&&g.pilot!.sheet.originMechanics?.resistances.includes(damageType))||Boolean(g.buffs.resistance)||(g.role.rageRounds>0&&type==='physical');
 const result=applyDamage({
  strictDnd2024:g.config.strictDnd2024,
  target:{hp:g.hero.hp,maxHp:g.hero.maxHp,tempHP:g.tempHP,level:g.hero.level,partySize:1,death:g.death,stable:g.stable,concentrating:Boolean(g.buffs.summon||g.role.concentration||(classHasConcentration(g)&&!classHuntersMarkDamageProtected(g))||campaignRitualConcentration(g))},
  components:[{type:damageType,amount}],defenses:{resistances:resistant?[damageType]:[]}
 });
 if(result.damage>0)interruptCampaignLongRest(g,'damage');
 g.tempHP=result.target.tempHP;g.hero.hp=result.target.hp;g.death=result.target.death;g.stable=result.target.stable;if(!g.stable)g.recoveryDueAtMinute=undefined;
 if(result.concentration.dc!==null&&deferConcentration&&g.hero.hp>0&&!result.instantDeath)deferConcentration(result.concentration.dc);
 else if(result.concentration.dc!==null&&!deferConcentration&&d20(rng)+savingThrowBonus(g.hero.stats.con,g.hero.level,trainedSave(g,'con'),g.hero.exhaustion)+modifierTotal(g,'saveBonus')<result.concentration.dc){loseClassConcentration(g);clearCampaignRitualConcentration(g);g.buffs.summon=0;g.role.concentration=null;g.role.concentrationRounds=0;narrate(g,'Концентрация потеряна.','Concentration breaks.');}
 if(result.instantDeath){loseClassConcentration(g);clearCampaignRitualConcentration(g);g.role.concentration=null;g.buffs.summon=0;g.phase='epilogue';g.pending=undefined;g.hero.conditions=[...new Set([...g.hero.conditions,'Unconscious'])];g.outcome=L(g,t('Мгновенная смерть от массивного урона','Instant death from massive damage'));narrate(g,'Массивный урон убивает героя мгновенно.','Massive damage kills the hero instantly.');return;}
 if(g.hero.hp===0){loseClassConcentration(g);clearCampaignRitualConcentration(g);g.role.concentration=null;g.buffs.summon=0;g.role.rageRounds=0;g.phase='death';g.hero.conditions=[...new Set([...g.hero.conditions,'Unconscious'])];g.pending=undefined;narrate(g,'Вы без сознания. Сделайте спасбросок от смерти.','You are unconscious. Make a death saving throw.');}
}
function startFight(g:Game,boss=false,rng:RNG=secure,stats?:ReturnType<typeof encounterStats>){
 interruptCampaignLongRest(g,'initiative');
 g.readyDeclaration=undefined;g.soloReadied=undefined;g.soloReadyWindow=undefined;g.soloReadyContinuation=undefined;g.ready=false;
 g.lastBattle=undefined;g.shortRestDiceAvailable=false;g.potionsUsed=0;g.combatTarget='main';g.masteryState={nickUsed:false,cleaveUsed:false,vexTarget:null,vexExpiry:0};g.phase='combat';g.bonusUsed=false;g.profile.combat++;
 const generated=stats||encounterStats(g,boss?'boss':'high');
 g.flags=g.flags.filter(f=>!f.startsWith('class-dodge:')&&!f.startsWith('class-disengage:'))
 if(g.classCombat){const {loadout,hex,huntersMark,stowedWeapon,stowedOffhand}=g.classCombat;g.classCombat={loadout,hex,huntersMark,...(stowedWeapon?{stowedWeapon}:{}),...(stowedOffhand?{stowedOffhand}:{}),combatId:-1,round:0,normalActions:1,surgeActions:0}}
 g.enemy={...generated,...encounterIdentity(g,boss?'keeper':'warden'),actor:adversary(boss?'keeper':'warden',g.hero.level,generated.dexMod,encounterIdentity(g,boss?'keeper':'warden')),name:boss?(g.config.seed?.boss.name||t('Астерион, Хранитель Рассвета','Asterion, Dawnkeeper')):t('Наместник затмения','Eclipse Warden'),
  hp:generated.maxHp,phase:1,round:1,zone:1,intent:'strike',stunned:0,mark:0,partialControl:0,controlPenalty:0};
 g.encountersSinceLongRest++;
 if(boss)supportAtBoss(g)
 if(!g.config.strictDnd2024&&has(g,'sabotage')&&!boss)g.enemy.hp-=8;
 hydrateSoloGrid(g).migratedFrom='native_v2';
 validateEncounterOpening(g.encounterOpening,['hero','enemy']);
 const opening=g.encounterOpening,sabotage=has(g,'sabotage')&&!boss;
 g.initiative={hero:initiative(rng,g.hero.stats.dex,{...opening?.hero,conditions:g.hero.conditions as Condition[],exhaustion:g.hero.exhaustion,advantage:sabotage||opening?.hero?.advantage}).total+(isClassCombat(g)&&g.pilot!.sheet.feats.includes('alert')?g.pilot!.sheet.proficiencyBonus:0),enemy:initiative(rng,10+2*generated.dexMod,{...opening?.enemy,surprised:sabotage||opening?.enemy?.surprised}).total};g.movementUsed=false;g.reactionUsed=false;
 for(const [id,awareness] of Object.entries(opening??{}))g.chronicle.push(`${id}: ${awareness.reason}`+(awareness.surprised?L(g,t(' · застигнут врасплох: помеха инициативе, без потери хода.',' · surprised: Initiative Disadvantage, no lost turn.')):''));
 g.encounterOpening=undefined;
 narrate(g,boss?'{boss} поднимает копьё. Колонны укроют от грядущей вспышки. Цена ритуала уже написана на его лице.':'Наместник опускает забрало. Защититесь, выберите дистанцию или ударьте первым.',boss?'{boss} raises his spear. The pillars can shelter you from the coming flare. The ritual’s price is written on his face.':'The warden lowers his visor. Defend, choose your range, or strike first.');
 if(g.initiative.enemy>g.initiative.hero){g.enemy.round=0;endTurn(g,rng);}
}
function clearHide(g:Game){
 if(g.hideSearchDC!==undefined){g.hideSearchDC=undefined;g.hero.conditions=g.hero.conditions.filter(c=>c!=='Invisible')}
}
function victory(g:Game){
 clearHide(g)
 g.lastBattle={hp:g.hero.hp,maxHp:g.hero.maxHp,level:g.hero.level,rounds:g.enemy?.round||0};
 const boss=g.enemy?.legendary===1;g.enemy=undefined;g.pending=undefined;if(!g.config.strictDnd2024){g.role.concentration=null;g.buffs={shield:0,resistance:0,summon:0,mark:0,light:false};}g.role.rageRounds=0;g.role.slotUsed=false;if(g.config.strictDnd2024)expireConditions(g);else g.hero.conditions=[];g.bonusUsed=false;creditHeroCoins(g.hero,{cp:0,sp:0,ep:0,gp:boss?100:40,pp:0});if(!g.config.strictDnd2024)g.inventory.potion=(g.inventory.potion||0)+2;
 if(boss){flag(g,'boss');g.frontWins++;milestone(g,'front:'+g.frontWins,200);g.fronts[0].resolved=true;g.phase=scope(g)==='sandbox'?'explore':'epilogue';if(scope(g)==='sandbox'){g.fronts.push({id:'front-'+g.frontWins,title:t('Новая тень за горизонтом','A new shadow beyond the horizon'),clock:0,max:6,resolved:false});g.clock=0;g.flags=g.flags.filter(f=>f!=='front-escalated');g.node='sanctuary';g.chapter=L(g,t('Следующий горизонт','The next horizon'));}g.outcome=has(g,'mercy')?L(g,t('Освобождённый рассвет','Dawn released')):L(g,t('Разрушенный маяк','Lighthouse shattered'));narrate(g,has(g,'mercy')?'Вы освобождаете память, не уничтожая её. {boss} впервые смотрит не на солнце, а на людей внизу. Утро возвращается; {npc} ведёт выживших домой.':'Ядро рассыпается звёздным дождём. Прилив отступает, но последний голос из маяка навсегда стихает. Город встречает утро, которое вы ему вернули.',has(g,'mercy')?'You release the memory without destroying it. For the first time {boss} looks at the people below, rather than the sun. Morning returns; {npc} leads the survivors home.':'The core dissolves into a shower of stars. The tide recedes, but the lighthouse’s last voice is gone. The city greets the morning you returned to it.');}
 else {flag(g,'warden');g.phase='explore';g.inventory.blade=1;milestone(g,'warden',180);narrate(g,'Наместник повержен. Вы находите звёздный ключ и новый клинок. Значимая победа приносит опыт.','The warden falls. You find a star key and a new blade. This meaningful victory earns experience.');}
}
// The pilot gives one deployed companion a melee strike on the party turn.
// An equipped seal can fill a vacant slot. It never deals its own damage.
function companionTurn(g:Game,rng:RNG){companionMain(g,rng);if(g.hero.hp>0&&g.enemy&&g.enemy.round>0)moonbeamTick(g,'ally','ally',rng,classHost);}
function companionMain(g:Game,rng:RNG){
 const e=g.enemy!;
 if(e.round===0)return;
 if(entangleEscape(g,'ally',rng))return;
 supportTurn(g,rng);
 const a=combatSupport(g);
 if(!a||a.hp<=0||a.dead)return;
 const target=g.combatTarget,defender=enemyTarget(g);
 if(defender.hp<=0)return;
 const board=soloGridView(g),from=board.tokens.ally,to=board.tokens[target],strike=supportStrike(a);
 if(!from||!to||!strike||!from.alive||!to.alive)return;
 const feet=board.distanceMetric==='euclidean'?euclideanDistanceFt(from,to):gridDistanceFt(from,to);
 const cover=coverBonus(evaluateCover(board,from,to,['ally',target]));
 if(feet>strike.reach||!cover.targetable)return;
 const ac=defender.ac+cover.acBonus!;
 const {face,rawFaces}=rolledFaces(rng,defender.stunned||defender.prone||soloRestrained(g,target)?1:0);
 const roll=resolveAttack(face,strike.bonus,ac);
 const faces=roll.hit?Array.from({length:strike.count*(roll.critical?2:1)},()=>bounded(rng,1,strike.sides)):[];
 const amount=roll.hit?Math.max(0,faces.reduce((n,v)=>n+v,strike.flat)):0;
 const applied=damageEnemy(g,amount);
 const attack=from.name+' → '+to.name+' · d20 ['+rawFaces.join(', ')+'] + '+strike.bonus+' = '+roll.total;
 const damage=faces.length+'d'+strike.sides+' ['+faces.join(', ')+'] + '+strike.flat+' = '+amount;
 g.chronicle.push(attack+L(g,t(' против КД ',' vs AC '))+ac+(roll.hit?' · '+damage+L(g,t(' · потеря ХП ',' · HP lost '))+applied:L(g,t(' · промах',' · miss'))));
}

// These are authored adventure hazards. The existing obstacle DC governs
// the Dexterity save. Roll damage only after a failed save.
function obstacleHazard(g:Game,dc:number,kind:'cache'|'chain',rng:RNG){
 const save=bounded(rng,1,20),mod=savingThrowBonus(g.hero.stats.dex,g.hero.level,trainedSave(g,'dex'),g.hero.exhaustion)+modifierTotal(g,'saveBonus');
 const avoided=save+mod>=dc,faces:number[]=[];
 const level=g.hero.level;
 const damageDice=Number(trapSeverityForLevel(level).nuisanceDice.split('d')[0]);
 const amount=avoided?0:triggerTrap({
  id:kind,level,severity:'nuisance',detectDC:dc,disarmDC:dc,damageDice,
  trigger:kind,resets:false,armed:true,detected:true,disarmSkills:['thieves-tools']
 },kind,(lo,hi)=>{const face=bounded(rng,lo,hi);faces.push(face);return face}).damage;
 if(g.lastRoll){
  appendPurposeDie(g.lastRoll,20,save,'test');
  for(const value of faces)appendPurposeDie(g.lastRoll,10,value,'damage');
 }
 const hazard=kind==='cache'?t('Лезвие в тайнике','Blade trap'):t('Оборванная цепь','Snapped chain');
 const result='d20 ('+save+') '+(mod<0?'− ':'+ ')+Math.abs(mod)+' = '+(save+mod);
 const detail=avoided?L(g,t(' — вы уклонились.',' — dodged.')):' · '+damageDice+'d10 ['+faces.join(', ')+'] = '+amount+'.';
 const text=L(g,hazard)+L(g,t(' · спасбросок Ловкости ',' · Dexterity save '))+result+L(g,t(' против СЛ ',' vs DC '))+dc+detail;
 g.chronicle.push(text);g.gm+=' '+text;
 if(!avoided)damageHero(g,amount,rng);
}
const bladeTrapHost={armorClass:(g:Game)=>heroAC(g),queue,narrate,advance,damage:(g:Game,amount:number,rng:RNG,defer:(dc:number)=>void)=>damageHero(g,amount,rng,'physical',defer),milestone,
 concentrationSave:(g:Game)=>savingThrowBonus(g.hero.stats.con,g.hero.level,trainedSave(g,'con'),g.hero.exhaustion)+modifierTotal(g,'saveBonus'),
 loseConcentration:(g:Game)=>{loseClassConcentration(g);clearCampaignRitualConcentration(g);g.buffs.summon=0;g.role.concentration=null;g.role.concentrationRounds=0;},
 perception:(g:Game)=>checkBonus(g,'perception'),sleightOfHand:(g:Game)=>checkBonus(g,'sleightOfHand'),
 dexteritySave:(g:Game)=>savingThrowBonus(g.hero.stats.dex,g.hero.level,trainedSave(g,'dex'),g.hero.exhaustion)+modifierTotal(g,'saveBonus')};

function endTurn(g:Game,rng:RNG,guard=false){
 const e=g.enemy;if(!e)return;if(battleWon(g)){victory(g);return;}if(e.controlPenalty===1){e.ac+=2;e.controlPenalty=0;}
 if(e.round>0&&moonbeamTick(g,'self','self',rng,classHost)){g.classCombat!.moonbeamResume={kind:'hero-end',guard};return;}if(g.hero.hp<=0)return;
 companionTurn(g,rng);
 // The legacy homebrew phantom has no class stat block in strict games.
 if(!g.config.strictDnd2024&&e.round>0&&g.buffs.summon&&!isClassCombat(g)&&enemyTarget(g).hp>0){
  const face=d20(rng),mod=bonus(g,'dex'),ac=enemyTarget(g).ac;
  const roll=resolveAttack(face,mod,ac);
  const faces=roll.hit?Array.from({length:roll.critical?2:1},()=>bounded(rng,1,6)):[];
  damageEnemy(g,faces.reduce((n,v)=>n+v,0));
  g.chronicle.push(L(g,t('Призрачный союзник','Phantom ally'))+' · d20 ('+face+') + '+mod+' = '+roll.total+L(g,t(' против КД ',' vs AC '))+ac+(roll.hit?' · '+faces.length+'d6 ['+faces.join(', ')+']':L(g,t(' · промах',' · miss'))));
 }
 if(g.role.concentration==='spirit-guardians'&&e.zone===0){const amount=dice(rng,3,8);damageEnemy(g,d20(rng)+targetSaveBonus(g,'wis')>=spellSaveDC(g.hero.stats.wis,g.hero.level)?Math.floor(amount/2):amount);}
 if(battleWon(g)){victory(g);return;}
 const controlled=e.stunned>0;
 // No player turn has ended when the enemy wins initiative in round zero.
 if(g.config.strictDnd2024&&e.round>0&&!controlled&&g.hero.hp>0&&e.hp>0&&e.legendaryDamage>0){
  enemyPacket(g,e.legendaryDamage,e.bonus,rng,'radiant',L(g,t('Легендарное действие','Legendary action')),{after:'hero-boundary',guard,controlled});
  if(g.deflectWindow||g.shieldWindow)return;
 }
 beginEnemyMain(g,rng,guard,controlled);
}
function beginEnemyMain(g:Game,rng:RNG,guard:boolean,controlled:boolean){
 const e=g.enemy!;
 if(classEnsnaringEnemyStart(g,'main',rng,classHost)||entangleEscape(g,'main',rng)){continueEnemyTurn(g,rng,{after:'main',guard,controlled});return;}
 const transitioning=!g.config.strictDnd2024&&e.phaseGateRound===e.round;
 if(g.hero.hp>0&&!transitioning&&e.hp>0){if(!controlled)e.prone=false;if(controlled){e.stunned--;narrate(g,'Враг теряет ход из-за контроля.','The enemy loses its turn to control.');}else if(e.intent==='nova'){const effects=conditionEffects(g.hero.conditions as Condition[],g.hero.exhaustion);
 const dodge=(guard||classTurnDefense(g).dodging)&&canDodge(g);
 const cover=attackContext(g,'main').cover;
 if(!cover.targetable){e.intent='strike';continueEnemyTurn(g,rng,{after:'main',guard,controlled});return;}
 const mode=dodge===effects.dexteritySaveDisadvantage?0:dodge?1:-1;
 const save=effects.autoFailStrengthDexteritySaves?-Infinity:d20(rng,mode)+savingThrowBonus(g.hero.stats.dex,g.hero.level,trainedSave(g,'dex'),g.hero.exhaustion)+modifierTotal(g,'saveBonus')+(g.config.strictDnd2024?cover.dexSaveBonus??0:guard?2:0);const full=Math.trunc(rollEnemyDamage(e,rng,false)*1.25);const amount=save>=e.saveDC?Math.floor(full/2):full;damageHero(g,!g.config.strictDnd2024&&g.equipped.includes('cloak')?Math.floor(amount/2):amount,rng,'radiant');e.intent='strike';if(g.hero.hp>0)narrate(g,'Вспышка гаснет, обнажая сердце противника.','The nova fades, exposing the enemy’s heart.');}else{if(!g.config.strictDnd2024&&e.difficulty==='boss'&&e.phase===2&&e.round%3===0)e.intent='nova';
 if(e.hp>0)enemyPacket(g,e.damage,e.bonus,rng,'physical',L(g,e.name),{after:'main',controlled,guard});
 if(g.deflectWindow||g.shieldWindow)return;
 } }
 continueEnemyTurn(g,rng,{after:'main',guard,controlled});
}
function continueEnemyTurn(g:Game,rng:RNG,{after,guard,controlled,readyChecked}:AttackContinuation){
 const e=g.enemy!;
 if(after==='main')moonbeamTick(g,'main','main',rng,classHost);
 if(after==='minion')moonbeamTick(g,'minion','minion',rng,classHost);
 if(battleWon(g)){victory(g);return;}
 const trigger=after==='main'&&!controlled&&e.hp>0?'main':after==='minion'&&e.minion&&e.minion.hp>0?'minion':undefined;
 if(!readyChecked&&trigger&&g.soloReadied?.trigger===trigger&&g.soloReadied.round===e.round&&g.hero.hp>0&&!g.reactionUsed&&conditionEffects(g.hero.conditions as Condition[],g.hero.exhaustion).canReact){
  const target=g.soloReadied.target==='main'?e:e.minion,context=attackContext(g,g.soloReadied.target);
  if(target&&target.hp>0&&context.sees&&context.cover.targetable&&(!meleeWeapon(g)||e.zone===0)){
   g.soloReadyWindow={target:g.soloReadied.target,continuation:{after,guard,controlled,readyChecked:true}};
   narrate(g,'Объявленное действие противника завершено. Выполните подготовленную атаку реакцией или проигнорируйте этот триггер.','The declared enemy action has finished. Use your Reaction for the readied attack or ignore this trigger.');return;
  }
 }
 if(after==='opportunity'){
  if(g.hero.hp>0){if(moonbeamHeroMove(g,1,rng,classHost)){g.classCombat!.moonbeamResume={kind:'hero-move',zone:1,endTurn:false,guard:false};return;}if(g.hero.hp<=0)return;shiftHeroFrame(g,20-[5,20,50][e.zone]);e.zone=1;g.profile.tactics++;g.movementUsed=true;hydrateSoloGrid(g);g.gm+=L(g,t(' Вы отошли от противника.',' You move out of reach.'));}
  return;
 }
 if(after==='hero-boundary'){beginEnemyMain(g,rng,guard,controlled);return;}
 if(after==='main'&&!g.config.strictDnd2024&&e.phaseGateRound!==e.round){
 if(g.hero.hp>0&&!controlled&&e.hp>0&&e.legendaryDamage>0)enemyPacket(g,e.legendaryDamage,e.bonus,rng,'radiant',L(g,t('Легендарное действие','Legendary action')),{after:'legendary',guard,controlled});
  if(g.deflectWindow||g.shieldWindow)return;
 }
 if(after!=='minion'&&g.hero.hp>0&&e.minion&&e.minion.hp>0){if(!classEnsnaringEnemyStart(g,'minion',rng,classHost)&&!entangleEscape(g,'minion',rng)){if(e.minion.stunned)e.minion.stunned--;else {e.minion.prone=false;enemyPacket(g,e.minion.damage,e.minion.bonus,rng,'physical',L(g,e.minion.name),{after:'minion',guard,controlled});
 if(g.deflectWindow||g.shieldWindow)return;}}}
 if(after!=='minion'&&e.minion)moonbeamTick(g,'minion','minion',rng,classHost);
 if(battleWon(g)){victory(g);return;}
 if(e.controlPenalty)e.controlPenalty--;g.masteryState.nickUsed=false;g.masteryState.cleaveUsed=false;g.role.slotUsed=false;if(g.role.rageRounds)g.role.rageRounds--;if(g.role.concentrationRounds&&!--g.role.concentrationRounds)g.role.concentration=null;g.minutes+=.1;expireConditions(g);e.round++;g.shieldActive=false;if(isClassCombat(g))g.pilot!.sheet.slotUsedThisTurn=false;g.ready=false;g.soloReadied=undefined;g.soloReadyWindow=undefined;g.soloReadyContinuation=undefined;g.bonusUsed=false;g.movementUsed=false;g.reactionUsed=false;if(g.buffs.shield)g.buffs.shield--;if(g.buffs.resistance)g.buffs.resistance--;
}
function shards(g:Game,ids:readonly string[],amount:number,rng:RNG){
 abilityBudget([...ids]);for(const id of ids){switch(id){
 case 'damage':if(g.enemy)damageEnemy(g,amount+g.hero.level);break;
 case 'heal':heal(g,amount+g.hero.level);break;
 case 'condition':if(g.enemy){if(g.enemy.resistance){g.enemy.resistance--;if(!g.enemy.controlPenalty)g.enemy.ac-=2;g.enemy.controlPenalty=2;g.gm+=L(g,t(' Несгибаемость: враг теряет бонусное действие и 2 КД на раунд.',' Indomitable: the enemy loses its bonus action and 2 AC for a round.'));}else g.enemy.stunned=1;}break;
 case 'push':if(g.enemy){moonbeamEnemyMove(g,'main',2,rng,classHost);g.enemy.zone=2;hydrateSoloGrid(g);}break;
 case 'shield':g.buffs.shield=3;break;
 case 'summon':g.buffs.summon=1;break;
 case 'utility':flag(g,'utility');break;
 case 'drawback':if(g.lastRoll?.face===1)g.hero.exhaustion++;break;
 case 'cleanse':g.hero.conditions=[];g.hero.exhaustion=Math.max(0,g.hero.exhaustion-1);break;
 case 'mark':if(g.enemy)g.enemy.mark=2;break;
 case 'resistance':g.buffs.resistance=3;break;
 case 'light':g.buffs.light=true;break;
 }}
}
const classHost:ClassActionHost={continueAttack:continueSmiteAttack,damageEnemy:(g,amount,type)=>{
 // Smite is part of the hit which opened the window. A phase change cannot
 // eat a paid damage packet or redirect it to the minion.
 if(!g.config.strictDnd2024&&type==='radiant'&&g.classCombat?.smiteWindow?.target===g.combatTarget&&g.enemy?.phaseGateRound===g.enemy?.round&&g.combatTarget==='main'&&g.enemy){
  const before=g.enemy.hp;g.enemy.hp=Math.max(0,before-amount);return before-g.enemy.hp
 }
 if(type){const defense=actor(g).defenses??{};amount=resolveFinalDamage2024({rawDamage:amount,immune:defense.immunities?.includes(type),resistant:defense.resistances?.includes(type),vulnerable:defense.vulnerabilities?.includes(type),flatReduction:defense.flatReductions?.[type],flatModifier:defense.flatModifiers?.[type]});}
 return damageEnemy(g,amount)
},resumeAreaMovement:(g,zone,finish,guard,rng)=>{const delta=[5,20,50][zone]-[5,20,50][g.enemy!.zone];shiftHeroFrame(g,delta);g.enemy!.zone=zone;g.movementUsed=true;hydrateSoloGrid(g);if(finish)endTurn(g,rng,guard);},damageSelf:damageHero,heal,endTurn,battleWon,victory,narrate,targetSaveBonus}
const mainActions=new Set(['attack','suppress-arena','study','combat-search','combat-influence','hide','dash','disengage','ready','guard','help','flee'])
/** A level-up is unfinished until its owner settles HP. Committed work keeps
 * its existing resolution window, including saves loaded during a reaction. */
export function levelHitPointsRequired(g:Game):boolean{
 const sheet=(g as Game&{pilot?:{sheet:ClassCharacter}}).pilot?.sheet;
 const rituals=(g as Game&{campaignRituals?:import('./campaign-rituals.ts').CampaignRitualState}).campaignRituals;
 return Boolean(g.config.strictDnd2024&&sheet&&(sheet.totalLevel<g.hero.level||sheet.hitPointChoices?.some(c=>c.method==='pending'))&&
  g.hero.hp>0&&g.phase!=='epilogue'&&!g.pending&&!g.shieldWindow&&!g.deflectWindow&&!g.classCombat?.fireballAim&&!g.classCombat?.smiteWindow&&!g.smiteAttackContinuation&&!g.classCombat?.pending&&!rituals?.casting&&!g.campaignArtifacts?.conflict);
}
function requireSettledHitPoints(g:Game):void{if(levelHitPointsRequired(g))throw new Error('Choose level-up Hit Points before continuing');}
function actions(g:Game):Action[]{
 if(g.shieldWindow)return shieldChoices(g,g.shieldWindow);
 if(g.deflectWindow)return deflectChoices(g,g.deflectWindow);
 if(g.soloReadyWindow)return [
  {id:'ready-release',label:L(g,t('Выполнить подготовленную атаку · реакция','Release readied attack · Reaction')),kind:'primary'},
  {id:'ready-ignore',label:L(g,t('Игнорировать этот триггер · сохранить реакцию','Ignore this trigger · keep Reaction')),kind:'skill'}
 ];
 if(g.readyDeclaration&&g.enemy)return [
  {id:'ready:after-main',label:L(g,t('После завершения действия главного противника','After the main enemy finishes its action')),detail:L(g,t('Атаковать выбранную цель одним ударом; потребует отдельной реакции.','Make one attack against the selected target; requires a separate Reaction.')),kind:'skill'},
  ...(g.enemy.minion&&g.enemy.minion.hp>0?[{id:'ready:after-minion',label:L(g,t('После завершения атаки миньона','After the minion finishes its attack')),kind:'skill' as const}]:[]),
  {id:'ready:cancel',label:L(g,t('Отменить подготовку · действие ещё не потрачено','Cancel preparation · Action not yet spent')),kind:'skill'}
 ];
 const a:Action[]=[];
 const add=(id:string,ru:string,en:string,kind:Action['kind']='primary',detail?:string,economy?:Action['economy'])=>{
  const choice:Action={id,label:L(g,t(ru,en)),kind,detail}
  if(id==='attack'){
   const {pilot}:import('./class-actions.ts').ClassGame=g
   choice.weaponId=pilot?.sheet?characterEquipment(pilot.sheet).weapon??'unarmed':
    g.equipped.includes('blade')?'blade':g.equipped.includes('starterWeapon')?'starterWeapon':'unarmed'
   choice.economy='action'
  }
  if(economy)choice.economy=economy
  a.push(choice)
 };
 if(g.phase==='epilogue'){add('restart','Новая кампания','New campaign');return a;}
 if(g.hero.exhaustion>=6){add('restart','Новая кампания','New campaign');return a;}
 if(g.pending){
  if(g.pending.revealed){
   add('accept-roll','Принять результат','Keep roll','primary');
   const faces=g.pending.rawFaces??[g.pending.face];
   if(g.hero.inspiration&&playerCanReroll(g,g.pending))faces.forEach((n,i)=>add(i?'inspiration-reroll:2':'inspiration-reroll',`Перебросить ${n} · Вдохновение`,`Reroll ${n} · Inspiration`,'skill'));
  }else{
   add('roll','Бросить d20','Roll d20');
   if(g.hero.inspiration&&playerCanReroll(g,g.pending))add('reveal-roll','Бросить с правом переброса','Roll with reroll option','skill');
  }
  return a;
 }
 if(g.classCombat?.pending?.attackSequence?.awaitingTarget)return classCombatActions(g);
 if(g.phase==='death'){if(g.stable){if(!g.enemy)add('stable-recovery','Дождаться естественного восстановления','Wait for natural recovery','rest',L(g,t('Без сознания при 0 ХП. Восстановление 1 ХП через 1d4 часа без нового урона.','Unconscious at 0 HP. Regain 1 HP after 1d4 hours without further damage.')));else add('restart','Новая кампания','New campaign');return a;}add('death-save','Спасбросок от смерти','Death saving throw','danger');return a;}
 if(levelHitPointsRequired(g))return a;
 if(!g.enemy&&g.frontier?.chase?.status==='ongoing')return campaignFrontierActions(g);
 if(!g.enemy&&crossingView(g))return crossingActions(g);
 if(!g.enemy&&g.bastionOpen){
  add('bastion:close','Вернуться к приключению','Back to adventure','move');
  return a.concat(journeyActions(g).filter(action=>action.id.startsWith('journey:bastion:')));
 }
 if(g.enemy){
  const retarget=smiteRetargetChoice(g);if(retarget)return [
   ...(retarget.allowed?[{id:`smite-retarget:${retarget.target}`,label:L(g,t('Продолжить атаку: ','Continue Attack: '))+L(g,retarget.target==='minion'?g.enemy.minion!.name:g.enemy.name),detail:L(g,retarget.reason),kind:'primary' as const}]:[]),
   {id:'smite-retarget:decline',label:L(g,t('Завершить атаку без смены цели','End the Attack action without retargeting')),detail:L(g,retarget.reason),kind:'skill'},
  ];
  if(g.classCombat?.fireballAim&&isClassCombat(g)&&g.classCombat.fireballAim.round===g.enemy.round&&g.classCombat.fireballAim.combatId===g.pilot!.combatSerial)return classCombatActions(g);
  if(g.enemy.minion&&g.enemy.minion.hp>0){if(g.enemy.hp>0)add(g.combatTarget==='minion'?'target-main':'target-minion',g.combatTarget==='minion'?'Цель: командир':'Цель: миньон',g.combatTarget==='minion'?'Target: leader':'Target: minion','skill');add('suppress-arena','Отвлечь миньона на ход','Disrupt minion for one turn','skill');}
  if(!conditionEffects(g.hero.conditions as Condition[],g.hero.exhaustion).canAct){add('recover','Переждать состояние','Wait out the condition','skill');return a;}
  add('attack','Атаковать','Attack','primary',L(g,t('Основное действие. Бросок против КД; крит удваивает кости урона.','Main action. Roll against AC; critical hits double damage dice.')));if(!isClassCombat(g)&&g.hero.resource>0&&(g.config.archetype!=='VANGUARD'||(!g.bonusUsed&&!g.role.rageRounds))&&(g.config.archetype!=='SUPPORT'||(slotAvailable(g.role)&&g.hero.hp<g.hero.maxHp)))add('skill',L(g,cls(g).skill),L(g,cls(g).skill),'skill',L(g,t('1 заряд · ','1 charge · '))+cls(g).shards.map(s=>L(g,SHARDS[s].name)).join(' + '));if(g.config.strictDnd2024)add('guard','Уклониться','Dodge','skill');else add('guard',g.enemy.intent==='nova'?'Укрыться от вспышки':'Уклониться / укрытие',g.enemy.intent==='nova'?'Shelter from nova':'Dodge / take cover','skill');
  if(!isClassCombat(g)&&g.config.archetype==='SUPPORT'){if(slotAvailable(g.role))add('guiding-bolt','Направляющий снаряд · 4d6','Guiding bolt · 4d6','skill');if(!g.bonusUsed&&slotAvailable(g.role)&&g.hero.hp<g.hero.maxHp)add('healing-word','Исцеляющее слово · бонус','Healing word · bonus','skill');if(!g.bonusUsed&&slotAvailable(g.role))add('faith','Щит веры · концентрация','Shield of faith · concentration','skill');if(!g.bonusUsed&&slotAvailable(g.role,2))add('spiritual-weapon','Духовное оружие · бонус','Spiritual weapon · bonus','skill');if(!g.bonusUsed&&g.role.concentration==='spiritual-weapon')add('spiritual-strike','Атака духовного оружия · бонус','Spiritual strike · bonus','skill');if(slotAvailable(g.role,3))add('spirit-guardians','Духовные стражи · концентрация','Spirit guardians · concentration','skill');}
  if(!isClassCombat(g)&&g.config.archetype==='STRIKER'&&g.role.secondWind>0&&!g.bonusUsed&&g.hero.hp<g.hero.maxHp)add('second-wind','Второе дыхание · бонус','Second wind · bonus','skill');
  if(!g.movementUsed)add('move',g.enemy.zone===0?'Отойти в ближнюю зону':'Сблизиться',g.enemy.zone===0?'Withdraw to Near':'Close the distance','move');if(g.hero.hp>0&&!g.bonusUsed&&g.inventory.potion&&(g.config.strictDnd2024||g.potionsUsed<2))add('potion','Эликсир (бонус)','Elixir (bonus)','item',undefined,'bonus');add('study','Изучить слабость (INT)','Study weakness (INT)','skill');add('combat-search','Найти тактическое преимущество (WIS)','Search for an opening (WIS)','poi');if(!g.config.strictDnd2024&&distraction(g).available)add('combat-influence','Отвлечь противника (ХАР)','Distract the enemy (CHA)','social',L(g,t('Правило пилота · 1 раз за бой · СЛ '+distraction(g).dc+'. Преимущество следующей атаки по цели. Враг сохраняет ход.','House rule · once per combat · DC '+distraction(g).dc+'. Advantage on your next attack against this target. The enemy still acts.')));if(!g.hideSearchDC&&canHideHere(g))add('hide','Спрятаться','Hide','skill',L(g,t('Вне поля зрения · Скрытность, СЛ 15','Out of sight · Stealth DC 15')));add('dash','Рывок к противнику','Dash toward the enemy','move');add('disengage','Отход без провокации','Disengage and withdraw','move');add('ready','Подготовить атаку реакцией','Ready an attack reaction','skill');if(g.buffs.summon)add('help','Скоординироваться с союзником','Help your summoned ally','skill');add('flee','Отступить','Retreat','danger');
  if(g.config.strictDnd2024){
   const ctx=attackContext(g);
   for(let i=a.length-1;i>=0;--i){
    if((!ctx.sees&&['study','combat-search'].includes(a[i].id))||
       (!ctx.cover.targetable&&['attack','ready'].includes(a[i].id)))a.splice(i,1);
   }
  }
  if(isClassCombat(g)){
   const extra=classCombatActions(g)
   if(g.classCombat?.smiteWindow&&g.classCombat.smiteWindow.round===g.enemy.round)return extra.filter(a=>a.id==='class:paladin:divine-smite'||a.id.startsWith('class:ranger:ensnaring-strike')||a.id==='class:end-turn')
   const offered=[...(classMainActionAvailable(g)?a:a.filter(it=>!mainActions.has(it.id))),...extra]
   const locked=classMovementLocked(g)
   return offered.filter(action=>{
    if(!soloRouteAllowed(g,action.id)||!entangleMovementAllowed(g,action.id))return false
    if(locked&&['move','dash','disengage','flee','class:rogue:dash','class:monk:step-of-the-wind'].includes(action.id))return false
    return !((action.id==='attack'||action.id==='ready')&&g.config.strictDnd2024&&meleeWeapon(g)&&g.enemy!.zone>0)
   })
  }
  return a.filter(action=>soloRouteAllowed(g,action.id));
 }
 if(g.node==='market'&&g.society?.shop)return marketActions(g)
 for(const poi of g.pois.filter(p=>p.node===g.node&&p.state==='noticed'))add('poi:'+poi.id,L(g,poi.title),L(g,poi.title),'poi',bladeCacheDetail(g,poi)??L(g,poi.hint));
 if(visualCheck(g).visible)a.push(...bladeTrapActions(g));
 for(const npc of g.npcs.filter(n=>n.node===g.node)){if(!npc.talked)add('talk-npc:'+npc.id,'Поговорить: '+L(g,npc.name),'Talk: '+L(g,npc.name),'social');if(!npc.helped&&g.minutes>=npc.blockedUntil)add('influence-npc:'+npc.id,'Попросить помощи: '+L(g,npc.name),'Request help: '+L(g,npc.name),'social');}
 if(canLightLamp(g))add('light:lamp','Заправить и зажечь лампу','Fuel and light the lamp','item',L(g,t('Одна фляга масла на шесть часов. Лампа останется здесь.','One oil flask for six hours. The lamp stays here.')));
 if(g.environment?.placedLamps?.[g.node]&&localLight(g).source!=='lamp')add('light:recover','Забрать пустую лампу','Recover the empty lamp','item');
 if(g.config.strictDnd2024&&campaignMarketCount(g,'torch')>0&&campaignMarketCount(g,'tinderbox')>0&&!localLight(g).source)
  add('light:torch','Зажечь и поставить факел','Light and place a torch','item',L(g,t('Горит здесь 1 час. Яркий свет на 20 футов, затем тусклый ещё на 20.','Burns here for 1 hour. Bright for 20 ft, dim for 20 ft farther.')));
 if(visualCheck(g).visible&&!g.searched.includes(g.node))add('search',`Исследовать: ${L(g,node(g).poi)}`,`Search: ${L(g,node(g).poi)}`,'poi');
 if(g.node==='market'){
 if(!has(g,'ilara-talk'))add('talk','Выслушать {npc}','Listen to {npc}','social');
 if(!has(g,'allied')&&g.minutes>=g.socialBlockedUntil)add('influence','Пообещать эвакуацию беженцев','Promise to evacuate refugees','social');
 if(!has(g,'donated')&&heroGold(g.hero)>=15)add('donate','Дать 15 монет на эвакуацию','Donate 15 coins for evacuation','social');
 if(has(g,'ilara-talk')&&!g.society?.patron){
  add('pledge:order_light','Проводить беженцев с Орденом','Escort refugees with the Order','social','')
  add('pledge:merchants','Тайно обменяться сведениями','Trade intelligence in secret','social')
  add('pledge:shadow_guild','Заключить пакт с Гильдией теней','Pledge to the Shadow Guild','danger')
 }
 if(g.clock<6)a.push(...marketActions(g));
 }
 a.push(...campaignMarketEquipmentActions(g),...journeyActions(g),...crossingActions(g),...campaignFrontierActions(g));
 if(!g.longRest&&g.hero.level>=5&&bastionView(g))add('bastion:open','Управлять Бастионом','Manage Bastion','move');
 if(g.node==='forge'&&!has(g,'warden')){add('fight','Вызвать наместника','Challenge the warden','danger');if(!has(g,'sabotage'))add('sabotage','Обрушить цепь крана','Sabotage the crane','skill');}
 if(g.node==='observatory'&&!has(g,'aligned')&&(g.alignFailures??0)<3)add('align','Настроить небесную машину','Align the celestial engine','skill');
 if(g.node==='sanctuary'&&!has(g,'prepared'))add('prepare','Принять дар святилища','Accept the sanctuary’s gift','item');
 if(g.node==='spire'&&(!has(g,'boss')||scope(g)==='sandbox')){if(!has(g,'mercy'))add('mercy','Пообещать сохранить память','Promise to preserve the memory','social');add('boss','Остановить ритуал','Confront the Dawnkeeper','danger');}
 if(g.config.strictDnd2024&&g.shortRestDiceAvailable&&g.phase==='camp'&&g.hero.hitDice>0&&g.hero.hp<g.hero.maxHp)add('rest:hit-die','Потратить кость хитов','Spend a Hit Point Die','rest');
 if(g.longRest){add('rest:continue','Продолжить долгий отдых','Resume Long Rest','rest');add('rest:abandon','Завершить привал без долгого отдыха','End the rest without Long Rest benefits','rest')}
 if((g.config.strictDnd2024||g.hero.hitDice>0&&g.shortRests<2))add('short-rest','Короткий отдых · 1 час','Short rest · 1 hour','rest');
 if(g.config.strictDnd2024?strictRestAllowed(g):restPolicy(g).allowed&&g.hero.supplies>0)add('long-rest',g.config.strictDnd2024?'Длинный отдых · 8 часов':'Длинный отдых · 8 часов · +1 угроза',g.config.strictDnd2024?'Long rest · 8 hours':'Long rest · 8 hours · +1 threat','rest');
 if(g.hero.hp>0&&g.inventory.potion&&g.hero.hp<g.hero.maxHp)add('potion','Выпить эликсир','Drink elixir','item');
 for(const key of Object.keys(ITEMS))if(key!=='potion'&&g.inventory[key]&&!g.equipped.includes(key))add('equip:'+key,`Надеть: ${L(g,ITEMS[key as keyof typeof ITEMS].name)}`,`Equip: ${L(g,ITEMS[key as keyof typeof ITEMS].name)}`,'item');
 const destinations=[...node(g).links];if(finalAvailable(g)&&g.node!=='spire'&&!destinations.includes('spire'))destinations.push('spire');for(const id of destinations){if(id==='spire'&&!finalAvailable(g))continue;add('travel:'+id,L(g,g.graph.find(n=>n.id===id)!.name),L(g,g.graph.find(n=>n.id===id)!.name),'move');}
 for(const [direction,ru,en] of [['north','север','north'],['east','восток','east'],['south','юг','south'],['west','запад','west']])add('explore:'+direction,'Новый путь · '+ru,'New path · '+en,'move');
 if(scope(g)==='sandbox'&&g.frontWins)add('retire','Завершить хронику','Conclude your chronicle','primary');
 return a;
}
// The die belongs to the actor making the test. A foe succeeding on a
// saving throw and the hero's spell succeeding are two different facts.
function rollTest(g:Game,p:Pending){
 const casting=p.kind.startsWith('class:')?g.classCombat?.pending:undefined;
 if(casting?.kind==='save'||p.kind==='support:sacred'||p.kind==='death'||p.kind.startsWith('trap-save:')||p.kind.startsWith('trap-concentration:'))return 'save' as const;
 if(p.kind.startsWith('trap-attack:')||casting?.kind==='attack'||p.kind==='attack'||p.kind==='readied-attack'||p.kind==='class:monk-unarmed'||p.kind==='support:guiding-bolt'||(p.kind==='skill'&&g.config.archetype!=='SUPPORT'))return 'attack' as const;
}
function readRoll(g:Game,p:Pending){
 const bonus=p.kind==='death'?-2*g.hero.exhaustion:p.bonus;
 const total=p.face+bonus;
 const death=p.kind==='death'?deathSave(p.face,g.death,g.hero.exhaustion):undefined;
 const casting=p.kind.startsWith('class:')?g.classCombat?.pending:undefined
 const test=rollTest(g,p);
 const saveSucceeded=death?death.revived||death.success>g.death.success:
  (casting?.fireballBurst?.saves.find(save=>!save.automaticFailure)?.success??(total>=p.dc));
 const success=casting?.kind==='save'?!saveSucceeded:test==='attack'?resolveAttack(p.face,bonus,p.dc).hit:saveSucceeded;
 return {kind:p.kind,purpose:p.purpose??(p.kind.startsWith('trap-concentration:')?'concentration' as const:'test' as const),...(test?{test}:{}),...(test==='save'?{saveSucceeded}:{}),...(p.rawFaces?{rawFaces:[...p.rawFaces]}:{}),label:p.label,dc:p.dc,bonus,face:p.face,total,success};
}
/** Pause between committed hits so a Bonus Action belongs to exactly one attack.
 * The serialized cursor retains hidden dice through a save/reconnect. */
function smiteRetargetChoice(g:Game):{target:'main'|'minion';allowed:boolean;dc?:number;advantage?:number;reason:Text}|undefined{
 const c=g.smiteAttackContinuation,e=g.enemy;if(!c||!e||g.classCombat?.smiteWindow||c.nextAttack!==1||(!c.pending.secondAttack&&!c.pending.weaponSequence?.remaining)||c.retarget)return;
 const previous=c.target==='main'?e:e.minion,target=c.target==='main'?'minion':'main',next=target==='main'?e:e.minion;
 if(previous&&previous.hp>0||!next||next.hp<=0)return;
 const blocked=(ru:string,en:string):NonNullable<ReturnType<typeof smiteRetargetChoice>>=>({target,allowed:false,reason:t(ru,en)});
 if(c.round!==e.round||c.combatId!==(isClassCombat(g)?g.pilot!.combatSerial:0)||g.hero.hp<=0||g.phase!=='combat')return blocked('Оставшаяся атака относится к прежнему ходу; продолжение недоступно.','The remaining attack belongs to an earlier turn; continuation is unavailable.');
 const board=soloGridView(g),from=board.tokens.hero,to=board.tokens[target];
 if(!from||!to)return blocked('Осталась одна атака, но положение новой цели не подтверждено. Завершите действие или уточните сцену.','One attack remains, but the new target position is unconfirmed. End the action or clarify the scene.');
 const feet=board.distanceMetric==='euclidean'?euclideanDistanceFt(from,to):gridDistanceFt(from,to),weapon=equippedWeapon(g),melee=meleeWeapon(g);
 if(melee?feet>5:!weapon||feet>weapon.longRange)return blocked('Осталась одна атака; новая цель находится вне подтверждённой досягаемости оружия.','One attack remains; the new target is beyond the confirmed weapon reach or range.');
 const cover=evaluateCover(board,from,to,['hero',target]),benefit=coverBonus(cover);
 if(!benefit.targetable)return blocked('Осталась одна атака, но новая цель за полным укрытием.','One attack remains, but the new target has Total Cover.');
 const effects=attackAdvantage(g.hero.conditions as Condition[],[...(next.stunned?['Stunned' as Condition]:[]),...(next.prone?['Prone' as Condition]:[]),...(soloRestrained(g,target)?['Restrained' as Condition]:[])],{distanceFeet:feet});
 const vision=attackContext(g,target);
 const advantage=!vision.seen||effects.advantage||classAttackAdvantages(g,weaponAbility(g)).reckless||Boolean(next.actor?.distracted)||g.buffs.light||Boolean(g.classCombat?.steadyAim?.unused)||Boolean(g.classCombat?.guidingBolt?.target===target&&g.classCombat.guidingBolt.expiresRound>=e.round)||g.masteryState.vexTarget===target&&g.masteryState.vexExpiry>=e.round;
 const disadvantage=!vision.sees||effects.disadvantage||!melee&&(feet<=5||feet>weapon!.range),mode=Boolean(advantage)===Boolean(disadvantage)?0:advantage?1:-1;
 const queued=c.pending.secondAttack;
 if(!queued)return {target,allowed:true,dc:next.ac+benefit.acBonus!,advantage:mode,reason:t('Осталась атака. Выберите новую цель или завершите действие.','One attack remains. Choose a new target or end the action.')};
 if((queued.advantage??c.pending.advantage)!==mode||attackModifier(g)!==c.pending.bonus)return blocked('Осталась одна атака. Для новой цели меняются преимущество, помеха или модификатор: сохранённый бросок нельзя автоматически переносить. Завершите действие или уточните сцену.','One attack remains. Advantage, Disadvantage, or the modifier changes for the new target, so the committed roll cannot be transferred automatically. End the action or clarify the scene.');
 return {target,allowed:true,dc:next.ac+benefit.acBonus!,advantage:mode,reason:t('Осталась одна атака. Выберите новую цель или завершите действие; сохранённые кости не перебрасываются.','One attack remains. Choose the new target or end the action; the committed dice are not rerolled.')};
}
function nextWeaponRoll(g:Game,rng:RNG,c:NonNullable<Game['smiteAttackContinuation']>):boolean{
 const p=c.pending,seq=p.weaponSequence,e=g.enemy!;
 if(c.readied||!seq||seq.follow)return false;
 const retarget=smiteRetargetChoice(g);
 if(retarget){narrate(g,retarget.reason.ru,retarget.reason.en);return true;}
 const mastery=activeMastery(g);
 const follow=seq.remaining?undefined:mastery==='nick'&&!g.masteryState.nickUsed?'nick':seq.cleaveTarget&&!g.masteryState.cleaveUsed?'cleave':undefined;
 if(!seq.remaining&&!follow)return false;
 const target=c.retarget?.target??(follow==='cleave'?seq.cleaveTarget!:c.target);
 const enemy=target==='main'?e:e.minion;
 if(!enemy||enemy.hp<=0)return false;
 const advantaged=(g.masteryState.vexTarget===target&&g.masteryState.vexExpiry>=e.round)||enemy.prone&&e.zone===0;
 const mode=c.retarget?.advantage??(advantaged?seq.repeatAdv<0?0:1:seq.repeatAdv);
 if(c.retarget){consumeClassAttackAdvantage(g);if(enemy.actor)enemy.actor.distracted=false;g.buffs.light=false;}
 if(g.masteryState.vexTarget===target)g.masteryState.vexTarget=null;
 g.combatTarget=target;
 const label=L(g,t(follow?'Дополнительный удар':'Вторая атака',follow?'Follow-up strike':'Extra Attack'))+' · '+L(g,enemy.name);
 const dc=c.retarget?.dc??(target===c.target?p.dc:enemy.ac);
 const weaponSequence:NonNullable<Pending['weaponSequence']>={...seq,remaining:Math.max(0,seq.remaining-1),follow,...(follow==='nick'?{count:1,sides:4}:{})};
 g.pending={kind:'attack',label,dc,bonus:attackModifier(g),...rolledFaces(rng,mode),advantage:mode,damage:0,criticalDamage:0,weaponSequence};
 g.smiteAttackContinuation=undefined;
 return true;
}
function continueSmiteAttack(g:Game,rng:RNG):boolean{
 const continuation=g.smiteAttackContinuation,e=g.enemy;
 if(!continuation)return false;
 if(!e||g.phase!=='combat'||g.hero.hp<=0||continuation.round!==e.round||continuation.combatId!==(isClassCombat(g)?g.pilot!.combatSerial:0))throw new RangeError('Stale Smite attack continuation');
 const p=continuation.pending;
 const attacks=[{...p,target:continuation.target,follow:p.weaponSequence?.follow},...(p.secondAttack?[{...p.secondAttack,target:continuation.target,follow:undefined}]:[]),...(p.followUp?[{...p.followUp,target:p.followUp.target,follow:p.followUp.kind}]:[])];
 while(continuation.nextAttack<attacks.length){
  const choice=smiteRetargetChoice(g);if(choice){narrate(g,choice.reason.ru,choice.reason.en);return true;}
  const index=continuation.nextAttack++,attack=attacks[index];if(continuation.retarget?.index===index)attack.target=continuation.retarget.target;g.combatTarget=attack.target;
  const target:Enemy|NonNullable<Enemy['minion']>|undefined=attack.target==='minion'?e.minion:e;if(!target||target.hp<=0)continue;
  if(index===1&&!continuation.retarget&&target.prone&&['VANGUARD','STRIKER'].includes(g.config.archetype)&&e.zone===0&&p.secondAttack){
   const second=p.secondAttack;
   if((second.advantage??p.advantage)<0)attack.face=second.rawFaces![0];
   else if((second.advantage??p.advantage)===0&&second.reserveFace!==undefined){second.rawFaces!.push(second.reserveFace);attack.face=Math.max(...second.rawFaces!);}
  }
  const redirected=continuation.retarget?.index===index?continuation.retarget:undefined;
  if(redirected){consumeClassAttackAdvantage(g);if(target.actor)target.actor.distracted=false;g.buffs.light=false;if(g.masteryState.vexTarget===g.combatTarget)g.masteryState.vexTarget=null;}
  const mode=redirected?.advantage??p.advantage;
  const beforeHp=target.hp,meleeHit=meleeWeapon(g)&&e.zone===0,result=resolveAttack(attack.face,p.bonus,redirected?.dc??(attack.follow?target.ac:p.dc));
  const seq=p.weaponSequence;
  const damageRng:RNG=(lo,hi)=>{
   const value=bounded(rng,lo,hi);
   if(g.lastRoll)appendPurposeDie(g.lastRoll,hi,value,'damage');
   return value;
  };
  if(seq&&result.hit){
   attack.damage=seq.sides===1?1:dice(damageRng,seq.count,seq.sides);
   attack.criticalDamage=seq.sides===1||!result.critical?0:dice(damageRng,seq.count,seq.sides);
   if(!attack.follow&&activeMastery(g)==='cleave'&&e.minion?.adjacentToMain&&e.minion.hp>0&&e.hp>0)
    seq.cleaveTarget=g.combatTarget==='main'?'minion':'main';
  }
  const extra=result.hit&&!attack.follow?classWeaponHitBonus(g,damageRng,result.critical,weaponAbility(g))+classSneakAttackDamage(g,damageRng,{critical:result.critical,finesseOrRanged:!meleeWeapon(g)||Boolean(equippedWeapon(g)?.finesse),advantage:mode>0,disadvantage:mode<0,allyWithin5Ft:false,...(continuation.readied?{turnId:`enemy:${e.round}:${continuation.readied.after}`}:{})}):0;
  const mark=result.hit?classHuntersMarkHitDamage(g,damageRng,result.critical):0;
  const damage=result.hit?damageEnemy(g,attack.damage+extra+(attack.follow?0:hitModifier(g)+(redirected&&g.combatTarget!=='main'?0:e.mark||0))+(result.critical?attack.criticalDamage:0)):0;
  if(mark)classHost.damageEnemy(g,mark,'force');
  if(result.hit&&!attack.follow&&target.hp>0){const hex=classHexHitDamage(g,damageRng,result.critical);if(hex)classHost.damageEnemy(g,hex,'necrotic');}
  const mastery=activeMastery(g);
  if(!attack.follow&&mastery){const effect=resolveWeaponMastery({mastery,hit:result.hit,damage,abilityModifier:modifier(g.hero.stats[weaponAbility(g)]),proficiency:proficiency(g.hero.level),targetConSave:mastery==='topple'&&result.hit?d20(rng)+targetSaveBonus(g,'con'):undefined});if(effect.grazeDamage)damageEnemy(g,effect.grazeDamage);if(effect.vex){g.masteryState.vexTarget=g.combatTarget;g.masteryState.vexExpiry=e.round+1;}if(effect.sap)target.sapped=true;if(effect.slowFeet)target.slowed=10;if(effect.prone)target.prone=true;if(effect.pushFeet&&target===e){const zone=Math.min(2,e.zone+1);moonbeamEnemyMove(g,'main',zone,rng,classHost);e.zone=zone;hydrateSoloGrid(g);}}
  if(attack.follow==='nick')g.masteryState.nickUsed=true;else if(attack.follow==='cleave')g.masteryState.cleaveUsed=true;
  const dealt=beforeHp-target.hp;narrate(g,dealt>0?`Ваш удар наносит ${dealt} урона.`:result.hit?'Атака попадает.':'Атака не пробивает защиту.',dealt>0?`Your strike deals ${dealt} damage.`:result.hit?'Your attack hits.':'Your attack fails to pierce the defense.');
  if(!continuation.readied&&result.hit&&target.hp>0&&meleeHit)openClassSmiteWindow(g,result.critical);
  if(!continuation.readied&&result.hit&&target.hp>0)openClassEnsnaringWindow(g,result.critical);
  if(g.classCombat?.smiteWindow)return true;
 }
 if(nextWeaponRoll(g,rng,continuation))return true;
 g.combatTarget=continuation.target;g.smiteAttackContinuation=undefined;
 if(battleWon(g))victory(g);else if(continuation.readied){g.soloReadyContinuation=undefined;continueEnemyTurn(g,rng,continuation.readied);}else if(!finishClassMainAction(g,rng,classHost))endTurn(g,rng);
 return true;
}
function resolve(g:Game,rng:RNG){
 const p=g.pending!;g.pending=undefined;
 g.lastRoll=readRoll(g,p);
 const burst=g.classCombat?.pending?.fireballBurst;
 if(burst?.dice.length){g.lastRoll.dice=burst.dice.map(value=>({sides:6,value}));g.lastRoll.dicePurposes=burst.dice.map(()=>'damage');}
 const {total,success,bonus:rollBonus}=g.lastRoll;
 if(!g.classCombat?.pending?.fireballBurst)narrate(g,`${p.label}: ${p.face} ${rollBonus>=0?'+':''}${rollBonus} = ${total} / ${p.dc}. ${success?'Успех.':'Осложнение.'}`,`${p.label}: ${p.face} ${rollBonus>=0?'+':''}${rollBonus} = ${total} / ${p.dc}. ${success?'Success.':'Complication.'}`);
 if(p.kind==='crossing:athletics'||p.kind==='crossing:acrobatics'){
  finishLiquidLanding(g,rng,p.kind==='crossing:athletics'?'athletics':'acrobatics');return;
 }
 if(resolveBladeTrap(g,p.kind,total,success,rng,bladeTrapHost))return;
 if(p.kind==='market:haggle'||p.kind==='market:steal'){tradeAction(g,p.kind,total);return}
 if(p.kind.startsWith('class:')){resolveClassCombatPending(g,p,rng,classHost);return}
 if(p.kind.startsWith('support:')){resolveSupport(g,p,rng);return;}
 if(p.kind==='attack'||p.kind==='readied-attack'||p.kind==='skill'){
 const e=g.enemy!;const initialTarget=enemyTarget(g);const beforeHp=initialTarget.hp;const hit=resolveAttack(p.face,p.bonus,p.dc).hit;if(p.kind==='skill'){
 if(g.config.strictDnd2024&&(hit||g.config.archetype==='SUPPORT'||g.config.archetype==='SPECIALIST')){
  p.damage=dice(rng,2,6);p.criticalDamage=hit&&p.face===20?dice(rng,2,6):0;
 }
 g.hero.resource--;if(hit||g.config.archetype==='SUPPORT'||g.config.archetype==='SPECIALIST')shards(g,cls(g).shards,p.damage+(p.face===20?p.criticalDamage:0),rng);}
 else {
  g.smiteAttackContinuation={pending:p,nextAttack:0,...(p.kind==='readied-attack'?{readied:g.soloReadyContinuation}:{}),target:g.combatTarget,combatId:isClassCombat(g)?g.pilot!.combatSerial:0,round:e.round};
  continueSmiteAttack(g,rng);return;
 }

 const dealt=beforeHp-initialTarget.hp;const result=L(g,t(dealt>0?`Ваш удар наносит ${dealt} урона.`:hit?'Способность срабатывает.':'Атака не пробивает защиту.',dealt>0?`Your strike deals ${dealt} damage.`:hit?'Your ability takes effect.':'Your attack fails to pierce the defense.'));g.chronicle.push(result);
 if(battleWon(g))victory(g);else {if(!finishClassMainAction(g,rng,classHost))endTurn(g,rng);g.gm=result+' '+g.gm;}return;
 }
 if(['combat-study','combat-search','combat-influence','hide','suppress-arena'].includes(p.kind)){if(success){if(p.kind==='suppress-arena'&&g.enemy!.minion)g.enemy!.minion.stunned=1;if(p.kind==='combat-study')g.enemy!.mark=2;if(p.kind==='combat-search')g.buffs.light=true;if(p.kind==='combat-influence'){
    // A distraction can draw attention. It cannot incapacitate or cancel a turn.
    const target=enemyTarget(g);(target.actor??=actor(g)).distracted=true;
    narrate(g,'Противник отвлечён. Ваша следующая атака получает преимущество.','The foe is distracted. Your next attack has advantage.');
   }if(p.kind==='hide'){
   const result=resolveHideAction2024(canHideHere(g),total)
   if(result.gainedInvisible){g.hideSearchDC=result.searchDcToFind;if(!g.hero.conditions.includes('Invisible'))g.hero.conditions.push('Invisible')}
  }}const result=g.gm;if(!finishClassMainAction(g,rng,classHost))endTurn(g,rng,!g.config.strictDnd2024&&p.kind==='hide'&&success);g.gm=result+' '+g.gm;return;}
 if(p.kind==='death'){
 const deathResult=deathSave(p.face,g.death,g.hero.exhaustion);
 if(deathResult.revived){heal(g,1);g.phase=g.enemy?'combat':'explore';narrate(g,'Критический успех: вы поднимаетесь с 1 ХП.','Critical success: you rise with 1 HP.');}
 else{g.death={success:deathResult.success,failure:deathResult.failure};if(g.death.failure>=3){g.phase='epilogue';g.outcome=L(g,t('Последняя звезда погасла','The last star falls'));narrate(g,'Ваша история заканчивается здесь. В летописи останутся найденные улики и спасённые вами люди. Начните новую кампанию, чтобы изменить исход.','Your story ends here. The chronicle remembers the clues you found and the lives you saved. Begin a new campaign to change the outcome.');}else if(g.death.success>=3&&g.config.strictDnd2024){g.stable=true;g.death={success:0,failure:0};g.recoveryDueAtMinute=g.minutes+bounded(rng,1,4)*60;narrate(g,g.enemy?'Вы стабильны при 0 ХП, но без сознания. Спасброски больше не нужны; самостоятельно действовать или пить зелье нельзя. Схватка не выиграна. Для продолжения нужна помощь или решение ведущего о безопасном восстановлении.':'Вы стабильны при 0 ХП и без сознания. Спасброски прекращены. Без нового урона естественное восстановление вернёт 1 ХП через 1d4 часа.',g.enemy?'You are Stable at 0 HP and Unconscious. No more death saves; you cannot act or drink a potion. This encounter is not won. Continuing requires help or a GM decision allowing safe recovery.':'You are Stable at 0 HP and Unconscious. Death saves stop. Without further damage, natural recovery restores 1 HP after 1d4 hours.');}else if(g.death.success>=3){heal(g,1);g.phase='explore';g.enemy=undefined;g.node=has(g,'prepared')?'sanctuary':'market';advance(g,60,1);narrate(g,'Вы стабилизировались. Беженцы уносят вас в укрытие; враг остаётся на своём посту.','You stabilize. Refugees carry you to shelter; the enemy remains at its post.');}}return;
 }
 advance(g,10,success?0:1);
 if(p.kind.startsWith('npc:')){const npc=g.npcs.find(n=>n.id===p.kind.slice(4))!;if(success){npc.attitude=Math.min(100,npc.attitude+30);npc.helped=true;g.reputation=Math.min(100,g.reputation+10);revealClue(g,npc.secret);milestone(g,'npc:'+npc.id,60);narrate(g,'Собеседник доверяет вам и обещает помощь. '+npc.secret.ru,'Your contact trusts you and promises aid. '+npc.secret.en);}else{npc.blockedUntil=g.minutes+1440;if(total<p.dc-5)npc.attitude=Math.max(-100,npc.attitude-20);narrate(g,'Собеседник отказывает в рискованной просьбе на сутки. Полезный слух всё ещё можно узнать простым разговором.','Your contact refuses the risky request for a day. A useful rumor is still available through conversation.');}return;}
 if(p.kind.startsWith('poi:')){const poi=g.pois.find(poi=>poi.id===p.kind.slice(4))!;poi.state='resolved';if(poi.kind==='clue'){revealClue(g,node(g).secret);if(g.node==='harbor'){milestone(g,'courier',100);g.inventory.lens=1;flag(g,'map');}}if(poi.kind==='loot'){g.inventory.potion=(g.inventory.potion||0)+1;}if(poi.kind==='rescue'){g.reputation=Math.min(100,g.reputation+(success?15:5));for(const npc of g.npcs.filter(n=>n.node===g.node))npc.attitude=Math.min(100,npc.attitude+20);g.hero.inspiration=true;}if(poi.kind==='hazard'&&success){g.clock=Math.max(0,g.clock-1);for(const f of g.fronts)if(!f.resolved)f.clock=Math.max(0,f.clock-1);}milestone(g,'poi:'+poi.id,30);narrate(g,success?'Вы разрешаете ситуацию: '+poi.title.ru+'. Результат отмечен в мире.':'Вы достигаете цели с ценой: '+poi.title.ru+'. Потерянное время усиливает угрозу.',success?'You resolve the situation: '+poi.title.en+'. The world records the result.':'You make progress at a cost: '+poi.title.en+'. Lost time strengthens the threat.');if(!success&&poi.kind==='loot')obstacleHazard(g,p.dc,'cache',rng);return;}
 if(p.kind==='improvise'){
 g.profile.exploration++;const clue=L(g,node(g).secret);if(!g.clues.includes(clue))g.clues.push(clue);
 narrate(g,node(g).secret.ru+(success?' Ваш подход раскрывает новую деталь.':' Вы находите зацепку, но теряете время: угроза растёт.'),node(g).secret.en+(success?' Your approach reveals a useful detail.':' You find a lead, but lose time: the threat advances.'));return;
 }
 if(p.kind==='search'){
 g.searched.push(g.node);revealClue(g,node(g).secret);for(const poi of g.pois.filter(p=>p.node===g.node&&p.state!=='resolved')){if(poi.state==='hidden'&&(!g.config.strictDnd2024||total>=poi.activeDC))poi.state='noticed';noticeBladeTrap(g,poi,total);}g.profile.exploration++;
 if(g.node==='harbor'){milestone(g,'courier',100);g.inventory.lens=1;flag(g,'map');}
 if(g.node==='archive'){flag(g,'weakness');g.hero.inspiration=true;}
 if(g.node==='market')g.reputation=Math.min(100,g.reputation+10);
 if(g.node==='forge')flag(g,'sabotage');if(!NODES.some(n=>n.id===g.node))milestone(g,'explored:'+g.node,70);
 if(g.node==='sanctuary')g.inventory.potion=(g.inventory.potion||0)+1;
 narrate(g,node(g).secret.ru+(success?'':' Вы теряете время: часы угроз продвинулись.'),node(g).secret.en+(success?'':' You lose time: the threat clock advances.'));return;
 }
 if(p.kind==='influence'){
 g.profile.social++;if(success){deed(g,{deedId:'evacuation:oath',category:'UPHOLD_LAW_OR_OATH',targetFactionId:'order_light',magnitude:2,isPublic:true});g.reputation=Math.min(100,g.reputation+40);milestone(g,'alliance',100);flag(g,'allied');g.inventory.charm=1;g.hero.inspiration=true;narrate(g,'{npc} отдаёт вам свою печать. Её люди придут на помощь в бою; торговцы оставляют припасы для вашей дороги.','{npc} gives you her seal. Her people will aid you in battle; merchants set aside supplies for your journey.');}else{g.socialBlockedUntil=g.minutes+1440;if(total<p.dc-5)g.reputation=Math.max(-100,g.reputation-20);narrate(g,'{npc} не готова рисковать людьми. Эта просьба закрыта на сутки; помощь припасами всё ещё заслужит доверие.','{npc} will not risk her people. This request is blocked for a day; donating supplies can still earn her trust.');}return;
 }
 if(p.kind==='sabotage'){flag(g,'sabotage');milestone(g,'sabotage',80);narrate(g,'Цепь обрывается. Шум отвлекает наместника. У вас преимущество на инициативу.','The chain snaps and distracts the warden. You have Advantage on Initiative.');if(!success)obstacleHazard(g,p.dc,'chain',rng);}
 if(p.kind==='align'){
 if(!success){
  g.alignFailures=(g.alignFailures??0)+1
  if(g.alignFailures>=3){
   narrate(g,'После третьей попытки привод заклинило. Ищите свидетельство в архиве или договоритесь с местными.','After three attempts the drive has jammed. Look for evidence in the archive or negotiate with a witness.')
   return
  }
  narrate(g,'Кольца расходятся. Механизм остановлен, а угроза растёт. Вы можете попробовать ещё раз или выбрать другой путь.','The rings slip apart. The mechanism stalls and the threat rises. Try again or choose another route.');
  return;
 }
 flag(g,'aligned');milestone(g,'aligned',170);g.clock=Math.max(0,g.clock-1);g.hero.inspiration=true;narrate(g,'Кольца совпадают. Угроза замедляется; вы получаете опыт и новый путь к её источнику.','The rings align. The threat slows; you gain experience and another route to its source.');}
}
function genericTimedRest(_source:Game,text:string|undefined){return text!==undefined&&timedRestMinutes(text)!==undefined}
function finishLiquidLanding(g:Game,rng:RNG,skill?:'athletics'|'acrobatics'){
 const damage=liquidLanding(g,rng,skill);
 if(damage>0){
  damageHero(g,damage,rng,'bludgeoning');
  if(!g.hero.conditions.includes('Prone'))g.hero.conditions.push('Prone');
 }
 if(g.hero.hp>0){
  narrate(g,`Падение в воду · дробящий урон до сопротивлений — ${damage}. У самого берега под ногами каменная отмель.`,`Fall into water · ${damage} Bludgeoning damage before resistance. A stone shelf lies just below the surface by the quay.`);
 }
}
export function act(source:Game,id:string,text?:string,rng:RNG=secure):Game{
 requireSettledHitPoints(source);
 if(id==='say'){
 if(genericTimedRest(source,text))return act(source,source.longRest?'rest:continue':'long-rest',text,rng);
 if(source.pending)throw new Error('Resolve the pending roll first');
 const words=(text||'').trim().toLocaleLowerCase();if(!words||words.length>500)throw new Error('Describe one available action');
 const choices=actions(source);const exact=choices.find(a=>a.id===words);
 if(exact)id=exact.id;else {
 const patterns:[RegExp,string][]=[
 [/с разбег|running jump/,'crossing:running'],[/прыг.*с места|standing jump/,'crossing:standing'],
 [/прыг.*в воду|drop into the water/,'crossing:drop'],[/акробат|acrobatics/,'crossing:acrobatics'],
 [/атлетик|athletics/,'crossing:athletics'],[/без реакции|without reacting/,'crossing:decline'],
 [/осмотр.*коротк|inspect.*shortcut/,'crossing:inspect'],[/атак|attack|удар|strike/,'attack'],[/эликсир|зель|potion|elixir/,'potion'],[/исслед|осмотр|search|inspect|изуч/,'search'],[/укры|уклон|dodge|cover|guard/,'guard'],[/поговор|talk|listen/,'talk'],[/убед|influence|persuad/,'influence'],[/отдых|rest/,'short-rest'],[/умени|skill|cast/,'skill']];
 const intended=affirmativeIntentText(words);if(!intended&&hasIntentNegation(words)){
  const g=structuredClone(source);g.version++;
  narrate(g,'Хорошо, пропустим это. Что сделаете вместо этого?','Understood. What would you like to do instead?');
  return g;
 }
 const match=patterns.find(([re,key])=>re.test(intended)&&choices.some(a=>a.id===key));if(!match){
 if(/(?:give|grant|spawn|set|add|выдай|создай|добавь|установи|дай)\s.*(?:gold|item|hp|xp|золот|предмет|уров|здоров|монет)|(?:ignore|игнорируй).*(?:rules|правил)/i.test(words))throw new Error('Descriptions cannot grant items or change rules');
 if(source.enemy||source.phase==='death'||source.phase==='epilogue'||crossingView(source)||source.bastionOpen||source.frontier?.chase?.status==='ongoing')throw new Error('Choose an available action');
 const g=structuredClone(source);g.version++;queue(g,'improvise',t('Импровизация','Improvised approach'),14,Math.max(bonus(g,'int'),bonus(g,'wis'),bonus(g,'dex')),rng);return g;
 }id=match[1];
 }
 }
 if(!actions(source).some(a=>a.id===id))throw new Error(`Action unavailable: ${id}`);
 if(id==='restart')return createGame(source.config,rng);
 const g=structuredClone(source);ensureHeroPurse(g.hero);g.version++;
 if(id==='bastion:open'||id==='bastion:close'){g.bastionOpen=id==='bastion:open';g.lastRoll=undefined;return g;}
 if(id.startsWith('journey:')&&actJourney(g,id,rng))return g;
 if(actCampaignFrontier(g,id,rng))return g;
 if(id.startsWith('crossing:')){
  const x=g.crossing!;g.lastRoll=undefined;
  if(id==='crossing:inspect'){
   x.kind='jump';narrate(g,'За проломом галерея к архиву. Восемь футов до края, двадцать вниз до воды. На этой стороне есть место для разбега.','The gallery leads to the archive. The gap is eight feet across, twenty above the water. There is room for a run-up.');
  }else if(id==='crossing:detour'){
   x.kind='nearby';narrate(g,'Вы вернулись на набережную. Обычные пути открыты.','You return to the quay. The usual routes remain open.');
  }else if(id==='crossing:drop'){
   x.kind='fall';narrate(g,'Вы летите к воде. Как войдёте в неё?','You drop toward the water. How do you enter it?');
  }else if(id==='crossing:decline')finishLiquidLanding(g,rng);
  else if(id==='crossing:athletics'||id==='crossing:acrobatics'){
   const athletics=id==='crossing:athletics';
   queue(g,id,athletics?t('Вход в воду · Атлетика','Water entry · Athletics'):t('Вход в воду · Акробатика','Water entry · Acrobatics'),15,checkBonus(g,athletics?'athletics':'acrobatics'),rng);
  }else{
   const cost=jumpRoute(g,id==='crossing:running');
   g.node=x.to;if(!g.visited.includes(x.to))g.visited.push(x.to);
   advance(g,x.routeMinutes,0,rng);noticePOIs(g,true);
   narrate(g,`Вы преодолели пролом, затратив ${cost} фт движения. `+node(g).desc.ru,`You clear the gap using ${cost} ft of movement. `+node(g).desc.en);
  }
  return g;
 }
 if(g.shieldWindow){resolveShield(g,id,rng,g.shieldWindow);return g;}
 if(g.deflectWindow&&id.startsWith('reaction:shield:')){const w=g.deflectWindow;g.deflectWindow=undefined;resolveShield(g,id,rng,w);return g;}
 if(g.deflectWindow){resolveDeflect(g,id,rng,g.deflectWindow);return g;}
 if(id==='ready:cancel'){g.readyDeclaration=undefined;return g;}
 if(id==='ready:after-main'||id==='ready:after-minion'){
  g.readyDeclaration=undefined;g.soloReadied={trigger:id==='ready:after-main'?'main':'minion',target:g.combatTarget,round:g.enemy!.round};g.ready=true;
  narrate(g,'Атака подготовлена к объявленному триггеру до начала вашего следующего хода. Реакция пока не потрачена.','Attack readied for the declared trigger until your next turn starts. Reaction is not spent yet.');
  if(!finishClassMainAction(g,rng,classHost))endTurn(g,rng);return g;
 }
 if(id==='ready-ignore'){const window=g.soloReadyWindow!;g.soloReadyWindow=undefined;continueEnemyTurn(g,rng,window.continuation);return g;}
 if(id==='ready-release'){
  const window=g.soloReadyWindow!;g.combatTarget=window.target;g.soloReadyContinuation=window.continuation;g.soloReadyWindow=undefined;g.soloReadied=undefined;g.ready=false;g.reactionUsed=true;
 }
 if(id==='roll'){resolve(g,rng);return g;}
 if(id.startsWith('smite-retarget:')){
  const choice=smiteRetargetChoice(g),continuation=g.smiteAttackContinuation;if(!choice||!continuation)throw new RangeError('No remaining attack to retarget');
  if(id==='smite-retarget:decline'){
   continuation.pending.weaponSequence=undefined;
   continuation.nextAttack=1+Number(Boolean(continuation.pending.secondAttack))+Number(Boolean(continuation.pending.followUp));
  }
  else {if(!choice.allowed||id!==`smite-retarget:${choice.target}`)throw new RangeError('Remaining attack target unavailable');continuation.retarget={index:continuation.nextAttack,target:choice.target,dc:choice.dc!,advantage:choice.advantage!};}
  continueSmiteAttack(g,rng);return g;
 }
 if(id.startsWith('class:')&&queueClassCombatAction(g,id,rng,classHost)){
  if(classHasConcentration(g))clearCampaignRitualConcentration(g);
  if(id.startsWith('class:aim:fireball:'))clearHide(g);
  return g;
 }
 if(['skill','cure','healing-word','combat-influence','move','dash'].includes(id))clearHide(g)
 if(id==='reveal-roll'){
  const p=g.pending!;p.revealed=true;g.lastRoll=readRoll(g,p);
  g.gm=L(g,t('Оставить результат или потратить Вдохновение и перебросить одну кость? Новый бросок станет окончательным.','Keep this result or spend Inspiration to reroll one die? You must use the new roll.'));
  return g;
 }
 if(id==='accept-roll'){resolve(g,rng);return g;}
 if(id==='inspiration-reroll'||id==='inspiration-reroll:2'){
  const p=g.pending!,index=id.endsWith(':2')?1:0;
  const faces=[...(p.rawFaces??[p.face])];faces[index]=bounded(rng,1,20);
  p.rawFaces=faces;p.face=p.advantage<0?Math.min(...faces):Math.max(...faces);
 p.purpose='inspiration';
  g.hero.inspiration=false;
  resolve(g,rng);
  return g;
 }
 if(id==='attack'||id==='skill'||id==='ready-release'){
 const e=g.enemy!;if(!isClassCombat(g)&&g.config.archetype==='SUPPORT'){queueSupport(g,id==='skill'?'cure':'sacred',rng);return g;}if(g.config.archetype==='VANGUARD'&&id==='skill'){g.hero.resource--;g.bonusUsed=true;g.role.rageRounds=10;narrate(g,'Вы впадаете в боевой транс: сопротивление физическому урону и +2 к ближнему урону Силой. Основное действие сохранено.','You enter a battle trance: physical damage resistance and +2 Strength melee damage. Your main action remains.');return g;}const melee=meleeWeapon(g);classWeaponAttackBegan(g);
 // Hide benefits the opening attack. Recompute later attacks without this source of Invisible.
 const hiddenBefore=g.hideSearchDC!==undefined;
 clearHide(g);
 const conditionMode=attackAdvantage(g.hero.conditions as Condition[],[...(e.stunned?['Stunned' as Condition]:[]),...(enemyTarget(g).prone?['Prone' as Condition]:[]),...(soloRestrained(g,g.combatTarget)?['Restrained' as Condition]:[])],{distanceFeet:e.zone===0?5:e.zone===1?20:50});const aim=consumeClassAttackAdvantage(g);
 const vision=attackContext(g);
 const persistent=!vision.seen||classAttackAdvantages(g,weaponAbility(g)).reckless||conditionMode.advantage;
 const advantage=aim||hiddenBefore||actor(g).distracted||g.buffs.light||persistent||(g.masteryState.vexTarget===g.combatTarget&&g.masteryState.vexExpiry>=e.round);const disadvantage=!vision.sees||conditionMode.disadvantage||(melee&&e.zone===2)||(!melee&&e.zone===0);const adv=advantage===disadvantage?0:advantage?1:-1;g.buffs.light=false;const focused=enemyTarget(g);if(focused.actor)focused.actor.distracted=false;g.masteryState.vexTarget=null;
 queue(g,id==='ready-release'?'readied-attack':id,id==='skill'?cls(g).skill:id==='ready-release'?t('Подготовленная атака','Readied Attack'):t('Атака','Attack'),enemyTarget(g).ac+(vision.cover.acBonus??0),attackModifier(g),rng,adv,persistent===disadvantage?0:persistent?1:-1);return g;
 }
 if(['guiding-bolt','healing-word','faith','spiritual-weapon','spiritual-strike','spirit-guardians'].includes(id)){queueSupport(g,id,rng);return g;}
 if(id==='second-wind'){g.role.secondWind--;g.bonusUsed=true;heal(g,recordEffectRoll(g,'healing',L(g,t('Второе дыхание','Second Wind')),rng,r=>bounded(r,1,10)+g.hero.level));narrate(g,'Второе дыхание возвращает силы; основное действие сохранено.','Second wind restores your strength; your main action remains.');return g;}
 if(id==='stable-recovery'){if(!g.stable||g.enemy||g.recoveryDueAtMinute===undefined)throw new Error('Natural recovery unavailable');advance(g,Math.max(0,g.recoveryDueAtMinute-g.minutes));heal(g,1);g.phase='explore';narrate(g,'Естественное восстановление возвращает 1 ХП. Вы приходите в сознание там же, где упали.','Natural recovery restores 1 HP. You regain consciousness where you fell.');return g;}
 if(id==='death-save'){queue(g,'death',t('Спасбросок от смерти','Death saving throw'),10,-2*g.hero.exhaustion,rng);return g;}
 if(id==='target-main'||id==='target-minion'){g.combatTarget=id==='target-minion'?'minion':'main';narrate(g,'Вы выбираете новую цель.','You choose a new target.');return g;}
 if(id==='suppress-arena'){queue(g,'suppress-arena',t('Подавление арены','Arena suppression'),g.enemy!.saveDC,Math.max(checkBonus(g,'investigation'),checkBonus(g,'acrobatics')),rng);return g;}
 if(id==='study'||id==='combat-search'||id==='combat-influence'||id==='hide'){const skill:Skill=id==='study'?'investigation':id==='combat-search'?'perception':id==='combat-influence'?'persuasion':'stealth';if(id==='combat-influence'){const target=enemyTarget(g);(target.actor??=actor(g)).influenced=true}queue(g,id==='study'?'combat-study':id,t('Тактическая проверка','Tactical check'),id==='combat-influence'?distraction(g).dc:id==='hide'?15:14,checkBonus(g,skill),rng,id==='combat-search'&&visualCheck(g).disadvantage?-1:0);return g;}
 if(id==='dash'){if(moonbeamHeroMove(g,0,rng,classHost)){g.classCombat!.moonbeamResume={kind:'hero-move',zone:0,endTurn:true,guard:false};return g;}if(g.hero.hp<=0)return g;shiftHeroFrame(g,5-[5,20,50][g.enemy!.zone]);g.enemy!.zone=0;g.movementUsed=true;hydrateSoloGrid(g);endTurn(g,rng);return g;}
 if(id==='disengage'){if(moonbeamHeroMove(g,1,rng,classHost)){g.classCombat!.moonbeamResume={kind:'hero-move',zone:1,endTurn:true,guard:true};return g;}if(g.hero.hp<=0)return g;shiftHeroFrame(g,20-[5,20,50][g.enemy!.zone]);g.enemy!.zone=1;g.movementUsed=true;hydrateSoloGrid(g);endTurn(g,rng,true);return g;}
 if(id==='ready'){g.readyDeclaration=true;narrate(g,'Назовите наблюдаемый триггер для подготовленной реакции. Действие будет потрачено после выбора.','Choose a perceivable trigger for the prepared reaction. Your Action is spent after this choice.');return g;}
 if(id==='help'){g.buffs.light=true;endTurn(g,rng);return g;}
 if(id==='recover'){if(!g.config.strictDnd2024)g.hero.conditions=g.hero.conditions.filter(c=>!['Stunned','Paralyzed','Incapacitated'].includes(c));endTurn(g,rng);return g;}
 if(id==='guard'){g.profile.tactics++;endTurn(g,rng,true);return g;}
 if(id==='move'){const leaving=g.enemy!.zone===0;if(leaving&&!classTurnDefense(g).disengaging){
  const e=g.enemy!;
  enemyPacket(g,e.damage,e.bonus,rng,'physical',L(g,e.name),{after:'opportunity',guard:false,controlled:false});
  if(g.deflectWindow||g.shieldWindow||g.phase==='death')return g;
 }const zone=leaving||g.enemy!.zone===2?1:0;if(moonbeamHeroMove(g,zone,rng,classHost)){g.classCombat!.moonbeamResume={kind:'hero-move',zone,endTurn:false,guard:false};return g;}if(g.hero.hp<=0)return g;shiftHeroFrame(g,[5,20,50][zone]-[5,20,50][g.enemy!.zone]);g.enemy!.zone=zone;g.profile.tactics++;g.movementUsed=true;hydrateSoloGrid(g);narrate(g,'Вы меняете позицию, сохраняя основное действие.','You reposition while keeping your main action.');return g;}
 if(id==='flee'){clearHide(g);g.enemy=undefined;g.phase='explore';g.node=g.node==='spire'?'sanctuary':'market';if(g.node==='market')enterMarket(g,()=>bounded(rng,1,4));advance(g,30,1);narrate(g,'Вы отступаете в укрытие. Враг восстановит силы до следующей встречи.','You retreat to shelter. The enemy will recover before your next encounter.');return g;}
 if(id==='potion'){g.shortRestDiceAvailable=false;campaignMarketConsume(g,'potion');if(g.enemy)g.potionsUsed++;heal(g,recordEffectRoll(g,'healing',L(g,t('Зелье лечения','Potion of Healing')),rng,r=>rollDiceNotation('2d4+2',{rng:r}).total));g.bonusUsed=Boolean(g.enemy);narrate(g,'Эликсир возвращает силы.','The elixir restores your strength.');return g;}
 if(id.startsWith('equip:')){const item=id.slice(6);const slot=ITEMS[item as keyof typeof ITEMS].slot;g.equipped=g.equipped.filter(k=>ITEMS[k as keyof typeof ITEMS].slot!==slot);g.equipped.push(item);narrate(g,`Вы надеваете ${L(g,ITEMS[item as keyof typeof ITEMS].name)}.`,`You equip ${L(g,ITEMS[item as keyof typeof ITEMS].name)}.`);return g;}
 if(beginBladeTrapAction(g,id,rng,bladeTrapHost))return g;
 if(id.startsWith('poi:')){const poi=g.pois.find(p=>p.id===id.slice(4))!;queue(g,'poi:'+poi.id,poi.title,poi.activeDC,poi.kind==='rescue'?checkBonus(g,'medicine'):Math.max(checkBonus(g,'investigation'),checkBonus(g,'perception')),rng);return g;}
 if(id.startsWith('talk-npc:')){const npc=g.npcs.find(n=>n.id===id.slice(9))!;npc.talked=true;npc.attitude=Math.min(100,npc.attitude+5);revealClue(g,npc.secret);g.profile.social++;narrate(g,npc.name.ru+': '+npc.secret.ru,npc.name.en+': '+npc.secret.en);return g;}
 if(id.startsWith('influence-npc:')){const npc=g.npcs.find(n=>n.id===id.slice(14))!;queue(g,'npc:'+npc.id,t('Социальная проверка','Social check'),Math.max(15,npc.intelligence),checkBonus(g,'persuasion'),rng,npc.attitude>=30?1:npc.attitude<=-30?-1:0);return g;}
 if(id==='retire'){g.phase='epilogue';g.outcome=L(g,t('Хроника открытого мира','Chronicle of an open world'));narrate(g,'Вы передаёте свою историю летописцу. Мир продолжает жить за последней страницей.','You entrust your story to a chronicler. The world lives on beyond the final page.');return g;}
 if(id.startsWith('explore:')){const direction=id.slice(8);const idNew='path-'+g.graph.length+'-'+direction;const parent=node(g);const name=t('Неизведанный предел '+g.graph.length,'Uncharted reach '+g.graph.length);const side:MapNode={id:idNew,role:'branch',name,desc:t('За знакомыми тропами видны следы недавнего бегства. На перекрёстке мерцает забытый сигнальный огонь; отсюда можно идти дальше в любом направлении.','Beyond familiar trails lie signs of a hurried escape. A forgotten signal flickers at the crossroads; from here you can venture in any direction.'),secret:structuredClone(g.secrets.find(s=>!s.revealed)?.text||parent.secret),poi:t('Следы и заброшенный пост','Tracks and an abandoned outpost'),links:[parent.id,...(finalAvailable(g)?['spire']:[])]};parent.links.push(idNew);g.graph.push(side);createPOIs(g,side.id,false);g.node=idNew;g.visited.push(idNew);advance(g,journeyTravelMinutes(g,idNew,scope(g)==='oneshot'?15:45),0,rng);noticePOIs(g,true);milestone(g,'path:'+idNew,scope(g)==='oneshot'?30:40);narrate(g,side.desc.ru,side.desc.en);return g;}
 if(id.startsWith('travel:')){const target=id.slice(7),duration=journeyTravelMinutes(g,target);noteRestExertion(g,duration);g.node=target;if(g.node==='market')enterMarket(g,()=>bounded(rng,1,4));if(!g.visited.includes(g.node))g.visited.push(g.node);advance(g,duration,0,rng);noticePOIs(g,true);g.phase='explore';narrate(g,node(g).desc.ru,node(g).desc.en);return g;}
 if(id==='light:lamp'){
  placeLamp(g);noticePOIs(g);narrate(g,'Масло вспыхивает на фитиле. В радиусе 15 футов свет яркий, ещё на 30 футов — тусклый.','The wick catches. The lamp casts Bright Light for 15 feet, then Dim Light for another 30.');return g;
 }
 if(id==='light:recover'){takeSpentLamp(g);narrate(g,'Пустая лампа снова в рюкзаке.','The empty lamp is back in your pack.');return g;}
 if(id==='light:torch'){
  campaignMarketConsume(g,'torch');
  const lights=(g.environment??={}).lights??={};
  lights[g.node]={kind:'torch',expiresAt:g.minutes+60,brightFt:20,dimFt:20};
  noticePOIs(g);narrate(g,'Вы поставили горящий факел. Он освещает это место на час.','You place a lit torch here. It burns for one hour.');return g;
 }
 if(id==='search'){queue(g,'search',t('Исследование','Search'),13,g.config.strictDnd2024?checkBonus(g,'perception'):Math.max(checkBonus(g,'perception'),checkBonus(g,'investigation'))+(g.equipped.includes('lens')?2:0)+(g.config.archetype==='SPECIALIST'&&!g.config.classId?2:0)+(has(g,'utility')?2:0),rng,visualCheck(g).disadvantage?-1:0);return g;}
 if(id==='talk'){flag(g,'ilara-talk');g.profile.social++;revealClue(g,node(g).secret);narrate(g,'{npc} просит о помощи и показывает путь.','{npc} asks for help and points out a route.');return g;}
 if(id==='influence'||id==='market:haggle'){
  const shop=id==='market:haggle',check=shop?haggle(g,0):influence(g,0)
  queue(g,id,shop?t('Торг с купцом','Haggle'):t('Влияние на {npc}','Influence {npc}'),check.dc,checkBonus(g,'persuasion'),rng,check.advantageState==='Advantage'?1:check.advantageState==='Disadvantage'?-1:0);return g
 }
 if(id==='market:steal'){queue(g,id,t('Ловкость рук','Sleight of Hand'),12,checkBonus(g,'sleightOfHand'),rng);return g}
 if(id==='donate'){deed(g,{deedId:'evacuation:fund',category:'CHARITY_OR_SACRIFICE',targetFactionId:'order_light',magnitude:2,isPublic:true});spendHeroCopper(g.hero,1500);g.reputation=Math.min(100,g.reputation+40);flag(g,'donated');milestone(g,'alliance',100);flag(g,'allied');g.inventory.charm=1;g.hero.inspiration=true;narrate(g,'Ваша помощь говорит громче обещаний. {npc} даёт печать и отправляет людей поддержать вас.','Your help speaks louder than promises. {npc} gives you her seal and sends people to support you.');return g;}
 if(id.startsWith('market:')){
  if(!id.startsWith('market:equip:')&&!g.society?.stocked)enterMarket(g,()=>bounded(rng,1,4))
  tradeAction(g,id);return g
 }
 if(id==='pledge:order_light'||id==='pledge:merchants'||id==='pledge:shadow_guild'){
  const patron=id==='pledge:order_light'?'order_light':id==='pledge:merchants'?'merchants':'shadow_guild'
  const light=patron==='order_light',neutral=patron==='merchants'
  deed(g,{deedId:'market:patron',category:light?'RESCUE_OR_MERCY':neutral?'PRAGMATIC_DEAL':'DARK_PACT_OR_FORBIDDEN',
   targetFactionId:patron,magnitude:3,isPublic:!neutral})
  g.society!.patron=patron
  if(light)narrate(g,'Беженцы в безопасности. У башни вас встретит рыцарь Ордена с зельем и защитным оберегом.','The refugees are safe. An Order knight will bring a potion and a protective ward to the spire.')
  else if(neutral)narrate(g,'Купцы спрятали в накладной схему башни. Защита ритуала ослабнет к вашему приходу.','A manifest conceals the plans of the spire. The ritual defences will be weaker when you arrive.')
  else narrate(g,'Знак теней проступает на ладони. Гильдия обещает защиту у башни, но Орден видел вашу присягу.','A shadow mark appears on your palm. The guild will protect you at the spire, but the Order saw you swear.')
  return g
 }
 if(id==='fight'||id==='boss'){startFight(g,id==='boss',rng);return g;}
 if(id==='sabotage'||id==='align'){queue(g,id,id==='align'?t('Настройка машины','Align engine'):t('Саботаж крана','Crane sabotage'),14,Math.max(bonus(g,'int'),bonus(g,'dex')),rng);return g;}
 if(id==='prepare'){flag(g,'prepared');milestone(g,'prepared',150);g.inventory.cloak=1;g.inventory.potion+=2;g.hero.supplies+=2;if(g.config.archetype!=='SUPPORT')g.hero.resource=g.hero.maxResource;g.hero.inspiration=true;narrate(g,'Вы принимаете плащ хранителя и припасы. Наденьте доспехи и восстановите силы перед новой встречей с угрозой.','You accept the warden’s cloak and supplies. Equip your gear and recover before confronting the threat.');return g;}
 if(id==='mercy'){deed(g,{deedId:'dawn:mercy',category:'RESCUE_OR_MERCY',targetFactionId:'order_light',magnitude:3,isPublic:true});flag(g,'mercy');g.profile.social++;narrate(g,'Вы предлагаете пощаду и мирное решение. {boss} слышит предложение; угроза ещё не устранена.','You offer mercy and a peaceful resolution. {boss} hears the offer; the threat remains active.');return g;}
 if(id==='rest:hit-die'){let rested:ReturnType<typeof shortRestHealing>;recordEffectRoll(g,'hit-points',L(g,t('Кость хитов','Hit Point Die')),rng,r=>{rested=shortRestHealing(r,{hp:g.hero.hp,maxHp:g.hero.maxHp,hitDice:g.hero.hitDice,level:g.hero.level,exhaustion:g.hero.exhaustion,lastLongRestEndedAt:g.lastLongRestEndedAt??null},1,hitDieFor(g),g.hero.stats.con);return rested.hp-g.hero.hp;});g.hero.hitDice=rested!.hitDice;heal(g,rested!.hp-g.hero.hp);return g;}
 if(id==='rest:abandon'){g.longRest=undefined;narrate(g,'Привал завершён. Незавершённый долгий отдых не восстанавливает силы полностью.','The rest ends. An unfinished Long Rest grants no full recovery.');return g;}
 if(id==='short-rest'&&g.config.strictDnd2024){
  const exhaustionBefore=g.hero.exhaustion,canRecover=journeyCanRecoverExhaustion(g);
  const rested=shortRestHealing(rng,{hp:g.hero.hp,maxHp:g.hero.maxHp,hitDice:g.hero.hitDice,level:g.hero.level,exhaustion:g.hero.exhaustion,lastLongRestEndedAt:g.lastLongRestEndedAt??null},0,hitDieFor(g),g.hero.stats.con);
  g.hero.hitDice=rested.hitDice;heal(g,rested.hp-g.hero.hp);g.shortRestDiceAvailable=true;g.shortRests++;recoverRestFeatures(g,'short');advance(g,60);if(g.longRest){const complete=creditLongRestMinutes(g,60);g.longRest.segmentShortGranted=true;if(complete){completeCampaignLongRest(g,g.longRest,exhaustionBefore,canRecover);return g;}}g.phase='camp';flag(g,'rested');
  narrate(g,'Завершён час короткого отдыха. Восстановление зависит от костей хитов и умений класса.','One hour of Short Rest completed. Recovery depends on Hit Point Dice and class features.');return g;
 }
 if((id==='long-rest'||id==='rest:continue')&&g.config.strictDnd2024){
  const rest=id==='long-rest'?startCampaignLongRest(g):g.longRest!;
  const duration=timedRestMinutes(text??'')??Math.max(0,rest.requiredMinutes-rest.restedMinutes);
  const exhaustionBefore=g.hero.exhaustion,canRecover=journeyCanRecoverExhaustion(g);
  if(rest.status==='interrupted')creditLongRestMinutes(g,0);
  advance(g,duration,0,rng);
  if(rest.status==='interrupted')return g;
  if(g.hero.hp<=0||g.phase==='epilogue'){g.longRest=undefined;return g;}
  const complete=creditLongRestMinutes(g,duration);
  if(!complete){grantRestShortBenefits(g);g.phase='camp';narrate(g,'Привал на объявленный срок завершён. Долгий отдых ещё не окончен; его можно продолжить.','The declared rest period ends. The Long Rest is unfinished and can be resumed.');return g;}
  completeCampaignLongRest(g,rest,exhaustionBefore,canRecover);return g;
 }
 if(id==='short-rest'){g.hero.hitDice--;g.shortRests++;heal(g,bounded(rng,1,hitDieFor(g))+modifier(g.hero.stats.con));if(g.config.archetype==='SUPPORT')g.hero.resource=slotCount(g.role);else g.hero.resource=Math.min(g.hero.maxResource,g.hero.resource+(g.config.archetype==='VANGUARD'?1:2));g.role.secondWind=Math.min(g.hero.level>=4?3:2,g.role.secondWind+1);g.role.concentration=null;refreshWard(g);advance(g,60);g.phase='camp';flag(g,'rested');narrate(g,'За час отдыха вы переводите дух и восстанавливаете часть сил. Мир за пределами укрытия продолжает жить.','An hour’s rest lets you catch your breath and recover some strength. Beyond the shelter the world moves on.');if(!['market','sanctuary'].includes(g.node)&&d20(rng)>=17)startFight(g,false,rng,encounterStats(g,'low'));return g;}
 if(id==='long-rest'){const rest=restPolicy(g);g.lastLongRest=g.minutes;advance(g,480,1);recoverSupport(g,true);g.clock=rest.newThreatClock;if(g.society)g.society.karma.charityKarmaSinceRest=0;g.hero.supplies--;g.hero.exhaustion=Math.max(0,g.hero.exhaustion-1);g.hero.hp=g.hero.maxHp;g.hero.resource=g.hero.maxResource;g.role=roleState(g.hero.level);g.encountersSinceLongRest=0;g.shortRests=0;refreshWard(g);g.hero.hitDice=longRest({hp:g.hero.hp,maxHp:g.hero.maxHp,hitDice:g.hero.hitDice,level:g.hero.level,exhaustion:g.hero.exhaustion,lastLongRestEndedAt:null},g.minutes).hitDice;g.phase='camp';flag(g,'rested');narrate(g,'Восемь часов отдыха восстанавливают силы. Ритуал продвигается; следующий длинный отдых доступен через 16 часов.','Eight hours of rest restore your strength. The ritual advances; your next long rest is available in 16 hours.');completeFrontierLongRest(g,`long:${g.lastLongRest}:${g.minutes}`);return g;}
 throw new Error('Unhandled action');
}
export function view(g:Game):View{
 const c=cls(g);const fantasy=g.config.setting==='fantasy';const enemy=g.enemy;const h=g.hero;
 const {seed:_seed,...publicConfig}=g.config;const choices=actions(g);const recommendation=recommendBattleAction(g,choices);if(recommendation){const selected=choices.find(a=>a.id===recommendation.id)!;selected.suggested=true;selected.recommendation={reason:recommendation.reason};selected.detail=(selected.detail?selected.detail+' · ':'')+L(g,t('Совет: ','Advice: '))+recommendation.reason;choices.splice(choices.indexOf(selected),1);choices.unshift(selected);}
 return {...publicConfig,phase:g.phase,chapter:g.chapter,gm:g.gm,objective:g.phase==='epilogue'?g.outcome||L(g,t('Летопись завершена','Chronicle complete')):L(g,g.clock>=6||has(g,'front-escalated')?t('Начался штурм. Доберитесь до финального узла и остановите врага.','The assault has begun. Reach the final site and stop the enemy.'):finalAvailable(g)?t('Исследуйте мир или найдите источник текущей угрозы. Враг масштабируется под ваш уровень.','Explore the world or confront the current threat. Your enemy scales to your level.'):t('Собирайте улики и закрывайте значимые вехи; новые пути открыты в любом направлении.','Gather clues and resolve meaningful milestones; new routes open in any direction.')),
 location:L(g,node(g).name),light:L(g,t(fantasy?'Лунный свет':'Неоновая полутьма',fantasy?'Moonlight':'Neon twilight')),time:`${L(g,t('День','Day'))} ${Math.floor(g.minutes/1440)+1} · ${String(Math.floor(g.minutes/60)%24).padStart(2,'0')}:${String(Math.floor(g.minutes)%60).padStart(2,'0')}`,
 ...(g.longRest?{rest:longRestView(g)}:{}),
 ...(g.bastionOpen?{bastion:bastionView(g)}:{}),
 ...(crossingView(g)?{crossing:crossingView(g)}:{}),
 hero:{bloodied:h.hp>0&&h.hp<=Math.floor(h.maxHp/2),level:h.level,hp:h.hp,maxHp:h.maxHp,ac:heroAC(g),tempHP:g.tempHP,resource:h.resource,maxResource:h.maxResource,resourceName:g.config.archetype==='SUPPORT'?L(g,t('Ячейки','Slots'))+' '+g.role.slots.join('/') :L(g,t(fantasy?'Эфир':'Заряд',fantasy?'Aether':'Charge')),stats:{...h.stats},exhaustion:h.exhaustion,inspiration:h.inspiration,conditions:[...h.conditions],gold:heroGold(h),purse:purseView(h),supplies:h.supplies},clock:{id:'threat',name:L(g,t('Общая угроза','Overall threat')),value:g.clock,max:6},reputation:g.reputation,clues:[...g.clues],actions:choices,
 inventory:[...campaignMarketInventoryView(g),...Object.keys(g.inventory).filter(k=>g.inventory[k]>0).map(k=>({id:k,name:L(g,ITEMS[k as keyof typeof ITEMS].name)+(g.inventory[k]>1?` ×${g.inventory[k]}`:''),detail:L(g,ITEMS[k as keyof typeof ITEMS].description),equipped:g.equipped.includes(k),actionId:choices.find(a=>a.id==='equip:'+k)?.id}))],
 pois:g.pois.filter(p=>p.node===g.node&&p.state!=='hidden').map(p=>({id:p.id,title:L(g,p.title),hint:L(g,p.hint),state:p.state,actionId:choices.find(a=>a.id==='poi:'+p.id)?.id})),npcs:g.npcs.filter(n=>n.node===g.node).map(n=>({id:n.id,name:L(g,n.name),attitude:n.attitude>=30?'Friendly':n.attitude<=-30?'Hostile':'Indifferent',goal:L(g,n.goal),actionId:choices.find(a=>a.id==='talk-npc:'+n.id)?.id})),fronts:g.fronts.map(f=>({id:f.id,name:L(g,f.title),value:f.clock,max:f.max,resolved:f.resolved})),
 nodes:g.graph.map(n=>({id:n.id,name:L(g,n.name),visited:g.visited.includes(n.id),current:n.id===g.node,links:[...n.links],actionId:choices.find(a=>a.id==='travel:'+n.id)?.id})),
 ...(g.node==='market'?{npc:{name:L(g,g.config.seed?.npc.name||t('Капитан Илара','Captain Ilara')),attitude:societyView(g).factions[0].attitude}}:{}),
 ...(enemy?{enemy:{bloodied:enemy.hp>0&&enemy.hp<=Math.floor(enemy.maxHp/2),...(enemy.minion?{minion:{name:L(g,enemy.minion.name),hp:Math.max(0,enemy.minion.hp),maxHp:enemy.minion.maxHp,ac:enemy.minion.ac}}:{}),name:L(g,enemy.name),hp:Math.max(0,enemy.hp),maxHp:enemy.maxHp,phase:enemy.phase,zone:['Engaged','Near','Far'][enemy.zone],round:enemy.round,intent:L(g,enemy.intent==='nova'?t('ВСПЫШКА: укройтесь за колонной!','VOID NOVA: take cover behind a pillar!'):t('Готовит удар','Preparing a strike'))}}:{}),
 ...(g.phase==='death'?{death:{...g.death,...(g.stable?{stable:true,recoveryDueAtMinute:g.recoveryDueAtMinute}:{})}}:{}),...(g.pending&&!g.pending.revealed?{pendingRoll:{purpose:g.pending.purpose??(g.pending.kind.startsWith('trap-concentration:')?'concentration':'test'),label:g.pending.label,dc:g.pending.dc,bonus:g.pending.bonus,...(rollTest(g,g.pending)?{test:rollTest(g,g.pending)}:{})}}:{}),...(g.lastRoll?{lastRoll:{...g.lastRoll}}:{}),rules:{actionAvailable:!g.soloReadyWindow&&!g.readyDeclaration&&!g.pending&&g.phase!=='death'&&(!g.enemy||classMainActionAvailable(g)),bonusAvailable:!g.bonusUsed,reactionAvailable:!g.reactionUsed,movementAvailable:!g.movementUsed,concentration:Boolean(g.buffs.summon||g.role.concentration||classHasConcentration(g)||campaignRitualConcentration(g)),hitDice:h.hitDice,proficiency:proficiency(h.level),passivePerception:passivePerception(checkBonus(g,'perception')),initiative:g.initiative,skills:trainedSkills(g),saves:[c.key,'con']},chronicle:[...g.chronicle],...(g.outcome?{outcome:g.outcome}:{})};
}

/** Retained balance fixtures enter the exact production combat state machine. */
export function createBalanceHero(archetype:Config['archetype'],level:number,rng:RNG=secure,eliteSteps=0,config?:Partial<Config>):Game {
 if(!Number.isInteger(level)||level<1||level>8)throw new Error('Balance level outside pilot scope');
 const g=createGame({locale:'en-US',setting:'fantasy',heroName:'Balance adventurer',archetype,tone:'heroic',worldPrompt:'',lines:'',veils:'',...config},rng);levelTo(g,level);g.hero.hp=g.hero.maxHp;g.hero.resource=g.hero.maxResource;g.inventory.potion=2;refreshWard(g);g.combatCalibration=eliteSteps;
 if(!g.config.strictDnd2024&&level>=3){g.inventory.blade=1;g.equipped=g.equipped.filter(k=>k!=='starterWeapon');g.equipped.push('blade');}if(!g.config.strictDnd2024&&level>=5){g.inventory.cloak=1;g.equipped=g.equipped.filter(k=>k!=='starterArmor');g.equipped.push('cloak');}
 return g;
}
export function createBalanceEncounter(archetype:Config['archetype'],level:number,tier:'low'|'moderate'|'high'|'boss',rng:RNG=secure,eliteSteps=0):Game {
 const g=createBalanceHero(archetype,level,rng,eliteSteps);
 g.node=tier==='high'||tier==='boss'?'spire':'forge';
 startFight(g,tier==='boss',rng,encounterStats(g,tier));
 return g;
}

function applySeedInPlace(g:Game,seed:WorldSeed){
 for(const n of g.graph){const skin=seed.graph?.nodes.find(p=>p.id===n.id)||seed.nodes[n.role as keyof WorldSeed['nodes']];if(skin){n.name=structuredClone(skin.name);n.desc=structuredClone(skin.desc);n.secret=structuredClone(skin.secret);n.poi=structuredClone(skin.poi);}}
 g.fronts[0].title=structuredClone(seed.front.title);
 for(const poi of g.pois){const place=g.graph.find(n=>n.id===poi.node);if(place&&(poi.kind==='clue'||poi.kind==='hazard'))poi.title=structuredClone(place.poi);}
 g.secrets=g.graph.map(n=>({text:structuredClone(n.secret),revealed:false}));
 const contact=g.npcs.find(n=>n.id==='captain');if(contact)contact.name=structuredClone(seed.npc.name);
 for(const npc of g.npcs){npc.secret=structuredClone(g.graph.find(n=>n.id===npc.node)!.secret);const custom=seed.npcs?.find(n=>n.id===npc.id);if(custom){npc.name=structuredClone(custom.name);npc.goal=structuredClone(custom.goal);npc.secret=structuredClone(custom.secret);}}
 if(seed.secrets?.length)g.secrets=seed.secrets.map(text=>({text:structuredClone(text),revealed:false}));
 while(g.secrets.length<10)g.secrets.push({text:t('В незнакомом месте может найтись новая зацепка к текущей угрозе.','An unfamiliar place can reveal another lead to the current threat.'),revealed:false});
}
export function applyWorldSeed(source:Game,seed:WorldSeed):Game {
 const g=structuredClone(source);const revealed=new Set(g.secrets.filter(s=>s.revealed).map(s=>JSON.stringify(s.text)));
 if(seed.graph){
  const planned=validateWorldGraph(seed.graph);
  // Existing routes, discoveries and branch identities remain recoverable when reskinning an old save.
  for(const entry of planned.nodes){const existing=g.graph.find(n=>n.id===entry.id);if(existing){existing.links=[...new Set([...existing.links,...entry.links])];if(entry.lighting!==undefined)existing.lighting=entry.lighting;}else{g.graph.push(structuredClone(entry));createPOIs(g,entry.id,false);}}
 }
 g.config.seed=structuredClone(seed);applySeedInPlace(g,seed);
 for(const known of g.secrets)if(revealed.has(JSON.stringify(known.text)))known.revealed=true;
 g.version++;narrate(g,node(g).desc.ru,node(g).desc.en);return g;
}

function revealClue(g:Game,text:Text){const visible=L(g,text);if(!g.clues.includes(visible))g.clues.push(visible);const known=g.secrets.find(s=>s.text.ru===text.ru||s.text.en===text.en);if(known)known.revealed=true;}
function noticePOIs(g:Game,travel=false){
 const vision=visualCheck(g);
 if(!vision.visible)return;
 const pace=travel&&g.config.strictDnd2024?journeyCheckAdvantage(g,'perception'):0;
 const penalty=vision.disadvantage||pace<0||g.config.strictDnd2024&&g.hero.conditions.includes('Poisoned');
 const pp=passivePerception(checkBonus(g,'perception'))+(pace>0?(penalty?0:5):penalty?-5:0);
 for(const poi of g.pois.filter(p=>p.node===g.node&&p.state!=='resolved')){if(poi.state==='hidden'&&pp>=poi.passiveDC)poi.state='noticed';noticeBladeTrap(g,poi,pp);}}
function createPOIs(g:Game,id:string,start:boolean){
 const entries=start?[['satchel',t('Сумка курьера','Courier’s satchel'),'clue',8],['survivor',t('Раненый у волнолома','Wounded survivor'),'rescue',10],['cache',t('Ящик под обломками','Crate beneath the wreckage'),'loot',12],['beacon',t('Искрящий сигнальный огонь','Sparking signal beacon'),'hazard',14]]:[['trace',t('Необычные следы','Unusual tracks'),'clue',10],['cache',t('Забытый дорожный тайник','Forgotten roadside cache'),'loot',13]];
 for(const [suffix,title,kind,dc] of entries){const poi:POI={id:id+':'+suffix,node:id,title:title as Text,hint:t('Исход зависит от вашего подхода; возможны время, риск и полезная находка.','Your approach matters; time, danger, and a useful discovery are at stake.'),kind:kind as POI['kind'],passiveDC:dc as number,activeDC:kind==='rescue'?12:14,state:'hidden'};if(g.config.strictDnd2024)poi.bladeTrap=bladeTrap(poi,g.hero.level);g.pois.push(poi);}
}
function initializeWorld(g:Game){
 for(const n of g.graph)createPOIs(g,n.id,n.id==='harbor');
 const people=[['courier','harbor',t('Орин, курьер','Orin, courier'),t('Доставить предупреждение','Deliver the warning')],['captain','market',t('Капитан Илара','Captain Ilara'),t('Вывести беженцев','Evacuate the refugees')],['scholar','archive',t('Сера, архивист','Sera, archivist'),t('Сохранить знания','Preserve knowledge')],['smith','forge',t('Тор, кузнец','Tor, smith'),t('Освободить кузню','Free the forge')],['warden','sanctuary',t('Немея, смотрительница','Nemea, sanctuary warden'),t('Защитить убежище','Protect the shelter')]];
 g.npcs=people.map(([id,location,name,goal])=>({id:id as string,node:location as string,name:g.config.seed?(id==='captain'?structuredClone(g.config.seed.npc.name):t('Местный проводник: '+g.graph.find(n=>n.id===location)!.name.ru,'Local guide: '+g.graph.find(n=>n.id===location)!.name.en)):name as Text,goal:g.config.seed?t('Помочь найти путь и остановить угрозу','Help find a route and stop the threat'):goal as Text,secret:structuredClone(g.graph.find(n=>n.id===location)!.secret),attitude:id==='courier'?20:0,intelligence:12,voice:'npc_'+id,willing:['rumor'],hesitant:['aid'],unwilling:['self_harm','betray_refugees'],blockedUntil:0,talked:false,helped:false}));
 g.secrets=[...g.graph.map(n=>({text:structuredClone(n.secret),revealed:false})),...([t('Угроза растёт, пока путешественники медлят.','The threat grows while travelers delay.'),t('Союзники помогают тому, кто отвечает делом.','Allies help those who act on their promises.'),t('Реликвии защищают от пика силы антагониста.','Relics protect against the antagonist’s strongest attack.')] as Text[]).map(text=>({text,revealed:false}))];
}
export function buildHero(config:Config):Game['hero'] {return structuredClone(createGame(config).hero);}

export function requestNPC(source:Game,npcId:string,request:string,rng:RNG=secure):Game {
 requireSettledHitPoints(source);
 const npc=source.npcs.find(n=>n.id===npcId&&n.node===source.node);if(!npc||source.enemy||source.pending)throw new Error('NPC interaction unavailable');
 if(npc.unwilling.includes(request)){const g=structuredClone(source);g.version++;narrate(g,'Собеседник категорически отказывается: эта просьба против его принципов. Броска не будет.','Your contact refuses outright: this request violates their principles. No roll is made.');return g;}
 if(npc.willing.includes(request))return act(source,'talk-npc:'+npcId,undefined,rng);
 if(npc.hesitant.includes(request))return act(source,'influence-npc:'+npcId,undefined,rng);
 throw new Error('Unsupported NPC request');
}

function queueSupport(g:Game,kind:string,rng:RNG){
 const healing=kind==='cure'||kind==='healing-word';let slot=0;if(!['sacred','spiritual-strike'].includes(kind)){slot=spendSlot(g.role,kind==='spirit-guardians'?3:kind==='spiritual-weapon'?2:1);g.hero.resource=slotCount(g.role);}
 const isBonus=['healing-word','faith','spiritual-weapon','spiritual-strike'].includes(kind);
 if(healing){heal(g,recordEffectRoll(g,'healing',L(g,kind==='cure'?t('Лечение ран','Cure Wounds'):t('Лечащее слово','Healing Word')),rng,r=>rollHealingSpell(kind==='cure'?'cure-wounds':'healing-word',slot,modifier(g.hero.stats[g.config.classId==='bard'?'cha':'wis']),r).amount));if(isBonus)g.bonusUsed=true;narrate(g,'Исцеление восстанавливает силы. '+(isBonus?'Основное действие сохранено.':''),'Healing restores your strength. '+(isBonus?'Your main action remains.':''));if(!isBonus)endTurn(g,rng);return;}
 if(kind==='faith'){clearCampaignRitualConcentration(g);g.role.concentration='shield-of-faith';g.role.concentrationRounds=100;g.buffs.summon=0;g.bonusUsed=true;narrate(g,'Щит веры даёт +2 КД и занимает концентрацию.','Shield of faith grants +2 AC and occupies concentration.');return;}
 if(kind==='spirit-guardians'){clearCampaignRitualConcentration(g);g.role.concentration='spirit-guardians';g.role.concentrationRounds=100;g.buffs.summon=0;endTurn(g,rng);return;}
 if(kind==='spiritual-weapon'){clearCampaignRitualConcentration(g);g.role.concentration='spiritual-weapon';g.role.concentrationRounds=10;g.role.spiritualDice=slot-1;g.buffs.summon=0;}
 const save=kind==='sacred';const count=save?(g.hero.level>=5?2:1):kind==='guiding-bolt'?3+slot:g.role.spiritualDice;const sides=kind==='guiding-bolt'?6:8;
 const rollMode=!save&&g.buffs.light?1:0;const {face,rawFaces}=rolledFaces(rng,rollMode);if(!save)g.buffs.light=false;
 g.pending={rawFaces,kind:'support:'+kind,label:L(g,save?t('Спасбросок Ловкости врага','Enemy Dexterity save'):kind==='guiding-bolt'?t('Направляющий снаряд','Guiding bolt'):t('Духовное оружие','Spiritual weapon')),dc:save?spellSaveDC(g.hero.stats.wis,g.hero.level):enemyTarget(g).ac,bonus:save?targetSaveBonus(g,'dex'):bonus(g,'wis')+modifierTotal(g,'attackBonus'),face,damage:0,criticalDamage:0,supportFormula:{count,sides},bonusAction:isBonus,advantage:rollMode};
}
function resolveSupport(g:Game,p:Pending,rng:RNG){const e=g.enemy!;const sacred=p.kind==='support:sacred';const hit=sacred?p.face+p.bonus<p.dc:resolveAttack(p.face,p.bonus,p.dc).hit;let damage=0;if(hit){
 if(p.supportFormula){
  const {count,sides}=p.supportFormula;
  const faces=Array.from({length:count*(!sacred&&p.face===20?2:1)},()=>bounded(rng,1,sides));
  p.damage=faces.reduce((n,value)=>n+value,0);
 if(g.lastRoll){g.lastRoll.dice=faces.map(value=>({sides,value}));g.lastRoll.dicePurposes=faces.map(()=>'damage');}
 }
 damage=p.damage+(sacred?0:p.kind==='support:guiding-bolt'?0:modifier(g.hero.stats.wis))+(!sacred&&p.face===20?p.criticalDamage:0);damageEnemy(g,damage);if(p.kind==='support:guiding-bolt')g.buffs.light=true;}if(g.lastRoll)g.lastRoll.success=hit;if(p.bonusAction)g.bonusUsed=true;const text=L(g,t(hit?'Заклинание наносит '+damage+' урона.':'Противник избегает урона.',hit?'The spell deals '+damage+' damage.':'The enemy avoids the damage.'));g.gm=text;g.chronicle.push(text);if(battleWon(g))victory(g);else if(!p.bonusAction){endTurn(g,rng);g.gm=text+' '+g.gm;}}

export type Difficulty='low'|'moderate'|'high'|'boss';
function damageEnemy(g:Game,amount:number){const e=g.enemy;if(!e||amount<=0)return 0;if(g.combatTarget==='minion'&&e.minion){const before=e.minion.hp;e.minion.hp=Math.max(0,e.minion.hp-amount);if(e.minion.hp===0){e.arena=false;classTargetDropped(g,'minion');}return before-e.minion.hp;}if(!g.config.strictDnd2024&&e.phaseGateRound===e.round)return 0;const before=e.hp;if(!g.config.strictDnd2024&&e.difficulty==='boss'&&e.phase===1&&e.hp-amount<=Math.floor(e.maxHp/2)){e.hp=Math.floor(e.maxHp/2);e.phase=2;e.stunned=0;e.zone=2;e.intent='nova';e.phaseGateRound=e.round;if(e.controlPenalty){e.ac+=2;e.controlPenalty=0;}narrate(g,'Фаза II: защита ломается на половине ХП. Враг сбрасывает контроль и отступает. ВСПЫШКА НА СЛЕДУЮЩЕМ ХОДУ — ищите укрытие!','Phase II: the defense breaks at half HP. The enemy clears control and retreats. NOVA NEXT TURN — find cover!');}else e.hp=Math.max(0,e.hp-amount);if(e.hp===0)classTargetDropped(g,'main');return before-e.hp;}
export function beginEncounter(source:Game,difficulty:Difficulty,rng:RNG=secure,opening?:Game['encounterOpening']):Game{requireSettledHitPoints(source);if(source.enemy||source.pending||source.hero.hp<=0)throw new Error('Cannot start encounter now');const g=structuredClone(source);g.version++;g.flags=g.flags.filter(f=>f!=='boss'&&f!=='warden');g.phase='explore';if(!g.graph.some(n=>n.id===g.node))throw new RangeError('Unknown encounter location');if(opening)g.encounterOpening=structuredClone(opening);startFight(g,difficulty==='boss',rng,encounterStats(g,difficulty));return g;}

const directorDifficulty:Record<Difficulty, DirectorDifficulty>={low:'Low',moderate:'Moderate',high:'High',boss:'Boss'};
export function encounterSheet(g:Game){
 return combatSheetV10(g,{ac:heroAC(g),atkBonus:attackModifier(g),damageBonus:g.config.archetype==='SUPPORT'?0:hitModifier(g),attacksPerAction:attacksPerAction(g),weaponDice:mainWeapon(g)});
}
function encounterStats(g:Game,difficulty:Difficulty){
 const [main,side]=spawnEncounterV10(g.hero.level,directorDifficulty[difficulty],g.encountersSinceLongRest,[encounterSheet(g)]);
 const minion=side?{...encounterIdentity(g,'sentry'),actor:adversary('sentry',g.hero.level,side.dexMod,encounterIdentity(g,'sentry')),name:t('Сторожевой дрон / прислужник','Sentry minion'),hp:side.maxHp,maxHp:side.maxHp,ac:side.ac,bonus:side.atkBonus,damage:avgDice(side.damageDice),damageDice:side.damageDice,stunned:0,adjacentToMain:true}:undefined;
 const legendaryDice=main.role==='Boss'?{count:1,sides:6,flat:Math.floor(main.damageDice.flat/2)}:undefined;
 // Estimates inform the tactical suggestion only. Every hit rolls damageDice.
 const damage=avgDice(main.damageDice), legendaryDamage=legendaryDice?avgDice(legendaryDice):0;
 return {maxHp:main.maxHp,ac:main.ac,bonus:main.atkBonus,dexMod:main.dexMod,damageDice:main.damageDice,hasLairActionInit20:main.hasLairActionInit20,
  saveDC:13+Math.floor(g.hero.level/3),damage,cr:0,arena:Boolean(minion),difficulty,resistance:main.legendaryResistances,
  legendary:legendaryDice?1:0,legendaryDice,legendaryDamage,totalDPR:damage+legendaryDamage+(minion?.damage??0),minion};
}
function rollEnemyDamage(source:{damage:number,damageDice?:DiceSpec},rng:RNG,critical:boolean){
 // Pre-v10 saved fights stored only a budget. Use the v10 conversion exactly once.
 const {count,sides,flat}=source.damageDice??dprToDiceV10(source.damage);
 return Math.max(1,rollDiceNotation(`${count}d${sides}${flat>=0?'+':''}${flat}`,{rng,critical}).total);
}
export function applyCombatCalibration(source:Game,eliteSteps:number):Game{if(!Number.isInteger(eliteSteps)||eliteSteps<0||eliteSteps>10)throw new Error('Calibration requires 0..10 verified ten-percent steps');const g=structuredClone(source);g.combatCalibration=eliteSteps;return g;}
export function recommendBattleAction(g:Game,available:Action[]=actions(g)):{id:string,reason:string}|undefined{
 if(levelHitPointsRequired(g))return;
 const legal=(id:string)=>available.some(a=>a.id===id);const pick=(id:string,ru:string,en:string)=>legal(id)?{id,reason:L(g,t(ru,en))}:undefined;
 if(g.classCombat?.fireballAim&&available.some(a=>a.aim))return;
 if(g.smiteAttackContinuation&&legal('smite-retarget:decline')){
  const next=available.find(a=>a.id==='smite-retarget:main'||a.id==='smite-retarget:minion');
  return next?pick(next.id,'Осталась атака. Выберите следующую цель.','Choose a target for the remaining attack.')
   :pick('smite-retarget:decline','Нет доступной цели. Завершите атаку.','No target is available. End the Attack action.');
 }
 if(g.shieldWindow)return pick('reaction:take-hit','Выберите Щит или сохраните реакцию и заклинание.','Choose Shield or keep your Reaction and spell.');
 if(g.deflectWindow){
  if(g.deflectWindow.stage==='reduce')return pick('reaction:deflect','Бросьте кость для снижения урона. Фокус не требуется.','Roll to reduce damage. No Focus required.')
  const redirect=available.find(a=>a.id==='reaction:redirect:minion')??available.find(a=>a.id==='reaction:redirect:main')
  return redirect?pick(redirect.id,'Потратьте 1 очко фокуса, чтобы перенаправить удар.','Spend one Focus Point to redirect the attack.'):pick('reaction:keep-focus','Сохраните фокус.','Keep your Focus.')
 }
 if(g.pending?.revealed)return pick('accept-roll','Оставьте бросок или перебросьте одну кость.','Keep this roll or reroll one die.');if(g.pending)return pick('roll','Результат уже зафиксирован; раскройте бросок.','The result is committed; reveal the roll.');if(g.phase==='death'&&g.stable)return pick('stable-recovery','Дождитесь естественного восстановления в безопасной сцене.','Wait for natural recovery in a safe scene.');if(g.phase==='death')return pick('death-save','Сначала стабилизируйте героя.','Stabilize your hero first.');if(!g.enemy)return;
 const e=g.enemy;const healingNeeded=g.hero.hp<=Math.min(g.hero.maxHp*.5,e.damage);
 if(isClassCombat(g)){
  const first=(ids:string[])=>ids.find(legal)
  if(legal('class:paladin:divine-smite'))return pick('class:paladin:divine-smite','Попадание открывает окно кары. Решение нужно принять сейчас.','Decide on a smite now, while the hit is fresh.')
  if(g.classCombat?.smiteWindow&&legal('class:end-turn')){
   if(legal('class:ranger:ensnaring-strike')&&!classHasConcentration(g))return pick('class:ranger:ensnaring-strike','После попадания можно опутать цель. Она совершит спасбросок Силы.','After the hit you can bind the target. It makes a Strength save.')
   return pick('class:end-turn','Продолжите атаку без заклинания, сохранив бонусное действие.','Continue the attack without a spell and keep your Bonus Action.')
  }
  if(healingNeeded){
   const heal=first(['class:fighter:second-wind','class:paladin:lay-on-hands',...available.filter(a=>a.id.endsWith(':healing-word')).map(a=>a.id),'potion'])
   if(heal)return pick(heal,'Восстановите силы до следующего удара.','Recover before the next strike.')
  }
  if(e.hp>0&&e.intent==='nova'&&legal('guard'))return pick('guard','Враг готовит вспышку. Уклонитесь.','The enemy is charging a flare. Dodge.')
  // Before spending the Action, suggest a free object interaction if it
  // actually unlocks a prepared attack. Never move equipment on the player's behalf.
  if(!g.classCombat?.objectInteractionUsed&&legal('class:equipment:stow-weapon')&&
     !available.some(a=>a.id.startsWith('class:moonbeam:cast:')&&a.kind!=='danger')&&
     ['cleric','warlock','druid'].includes(g.config.classId!)){
   const preview=structuredClone(g),gear=preview.pilot?.sheet.equipment
   if(gear?.weapon&&!gear.offhand){
    if(gear.weapon==='quarterstaff'&&gear.material?.form==='quarterstaff')gear.material.access='carried'
    gear.weapon=null;gear.hands=1
    const unlocked=classCombatActions(preview).find(a=>!legal(a.id)&&(/:(guiding-bolt|sacred-flame|eldritch-blast|ice-knife)$/.test(a.id)||a.kind!=='danger'&&/^class:(moonbeam:cast|entangle):/.test(a.id)))
    if(unlocked)return pick('class:equipment:stow-weapon','Освободите руку для заклинания «'+unlocked.label+'».','Free a hand to cast '+unlocked.label+'.')
   }
  }
  // Switching to a single target can hide an available area spell. Consider
  // the legal area first. This is a recommendation, never an automatic cast.
  if(!classHasConcentration(g)){
   // Only advise destinations already adjudicated by the spell. Never
   // choose on the player's behalf or recommend catching a friendly token.
   const beam=available.find(a=>a.id.startsWith('class:moonbeam:cast:')&&a.kind!=='danger')
   if(beam)return pick(beam.id,'Луч заденет противника. Союзники вне области.','The beam hits an enemy and leaves allies clear.')
   const roots=available.find(a=>a.id.startsWith('class:entangle:')&&a.kind!=='danger')
   if(roots&&e.round===1)return pick(roots.id,'Растения могут задержать противника. Вы вне действия захвата.','The plants may restrain the enemy. The caster is exempt.')
  }
  const shatter=e.zone>0?available.find(a=>a.id.endsWith(':shatter')):undefined
  if(shatter)return pick(shatter.id,'Точка взрыва вне досягаемости героя. Гром заденет ближайших врагов.','The caster is clear of the blast. Thunder strikes nearby enemies.')
  // Do not strand an archer on the far side of total cover. Target
  // changes are free, so recommending a blocked target can loop forever.
  if(e.hp>0&&legal('target-main')&&!attackContext(g).cover.targetable&&attackContext(g,'main').cover.targetable)
   return pick('target-main','Приспешник за укрытием. Командир доступен для атаки.','The minion has Total Cover. The leader is open to attack.')
  if(e.minion&&e.minion.hp>0&&legal('target-minion')&&attackContext(g,'minion').cover.targetable)return pick('target-minion','Уберите второго нападающего.','Remove the second attacker.')
  if(meleeWeapon(g)&&e.zone>0&&legal('move')&&['fighter','monk','paladin','barbarian','rogue','bard'].includes(g.config.classId!))return pick('move','Сократите дистанцию до цели.','Close the gap before striking.')
  const boost=first(['class:warlock:hex-transfer','class:warlock:hex:str','class:rogue:steady-aim','class:barbarian:rage','class:ranger:hunters-mark-transfer',...(!classHasConcentration(g)?['class:ranger:hunters-mark']:[]),'class:fighter:action-surge','class:sorcerer:innate-sorcery','class:druid:produce-flame','class:monk:flurry-of-blows','class:monk:unarmed'])
  if(boost)return pick(boost,'Примените умение класса. Основное действие останется доступным.','Use your class feature and keep your main action.')
  const spark=first(['class:cleric:divine-spark:radiant'])
  if(spark&&!available.some(a=>a.id.endsWith(':guiding-bolt')))return pick(spark,'Цель в радиусе искры. Даже успешный спасбросок снижает урон лишь наполовину.','The target is in range. Even a successful save only halves the damage.')
  const knife=e.zone>0?available.find(a=>a.id.endsWith(':ice-knife')):undefined
  const cast=knife??available.find(a=>a.id.startsWith('class:spell:')&&/:(magic-missile|guiding-bolt|fireball)$/.test(a.id))??available.find(a=>a.id.startsWith('class:spell:')&&!/:(healing-word|cure-wounds|vicious-mockery|minor-illusion|ice-knife|shatter)$/.test(a.id))
  if(cast)return pick(cast.id,'Эта способность доступна против выбранной цели.','You can use this ability against your selected target.')
  if(g.classCombat?.moonbeam&&classHasConcentration(g)&&legal('class:end-turn'))
   return pick('class:end-turn','Можно сохранить позицию и поддерживать луч.','You can hold position and concentrate on the beam.')
  if(!legal('attack')&&!attackContext(g).cover.targetable&&e.zone>0&&legal('move'))
   return pick('move','Смените позицию, чтобы обойти укрытие.','Move to get around cover.')
  if(!legal('attack')&&meleeWeapon(g)&&e.zone>0){
   const close=first(['move','dash']);if(close)return pick(close,'Подойдите на дистанцию удара.','Move into striking range.')
  }
  if(legal('attack'))return pick('attack','Атакуйте выбранную цель оружием.','Attack your selected target with your weapon.')
  const mockery=available.find(a=>a.id.endsWith(':vicious-mockery'));if(mockery)return pick(mockery.id,'Злая насмешка: спасбросок Мудрости против урона и помехи.','Vicious Mockery: a Wisdom save against damage and Disadvantage.')
  if(legal('class:end-turn'))return pick('class:end-turn','Завершите ход, сохранив оставшиеся ресурсы.','End the turn and conserve your remaining resources.')
  return
 }
 if(healingNeeded&&legal('healing-word'))return pick('healing-word','Лечение бонусным действием сохраняет действие для заговора.','Bonus-action healing leaves your action for a cantrip.');
 if(healingNeeded&&legal('second-wind'))return pick('second-wind','Второе дыхание не расходует основное действие.','Second wind preserves your main action.');
 if(healingNeeded&&legal('potion'))return pick('potion','Подлечитесь до следующего удара.','Recover before the next hit.');
 if(e.hp>0&&e.intent==='nova')return pick('guard','Уклонение даёт преимущество на спасбросок Ловкости, пока вы можете двигаться.','Dodge gives Advantage on Dexterity saves while you can move.');
 if(g.config.archetype==='VANGUARD'&&legal('skill'))return pick('skill','Боевой транс защищает от физических ударов; затем атакуйте.','Battle trance protects against physical hits; then attack.');
 if(e.minion&&e.minion.hp>0&&g.combatTarget!=='minion')return pick('target-minion','Сначала устраните миньона, чтобы уменьшить число вражеских атак.','Defeat the minion first to reduce enemy attacks.');
 if(['VANGUARD','STRIKER'].includes(g.config.archetype)&&e.zone>0&&legal('move'))return pick('move','Используйте бесплатное движение, чтобы восстановить дистанцию оружия.','Use your free movement to restore weapon range.');
 if(g.config.archetype==='SUPPORT'){if(g.role.concentration==='spirit-guardians'&&e.zone!==0&&legal('move'))return pick('move','Верните врага в область стражей.','Bring the enemy back into the guardians aura.');if(g.role.concentration==='spiritual-weapon'&&legal('spiritual-strike'))return pick('spiritual-strike','Атакуйте духовным оружием бонусным действием.','Attack with your spiritual weapon as a bonus action.');if(g.hero.level>=5&&e.hp>20&&legal('spirit-guardians')&&g.role.concentration!=='spirit-guardians'){if(e.zone!==0&&legal('move'))return pick('move','Сблизьтесь для области духовных стражей.','Close in for the spirit guardians aura.');return pick('spirit-guardians','Стражи наносят урон на ходе врага, пока вы лечите и укрываетесь.','Guardians deal damage on the enemy turn while you heal and defend.');}if(legal('spiritual-weapon')&&!g.role.concentration&&e.hp>18)return pick('spiritual-weapon','Создайте источник бонусных атак; концентрация уязвима к урону.','Create bonus-action attacks; damage can break concentration.');if(legal('guiding-bolt')&&!g.role.concentration)return pick('guiding-bolt','Направляющий снаряд наносит урон и открывает следующую атаку.','Guiding bolt deals damage and sets up the next attack.');return pick('attack','Заговор не тратит ячейки и усиливается на пятом уровне.','Your cantrip costs no slots and improves at level five.');}
 const useSkill=(g.config.archetype==='CASTER')||(g.config.archetype==='SPECIALIST'&&!g.buffs.summon)||(g.config.archetype==='MARKSMAN'&&!e.mark)||(g.config.archetype==='STRIKER'&&g.hero.level<5&&e.zone!==2);
 return useSkill&&legal('skill')?pick('skill','Используйте классовую возможность в подходящей позиции.','Use your class ability from a suitable position.'):pick('attack','Сохраните ресурсы и продолжайте давление.','Conserve resources and maintain pressure.');
}

function shiftHeroFrame(g:Game,delta:number){
 shiftSoloScenery(g,delta);
 shiftMoonbeamFrame(g,delta);
 shiftEntangleFrame(g,delta);
}
export function legalActions(game:Game):Action[]{return actions(game);}

function modifierTotal(g:Game,key:'hpBonus'|'acBonus'|'attackBonus'|'damageBonus'|'saveBonus'|'extraAttacks'|'uncommonCount'|'rareCount'|'wandItems'|'auraItems'){return Object.values(g.modifiers||{}).reduce((sum,m)=>sum+(m[key]||0),0);}
function hitDieFor(g:Game){return Object.values(g.modifiers||{}).map(m=>m.hitDie).filter((n):n is 6|8|10|12=>n!==undefined).at(-1)||cls(g).die;}
function heroAC(g:Game){return g.hero.ac+(!g.config.strictDnd2024&&g.equipped.includes('cloak')?2:0)+(g.role.concentration==='shield-of-faith'?2:0)+(g.config.strictDnd2024?0:soloWard(g.hero.level,hitDieFor(g)).acBonus)+modifierTotal(g,'acBonus')+(g.shieldActive&&(g.shieldExpiresAtMinute??0)>g.minutes&&!g.flags.some(f=>['antimagic','emp_antimagic'].includes(f))?5:0);}
function refreshWard(g:Game){if(g.config.strictDnd2024)return;g.tempHP=soloWard(g.hero.level,hitDieFor(g)).tempHP;}
function enemyTarget(g:Game){const e=g.enemy!;return g.combatTarget==='minion'&&e.minion?e.minion:e;}
function battleWon(g:Game){const e=g.enemy;if(!e)return false;if(e.minion&&e.minion.hp<=0)g.combatTarget='main';if(e.hp<=0&&e.minion&&e.minion.hp>0){g.combatTarget='minion';e.intent='defeated';}return e.hp<=0&&(!e.minion||e.minion.hp<=0);}
function enemyPacket(g:Game,dpr:number,attackBonus:number,rng:RNG,type:'physical'|'radiant',name:string,next:AttackContinuation){
 if(dpr<=0)return;
 const e=g.enemy!;
 if(isClassCombat(g)&&next.after!=='opportunity')g.pilot!.sheet.slotUsedThisTurn=false;
 const attacker=next.after==='legendary'||next.after==='hero-boundary'?undefined:next.after==='minion'?e.minion:e;
 const ctx=attackContext(g,next.after==='minion'?'minion':'main');
 if(!ctx.cover.targetable){
  const why=L(g,t('Полное укрытие не даёт атаковать.','Total Cover blocks the attack.'));
  g.gm+=' '+why;g.chronicle.push(why);return;
 }
 const dodge=(next.guard||classTurnDefense(g).dodging)&&(!g.config.strictDnd2024||canDodge(g)&&ctx.sees);
 const disadv=Boolean(dodge||!ctx.seen||g.hideSearchDC!==undefined||attacker?.sapped||soloRestrained(g,next.after==='minion'?'minion':'main'));
 const adv=!ctx.sees||classAttackAdvantages(g,weaponAbility(g)).attacksAgainst;
 const face=d20(rng,adv===disadv?0:adv?1:-1);
 if(attacker)attacker.sapped=false;
 const ac=heroAC(g)+(g.buffs.shield?2:0)+(g.config.strictDnd2024?ctx.cover.acBonus??0:next.guard?2:0);
 const hit=resolveAttack(face,attackBonus,ac).hit;
 const math='d20 '+face+(attackBonus<0?' − ':' + ')+Math.abs(attackBonus)+' = '+(face+attackBonus);
 const detail=name+': '+math+L(g,t(' против КД '+ac+'. '+(hit?face===20?'Критическое попадание.':'Попадание.':'Промах.'),' vs AC '+ac+'. '+(hit?face===20?'Critical hit.':'Hit.':'Miss.')));
 g.gm+=' '+detail;g.chronicle.push(detail);
 if(!hit)return;
 // Save the formula. A hit that Shield stops never rolls its damage.
 const window:DeflectWindow={...next,stage:'reduce',amount:0,name,type,ranged:e.zone>0,attack:{face,bonus:attackBonus,ac},
  deferred:{dice:attacker?.damageDice??(attacker?undefined:e.legendaryDice)??dprToDiceV10(dpr),weakened:attacker===e&&!!e.controlPenalty}};
 if(shieldPayments(g,next.after==='opportunity').length){
  g.shieldWindow=window;
  g.gm+=L(g,t(' Применить Щит или сохранить реакцию?',' Cast Shield or keep your Reaction?'));
  return;
 }
 resolveIncomingDamage(g,window,rng);
}
function resolveIncomingDamage(g:Game,window:DeflectWindow,rng:RNG){
 const {name,type}=window;
 let amount=window.amount;
 if(window.deferred){
  const formula=window.deferred.dice;
  const faces:number[]=[];
  const rolled=rollEnemyDamage({damage:1,damageDice:formula},(lo,hi)=>{const face=bounded(rng,lo,hi);faces.push(face);return face;},window.attack?.face===20);
  amount=window.deferred.weakened?Math.floor(rolled*.75):rolled;
  g.chronicle.push(name+' · '+faces.length+'d'+formula.sides+' ['+faces.join(', ')+'] '+(formula.flat>=0?'+':'−')+Math.abs(formula.flat)+' = '+rolled);
  if(amount>0&&!g.reactionUsed&&canDeflectAttack(g,type==='physical'?'slashing':'radiant')){
   g.deflectWindow={...window,deferred:undefined,amount,shieldResolved:true};
   g.gm+=L(g,t(' '+name+' попадает на '+amount+' урона. Отклонить удар или сохранить реакцию?',
    ' '+name+' hits for '+amount+' damage. Deflect the attack or keep your Reaction?'));
   return;
  }
 }
 // Old saves already committed the amount before the reaction. Never reroll it.
 applyEnemyHit(g,amount,type,name,rng);
}
function applyEnemyHit(g:Game,amount:number,type:DeflectWindow['type'],name:string,rng:RNG){
 if(amount)damageHero(g,amount,rng,type);
 g.gm+=L(g,t(` ${name} наносит ${amount} урона.`,` ${name} deals ${amount} damage.`));
}
function shieldChoices(g:Game,w:DeflectWindow):Action[]{
 const read=structuredClone(g);
 return [...shieldPayments(read,w.after==='opportunity').map(p=>({id:shieldPaymentId(p),label:L(g,t('Щит · +5 КД', 'Shield · +5 AC'))+(p.kind==='free'?L(g,t(' · без ячейки',' · no slot')):` · ${p.level}`),kind:'skill' as const})),{id:'reaction:take-hit',label:L(g,t('Сохранить реакцию и заклинание','Keep Reaction and spell')),kind:'primary'}];
}
function resolveShield(g:Game,id:string,rng:RNG,w:DeflectWindow){
 g.shieldWindow=undefined;
 if(id==='reaction:take-hit')resolveIncomingDamage(g,w,rng);
 else {
  castSoloShield(g,id,w.after==='opportunity');
  g.gm=L(g,t('Щит даёт +5 КД до начала вашего следующего хода.','Shield grants +5 AC until the start of your next turn.'));
  if(!w.attack||resolveAttack(w.attack.face,w.attack.bonus,w.attack.ac+5).hit)resolveIncomingDamage(g,w,rng);
  else g.gm+=L(g,t(' Удар не попал.',' The attack misses.'));
 }
 if(!g.deflectWindow)continueEnemyTurn(g,rng,w);
}
function deflectChoices(g:Game,w:DeflectWindow):Action[]{
 if(w.stage==='reduce')return [
  {id:'reaction:deflect',label:L(g,t(`Отклонить удар · ${w.amount}`,`Deflect attack · ${w.amount}`)),kind:'skill'},
  {id:'reaction:take-hit',label:L(g,t('Сохранить реакцию','Keep Reaction')),kind:'primary'},
  ...(w.shieldResolved?[]:shieldChoices(g,w).filter(a=>a.id!=='reaction:take-hit'))
 ];
 const options:Action[]=[];
 const e=g.enemy!;
 // Both enemies share the 5/20/50-foot band. Ranged redirection is legal out to 60 feet.
 if(isClassCombat(g)&&!g.hero.conditions.includes('Blinded')&&!g.pilot!.sheet.conditions.includes('Blinded')&&(w.ranged?e.zone<=2:e.zone===0)&&(g.pilot!.sheet.resources.focus?.remaining??0)>0){
  for(const key of ['main','minion'] as const){
   const target=key==='main'?e:e.minion;
   if(!target||target.hp<=0)continue;
   const name=L(g,target.name);
   options.push({id:'reaction:redirect:'+key,kind:'skill',label:L(g,t(`Перенаправить · ${name} · 1 фокус`,`Redirect · ${name} · 1 Focus`))});
  }
 }
 options.push({id:'reaction:keep-focus',kind:'primary',label:L(g,t('Сохранить фокус','Keep Focus'))});
 return options;
}
function resolveDeflect(g:Game,id:string,rng:RNG,w:DeflectWindow){
 g.deflectWindow=undefined;
 if(id==='reaction:take-hit'){
  g.gm=L(g,t('Реакция сохранена.','You keep your Reaction.'));
  applyEnemyHit(g,w.amount,w.type,w.name,rng);
 }else if(id==='reaction:deflect'){
  const {damage,reduced}=classDeflectAttack(g,w.amount,w.type==='physical'?'slashing':'radiant',rng);
  g.gm=L(g,t(`Отклонено ${reduced} урона.`,`You deflect ${reduced} damage.`));
  if(damage>0)applyEnemyHit(g,damage,w.type,w.name,rng);
  else {
   const redirect={...w,stage:'redirect'} as const;
   if(deflectChoices(g,redirect).length>1){g.deflectWindow=redirect;return;}
  }
 }else if(id.startsWith('reaction:redirect:')){
  if(!isClassCombat(g))throw new Error('Monk sheet missing');
  const original=g.combatTarget;
  g.combatTarget=id.endsWith(':main')?'main':'minion';
  const sheet=g.pilot!.sheet=spendClassResource(g.pilot!.sheet,'focus');
  const dc=spellSaveDC(sheet.abilities.wis,g.hero.level), save=d20(rng)+targetSaveBonus(g,'dex');
  const amount=save<dc?Math.max(0,dice(rng,2,sheet.mechanics.martialArtsDie)+modifier(sheet.abilities.dex)):0;
  const name=L(g,enemyTarget(g).name);
  g.gm=L(g,t(`${name} · Ловкость ${save} против СЛ ${dc}. Урон ${amount}.`,`${name} · Dexterity ${save} vs DC ${dc}. Damage ${amount}.`));
  damageEnemy(g,amount);g.combatTarget=original;
 }else g.gm=L(g,t('Фокус сохранён.','You keep your Focus.'));
 continueEnemyTurn(g,rng,w);
}
/** Idempotent source replacement. HP bonuses alter capacity, never restore current HP or charges. */
export function applyHeroModifiers(source:Game,mods:HeroModifiers):Game{
 if(!mods.sourceId||mods.sourceId.length>120)throw new Error('Modifier sourceId required');for(const [key,value] of Object.entries(mods)){if(key==='sourceId'||key==='weaponMastery')continue;if(value!==undefined&&(!Number.isSafeInteger(value)||Math.abs(value as number)>10000))throw new Error('Invalid hero modifier');}for(const key of ['extraAttacks','uncommonCount','rareCount','wandItems','auraItems'] as const)if(mods[key]!==undefined&&(mods[key]!<0||mods[key]!>100))throw new Error('Invalid nonnegative modifier count');if(mods.hitDie!==undefined&&![6,8,10,12].includes(mods.hitDie))throw new Error('Invalid hit die');
 if(mods.weaponMastery!==undefined&&!WEAPON_MASTERIES.includes(mods.weaponMastery))throw new Error('Invalid weapon mastery');const g=structuredClone(source);g.modifiers||={};const old=modifierTotal(g,'hpBonus');g.modifiers[mods.sourceId]={...mods};const next=modifierTotal(g,'hpBonus');const capacity=g.hero.maxHp-old+next;if(capacity<1)throw new Error('Modifier would eliminate HP capacity');g.hero.maxHp=capacity;g.hero.hp=Math.min(g.hero.hp,g.hero.maxHp);if(!g.config.strictDnd2024)g.tempHP=Math.min(g.tempHP||0,soloWard(g.hero.level,hitDieFor(g)).tempHP);return g;
}
export function artifactStrike(source:Game,strike:{damage:number,type:string},rng:RNG=secure):Game{
 requireSettledHitPoints(source);
 if(!Number.isSafeInteger(strike.damage)||strike.damage<0||strike.damage>10000||!strike.type||strike.type.length>40)throw new Error('Invalid artifact strike');if(!source.enemy||source.pending||source.phase!=='combat'||source.hero.hp<=0||!conditionEffects(source.hero.conditions as Condition[],source.hero.exhaustion).canAct)throw new Error('Artifact strike unavailable');const g=structuredClone(source);g.version++;damageEnemy(g,strike.damage);narrate(g,'Артефакт высвобождает эффект.','The artifact releases its effect.');if(battleWon(g))victory(g);else endTurn(g,rng);return g;
}

function activeMastery(g:Game):WeaponMastery|undefined{
 if(isClassCombat(g)){
  if(!g.pilot!.sheet.mechanics.weaponMasteries||g.config.strictDnd2024&&!equippedWeapon(g))return undefined
  const granted=Object.values(g.modifiers).find(m=>m.weaponMastery)?.weaponMastery
  if(granted)return granted==='nick'&&!g.equipped.includes('offhand-light')?undefined:granted
  if(g.config.strictDnd2024)return ({greataxe:'cleave',longsword:'sap',greatsword:'graze',shortsword:'vex',longbow:'slow'} as Record<string,WeaponMastery>)[g.pilot!.sheet.equipment!.weapon!]
  return ({barbarian:'cleave',paladin:'topple',fighter:'graze',rogue:'vex',ranger:'slow'} as Record<string,WeaponMastery>)[g.config.classId!]
 }
 return Object.values(g.modifiers||{}).map(m=>m.weaponMastery).filter((m):m is WeaponMastery=>m!==undefined).at(-1)||({VANGUARD:'topple',STRIKER:'graze',MARKSMAN:'slow',SPECIALIST:'vex'} as Partial<Record<Config['archetype'],WeaponMastery>>)[g.config.archetype];}

/** Domain time adapter; the external transactional caller owns the version increment. */
export function elapseWorldMinutes(game:Game,minutes:number):void{if(!Number.isFinite(minutes)||minutes<0||minutes>525600)throw new Error('Invalid elapsed world duration');advance(game,minutes);}
