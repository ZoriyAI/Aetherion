/** PHB2024 class action adapter. Roles never confer a feature or a spell.
 * Rules: official Basic Rules /character-classes and /spell-descriptions.
 * Spell choices below are an explicit legal pilot loadout, not the class spell list.
 * Unselected subclass features, invocations, forms and spells are never granted.
 */
import type { Game, RNG } from './game.ts';
import type { Action } from './contract.ts';
import type { PilotState } from './progression.ts';
import { activateClassFeature, beginCharacterTurn, classDefinition, spendCharacterSlot, spendClassResource } from './classes.ts';
import type { ClassCharacter, ClassId, Ability } from './classes.ts';
import { conditionEffects, modifier, resolveAttack, rollDie, rollDice } from '../packages/rules-engine/index.ts';
import type { DamageType } from '../packages/rules-engine/index.ts';
export type ClassCombatState={
 loadout:Partial<Record<ClassId,string[]>>;
 combatId:number;round:number;normalActions:number;surgeActions:number;
 rageExpiresRound?:number;rageMaxRound?:number;actionSurgeRound?:number;innateExpiresRound?:number;recklessRound?:number;
 produceFlameExpiresMinute?:number;
 /** Exact geometry must be supplied by the spatial engine before offering a sphere. */
 fireballTargets?:('main'|'minion')[];
 huntersMark?:{target:'main'|'minion';expiresMinute:number};
 sneakAttackUsed?:{combatId:number;turnId:string};
 smiteWindow?:{target:'main'|'minion';critical:boolean;round:number};
 pending?:{classId:ClassId;spellId:string;slotLevel:number;target:'main'|'minion';kind:'attack'|'save'|'auto';saveAbility?:Ability;half?:boolean;damageType?:DamageType;areaSaves?:{target:'main'|'minion';face:number;bonus:number}[];extraRolls?:{face:number;damage:number;criticalDamage:number}[]};
};
export type ClassGame=Game&{pilot?:PilotState;classCombat?:ClassCombatState};
export type ClassPending=NonNullable<Game['pending']>;
export type ClassActionHost={
 damageEnemy:(g:Game,amount:number,type?:DamageType)=>number;
 heal:(g:Game,amount:number)=>void;
 endTurn:(g:Game,rng:RNG,guard?:boolean)=>void;
 battleWon:(g:Game)=>boolean;
 victory:(g:Game)=>void;
 narrate:(g:Game,ru:string,en:string)=>void;
 /** The actual selected monster's saving throw; no archetype-derived or invented fallback. */
 targetSaveBonus:(g:Game,ability:Ability)=>number;
};
type Spell={id:string;name:[string,string];level:number;cost:'action'|'bonus';kind:'attack'|'save'|'auto'|'heal'|'utility';ability?:Ability;die:number;dice:number;type?:DamageType;half?:boolean;upcastDice?:number;rangeFt:number};
const SPELLS:Record<string,Spell>={
 'minor-illusion':{id:'minor-illusion',name:['Малая иллюзия','Minor Illusion'],level:0,cost:'action',kind:'utility',die:0,dice:0,rangeFt:30},
 'vicious-mockery':{id:'vicious-mockery',name:['Злая насмешка','Vicious Mockery'],level:0,cost:'action',kind:'save',ability:'wis',die:6,dice:1,type:'psychic',rangeFt:60},
 'sacred-flame':{id:'sacred-flame',name:['Священное пламя','Sacred Flame'],level:0,cost:'action',kind:'save',ability:'dex',die:8,dice:1,type:'radiant',rangeFt:60},
 'produce-flame':{id:'produce-flame',name:['Производство пламени','Produce Flame'],level:0,cost:'action',kind:'attack',die:8,dice:1,type:'fire',rangeFt:60},
 'fire-bolt':{id:'fire-bolt',name:['Огненный снаряд','Fire Bolt'],level:0,cost:'action',kind:'attack',die:10,dice:1,type:'fire',rangeFt:120},
 'ray-of-frost':{id:'ray-of-frost',name:['Луч холода','Ray of Frost'],level:0,cost:'action',kind:'attack',die:8,dice:1,type:'cold',rangeFt:60},
 'eldritch-blast':{id:'eldritch-blast',name:['Потусторонний разряд','Eldritch Blast'],level:0,cost:'action',kind:'attack',die:10,dice:1,type:'force',rangeFt:120},
 'guiding-bolt':{id:'guiding-bolt',name:['Направляющий снаряд','Guiding Bolt'],level:1,cost:'action',kind:'attack',die:6,dice:4,type:'radiant',upcastDice:1,rangeFt:120},
 'healing-word':{id:'healing-word',name:['Лечащее слово','Healing Word'],level:1,cost:'bonus',kind:'heal',die:4,dice:2,upcastDice:2,rangeFt:60},
 'cure-wounds':{id:'cure-wounds',name:['Лечение ран','Cure Wounds'],level:1,cost:'action',kind:'heal',die:8,dice:2,upcastDice:2,rangeFt:5},
 'magic-missile':{id:'magic-missile',name:['Волшебная стрела','Magic Missile'],level:1,cost:'action',kind:'auto',die:4,dice:3,type:'force',upcastDice:1,rangeFt:120},
 'fireball':{id:'fireball',name:['Огненный шар','Fireball'],level:3,cost:'action',kind:'save',ability:'dex',die:6,dice:8,type:'fire',half:true,upcastDice:1,rangeFt:150},
};
/** Declared choices are visible and serializable, rather than inferred from a role. */
export const PILOT_CLASS_SPELL_CHOICES:Partial<Record<ClassId,string[]>>={
 bard:['vicious-mockery','healing-word'],cleric:['sacred-flame','guiding-bolt','healing-word','cure-wounds'],druid:['produce-flame','healing-word','cure-wounds'],paladin:['cure-wounds'],ranger:['cure-wounds'],sorcerer:['fire-bolt','ray-of-frost','magic-missile','fireball'],warlock:['eldritch-blast'],wizard:['fire-bolt','ray-of-frost','minor-illusion','magic-missile','fireball'],
};
const sheet=(g:ClassGame):ClassCharacter=>{if(!g.pilot)throw new RangeError('Class combat requires the persisted character sheet');return g.pilot.sheet;};
const level=(g:ClassGame,id:ClassId)=>sheet(g).classes.find(c=>c.classId===id)?.level??0;
const ru=(g:Game)=>g.config.locale==='ru-RU';
const name=(g:Game,pair:[string,string])=>pair[ru(g)?0:1];
const target=(g:Game)=>g.combatTarget==='minion'&&g.enemy?.minion?g.enemy.minion:g.enemy!;
/** Only the first admitted attack roll consumes the selected actor's distraction. */
function consumeDistraction(g:Game):boolean{const actor=(target(g) as ReturnType<typeof target>&{actor?:{distracted?:boolean}}).actor;if(!actor?.distracted)return false;actor.distracted=false;return true;}
function firstAttackFaces(g:Game,rng:RNG,advantage=false){const enabled=consumeDistraction(g)||advantage;const rawFaces=[rollDie(rng,20),...(enabled?[rollDie(rng,20)]:[])];return {face:Math.max(...rawFaces),rawFaces,advantage:enabled?1:0};}
const cantripScale=(n:number)=>n>=17?4:n>=11?3:n>=5?2:1;
const magicBlocked=(g:ClassGame)=>sheet(g).active.rage||g.flags.includes('antimagic')||g.flags.includes('emp_antimagic');
const remaining=(g:ClassGame,id:string)=>sheet(g).resources[id]?.remaining??0;
export function isClassCombat(g:Game):g is ClassGame{return Boolean(g.config.worldRoster&&g.config.classId&&(g as ClassGame).pilot);}
export function ensureClassCombat(g:ClassGame):ClassCombatState{
 const s=sheet(g),combatId=g.pilot!.combatSerial,round=g.enemy?.round??0;
 const state=g.classCombat??={loadout:{},combatId,round,normalActions:1,surgeActions:0};
 for(const c of s.classes)state.loadout[c.classId]??=[...(PILOT_CLASS_SPELL_CHOICES[c.classId]??[])];
 if(state.combatId!==combatId||state.round!==round){state.combatId=combatId;state.round=round;state.normalActions=1;state.surgeActions=0;state.smiteWindow=undefined;g.pilot!.sheet=beginCharacterTurn(s);}
 if(state.rageExpiresRound!==undefined&&round>=state.rageExpiresRound){g.pilot!.sheet.active.rage=false;state.rageExpiresRound=undefined;}
 if(state.innateExpiresRound!==undefined&&round>=state.innateExpiresRound){g.pilot!.sheet.active.innateSorcery=false;state.innateExpiresRound=undefined;}
 return state;
}
/** Copy only the mutable class state for read-only action queries, never the world or chronicle. */
function classReadModel(game:ClassGame):ClassGame{return {...game,pilot:{...game.pilot!,sheet:structuredClone(game.pilot!.sheet)},classCombat:game.classCombat?structuredClone(game.classCombat):undefined};}
export function classMainActionAvailable(g:Game,magic=false):boolean{if(!isClassCombat(g))return true;const state=ensureClassCombat(classReadModel(g));return state.normalActions>0||!magic&&state.surgeActions>0;}
function slotPayment(g:ClassGame,classId:ClassId,minLevel:number):{level:number;pool:'standard'|'pact'}|undefined{
 if(sheet(g).slotUsedThisTurn)return;
 if(classId==='warlock'&&sheet(g).slots.pact.remaining&&sheet(g).slots.pact.level>=minLevel)return {level:sheet(g).slots.pact.level,pool:'pact'};
 const index=sheet(g).slots.standard.findIndex((n,i)=>i>=minLevel-1&&n>0);if(index>=0)return {level:index+1,pool:'standard'};
 // Multiclass Spellcasting can also expend Pact Magic slots.
 if(sheet(g).slots.pact.remaining&&sheet(g).slots.pact.level>=minLevel)return {level:sheet(g).slots.pact.level,pool:'pact'};
}
function spendAction(g:ClassGame,magic=false){const s=ensureClassCombat(g);if(!magic&&s.surgeActions>0)s.surgeActions--;else if(s.normalActions>0)s.normalActions--;else throw new RangeError('No matching class action remains');}
function endIfDone(g:ClassGame,rng:RNG,host:ClassActionHost){
 if(host.battleWon(g)){host.victory(g);return;}
 const s=ensureClassCombat(g);if(s.normalActions===0&&s.surgeActions===0&&!s.smiteWindow)host.endTurn(g,rng);
}
/** Call after a normal weapon/core action; a spent Action Surge permits only non-Magic. */
export function finishClassMainAction(g:Game,rng:RNG,host:ClassActionHost,magic=false):boolean{
 if(!isClassCombat(g))return false;spendAction(g,magic);endIfDone(g,rng,host);return true;
}
export function classCombatActions(game:Game):Action[]{
 if(!isClassCombat(game)||!game.enemy||game.pending||game.phase==='death'||game.hero.hp<=0)return [];
 const g=classReadModel(game),state=ensureClassCombat(g),s=sheet(g);if(!conditionEffects(s.conditions,s.exhaustion).canAct)return [];
 const a:Action[]=[];
 const add=(id:string,pair:[string,string],cost:string,detail:string)=>a.push({id:`class:${id}`,label:name(g,pair),detail:`${cost} · ${detail}`,kind:'skill'});
 if(state.normalActions===0&&state.surgeActions===0)add('end-turn',['Завершить ход','End turn'],'','');
 if(state.smiteWindow&&state.smiteWindow.round===g.enemy!.round){
  if(!a.some(v=>v.id==='class:end-turn'))add('end-turn',['Продолжить после попадания','Continue after hit'],'','');
  if(!g.bonusUsed&&level(g,'paladin')>=2&&!magicBlocked(g)&&(remaining(g,'divine-smite-free')||slotPayment(g,'paladin',1)))add('paladin:divine-smite',['Божественная кара','Divine Smite'],'Bonus','Immediately after a hit; 2d8 Radiant');
  return a;
 }
 if(!g.bonusUsed){
  if(level(g,'barbarian')&&!s.active.rage&&remaining(g,'rage'))add('barbarian:rage',['Ярость','Rage'],'Bonus','Resistance B/P/S; STR weapon damage');
  if(level(g,'fighter')&&remaining(g,'second-wind')&&g.hero.hp<g.hero.maxHp)add('fighter:second-wind',['Второе дыхание','Second Wind'],'Bonus',`1d10 + ${level(g,'fighter')} HP`);
  if(level(g,'paladin')&&remaining(g,'lay-on-hands')&&g.hero.hp<g.hero.maxHp)add('paladin:lay-on-hands',['Наложение рук','Lay on Hands'],'Bonus',`${Math.min(remaining(g,'lay-on-hands'),g.hero.maxHp-g.hero.hp)} HP`);
  if(level(g,'ranger')&&(remaining(g,'hunters-mark-free')||slotPayment(g,'ranger',1))&&!magicBlocked(g)&&!state.huntersMark)add('ranger:hunters-mark',['Метка охотника','Hunter’s Mark'],'Bonus','Concentration; +1d6 Force on a weapon hit');
  if(level(g,'druid')&&!magicBlocked(g)&&(!state.produceFlameExpiresMinute||state.produceFlameExpiresMinute<=g.minutes))add('druid:produce-flame',['Создать пламя','Conjure Flame'],'Bonus','Produce Flame; duration 10 minutes');
  if(level(g,'sorcerer')&&remaining(g,'innate-sorcery')&&!s.active.innateSorcery)add('sorcerer:innate-sorcery',['Врождённое чародейство','Innate Sorcery'],'Bonus','1 minute; sorcerer spell attacks advantage; +1 DC');
  if(level(g,'monk')&&g.enemy!.zone===0){add('monk:unarmed',['Безоружный удар','Unarmed Strike'],'Bonus',`1d${s.mechanics.martialArtsDie} + DEX`);if(level(g,'monk')>=2&&remaining(g,'focus'))add('monk:flurry-of-blows',['Шквал ударов','Flurry of Blows'],'Bonus','1 Focus; two Unarmed Strikes');}
  if(level(g,'monk')>=2){add('monk:step-of-the-wind',['Поступь ветра','Step of the Wind'],'Bonus','Dash');if(remaining(g,'focus'))add('monk:patient-defense',['Терпеливая оборона','Patient Defense'],'Bonus','1 Focus; Disengage and Dodge');}
  if(level(g,'rogue')>=2)for(const [id,pair] of [['dash',['Хитрое действие: рывок','Cunning Action: Dash']],['disengage',['Хитрое действие: отход','Cunning Action: Disengage']],['hide',['Хитрое действие: засада','Cunning Action: Hide']]] as const)if(id!=='hide'||g.node==='spire'&&g.enemy!.zone!==0)add(`rogue:${id}`,[...pair],'Bonus','Cunning Action');
  if(state.smiteWindow&&state.smiteWindow.round===g.enemy!.round&&level(g,'paladin')>=2&&!magicBlocked(g)&&(remaining(g,'divine-smite-free')||slotPayment(g,'paladin',1)))add('paladin:divine-smite',['Божественная кара','Divine Smite'],'Bonus','Immediately after a melee weapon or Unarmed Strike hit; 2d8 Radiant');
 }
 if(level(g,'fighter')>=2&&remaining(g,'action-surge')&&state.actionSurgeRound!==g.enemy!.round)add('fighter:action-surge',['Всплеск действий','Action Surge'],'Free','One extra action; cannot take Magic');
 if(level(g,'barbarian')>=2&&classMainActionAvailable(g)&&state.recklessRound!==g.enemy!.round)add('barbarian:reckless-attack',['Безрассудная атака','Reckless Attack'],'Free','STR attack advantage; attacks against you advantage until next turn');
 if(level(g,'cleric')>=2&&remaining(g,'cleric-channel-divinity')&&classMainActionAvailable(g,true)&&g.enemy!.zone===0&&!g.flags.includes('antimagic')&&!g.flags.includes('emp_antimagic')){
  add('cleric:divine-spark:radiant',['Божественная искра: сияние','Divine Spark: radiant'],'Magic','Channel Divinity; CON save for half; d8 + WIS');
  add('cleric:divine-spark:necrotic',['Божественная искра: некротическая','Divine Spark: necrotic'],'Magic','Channel Divinity; CON save for half; d8 + WIS');
 }
 if(!magicBlocked(g))for(const c of s.classes)for(const id of state.loadout[c.classId]??[]){const spell=SPELLS[id];if(!spell||spell.kind==='utility')continue;
  if(id==='fireball'&&!state.fireballTargets?.length)continue;
  if(id==='produce-flame'&&(!state.produceFlameExpiresMinute||state.produceFlameExpiresMinute<=g.minutes))continue;
  const casting=s.spellcasting.find(v=>v.classId===c.classId);if(!casting||spell.level>casting.maxSpellLevel&&spell.level>0)continue;
  if(spell.cost==='action'?!classMainActionAvailable(g,true):g.bonusUsed)continue;
  if(spell.kind==='heal'&&g.hero.hp>=g.hero.maxHp)continue;
  if(spell.level&&!slotPayment(g,c.classId,spell.level))continue;
  add(`spell:${c.classId}:${id}`,spell.name,spell.cost==='bonus'?'Bonus':'Magic',spell.level?`Slot ≥ ${spell.level}; ${casting.ability.toUpperCase()}`:`Cantrip; ${casting.ability.toUpperCase()}`);
 }
 return a;
}
/** Return false for another subsystem's action; reject a forged class action before mutation. */
export function queueClassCombatAction(game:Game,id:string,rng:RNG,host:ClassActionHost):boolean{
 if(!id.startsWith('class:'))return false;
 if(!isClassCombat(game)||!classCombatActions(game).some(a=>a.id===id))throw new RangeError(`Class action unavailable: ${id}`);
 const g=game,state=ensureClassCombat(g),s=sheet(g);const [,owner,feature,spellId]=id.split(':');
 state.smiteWindow=owner==='paladin'&&feature==='divine-smite'?state.smiteWindow:undefined;
 if(owner==='end-turn'){host.endTurn(g,rng);return true;}
 if(owner==='fighter'&&feature==='action-surge'){g.pilot!.sheet=spendClassResource(s,'action-surge');state.surgeActions++;state.actionSurgeRound=g.enemy!.round;return true;}
 if(owner==='barbarian'&&feature==='reckless-attack'){state.recklessRound=g.enemy!.round;return true;}
 if(owner==='barbarian'&&feature==='rage'){g.pilot!.sheet=activateClassFeature(s,'rage');state.rageExpiresRound=g.enemy!.round+2;state.rageMaxRound=g.enemy!.round+100;g.role.rageRounds=2;g.bonusUsed=true;return true;}
 if(owner==='druid'&&feature==='produce-flame'){state.produceFlameExpiresMinute=g.minutes+10;g.bonusUsed=true;return true;}
 if(owner==='sorcerer'&&feature==='innate-sorcery'){g.pilot!.sheet=activateClassFeature(s,'innate-sorcery');state.innateExpiresRound=g.enemy!.round+10;g.bonusUsed=true;return true;}
 if(owner==='fighter'&&feature==='second-wind'){g.pilot!.sheet=spendClassResource(s,'second-wind');host.heal(g,rollDie(rng,10)+level(g,'fighter'));g.bonusUsed=true;return true;}
 if(owner==='paladin'&&feature==='lay-on-hands'){const amount=Math.min(remaining(g,'lay-on-hands'),g.hero.maxHp-g.hero.hp);g.pilot!.sheet=spendClassResource(s,'lay-on-hands',amount);host.heal(g,amount);g.bonusUsed=true;return true;}
 if(owner==='ranger'&&feature==='hunters-mark'){if(remaining(g,'hunters-mark-free'))g.pilot!.sheet=spendClassResource(s,'hunters-mark-free');else {const pay=slotPayment(g,'ranger',1)!;g.pilot!.sheet=spendCharacterSlot(s,pay.level,pay.pool);}state.huntersMark={target:g.combatTarget,expiresMinute:g.minutes+60};g.bonusUsed=true;g.role.concentration=null;return true;}
 if(owner==='paladin'&&feature==='divine-smite'){const hit=state.smiteWindow!;let dice=2;if(remaining(g,'divine-smite-free'))g.pilot!.sheet=spendClassResource(s,'divine-smite-free');else {const pay=slotPayment(g,'paladin',1)!;g.pilot!.sheet=spendCharacterSlot(s,pay.level,pay.pool);dice+=pay.level-1;}host.damageEnemy(g,rollDice(rng,dice*(hit.critical?2:1),8),'radiant');g.bonusUsed=true;state.smiteWindow=undefined;endIfDone(g,rng,host);return true;}
 if(owner==='monk'&&(feature==='step-of-the-wind'||feature==='patient-defense')||owner==='rogue'&&['dash','disengage'].includes(feature)){if(feature==='patient-defense')g.pilot!.sheet=spendClassResource(s,'focus');g.bonusUsed=true;g.movementUsed=false;if(feature==='disengage'||feature==='patient-defense')g.flags.push('class-disengage:'+g.enemy!.round);if(feature==='patient-defense')g.flags.push('class-dodge:'+g.enemy!.round);return true;}
 if(owner==='rogue'&&feature==='hide'){g.bonusUsed=true;const face=rollDie(rng,20),bonus=modifier(s.abilities.dex)+(g.hero.skillProficiencies?.includes('stealth')?s.proficiencyBonus*(g.hero.expertiseSkills?.includes('stealth')?2:1):0)-2*g.hero.exhaustion;g.pending={kind:'class:rogue-hide',label:name(g,['Хитрое действие: засада','Cunning Action: Hide']),dc:15,bonus,face,rawFaces:[face],damage:0,criticalDamage:0,advantage:0,bonusAction:true};return true;}
 if(owner==='monk'&&(feature==='unarmed'||feature==='flurry-of-blows')){if(feature==='flurry-of-blows')g.pilot!.sheet=spendClassResource(s,'focus');g.bonusUsed=true;const attack=firstAttackFaces(g,rng),die=s.mechanics.martialArtsDie;g.pending={kind:'class:monk-unarmed',label:name(g,['Безоружный удар','Unarmed Strike']),dc:target(g).ac,bonus:s.proficiencyBonus+modifier(s.abilities.dex)-2*g.hero.exhaustion,face:attack.face,rawFaces:attack.rawFaces,damage:rollDice(rng,1,die)+modifier(s.abilities.dex),criticalDamage:rollDice(rng,1,die),advantage:attack.advantage,bonusAction:true,...(feature==='flurry-of-blows'?{secondAttack:{face:rollDie(rng,20),damage:rollDice(rng,1,die)+modifier(s.abilities.dex),criticalDamage:rollDice(rng,1,die)}}:{})};return true;}
 if(owner==='cleric'&&feature==='divine-spark'){
  const bonus=host.targetSaveBonus(g,'con');if(!Number.isSafeInteger(bonus))throw new RangeError('An actual monster CON save is required');
  const clericLevel=level(g,'cleric'),count=clericLevel>=18?4:clericLevel>=13?3:clericLevel>=7?2:1,face=rollDie(rng,20),damage=Math.max(0,rollDice(rng,count,8)+modifier(s.abilities.wis));
  g.pilot!.sheet=spendClassResource(s,'cleric-channel-divinity');spendAction(g,true);
  state.pending={classId:'cleric',spellId:'divine-spark',slotLevel:0,target:g.combatTarget,kind:'save',saveAbility:'con',half:true,damageType:spellId as 'radiant'|'necrotic'};
  g.pending={kind:'class:divine-spark',label:name(g,['Божественная искра','Divine Spark']),dc:s.spellcasting.find(c=>c.classId==='cleric')!.saveDC,bonus,face,rawFaces:[face],damage,criticalDamage:0,advantage:0};return true;
 }
 if(owner!=='spell')throw new RangeError('Unknown admitted class action');
 const classId=feature as ClassId,spell=SPELLS[spellId],casting=s.spellcasting.find(c=>c.classId===classId)!;
 if(spell.kind==='utility')throw new RangeError('Utility spell requires its specific world intent');
 const saveBonus=spell.kind==='save'?host.targetSaveBonus(g,spell.ability!):undefined;
 const areaSaves=spellId==='fireball'?state.fireballTargets!.map(id=>{const original=g.combatTarget;g.combatTarget=id;try{return {target:id,face:rollDie(rng,20),bonus:host.targetSaveBonus(g,'dex')};}finally{g.combatTarget=original;}}):undefined;
 if(saveBonus!==undefined&&!Number.isSafeInteger(saveBonus))throw new RangeError('An actual integer monster saving-throw bonus is required');
 const payment=spell.level?slotPayment(g,classId,spell.level):undefined;const slotLevel=payment?.level??0;
 if(payment)g.pilot!.sheet=spendCharacterSlot(s,payment.level,payment.pool);
 if(spell.cost==='bonus')g.bonusUsed=true;else spendAction(g,true);
 const scale=spell.level?spell.dice+(slotLevel-spell.level)*(spell.upcastDice??0):spell.dice*cantripScale(s.totalLevel);
 if(spell.kind==='heal'){host.heal(g,Math.max(0,rollDice(rng,scale,spell.die)+modifier(s.abilities[casting.ability])));if(spell.cost==='action')endIfDone(g,rng,host);return true;}
 if(spell.kind==='auto'){// All missiles strike simultaneously; one damage roll is shared by the darts.
  const damage=(rollDie(rng,4)+1)*scale;host.damageEnemy(g,damage,spell.type);endIfDone(g,rng,host);return true;}
 const advantage=spell.kind==='attack'&&classId==='sorcerer'&&s.active.innateSorcery;
 const rolled=spell.kind==='attack'?firstAttackFaces(g,rng,advantage):{face:rollDie(rng,20),rawFaces:[] as number[],advantage:0};
 const face=rolled.face,rawFaces=rolled.rawFaces.length?rolled.rawFaces:[rolled.face];
 const beams=spellId==='eldritch-blast'?cantripScale(s.totalLevel):1;
 const dice=spellId==='eldritch-blast'?1:scale;
 const spellDC=casting.saveDC+(classId==='sorcerer'&&s.active.innateSorcery?1:0);
 state.pending={classId,spellId,slotLevel,target:g.combatTarget,kind:spell.kind,saveAbility:spell.ability,half:spell.half,damageType:spell.type,...(areaSaves?{areaSaves}:{})};
 g.pending={kind:`class:${spellId}`,label:name(g,spell.name),dc:spell.kind==='save'?spellDC:target(g).ac,bonus:spell.kind==='save'?saveBonus!:casting.attackBonus-2*g.hero.exhaustion,face,rawFaces,damage:rollDice(rng,dice,spell.die),criticalDamage:spell.kind==='attack'?rollDice(rng,dice,spell.die):0,advantage:rolled.advantage};
 if(beams>=2)g.pending.secondAttack={face:rollDie(rng,20),damage:rollDice(rng,1,10),criticalDamage:rollDice(rng,1,10)};
 if(beams>2)state.pending.extraRolls=Array.from({length:beams-2},()=>({face:rollDie(rng,20),damage:rollDice(rng,1,10),criticalDamage:rollDice(rng,1,10)}));
 return true;
}
export function resolveClassCombatPending(game:Game,p:ClassPending,rng:RNG,host:ClassActionHost):boolean{
 if(!p.kind.startsWith('class:'))return false;if(!isClassCombat(game))throw new RangeError('Missing class character');const g=game,state=ensureClassCombat(g);
 if(p.kind==='class:rogue-hide'){if(p.face+p.bonus>=p.dc){g.hideSearchDC=p.face+p.bonus;if(!g.hero.conditions.includes('Invisible'))g.hero.conditions.push('Invisible');}return true;}
 if(p.kind==='class:monk-unarmed'){for(const attack of [p,...(p.secondAttack?[p.secondAttack]:[])]){const result=resolveAttack(attack.face,p.bonus,p.dc);if(result.hit)host.damageEnemy(g,Math.max(0,attack.damage+(result.critical?attack.criticalDamage:0)),'bludgeoning');}if(host.battleWon(g))host.victory(g);return true;}
 const effect=state.pending;if(!effect||p.kind!==`class:${effect.spellId}`)throw new RangeError('Class pending identity mismatch');state.pending=undefined;
 if(effect.target!==g.combatTarget)throw new RangeError('The committed class spell target changed');
 if(effect.areaSaves){const original=g.combatTarget;for(const savedTarget of effect.areaSaves){g.combatTarget=savedTarget.target;const saved=savedTarget.target===effect.target?p.face+p.bonus>=p.dc:savedTarget.face+savedTarget.bonus>=p.dc;host.damageEnemy(g,saved?Math.floor(p.damage/2):p.damage,effect.damageType);}g.combatTarget=original;}
 else if(effect.kind==='save'){const saved=p.face+p.bonus>=p.dc;if(!saved||effect.half)host.damageEnemy(g,saved?Math.floor(p.damage/2):p.damage,effect.damageType);if(!saved&&effect.spellId==='vicious-mockery')target(g).sapped=true;}
 else for(const attack of [p,...(p.secondAttack?[p.secondAttack]:[]),...(effect.extraRolls??[])]){const result=resolveAttack(attack.face,p.bonus,p.dc);if(result.hit){host.damageEnemy(g,attack.damage+(result.critical?attack.criticalDamage:0),effect.damageType);if(effect.spellId==='guiding-bolt')g.buffs.light=true;if(effect.spellId==='ray-of-frost')target(g).slowed=10;}}
 endIfDone(g,rng,host);return true;
}
/** Weapon-only effects are evaluated after a confirmed hit; no auto damage on a miss. */
export function classWeaponHitBonus(game:Game,rng:RNG,critical:boolean,ability?:Ability):number{
 if(!isClassCombat(game))return 0;const g=game,state=ensureClassCombat(g),s=sheet(g);let amount=0;
 if(s.active.rage&&(ability??classDefinition(s.classId).key)==='str')amount+=s.mechanics.rageDamage;
 if(state.huntersMark&&state.huntersMark.target===g.combatTarget&&g.minutes<state.huntersMark.expiresMinute)amount+=rollDice(rng,critical?2:1,6);
 return amount;
}
/** Call immediately after a melee weapon/unarmed hit, before finishing the Attack action. */
export function openClassSmiteWindow(game:Game,critical:boolean){if(isClassCombat(game)&&level(game,'paladin')>=2&&!game.bonusUsed&&!magicBlocked(game)&&(remaining(game,'divine-smite-free')||slotPayment(game,'paladin',1)))ensureClassCombat(game).smiteWindow={target:game.combatTarget,critical,round:game.enemy!.round};}

