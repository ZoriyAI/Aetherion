import {recognizeHitPointChoice} from './hit-point-intent.ts'
import {hydrateSoloGrid} from './solo-grid.ts'
import {characterArmorClass} from './character-equipment.ts';
import {rollAbilityScores,validateStandardArray} from '../packages/rules-engine/dice.ts'
import type {AbilityScores,DiceRoll} from '../packages/rules-engine/dice.ts'
import { randomInt } from 'node:crypto';
import { act, applyHeroModifiers, artifactStrike, legalActions, levelHitPointsRequired, view } from './game.ts';
import type { Game, RNG } from './game.ts';
import type { Action, View } from './contract.ts';
import { CLASS_CATALOG, ORIGIN_FEATS, ORIGIN_TOOL_IDS, originToolName, backgroundDefinition, chooseOriginOptions, addClassLevel, buildCharacter, chooseLevelHitPoints, chooseAbilityScoreImprovement, chooseSubclass, classDefinition, restCharacter } from './classes.ts';
import type { ClassCharacter, ClassId, FeatId } from './classes.ts';
import { ArtifactError, applyArtifactAuras, attuneArtifact, castChargedArtifact, createArtifactState, dawnAmulet, frostWand, rechargeArtifacts, unattuneArtifact, valorBanner } from './artifacts.ts';
import type { ArtifactState } from './artifacts.ts';
import { conditionEffects, modifier, soloWard, savingThrowBonus } from '../packages/rules-engine/index.ts';
import type { Skill } from '../packages/rules-engine/index.ts';
import { SKILLS } from './systems.ts';

export type CharacterState = ClassCharacter;
export type PilotState = {originRules?:'phb2024';generationRolls?:DiceRoll[]; skillSelections?:Partial<Record<ClassId,Skill[]>>; inheritedSkills?:Skill[]; expertiseSelections?:{classId:ClassId;skill:Skill}[]; sheet: CharacterState; gear: ArtifactState; nextClassId: ClassId; combatSerial: number };
type PilotGame = Game & { pilot?: PilotState };
const secure: RNG = (min,max) => randomInt(min,max+1);
const local = (g:Game,ru:string,en:string) => g.config.locale==='ru-RU'?ru:en;
const antiMagic = (g:Game) => g.flags.includes('emp_antimagic')||g.flags.includes('antimagic');
const active = (gear:ArtifactState,id:string) => gear.attunedIds.includes(id)&&!gear.items.find(i=>i.id===id)?.destroyed;
const rogueSkills:Skill[]=['acrobatics','athletics','deception','insight','intimidation','investigation','perception','persuasion','sleightOfHand','stealth'];
const scholarSkills:Skill[]=['arcana','history','investigation','medicine','nature','religion'];
const classSkills:Record<ClassId,{count:number;choices:Skill[]}>= {
 barbarian:{count:2,choices:['animalHandling','athletics','intimidation','nature','perception','survival']},
 bard:{count:3,choices:SKILLS.map(s=>s.id.replace(/_([a-z])/g,(_all,c:string)=>c.toUpperCase()) as Skill)},
 cleric:{count:2,choices:['history','insight','medicine','persuasion','religion']},
 druid:{count:2,choices:['arcana','animalHandling','insight','medicine','nature','perception','religion','survival']},
 fighter:{count:2,choices:['acrobatics','animalHandling','athletics','history','insight','intimidation','persuasion','perception','survival']},
 monk:{count:2,choices:['acrobatics','athletics','history','insight','religion','stealth']},
 paladin:{count:2,choices:['athletics','insight','intimidation','medicine','persuasion','religion']},
 ranger:{count:3,choices:['animalHandling','athletics','insight','investigation','nature','perception','stealth','survival']},
 rogue:{count:4,choices:rogueSkills},
 sorcerer:{count:2,choices:['arcana','deception','insight','intimidation','persuasion','religion']},
 warlock:{count:2,choices:['arcana','deception','history','intimidation','investigation','nature','religion']},
 wizard:{count:2,choices:['arcana','history','insight','investigation','medicine','nature','religion']}
};
const skillName=(g:Game,id:Skill)=>{const entry=SKILLS.find(s=>s.id===id.replace(/[A-Z]/g,l=>'_'+l.toLowerCase()))!;return local(g,entry.name.ru,entry.name.en);};
/** PHB 2024 grants Expertise by class level, never by archetype or total level. */
export function expertiseAllowance(sheet:CharacterState,classId:ClassId):number {
 const level=sheet.classes.find(c=>c.classId===classId)?.level??0;
 if(classId==='rogue')return (level>=1?2:0)+(level>=6?2:0);
 if(classId==='bard')return (level>=2?2:0)+(level>=9?2:0);
 if(classId==='ranger')return (level>=2?1:0)+(level>=9?2:0);
 return classId==='wizard'&&level>=2?1:0;
}
function syncSkills(g:PilotGame){
 const p=g.pilot!;
 if(!p.skillSelections){
  // Legacy archetype training is retained, including skills outside its class list.
  const learned=g.hero.skillProficiencies??view(g).rules!.skills as Skill[];
  const rule=classSkills[p.sheet.classId],selected=learned.filter(skill=>rule.choices.includes(skill as Skill)).slice(0,rule.count) as Skill[];
  p.skillSelections={[p.sheet.classId]:selected};p.inheritedSkills=learned.filter(skill=>!selected.includes(skill as Skill)) as Skill[];
 }
 g.hero.skillProficiencies=[...new Set([...(p.originRules==='phb2024'?p.sheet.skillProficiencies??backgroundDefinition(p.sheet.origin.backgroundId).skills:[]),...(p.inheritedSkills??[]),...Object.values(p.skillSelections).flat()])];
 p.expertiseSelections??=[];
 g.hero.expertiseSkills=p.expertiseSelections.map(choice=>choice.skill);
 g.hero.jackOfAllTrades=p.sheet.classes.some(c=>c.classId==='bard'&&c.level>=2);
}

