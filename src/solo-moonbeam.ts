/** PHB2024 p300 / SRD5.2: appearance, area movement, creature entry and
 * creature end of turn; one CON save per creature per turn, not per round.
 * https://www.dndbeyond.com/spells/2619134-moonbeam */
import {areaContainsPoint} from '../packages/rules-engine/spells.ts';
import {applyDamage} from '../packages/rules-engine/damage.ts';
import {evaluateCover,canPlaceArea,type GridPoint} from '../packages/rules-engine/tactical-grid.ts';
import {modifier,conditionEffects,rollDie,resolveFinalDamage2024} from '../packages/rules-engine/index.ts';
import {targetSaveBonus} from './encounter-actors.ts';
import {buildCharacter,spendCharacterSlot} from './classes.ts';
import {classSpellComponentsAvailable,loseClassConcentration,type ClassGame,type ClassActionHost} from './class-actions.ts';
import {soloGridView,hydrateSoloGrid} from './solo-grid.ts';
import {combatSupport} from './solo-support.ts';
import type {Action} from './contract.ts';
import type {RNG} from './game.ts';
export type MoonbeamTarget='main'|'minion'|'self'|'ally';
export type MoonbeamArea={origin:GridPoint;combatId:number;castRound:number;expiresRound:number;expiresMinute:number;dc:number;slotLevel:number;savedAt:Partial<Record<MoonbeamTarget,string>>};
type MoonbeamSave={target:MoonbeamTarget;name:string;face:number;bonus:number;success:boolean};
export type MoonbeamResume={kind:'hero-end';guard:boolean}|{kind:'hero-move';zone:number;endTurn:boolean;guard:boolean};
export type MoonbeamMove={points:GridPoint[];index:number;turnId:string};
export type MoonbeamBurst={origin:GridPoint;turnId:string;dice:number[];saves:MoonbeamSave[]};
const text=(g:ClassGame,ru:string,en:string)=>g.config.locale==='ru-RU'?ru:en;
export function activeMoonbeam(g:ClassGame):MoonbeamArea|undefined{
 const area=g.classCombat?.moonbeam,s=g.pilot?.sheet;
 if(!area||!g.enemy||!s||g.hero.hp<=0||s.active.rage||area.combatId!==g.pilot!.combatSerial||g.enemy.round>=area.expiresRound||g.minutes>=area.expiresMinute)return;
 if(!conditionEffects([...g.hero.conditions,...s.conditions] as import('../packages/rules-engine/index.ts').Condition[],Math.max(g.hero.exhaustion,s.exhaustion)).canConcentrate)return;
 return area;
}
export function moonbeamContains(origin:GridPoint,p:GridPoint):boolean{return areaContainsPoint({shape:'Cylinder',origin,direction:{x:0,y:0,z:1},radius:5,height:40},p);}
function initialSource(g:ClassGame){
 const s=g.pilot?.sheet,state=g.classCombat,casting=s?.spellcasting.find(c=>c.classId==='druid');
 if(!g.config.strictDnd2024||!s||!state||!g.enemy||g.phase!=='combat'||g.pending||state.pending||state.smiteWindow||g.shieldWindow||g.deflectWindow||g.hero.hp<=0||state.normalActions<=0||s.slotUsedThisTurn||s.active.rage||g.flags.some(f=>['antimagic','emp_antimagic'].includes(f))||!casting||casting.maxSpellLevel<2||!state.loadout.druid?.includes('moonbeam')||!classSpellComponentsAvailable(g,'druid','moonbeam'))return;
 return casting;
}
function movingSource(g:ClassGame){const area=activeMoonbeam(g);return area&&g.phase==='combat'&&!g.pending&&!g.classCombat?.pending&&!g.classCombat?.smiteWindow&&!g.shieldWindow&&!g.deflectWindow&&g.classCombat!.normalActions>0&&g.enemy!.round>area.castRound&&!g.flags.some(f=>['antimagic','emp_antimagic'].includes(f))?area:undefined;}
function placements(g:ClassGame,from:GridPoint,range:number){
 const scene=soloGridView(g),out:{origin:GridPoint;targets:string[];name:string}[]=[],seen=new Set<string>();
 for(const token of Object.values(scene.tokens).filter(t=>t.alive&&t.side==='enemy'))for(const offset of [0,-5,5]){
  const origin={x:token.x+offset,y:token.y,z:token.z},key=JSON.stringify(origin);
  if(seen.has(key)||!canPlaceArea(scene,from,origin,range))continue;
  seen.add(key);
  const targets=Object.values(scene.tokens).filter(t=>t.alive&&moonbeamContains(origin,t)&&evaluateCover(scene,origin,t,[t.id])!=='total').map(t=>t.id);
  if(targets.some(t=>!['hero','main','minion','ally'].includes(t)))continue;
  out.push({origin,targets,name:text(g,'Лунный луч: ','Moonbeam: ')+targets.map(id=>scene.tokens[id].name).join(', ')+text(g,offset<0?' · перед целью':offset>0?' · за целью':' · на цели',offset<0?' · before the target':offset>0?' · beyond the target':' · on the target')});
 }
 return out;
}
export function moonbeamChoices(g:ClassGame):Action[]{
 const actions:Action[]=[],scene=soloGridView(g),caster=initialSource(g),moving=movingSource(g);
 if(caster){
  const payments:{level:number;pool:'standard'|'pact'}[]=[];g.pilot!.sheet.slots.standard.forEach((n,i)=>{if(n>0&&i>=1)payments.push({level:i+1,pool:'standard'});});const pact=g.pilot!.sheet.slots.pact;if(pact.remaining>0&&pact.level>=2)payments.push({level:pact.level,pool:'pact'});
  for(const place of placements(g,scene.tokens.hero,120))for(const pay of payments)actions.push({spellId:'moonbeam',id:`class:moonbeam:cast:${place.origin.x}:${place.origin.y}:${place.origin.z}:${pay.level}:${pay.pool}`,label:place.name,kind:place.targets.includes('hero')||place.targets.includes('ally')?'danger':'skill',detail:text(g,`Действие Магия · ячейка ${pay.level} (${pay.pool}) · ${pay.level}к10 сиянием · ТЕЛ, Сл ${caster.saveDC}; половина при успехе · Концентрация`,`Magic Action · level ${pay.level} ${pay.pool} slot · ${pay.level}d10 Radiant · CON DC ${caster.saveDC}; half on success · Concentration`)});
 }
 if(moving)for(const place of placements(g,moving.origin,60)){
  if(place.origin.x===moving.origin.x&&place.origin.y===moving.origin.y&&place.origin.z===moving.origin.z)continue;
  const swept=sweptTargets(g,moving.origin,place.origin),names=swept.map(id=>scene.tokens[id==='self'?'hero':id].name);
  actions.push({id:`class:moonbeam:move:${place.origin.x}:${place.origin.y}:${place.origin.z}`,label:text(g,'Переместить луч к ','Move beam to ')+place.name+text(g,' · новые спасброски: ',' · new saving throws: ')+(names.join(', ')||text(g,'нет','none')),kind:swept.includes('self')||swept.includes('ally')?'danger':'skill',detail:text(g,'Действие Магия · до 60 фт по прямой · без новой ячейки · все существа на пути; не чаще раза за ход','Magic Action · up to 60 ft straight · no new slot · all creatures on the path; once per turn')});
 }
 return actions;
}
/** One explicitly selected straight path; no silent teleport or invented
 * exclusion of occupants swept by the moving Cylinder. */