/** Rage extends on an attack roll against an enemy, including a miss, never on passive auto-damage. */
export function classWeaponAttackBegan(game:Game){if(isClassCombat(game)){const s=ensureClassCombat(game);if(sheet(game).active.rage){s.rageExpiresRound=Math.min(s.rageMaxRound??game.enemy!.round+100,game.enemy!.round+2);game.role.rageRounds=2;}}}

/** Source coverage remains separate from live implementation acceptance. */
export const CLASS_ACTION_SUPPORT_GAPS={
 bard:['ally-targeting:bardic-inspiration','spell:sleep','spell:dissonant-whispers'],
 cleric:['channel-divinity:ally-divine-spark','channel-divinity:turn-undead','spell:spirit-guardians'],
 druid:['wild-shape:beast-statblocks','spell:entangle','spell:moonbeam'],
 fighter:['feature:tactical-mind'],monk:['reaction:deflect-attacks-redirection','focus:heightened-focus-L10'],
 paladin:['subclass:sacred-weapon','spell:divine-smite-extra-die-vs-fiend-undead'],
 ranger:['spell:ensnaring-strike'],rogue:['feature:cunning-strike'],
 sorcerer:['metamagic:selections-and-intents'],warlock:['spell:hex','invocation:explicit-selection'],
 wizard:['reaction:shield','spell:hold-person','feature:arcane-recovery'],
 spatial:['spell:fireball-requires-explicit-sphere-targets'],
} as const;