/** Optional pilot state stays inside the normal serializable game snapshot. */
export function initPilot(source:Game):Game {
 if(!source.config.classId)return source;
 if((source as PilotGame).pilot){const g=structuredClone(source) as PilotGame;if(g.config.strictDnd2024)g.hero.ac=characterArmorClass(g.pilot!.sheet);syncSkills(g);return g.pilot!.sheet.totalLevel<g.hero.level?sync(g):g;}
 const g=structuredClone(source) as PilotGame;
 let scores=g.config.baseScores
 const priority=Object.entries(classDefinition(g.config.classId!).defaultStats).sort((a,b)=>b[1]-a[1]).map(([key])=>key)
 const rolled=g.config.abilityMode==='roll'?rollAbilityScores():undefined
 if(rolled){
  const sorted=[...rolled.scores].sort((a,b)=>b-a)
  scores=Object.fromEntries(priority.map((key,i)=>[key,sorted[i]])) as AbilityScores
 }else if(!scores) scores=validateStandardArray(classDefinition(g.config.classId!).defaultStats)
 const sheet=buildCharacter({classId:g.config.classId!,abilities:scores,level:g.hero.level,origin:{speciesId:g.config.speciesId,backgroundId:g.config.backgroundId,...(g.config.originBonuses?{bonuses:g.config.originBonuses}:{})}});
 g.pilot={sheet,...(g.config.worldRoster?{originRules:'phb2024' as const}:{}),skillSelections:{},inheritedSkills:[],expertiseSelections:[],...(rolled?{generationRolls:rolled.rolls}:{}),gear:createArtifactState(),nextClassId:sheet.classId,combatSerial:g.enemy?1:0};
 const full=g.hero.hp===g.hero.maxHp;
 const next=sync(g);
 if(full)next.hero.hp=next.hero.maxHp;
 if(!next.config.strictDnd2024)next.tempHP=soloWard(next.hero.level,classDefinition(sheet.classId).hitDie).tempHP;
 return next;
}

