import type {Action} from './contract.ts';
import {validateEncounterOpening,type EncounterOpening} from './encounter-opening.ts';
import {configurePartyEnvironment,partyEnvironmentMagicAllowed,partyEnvironmentSpellCommitted,partyEnvironmentRefresh,partyEnvironmentMovementDestination,partyEnvironmentEnd,type PartyEnvironmentFacts,type PartyEnvironmentState} from './party-environment.ts';
import {partyGrappleChoices,refreshPartyGrapples,canPartyControl,partyControlDC,rollPartyControl,applyPartyControl,rollPartyEscape,applyPartyEscape,releasePartyGrapple,setPartyControlSize,partyGrappledAttackDisadvantage,partyDragPlan,applyPartyDrag,type PartyGrappleState,type PartyControlEffect,type PartyEscapeEffect} from './party-grapple.ts';
import {lightingEffects} from './systems.ts';
import {partyMovementPlan,partyIsSqueezing,partyJumpPlan,partyJumpChoices,setPartyMovementEnvironment,type PartyMovementEnvironment,type PartyMovementEnvironmentState,type PartyJump} from './party-movement-environment.ts';
import {partyHelpChoices,partyHelpIntent} from './party-help.ts';
import {refreshPartyMasteries,consumePartyMasteryAttack,notePartyLightAttack,masteryEffectFor,partyMasteryChoices,applyMandatoryPartyMastery,rollPartyTopple,applyPartyMasteryChoice,partyNickChoices,takePartyNick,partyLightChoices,takePartyLight,type PartyMasteryState,type PartyMasteryEffect,type MasteryAttackIdentity} from './party-mastery.ts';
import {campaignRitualConcentration,clearCampaignRitualConcentration,campaignRitualCanContinue,campaignRitualAct} from './campaign-rituals.ts';
import {setPartyHazards,partyBurningTick,partySuffocationTick,partyExtinguish,type PartyActorHazards,type PartyHazardChanges} from './party-monster-hazards.ts';
import {assertSrdPlan,installSrdEncounter,srdFighter,verifySrdEncounter,type SrdEncounter,type SrdEncounterRuntime} from './party-encounter.ts';
import {bloodiedFrenzy} from './party-monsters.ts';
import {configurePartyMage,partyMonsterStart,partyMonsterAction,partyMonsterLegendary,type PartyMageProfile,type PartyMonsterRuntime} from './party-monsters.ts';
/** JSON encounter reducer. The room repository owns locking, window deadlines and replay IDs.
 * RAW 2024: https://www.dndbeyond.com/sources/dnd/br-2024/rules-glossary
 * https://www.dndbeyond.com/spells/2619072-counterspell
 * https://www.dndbeyond.com/spells/2619019-shield
 */
import {hydratePartyGrid,approachStep,partyGridMove,partyGridPosition,partyFireballAim,partyFireballSelections,partyFireballDeclaration,partyFireballDeclarations,partyGridTargets,ignitePartyGridObjects,type PartyGridAim} from './party-grid.ts';
import {installEncounterTerrain,type EncounterTerrain,directTargetGeometry,coverBonus,evaluateCover,gridDistanceFt,euclideanDistanceFt,type UnifiedTacticalScene} from '../packages/rules-engine/tactical-grid.ts';
import type {Session} from './session.ts';
import type {RNG} from './game.ts';
import {spendClassResource,type Ability} from './classes.ts';
import {CombatTurnEngine,createCombatState,makeCombatant,combatDodgeBenefits,consumeAttackHelp,type CombatState,type CombatAdapters} from '../packages/rules-engine/combat.ts';
import {attackAdvantage,conditionEffects,modifier,movementSpeed,resolveAttack,rollD20,rollDice,skillBonus,type Condition} from '../packages/rules-engine/index.ts';
import {applyDamage,type DamageComponent,type DamageInput,type DamageType} from '../packages/rules-engine/damage.ts';
import {cryptoRng} from '../packages/rules-engine/dice.ts';
import {beginSpellCast,completeSpellCast,openCounterspellWindow,resolveCounterspellWindow,type SpellTurnState,type SpellPayment} from '../packages/rules-engine/spells.ts';
import {PARTY_SPELLS,partyHeroProfile,partyMonkDeflect,type PartyProfile,type PartyWeapon,type PartyBardicInspiration,type InspiredSession} from './party-combat-rules.ts';
import {spellComponentsInHand,type PartySpell,type PartyMagicSession} from './party-spells.ts';
import {campaignMarketEquip,campaignMarketEquipmentActions} from './campaign-market.ts';
import {characterEquipment,CHARACTER_ARMOR,CHARACTER_WEAPONS} from './character-equipment.ts';
import {addPartySpellEffect,partySpellD20Bonus,partySpellAC,partySpellSave,partySpellTargets,partySpellCover,partySpellTargetGroups,partySpellEndTurn,refreshPartySpellEffects,partyCombatMinute,partyGuardiansTriggers,refreshPartyAuraSpeeds,type PartySpellEffect} from './party-spell-effects.ts';
type Choice={id:string;weaponId?:Action['weaponId'];label:string;detail?:string;declarations?:string[];confirmation?:string;uiKey?:string;uiArgs?:Record<string,string|number>};
type Attack=MasteryAttackIdentity&{kind:'attack';from:string;to:string;weapon:PartyWeapon;attackerConditions?:Condition[];face?:number;advantageMode?:-1|0|1;shieldChecked?:boolean;smiteChecked?:boolean;smiteDamage?:number;sneakChecked?:boolean;sneakDice?:number;rolledDamage?:number;deflectChecked?:boolean;damageReduction?:number;spellId?:string;inspirationChecked?:boolean;inspirationBonus?:number;spellBonus?:number};
type DeathRoll={kind:'death-roll';from:string;face?:number;capturePrevious?:boolean;previous:{success:number;failure:number};inspirationChecked?:boolean;inspirationBonus?:number;spellBonus?:number};
type AreaDamage={kind:'area-damage';from:string;spellId:string;selection?:string;amount:number;dc:number;cursor:number;targets:{target:string;save:{face:number;total:number;success:boolean;automaticFailure:boolean};evasion:boolean}[];inspirationChecked?:boolean;inspirationBonus?:number};
type DeflectRedirect={kind:'deflect-redirect';from:string;damageType:DamageType;ranged:boolean;reducedDamage:number;checked?:boolean};
type CastRef={actorId:string;castId:string};
type PartyWindow={id:string;trigger:string;eligible:string[];options:Record<string,Choice[]>;spellCast?:CastRef};
type CastEffect={readyTrigger?:string;heldSlotLevel?:number;kind:'cast';from:string;to:string;spellId:string;castId?:string;stage?:'effect';shieldChecked?:boolean;gridAim?:PartyGridAim;counterTarget?:CastRef;smiteAttack?:Attack;smiteCritical?:boolean};
type JumpLanding={kind:'jump-landing';from:string;face?:number;bonus?:number;inspirationChecked?:boolean;inspirationBonus?:number};
type Effect=JumpLanding|PartyMasteryEffect|PartyControlEffect|PartyEscapeEffect|Attack|DeathRoll|AreaDamage|DeflectRedirect|CastEffect|{kind:'resume-window';window:PartyWindow}|{kind:'pursue';from:string}|{kind:'move';from:string;to:number;y?:number;readied?:boolean;jump?:PartyJump;dragTarget?:string;opportunityChecked?:string[]}|{kind:'ready';from:string;trigger:string}|{kind:'enemy-action';from:string;to:string}|{kind:'end';from:string}|{kind:'advance-turn';from:string}|{kind:'monster-strike';from:string;to:string;weapon:PartyWeapon}|{kind:'burning-tick';from:string};
export type PartyD20Result={actorId:string;kind:'attack'|'death-save'|'saving-throw'|'ability-check';ability?:Ability;face:number;bonus:number;total:number;success:boolean;bardicBonus?:number;spellBonus?:number};
type ReactionSpellResult={windowId:string;castId:string;spellId:'shield'|'counterspell';outcome:'pending'|'resolved'|'countered'|'lost'};
export type PartyCombat=SrdEncounterRuntime&PartyEnvironmentState&PartyMasteryState&PartyGrappleState&PartyMovementEnvironmentState&{schemaVersion:1;readiedSpells?:Record<string,{spellId:string;selection:string;slotLevel:number}>;reactionSpells?:Record<string,ReactionSpellResult>;startHazardOrder?:{actorId:string;turn:number};endHazardOrder?:{actorId:string;turn:number};hazards?:Record<string,PartyActorHazards>;monsters?:Record<string,PartyMonsterRuntime>;sneakAttackUsed?:Record<string,number>;tacticalScene?:UnifiedTacticalScene;gridPositionSnapshot?:Record<string,number>;auraBaseSpeeds?:Record<string,number>;locale?:'ru-RU'|'en-US';spellEffects?:PartySpellEffect[];spellConditionBase?:Record<string,Partial<Record<Condition,boolean>>>;weaponsStowed?:string[];lastRoll?:PartyD20Result;state:CombatState;profiles:Record<string,PartyProfile>;positions:Record<string,number>;players:string[];startedAtMinute?:number;inspiration?:Record<string,PartyBardicInspiration>;queue:Effect[];casts:Record<string,SpellTurnState>;shields:string[];slow:Record<string,string>;guiding:Record<string,{from:string;turn:number}>;mockery:Record<string,{from:string;turn:number}>;window?:PartyWindow;log:string[];outcome?:'won'|'lost'};
const activeId=(c:PartyCombat)=>c.state.initiative[c.state.activeIndex].actorId;
const distance=(c:PartyCombat,a:string,b:string)=>{
 if(c.srdEncounter&&c.tacticalScene){
  const {tokens,distanceMetric}=c.tacticalScene;
  return (distanceMetric==='euclidean'?euclideanDistanceFt:gridDistanceFt)(tokens[a],tokens[b]);
 }
 return Math.abs(c.positions[a]-c.positions[b]);
};
const text=(g:Session|undefined,ru:string,en:string)=>g?.config.locale==='en-US'?en:ru;
const say=(c:PartyCombat,ru:string,en:string,actors:Record<string,Session>)=>c.log.push(text(actors[c.players[0]],ru,en));
const alive=(c:PartyCombat,id:string)=>!c.state.actors[id].dead&&c.state.actors[id].hp>0;
const opposing=(c:PartyCombat,a:string,b:string)=>c.state.actors[a].side!==c.state.actors[b].side;
const canReact=(c:PartyCombat,id:string)=>alive(c,id)&&c.state.actors[id].reactionAvailable&&conditionEffects(c.state.actors[id].conditions,c.state.actors[id].exhaustion).canReact;
function distanceAfterStep(c:PartyCombat,step:{from:string;to:number;y?:number},other:string){
 if(!c.srdEncounter)return Math.abs(step.to-c.positions[other]);
 const {tokens}=hydratePartyGrid(c),start=tokens[step.from];
 return gridDistanceFt({...start,x:step.to,y:step.y??start.y},tokens[other]);
}
function actorsForUnarmed(c:PartyCombat,id:string):PartyWeapon{const a=c.state.actors[id],flat=modifier(a.strength);return {name:'Unarmed Strike',count:0,sides:4,flat:Math.max(0,1+flat),bonus:flat+(2+Math.floor((c.profiles[id].level-1)/4))-2*a.exhaustion,range:5,longRange:5,type:'bludgeoning',ranged:false};}
// Thrown weapons leave the hand. The same inventory check applies to
// subsequent melee and Opportunity Attacks, without modifying the statblock.
function patrolOutOfWeapon(c:PartyCombat,id:string,weapon:PartyWeapon){
 const action=c.monsters?.[id]?.block.actions.find(a=>a.effect.name===weapon.name);
 const ammo=action&&c.monsterAmmunition?.[id]?.[action.id];
 return ammo?.kind==='thrown'&&ammo.remaining===0;
}
function run(c:PartyCombat,rng:RNG,operation:(e:CombatTurnEngine)=>void){
 const adapters:CombatAdapters={
  deferAttackHelpConsumption:true,
  prepareSpell:ctx=>({kind:'readied-spell-casting',detail:{spellId:ctx.spellId}}),
  releaseSpell:ctx=>{const held=c.readiedSpells?.[ctx.actor.id];if(!held||held.spellId!==ctx.spellId)throw new RangeError('No held readied spell');c.queue.unshift({kind:'cast',from:ctx.actor.id,to:held.selection,spellId:held.spellId,heldSlotLevel:held.slotLevel});delete c.readiedSpells![ctx.actor.id];return {kind:'readied-spell-release',detail:{spellId:ctx.spellId}};},
  attack:ctx=>{const to=ctx.targetId!;const control=(ctx.payload as {control?:PartyControlEffect['mode']}|undefined)?.control;if(control){c.queue.unshift({kind:'unarmed-control',from:ctx.actor.id,to,mode:control});return {kind:'party-unarmed-control',detail:{targetId:to,mode:control}};}const payload=ctx.payload as {dagger?:boolean;melee?:boolean;weapon?:PartyWeapon}|undefined;const weapon=structuredClone(payload?.weapon??(payload?.dagger?c.profiles[ctx.actor.id].dagger:c.profiles[ctx.actor.id].weapon));const unarmed=c.weaponsStowed?.includes(ctx.actor.id)||patrolOutOfWeapon(c,ctx.actor.id,weapon);
 if(unarmed)Object.assign(weapon,actorsForUnarmed(c,ctx.actor.id));

 if((payload?.weapon||c.monsterAmmunition?.[ctx.actor.id])&&!unarmed)weapon.bonus-=2*ctx.actor.exhaustion;
 if(payload?.melee||weapon.meleeOrRanged&&distance(c,ctx.actor.id,to)<=5){weapon.ranged=false;weapon.range=5;weapon.longRange=5;}c.queue.unshift({kind:'attack',from:ctx.actor.id,to,weapon,attackerConditions:[...ctx.actor.conditions]});return {kind:'party-attack-pending',detail:{targetId:to}};},
  magic:ctx=>({kind:(ctx.payload as {kind?:string}|undefined)?.kind==='light-weapon'?'party-light-attack-admitted':'party-spell-admitted',detail:ctx.payload??null}),
  reactionFeature:ctx=>ctx.feature==='deflect-attacks'?{kind:'party-deflect-attacks',detail:ctx.payload??null}:undefined,
  utilize:ctx=>({kind:(ctx.payload as {kind?:string}|undefined)?.kind==='extinguish-burning'?'party-extinguish-burning':'party-equipment-interaction',detail:ctx.payload??null}),
 };
 const e=new CombatTurnEngine(c.state,rng,adapters);operation(e);c.state=e.snapshot();
}
function slot(c:PartyCombat,id:string,minimum:number):Extract<SpellPayment,{kind:'slot'}>|undefined{
 if(c.state.slotSpentBy.includes(id)||[c.casts[id]?.pendingCast,...(c.casts[id]?.suspendedCasts??[])].some(cast=>cast?.turnId===String(c.state.turn)&&cast.payment.kind==='slot'))return;
 const p=c.profiles[id],index=p.standardSlots.findIndex((n,i)=>i+1>=minimum&&n>0);
 if(index>=0)return {kind:'slot',level:index+1,pool:'standard'};
 if(p.pact.level>=minimum&&p.pact.remaining>0)return {kind:'slot',level:p.pact.level,pool:'pact'};
}
function spellsAllowed(c:PartyCombat,actors:Record<string,Session>,id:string){
 const g=actors[id];if(g){const e=characterEquipment(g.pilot!.sheet);if(e.armor&&!g.pilot!.sheet.armorProficiencies.includes(CHARACTER_ARMOR[e.armor].training))return false;if(e.shield&&!g.pilot!.sheet.armorProficiencies.includes('shield'))return false;}return partyEnvironmentMagicAllowed(c)&&(!g||!g.flags.some(v=>['antimagic','emp_antimagic'].includes(v))&&!g.pilot!.sheet.active.rage);
}
function spellComponentsAvailable(c:PartyCombat,actors:Record<string,Session>,id:string,spell:PartySpell){
 const g=actors[id];if(!g)return true;
 return spellComponentsInHand(g,spell,c.profiles[id].spells[spell.id]?.classId??'wizard',Boolean(c.weaponsStowed?.includes(id)),(c.grapples??[]).filter(v=>v.from===id).length);
}
function spellState(c:PartyCombat,actors:Record<string,Session>,id:string):SpellTurnState{
 const a=c.state.actors[id],p=c.profiles[id],current=activeId(c)===id;
 return {actorId:id,actionsRemaining:current&&c.state.ledger.action===null?1:0,bonusActionAvailable:current&&c.state.ledger.bonusAction===null,reactionAvailable:a.reactionAvailable,standardSlots:Array.from({length:9},(_,i)=>p.standardSlots[i]??0),pactSlots:{...p.pact},slotSpentOnTurn:c.state.slotSpentBy.includes(id)?String(c.state.turn):null,conditions:a.conditions,exhaustion:a.exhaustion,raging:actors[id]?.pilot?.sheet.active.rage??false,pendingCast:c.casts[id]?.pendingCast??null,...(c.casts[id]?.suspendedCasts?{suspendedCasts:c.casts[id].suspendedCasts}:{})};
}
function settleReaction(c:PartyCombat,id:string,castId:string,outcome:'resolved'|'countered'|'lost'){
 const entry=c.reactionSpells?.[id];
 if(entry?.castId===castId&&entry.outcome==='pending')entry.outcome=outcome;
}
function writeSpell(c:PartyCombat,id:string,s:SpellTurnState,rng:RNG,actors:Record<string,Session>){
 const previous=c.casts[id]?.pendingCast,spent=c.profiles[id].standardSlots.reduce((a,b)=>a+b,0)+c.profiles[id].pact.remaining>s.standardSlots.reduce((a,b)=>a+b,0)+s.pactSlots.remaining;
 c.profiles[id].standardSlots=s.standardSlots.slice(0,c.profiles[id].standardSlots.length);c.profiles[id].pact={...s.pactSlots};
 if(s.slotSpentOnTurn===String(c.state.turn)&&!c.state.slotSpentBy.includes(id))c.state.slotSpentBy.push(id);
 if(s.pendingCast)c.casts[id]=s;else delete c.casts[id];
 if(previous&&spent)partyEnvironmentSpellCommitted(c,id,previous.castId,true,rng,(target,amount,type,source)=>damage(c,actors,id,target,amount,type,false,rng,{},[],source));
}
function sync(c:PartyCombat,actors:Record<string,Session>){
 for(const id of c.players){const g=actors[id],a=c.state.actors[id];g.hero.hp=a.hp;g.hero.exhaustion=a.exhaustion;g.pilot!.sheet.exhaustion=a.exhaustion;g.hero.conditions=[...a.conditions];g.death={...a.death};g.reactionUsed=!a.reactionAvailable;g.ready=!!a.readied;
  const inspired=g as InspiredSession,token=inspirationToken(c,id);if(token)inspired.partyBardicInspiration=structuredClone(token);else delete inspired.partyBardicInspiration;
  g.minutes=Math.max(g.minutes,combatMinute(c));
  // Campaign concentration and combat concentration share the same creature.
  // Dropping, replacing or losing it in combat must invalidate the saved ritual.
  if(campaignRitualConcentration(g)&&a.concentrating!==campaignConcentrationId(id))clearCampaignRitualConcentration(g);
  const ritual=g.campaignRituals;
  if(ritual?.effects)ritual.effects=ritual.effects.filter(e=>e.expiresAt>g.minutes);
  if(a.concentrating===campaignConcentrationId(id)&&!campaignRitualConcentration(g))a.concentrating=null;
  if(c.readiedSpells?.[id]&&(!a.readied||a.concentrating!==`ready:${c.readiedSpells[id].spellId}`))delete c.readiedSpells[id];
  const p=c.profiles[id];g.pilot!.sheet.slots.standard=[...p.standardSlots];g.pilot!.sheet.slots.pact.remaining=p.pact.remaining;g.pilot!.sheet.slotUsedThisTurn=c.state.slotSpentBy.includes(id);g.pilot!.sheet.conditions=[...a.conditions];
 }
}
const campaignConcentrationId=(id:string)=>`campaign-ritual:${id}`;
function open(c:PartyCombat,actors:Record<string,Session>,rng:RNG,trigger:string,options:Record<string,Choice[]>,opportunity?:{moverId:string;attackerId:string;to:number;y?:number},timing:'before'|'after'=trigger==='ready_trigger'?'after':'before'){
 const eligible=Object.keys(options);if(!eligible.length)return false;
 let id='';run(c,rng,e=>{id=opportunity?e.openOpportunityWindow({moverId:opportunity.moverId,attackerId:opportunity.attackerId,distanceBefore:distance(c,opportunity.moverId,opportunity.attackerId),distanceAfter:distanceAfterStep(c,{from:opportunity.moverId,to:opportunity.to,y:opportunity.y},opportunity.attackerId),reach:5,canSeeMover:!c.state.actors[opportunity.attackerId].conditions.includes('Blinded')&&!c.state.actors[opportunity.moverId].conditions.includes('Invisible'),movement:'speed'})??'':e.openReactionWindow(trigger,eligible,timing);});
 if(!id)return false;c.window={id,trigger,eligible,options};say(c,trigger==='weapon_mastery'?'Выберите эффект Мастерства оружия или откажитесь. Реакция не тратится.':'Окно реакции: '+trigger,trigger==='weapon_mastery'?'Choose the Weapon Mastery effect or decline. No Reaction is spent.':'Reaction window: '+trigger,actors);return true;
}
function damage(c:PartyCombat,actors:Record<string,Session>,from:string,to:string,amount:number,type:DamageType,critical:boolean,rng:RNG,save:Pick<DamageInput,'saveForHalfSucceeded'|'evasion'>={},extra:DamageComponent[]=[],environment?:string){
 const a=c.state.actors[to],g=actors[to],p=c.profiles[to];
 const result=applyDamage({target:{hp:a.hp,maxHp:a.maxHp,tempHP:g?.tempHP??0,death:a.death,stable:a.stable,dead:a.dead,concentrating:!!a.concentrating,level:p.level,partySize:c.players.length},components:[{type,amount},...extra],defenses:{immunities:p.immunities,resistances:p.resistances,vulnerabilities:p.vulnerabilities,flatReductions:p.flatReductions,flatModifiers:p.flatModifiers},...save,critical,strictDnd2024:g?.config.strictDnd2024===true});
 a.hp=result.target.hp;a.death=result.target.death;a.stable=result.target.stable;a.dead=result.target.dead||(a.side==='enemy'&&a.hp===0);
 if(g)g.tempHP=result.target.tempHP;
 if(a.hp===0){a.conditions=[...new Set([...a.conditions,'Unconscious' as Condition,'Prone' as Condition])];a.concentrating=null;a.readied=null;}
 else if(result.concentration.required&&!partySpellSave(c,to,'con',result.concentration.dc!,rng).success){a.concentrating=null;if(a.readied?.response.kind==='spell')a.readied=null;}
 refreshPartySpellEffects(c);
 say(c,`${environment??c.profiles[from].name} → ${p.name}: ${result.damage} урона.`,`${environment??c.profiles[from].name} → ${p.name}: ${result.damage} damage.`,actors);
 return result.damage;
}
function guardians(c:PartyCombat,actors:Record<string,Session>,rng:RNG,mode:'created'|'move'|'end',mover?:string,previous?:Record<string,number>){
 const triggers=partyGuardiansTriggers(c,mode,mover,previous),amounts:Record<string,number>={};
 const saved=triggers.map(t=>{amounts[t.effectId]??=rollDice(rng,t.dice,8);return {t,save:partySpellSave(c,t.targetId,'wis',t.dc,rng,'spirit-guardians')};});
 for(const {t,save} of saved){if(!c.spellEffects?.some(e=>e.id===t.effectId))continue;
  const amount=amounts[t.effectId];damage(c,actors,t.sourceId,t.targetId,amount,t.type,false,rng,{saveForHalfSucceeded:save.success});
 }
 refreshPartyAuraSpeeds(c);
}
function finish(c:PartyCombat,actors:Record<string,Session>){
 // A simultaneous blast must finish every saved target, even if enemies fell
 // before a later ally's optional Inspiration decision pauses the packet.
 if(c.queue.some(e=>e.kind==='area-damage'&&e.cursor<e.targets.length))return;
 const opponents=Object.values(c.state.actors).filter(a=>a.side==='enemy');
 if(!opponents.length)throw new RangeError('Encounter has no opponents');
 if(opponents.every(a=>a.hp===0||a.dead)){c.outcome='won';say(c,'Противники повержены.','The enemies are defeated.',actors);}
 else if(c.players.every(id=>c.state.actors[id].dead)){c.outcome='lost';say(c,'Группа погибла.','The party has fallen.',actors);}
 // An unconscious party continues death saves; zero HP alone is not an invented death result.
 if(c.outcome){c.queue=[];c.window=undefined;c.state.windows=[];}
}
function targetable(c:PartyCombat,from:string,to:string){return directTargetGeometry(hydratePartyGrid(c),from,to).targetable;}
function canSee(c:PartyCombat,observer:string,target:string,actors:Record<string,Session>){
 if(c.state.actors[observer].conditions.includes('Blinded'))return false;
 const {distanceFeet:feet,targetable:clear}=directTargetGeometry(hydratePartyGrid(c),observer,target);
 if(!clear)return false;
 const light=c.tacticalScene?.lighting;if(!light)return !c.state.actors[target].conditions.includes('Invisible');
 const darkvision=actors[observer]?.pilot?.sheet.originMechanics.darkvisionFt;
 return lightingEffects({light,distanceFeet:feet,senses:darkvision?{darkvision}:{},targetInvisible:c.state.actors[target].conditions.includes('Invisible')}).canSeeTarget;
}
function reactionSpellAvailable(c:PartyCombat,actors:Record<string,Session>,id:string,spellId:'shield'|'counterspell'){
 const spell=PARTY_SPELLS[spellId];
 return canReact(c,id)&&!!c.profiles[id].spells[spellId]&&c.state.actors[id].reactionFeatures.includes(spellId)&&!!reactionPayment(c,id,spellId)&&spellsAllowed(c,actors,id)&&spellComponentsAvailable(c,actors,id,spell);
}
function reactionPayment(c:PartyCombat,id:string,spellId:'shield'|'counterspell'):SpellPayment|undefined{
 const pool=c.profiles[id].protectiveMagic;
 if(pool){if(!Number.isSafeInteger(pool.remaining)||pool.remaining<0||pool.remaining>pool.maximum||pool.maximum!==3||pool.recharge!=='long')throw new RangeError('Invalid Protective Magic use pool');return pool.remaining>0?{kind:'slotless'}:undefined;}
 return slot(c,id,PARTY_SPELLS[spellId].level);
}
function spendProtectiveMagic(c:PartyCombat,id:string){const pool=c.profiles[id].protectiveMagic;if(pool){if(pool.remaining<1)throw new RangeError('Protective Magic exhausted');pool.remaining--;}}
function counterspellGeometry(c:PartyCombat,id:string,from:string,actors:Record<string,Session>){
 const scene=hydratePartyGrid(c),source=scene.tokens[id],target=scene.tokens[from];
 return {distanceFeet:scene.distanceMetric==='euclidean'?euclideanDistanceFt(source,target):gridDistanceFt(source,target),canSeeCaster:canSee(c,id,from,actors)&&evaluateCover(scene,source,target)!=='total'};
}
function counterspellAvailable(c:PartyCombat,actors:Record<string,Session>,id:string,target:CastRef){
 const pending=c.casts[target.actorId]?.pendingCast;
 if(!pending||pending.castId!==target.castId||!pending.components.length||!opposing(c,id,target.actorId)||!reactionSpellAvailable(c,actors,id,'counterspell'))return false;
 const geometry=counterspellGeometry(c,id,target.actorId,actors);return geometry.canSeeCaster&&geometry.distanceFeet<=PARTY_SPELLS.counterspell.range;
}
function windowCast(c:PartyCombat,w:PartyWindow):CastRef|undefined{
 if(w.spellCast)return c.casts[w.spellCast.actorId]?.pendingCast?.castId===w.spellCast.castId?w.spellCast:undefined;
 // Saved pre-DEF-08 windows have no explicit identity. Bind only to their
 // currently pending queued cast, preserving the original reservation.
 const effect=c.queue.find((e):e is CastEffect=>e.kind==='cast'&&!!c.casts[e.from]?.pendingCast);
 const cast=effect&&c.casts[effect.from].pendingCast;return effect&&cast?{actorId:effect.from,castId:cast.castId}:undefined;
}
function windowChoices(c:PartyCombat,actors:Record<string,Session>,w:PartyWindow,id:string){
 if(w.trigger==='ready_trigger'){const trigger=c.state.windows.find(v=>v.id===w.id)?.trigger;if(!trigger)return [];return readiedChoices(c,actors,id,trigger.slice(trigger.indexOf(':')+1),trigger);}
 const target=windowCast(c,w);
 return (w.options[id]??[]).filter(option=>option.id==='shield'?reactionSpellAvailable(c,actors,id,'shield'):option.id==='counterspell'?!!target&&counterspellAvailable(c,actors,id,target):true);
}
function resumeWindow(c:PartyCombat,actors:Record<string,Session>,w:PartyWindow,rng:RNG){
 const top=c.state.windows.at(-1);if(!top||top.id!==w.id)throw new RangeError('Suspended reaction window is not current');
 for(const id of top.eligible.filter(id=>!top.responded.includes(id)))if(!windowChoices(c,actors,w,id).length)run(c,rng,e=>e.react(id,w.id,{kind:'pass'}));
 if(c.state.windows.at(-1)!.eligible.every(id=>c.state.windows.at(-1)!.responded.includes(id)))run(c,rng,e=>e.closeReactionWindow(w.id));
 else {let id='';run(c,rng,e=>{id=e.resumeReactionWindow(w.id);});c.window={...w,id};}
}