function path(from:GridPoint,to:GridPoint):GridPoint[]{
 const steps=Math.max(Math.abs(to.x-from.x),Math.abs(to.y-from.y),Math.abs(to.z-from.z))/5;
 return Array.from({length:steps+1},(_,i)=>({x:5*Math.round((from.x+(to.x-from.x)*(steps?i/steps:0))/5),y:5*Math.round((from.y+(to.y-from.y)*(steps?i/steps:0))/5),z:5*Math.round((from.z+(to.z-from.z)*(steps?i/steps:0))/5)}));
}
function sweptTargets(g:ClassGame,from:GridPoint,to:GridPoint):MoonbeamTarget[]{
 const scene=soloGridView(g),points=path(from,to),targets:MoonbeamTarget[]=[];
 for(const token of Object.values(scene.tokens))if(token.alive&&points.some((origin,i)=>i>0&&!moonbeamContains(points[i-1],token)&&moonbeamContains(origin,token)&&evaluateCover(scene,origin,token,[token.id])!=='total'))targets.push((token.id==='hero'?'self':token.id) as MoonbeamTarget);
 return targets;
}
function conBonus(g:ClassGame,target:MoonbeamTarget):number{
 if(target==='self'){const s=g.pilot!.sheet;return modifier(s.abilities.con)+(s.savingThrows.includes('con')?s.proficiencyBonus:0)-2*Math.max(s.exhaustion,g.hero.exhaustion)+Object.values(g.modifiers??{}).reduce((n,m)=>n+(m.saveBonus??0),0);}
 if(target==='ally'){const a=combatSupport(g);if(!a)throw new RangeError('Moonbeam requires real support Constitution');const s=buildCharacter({classId:a.role,level:a.level,origin:{speciesId:'human',backgroundId:a.role==='rogue'?'criminal':a.role==='cleric'?'acolyte':'soldier'}});return modifier(s.abilities.con)+(s.savingThrows.includes('con')?s.proficiencyBonus:0);}
 return targetSaveBonus({...g,combatTarget:target},'con');
}
function burst(g:ClassGame,targets:MoonbeamTarget[],turnId:string,rng:RNG):MoonbeamBurst|undefined{
 const area=activeMoonbeam(g);if(!area||g.flags.some(f=>['antimagic','emp_antimagic'].includes(f)))return;
 const scene=soloGridView(g),eligible=targets.filter(target=>area.savedAt[target]!==turnId&&scene.tokens[target==='self'?'hero':target]?.alive);
 if(!eligible.length)return;
 const derived=eligible.sort((a,b)=>Number(b==='self')-Number(a==='self')).map(target=>({target,name:scene.tokens[target==='self'?'hero':target].name,bonus:conBonus(g,target)}));
 if(derived.some(d=>!Number.isSafeInteger(d.bonus)))throw new RangeError('Moonbeam requires actual Constitution saving throws');
 // Simultaneous saves precede damage, including possible caster concentration loss.
 const saves=derived.map(d=>{area.savedAt[d.target]=turnId;const face=rollDie(rng,20);return {...d,face,success:face+d.bonus>=area.dc};});
 const dice=Array.from({length:area.slotLevel},()=>rollDie(rng,10));return {origin:{...area.origin},turnId,dice,saves};
}
export function queueMoonbeam(g:ClassGame,id:string,rng:RNG,host:ClassActionHost):void{
 if(!moonbeamChoices(g).some(a=>a.id===id))throw new RangeError('Moonbeam declaration unavailable');
 const [,,kind,x,y,z,level,pool]=id.split(':'),origin={x:Number(x),y:Number(y),z:Number(z)};
 hydrateSoloGrid(g);let targets:MoonbeamTarget[];
 if(kind==='cast'){
  const casting=initialSource(g)!;
  g.pilot!.sheet=spendCharacterSlot(g.pilot!.sheet,Number(level),pool as 'standard'|'pact');
  loseClassConcentration(g);g.role.concentration=null;g.role.concentrationRounds=0;g.buffs.summon=0;
  g.classCombat!.moonbeam={origin,combatId:g.pilot!.combatSerial,castRound:g.enemy!.round,expiresRound:g.enemy!.round+10,expiresMinute:g.minutes+1,slotLevel:Number(level),dc:casting.saveDC,savedAt:{}};
  const scene=soloGridView(g);targets=Object.values(scene.tokens).filter(t=>t.alive&&moonbeamContains(origin,t)&&evaluateCover(scene,origin,t,[t.id])!=='total').map(t=>(t.id==='hero'?'self':t.id) as MoonbeamTarget);
 }else{const area=activeMoonbeam(g)!;g.classCombat!.normalActions--;g.classCombat!.moonbeamMove={points:path(area.origin,origin),index:0,turnId:'hero:'+g.enemy!.round};continueMoonbeamMove(g,rng,host);return;}
 g.classCombat!.normalActions--;
 const b=burst(g,targets,'hero:'+g.enemy!.round,rng);
 if(!b){g.gm=text(g,'Лунный луч перемещён. Новых спасбросков в этот ход нет.','Moonbeam moved. No new saves this turn.');return;}
 queueBurst(g,b);
}
export function resolveMoonbeam(g:ClassGame,b:MoonbeamBurst,rng:RNG,host:ClassActionHost):void{
 const amount=b.dice.reduce((n,v)=>n+v,0),original=g.combatTarget,notes:string[]=[];let concentrationDC:number|undefined;
 try{for(const save of b.saves){
  const damage=save.success?Math.floor(amount/2):amount;
  let lost:number;
  if(save.target==='self'){if(!host.damageSelf)throw new RangeError('Moonbeam self-damage reducer unavailable');const before=g.hero.hp+g.tempHP;host.damageSelf(g,damage,rng,'radiant',dc=>{concentrationDC=dc;});lost=before-g.hero.hp-g.tempHP;}
  else if(save.target==='ally'){
   const a=combatSupport(g);if(!a)throw new RangeError('Committed Moonbeam ally missing');const result=applyDamage({strictDnd2024:true,target:{...a,tempHP:0,partySize:1},components:[{type:'radiant',amount}],defenses:a.defenses,saveForHalfSucceeded:save.success});Object.assign(a,{hp:result.target.hp,death:result.target.death,dead:result.target.dead,stable:result.target.stable});if(!a.stable)a.recoveryDueAtMinute=undefined;lost=result.hpDamage-result.overflow;
  }else{const current=save.target==='main'?g.enemy!:g.enemy!.minion!,d=current.actor?.defenses;g.combatTarget=save.target;const final=resolveFinalDamage2024({rawDamage:amount,saveForHalfSucceeded:save.success,immune:d?.immunities?.includes('radiant'),resistant:d?.resistances?.includes('radiant'),vulnerable:d?.vulnerabilities?.includes('radiant'),flatReduction:d?.flatReductions?.radiant,flatModifier:d?.flatModifiers?.radiant});lost=host.damageEnemy(g,final);}
  notes.push(save.name+' · '+text(g,'ТЕЛ','CON')+` d20 (${save.face}) + ${save.bonus} = ${save.face+save.bonus} · `+text(g,save.success?'успех':'провал',save.success?'success':'failure')+` · ${b.dice.length}`+text(g,'к10','d10')+` [${b.dice.join(', ')}] = ${amount} · `+text(g,'потеря ХП: ','HP lost: ')+lost);
 }}finally{g.combatTarget=original;}
 g.chronicle.push(...notes);g.gm=notes.join(' ');
 if(concentrationDC!==undefined&&g.hero.hp>0){const bonus=conBonus(g,'self'),face=rollDie(rng,20);g.pending={kind:'class:moonbeam-concentration',label:g.config.heroName+' · '+text(g,'Концентрация · спасбросок Телосложения','Concentration · Constitution saving throw'),dc:concentrationDC,bonus,face,rawFaces:[face],damage:0,criticalDamage:0,advantage:0};g.lastRoll=undefined;}
}
/** Automatic triggered tests occur at the actual actor boundary, never at
 * start of turn. The pilot already resolves enemy Nova saves in this fashion. */
