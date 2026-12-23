import {exhaustion2024} from '../packages/rules-engine/journey.ts';
/** PHB2024 p268: initial STR saves (caster excluded), Athletics Action escape,
 * ground-only Difficult Terrain and Concentration for up to one minute.
 * https://www.dndbeyond.com/spells/2619186-entangle */
import {evaluateCover,canPlaceArea,type GridPoint} from '../packages/rules-engine/tactical-grid.ts';
import {modifier,rollDie,conditionEffects} from '../packages/rules-engine/index.ts';
import {actor,targetSaveBonus} from './encounter-actors.ts';
import {buildCharacter,spendCharacterSlot} from './classes.ts';
import {classSpellComponentsAvailable,loseClassConcentration,type ClassGame} from './class-actions.ts';
import {soloGridView,hydrateSoloGrid} from './solo-grid.ts';
import {combatSupport} from './solo-support.ts';
import type {Action} from './contract.ts';
import type {RNG} from './game.ts';
export type EntangleTarget='main'|'minion'|'ally';
export type EntangleArea={origin:GridPoint;combatId:number;expiresRound:number;expiresMinute?:number;dc:number;restrained:EntangleTarget[]};
export type EntanglePending={area:EntangleArea;saves:{target:EntangleTarget;name:string;face:number;bonus:number;automaticFailure:boolean}[]};
const text=(g:ClassGame,ru:string,en:string)=>g.config.locale==='ru-RU'?ru:en;
export function activeEntangle(g:ClassGame):EntangleArea|undefined{
 const area=g.classCombat?.entangle;
 if(!area||!g.enemy||!g.pilot||area.combatId!==g.pilot.combatSerial||g.enemy.round>=area.expiresRound||(area.expiresMinute!==undefined&&g.minutes>=area.expiresMinute)||g.hero.hp<=0)return;
 if(!conditionEffects([...g.hero.conditions,...g.pilot.sheet.conditions] as import('../packages/rules-engine/index.ts').Condition[],Math.max(g.hero.exhaustion,g.pilot.sheet.exhaustion)).canConcentrate)return;
 return area;
}
export function entangleRestrained(g:ClassGame,target:EntangleTarget):boolean{return Boolean(activeEntangle(g)?.restrained.includes(target));}
export function entangleGroundContains(area:EntangleArea,p:GridPoint):boolean{return p.z===area.origin.z&&p.x>=area.origin.x&&p.x<area.origin.x+20&&p.y>=area.origin.y&&p.y<area.origin.y+20;}
function source(g:ClassGame){
 const s=g.pilot!.sheet,state=g.classCombat,casting=s.spellcasting.find(c=>c.classId==='druid');
 if(!g.config.strictDnd2024||!g.enemy||g.phase!=='combat'||!state||g.pending||state.pending||state.smiteWindow||g.shieldWindow||g.deflectWindow||g.hero.hp<=0||state.normalActions<=0||s.slotUsedThisTurn||s.active.rage||g.flags.some(f=>['antimagic','emp_antimagic'].includes(f))||!casting||casting.maxSpellLevel<1||!state.loadout.druid?.includes('entangle')||!classSpellComponentsAvailable(g,'druid','entangle'))return;
 return casting;
}
/** Named occupants are public consequences. The server selects square geometry;
 * no caller may supply a victim list or exempt allies. Slot choice is explicit. */