function combatMinute(c:PartyCombat){return partyCombatMinute(c);}
function inspirationToken(c:PartyCombat,id:string){const token=c.inspiration?.[id];return token&&token.expiresAtMinute>combatMinute(c)?token:undefined;}
function canPerceiveInspiration(c:PartyCombat,recipient:string,bard:string,actors:Record<string,Session>){return canSee(c,recipient,bard,actors)||!c.state.actors[recipient].conditions.includes('Deafened');}
function inspirationWindow(c:PartyCombat,actors:Record<string,Session>,rng:RNG,id:string,effect:Attack|DeathRoll|AreaDamage|PartyControlEffect|PartyEscapeEffect|PartyMasteryEffect|JumpLanding){
 const token=inspirationToken(c,id);if(!token||!actors[id]||c.state.actors[id].dead)return false;
 c.queue.unshift(effect);
 return open(c,actors,rng,'bardic_inspiration',{[id]:[{id:'bardic-inspiration',label:text(actors[id],`Вдохновение барда: добавить d${token.sides} после провала · без реакции`,`Bardic Inspiration: add d${token.sides} after failure · no Reaction`)}]});
}
function deathRoll(c:PartyCombat,actors:Record<string,Session>,effect:DeathRoll,rng:RNG){
 const a=c.state.actors[effect.from];
 if(a.dead||a.hp>0||a.stable)return;
 if(effect.capturePrevious){effect.previous={...a.death};effect.capturePrevious=false;}
 effect.face??=rollD20(rng);
 if(effect.face===20){a.hp=1;a.death={success:0,failure:0};a.stable=false;a.conditions=a.conditions.filter(v=>v!=='Unconscious');c.lastRoll={actorId:effect.from,kind:'death-save',face:20,bonus:0,total:20,success:true};return;}
 effect.spellBonus??=partySpellD20Bonus(c,effect.from,rng);
 if(!effect.inspirationChecked){effect.inspirationChecked=true;if(effect.face-2*a.exhaustion+effect.spellBonus<10&&inspirationWindow(c,actors,rng,effect.from,effect))return;}
 const total=effect.face-2*a.exhaustion+(effect.inspirationBonus??0)+effect.spellBonus,success=effect.face!==1&&total>=10;
 c.lastRoll={actorId:effect.from,kind:'death-save',face:effect.face,bonus:-2*a.exhaustion+(effect.spellBonus??0),total,success,...(effect.spellBonus?{spellBonus:effect.spellBonus}:{}),...(effect.inspirationBonus?{bardicBonus:effect.inspirationBonus}:{})};
 a.death={success:Math.min(3,effect.previous.success+(success?1:0)),failure:Math.min(3,effect.previous.failure+(success?0:effect.face===1?2:1))};
 a.stable=a.death.success>=3;a.dead=a.death.failure>=3;
}
function areaDamage(c:PartyCombat,actors:Record<string,Session>,effect:AreaDamage,rng:RNG){
 const spell=PARTY_SPELLS[effect.spellId];
 while(effect.cursor<effect.targets.length){
  const row=effect.targets[effect.cursor],id=row.target;
  if(!effect.inspirationChecked){effect.inspirationChecked=true;if(!row.save.success&&!row.save.automaticFailure&&inspirationWindow(c,actors,rng,id,effect))return;}
  const bardic=effect.inspirationBonus??0,total=row.save.total+bardic,success=!row.save.automaticFailure&&total>=effect.dc;
  if(!row.save.automaticFailure)c.lastRoll={actorId:id,kind:'saving-throw',ability:spell.ability,face:row.save.face,bonus:row.save.total-row.save.face,total,success,...(bardic?{bardicBonus:bardic}:{})};
  // Keep the raw shared roll intact: flat reductions precede saves/Evasion,
  // then resistance and vulnerability in the common damage authority.
  if(!success||spell.half)damage(c,actors,effect.from,id,effect.amount,spell.type,false,rng,{saveForHalfSucceeded:success,evasion:row.evasion});
  if(!success&&effect.spellId==='thunderwave'){
   const previous={...c.positions};partyGridPosition(c,id,lastReachablePosition(c,id,c.positions[id]+10*(Math.sign(c.positions[id]-c.positions[effect.from])||Number(effect.selection!.split('=')[1]))));guardians(c,actors,rng,'move',id,previous);
  }
  if(!success&&effect.spellId==='vicious-mockery')c.mockery[id]={from:effect.from,turn:c.state.turn};
  effect.cursor++;effect.inspirationChecked=false;effect.inspirationBonus=undefined;
 }
}
function startTurn(c:PartyCombat,actors:Record<string,Session>,rng:RNG,ender?:string){
 const index=ender===undefined?c.state.activeIndex:(c.state.activeIndex+1)%c.state.initiative.length,id=c.state.initiative[index].actorId;
 const previous=structuredClone(c.state.actors[id]);
 const order=!!(c.players.includes(id)&&c.hazards?.[id]?.burning&&previous.hp===0&&!previous.dead&&!previous.stable);
 if(order)c.state.actors[id].stable=true; // Defer the engine's automatic death save until the owner's ordering choice.
 run(c,rng,e=>{if(ender!==undefined)e.endTurn(ender);e.startTurn();});
 if(!c.state.actors[id].readied&&c.readiedSpells)delete c.readiedSpells[id];
 partyMonsterStart(c,id,rng);
 if(order){c.state.actors[id].stable=previous.stable;c.startHazardOrder={actorId:id,turn:c.state.turn};return;}
 const event=c.state.events.findLast(e=>e.turn===c.state.turn&&e.actorId===id&&e.kind==='death-save');
 const detail=event?.detail as {face:number;revived:boolean}|undefined;
 if(detail)c.lastRoll={actorId:id,kind:'death-save',face:detail.face,bonus:-2*previous.exhaustion,total:detail.face-2*previous.exhaustion,success:detail.face===20||detail.face!==1&&detail.face-2*previous.exhaustion>=10};
 if(detail&&!detail.revived&&(c.spellEffects?.some(e=>['bless','bane'].includes(e.spellId)&&e.targets.includes(id))||detail.face-2*previous.exhaustion<10&&inspirationToken(c,id))){
  const a=c.state.actors[id];a.death={...previous.death};a.dead=previous.dead;a.stable=previous.stable;
  c.queue.unshift({kind:'death-roll',from:id,face:detail.face,previous:{...previous.death}});
 }
 if(c.hazards?.[id]?.burning)c.queue.splice(c.queue[0]?.kind==='death-roll'&&c.queue[0].from===id?1:0,0,{kind:'burning-tick',from:id});
}