export function moonbeamTick(g:ClassGame,target:MoonbeamTarget,turnOwner:MoonbeamTarget,rng:RNG,host:ClassActionHost){
 const area=activeMoonbeam(g);if(!area)return;
 const scene=soloGridView(g),token=scene.tokens[target==='self'?'hero':target];
 if(!token?.alive||!moonbeamContains(area.origin,token)||evaluateCover(scene,area.origin,token,[token.id])==='total')return;
 const b=burst(g,[target],(turnOwner==='self'?'hero':turnOwner)+':'+g.enemy!.round,rng);if(b){if(target==='self'){queueBurst(g,b);return true;}resolveMoonbeam(g,b,rng,host);}
 return false;
}
export function shiftMoonbeamFrame(g:ClassGame,delta:number){const area=activeMoonbeam(g);if(area)area.origin.x+=delta;}
/** Hero entry along the already admitted straight zone route. Staying inside
 * and leaving do not create an entry trigger. */
export function moonbeamHeroMove(g:ClassGame,nextZone:number,rng:RNG,host:ClassActionHost){
 const area=activeMoonbeam(g);if(!area)return;
 const scene=soloGridView(g),hero=scene.tokens.hero,delta=[5,20,50][g.enemy!.zone]-[5,20,50][nextZone];
 if(moonbeamContains(area.origin,hero))return;
 if(path(hero,{...hero,x:hero.x+delta}).slice(1).some(p=>moonbeamContains(area.origin,p)&&evaluateCover(scene,area.origin,p,[])!=='total')){
  const b=burst(g,['self'],'hero:'+g.enemy!.round,rng);if(b){queueBurst(g,b);return true;}
 }
}