export function entangleChoices(g:ClassGame):Action[]{
 const casting=source(g);if(!casting)return [];
 const scene=soloGridView(g),hero=scene.tokens.hero,actions:Action[]=[],seen=new Set<string>();
 for(const anchor of Object.values(scene.tokens).filter(t=>t.side==='enemy'&&t.alive&&t.z===0))for(const dx of [0,-15])for(const dy of [0,-15]){
  const origin={x:anchor.x+dx,y:anchor.y+dy,z:0};
  if(!canPlaceArea(scene,hero,origin,90))continue;
  const targets=Object.values(scene.tokens).filter(t=>t.id!=='hero'&&t.alive&&entangleGroundContains({origin} as EntangleArea,t)&&evaluateCover(scene,origin,t,[t.id])!=='total');
  if(targets.some(t=>!['main','minion','ally'].includes(t.id)))continue;
  const key=targets.map(t=>t.id).sort().join(',')+':'+origin.x+':'+origin.y;if(seen.has(key)||!targets.length)continue;seen.add(key);
  const payments=safePayments(g);
  for(const pay of payments)actions.push({spellId:'entangle',id:`class:entangle:${origin.x}:${origin.y}:${pay.level}:${pay.pool}`,label:text(g,'Опутывание: ','Entangle: ')+targets.map(t=>t.name).join(', ')+text(g,dx===0?' · за целью':' · перед целью',dx===0?' · beyond the target':' · before the target')+text(g,dy===0?' · справа':' · слева',dy===0?' · right side':' · left side'),kind:targets.some(t=>t.side==='party')?'danger':'skill',detail:text(g,`Действие Магия · ячейка ${pay.level} (${pay.pool}) · СИЛ, Сл ${casting.saveDC} · Концентрация · труднопроходимая местность 20 × 20 фт`,`Magic Action · level ${pay.level} ${pay.pool} slot · STR DC ${casting.saveDC} · Concentration · 20 × 20 ft Difficult Terrain`)});
 }
 return actions;
}
function safePayments(g:ClassGame){const s=g.pilot!.sheet,p:{level:number;pool:'standard'|'pact'}[]=[];s.slots.standard.forEach((n,i)=>{if(n>0)p.push({level:i+1,pool:'standard'});});if(s.slots.pact.remaining>0)p.push({level:s.slots.pact.level,pool:'pact'});return p;}
function supportSheet(g:ClassGame){const support=combatSupport(g);if(!support)throw new RangeError('Entangle ally requires the real support profile');return buildCharacter({classId:support.role,level:support.level,origin:{speciesId:'human',backgroundId:support.role==='rogue'?'criminal':support.role==='cleric'?'acolyte':'soldier'}});}
export function queueEntangle(g:ClassGame,id:string,rng:RNG):void{
 if(!entangleChoices(g).some(a=>a.id===id))throw new RangeError('Entangle declaration unavailable');
 const [, ,x,y,level,pool]=id.split(':'),scene=hydrateSoloGrid(g),casting=source(g)!;
 const area:EntangleArea={origin:{x:Number(x),y:Number(y),z:0},dc:casting.saveDC,combatId:g.pilot!.combatSerial,expiresRound:g.enemy!.round+10,expiresMinute:g.minutes+1,restrained:[]};
 const original=g.combatTarget;
 const saves:EntanglePending['saves']=[];
 // First derive all bonuses and automatic failures, then pay and roll. Admission
 // cannot consume dice or resources when an actual target sheet is unavailable.
 for(const token of Object.values(scene.tokens)){
  if(token.id==='hero'||!token.alive||!entangleGroundContains(area,token)||evaluateCover(scene,area.origin,token,[token.id])==='total')continue;
  let bonus:number,automaticFailure=false;
  if(token.id==='ally'){const s=supportSheet(g);bonus=modifier(s.abilities.str)+(s.savingThrows.includes('str')?s.proficiencyBonus:0);automaticFailure=combatSupport(g)!.hp===0;}
  else {g.combatTarget=token.id as 'main'|'minion';try{bonus=targetSaveBonus(g,'str');automaticFailure=(g.combatTarget==='main'?g.enemy!.stunned:g.enemy!.minion!.stunned)>0;}finally{g.combatTarget=original;}}
  if(!Number.isSafeInteger(bonus))throw new RangeError('Entangle requires an actual Strength save');
  saves.push({target:token.id as EntangleTarget,name:token.name,bonus,face:0,automaticFailure});
 }
 g.pilot!.sheet=spendCharacterSlot(g.pilot!.sheet,Number(level),pool as 'standard'|'pact');g.classCombat!.normalActions--;
 loseClassConcentration(g);g.role.concentration=null;g.role.concentrationRounds=0;g.buffs.summon=0;
 g.classCombat!.entangle=area;
 for(const save of saves)if(!save.automaticFailure)save.face=rollDie(rng,20);
 const burst={area,saves},first=saves.find(s=>!s.automaticFailure);
 g.classCombat!.entanglePending=burst;
 if(!first){resolveEntangle(g);return;}
 g.pending={roller:'other',kind:'class:entangle',label:first.name+' · '+text(g,'спасбросок Силы','Strength saving throw'),dc:area.dc,bonus:first.bonus,face:first.face,rawFaces:[first.face],damage:0,criticalDamage:0,advantage:0};g.lastRoll=undefined;
 g.gm=text(g,'Растения охватывают землю. Каждое существо, кроме вас, делает спасбросок Силы.','Plants grasp the ground. Every creature other than you makes a Strength saving throw.');
}
export function resolveEntangle(g:ClassGame):void{
 const burst=g.classCombat!.entanglePending;if(!burst)throw new RangeError('Missing persisted Entangle saves');
 for(const save of burst.saves){const failed=save.automaticFailure||save.face+save.bonus<burst.area.dc;if(failed)burst.area.restrained.push(save.target);g.chronicle.push(save.name+' · '+text(g,'спасбросок Силы','Strength saving throw')+' · '+(save.automaticFailure?text(g,'автоматический провал','automatic failure'):`d20 (${save.face}) + ${save.bonus} = ${save.face+save.bonus} / ${burst.area.dc}`)+' · '+text(g,failed?'Опутан':'Успех',failed?'Restrained':'Success'));}
 g.classCombat!.entangle=burst.area;
 g.classCombat!.entanglePending=undefined;
 g.gm=text(g,'Опутывание действует. Можно продолжить ход или прекратить концентрацию.','Entangle is active. Continue your turn or drop Concentration.');
}
/** NPC policy: spend the entire Action attempting the spell's Athletics escape.
 * A successful escape grants no attack in that Action and never repeats a save. */