const suppressed=(g:Game,id:string)=>(g.campaignArtifacts?.suppressed?.[id]??0)>g.minutes;
export function syncArtifactProperties<T extends PilotGame>(source:T):T {
 if(!source.pilot||!source.campaignArtifacts?.suppressed)return source;
 const p=source.pilot;
 const aura=readAuras(source,p);
 p.gear=aura.state;
 const prior=source.modifiers['pilot-artifacts'];
 if(prior){prior.acBonus=aura.acBonus;prior.saveBonus=aura.saveBonus;}
 source.tempHP=Math.max(source.tempHP,aura.tempHp);
 return source;
}
function readAuras(source:PilotGame,p:PilotState){
 const suppressedIds=new Set(p.gear.items.filter(item=>suppressed(source,item.id)).map(item=>item.id));
 return applyArtifactAuras(p.gear,{level:p.sheet.totalLevel,proficiency:p.sheet.proficiencyBonus,distanceFt:0,
  combatId:`combat-${p.combatSerial}`,turnId:`round-${source.enemy?.round??0}`,antiMagic:antiMagic(source),suppressedIds},source.tempHP);
}
function sync(source:PilotGame):PilotGame {
 const p=source.pilot!;
 const leveled=p.sheet.totalLevel<source.hero.level,oldCapacity=source.hero.maxHp,oldHP=source.hero.hp;
 while(p.sheet.totalLevel<source.hero.level)p.sheet=addClassLevel(p.sheet,p.nextClassId,undefined,source.config.strictDnd2024?'pending':'fixed');
 p.sheet.conditions=[...source.hero.conditions] as CharacterState['conditions'];p.sheet.exhaustion=source.hero.exhaustion;
 source.hero.stats={...p.sheet.abilities};
 if(source.config.strictDnd2024)source.hero.ac=characterArmorClass(p.sheet);
 syncSkills(source);
 if(source.inventory.lens&&!p.gear.items.some(i=>i.id==='pilot-frost')){
  const staff={...frostWand('pilot-staff'),templateId:'staff-dawn',name:'Staff of Dawn',recharge:{triggers:['dawn','reactor'] as ('dawn'|'reactor')[],dice:1,sides:6,bonus:1},spell:{...frostWand('staff-template').spell!,id:'dawn-ray',damageType:'radiant',slowFt:0}};
  p.gear.items.push(frostWand('pilot-frost'),dawnAmulet('pilot-amulet'),staff,valorBanner('pilot-banner'));
 }
 const aura=readAuras(source,p);
 p.gear=aura.state;
 // Replace the chassis contribution rather than stacking it over legacy capacity.
 const hpBase=source.hero.maxHp-Object.values(source.modifiers??{}).reduce((sum,m)=>sum+(m.hpBonus??0),0);
 const equipped=p.gear.items.filter(i=>!i.destroyed&&!i.consumed&&(!i.requiresAttunement||active(p.gear,i.id)));
 const g=applyHeroModifiers(source,{sourceId:'pilot-chassis',hpBonus:p.sheet.maxHp-hpBase,hitDie:classDefinition(p.sheet.classId).hitDie,extraAttacks:Math.max(0,p.sheet.mechanics.attacksPerAction-1)}) as PilotGame;
 const next=applyHeroModifiers(g,{sourceId:'pilot-artifacts',acBonus:aura.acBonus,saveBonus:aura.saveBonus,uncommonCount:equipped.filter(i=>i.rarity==='uncommon').length,rareCount:equipped.filter(i=>i.rarity==='rare').length,wandItems:equipped.filter(i=>!!i.spell).length,auraItems:equipped.filter(i=>!!i.aura).length}) as PilotGame;
 if(leveled&&oldHP>0)next.hero.hp=Math.min(next.hero.maxHp,Math.max(0,oldHP+next.hero.maxHp-oldCapacity));
 next.tempHP=Math.max(next.tempHP,aura.tempHp);
 return next;
}