/** Spell knowledge is a source check, not a role tag or a permission to resolve an arbitrary effect. */
export function classKnowsSpell(game:Game,classId:ClassId,spellId:string):boolean{
 if(!isClassCombat(game))return false;const s=sheet(game),casting=s.spellcasting.find(c=>c.classId===classId),definition=SPELLS[spellId];
 if(!casting||!definition||definition.level>casting.maxSpellLevel&&definition.level>0)return false;
 const selected=game.classCombat?.loadout[classId]??PILOT_CLASS_SPELL_CHOICES[classId]??[];
 return selected.includes(spellId);
}
export function classAttackAdvantages(game:Game,ability:Ability):{reckless:boolean;attacksAgainst:boolean}{
 if(!isClassCombat(game)||!game.enemy)return {reckless:false,attacksAgainst:false};
 const enabled=game.classCombat?.recklessRound===game.enemy.round;
 return {reckless:enabled&&ability==='str',attacksAgainst:enabled};
}
export function classTurnDefense(game:Game):{dodging:boolean;disengaging:boolean}{
 return isClassCombat(game)&&game.enemy?{dodging:game.flags.includes(`class-dodge:${game.enemy.round}`),disengaging:game.flags.includes(`class-disengage:${game.enemy.round}`)}:{dodging:false,disengaging:false};
}
export function loseClassConcentration(game:Game){if(isClassCombat(game)&&game.classCombat)game.classCombat.huntersMark=undefined;}
export function classHasConcentration(game:Game):boolean{return Boolean(isClassCombat(game)&&game.classCombat?.huntersMark&&game.classCombat.huntersMark.expiresMinute>game.minutes);}
export function classSneakAttackDamage(game:Game,rng:RNG,options:{critical:boolean;finesseOrRanged:boolean;advantage:boolean;disadvantage:boolean;allyWithin5Ft:boolean;allyIncapacitated?:boolean;turnId?:string}):number{
 if(!isClassCombat(game)||!game.enemy||!level(game,'rogue')||!options.finesseOrRanged)return 0;
 // Advantage and Disadvantage cancel. An adjacent active ally is an alternative to Advantage.
 const mode=options.advantage===options.disadvantage?0:options.advantage?1:-1;
 if(mode<0||mode!==1&&(!options.allyWithin5Ft||options.allyIncapacitated))return 0;
 const state=ensureClassCombat(game),turnId=options.turnId??`hero:${state.round}`;
 if(state.sneakAttackUsed?.combatId===state.combatId&&state.sneakAttackUsed.turnId===turnId)return 0;
 state.sneakAttackUsed={combatId:state.combatId,turnId};
 return rollDice(rng,sheet(game).mechanics.sneakAttackDice*(options.critical?2:1),6);
}
/** A Reaction reduces one attack's B/P/S damage; no Focus is spent unless redirecting it. */
export function classDeflectAttack(game:Game,amount:number,type:DamageType,rng:RNG):{damage:number;reduced:number}{
 if(!Number.isSafeInteger(amount)||amount<0)throw new RangeError('Attack damage must be nonnegative');
 if(!isClassCombat(game)||game.reactionUsed||level(game,'monk')<3||!conditionEffects(sheet(game).conditions,sheet(game).exhaustion).canAct||level(game,'monk')<13&&!['bludgeoning','piercing','slashing'].includes(type))return {damage:amount,reduced:0};
 const reduced=Math.min(amount,rollDie(rng,10)+modifier(sheet(game).abilities.dex)+level(game,'monk'));
 game.reactionUsed=true;return {damage:amount-reduced,reduced};
}