export function entangleEscape(g:ClassGame,target:EntangleTarget,rng:RNG):boolean{
 const area=activeEntangle(g);if(!area?.restrained.includes(target))return false;
 let bonus:number;
 if(target==='ally'){const s=supportSheet(g);bonus=modifier(s.abilities.str)+(s.skillProficiencies.includes('athletics')?s.proficiencyBonus:0);}
 else {const s=actor(g,target) as ReturnType<typeof actor>&{athleticsProficient?:boolean};bonus=modifier(s.abilities.str)+(s.athleticsProficient?s.pb:0);}
 const face=rollDie(rng,20),success=face+bonus>=area.dc;
 if(success)area.restrained=area.restrained.filter(id=>id!==target);
 const token=soloGridView(g).tokens[target];g.chronicle.push(token.name+' · '+text(g,'действие: Сила (Атлетика)','Action: Strength (Athletics)')+` · d20 (${face}) + ${bonus} = ${face+bonus} / ${area.dc} · `+text(g,success?'освободился':'остаётся опутан',success?'freed':'still Restrained'));
 return true;
}
/** Zone migration keeps the hero at its coordinate anchor. Shift the ground by
 * the same world-relative translation as the opponent, never drag plants with it. */
export function shiftEntangleFrame(g:ClassGame,delta:number){const area=activeEntangle(g);if(area)area.origin.x+=delta;}
/** Exact 5-ft terrain cost along the existing straight solo-zone move. */
export function entangleMovementAllowed(g:ClassGame,id:string):boolean{
 const area=activeEntangle(g);if(!area||!g.enemy||!g.pilot||!['move','dash','disengage'].includes(id))return true;
 const old=[5,20,50][g.enemy.zone],next=id==='dash'?5:id==='disengage'?20:g.enemy.zone===0||g.enemy.zone===2?20:5;
 const scene=soloGridView(g),hero=scene.tokens.hero,feet=Math.abs(next-old),direction=Math.sign(old-next);let cost=0;
 for(let n=5;n<=feet;n+=5)cost+=entangleGroundContains(area,{x:hero.x+direction*n,y:hero.y,z:hero.z})?10:5;
 const speed=exhaustion2024(Math.max(g.hero.exhaustion,g.pilot.sheet.exhaustion),g.pilot.sheet.originMechanics.speedFt).speedFeet;return cost<=speed*(id==='dash'?2:1);
}
