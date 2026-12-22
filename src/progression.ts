import {rollAbilityScores,validateStandardArray} from '../packages/rules-engine/dice.ts'
import type {AbilityScores,DiceRoll} from '../packages/rules-engine/dice.ts'
import { randomInt } from 'node:crypto';
import { act, applyHeroModifiers, artifactStrike, legalActions, view } from './game.ts';
import type { Game, RNG } from './game.ts';
import type { Action, View } from './contract.ts';
import { CLASS_CATALOG, addClassLevel, buildCharacter, chooseAbilityScoreImprovement, chooseSubclass, classDefinition, restCharacter } from './classes.ts';
import type { ClassCharacter, ClassId } from './classes.ts';
import { ArtifactError, applyArtifactAuras, attuneArtifact, castChargedArtifact, createArtifactState, dawnAmulet, frostWand, rechargeArtifacts, unattuneArtifact, valorBanner } from './artifacts.ts';
import type { ArtifactState } from './artifacts.ts';
import { conditionEffects, modifier, soloWard } from '../packages/rules-engine/index.ts';

export type CharacterState = ClassCharacter;
export type PilotState = {generationRolls?:DiceRoll[]; sheet: CharacterState; gear: ArtifactState; nextClassId: ClassId; combatSerial: number };
type PilotGame = Game & { pilot?: PilotState };
const secure: RNG = (min,max) => randomInt(min,max+1);
const local = (g:Game,ru:string,en:string) => g.config.locale==='ru-RU'?ru:en;
const antiMagic = (g:Game) => g.flags.includes('emp_antimagic')||g.flags.includes('antimagic');
const active = (gear:ArtifactState,id:string) => gear.attunedIds.includes(id)&&!gear.items.find(i=>i.id===id)?.destroyed;

/** Optional pilot state stays inside the normal serializable game snapshot. */
export function initPilot(source:Game):Game {
 if(!source.config.classId||(source as PilotGame).pilot)return source;
 const g=structuredClone(source) as PilotGame;
 let scores=g.config.baseScores
 const priority=Object.entries(classDefinition(g.config.classId!).defaultStats).sort((a,b)=>b[1]-a[1]).map(([key])=>key)
 const rolled=g.config.abilityMode==='roll'?rollAbilityScores():undefined
 if(rolled){
  const sorted=[...rolled.scores].sort((a,b)=>b-a)
  scores=Object.fromEntries(priority.map((key,i)=>[key,sorted[i]])) as AbilityScores
 }else if(!scores) scores=validateStandardArray(classDefinition(g.config.classId!).defaultStats)
 const sheet=buildCharacter({classId:g.config.classId!,abilities:scores,level:g.hero.level,origin:{speciesId:g.config.speciesId,backgroundId:g.config.backgroundId}});
 g.pilot={sheet,...(rolled?{generationRolls:rolled.rolls}:{}),gear:createArtifactState(),nextClassId:sheet.classId,combatSerial:g.enemy?1:0};
 const full=g.hero.hp===g.hero.maxHp;
 const next=sync(g);
 if(full)next.hero.hp=next.hero.maxHp;
 next.tempHP=soloWard(next.hero.level,classDefinition(sheet.classId).hitDie).tempHP;
 return next;
}