function attackRoll(c:PartyCombat,actors:Record<string,Session>,effect:Attack,rng:RNG){
 const {from,to,weapon}=effect;if(effect.face===undefined&&!alive(c,from)||c.state.actors[to].dead)return;
 const a=c.state.actors[from],b=c.state.actors[to],d=distance(c,from,to);if(d>weapon.longRange)return;
 const {cover,acBonus}=directTargetGeometry(hydratePartyGrid(c),from,to),coverAC=acBonus??0;
 if(cover==='total'){say(c,`${c.profiles[from].name}: цель за полным укрытием.`,`${c.profiles[from].name}: target has Total Cover.`,actors);return;}
 if(effect.face===undefined){const advantage=attackAdvantage(effect.attackerConditions??a.conditions,b.conditions,{distanceFeet:d,targetIsGrappler:!partyGrappledAttackDisadvantage(c,from,to)});const nearEnemy=weapon.ranged&&Object.values(c.state.actors).some(v=>v.side!==a.side&&alive(c,v.id)&&distance(c,from,v.id)<=5&&canSee(c,v.id,from,actors));
  const lighting=c.tacticalScene?.lighting?{sees:canSee(c,from,to,actors),seen:canSee(c,to,from,actors)}:undefined;
  const helpAdvantage=consumeAttackHelp(c.state,from,to),mastery=consumePartyMasteryAttack(c,from,to);
  if(!effect.spellId&&!effect.weaponId&&actors[from]&&(weapon.name===c.profiles[from].weapon.name||weapon.name===c.profiles[from].dagger.name))effect.weaponId=characterEquipment(actors[from].pilot!.sheet).weapon??undefined;
  notePartyLightAttack(c,actors,from,effect);
  const hasAdvantage=bloodiedFrenzy(c,from)||partyIsSqueezing(c,to)||mastery.advantage||helpAdvantage||advantage.advantage||!!c.guiding[to]||!!lighting&&!lighting.seen,hasDisadvantage=partyIsSqueezing(c,from)||mastery.disadvantage||!!lighting&&!lighting.sees||advantage.disadvantage||combatDodgeBenefits(b,canSee(c,to,from,actors)).attackDisadvantage||d>weapon.range||nearEnemy||!!c.mockery[from];
  effect.advantageMode=hasAdvantage===hasDisadvantage?0:hasAdvantage?1:-1;
  effect.face=rollD20(rng,hasAdvantage,hasDisadvantage);
  delete c.guiding[to];delete c.mockery[from];
 }
 effect.spellBonus??=partySpellD20Bonus(c,from,rng);
 const hit=resolveAttack(effect.face,weapon.bonus+(effect.inspirationBonus??0)+(effect.spellBonus??0),partySpellAC(c,to)+coverAC,{targetConditions:b.conditions,distanceFeet:d});
 c.lastRoll={actorId:from,kind:'attack',face:effect.face,bonus:weapon.bonus+(effect.spellBonus??0),...(effect.spellBonus?{spellBonus:effect.spellBonus}:{}),total:hit.total,success:hit.hit,...(effect.inspirationBonus?{bardicBonus:effect.inspirationBonus}:{})};
 if(!hit.hit&&!effect.inspirationChecked){effect.inspirationChecked=true;if(inspirationWindow(c,actors,rng,from,effect))return;}
 if(hit.hit&&!effect.shieldChecked){effect.shieldChecked=true;c.queue.unshift(effect);if(shieldWindow(c,actors,rng,to,'attack_hit'))return;c.queue.shift();}
 const final=resolveAttack(effect.face,weapon.bonus+(effect.inspirationBonus??0)+(effect.spellBonus??0),partySpellAC(c,to)+coverAC,{targetConditions:b.conditions,distanceFeet:d});
 c.lastRoll.success=final.hit;
 if(final.hit){
  if(!effect.sneakChecked){
   effect.sneakChecked=true;
   const dice=partySneakAttackDice(c,actors,effect);
   if(dice){c.queue.unshift(effect);if(open(c,actors,rng,'sneak_attack',{[from]:[{id:'sneak-attack',uiKey:'SneakAttackUse',uiArgs:{Dice:dice},label:text(actors[from],`Скрытая атака · +${dice}d6 · без реакции`,`Sneak Attack · +${dice}d6 · no Reaction`)}]}))return;c.queue.shift();}
  }
  if(!effect.smiteChecked){
   effect.smiteChecked=true;const options=partySmiteChoices(c,actors,effect,final.critical);
   if(options.length){c.queue.unshift(effect);if(open(c,actors,rng,'divine_smite',{[from]:options}))return;c.queue.shift();}
  }
  effect.rolledDamage??=Math.max(0,rollDice(rng,weapon.count*(final.critical?2:1),weapon.sides)+rollDice(rng,(effect.sneakDice??0)*(final.critical?2:1),6)+weapon.flat);
  if(!effect.deflectChecked){effect.deflectChecked=true;
   const monk=partyMonkDeflect(actors[to]);
   if(effect.rolledDamage>0&&canReact(c,to)&&monk&&(monk.monkLevel>=13||['bludgeoning','piercing','slashing'].includes(weapon.type))){
    c.queue.unshift(effect);
    if(open(c,actors,rng,'deflect_attacks',{[to]:[{id:'deflect-attacks',uiKey:'DeflectAttacksReaction',uiArgs:{Damage:effect.rolledDamage},label:text(actors[to],`Отражение атак · ${effect.rolledDamage} урона · реакция, без Фокуса`,`Deflect Attacks · ${effect.rolledDamage} damage · Reaction, no Focus`)}]}))return;
    c.queue.shift();
   }
  }
  const dealt=damage(c,actors,from,to,Math.max(0,effect.rolledDamage-(effect.damageReduction??0)),weapon.type,final.critical,rng,{},effect.smiteDamage===undefined?[]:[{type:'radiant',amount:effect.smiteDamage}]);
  const mastery=masteryEffectFor(c,actors,effect,true,dealt>0);if(mastery)c.queue.unshift(mastery);
  if(effect.spellId==='ray-of-sickness'||effect.spellId==='chill-touch')addPartySpellEffect(c,{id:`${effect.spellId}:${c.state.turn}:${from}:${to}`,sourceId:from,spellId:effect.spellId,targets:[to],dc:0,concentration:false,expiresAtMinute:combatMinute(c)+1,endOfSourceTurn:c.state.turn,...(effect.spellId==='ray-of-sickness'?{condition:'Poisoned' as Condition}:{})});
  if(effect.spellId==='guiding-bolt')c.guiding[to]={from,turn:c.state.turn};
  if(effect.spellId==='ray-of-frost'){if(!c.slow[to])b.speed=Math.max(0,b.speed-10);c.slow[to]=from;}
 }else {say(c,`${c.profiles[from].name}: промах (${final.total}).`,`${c.profiles[from].name}: miss (${final.total}).`,actors);const mastery=masteryEffectFor(c,actors,effect,false,false);if(mastery)c.queue.unshift(mastery);}
}
function partySneakAttackDice(c:PartyCombat,actors:Record<string,Session>,effect:Attack):number{
 const g=actors[effect.from],sheet=g?.pilot?.sheet,mode=effect.advantageMode;
 // A legacy suspended attack without its original advantage mode cannot
 // manufacture eligibility; its already committed result still resolves.
 if(!sheet||effect.spellId||mode===undefined||mode<0||c.sneakAttackUsed?.[effect.from]===c.state.turn||c.weaponsStowed?.includes(effect.from))return 0;
 const equipped=characterEquipment(sheet).weapon,weapon=equipped&&CHARACTER_WEAPONS[equipped],dice=sheet.mechanics.sneakAttackDice;
 if(!dice||!weapon||!weapon.finesse&&!weapon.ranged)return 0;
 const scene=hydratePartyGrid(c),near=(id:string)=>(scene.distanceMetric==='euclidean'?euclideanDistanceFt(scene.tokens[id],scene.tokens[effect.to]):gridDistanceFt(scene.tokens[id],scene.tokens[effect.to]))<=5;
 const ally=Object.values(c.state.actors).some(a=>a.id!==effect.from&&a.side===c.state.actors[effect.from].side&&alive(c,a.id)&&conditionEffects(a.conditions,a.exhaustion).canAct&&near(a.id));
 return mode===1||ally?dice:0;
}
function smitePayment(action:string):SpellPayment|undefined{
 if(action==='divine-smite:free')return {kind:'slotless'};
 const match=/^divine-smite:(standard|pact):([1-9])$/.exec(action);return match?{kind:'slot',pool:match[1] as 'standard'|'pact',level:Number(match[2])}:undefined;
}
function smiteDice(c:PartyCombat,target:string,level:number,critical:boolean){return (2+Math.max(0,level-1)+(['Fiend','Undead'].includes(c.profiles[target].creatureType??'')?1:0))*(critical?2:1);}
function partySmiteChoices(c:PartyCombat,actors:Record<string,Session>,effect:Attack,critical:boolean):Choice[]{
 const id=effect.from,g=actors[id],sheet=g?.pilot?.sheet,paladin=sheet?.classes.find(v=>v.classId==='paladin'),casting=sheet?.spellcasting.find(v=>v.classId==='paladin');
 if(!g||!sheet||!paladin||!casting||activeId(c)!==id||effect.spellId||!alive(c,id)||!conditionEffects(c.state.actors[id].conditions,c.state.actors[id].exhaustion).canAct||c.state.ledger.bonusAction!==null||c.casts[id]?.pendingCast||!spellsAllowed(c,actors,id)||g.flags.includes('silence')||!spellComponentsAvailable(c,actors,id,PARTY_SPELLS['divine-smite']))return [];
 if(paladin.level<2&&!c.profiles[id].spells['divine-smite'])return [];
 const equipped=characterEquipment(sheet).weapon;
 // The 2024 trigger names a Melee weapon category, not a melee attack:
 // throwing a Spear or Dagger qualifies, a Bow and a spell attack do not.
 if(effect.weapon.name!=='Unarmed Strike'&&(!equipped||CHARACTER_WEAPONS[equipped].ranged))return [];
 const options:Choice[]=[],payments:SpellPayment[]=[];
 if(paladin.level>=2&&(sheet.resources['divine-smite-free']?.remaining??0)>0)payments.push({kind:'slotless'});
 if(slot(c,id,1)){
  c.profiles[id].standardSlots.forEach((remaining,index)=>{if(remaining>0)payments.push({kind:'slot',pool:'standard',level:index+1});});
  const pact=c.profiles[id].pact;if(pact.remaining>0&&pact.level>=1)payments.push({kind:'slot',pool:'pact',level:pact.level});
 }
 for(const payment of payments){
  const free=payment.kind==='slotless',level=payment.kind==='slot'?payment.level:1,Dice=smiteDice(c,effect.to,level,critical);
  options.push({id:free?'divine-smite:free':`divine-smite:${payment.pool}:${level}`,uiKey:free?'DivineSmiteFree':payment.pool==='pact'?'DivineSmitePact':'DivineSmiteSlot',uiArgs:{Dice,Level:level},label:text(g,`Божественная кара · +${Dice}d8 излучением · ${free?'бесплатное применение класса':payment.pool==='pact'?`ячейка Магии договора ${level}`:`ячейка ${level}`} · бонусное действие`,`Divine Smite · +${Dice}d8 Radiant · ${free?'free class use':payment.pool==='pact'?`Pact Magic slot ${level}`:`spell slot ${level}`} · Bonus Action`)});
 }
 return options;
}
function deflectRedirectOptions(c:PartyCombat,actors:Record<string,Session>,effect:DeflectRedirect):Choice[]{
 const monk=partyMonkDeflect(actors[effect.from]);
 if(!monk||(actors[effect.from].pilot!.sheet.resources.focus?.remaining??0)<1)return [];
 const scene=hydratePartyGrid(c),source=scene.tokens[effect.from],range=effect.ranged?60:5;
 return Object.keys(c.state.actors).filter(id=>!c.state.actors[id].dead&&canSee(c,effect.from,id,actors))
  .filter(id=>(scene.distanceMetric==='euclidean'?euclideanDistanceFt(source,scene.tokens[id]):gridDistanceFt(source,scene.tokens[id]))<=range)
  .filter(id=>!effect.ranged||evaluateCover(scene,source,scene.tokens[id])!=='total')
  .map(id=>({id:`deflect-redirect:${id}`,uiKey:'DeflectRedirectTarget',uiArgs:{TargetName:c.profiles[id].name,FocusCost:1,PlayerName:c.profiles[effect.from].name,ReducedDamage:effect.reducedDamage},label:text(actors[effect.from],`Перенаправить: ${c.profiles[id].name} · 1 Фокус`,`Redirect: ${c.profiles[id].name} · 1 Focus`)}));
}
function deflectRedirect(c:PartyCombat,actors:Record<string,Session>,effect:DeflectRedirect,rng:RNG){
 if(effect.checked)return;effect.checked=true;
 const options=deflectRedirectOptions(c,actors,effect);if(!options.length)return;
 c.queue.unshift(effect);if(open(c,actors,rng,'deflect_redirect',{[effect.from]:options}))return;c.queue.shift();
}
function shieldWindow(c:PartyCombat,actors:Record<string,Session>,rng:RNG,to:string,trigger:string){
 if(!reactionSpellAvailable(c,actors,to,'shield'))return false;
 return open(c,actors,rng,trigger,{[to]:[{id:'shield',label:text(actors[to],'Щит · реакция, ячейка ≥ 1, +5 КД','Shield · reaction, slot ≥ 1, +5 AC')}]});
}
function casting(c:PartyCombat,actors:Record<string,Session>,effect:Extract<Effect,{kind:'cast'}>,rng:RNG){
 const {from,to:selection,spellId}=effect,spell=PARTY_SPELLS[spellId];
 if(effect.heldSlotLevel!==undefined){resolvePartySpellEffect(c,actors,effect,rng,effect.heldSlotLevel);return;}
 const cast=spellState(c,actors,from);if(!cast.pendingCast||effect.castId&&cast.pendingCast.castId!==effect.castId)return;
 const ref={actorId:from,castId:cast.pendingCast.castId};effect.castId=ref.castId;
 if(!alive(c,from)){settleReaction(c,from,ref.castId,'lost');writeSpell(c,from,completeSpellCast(cast,ref.castId,'countered').state,rng,actors);if(effect.smiteAttack)c.queue.unshift(effect.smiteAttack);return;}
 if(effect.stage!=='effect'){
  effect.stage='effect';c.queue.unshift(effect);
  const options:Record<string,Choice[]>={};
  for(const id of Object.keys(c.state.actors))if(counterspellAvailable(c,actors,id,ref))options[id]=[{id:'counterspell',label:text(actors[id],`Контрзаклинание: ${c.profiles[from].name} · реакция, ячейка ≥ 3`,`Counterspell: ${c.profiles[from].name} · reaction, slot ≥ 3`)}];
  if(open(c,actors,rng,'spell_cast',options)){c.window!.spellCast=ref;return;}c.queue.shift();
 }
 if(spell.kind==='shield'){
  settleReaction(c,from,ref.castId,'resolved');writeSpell(c,from,completeSpellCast(cast,ref.castId,'resolved').state,rng,actors);if(!c.shields.includes(from))c.shields.push(from);
  say(c,`${c.profiles[from].name}: Щит, +5 КД.`,`${c.profiles[from].name}: Shield, +5 AC.`,actors);return;
 }
 if(spell.kind==='counterspell'){
  const target=effect.counterTarget,targetState=target&&spellState(c,actors,target.actorId);
  if(!target||!targetState?.pendingCast||targetState.pendingCast.castId!==target.castId)throw new RangeError('Counterspell target cast is no longer pending');
  const result=resolveCounterspellWindow({target:targetState,counterspeller:cast,saveDC:c.profiles[from].spells.counterspell.dc,targetConSaveBonus:c.profiles[target.actorId].conSave+partySpellD20Bonus(c,target.actorId,rng),saveAdvantage:!!c.profiles[target.actorId].savingThrowAdvantages?.includes('con'),saveDisadvantage:false},rng);
  settleReaction(c,from,ref.castId,'resolved');writeSpell(c,from,result.counterspeller.state,rng,actors);
  // A successful save leaves the target pending for other eligible responses.
  // Its queued continuation commits the slot once, after that window closes.
  if(result.countered){
   settleReaction(c,target.actorId,target.castId,'countered');writeSpell(c,target.actorId,result.target.state,rng,actors);
   if(c.queue.some(e=>e.kind==='cast'&&e.from===target.actorId&&e.castId===target.castId&&e.readyTrigger)){c.state.actors[target.actorId].readied=null;c.state.actors[target.actorId].concentrating=null;}
   c.queue=c.queue.flatMap(e=>e.kind!=='cast'||e.from!==target.actorId||(e.castId??target.castId)!==target.castId?[e]:e.smiteAttack?[e.smiteAttack]:[]);
   say(c,'Контрзаклинание: заклинание прервано, ячейка цели сохранена.','Counterspell: interrupted; target spell slot retained.',actors);
  }else say(c,'Контрзаклинание: цель преуспела в спасброске Телосложения.','Counterspell: target succeeded on its Constitution save.',actors);
  return;
 }
 if(spell.kind==='smite'){
  const attack=effect.smiteAttack;if(!attack||attack.from!==from||!attack.smiteChecked||effect.smiteCritical===undefined)throw new RangeError('Divine Smite has no committed triggering hit');
  const resolved=completeSpellCast(cast,ref.castId,'resolved');writeSpell(c,from,resolved.state,rng,actors);
  const level=resolved.cast.payment.kind==='slot'?resolved.cast.payment.level:1;
  attack.smiteDamage=rollDice(rng,smiteDice(c,attack.to,level,effect.smiteCritical),8);
  c.queue.unshift(attack,{kind:'ready',from,trigger:`spell:${from}`});
  say(c,`${c.profiles[from].name}: Божественная кара, ${attack.smiteDamage} излучением к попаданию.`,`${c.profiles[from].name}: Divine Smite adds ${attack.smiteDamage} Radiant damage to the hit.`,actors);return;
 }
 if(effect.readyTrigger){
  const resolved=completeSpellCast(cast,ref.castId,'resolved');writeSpell(c,from,resolved.state,rng,actors);
  if(c.state.actors[from].readied?.response.kind!=='spell')throw new RangeError('Readied spell declaration was lost');
  (c.readiedSpells??={})[from]={spellId,selection,slotLevel:resolved.cast.payment.kind==='slot'?resolved.cast.payment.level:0};
  c.state.actors[from].concentrating=`ready:${spellId}`;
  c.queue.unshift({kind:'ready',from,trigger:`spell:${from}`});
  say(c,`${c.profiles[from].name}: заклинание подготовлено; удерживается концентрацией до начала следующего хода.`,`${c.profiles[from].name}: spell readied; held with Concentration until the next turn starts.`,actors);return;
 }
 resolvePartySpellEffect(c,actors,effect,rng);
}
function resolvePartySpellEffect(c:PartyCombat,actors:Record<string,Session>,effect:CastEffect,rng:RNG,heldSlotLevel?:number){
 const {from,to:selection,spellId}=effect,spell=PARTY_SPELLS[spellId];
 const gridAim=spellId==='fireball'?(effect.gridAim??partyFireballAim(c,from,selection)):undefined;
 if(spellId==='fireball'&&!gridAim)throw new RangeError('Fireball origin is blocked or outside the tactical scene');
 const targets=gridAim?partyGridTargets(gridAim,from):partySpellTargets(c,from,spell,selection),to=targets[0];
 if(spellId==='magic-missile'&&!effect.shieldChecked){effect.shieldChecked=true;c.queue.unshift(effect);if(shieldWindow(c,actors,rng,to,'magic_missile'))return;c.queue.shift();}
 let slotLevel=heldSlotLevel;
 if(slotLevel===undefined){const state=spellState(c,actors,from),resolved=completeSpellCast(state,effect.castId!,'resolved');writeSpell(c,from,resolved.state,rng,actors);slotLevel=resolved.cast.payment.kind==='slot'?resolved.cast.payment.level:0;}
 const scale=c.profiles[from].level>=17?4:c.profiles[from].level>=11?3:c.profiles[from].level>=5?2:1;
 const count=spell.level?spell.dice+(spell.upcast??0)*(slotLevel-spell.level):spell.dice*scale;
 const castingProfile=c.profiles[from].spells[spellId];
 if(heldSlotLevel===undefined)c.queue.unshift({kind:'ready',from,trigger:`spell:${from}`});
 if(spell.kind==='attack'){
  const beam=spellId==='eldritch-blast';for(let i=0;i<(beam?scale:1);i++)c.queue.unshift({kind:'attack',from,to,spellId,weapon:{name:spell.en,count:beam?1:count,sides:spell.sides,flat:0,bonus:castingProfile.bonus,range:spell.range,longRange:spell.range,type:spell.type,ranged:!spell.melee}});
 }else if(spell.kind==='heal'){
  const ability=actors[from]?modifier(actors[from].pilot!.sheet.abilities[castingProfile.ability]):castingProfile.bonus-(2+Math.floor((c.profiles[from].level-1)/4));
  const amount=Math.max(0,rollDice(rng,count,spell.sides)+ability);
  const healed:Record<string,number>={};
  for(const target of targets){const a=c.state.actors[target],before=a.hp;
   if(!a.dead&&!c.spellEffects?.some(e=>e.spellId==='chill-touch'&&e.targets.includes(target))){a.hp=Math.min(a.maxHp,a.hp+amount);if(a.hp>0){a.death={success:0,failure:0};a.stable=false;a.conditions=a.conditions.filter(v=>v!=='Unconscious');}}
   healed[target]=a.hp-before;
  }
  say(c,`${c.profiles[from].name}: ${spell.ru}, ${targets.map(t=>`${c.profiles[t].name} +${healed[t]} ХП`).join(', ')}.`,`${c.profiles[from].name}: ${spell.en}, ${targets.map(t=>`${c.profiles[t].name} +${healed[t]} HP`).join(', ')}.`,actors);
 }else if(spell.kind==='auto'){
  if(!c.shields.includes(to)){const dart=rollDice(rng,1,4)+1;damage(c,actors,from,to,dart*count,spell.type,false,rng);}else say(c,'Щит поглотил волшебные стрелы.','Shield blocked Magic Missile.',actors);
 }else if(spell.kind==='save'){
  // One simultaneous area damage roll, independent saves, then canonical defenses.
  const amount=targets.length?rollDice(rng,count,spell.sides):0;
  const savedTargets=targets.map(target=>({target,save:partySpellSave(c,target,spell.ability!,castingProfile.dc,rng,spellId,spell.ability==='dex'&&spellId!=='sacred-flame'?(coverBonus(gridAim?gridAim.evaluation.coverByTarget[target]??'none':partySpellCover(c,from,spell,selection,target)).dexSaveBonus??0):0)}));
  if(gridAim)ignitePartyGridObjects(c,gridAim);
  c.queue.unshift({kind:'area-damage',from,spellId,selection,amount,dc:castingProfile.dc,cursor:0,targets:savedTargets.map(({target,save})=>({target,save,evasion:Boolean(spell.half&&spell.ability==='dex'&&c.profiles[target].evasion&&conditionEffects(c.state.actors[target].conditions,c.state.actors[target].exhaustion).canAct)}))});
 }else if(spell.kind==='aura'){
  const id=`spell:${from}:${c.state.turn}:${spellId}`,alignment=(actors[from] as PartyMagicSession).partySpellAlignment!;
  c.state.actors[from].concentrating=id;c.state.actors[from].readied=null;
  addPartySpellEffect(c,{id,sourceId:from,spellId,targets:[],excludedIds:selection.slice(8)==='none'?[]:selection.slice(8).split(','),dc:castingProfile.dc,concentration:true,expiresAtMinute:combatMinute(c)+10,damageDice:count,damageType:alignment==='evil'?'necrotic':'radiant',lastTriggeredTurn:{}});
  refreshPartyAuraSpeeds(c);
 }else if(spell.kind==='buff'||spell.kind==='control'){
  const affected=targets.filter(target=>spell.kind==='buff'||!partySpellSave(c,target,spell.ability!,castingProfile.dc,rng,spellId).success);
  const id=`spell:${from}:${c.state.turn}:${spellId}`;
  const condition=spellId==='blindness-deafness'?(selection.startsWith('deaf=')?'Deafened':'Blinded'):spell.condition;
  if(spell.concentration){c.state.actors[from].concentrating=id;c.state.actors[from].readied=null;refreshPartySpellEffects(c);}
  addPartySpellEffect(c,{id,sourceId:from,spellId,targets:affected,dc:castingProfile.dc,concentration:!!spell.concentration,expiresAtMinute:combatMinute(c)+(spell.concentration??spell.duration!),...(condition?{condition}:{})});
  say(c,`${spell.ru}: ${affected.map(t=>c.profiles[t].name).join(', ')||'нет затронутых целей'}.`,`${spell.en}: ${affected.map(t=>c.profiles[t].name).join(', ')||'no affected targets'}.`,actors);
 }
}
function startCast(c:PartyCombat,actors:Record<string,Session>,from:string,to:string,spellId:string,rng:RNG,readyTrigger?:string){
 if(!spellsAllowed(c,actors,from))throw new RangeError('Spellcasting is suppressed by the actual environment');
 const spell=PARTY_SPELLS[spellId],gridAim=spellId==='fireball'?partyFireballAim(c,from,to):undefined;
 if(spellId==='fireball'&&!gridAim)throw new RangeError('Fireball origin is blocked or out of range');
 if(spell.concentration||readyTrigger){c.state.actors[from].concentrating=null;c.state.actors[from].readied=null;refreshPartySpellEffects(c);}
 const payment=spell.level?slot(c,from,spell.level):{kind:'slotless' as const};if(!payment)throw new RangeError('No legal spell payment');
 const state=beginSpellCast(spellState(c,actors,from),{castId:`cast:${c.state.turn}:${c.state.events.length+1}:${from}`,turnId:String(c.state.turn),spellId,spellLevel:spell.level,cost:spell.cost,payment,components:spell.components});
 run(c,rng,e=>{if(readyTrigger)e.takeAction(from,{action:'Ready',trigger:readyTrigger,response:{kind:'spell',spellId,slotSpent:false},verbal:spell.components.includes('V')});else if(spell.cost==='bonusAction')e.bonusAction(from,spellId,{payload:{spellId,to}});else e.takeAction(from,{action:'Magic',slotSpent:false,payload:{spellId,to},verbal:spell.components.includes('V')});});
 c.casts[from]=state;c.queue.unshift({kind:'cast',from,to,spellId,castId:state.pendingCast!.castId,...(readyTrigger?{readyTrigger}:{}),...(gridAim?{gridAim}:{})});
}
function jumpLanding(c:PartyCombat,actors:Record<string,Session>,effect:JumpLanding,rng:RNG){
 const actor=c.state.actors[effect.from],g=actors[effect.from];if(!g||actor.dead)return;
 if(effect.face===undefined){
  effect.face=rollD20(rng,false,conditionEffects(actor.conditions,actor.exhaustion).abilityCheckDisadvantage);
  const training=g.hero.expertiseSkills?.includes('acrobatics')?'expertise':g.hero.skillProficiencies?.includes('acrobatics')?'proficient':'none';
  effect.bonus=skillBonus(g.pilot!.sheet.abilities,'acrobatics',g.hero.level,training,actor.exhaustion);
  if(training==='none'&&g.hero.jackOfAllTrades)effect.bonus+=Math.floor((2+Math.floor((g.hero.level-1)/4))/2);
 }
 if(!effect.inspirationChecked){effect.inspirationChecked=true;if(effect.face+effect.bonus!<10&&inspirationWindow(c,actors,rng,effect.from,effect))return;}
 const bonus=effect.bonus!+(effect.inspirationBonus??0),total=effect.face+bonus,success=total>=10;
 c.lastRoll={actorId:effect.from,kind:'ability-check',ability:'dex',face:effect.face,bonus,total,success};
 if(!success&&!actor.conditions.includes('Prone'))actor.conditions.push('Prone');
 say(c,`${c.profiles[effect.from].name}: приземление, Акробатика ${total} / СЛ10 · ${success?'устоял':'Ничком'}.`,`${c.profiles[effect.from].name}: landing, Acrobatics ${total} / DC10 · ${success?'standing':'Prone'}.`,actors);
}
function lastReachablePosition(c:PartyCombat,id:string,to:number){
 const start=c.positions[id],direction=Math.sign(to-start);let reached=start;
 for(let next=start+direction*5;direction&&Math.abs(next-start)<=Math.abs(to-start);next+=direction*5){
  const admission=partyGridMove(c,id,next);
  if(admission.allowed)reached=next;
  // Occupancy forbids ending here; an intermediate occupied cell does not
  // turn into a solid wall. The full path to every later endpoint is rechecked.
  else if(admission.reason!=='occupied')break;
 }
 return reached;
}
function move(c:PartyCombat,actors:Record<string,Session>,effect:Extract<Effect,{kind:'move'}>,rng:RNG){
 if(!alive(c,effect.from)||movementSpeed(c.state.actors[effect.from].speed,c.state.actors[effect.from].conditions,c.state.actors[effect.from].exhaustion)<=0)return;
 if(effect.dragTarget&&!c.grapples?.some(g=>g.from===effect.from&&g.to===effect.dragTarget))return;
 if(!effect.jump)effect.to=partyEnvironmentMovementDestination(c,effect.from,effect.to);
 if(effect.readied){const maximum=partyMovementPlan(c,effect.from,0).speedFeet/partyMovementPlan(c,effect.from,1).cost;effect.to=lastReachablePosition(c,effect.from,c.positions[effect.from]+Math.sign(effect.to-c.positions[effect.from])*Math.min(maximum,Math.abs(effect.to-c.positions[effect.from])));}
 if(effect.y!==undefined){
  const scene=hydratePartyGrid(c),token=scene.tokens[effect.from],step=partyMovementPlan(c,effect.from,5);
  if(!c.srdEncounter||gridDistanceFt(token,{x:effect.to,y:effect.y,z:token.z})!==5||
    step.cost+c.state.ledger.movementSpent>step.speedFeet*(1+c.state.ledger.dashCount)||!partyGridMove(c,effect.from,effect.to,effect.y).allowed)return;
 }else if(!c.players.includes(effect.from)){const actor=c.state.actors[effect.from],left=Math.max(0,partyMovementPlan(c,effect.from,0).speedFeet*(1+c.state.ledger.dashCount)-c.state.ledger.movementSpent),feet=Math.min(Math.abs(effect.to-c.positions[effect.from]),left/partyMovementPlan(c,effect.from,1).cost);effect.to=lastReachablePosition(c,effect.from,c.positions[effect.from]+Math.sign(effect.to-c.positions[effect.from])*feet);}
 const drag=effect.dragTarget?partyDragPlan(c,actors,effect.from,effect.dragTarget,effect.to-c.positions[effect.from]):undefined;
 if(effect.dragTarget&&!drag)throw new RangeError('Grapple carrying route unavailable');
 const admission=partyGridMove(c,effect.from,effect.to,effect.y);if(!drag&&!admission.allowed)throw new RangeError(`Party movement blocked: ${admission.reason}`);
 const from=effect.from,checked=effect.opportunityChecked??=[];
 for(const id of Object.keys(c.state.actors))if(id!==effect.dragTarget&&opposing(c,id,from)&&!checked.includes(id)&&canReact(c,id)&&distance(c,from,id)<=5&&distanceAfterStep(c,effect,id)>5&&!c.state.actors[from].disengaged&&canSee(c,id,from,actors)){
  checked.push(id);c.queue.unshift(effect);
  const opts={[id]:[{id:'opportunity',label:text(actors[id],'Провоцированная атака · реакция','Opportunity Attack · reaction')}]};
  if(open(c,actors,rng,'opportunity_attack',opts,{moverId:from,attackerId:id,to:effect.to,y:effect.y})){
   if(!actors[id])respond(c,actors,id,'opportunity',rng);return;
  }c.queue.shift();
 }
 const previous={...c.positions},feet=effect.y===undefined?Math.abs(effect.to-c.positions[from]):5;
 if(drag){const cost=partyMovementPlan(c,from,feet).cost+drag.extraCost,left=partyMovementPlan(c,from,0).speedFeet*(1+c.state.ledger.dashCount)-c.state.ledger.movementSpent;if(cost>left)throw new RangeError('Insufficient movement for carrying grappled target');}
 let landingCheck=false;
 if(effect.jump){
  let plan;try{plan=partyJumpPlan(c,actors,from,effect.jump);}catch(error){if(!(error instanceof RangeError))throw error;say(c,'Прыжок остановлен: условия движения изменились.','Jump stopped: movement conditions changed.',actors);return;}
  if(plan.to!==effect.to){say(c,'Прыжок остановлен после смещения.','Jump stopped after displacement.',actors);return;}
  run(c,rng,e=>e.jump(from,effect.jump!.kind,plan.feet,effect.jump!.runUpFeet));
  c.state.ledger.movementSpent+=plan.cost-plan.feet-effect.jump.runUpFeet;landingCheck=plan.landingCheck;
  say(c,`${c.profiles[from].name}: прыжок ${effect.jump.kind==='long'?'в длину':'в высоту'} ${plan.feet} фт; перемещение ${plan.cost} фт.`,`${c.profiles[from].name}: ${effect.jump.kind==='long'?'Long':'High'} Jump ${plan.feet} ft; movement ${plan.cost} ft.`,actors);
 }else if(!effect.readied){
  const plan=partyMovementPlan(c,from,feet),walkingSpeed=c.state.actors[from].speed;
  c.state.actors[from].speed=plan.baseSpeedFeet;run(c,rng,e=>e.move(from,plan.intent));c.state.actors[from].speed=walkingSpeed;
 }
 if(drag){c.state.ledger.movementSpent+=drag.extraCost;applyPartyDrag(c,from,effect.dragTarget!,drag);guardians(c,actors,rng,'move',effect.dragTarget!,previous);}else partyGridPosition(c,from,effect.to,effect.y);
 refreshPartyGrapples(c);guardians(c,actors,rng,'move',from,previous);
 c.queue.unshift({kind:'ready',from,trigger:`movement:${from}`});
 if(landingCheck)c.queue.unshift({kind:'jump-landing',from});
}
function readiedChoices(c:PartyCombat,actors:Record<string,Session>,id:string,from:string,trigger:string):Choice[]{
  const a=c.state.actors[id],response=a.readied?.response;
  if(a.readied?.trigger!==trigger||!response||!canReact(c,id)||!canSee(c,id,from,actors))return [];
  if(response.kind==='move'){
   const maximum=partyMovementPlan(c,id,0).speedFeet/partyMovementPlan(c,id,1).cost;
   const routes:Choice[]=[];for(let feet=5;feet<=maximum;feet+=5)for(const direction of [-1,1])if(partyGridMove(c,id,c.positions[id]+direction*feet).allowed)routes.push({id:`ready-move:${direction*feet}`,label:text(actors[id],`Подготовленное перемещение ${direction*feet} фт · реакция`,`Readied movement ${direction*feet} ft · Reaction`)});
   return routes;
  }else if(response.kind==='spell'){
   const held=c.readiedSpells?.[id];if(!held||a.concentrating!==`ready:${response.spellId}`)return [];
   const spell=PARTY_SPELLS[held.spellId];
   if(spell.id==='fireball'){if(!partyFireballAim(c,id,held.selection))return [];}
   else if(spell.kind!=='aura'){
    const targets=partySpellTargets(c,id,spell,held.selection);
    if(!targets.length||targets.some(to=>!c.state.actors[to]||c.state.actors[to].dead||!spell.area&&(distance(c,id,to)>spell.range||!targetable(c,id,to)||spell.sight&&!canSee(c,id,to,actors))))return [];
    if(spell.area?.shape==='sphere'&&Math.abs(Number(held.selection.split('=')[1])-c.positions[id])>spell.range)return [];
   }
   return [{id:'ready',label:text(actors[id],`Выпустить ${spell.ru} · реакция, без новой ячейки`,`Release ${spell.en} · Reaction, no additional slot`)}];
  }else if(response.targetId&&alive(c,response.targetId)&&targetable(c,id,response.targetId)&&distance(c,id,response.targetId)<=c.profiles[id].dagger.longRange)return [{id:'ready',label:text(actors[id],'Выполнить подготовленную атаку · реакция','Release readied attack · reaction')}];
 return [];
}
function ready(c:PartyCombat,actors:Record<string,Session>,effect:Extract<Effect,{kind:'ready'}>,rng:RNG){
 const options:Record<string,Choice[]>={};for(const id of c.players){const choices=readiedChoices(c,actors,id,effect.from,effect.trigger);if(choices.length)options[id]=choices;}
 // Keep the concrete perceivable trigger and the after-event timing in the engine.
 if(open(c,actors,rng,effect.trigger,options,undefined,'after'))c.window!.trigger='ready_trigger';
}
function nextTurn(c:PartyCombat,actors:Record<string,Session>,rng:RNG,id:string,order?:'hazard-first'|'effects-first'){
 refreshPartyMasteries(c,id);
 partyEnvironmentEnd(c,actors,id,rng);
 const hazard=c.hazards?.[id];
 if(!order&&c.players.includes(id)&&hazard?.suffocating&&hazard.lastEndTurn!==c.state.turn&&!c.state.actors[id].dead){
  const endSave=c.spellEffects?.some(e=>e.targets.includes(id)&&['hold-person','hold-monster','blindness-deafness'].includes(e.spellId));
  if(endSave||partyGuardiansTriggers(structuredClone(c),'end',id).length){c.endHazardOrder={actorId:id,turn:c.state.turn};return;}
 }
 if(order!=='effects-first')partySuffocationTick(c,actors,id);
 guardians(c,actors,rng,'end',id);
 if(!c.state.actors[id].dead)partySpellEndTurn(c,id,rng);
 if(order==='effects-first')partySuffocationTick(c,actors,id);
 for(const [target,entry] of Object.entries(c.guiding))if(entry.from===id&&entry.turn!==c.state.turn)delete c.guiding[target];
 for(const [target,entry] of Object.entries(c.mockery))if(entry.from===id&&entry.turn!==c.state.turn)delete c.mockery[target];
 const legendary=partyMonsterLegendary(c,id,rng).flatMap(action=>{const to=c.players.find(p=>alive(c,p));return to?[{kind:'attack' as const,from:action.from,to,weapon:{...action.weapon,bonus:action.weapon.bonus-2*c.state.actors[action.from].exhaustion}}]:[];});
 if(legendary.length){c.queue.unshift(...legendary,{kind:'advance-turn',from:id});return;}
 advanceTurn(c,actors,rng,id);
}
function advanceTurn(c:PartyCombat,actors:Record<string,Session>,rng:RNG,id:string){
 startTurn(c,actors,rng,id);
 const next=activeId(c);c.shields=c.shields.filter(v=>v!==next);
 for(const [target,source] of Object.entries(c.slow))if(source===next){delete c.slow[target];c.state.actors[target].speed=actors[target]?.pilot!.sheet.originMechanics.speedFt??30;}
 const a=c.state.actors[next];refreshPartyAuraSpeeds(c);
 say(c,`Ход: ${c.profiles[next].name}.`,`Turn: ${c.profiles[next].name}.`,actors);
}
// Each strike resolves after the preceding reaction window. A dead target or
// forced displacement can change the next legal weapon, never the previous die.
function patrolTarget(c:PartyCombat,from:string,preferred?:string){
 const choices=c.players.filter(id=>alive(c,id)&&targetable(c,from,id));
 return choices.sort((a,b)=>distance(c,from,a)-distance(c,from,b)||Number(b===preferred)-Number(a===preferred))[0];
}
function patrolStrike(c:PartyCombat,from:string,preferred:string,rng:RNG){
 const to=patrolTarget(c,from,preferred);
 if(!to||!alive(c,from)||!conditionEffects(c.state.actors[from].conditions,c.state.actors[from].exhaustion).canAct)return;
 const feet=distance(c,from,to),block=c.monsters![from].block;
 const action=block.actions.find(a=>feet<=5?(!a.effect.ranged||a.effect.meleeOrRanged):
   a.effect.ranged&&feet<=a.effect.longRange&&c.monsterAmmunition?.[from]?.[a.id]?.remaining!==0);
 if(!action)return;
 const ammo=c.monsterAmmunition?.[from]?.[action.id];
 run(c,rng,e=>e.attack(from,to,{weapon:action.effect}));
 if(feet>5&&ammo&&ammo.remaining!==null)ammo.remaining--;
}
function planPatrolAction(c:PartyCombat,from:string){
 if(!alive(c,from)||!conditionEffects(c.state.actors[from].conditions,c.state.actors[from].exhaustion).canAct)return;
 const to=patrolTarget(c,from);
 if(to){
  const gap=distance(c,from,to);
  const canShoot=c.monsters![from].block.actions.some(a=>a.effect.ranged&&gap<=a.effect.range&&c.monsterAmmunition?.[from]?.[a.id]?.remaining!==0);
  if(gap>5&&!canShoot){
   const plan=partyMovementPlan(c,from,5);
   const left=plan.speedFeet-c.state.ledger.movementSpent;
   const step=approachStep(c,from,to,Math.floor(left/plan.cost));
   if(step){
    c.queue.unshift({kind:'move',from,to:step.x,y:step.y},{kind:'pursue',from});
    return;
   }
  }
  c.queue.unshift({kind:'enemy-action',from,to});
 }
}
function pump(c:PartyCombat,actors:Record<string,Session>,rng:RNG){
 while(!c.outcome){
  if(c.startHazardOrder||c.endHazardOrder)break;
  if(c.window){
   const w=c.window,top=c.state.windows.at(-1)!,npc=w.eligible.find(id=>!actors[id]&&!top.responded.includes(id));
   if(!npc)break;
   // NPC spell reactions require both explicit preparation and a Combatant
   // feature grant. The default gate statblocks grant neither spell reaction.
   respond(c,actors,npc,windowChoices(c,actors,w,npc)[0]?.id??'decline',rng);continue;
  }
  refreshPartyMasteries(c);refreshPartySpellEffects(c);refreshPartyGrapples(c);
  partyEnvironmentRefresh(c,actors,rng,(id,amount,type,source)=>damage(c,actors,id,id,amount,type,false,rng,{},[],source));
  finish(c,actors);if(c.outcome)break;
  const effect=c.queue.shift();if(effect){
   if(effect.kind==='resume-window')resumeWindow(c,actors,effect.window,rng);
   else if(effect.kind==='weapon-mastery'){
    applyMandatoryPartyMastery(c,effect);
    if(!effect.offered){effect.offered=true;const choices=partyMasteryChoices(c,actors,effect);if(choices.length){c.queue.unshift(effect);if(open(c,actors,rng,'weapon_mastery',{[effect.from]:choices}))continue;c.queue.shift();}}
    rollPartyTopple(c,effect,rng);
    if(effect.save&&!effect.inspirationChecked){effect.inspirationChecked=true;if(!effect.save.success&&inspirationWindow(c,actors,rng,effect.to,effect))continue;}
    const previous={...c.positions};applyPartyMasteryChoice(c,actors,effect,amount=>{damage(c,actors,effect.from,effect.to,amount,effect.weapon.type,false,rng);},(to,weapon,masteryExtra)=>{c.queue.unshift({kind:'attack',from:effect.from,to,weapon,weaponId:effect.weaponId,masteryExtra});});
    if(c.positions[effect.to]!==previous[effect.to])guardians(c,actors,rng,'move',effect.to,previous);
   }
   else if(effect.kind==='deflect-redirect')deflectRedirect(c,actors,effect,rng);
   else if(effect.kind==='unarmed-control'){
    const dc=partyControlDC(c,actors,effect.from);
    if(effect.save===undefined&&!canPartyControl(c,actors,effect.from,effect.to,effect.mode))continue;
    if(!effect.ability&&actors[effect.to]&&!conditionEffects(c.state.actors[effect.to].conditions,c.state.actors[effect.to].exhaustion).autoFailStrengthDexteritySaves){
     c.queue.unshift(effect);if(open(c,actors,rng,'grapple_defense',{[effect.to]:[{id:'control-save:str',label:text(actors[effect.to],'Спасбросок Силы','Strength saving throw')},{id:'control-save:dex',label:text(actors[effect.to],'Спасбросок Ловкости','Dexterity saving throw')},{id:'control-save:fail',label:text(actors[effect.to],'Не сопротивляться · провал без броска','Do not resist · fail without rolling')}]}))continue;c.queue.shift();
    }
    rollPartyControl(c,actors,effect,rng);
    if(!effect.inspirationChecked){effect.inspirationChecked=true;if(!effect.save!.success&&!effect.save!.automaticFailure&&inspirationWindow(c,actors,rng,effect.to,effect))continue;}
    const previous={...c.positions};applyPartyControl(c,actors,effect);if(effect.mode==='push'&&c.positions[effect.to]!==previous[effect.to])guardians(c,actors,rng,'move',effect.to,previous);
   }
   else if(effect.kind==='grapple-escape'){
    const grip=c.grapples?.find(g=>g.to===effect.from&&g.from===effect.to);if(!grip)continue;
    rollPartyEscape(c,actors,effect,rng);
    if(!effect.inspirationChecked){effect.inspirationChecked=true;if(effect.face!+effect.bonus!<grip.dc&&inspirationWindow(c,actors,rng,effect.from,effect))continue;}
    applyPartyEscape(c,effect);
   }
   else if(effect.kind==='area-damage')areaDamage(c,actors,effect,rng);
   else if(effect.kind==='death-roll')deathRoll(c,actors,effect,rng);
   else if(effect.kind==='jump-landing')jumpLanding(c,actors,effect,rng);
   else if(effect.kind==='attack'){attackRoll(c,actors,effect,rng);if(!c.window)c.queue.unshift({kind:'ready',from:effect.from,trigger:`attack:${effect.from}`});}
   else if(effect.kind==='cast')casting(c,actors,effect,rng);
   else if(effect.kind==='move')move(c,actors,effect,rng);
   else if(effect.kind==='ready')ready(c,actors,effect,rng);
   else if(effect.kind==='end')nextTurn(c,actors,rng,effect.from);
   else if(effect.kind==='burning-tick'){const burning=partyBurningTick(c,effect.from,rng);if(burning)damage(c,actors,effect.from,effect.from,burning.damage,burning.type,false,rng,{},[],text(actors[c.players[0]],'Горение','Burning'));}
   else if(effect.kind==='advance-turn')advanceTurn(c,actors,rng,effect.from);
   else if(effect.kind==='pursue')planPatrolAction(c,effect.from);
   else if(effect.kind==='monster-strike'){
    if(c.srdEncounter){patrolStrike(c,effect.from,effect.to,rng);continue;}
    const to=alive(c,effect.to)?effect.to:c.players.find(p=>alive(c,p));if(to&&alive(c,effect.from))run(c,rng,e=>e.attack(effect.from,to,{weapon:effect.weapon}));
   }
   else if(alive(c,effect.from)&&alive(c,effect.to)){
    const monster=partyMonsterAction(c,effect.from,rng);
    if(monster){if(monster.length){run(c,rng,e=>e.takeAction(effect.from,{action:'Attack'}));c.queue.unshift(...monster.map(weapon=>({kind:'monster-strike' as const,from:effect.from,to:effect.to,weapon})));}}
    else if(c.profiles[effect.from].spells['magic-missile']&&spellsAllowed(c,actors,effect.from))startCast(c,actors,effect.from,effect.to,slot(c,effect.from,1)&&canSee(c,effect.from,effect.to,actors)?'magic-missile':'fire-bolt',rng);
    else {run(c,rng,e=>{e.takeAction(effect.from,{action:'Attack'});e.attack(effect.from,effect.to,{});});}
   }
   continue;
  }
  const id=activeId(c),a=c.state.actors[id];
  if(c.players.includes(id))break;
  if(!alive(c,id)||!conditionEffects(a.conditions,a.exhaustion).canAct){nextTurn(c,actors,rng,id);continue;}
  const targets=c.players.filter(p=>!c.state.actors[p].dead),target=targets.find(p=>alive(c,p))??targets[0];
  if(!target){finish(c,actors);continue;}
  const grip=c.grapples?.find(g=>g.to===id);
  if(grip&&c.state.ledger.action===null){const skill=(a.checkBonuses.acrobatics??modifier(a.dexterity))>(a.checkBonuses.athletics??modifier(a.strength))?'acrobatics':'athletics';run(c,rng,e=>e.takeSpecialAction(id,'Escape',{kind:'escape-grapple',grappler:grip.from,skill}));c.queue.push({kind:'grapple-escape',from:id,to:grip.from,skill},{kind:'end',from:id});}
  else if(c.srdEncounter)c.queue.push({kind:'pursue',from:id},{kind:'end',from:id});
  else if(c.monsters?.[id]||c.profiles[id].spells['magic-missile'])c.queue.push({kind:'enemy-action',from:id,to:target},{kind:'end',from:id});
  else {const near=c.positions[target]+5;c.queue.push({kind:'move',from:id,to:near},{kind:'enemy-action',from:id,to:target},{kind:'move',from:id,to:near+10},{kind:'end',from:id});}
 }
 hydratePartyGrid(c);sync(c,actors);
}
function respond(c:PartyCombat,actors:Record<string,Session>,id:string,action:string,rng:RNG){
 const w=c.window;if(!w||!w.eligible.includes(id)||c.state.windows.at(-1)!.responded.includes(id))throw new RangeError('Reaction participant unavailable');
 if(action!=='decline'&&!(w.trigger==='ready_trigger'?windowChoices(c,actors,w,id):w.options[id])?.some(o=>o.id===action))throw new RangeError('Reaction choice unavailable');
 const before=spellState(c,actors,id);let reactionCast=false;
 if(action.startsWith('control-save:')){const effect=c.queue[0];if(w.trigger!=='grapple_defense'||effect?.kind!=='unarmed-control'||effect.to!==id||!['str','dex','fail'].includes(action.split(':')[1]))throw new RangeError('Control save choice is not pending');if(action==='control-save:fail'){effect.ability='str';effect.save={face:0,total:0,success:false,automaticFailure:true};say(c,`${c.profiles[id].name}: добровольный провал спасброска, без броска.`,`${c.profiles[id].name}: voluntarily fails the saving throw, no roll.`,actors);}else effect.ability=action.split(':')[1] as 'str'|'dex';run(c,rng,e=>e.react(id,w.id,{kind:'pass'}));}
 else if(action==='decline'){if(w.trigger==='weapon_mastery'&&c.queue[0]?.kind==='weapon-mastery')c.queue[0].choice='decline';run(c,rng,e=>e.react(id,w.id,{kind:'pass'}));}
 else if(action.startsWith('mastery:')){const effect=c.queue[0];if(w.trigger!=='weapon_mastery'||effect?.kind!=='weapon-mastery'||effect.from!==id||!partyMasteryChoices(c,actors,effect).some(a=>a.id===action))throw new RangeError('Mastery choice is no longer pending');effect.choice=action;run(c,rng,e=>e.react(id,w.id,{kind:'pass'}));}
 else if(action.startsWith('divine-smite:')){
  const effect=c.queue[0],payment=smitePayment(action);
  if(effect?.kind!=='attack'||effect.from!==id||!effect.smiteChecked||effect.face===undefined||!payment)throw new RangeError('Divine Smite hit is no longer pending');
  const critical=resolveAttack(effect.face,effect.weapon.bonus,0,{targetConditions:c.state.actors[effect.to].conditions,distanceFeet:distance(c,id,effect.to)}).critical;
  if(!partySmiteChoices(c,actors,effect,critical).some(choice=>choice.id===action))throw new RangeError('Divine Smite payment or Bonus Action unavailable');
  const begun=beginSpellCast(before,{castId:`smite:${w.id}:${id}`,turnId:String(c.state.turn),spellId:'divine-smite',spellLevel:1,cost:'bonusAction',payment,components:['V']});
  run(c,rng,e=>{e.react(id,w.id,{kind:'pass'});e.closeReactionWindow(w.id);});c.window=undefined;
  // Existing saved encounters may predate the earned L2 always-prepared spell.
  // Migrate only this verified class grant; retain exact resources and loadout.
  const casting=actors[id].pilot!.sheet.spellcasting.find(v=>v.classId==='paladin')!;
  c.profiles[id].spells['divine-smite']??={classId:'paladin',ability:casting.ability,bonus:casting.attackBonus-2*c.state.actors[id].exhaustion,dc:casting.saveDC};
  if(!c.state.actors[id].bonusActions.includes('divine-smite'))c.state.actors[id].bonusActions.push('divine-smite');
  run(c,rng,e=>e.bonusAction(id,'divine-smite',{verbal:true,payload:{targetId:effect.to}}));
  if(payment.kind==='slotless')actors[id].pilot!.sheet=spendClassResource(actors[id].pilot!.sheet,'divine-smite-free');
  c.casts[id]=begun;c.queue.shift();c.queue.unshift({kind:'cast',from:id,to:effect.to,spellId:'divine-smite',castId:begun.pendingCast!.castId,smiteAttack:effect,smiteCritical:critical});return;
 }
 else if(action==='sneak-attack'){
  const effect=c.queue[0];if(effect?.kind!=='attack'||effect.from!==id||!effect.sneakChecked)throw new RangeError('Sneak Attack hit is no longer pending');
  const dice=partySneakAttackDice(c,actors,effect);if(!dice)throw new RangeError('Sneak Attack unavailable');
  effect.sneakDice=dice;c.sneakAttackUsed??={};c.sneakAttackUsed[id]=c.state.turn;
  run(c,rng,e=>e.react(id,w.id,{kind:'pass'}));
  say(c,`${c.profiles[id].name}: Скрытая атака +${dice}d6.`,`${c.profiles[id].name}: Sneak Attack +${dice}d6.`,actors);
 }
 else if(action==='bardic-inspiration'){
  const effect=c.queue[0];if(!effect||!('inspirationChecked' in effect))throw new RangeError('Inspired roll is no longer pending');
  const token=inspirationToken(c,id);if(!token)throw new RangeError('Bardic Inspiration expired');
  effect.inspirationBonus=rollDice(rng,1,token.sides);delete c.inspiration![id];
  run(c,rng,e=>e.react(id,w.id,{kind:'pass'}));
  say(c,`${c.profiles[id].name}: Вдохновение барда +${effect.inspirationBonus}.`,`${c.profiles[id].name}: Bardic Inspiration +${effect.inspirationBonus}.`,actors);
 }
 else if(action==='ready'){run(c,rng,e=>e.react(id,w.id,{kind:'ready'}));reactionCast=true;}
 else if(action.startsWith('ready-move:')){const feet=Number(action.slice(11)),plan=partyMovementPlan(c,id,Math.abs(feet)),walkingSpeed=c.state.actors[id].speed;c.state.actors[id].speed=plan.baseSpeedFeet;run(c,rng,e=>e.react(id,w.id,{kind:'ready',feet:plan.cost}));c.state.actors[id].speed=walkingSpeed;c.queue.unshift({kind:'move',from:id,to:c.positions[id]+feet,readied:true});reactionCast=true;}
 else if(action==='opportunity')run(c,rng,e=>e.react(id,w.id,{kind:'opportunity',payload:{dagger:c.profiles[id].weapon.ranged,melee:true}}));
 else if(action==='deflect-attacks'){
  const packet=c.queue[0],monk=partyMonkDeflect(actors[id]);
  if(packet?.kind!=='attack'||packet.to!==id||packet.rolledDamage===undefined||!monk||!canReact(c,id))throw new RangeError('Deflect Attacks source or committed hit unavailable');
  if(monk.monkLevel<13&&!['bludgeoning','piercing','slashing'].includes(packet.weapon.type))throw new RangeError('Deflect Energy requires Monk level 13');
  const reduction=Math.max(0,rollDice(rng,1,10)+monk.dexterityModifier+monk.monkLevel);
  const actor=c.state.actors[id];if(!actor.reactionFeatures.includes('deflect-attacks'))actor.reactionFeatures.push('deflect-attacks');
  run(c,rng,e=>e.react(id,w.id,{kind:'feature',feature:'deflect-attacks',payload:{reduction},slotSpent:false}));
  packet.damageReduction=reduction;
  say(c,`${c.profiles[id].name}: Отражение атак снижает урон на ${Math.min(reduction,packet.rolledDamage)}.`,`${c.profiles[id].name}: Deflect Attacks reduces damage by ${Math.min(reduction,packet.rolledDamage)}.`,actors);
  if(reduction>=packet.rolledDamage)c.queue.unshift({kind:'deflect-redirect',from:id,damageType:packet.weapon.type,ranged:packet.weapon.ranged,reducedDamage:packet.rolledDamage});
 }
 else if(action.startsWith('deflect-redirect:')){
  const effect=c.queue[0],target=action.slice('deflect-redirect:'.length),monk=partyMonkDeflect(actors[id]);
  if(effect?.kind!=='deflect-redirect'||effect.from!==id||!monk||!deflectRedirectOptions(c,actors,effect).some(o=>o.id===action))throw new RangeError('Redirect target unavailable');
  run(c,rng,e=>e.react(id,w.id,{kind:'pass'}));
  actors[id].pilot!.sheet=spendClassResource(actors[id].pilot!.sheet,'focus');
  const scene=hydratePartyGrid(c),cover=evaluateCover(scene,scene.tokens[id],scene.tokens[target]);
  const amount=Math.max(0,rollDice(rng,2,monk.martialArtsDie)+monk.dexterityModifier);
  const save=partySpellSave(c,target,'dex',monk.redirectDC,rng,undefined,coverBonus(cover).dexSaveBonus??0);
  if(!save.success)damage(c,actors,id,target,amount,effect.damageType,false,rng);
 }
 else if(action==='shield'){
  if(!reactionSpellAvailable(c,actors,id,'shield'))throw new RangeError('Shield unavailable');
  const payment=reactionPayment(c,id,'shield');if(!payment)throw new RangeError('Shield payment unavailable');
  const begun=beginSpellCast(before,{castId:`shield:${w.id}:${id}`,turnId:String(c.state.turn),spellId:'shield',spellLevel:1,cost:'reaction',payment,components:['V','S']});
  run(c,rng,e=>e.react(id,w.id,{kind:'feature',feature:'shield',payload:null,slotSpent:false,verbal:true}));
  if(actors[id])(c.reactionSpells??={})[id]={windowId:w.id,castId:begun.pendingCast!.castId,spellId:'shield',outcome:'pending'};
  spendProtectiveMagic(c,id);c.casts[id]=begun;c.queue.unshift({kind:'cast',from:id,to:id,spellId:'shield',castId:begun.pendingCast!.castId});reactionCast=true;
 }else if(action==='counterspell'){
  const pending=windowCast(c,w);
  if(!pending||!counterspellAvailable(c,actors,id,pending))throw new RangeError('Spell window closed or Counterspell unavailable');
  const payment=reactionPayment(c,id,'counterspell');if(!payment)throw new RangeError('Counterspell payment unavailable');
  const counter=openCounterspellWindow({target:spellState(c,actors,pending.actorId),counterspeller:before,castId:`counter:${w.id}:${id}`,turnId:String(c.state.turn),payment,...counterspellGeometry(c,id,pending.actorId,actors),saveDC:c.profiles[id].spells.counterspell.dc,targetConSaveBonus:c.profiles[pending.actorId].conSave});
  run(c,rng,e=>e.react(id,w.id,{kind:'feature',feature:'counterspell',payload:null,slotSpent:false}));
  if(actors[id])(c.reactionSpells??={})[id]={windowId:w.id,castId:counter.counterspeller.pendingCast!.castId,spellId:'counterspell',outcome:'pending'};
  spendProtectiveMagic(c,id);c.casts[id]=counter.counterspeller;c.queue.unshift({kind:'cast',from:id,to:pending.actorId,spellId:'counterspell',castId:counter.counterspeller.pendingCast!.castId,counterTarget:pending});reactionCast=true;
 }
 const top=c.state.windows.at(-1)!;
 if(top.eligible.every(p=>top.responded.includes(p))){run(c,rng,e=>e.closeReactionWindow(w.id));c.window=undefined;}
 else if(reactionCast){c.queue.splice(1,0,{kind:'resume-window',window:structuredClone(w)});c.window=undefined;}
}
/** Gate encounter: a spear guard and a wizard with explicit legal spell preparation.
 * Existing encounter main/minion sheets take precedence over the guard's combat values.
 * Initiative tie order is the announced table policy: seat order, then NPC order.
 */