function canPlan(sheet:CharacterState,id:ClassId):boolean {
 if(sheet.totalLevel>=20)return false;
 try{addClassLevel(sheet,id);return true;}catch(error){if(error instanceof RangeError)return false;throw error;}
}
function newActions(g:PilotGame):Action[] {
 const p=g.pilot;if(!p)return [];
 const a:Action[]=[];
 const add=(id:string,ru:string,en:string,detailRu:string,detailEn:string,kind:Action['kind']='item')=>a.push({id,label:local(g,ru,en),detail:local(g,detailRu,detailEn),kind});
 if(levelHitPointsRequired(g)){
  for(const choice of p.sheet.hitPointChoices??[])if(choice.method==='pending'){
   const c=classDefinition(choice.classId),con=modifier(p.sheet.abilities.con),fixed=Math.max(1,c.hitDie/2+1+con),identity=`${choice.classId}:${choice.level}`;
   add(`pilot:hp:${identity}:roll`,`Хиты · ${c.name.ru} ${choice.level}: бросить d${c.hitDie}`,`Hit Points · ${c.name.en} ${choice.level}: roll d${c.hitDie}`,`Бросить кость хитов один раз + модификатор Телосложения (${con>=0?'+':''}${con}); минимум 1 хит. Выбор окончательный.`,`Roll the Hit Point Die once + Constitution modifier (${con>=0?'+':''}${con}); minimum 1 HP. This choice is final.`,'skill');
   add(`pilot:hp:${identity}:fixed`,`Хиты · ${c.name.ru} ${choice.level}: фиксированно +${fixed}`,`Hit Points · ${c.name.en} ${choice.level}: fixed +${fixed}`,`Взять ${c.hitDie/2+1} + модификатор Телосложения; минимум 1 хит. Без броска.`,`Take ${c.hitDie/2+1} + Constitution modifier; minimum 1 HP. No roll.`,'skill');
  }
  return a;
 }
 if(g.pending||g.deflectWindow||g.shieldWindow||g.classCombat?.pending||g.classCombat?.fireballAim||g.classCombat?.smiteWindow||g.smiteAttackContinuation||g.society?.shop||g.hero.hp<=0||g.phase==='epilogue')return [];
 if(!g.enemy){
  const learned=g.hero.skillProficiencies??view(g).rules!.skills as Skill[];
  if(p.originRules==='phb2024'){
   const origin=p.sheet.origin;
   if(['human','elf'].includes(origin.speciesId)&&!origin.speciesSkill)for(const skill of classSkills.bard.choices)if(!learned.includes(skill)&&(origin.speciesId==='human'||['insight','perception','survival'].includes(skill)))add(`pilot:origin-skill:species:${skill}`,`Навык происхождения: ${skillName(g,skill)}`,`Origin skill: ${skillName(g,skill)}`,'Выбрать владение, которое даёт вид.','Choose the proficiency granted by your species.','skill');
   if(origin.speciesId==='human'&&!origin.humanFeatId)for(const feat of ORIGIN_FEATS)if(feat.id!==origin.featId||['skilled','magic-initiate'].includes(feat.id))add(`pilot:origin-feat:${feat.id}`,`Черта происхождения: ${feat.name.ru}`,`Origin feat: ${feat.name.en}`,feat.description.ru,feat.description.en,'skill');
   const remaining=p.sheet.feats.filter(id=>id==='skilled').length*3-(origin.skilledSkills?.length??0)-(origin.skilledTools?.length??0);
   if(remaining>0){
    for(const skill of classSkills.bard.choices)if(!learned.includes(skill))add(`pilot:origin-skill:skilled:${skill}`,`Умелый: ${skillName(g,skill)}`,`Skilled: ${skillName(g,skill)}`,`Выбрать навык или инструмент · осталось ${remaining}.`,`Choose a skill or tool · ${remaining} remaining.`,'skill');
    for(const tool of ORIGIN_TOOL_IDS)if(!p.sheet.toolProficiencies.includes(tool))add(`pilot:origin-tool:skilled:${tool}`,`Умелый: ${originToolName(tool,'ru-RU')}`,`Skilled: ${originToolName(tool,'en-US')}`,`Выбрать владение инструментом · осталось ${remaining}.`,`Choose a tool proficiency · ${remaining} remaining.`,'skill');
   }
  }
  const selected=p.expertiseSelections??[];
  for(const c of p.sheet.classes){
   const rule=classSkills[c.classId],count=c.classId===p.sheet.classId?rule.count:['bard','ranger','rogue'].includes(c.classId)?1:0;
   const unchosen=count-(p.skillSelections?.[c.classId]?.length??0);
   if(unchosen>0)for(const skill of rule.choices)if(!learned.includes(skill))add(`pilot:proficiency:${c.classId}:${skill}`,`Владение: ${skillName(g,skill)}`,`Proficiency: ${skillName(g,skill)}`,`Выбрать классовый навык · осталось ${unchosen}.`,`Choose a class skill · ${unchosen} remaining.`,'skill');
   const remaining=expertiseAllowance(p.sheet,c.classId)-selected.filter(choice=>choice.classId===c.classId).length;
   if(remaining<=0)continue;
   for(const skill of learned as Skill[])if(!selected.some(choice=>choice.skill===skill)&&(c.classId!=='wizard'||scholarSkills.includes(skill)))add(`pilot:expertise:${c.classId}:${skill}`,`Компетентность: ${skillName(g,skill)}`,`Expertise: ${skillName(g,skill)}`,`Выбрать навык · осталось ${remaining}. Удвоенный бонус мастерства.`,`Choose a skill · ${remaining} remaining. Double proficiency bonus.`,'skill');
  }
  for(const id of p.sheet.pendingSubclass)for(const sub of classDefinition(id).subclasses)add(`pilot:subclass:${id}:${sub.id}`,`Подкласс: ${sub.name.ru}`,`Subclass: ${sub.name.en}`,'Выбор подкласса для достигшего 3-го уровня класса.','Choose a subclass for a class that reached level three.','skill');
  for(const feat of p.sheet.pendingFeats)if(feat.kind==='ability-score-improvement')for(const ability of Object.keys(p.sheet.abilities) as (keyof CharacterState['abilities'])[])if(p.sheet.abilities[ability]<=18)add(`pilot:asi:${feat.classId}:${feat.level}:${ability}`,`Характеристика ${ability.toUpperCase()} +2`,`Ability ${ability.toUpperCase()} +2`,'Выбрать улучшение характеристики для полученного уровня.','Choose an ability score improvement for an earned level.','skill');
  for(const c of CLASS_CATALOG)if(canPlan(p.sheet,c.id)&&p.nextClassId!==c.id)add(`pilot:plan:${c.id}`,`Следующий уровень: ${c.name.ru}`,`Next level: ${c.name.en}`,'Только план: применяется при следующем заслуженном повышении уровня.','Planning only: applied at the next earned level increase.','skill');
  for(const item of p.gear.items){
   if(item.destroyed||item.consumed||!item.requiresAttunement)continue;
   if(active(p.gear,item.id)){if(!item.curse?.bound)add(`pilot:unattune:${item.id}`,`Снять настройку: ${itemName(g,item.id)}`,`Unattune: ${itemName(g,item.id)}`,'Освободить место настройки; предмет сохраняется.','Free an attunement slot; preserve the item.');}
   else if(legalActions(g).some(a=>a.id==='short-rest')){
    try{attuneArtifact(p.gear,item.id,{shortRestCompleted:true,level:p.sheet.totalLevel});}catch(error){if(error instanceof ArtifactError)continue;throw error;}
    add(`pilot:attune:${item.id}`,`Настроиться: ${itemName(g,item.id)}`,`Attune: ${itemName(g,item.id)}`,'Занимает настоящий короткий отдых: 1 час и кость хитов; мир продолжает жить.','Completes an actual short rest: one hour and one Hit Die; the world advances.','rest');
   }
  }
 }else if(g.phase==='combat'&&!antiMagic(g)&&conditionEffects(p.sheet.conditions,p.sheet.exhaustion).canAct){
  for(const item of p.gear.items)if(item.spell&&active(p.gear,item.id)&&!suppressed(g,item.id))for(let cost=1;cost<=Math.min(item.spell.maxChargesPerCast,item.charges??0);cost++)add(`pilot:cast:${item.id}:${cost}`,`${itemName(g,item.id)} · ${cost} зар.`,`${itemName(g,item.id)} · ${cost} charge${cost>1?'s':''}`,`Магическое действие: ${item.spell.damageDice+cost-1}d${item.spell.dieSides}, ${item.spell.damageType}; затем ход противника. Последний заряд рискует разрушить предмет.`,`Magic action: ${item.spell.damageDice+cost-1}d${item.spell.dieSides} ${item.spell.damageType}; then the enemy turn. The last charge risks destroying the item.`,'skill');
 }
 return a;
}
function itemName(g:Game,id:string):string {
 const names:Record<string,[string,string]>={'pilot-frost':['Жезл ледяных стрел','Wand of Frost Bolts'],'pilot-staff':['Посох рассвета','Staff of Dawn'],'pilot-amulet':['Амулет рассвета','Amulet of Dawn'],'pilot-banner':['Знамя доблести','Banner of Valor']};
 const pair=names[id];return pair?local(g,...pair):id;
}