function sync(source:PilotGame):PilotGame {
 const p=source.pilot!;
 const leveled=p.sheet.totalLevel<source.hero.level,oldCapacity=source.hero.maxHp,oldHP=source.hero.hp;
 while(p.sheet.totalLevel<source.hero.level)p.sheet=addClassLevel(p.sheet,p.nextClassId);
 p.sheet.conditions=[...source.hero.conditions] as CharacterState['conditions'];p.sheet.exhaustion=source.hero.exhaustion;
 source.hero.stats={...p.sheet.abilities};
 if(source.inventory.lens&&!p.gear.items.some(i=>i.id==='pilot-frost')){
  const staff={...frostWand('pilot-staff'),templateId:'staff-dawn',name:'Staff of Dawn',recharge:{triggers:['dawn','reactor'] as ('dawn'|'reactor')[],dice:1,sides:6,bonus:1},spell:{...frostWand('staff-template').spell!,id:'dawn-ray',damageType:'radiant',slowFt:0}};
  p.gear.items.push(frostWand('pilot-frost'),dawnAmulet('pilot-amulet'),staff,valorBanner('pilot-banner'));
 }
 const aura=applyArtifactAuras(p.gear,{level:p.sheet.totalLevel,proficiency:p.sheet.proficiencyBonus,distanceFt:0,combatId:`combat-${p.combatSerial}`,turnId:`round-${source.enemy?.round??0}`,antiMagic:antiMagic(source)},source.tempHP);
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
 const p=g.pilot;if(!p||g.pending||g.society?.shop||g.hero.hp<=0||g.phase==='epilogue')return [];
 const a:Action[]=[];
 const add=(id:string,ru:string,en:string,detailRu:string,detailEn:string,kind:Action['kind']='item')=>a.push({id,label:local(g,ru,en),detail:local(g,detailRu,detailEn),kind});
 if(!g.enemy){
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
  for(const item of p.gear.items)if(item.spell&&active(p.gear,item.id))for(let cost=1;cost<=Math.min(item.spell.maxChargesPerCast,item.charges??0);cost++)add(`pilot:cast:${item.id}:${cost}`,`${itemName(g,item.id)} · ${cost} зар.`,`${itemName(g,item.id)} · ${cost} charge${cost>1?'s':''}`,`Магическое действие: ${item.spell.damageDice+cost-1}d${item.spell.dieSides}, ${item.spell.damageType}; затем ход противника. Последний заряд рискует разрушить предмет.`,`Magic action: ${item.spell.damageDice+cost-1}d${item.spell.dieSides} ${item.spell.damageType}; then the enemy turn. The last charge risks destroying the item.`,'skill');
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
  const words=(text??'').trim().toLocaleLowerCase();const match=newActions(source).find(a=>a.id===words||a.label.toLocaleLowerCase()===words);if(match)action=match.id;
 }
 let g:PilotGame;
 if(action.startsWith('pilot:')){
  if(!newActions(source).some(a=>a.id===action))throw new Error(`Action unavailable: ${action}`);
  const [,kind,id,value]=action.split(':');
  g=structuredClone(source);if(kind!=='attune'&&kind!=='cast')g.version++;
  if(kind==='subclass')g.pilot!.sheet=chooseSubclass(g.pilot!.sheet,id as ClassId,value);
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
 if(action==='short-rest'||action==='long-rest')p.sheet=restCharacter(p.sheet,action==='short-rest'?'short':'long');
 if(!source.enemy&&g.enemy)p.combatSerial++;
 const dawnBefore=Math.floor(source.minutes/1440),dawnAfter=Math.floor(g.minutes/1440);
 if(dawnAfter>dawnBefore)p.gear=rechargeArtifacts(p.gear,{trigger:'dawn',ordinal:dawnAfter},rng);
 if(source.node==='observatory'&&!source.flags.includes('aligned')&&g.flags.includes('aligned'))p.gear=rechargeArtifacts(p.gear,{trigger:'reactor',ordinal:g.version},rng);
 return sync(g);
}

export function pilotView(game:Game):View & {sheet?:CharacterState;gear?:ArtifactState;generationRolls?:DiceRoll[]} {
 const g=game as PilotGame;const result=view(g);if(!g.pilot)return result;
 const additions=newActions(g);result.actions.push(...additions);
 for(const item of g.pilot.gear.items){const action=additions.find(a=>a.id===`pilot:attune:${item.id}`||a.id===`pilot:unattune:${item.id}`||a.id.startsWith(`pilot:cast:${item.id}:`));result.inventory.push({id:item.id,name:itemName(g,item.id),detail:[item.rarity,item.destroyed?local(g,'Разрушен','Destroyed'):item.consumed?local(g,'Израсходован','Consumed'):local(g,'Сохранён','Preserved'),...(item.charges===undefined?[]:[`${item.charges}/${item.maxCharges} ${local(g,'зарядов','charges')}`])].join(' · '),equipped:active(g.pilot.gear,item.id),...(action?{actionId:action.id}:{})});}
 return {...result,...(g.pilot.generationRolls?{generationRolls:structuredClone(g.pilot.generationRolls)}:{}),sheet:structuredClone(g.pilot.sheet),gear:structuredClone(g.pilot.gear)};
}