export function beginPartyCombat(actors:Record<string,Session>,rng:RNG=cryptoRng,options:{terrain?:EncounterTerrain;srdEncounter?:SrdEncounter;opening?:EncounterOpening;mageProfile?:PartyMageProfile;lighting?:'bright'|'dim'|'darkness';environment?:PartyEnvironmentFacts;movementEnvironment?:Record<string,PartyMovementEnvironment>;hazards?:Record<string,PartyHazardChanges&{source:string}>}={}):PartyCombat{
 if(options.lighting!==undefined&&!['bright','dim','darkness'].includes(options.lighting))throw new RangeError('Unknown ambient lighting');
 const players=Object.keys(actors);if(!players.length||players.length>4||players.some(id=>id.startsWith('npc-')))throw new RangeError('Party requires one to four unique player identities');
 const profiles:Record<string,PartyProfile>={},positions:Record<string,number>={};
 const fighters=players.map(id=>{const g=actors[id],s=g.pilot?.sheet;profiles[id]=partyHeroProfile(g);positions[id]=0;
  return makeCombatant({id,side:'party',dexterity:s!.abilities.dex,strength:s!.abilities.str,speed:s!.originMechanics.speedFt,hp:g.hero.hp,maxHp:g.hero.maxHp,conditions:g.hero.conditions as Condition[],exhaustion:g.hero.exhaustion,death:{...g.death},dead:g.death.failure>=3,stable:g.death.success>=3,attacksPerAction:s!.mechanics.attacksPerAction,reactionFeatures:[...Object.keys(profiles[id].spells).filter(v=>['shield','counterspell'].includes(v)),...(partyMonkDeflect(g)?['deflect-attacks']:[])],bonusActions:[...Object.keys(profiles[id].spells).filter(v=>PARTY_SPELLS[v].cost==='bonusAction'),...(s!.resources['bardic-inspiration']?['bardic-inspiration']:[])],...(s!.feats.includes('alert')?{alertLevel:s!.totalLevel}:{})});
 });
 if(options.srdEncounter!==undefined){
  if(options.mageProfile!==undefined)throw new RangeError('Choose one encounter profile');
  assertSrdPlan(options.srdEncounter,actors);
  for(const [index,row] of options.srdEncounter.foes.entries()){
   fighters.push(srdFighter(row));
   positions[row.id]=index<4?5:15;
  }
 }else{
 const seed=players.map(id=>actors[id].enemy).find(e=>e!==undefined),weapon:PartyWeapon={name:'Spear',count:seed?.damageDice?.count??1,sides:seed?.damageDice?.sides??6,flat:seed?.damageDice?.flat??3,bonus:seed?.bonus??5,range:5,longRange:5,type:'piercing',ranged:false};
 const saves={str:3,dex:1,con:2,int:0,wis:0,cha:0};
 profiles['npc-guard']={name:text(actors[players[0]],'Дозорный','Gate guard'),ac:seed?.ac??16,level:3,conSave:seed?.actor?modifier(seed.actor.abilities.con)+(seed.actor.trained.includes('con')?seed.actor.pb:0):2,saves,weapon,dagger:{...weapon,name:'Spear (thrown)',range:20,longRange:60,ranged:true},spells:{},standardSlots:[],pact:{level:0,remaining:0},resistances:[],creatureType:'Humanoid'};
 positions['npc-guard']=5;
 fighters.push(makeCombatant({id:'npc-guard',side:'enemy',dexterity:seed?.actor?.abilities.dex??12,strength:16,speed:30,hp:seed?.hp??28,maxHp:seed?.maxHp??28}));
 profiles['npc-mage']={name:text(actors[players[0]],'Маг у ворот','Gate mage'),ac:12,level:5,conSave:2,saves:{str:-1,dex:2,con:2,int:6,wis:4,cha:0},weapon:{name:'Dagger',count:1,sides:4,flat:2,bonus:5,range:5,longRange:5,type:'piercing',ranged:false},dagger:{name:'Thrown dagger',count:1,sides:4,flat:2,bonus:5,range:20,longRange:60,type:'piercing',ranged:true},spells:{'magic-missile':{classId:'wizard',ability:'int',bonus:6,dc:14},'fire-bolt':{classId:'wizard',ability:'int',bonus:6,dc:14}},standardSlots:[4,3,2],pact:{level:0,remaining:0},resistances:[],creatureType:'Humanoid'};
 positions['npc-mage']=30;fighters.push(makeCombatant({id:'npc-mage',side:'enemy',dexterity:14,strength:8,speed:30,hp:32,maxHp:32,bonusActions:[],reactionFeatures:[]}));
 }
 const order=fighters.map(a=>a.id);
 validateEncounterOpening(options.opening,order);
 for(const fighter of fighters){const awareness=options.opening?.[fighter.id];if(awareness){fighter.surprised=awareness.surprised;fighter.initiativeAdvantage=awareness.advantage;fighter.initiativeDisadvantage=awareness.disadvantage;}}
 const state=createCombatState(fighters,rng,order);
 for(const id of players)if(campaignRitualConcentration(actors[id]))state.actors[id].concentrating=campaignConcentrationId(id);
 const c:PartyCombat={schemaVersion:1,auraBaseSpeeds:Object.fromEntries(Object.values(state.actors).map(a=>[a.id,a.speed])),locale:actors[players[0]].config.locale,state,profiles,positions,players,startedAtMinute:Math.max(...players.map(id=>actors[id].minutes)),inspiration:Object.fromEntries(players.flatMap(id=>{const token=(actors[id] as InspiredSession).partyBardicInspiration;return token?[[id,structuredClone(token)]]:[];})),queue:[],casts:{},shields:[],slow:{},guiding:{},mockery:{},weaponsStowed:players.filter(id=>{const e=characterEquipment(actors[id].pilot!.sheet);return e.material?.access==='held'&&e.weapon!==null&&!(e.material.form==='quarterstaff'&&e.weapon==='quarterstaff');}),log:[]};
 if(options.srdEncounter){
  installSrdEncounter(c,options.srdEncounter);
  verifySrdEncounter(c,actors);
 }
 say(c,'Инициатива: при равенстве сначала места игроков, затем противники. Снаряжение и подготовленные заклинания доступны в личном листе. При фокусе в руке отдельное оружие начинает бой в ножнах.','Initiative ties: player seat order, then enemies. Selected equipment and prepared spells appear in your own sheet. A separate weapon starts sheathed when a focus is held.',actors);
 for(const [id,awareness] of Object.entries(options.opening??{}))say(c,`${profiles[id].name}: ${awareness.reason}${awareness.surprised?' · застигнут врасплох: помеха инициативе; ход и реакции сохранены.':''}`,`${profiles[id].name}: ${awareness.reason}${awareness.surprised?' · surprised: Initiative Disadvantage; turn and Reactions retained.':''}`,actors);
 if(options.mageProfile)configurePartyMage(c,options.mageProfile);
 for(const [id,facts]of Object.entries(options.movementEnvironment??{}))setPartyMovementEnvironment(c,id,facts);
 for(const [id,hazard] of Object.entries(options.hazards??{}))setPartyHazards(c,actors,id,hazard,hazard.source);
 const scene=hydratePartyGrid(c);if(options.terrain)installEncounterTerrain(scene,options.terrain);if(options.lighting)scene.lighting=options.lighting;
 if(options.environment)configurePartyEnvironment(c,actors,options.environment);
 startTurn(c,actors,rng);pump(c,actors,rng);return c;
}
function actionsFor(c:PartyCombat,actors:Record<string,Session>,id:string,requestedAction?:string):Choice[]{
 if(!actors[id]||c.outcome)return [];
 refreshPartyGrapples(c);
 const releases=(c.grapples??[]).filter(g=>g.from===id).map(g=>({id:`release-grapple:${g.to}`,label:text(actors[id],`Отпустить ${c.profiles[g.to].name} · без действия`,`Release ${c.profiles[g.to].name} · no action`)}));
 if(c.window){const w=c.state.windows.at(-1)!;if(!w.eligible.includes(id)||w.responded.includes(id))return releases;
  if(c.window.trigger==='grapple_defense')return [...releases,...windowChoices(c,actors,c.window,id)];
  return [...releases,...windowChoices(c,actors,c.window,id),{id:'decline',...(c.window.trigger==='divine_smite'?{uiKey:'DivineSmiteDecline'}:c.window.trigger==='sneak_attack'?{uiKey:'SneakAttackDecline'}:c.window.trigger==='deflect_redirect'?{uiKey:'DeflectKeepFocus'}:{}),label:c.window.trigger==='weapon_mastery'?text(actors[id],'Без эффекта Мастерства','Without the mastery effect'):c.window.trigger==='divine_smite'?text(actors[id],'Без Божественной кары','Without Divine Smite'):c.window.trigger==='sneak_attack'?text(actors[id],'Без Скрытой атаки','Without Sneak Attack'):c.window.trigger==='deflect_redirect'?text(actors[id],'Сохранить Фокус','Keep Focus'):text(actors[id],'Пропустить реакцию','Decline reaction')}];
 }
 if(activeId(c)!==id)return releases;
 if(c.endHazardOrder)return c.endHazardOrder.actorId===id?[{id:'end-order:hazard-first',label:text(actors[id],'Конец хода: сначала удушье, затем остальные эффекты','End of turn: Suffocation, then other effects')},{id:'end-order:effects-first',label:text(actors[id],'Конец хода: сначала остальные эффекты, затем удушье','End of turn: other effects, then Suffocation')}]:[];
 if(c.startHazardOrder)return c.startHazardOrder.actorId===id?[{id:'start-order:death-first',label:text(actors[id],'Начало хода: сначала спасбросок от смерти, затем горение','Start of turn: death save, then Burning')},{id:'start-order:burning-first',label:text(actors[id],'Начало хода: сначала горение, затем спасбросок от смерти','Start of turn: Burning, then death save')}]:[];
 const a=c.state.actors[id],g=actors[id],p=c.profiles[id];
 const end={id:'end-turn',label:text(g,'Завершить ход','End turn')};if(!alive(c,id)||!conditionEffects(a.conditions,a.exhaustion).canAct)return [end];
 const choices:Choice[]=[end,...partyGrappleChoices(c,actors,id),...partyNickChoices(c,actors,id),...partyLightChoices(c,actors,id)],speed=partyMovementPlan(c,id,0).speedFeet,left=speed*(1+c.state.ledger.dashCount)-c.state.ledger.movementSpent;
 if(g.campaignRituals?.casting){
  choices.push({id:'ritual:cancel',label:text(g,'Прервать сотворение ритуала','Interrupt ritual casting')});
  if(c.state.ledger.action===null&&a.concentrating===campaignConcentrationId(id)&&campaignRitualCanContinue(g,{weaponStowed:Boolean(c.weaponsStowed?.includes(id)),occupiedHands:(c.grapples??[]).filter(v=>v.from===id).length}))choices.push({id:'ritual:continue',label:text(g,'Продолжать ритуал · действие Магия, концентрация','Continue ritual · Magic action, Concentration')});
 }
 const standingSpeed=movementSpeed(a.speed,a.conditions,a.exhaustion),standingLeft=standingSpeed*(1+c.state.ledger.dashCount)-c.state.ledger.movementSpent;
 if(a.conditions.includes('Prone')&&standingLeft>=standingSpeed/2&&standingSpeed>0)choices.unshift({id:'stand',label:text(g,'Встать · половина скорости','Stand up · half Speed')});
 const stepCost=partyMovementPlan(c,id,5).cost;
 choices.push(...partyJumpChoices(c,actors,id));
 if(left>=stepCost)for(const n of [-5,5])if(partyGridMove(c,id,c.positions[id]+n).allowed){
  const mode=a.conditions.includes('Prone')?'crawl':c.movementEnvironment?.[id]?.mode??'walk';
  const verb={walk:['Иду','Move'],climb:['Лезу','Climb'],swim:['Плыву','Swim'],crawl:['Ползу','Crawl']}[mode];
  const ruDirection=n>0?'вперёд':'назад',enDirection=n>0?'forward':'backward';
  choices.push({id:`move:${n}`,label:text(g,`${verb[0]} ${ruDirection} · 5 фт · перемещение ${stepCost} фт`,`${verb[1]} ${enDirection} · 5 ft · movement ${stepCost} ft`),
   declarations:[`${verb[0]} ${ruDirection} 5 футов`,`${verb[0]} на 5 футов ${ruDirection}`,`${verb[1]} 5 feet ${enDirection}`,`${verb[1]} ${enDirection} 5 feet`,`Иду ${ruDirection} 5 футов`,`Move 5 feet ${enDirection}`]});
 }

 for(const grip of (c.grapples??[]).filter(g=>g.from===id))for(const delta of [-5,5]){const plan=partyDragPlan(c,actors,id,grip.to,delta);if(plan&&left>=stepCost+plan.extraCost)choices.push({id:`drag:${grip.to}:${delta}`,label:text(g,`Переместиться ${delta>0?'к воротам':'от ворот'}, перемещая ${c.profiles[grip.to].name} · 5 фт`,`Move ${delta>0?'toward gate':'away from gate'}, dragging ${c.profiles[grip.to].name} · 5 ft`),detail:text(g,`Стоимость движения: ${stepCost+plan.extraCost} фт`,`Movement cost: ${stepCost+plan.extraCost} ft`)});}
 const enemies=Object.keys(c.state.actors).filter(to=>opposing(c,id,to)&&alive(c,to));
 // A spoken step is exactly one square and never includes an Attack.
 if(c.srdEncounter&&left>=stepCost&&(!requestedAction||requestedAction.startsWith('approach:'))){
  for(const to of enemies){
   if(distance(c,id,to)<=5||!canSee(c,id,to,actors)||!approachStep(c,id,to,Math.floor(left/stepCost)))continue;
   const name=c.profiles[to].name;
   choices.push({id:'approach:'+to,label:text(g,`Шаг в сторону цели «${name}» · 5 фт · перемещение ${stepCost} фт`,`Step toward ${name} · 5 ft · movement ${stepCost} ft`)});
  }
 }
 if(!((c.grapples??[]).some(v=>v.from===id)&&characterEquipment(g.pilot!.sheet).hands===2)&&!c.weaponsStowed?.includes(id)&&!(characterEquipment(g.pilot!.sheet).hands===2&&characterEquipment(g.pilot!.sheet).material?.access==='held'&&characterEquipment(g.pilot!.sheet).material?.form!=='quarterstaff')&&(c.state.ledger.action===null||c.state.ledger.attacksRemaining>0)){
  for(const to of enemies){if(!targetable(c,id,to))continue;if(distance(c,id,to)<=p.weapon.longRange)choices.push({id:`attack:${to}`,weaponId:characterEquipment(g.pilot!.sheet).weapon??'unarmed',label:text(g,`Атака: ${c.profiles[to].name} · ${p.weapon.name}`,`Attack ${c.profiles[to].name} · ${p.weapon.name}`)});
   if(p.dagger.longRange>0&&distance(c,id,to)<=p.dagger.longRange)choices.push({id:`throw:${to}`,weaponId:characterEquipment(g.pilot!.sheet).weapon??'unarmed',label:text(g,`Метнуть оружие: ${c.profiles[to].name}`,`Throw weapon at ${c.profiles[to].name}`)});
  }
 }
 if(c.state.ledger.action===null){
  choices.push(...partyHelpChoices(c,id,g.config.locale));
  if(c.hazards?.[id]?.burning)choices.push({id:'extinguish-burning',label:text(g,'Потушить огонь · действие, лечь ничком и перекатываться','Extinguish fire · Action, drop Prone and roll')});
  for(const [id,ru,en] of [['dodge','Уклонение','Dodge'],['disengage','Отход','Disengage'],['dash','Рывок','Dash']])choices.push({id,label:text(g,ru,en)});
  if(!c.weaponsStowed?.includes(id)&&p.dagger.longRange>0)for(const to of enemies)for(const trigger of ['spell','attack','movement'])choices.push({id:`ready:${trigger}:${to}`,label:text(g,`Подготовить бросок оружия: ${c.profiles[to].name} завершает ${trigger==='spell'?'заклинание':trigger==='attack'?'атаку':'движение'}`,`Ready weapon throw: ${c.profiles[to].name} finishes ${trigger}`)});
  if(speed>0)for(const to of enemies)for(const trigger of ['spell','attack','movement'])choices.push({id:`ready-move:${trigger}:${to}`,label:text(g,`Подготовить перемещение: ${c.profiles[to].name} завершает ${trigger==='spell'?'заклинание':trigger==='attack'?'атаку':'движение'}`,`Ready movement: ${c.profiles[to].name} finishes ${trigger}`)});
 }
 if(c.state.ledger.bonusAction===null&&(g.pilot!.sheet.resources['bardic-inspiration']?.remaining??0)>0)for(const to of c.players)if(to!==id&&alive(c,to)&&distance(c,id,to)<=60&&!inspirationToken(c,to)&&canPerceiveInspiration(c,to,id,actors))choices.push({id:`inspire:${to}`,label:text(g,`Вдохновение барда: ${c.profiles[to].name} · бонусное действие`,`Bardic Inspiration: ${c.profiles[to].name} · Bonus Action`)});
 if(c.state.ledger.freeObject===null){
  const equipment=characterEquipment(g.pilot!.sheet),material=equipment.material,stowed=!!c.weaponsStowed?.includes(id),weaponHeld=equipment.weapon!==null&&!stowed,shared=material?.form==='quarterstaff'&&equipment.weapon==='quarterstaff'&&weaponHeld;
  const handsUsed=(equipment.shield?1:0)+(weaponHeld?1:0)+(equipment.offhand?1:0)+(material?.access==='held'&&!shared?1:0)+Number(Boolean(equipment.heldItem))+(c.grapples??[]).filter(v=>v.from===id).length;
  if(campaignMarketEquipmentActions(g).some(a=>a.id==='market:equip:draw-stowed-weapon'))choices.push({id:'draw-retained-weapon',label:text(g,'Достать своё оружие · взаимодействие с предметом','Draw your stowed weapon · object interaction')});
  if(equipment.heldItem)choices.push({id:'stow-held-item',label:text(g,'Убрать предмет · освободить руку','Stow held item · free a hand')});
  if(material?.access==='held')choices.push({id:'stow-focus',label:text(g,'Убрать фокус · освободить руку','Stow focus · free a hand')});
  if(material?.access==='carried'&&(handsUsed<2||shared))choices.push({id:'draw-focus',label:text(g,'Взять фокус · взаимодействие с предметом','Hold focus · object interaction')});
  if(equipment.weapon&&(!stowed||handsUsed<2))choices.push({id:stowed?'draw-weapon':'stow-weapon',label:text(g,stowed?'Достать оружие · взаимодействие с предметом':'Убрать оружие · освободить руку',stowed?'Draw weapon · object interaction':'Stow weapon · free a hand')});
 }
 if(p.spells['spirit-guardians']&&!(g as PartyMagicSession).partySpellAlignment)for(const alignment of ['good','neutral','evil'])choices.push({id:`declare-alignment:${alignment}`,label:text(g,`Указать мировоззрение для духов: ${{good:'доброе',neutral:'нейтральное',evil:'злое'}[alignment]}`,`Declare alignment for spirits: ${alignment}`)});
 if(a.concentrating)choices.push({id:'end-concentration',label:text(g,'Прекратить концентрацию','End Concentration')});
 if(spellsAllowed(c,actors,id))for(const [spellId] of Object.entries(p.spells)){
  const spell=PARTY_SPELLS[spellId],payment=spell.level?slot(c,id,spell.level):undefined;
  if(spell.cost==='reaction'||spell.kind==='smite'||spell.level&&!payment||(spell.cost==='action'?c.state.ledger.action!==null:c.state.ledger.bonusAction!==null)||!spellComponentsAvailable(c,actors,id,spell))continue;
  if(spell.kind==='aura'){
   if(!(g as PartyMagicSession).partySpellAlignment)continue;
   const candidates=Object.keys(c.state.actors).filter(t=>t!==id&&!c.state.actors[t].dead);
   for(const excluded of [[],...partySpellTargetGroups(candidates,candidates.length)]){
    const selection=excluded.join(',')||'none';
    choices.push({id:`cast:${spellId}:exclude=${selection}`,label:text(g,`${spell.ru} · эманация 15 фт · исключить: ${excluded.map(t=>c.profiles[t].name).join(', ')||'никого'} · ${((g as PartyMagicSession).partySpellAlignment==='evil')?'некротический':'излучение'}`,`${spell.en} · 15 ft Emanation · exclude: ${excluded.map(t=>c.profiles[t].name).join(', ')||'nobody'} · ${((g as PartyMagicSession).partySpellAlignment==='evil')?'Necrotic':'Radiant'}`)});
   }continue;
  }
  if(spellId==='fireball'){
   const selections=partyFireballSelections(c,id),prefix='cast:fireball:';
   if(requestedAction?.startsWith(prefix))selections.push(requestedAction.slice(prefix.length));
   for(const selection of new Set(selections)){
    const aim=partyFireballAim(c,id,selection);if(!aim)continue;
    const targets=partyGridTargets(aim,id),objects=aim.evaluation.ignitedFlammables;if(!targets.length&&!objects.length&&requestedAction!==prefix+selection)continue;
    const friends=targets.filter(t=>!opposing(c,id,t)),warning=friends.length?text(g,` · затронет союзников: ${friends.map(t=>c.profiles[t].name).join(', ')}`,` · hits allies: ${friends.map(t=>c.profiles[t].name).join(', ')}`):'';
    const declaration=partyFireballDeclaration(c,id,aim),members=targets.map(t=>c.profiles[t].name).join(', '),objectWarning=objects.length?text(g,` · загорятся предметы: ${objects.map(o=>o.labelRu).join(', ')}`,` · ignites objects: ${objects.map(o=>o.labelEn).join(', ')}`):'';
    const risk=aim.evaluation.hitsCasterSelf?text(g,' · вы тоже в области',' · you are also in the area'):'';
    const saves=targets.length?text(g,`Сфера 20 фт. Спасбросок ЛОВ, СЛ ${p.spells.fireball.dc}; при успехе половина урона огнём, с учётом укрытия, Увёртливости и защит.`,`20 ft sphere. DEX save DC ${p.spells.fireball.dc}; half Fire damage on success, subject to cover, Evasion and defenses.`):text(g,'В области нет существ: без бросков урона и спасбросков.','No creatures in the area: no damage or saving throw rolls.');
    choices.push({id:prefix+selection,declarations:partyFireballDeclarations(c,id,aim),confirmation:friends.length?text(g,`Подтверждаю: рискую ${friends.map(t=>t===id?'собой':c.profiles[t].name).join(', ')}`,`Confirm: risk to ${friends.map(t=>t===id?'myself':c.profiles[t].name).join(', ')}`):text(g,'Подтверждаю Огненный шар','Confirm Fireball'),label:text(g,`Огненный шар · ${declaration.ru} · в области: ${members||'никого'}`,`Fireball · ${declaration.en} · in area: ${members||'nobody'}`)+risk+warning+objectWarning,detail:saves+text(g,' Действие и ячейка тратятся после подтверждения.',' Action and spell slot are spent after confirmation.')});
   }continue;
  }
  if(spell.area){
   const locations=spell.area.shape==='sphere'?Array.from({length:Math.floor(spell.range/5)*2+1},(_,i)=>`point=${c.positions[id]-Math.floor(spell.range/5)*5+i*5}`):['dir=-1','dir=1'];
   for(const selection of locations){const targets=partySpellTargets(c,id,spell,selection);if(!targets.length)continue;
    const friends=targets.filter(t=>!opposing(c,id,t));const warning=friends.length?text(g,` · затронет союзников: ${friends.map(t=>c.profiles[t].name).join(', ')}`,` · hits allies: ${friends.map(t=>c.profiles[t].name).join(', ')}`):'';
    choices.push({id:`cast:${spellId}:${selection}`,label:text(g,`${spell.ru} · ${{sphere:'сфера',cone:'конус',cube:'куб',line:'линия',emanation:'эманация'}[spell.area.shape]} ${spell.area.size} фт · ${selection.startsWith('point=')?'рядом с '+c.profiles[targets[0]].name:selection==='dir=1'?'к воротам':'от ворот'}: ${targets.map(t=>c.profiles[t].name).join(', ')}`,`${spell.en} · ${spell.area.shape} ${spell.area.size} ft · ${selection.startsWith('point=')?'near '+c.profiles[targets[0]].name:selection==='dir=1'?'toward the gate':'away from the gate'}: ${targets.map(t=>c.profiles[t].name).join(', ')}`)+warning});
   }continue;
  }
  const friendly=spell.kind==='heal'||spell.kind==='buff';
  const targets=(friendly?c.players.filter(t=>!c.state.actors[t].dead):enemies).filter(to=>distance(c,id,to)<=spell.range&&targetable(c,id,to)&&(!spell.sight||canSee(c,id,to,actors))&&(spellId!=='hold-person'||c.profiles[to].creatureType==='Humanoid'));
  const maximum=(spell.targets??1)+(spell.targetUpcast&&payment?payment.level-spell.level:0);
  for(const group of partySpellTargetGroups(targets,maximum))for(const mode of spellId==='blindness-deafness'?['blind=','deaf=']:[''])choices.push({id:`cast:${spellId}:${mode}${group.join(',')}`,label:text(g,`${spell.ru}${mode==='deaf='?' (глухота)':mode==='blind='?' (слепота)':''}: ${group.map(t=>c.profiles[t].name).join(', ')}`,`${spell.en}${mode==='deaf='?' (deafness)':mode==='blind='?' (blindness)':''}: ${group.map(t=>c.profiles[t].name).join(', ')}`)});
 }
 if(c.state.ledger.action===null){
  const casts=choices.filter(choice=>choice.id.startsWith('cast:')&&PARTY_SPELLS[choice.id.split(':')[1]]?.cost==='action');
  for(const cast of casts)for(const observer of enemies)for(const trigger of ['spell','attack','movement'])choices.push({...cast,declarations:cast.declarations?.map(phrase=>text(g,`Подготовить: ${phrase}; после ${trigger} ${c.profiles[observer].name}`,`Ready: ${phrase}; after ${c.profiles[observer].name} finishes ${trigger}`)),confirmation:text(g,'Подтверждаю подготовку заклинания и удержание концентрацией','Confirm spell preparation and holding with Concentration'),id:`ready-spell:${trigger}:${observer}:${cast.id.slice(5)}`,label:text(g,`Подготовить ${cast.label}: после ${trigger==='spell'?'заклинания':trigger==='attack'?'атаки':'движения'} ${c.profiles[observer].name}`,`Ready ${cast.label}: after ${c.profiles[observer].name} finishes ${trigger}`),detail:text(g,'Действие и ячейка тратятся при сотворении сейчас. Удержание требует концентрации; выпуск — отдельная реакция до начала следующего хода.','Cast now using your Action and spell slot. Holding requires Concentration; release is a separate Reaction before your next turn.')});
 }
 return choices;
}
/** Validate before mutation; rejected choices preserve the input and every resource. */
export function partyCombatStep(combat:PartyCombat,actors:Record<string,Session>,playerId:string,action:string,rng:RNG=cryptoRng):void{
 const c=structuredClone(combat),draft=structuredClone(actors);hydratePartyGrid(c);
 if(!actionsFor(c,draft,playerId,action).some(a=>a.id===action))throw new RangeError('Party action unavailable or turn belongs to another player');c.startedAtMinute??=Math.max(...c.players.map(id=>draft[id].minutes));
 if(action.startsWith('release-grapple:'))releasePartyGrapple(c,playerId,action.slice('release-grapple:'.length));
 else if(c.window)respond(c,draft,playerId,action,rng);
 else {
  const [kind,part,target]=action.split(':');
  const ritual=draft[playerId].campaignRituals?.casting;
  if(ritual&&(kind==='end-turn'&&c.state.ledger.action===null||['attack','throw','ready','ready-move','ready-spell','dodge','dash','disengage','help','extinguish-burning'].includes(kind)||kind==='cast'&&PARTY_SPELLS[part]?.cost==='action')){
   clearCampaignRitualConcentration(draft[playerId]);c.state.actors[playerId].concentrating=null;
   say(c,'Сотворение ритуала прервано: действие Магия на этом ходу не поддержано. Ячейка не потрачена.','Ritual casting interrupted: this turn’s Magic action was not maintained. No slot was expended.',draft);
  }
  if(kind==='cast')c.lastRoll=undefined;
  if(kind==='mastery'){const extra=takePartyNick(c,draft,playerId,action);c.queue.unshift({kind:'attack',from:playerId,to:extra.target,weapon:extra.weapon,weaponId:extra.weaponId,masteryExtra:'nick'});}
  else if(kind==='light-attack'){const extra=takePartyLight(c,draft,playerId,action);if(!c.state.actors[playerId].bonusActions.includes('light-weapon'))c.state.actors[playerId].bonusActions.push('light-weapon');run(c,rng,e=>e.bonusAction(playerId,'light-weapon',{payload:{kind:'light-weapon',targetId:extra.target}}));c.queue.unshift({kind:'attack',from:playerId,to:extra.target,weapon:extra.weapon,weaponId:extra.weaponId,masteryExtra:'light'});}
  else if(kind==='control-size')setPartyControlSize(c,draft,playerId,part);
  else if(kind==='release-grapple')releasePartyGrapple(c,playerId,part);
  else if(kind==='escape-grapple'){run(c,rng,e=>e.takeSpecialAction(playerId,'Escape',{kind:'escape-grapple',grappler:target,skill:part}));c.queue.push({kind:'grapple-escape',from:playerId,to:target,skill:part as 'athletics'|'acrobatics'});}
  else if(kind==='grapple'||kind==='shove-push'||kind==='shove-prone')run(c,rng,e=>{if(c.state.ledger.action===null)e.takeAction(playerId,{action:'Attack'});e.replaceAttack(playerId,part,{control:kind==='grapple'?'grapple':kind==='shove-push'?'push':'prone'});});
  else if(kind==='ritual'){
   if(part==='cancel'){clearCampaignRitualConcentration(draft[playerId]);c.state.actors[playerId].concentrating=null;say(c,'Сотворение ритуала прервано без траты ячейки.','Ritual casting interrupted without expending a slot.',draft);}
   else {
    run(c,rng,e=>e.takeAction(playerId,{action:'Magic',payload:{kind:'ritual',spellId:ritual!.spellId},slotSpent:false,verbal:true}));
    draft[playerId].minutes=Math.max(draft[playerId].minutes,combatMinute(c));
    if(draft[playerId].minutes>=ritual!.startedAt+ritual!.requiredMinutes){
     const completed=campaignRitualAct(draft[playerId],'ritual:complete',rng,{weaponStowed:Boolean(c.weaponsStowed?.includes(playerId)),occupiedHands:(c.grapples??[]).filter(v=>v.from===playerId).length})!;draft[playerId]=completed;
     if(!campaignRitualConcentration(completed))c.state.actors[playerId].concentrating=null;
     say(c,completed.gm,completed.gm,draft);
    }
   }
  }
  else if(kind==='end-order'){const pending=c.endHazardOrder;if(!pending||pending.actorId!==playerId||pending.turn!==c.state.turn)throw new RangeError('End hazard ordering is no longer pending');delete c.endHazardOrder;nextTurn(c,draft,rng,playerId,part as 'hazard-first'|'effects-first');}
  else if(kind==='start-order'){
   const pending=c.startHazardOrder;if(!pending||pending.actorId!==playerId||pending.turn!==c.state.turn)throw new RangeError('Start hazard ordering is no longer pending');
   delete c.startHazardOrder;const death:DeathRoll={kind:'death-roll',from:playerId,capturePrevious:true,previous:{...c.state.actors[playerId].death}},burning:Effect={kind:'burning-tick',from:playerId};
   c.queue.unshift(...(part==='death-first'?[death,burning]:[burning,death]));
  }
  else if(kind==='declare-alignment')(draft[playerId] as PartyMagicSession).partySpellAlignment=part as PartyMagicSession['partySpellAlignment'];
  else if(kind==='draw-retained-weapon'){run(c,rng,e=>e.interactObject(playerId,kind));campaignMarketEquip(draft[playerId],'draw-stowed-weapon');const profile=partyHeroProfile(draft[playerId]);c.profiles[playerId].weapon=profile.weapon;c.profiles[playerId].dagger=profile.dagger;}
  else if(kind==='stow-held-item'){run(c,rng,e=>e.interactObject(playerId,kind));draft[playerId].pilot!.sheet.equipment!.heldItem=null;}
  else if(kind==='stow-focus'||kind==='draw-focus'){run(c,rng,e=>e.interactObject(playerId,kind));draft[playerId].pilot!.sheet.equipment!.material!.access=kind==='stow-focus'?'carried':'held';const gear=draft[playerId].pilot!.sheet.equipment!;if(gear.material?.form==='quarterstaff'&&gear.weapon==='quarterstaff'){c.weaponsStowed??=[];c.weaponsStowed=c.weaponsStowed.filter(v=>v!==playerId);if(kind==='stow-focus')c.weaponsStowed.push(playerId);}}
  else if(kind==='stow-weapon'||kind==='draw-weapon'){run(c,rng,e=>e.interactObject(playerId,kind));c.weaponsStowed??=[];c.weaponsStowed=c.weaponsStowed.filter(v=>v!==playerId);if(kind==='stow-weapon')c.weaponsStowed.push(playerId);const gear=draft[playerId].pilot!.sheet.equipment!;if(gear.material?.form==='quarterstaff'&&gear.weapon==='quarterstaff')gear.material.access=kind==='stow-weapon'?'carried':'held';}
  else if(kind==='end-concentration'){run(c,rng,e=>e.breakConcentration(playerId));if(c.readiedSpells)delete c.readiedSpells[playerId];refreshPartySpellEffects(c);}
  else if(kind==='extinguish-burning'){partyExtinguish(c,playerId);run(c,rng,e=>e.takeAction(playerId,{action:'Utilize',payload:{kind:'extinguish-burning'}}));say(c,`${c.profiles[playerId].name}: огонь потушен, лежит ничком.`,`${c.profiles[playerId].name}: fire extinguished, Prone.`,draft);}
  else if(kind==='end-turn')nextTurn(c,draft,rng,playerId);
  else if(kind==='stand')run(c,rng,e=>e.standUp(playerId));
  else if(kind==='drag')c.queue.push({kind:'move',from:playerId,to:c.positions[playerId]+Number(target),dragTarget:part});
  else if(kind==='jump'){const jump:PartyJump={kind:part as 'long'|'high',feet:Number(target),runUpFeet:Number(action.split(':')[3])};const plan=partyJumpPlan(c,draft,playerId,jump);c.queue.push({kind:'move',from:playerId,to:plan.to,jump});}
  else if(kind==='approach'){
   const plan=partyMovementPlan(c,playerId,5);
   const remaining=plan.speedFeet*(1+c.state.ledger.dashCount)-c.state.ledger.movementSpent;
   const step=approachStep(c,playerId,part,Math.floor(remaining/plan.cost));
   if(!step)throw new RangeError('No legal step toward opponent');
   c.queue.push({kind:'move',from:playerId,to:step.x,y:step.y});
  }
  else if(kind==='move')c.queue.push({kind:'move',from:playerId,to:c.positions[playerId]+Number(part)});
  else if(kind==='attack'||kind==='throw')run(c,rng,e=>{if(c.state.ledger.action===null)e.takeAction(playerId,{action:'Attack'});e.attack(playerId,part,{dagger:kind==='throw'});});
  else if(kind==='help'){
   run(c,rng,e=>e.takeAction(playerId,partyHelpIntent(c,playerId,part)));
   say(c,`${c.profiles[playerId].name} отвлекает ${c.profiles[part].name}. Следующая атака союзника по этой цели получает преимущество до начала следующего хода помощника.`,`${c.profiles[playerId].name} distracts ${c.profiles[part].name}. The next allied attack against this target has Advantage before the helper's next turn.`,draft);
  }
  else if(kind==='ready')run(c,rng,e=>e.takeAction(playerId,{action:'Ready',trigger:`${part}:${target}`,response:{kind:'action',intent:{action:'Attack'},targetId:target,payload:{dagger:true}}}));
  else if(kind==='ready-move')run(c,rng,e=>e.takeAction(playerId,{action:'Ready',trigger:`${part}:${target}`,response:{kind:'move'}}));
  else if(kind==='ready-spell'){const [,trigger,observer,spellId,...selection]=action.split(':');startCast(c,draft,playerId,selection.join(':'),spellId,rng,`${trigger}:${observer}`);}
  else if(kind==='inspire'){
   draft[playerId].pilot!.sheet=spendClassResource(draft[playerId].pilot!.sheet,'bardic-inspiration');
   run(c,rng,e=>e.bonusAction(playerId,'bardic-inspiration',{payload:{targetId:part}}));
   c.inspiration??={};c.inspiration[part]={sourceId:playerId,sides:draft[playerId].pilot!.sheet.mechanics.bardicInspirationDie,expiresAtMinute:combatMinute(c)+60};
   say(c,`${c.profiles[playerId].name} вдохновляет ${c.profiles[part].name}.`,`${c.profiles[playerId].name} inspires ${c.profiles[part].name}.`,draft);
  }
  else if(kind==='cast')startCast(c,draft,playerId,target,part,rng);
  else run(c,rng,e=>e.takeAction(playerId,{action:({dodge:'Dodge',disengage:'Disengage',dash:'Dash'} as const)[kind as 'dodge'|'disengage'|'dash']}));
 }
 pump(c,draft,rng);Object.assign(combat,c);
 // Object.assign does not remove absent optional keys; explicitly preserve closed-window state.
 if(!c.window)delete combat.window;if(!c.startHazardOrder)delete combat.startHazardOrder;if(!c.endHazardOrder)delete combat.endHazardOrder;
 for(const id of c.players)Object.assign(actors[id],draft[id]);
}
/** The repository supplies its persisted deadline; stale timeout is an idempotent no-op. */
export function partyCombatExpire(combat:PartyCombat,actors:Record<string,Session>,windowId:string,rng:RNG=cryptoRng):boolean{
 if(combat.window?.id!==windowId||combat.window.trigger==='grapple_defense')return false;
 const c=structuredClone(combat),draft=structuredClone(actors),w=c.state.windows.at(-1)!;hydratePartyGrid(c);
 for(const id of w.eligible.filter(id=>!w.responded.includes(id)))respond(c,draft,id,'decline',rng);
 say(c,'Время выбора истекло: без расхода ресурсов.','Decision deadline elapsed: no resources spent.',draft);pump(c,draft,rng);Object.assign(combat,c);if(!c.window)delete combat.window;for(const id of c.players)Object.assign(actors[id],draft[id]);return true;
}