export function moonbeamEnemyMove(g:ClassGame,target:'main'|'minion',nextZone:number,rng:RNG,host:ClassActionHost){
 const area=activeMoonbeam(g);if(!area)return;
 const scene=soloGridView(g),token=scene.tokens[target];if(!token?.alive||moonbeamContains(area.origin,token))return;
 const delta=[5,20,50][nextZone]-[5,20,50][g.enemy!.zone];
 if(path(token,{...token,x:token.x+delta}).slice(1).some(p=>moonbeamContains(area.origin,p)&&evaluateCover(scene,area.origin,p,[])!=='total')){const b=burst(g,[target],'hero:'+g.enemy!.round,rng);if(b)resolveMoonbeam(g,b,rng,host);}
}

function queueBurst(g:ClassGame,b:MoonbeamBurst){
 const first=b.saves[0];g.classCombat!.moonbeamPending=b;
 g.pending={roller:first.target==='self'?'hero':'other',kind:'class:moonbeam',label:first.name+' · '+text(g,'спасбросок Телосложения','Constitution saving throw'),dc:activeMoonbeam(g)!.dc,bonus:first.bonus,face:first.face,rawFaces:[first.face],damage:b.dice.reduce((n,v)=>n+v,0),criticalDamage:0,advantage:0};g.lastRoll=undefined;
 g.gm=text(g,'Лунный луч охватывает существ. Спасбросок Телосложения уменьшает урон вдвое.','Moonbeam engulfs creatures. A Constitution saving throw halves the damage.');
}
/** Resume only after the preceding entered group resolved. If the caster
 * loses Concentration midway, no later victim or damage die is rolled. */
export function continueMoonbeamMove(g:ClassGame,rng:RNG,host:ClassActionHost){
 const movement=g.classCombat?.moonbeamMove,area=activeMoonbeam(g);if(!movement||!area)return;
 const scene=soloGridView(g);
 while(movement.index<movement.points.length-1){
  const previous=movement.points[movement.index],next=movement.points[++movement.index];area.origin={...next};
  const targets=Object.values(scene.tokens).filter(t=>t.alive&&!moonbeamContains(previous,t)&&moonbeamContains(next,t)&&evaluateCover(scene,next,t,[t.id])!=='total').map(t=>(t.id==='hero'?'self':t.id) as MoonbeamTarget);
  const b=burst(g,targets,movement.turnId,rng);if(b){queueBurst(g,b);return;}
 }
 g.classCombat!.moonbeamMove=undefined;
 g.gm=text(g,'Лунный луч перемещён. Действие израсходовано; новая ячейка не нужна.','Moonbeam moved. The Action is spent; no new spell slot is needed.');
}