/** The optional RNG supports reproducible actual domain transitions in tests. */
export function advancePilot(before:Game,action:string,text?:string,rng:RNG=secure):Game {
 const source=initPilot(before) as PilotGame;
 if(!source.pilot)return act(source,action,text,rng);
 if(action==='say'){
  const offered=newActions(source),words=(text??'').trim();
  const hp=recognizeHitPointChoice(offered,words,source.pilot.sheet.abilities.con);
  const exact=offered.filter(a=>a.id===words);
  if(hp)action=hp.id;else if(!levelHitPointsRequired(source)&&exact.length===1)action=exact[0].id;
 }
 if(levelHitPointsRequired(source)&&!action.startsWith('pilot:hp:'))throw new Error('Choose level-up Hit Points before continuing');
 let g:PilotGame;
 if(action.startsWith('pilot:')){
  if(!newActions(source).some(a=>a.id===action))throw new Error(`Action unavailable: ${action}`);
  const [,kind,id,value]=action.split(':');
  g=structuredClone(source);if(kind!=='attune'&&kind!=='cast')g.version++;
  if(kind==='hp'){
   const method=action.split(':')[4] as 'roll'|'fixed',sheet=g.pilot!.sheet,classId=id as ClassId,level=Number(value),die=classDefinition(classId).hitDie;
   const face=method==='roll'?rng(1,die):undefined;
   const next=chooseLevelHitPoints(sheet,classId,level,method,face),gain=next.maxHp-sheet.maxHp;
   g.pilot!.sheet=next;
   if(g.hero.hp>0)g.hero.hp+=gain;
   const c=classDefinition(classId),con=modifier(sheet.abilities.con),rolled=method==='roll';
   g.lastRoll=rolled?{purpose:'hit-points',dicePurposes:['hit-points'],hitDie:die,label:local(g,`${g.config.heroName} · Кость хитов`,`${g.config.heroName} · Hit Point Die`),face:face!,rawFaces:[face!],bonus:con,dc:0,total:gain,success:true,dice:[{sides:die,value:face!}]}:undefined;
   g.gm=local(g,`${g.config.heroName}: ${c.name.ru}, уровень ${level}. ${rolled?`Кость хитов d${die}: ${face}`:`Фиксированные хиты: ${die/2+1}`} + Телосложение (${con>=0?'+':''}${con}); максимум хитов +${gain}.`,`${g.config.heroName}: ${c.name.en}, level ${level}. ${rolled?`Hit Point Die d${die}: ${face}`:`Fixed Hit Points: ${die/2+1}`} + Constitution (${con>=0?'+':''}${con}); Hit Point maximum +${gain}.`);
   g.chronicle.push(g.gm);
  }
  else if(kind==='origin-feat')g.pilot!.sheet=chooseOriginOptions(g.pilot!.sheet,{humanFeatId:id as FeatId});
  else if(kind==='origin-skill')g.pilot!.sheet=chooseOriginOptions(g.pilot!.sheet,id==='species'?{speciesSkill:value as Skill}:{skilledSkills:[...(g.pilot!.sheet.origin.skilledSkills??[]),value as Skill]});
  else if(kind==='origin-tool')g.pilot!.sheet=chooseOriginOptions(g.pilot!.sheet,{skilledTools:[...(g.pilot!.sheet.origin.skilledTools??[]),value]});
  else if(kind==='expertise')g.pilot!.expertiseSelections!.push({classId:id as ClassId,skill:value as Skill});
  else if(kind==='proficiency')(g.pilot!.skillSelections![id as ClassId]??=[]).push(value as Skill);
  else if(kind==='subclass')g.pilot!.sheet=chooseSubclass(g.pilot!.sheet,id as ClassId,value);
  else if(kind==='asi')g.pilot!.sheet=chooseAbilityScoreImprovement(g.pilot!.sheet,id as ClassId,Number(value),{[action.split(':')[4]]:2});
  else if(kind==='plan')g.pilot!.nextClassId=id as ClassId;
  else if(kind==='unattune')g.pilot!.gear=unattuneArtifact(g.pilot!.gear,id);
  else if(kind==='attune'){
   g=act(source,'short-rest',undefined,rng) as PilotGame;
   g.pilot!.sheet=restCharacter(g.pilot!.sheet,'short');
   g.pilot!.gear=attuneArtifact(g.pilot!.gear,id,{shortRestCompleted:g.minutes-source.minutes>=60,level:g.pilot!.sheet.totalLevel});
  }else if(kind==='cast'){
   const sheet=g.pilot!.sheet;const caster=sheet.spellcasting[0];
   const cast=castChargedArtifact(g.pilot!.gear,id,Number(value),{level:sheet.totalLevel,proficiency:sheet.proficiencyBonus,spellAbilityModifier:caster?modifier(sheet.abilities[caster.ability]):0,antiMagic:antiMagic(g)},rng);
   g.pilot!.gear=cast.state;g=artifactStrike(g,{damage:cast.damage,type:cast.damageType},rng) as PilotGame;
  }
 }else g=act(source,action,text,rng) as PilotGame;
 if(action==='restart')return initPilot(g);
 const p=g.pilot!;
 if(!g.config.strictDnd2024&&(action==='short-rest'||action==='long-rest'))p.sheet=restCharacter(p.sheet,action==='short-rest'?'short':'long');
 if(!g.config.strictDnd2024&&action==='long-rest'&&p.originRules==='phb2024'&&p.sheet.origin.speciesId==='human')g.hero.inspiration=true;
 if(!source.enemy&&g.enemy)p.combatSerial++;
 if(g.enemy)hydrateSoloGrid(g);
 const dawnBefore=Math.floor(source.minutes/1440),dawnAfter=Math.floor(g.minutes/1440);
 if(dawnAfter>dawnBefore)p.gear=rechargeArtifacts(p.gear,{trigger:'dawn',ordinal:dawnAfter},rng);
 if(source.node==='observatory'&&!source.flags.includes('aligned')&&g.flags.includes('aligned'))p.gear=rechargeArtifacts(p.gear,{trigger:'reactor',ordinal:g.version},rng);
 return sync(g);
}