function publicPartyActor(c:PartyCombat,actors:Record<string,Session>,id:string){
 const a=c.state.actors[id],g=actors[id],sheet=g.pilot!.sheet,active=activeId(c)===id;
 const canAct=active&&!c.window&&!c.outcome&&alive(c,id)&&conditionEffects(a.conditions,a.exhaustion).canAct;
 const speed=partyMovementPlan(c,id,0).speedFeet;
 return {playerId:id,classId:sheet.classId,level:sheet.totalLevel,hp:a.hp,maxHp:a.maxHp,tempHP:g.tempHP,ac:partySpellAC(c,id),
  reactionUsed:!a.reactionAvailable,initiative:c.state.initiative.find(i=>i.actorId===id)!.total,active,
  actionAvailable:canAct&&c.state.ledger.action===null,bonusActionAvailable:canAct&&c.state.ledger.bonusAction===null,
  attacksRemaining:canAct?c.state.ledger.attacksRemaining:0,movementLeft:active?Math.max(0,speed*(1+c.state.ledger.dashCount)-c.state.ledger.movementSpent):speed,
  death:{...a.death},stable:a.stable,hasBardicInspiration:!!inspirationToken(c,id)};
}

export function partyCombatView(combat:PartyCombat,actors:Record<string,Session>,playerId:string){
 const c=structuredClone(combat);hydratePartyGrid(c);
 const own=actors[playerId],a=c.state.actors[playerId];if(!own||!a)throw new RangeError('Not a party participant');
 const actions=actionsFor(c,actors,playerId);
 return {tacticalScene:structuredClone(c.tacticalScene!),grapples:structuredClone(c.grapples??[]),legacySpatialRules:c.srdEncounter?['other-spells']:['weapon-attacks','other-spells','movement-triggers'],...(c.lastRoll?{lastRoll:structuredClone(c.lastRoll)}:{}),active:c.window||c.outcome||!c.players.includes(activeId(c))?null:activeId(c),actions,log:[...c.log],round:c.state.round,turn:c.state.turn,phase:c.endHazardOrder?'end_of_turn_choice':c.startHazardOrder?'start_of_turn_choice':c.window?'reaction_window':c.outcome?'finished':'active_turn',
  initiative:c.state.initiative.map(i=>({actorId:i.actorId,playerId:c.players.includes(i.actorId)?i.actorId:null,side:c.state.actors[i.actorId].side,name:c.profiles[i.actorId].name,total:i.total,surprised:i.surprised,active:i.actorId===activeId(c)})),
  participants:Object.values(c.state.actors).map(v=>({id:v.id,name:c.profiles[v.id].name,side:v.side,position:c.positions[v.id],conditions:[...v.conditions],dead:v.dead,bloodied:v.hp>0&&v.hp<=v.maxHp/2,...(v.side==='party'?publicPartyActor(c,actors,v.id):{} )})),
  self:{...publicPartyActor(c,actors,playerId),...(c.reactionSpells?.[playerId]?{reactionSpell:structuredClone(c.reactionSpells[playerId])}:{}),abilities:{...own.pilot!.sheet.abilities},abilityModifiers:Object.fromEntries(Object.entries(own.pilot!.sheet.abilities).map(([key,value])=>[key,modifier(value)])),savingThrows:[...own.pilot!.sheet.savingThrows],resources:structuredClone(own.pilot!.sheet.resources),bardicInspiration:inspirationToken(c,playerId)?structuredClone(inspirationToken(c,playerId)):null,hp:a.hp,maxHp:a.maxHp,tempHP:own.tempHP,reactionUsed:!a.reactionAvailable,death:{...a.death},slots:{standard:[...c.profiles[playerId].standardSlots],pact:{...c.profiles[playerId].pact}},concentrating:a.concentrating??null,concentratingSpellId:c.spellEffects?.find(e=>e.id===a.concentrating)?.spellId??null,spellEffects:(c.spellEffects??[]).filter(e=>e.targets.includes(playerId)).map(e=>({spellId:e.spellId,sourceId:e.sourceId,expiresAtMinute:e.expiresAtMinute})),weaponStowed:!!c.weaponsStowed?.includes(playerId),preparedSpells:Object.keys(c.profiles[playerId].spells),equipment:{weaponId:c.weaponsStowed?.includes(playerId)?'unarmed':characterEquipment(own.pilot!.sheet).weapon??'unarmed',weapon:c.profiles[playerId].weapon.name,readyWeapon:c.profiles[playerId].dagger.name},movementLeft:publicPartyActor(c,actors,playerId).movementLeft,readied:a.readied?structuredClone(a.readied):null,readiedSpell:c.readiedSpells?.[playerId]?structuredClone(c.readiedSpells[playerId]):null},
  ...(c.window?{window:{id:c.window.id,trigger:c.window.trigger,eligible:[...c.window.eligible],kind:['weapon_mastery','grapple_defense','bardic_inspiration','deflect_redirect','sneak_attack','divine_smite'].includes(c.window.trigger)?'decision':'reaction',consumesReaction:!['weapon_mastery','grapple_defense','bardic_inspiration','deflect_redirect','sneak_attack','divine_smite'].includes(c.window.trigger),options:actions}}:{}),...(c.outcome?{outcome:c.outcome}:{})};
}
export function partyCombatOutcome(combat:PartyCombat):'won'|'lost'|undefined{return combat.outcome;}