function levelDecision(g:PilotGame) {
 const sheet=g.pilot?.sheet, choice=sheet?.hitPointChoices?.find(x=>x.method==='pending')
 if(!sheet||!choice||!levelHitPointsRequired(g))return undefined
 const die=classDefinition(choice.classId).hitDie,con=modifier(sheet.abilities.con)
 return {classId:choice.classId,level:choice.level,die,con,fixed:Math.max(1,die/2+1+con),
  min:Math.max(1,1+con),max:Math.max(1,die+con),previousMax:g.hero.maxHp}
}
export function pilotView(game:Game):View & {levelDecision?:ReturnType<typeof levelDecision>;sheet?:CharacterState;gear?:ArtifactState;generationRolls?:DiceRoll[]} {
 const prior=game as PilotGame;
 const g=prior.pilot&&prior.pilot.sheet.totalLevel<game.hero.level?initPilot(game) as PilotGame:prior;const result=view(g);if(!g.pilot)return result;
 if(result.rules){
  const sheet=g.pilot.sheet;
  result.rules.proficiency=sheet.proficiencyBonus;
  result.rules.saves=[...sheet.savingThrows];
  result.rules.skills=[...g.hero.skillProficiencies??result.rules.skills];
  result.rules.expertiseSkills=[...g.hero.expertiseSkills??[]];
  const auraBonus=Object.values(g.modifiers??{}).reduce((sum,m)=>sum+(m.saveBonus??0),0);
  result.rules.saveBonuses=Object.fromEntries(Object.entries(sheet.abilities).map(([key,score])=>[key,savingThrowBonus(score,sheet.totalLevel,sheet.savingThrows.includes(key as keyof AbilityScores),g.hero.exhaustion)+auraBonus+sheet.mechanics.auraProtectionBonus]));
 }
 const additions=newActions(g);
 if(levelHitPointsRequired(g)){
  result.actions=additions;
  result.objective=local(g,'Завершите повышение уровня: выберите хиты для каждого полученного уровня.','Finish leveling up: choose Hit Points for each earned level.');
  if(result.rules)result.rules.actionAvailable=false;
 }else result.actions.push(...additions);
 for(const item of g.pilot.gear.items){const action=additions.find(a=>a.id===`pilot:attune:${item.id}`||a.id===`pilot:unattune:${item.id}`||a.id.startsWith(`pilot:cast:${item.id}:`));result.inventory.push({id:item.id,name:itemName(g,item.id),detail:[item.rarity,item.destroyed?local(g,'Разрушен','Destroyed'):item.consumed?local(g,'Израсходован','Consumed'):local(g,'Сохранён','Preserved'),...(item.charges===undefined?[]:[`${item.charges}/${item.maxCharges} ${local(g,'зарядов','charges')}`])].join(' · '),equipped:active(g.pilot.gear,item.id),...(action?{actionId:action.id}:{})});}
 return {...result,levelDecision:levelDecision(g),...(g.pilot.generationRolls?{generationRolls:structuredClone(g.pilot.generationRolls)}:{}),sheet:structuredClone(g.pilot.sheet),gear:structuredClone(g.pilot.gear)};
}

/** Read-only action seam for runners; does not build or project the full public view. */
export function pilotActions(game:Game):Action[]{const prior=game as PilotGame;return newActions(prior.pilot&&prior.pilot.sheet.totalLevel<game.hero.level?initPilot(game) as PilotGame:prior);}
