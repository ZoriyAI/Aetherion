import {soloRestrained} from './class-actions.ts';
import {coverBonus,evaluateSphereAoE,type UnifiedTacticalScene} from '../packages/rules-engine/tactical-grid.ts';
import {burnSupport,combatSupport} from './solo-support.ts';
import {hydrateSoloGrid,soloGridView} from './solo-grid.ts';
/** A point is chosen before a cast. Nothing in the client may nominate the victims.
 * 2024 spell and area rules https://www.dndbeyond.com/spells/2618887-fireball
 */
import {conditionEffects,resolveFinalDamage2024,resolveSavingThrow,rollD20,rollDie,savingThrowBonus,type Condition} from '../packages/rules-engine/index.ts';
import {resolveSaveDamage} from '../packages/rules-engine/spells.ts';
import type {ClassActionHost,ClassGame} from './class-actions.ts';
import {CHARACTER_ARMOR,characterEquipment} from './character-equipment.ts';
import type {ClassId} from './classes.ts';
import type {Action} from './contract.ts';
import type {RNG} from './game.ts';
import {PARTY_SPELLS,spellComponentsInHand} from './party-spells.ts';

const spell=PARTY_SPELLS.fireball;
const area=spell.area!;
const radiusFt=area.size;
type Actor='main'|'minion'|'self'|'ally';
type Payment={pool:'pact'|'standard';slotLevel:number};
export type FireballAim=Payment & {
 centerFt:number;radiusFt:number;rangeFt:number;casterHit:boolean;
 sideFt:number;heightFt:number;spellName:string;
 mainFt:number;mainSideFt:number;mainHeightFt:number;
 ally?:{x:number;y:number;z:number;name:string};
 minionFt?:number;minionSideFt?:number;minionHeightFt?:number;targets:Actor[];
 cover:Partial<Record<Actor,number|null>>;fires:number;
 /** Public server-derived outcome identity, including individual unattended objects. */
 ignitions?:string[];effectKey?:string;
 obstacles:{x:number;y:number;widthFt:number;heightFt:number;cover:string}[];
};
type Save={target:Actor;face:number;bonus:number;success:boolean;automaticFailure:boolean;damage:number};
export type FireballBurst={aim:FireballAim;ignitions:string[];dc:number;dice:number[];saves:Save[]};

type PointChoice=Omit<FireballAim,keyof Payment>;
function evaluate(scene:UnifiedTacticalScene,centerFt:number,sideFt:number,heightFt:number){
 const hero=scene.tokens.hero;
 const origin={x:hero.x+centerFt,y:hero.y+sideFt,z:hero.z+heightFt};
 const bounds=scene.bounds;
 if(!bounds&&origin.z<0)return;
 if(bounds&&(['x','y','z'] as const).some(k=>origin[k]<bounds.min[k]||origin[k]>bounds.max[k]))return;
 return evaluateSphereAoE({scene,casterId:'hero',origin,rangeFt:spell.range,radiusFt,ignitesUnattendedFlammables:true});
}

/** Only expose relative positions and public cover, never hidden stat blocks.
 * Aiming in another plane is a reversible turn, not a partially paid spell. */
function *positions(scene:UnifiedTacticalScene,sideFt:number,heightFt:number,ru:boolean):Generator<PointChoice>{
 const {hero,main,minion}=scene.tokens;
 const ally=scene.tokens.ally;
 const obstacles=scene.obstacles.map(o=>({x:o.x-hero.x,y:o.y-hero.y,widthFt:o.widthFt,heightFt:o.heightFt,cover:o.cover}));
 const centers=new Set<number>();
 // Include actionable objects, even when no creature lies in the sphere.
 const anchors=[main,minion].filter(t=>t?.alive).map(t=>({x:t.x,y:t.y,z:t.z}));
 for(const o of scene.flammables)if(!o.ignited&&!o.wornOrCarried)anchors.push({x:o.x,y:o.y,z:o.z??0});
 for(const token of anchors){
  if(Math.abs(token.y-hero.y-sideFt)>radiusFt||Math.abs(token.z-hero.z-heightFt)>radiusFt)continue;
  for(let i=-radiusFt;i<=radiusFt;i+=scene.gridStepFt){
   const x=token.x-hero.x+i;
   if(Math.abs(x)<=spell.range)centers.add(x);
  }
 }
 for(const centerFt of [...centers].sort((a,b)=>a-b)){
  const result=evaluate(scene,centerFt,sideFt,heightFt);
  if(!result?.validOrigin||result.affectedAllies.some(id=>id!=='ally'))continue;
  if(result.affectedEnemies.some(id=>id!=='main'&&id!=='minion'))continue;
  const targets:Actor[]=[];
  if(result.affectedEnemies.includes('main'))targets.push('main');
  if(result.affectedEnemies.includes('minion'))targets.push('minion');
  if(!targets.length&&!result.ignitedFlammables.length)continue;
  if(result.hitsCasterSelf)targets.push('self');
  if(result.affectedAllies.includes('ally'))targets.push('ally');
  const cover:FireballAim['cover']={};
  for(const id of ['hero','main','minion','ally'] as const){
   const c=result.coverByTarget[id];
   if(c)cover[id==='hero'?'self':id]=coverBonus(c).dexSaveBonus;
  }
  yield {centerFt,sideFt,heightFt,rangeFt:spell.range,radiusFt,mainFt:main.x-hero.x,mainSideFt:main.y-hero.y,mainHeightFt:main.z-hero.z,
   ...(ally?.alive?{ally:{x:ally.x-hero.x,y:ally.y-hero.y,z:ally.z-hero.z,name:ally.name}}:{}),
   ...(minion?.alive?{minionFt:minion.x-hero.x,minionSideFt:minion.y-hero.y,minionHeightFt:minion.z-hero.z}:{}),
   targets,casterHit:result.hitsCasterSelf,cover,obstacles,fires:result.ignitedFlammables.length,
   ignitions:result.ignitedFlammables.map(o=>o.id).sort(),spellName:ru?spell.ru:spell.en};
 }
}

function fireballSource(g:ClassGame,classId:ClassId){
 const state=g.classCombat!,s=g.pilot!.sheet,casting=s.spellcasting.find(c=>c.classId===classId);
 if(!spell.classes.includes(classId)||!casting||casting.maxSpellLevel<spell.level||!state.loadout[classId]?.includes(spell.id))return;
 if(g.phase!=='combat'||!g.enemy||g.hero.hp<=0||g.pending||state.pending||state.smiteWindow||g.shieldWindow||g.deflectWindow||
    state.normalActions<=0||s.slotUsedThisTurn||s.active.rage||g.flags.some(f=>['antimagic','emp_antimagic','silence'].includes(f)))return;
 const conditions=[...s.conditions,...g.hero.conditions] as Condition[];
 if(!conditionEffects(conditions,Math.max(s.exhaustion,g.hero.exhaustion)).canAct)return;
 const e=characterEquipment(s);
 if(e.armor&&!s.armorProficiencies.includes(CHARACTER_ARMOR[e.armor].training)||e.shield&&!s.armorProficiencies.includes('shield'))return;
 if(!spellComponentsInHand(g,spell,classId))return;
 const payments:Payment[]=[];
 s.slots.standard.forEach((n,i)=>{if(n>0&&i+1>=spell.level)payments.push({pool:'standard',slotLevel:i+1});});
 if(s.slots.pact.remaining>0&&s.slots.pact.level>=spell.level)payments.push({pool:'pact',slotLevel:s.slots.pact.level});
 if(!payments.length)return;
 const dc=casting.saveDC+Number(classId==='sorcerer'&&s.active.innateSorcery);
 return {payments,dc};
}
const diceCount=(level:number)=>spell.dice+(level-spell.level)*spell.upcast!;
export function firstFireballPlane(g:ClassGame,classId:ClassId){
 if(!fireballSource(g,classId))return;
 const scene=soloGridView(g),{hero,main,minion}=scene.tokens;
 const objects=scene.flammables.filter(o=>!o.ignited&&!o.wornOrCarried);
 for(const t of [hero,main,minion,...objects]){
  if(!t)continue;
  const sideFt=t.y-hero.y,heightFt=(t.z??0)-hero.z;
  if(Math.max(Math.abs(sideFt),Math.abs(heightFt))>spell.range)continue;
  if(!positions(scene,sideFt,heightFt,false).next().done)return {sideFt,heightFt};
 }
}
export function fireballChoices(g:ClassGame):Action[]{
 const ru=g.config.locale==='ru-RU';
 const actions:Action[]=[{id:'class:aim:cancel',label:ru?'Отменить заявку':'Cancel declaration',kind:'move'}];
 const aim=g.classCombat!.fireballAim!;
 if(aim.round!==g.enemy?.round||aim.combatId!==g.pilot!.combatSerial)return actions;
 const source=fireballSource(g,aim.classId);
 if(!source)return actions;
 const scene=soloGridView(g),y=aim.sideFt,z=aim.heightFt;
 const seen=new Set<string>();
 const add=(point:PointChoice,pay:Payment,unique=false)=>{
  const effectKey=JSON.stringify([point.targets,point.targets.map(t=>[t,point.cover[t]??0]),point.ignitions]);
  const paymentKey=effectKey+':'+pay.pool+':'+pay.slotLevel;
  if(unique&&seen.has(paymentKey))return;
  seen.add(paymentKey);
  const {slotLevel,pool}=pay,n=diceCount(slotLevel),distance=point.centerFt;
  const poolName=pool==='pact'?(ru?'магия договора':'Pact Magic'):(ru?'ячейка':'spell slot');
  const suffix=point.sideFt||point.heightFt?':'+point.sideFt+':'+point.heightFt:'';
  const id='class:aim:fireball:'+distance+suffix+':'+slotLevel+':'+pool;
  actions.push({id,label:fireballPlaceLabel(scene,point,ru),
   detail:point.spellName+' · '+poolName+' '+slotLevel+' · '+(!point.targets.length?(ru?'Загорятся ничейные предметы. Спасбросков нет.':'Unattended objects ignite. No saving throws.'):ru?n+'к6 огнём · ЛОВ, Сл '+source.dc+' · при успехе половина':n+'d6 fire · DEX DC '+source.dc+' · half on success'),
   ...(aim.suggestedActionId===id?{suggested:true}:{}),
   kind:point.casterHit||point.targets.includes('ally')?'danger':'skill',aim:{...point,...pay,effectKey}});
 };
 // Preserve legacy plane actions and their exact IDs. Additional planes expose
 // one representative of every mechanically distinct result to the tabletop UI.
 for(const point of positions(scene,y,z,ru))for(const pay of source.payments)add(point,pay);
 const planes=new Set<string>([y+':'+z]);
 const anchors=[...Object.values(scene.tokens).filter(t=>t.side==='enemy'&&t.alive),...scene.flammables.filter(o=>!o.ignited&&!o.wornOrCarried)];
 for(const anchor of anchors)for(let dy=-radiusFt;dy<=radiusFt;dy+=scene.gridStepFt)for(let dz=-radiusFt;dz<=radiusFt;dz+=scene.gridStepFt){
  const side=anchor.y-scene.tokens.hero.y+dy,height=(anchor.z??0)-scene.tokens.hero.z+dz;
  const key=side+':'+height;
  if(planes.has(key))continue;
  planes.add(key);
  for(const point of positions(scene,side,height,ru))for(const pay of source.payments)add(point,pay,true);
 }
 for(const [dy,dz] of [[-5,0],[5,0],[0,-5],[0,5]]){
  const side=y+dy,height=z+dz;
  if(Math.max(Math.abs(side),Math.abs(height))>spell.range||positions(scene,side,height,ru).next().done)continue;
  const direction=dy?(ru?'Сместить по Y':'Move on Y'):(ru?'Изменить высоту Z':'Change height Z');
  actions.push({id:'class:aim:offset:'+side+':'+height,label:direction+' · '+(dy?side:height)+(ru?' фт':' ft'),kind:'move'});
 }
 return actions;
}

/** Describe only the public affected occupants, never a coordinate control. */
function fireballPlaceLabel(scene:UnifiedTacticalScene,point:PointChoice,ru:boolean){
 const names=point.targets.filter(t=>t==='main'||t==='minion').map(t=>scene.tokens[t].name);
 const objects=scene.flammables.filter(o=>point.ignitions?.includes(o.id)).map(o=>ru?o.labelRu:o.labelEn);
 let label=names.length?(ru?'Накрыть: ':'Catch: ')+names.join(', '):(ru?'Поджечь: ':'Ignite: ')+objects.join(', ');
 if(names.length&&objects.length)label+=(ru?' · поджечь: ':' · ignite: ')+objects.join(', ');
 if(point.targets.includes('self'))label+=ru?' · вы в области':' · you are in the area';
 if(point.targets.includes('ally'))label+=(ru?' · союзник в области: ':' · ally in the area: ')+scene.tokens.ally.name;
 for(const id of point.targets){
  const bonus=point.cover[id]??0;
  if(bonus>0)label+=' · '+scene.tokens[id==='self'?'hero':id].name+(ru?' в укрытии +':' in cover +')+bonus;
 }
 return label;
}

/** Called with the freshly re-derived server choice, before committing payment.
 * Save all per-target rolls and the one shared damage roll for reconnect/replay.
 */
export function rollFireball(g:ClassGame,aim:FireballAim,rng:RNG,host:ClassActionHost):FireballBurst{
 const source=fireballSource(g,g.classCombat!.fireballAim!.classId);
 if(!source||aim.casterHit&&!host.damageSelf)throw new RangeError('Cannot resolve this Fireball');
 const {dc}=source,s=g.pilot!.sheet;
 const evaluation=evaluate(hydrateSoloGrid(g),aim.centerFt,aim.sideFt,aim.heightFt);
 if(!evaluation?.validOrigin)throw new RangeError('Blocked point of origin');
 const ignitions=evaluation.ignitedFlammables.map(o=>o.id);
 const actors=aim.targets.map(target=>{
  if(target==='self'){
   const conditions=[...s.conditions,...g.hero.conditions] as Condition[];
   const exhaustion=Math.max(s.exhaustion,g.hero.exhaustion);
   const effects=conditionEffects(conditions,exhaustion);
   const bonus=(aim.cover.self??0)+savingThrowBonus(s.abilities.dex,s.totalLevel,s.savingThrows.includes('dex'),exhaustion)
    +Object.values(g.modifiers).reduce((n,m)=>n+(m.saveBonus??0),0);
   const dodge=g.flags.includes('class-dodge:'+g.enemy!.round)&&!effects.speedZero&&!effects.incapacitated;
   return {target,bonus,conditions,advantage:dodge,disadvantage:effects.dexteritySaveDisadvantage};
  }
  if(target==='ally'){
   const ally=combatSupport(g);
   if(!ally||ally.dead)throw new RangeError('Missing live support profile');
   const conditions:Condition[]=ally.hp===0?['Unconscious']:[];
   return {target,bonus:ally.dexSaveBonus+(aim.cover.ally??0),conditions,advantage:false,disadvantage:soloRestrained(g,target)};
  }
  const actor=target==='main'?g.enemy!:g.enemy!.minion!;
  const bonus=host.targetSaveBonus({...g,combatTarget:target},'dex')+(aim.cover[target]??0);
  if(!Number.isSafeInteger(bonus))throw new RangeError('Missing Dexterity saving throw');
  const conditions:Condition[]=actor.stunned>0?['Stunned']:[];
  return {target,bonus,conditions,advantage:false,disadvantage:soloRestrained(g,target)};
 });
 const rolls=actors.map(a=>{
  // No d20 is consumed for an automatic failure. Zero is an internal
  // sentinel, never a die face presented to a player.
  if(conditionEffects(a.conditions).autoFailStrengthDexteritySaves)return {...a,face:0,success:false,automaticFailure:true};
  const face=rollD20(rng,a.advantage,a.disadvantage);
  const {success,automaticFailure}=resolveSavingThrow(face,a.bonus,dc,'dex',a.conditions);
  return {...a,face,success,automaticFailure};
 });
 const dice=Array.from({length:actors.length?diceCount(aim.slotLevel):0},()=>rollDie(rng,spell.sides));
 const rawDamage=dice.reduce((n,d)=>n+d,0);
 const saves=rolls.map(({target,face,bonus,conditions,success,automaticFailure})=>{
  let damage:number;
  if(target==='self'){
   const evasion=s.classes.some(c=>['rogue','monk'].includes(c.classId)&&c.level>=7);
   damage=resolveSaveDamage({damage:rawDamage,ability:'dex',success,onSuccess:'half',evasion,conditions}).damage;
  }else{
   const ally=target==='ally'?combatSupport(g):undefined;
   const defense=ally?ally.defenses:(target==='main'?g.enemy!:g.enemy!.minion!)?.actor?.defenses;
   damage=resolveFinalDamage2024({rawDamage,saveForHalfSucceeded:success,evasion:ally?.role==='rogue'&&ally.level>=7&&ally.hp>0,immune:defense?.immunities?.includes('fire'),
    resistant:defense?.resistances?.includes('fire'),vulnerable:defense?.vulnerabilities?.includes('fire'),
    flatReduction:defense?.flatReductions?.fire,flatModifier:defense?.flatModifiers?.fire});
  }
  return {target,face,bonus,success,automaticFailure,damage};
 });
 return {aim,ignitions,dc,dice,saves};
}

export function resolveFireball(g:ClassGame,b:FireballBurst,rng:RNG,host:ClassActionHost){
 const original=g.combatTarget,ru=g.config.locale==='ru-RU';
 const damage=b.dice.reduce((n,d)=>n+d,0);
 const notes=!b.saves.length?[ru?'Огненный шар.':'Fireball.']:[(ru?'Огненный шар · ':'Fireball · ')+b.dice.length+(ru?'к6 = ':'d6 = ')+damage+(ru?' · Сл ':' · DC ')+b.dc+'.'];
 const scene=hydrateSoloGrid(g);
 const burning=scene.flammables.filter(o=>b.ignitions.includes(o.id)&&!o.wornOrCarried&&!o.ignited);
 for(const o of burning)o.ignited=true;
 if(burning.length)notes.push((ru?'Загораются предметы — ':'Objects catch fire — ')+burning.map(o=>ru?o.labelRu:o.labelEn).join(', ')+'.');
 const oldLog=g.chronicle.length;
 try{
  for(const save of b.saves){
   let name:string,lost:number;
   if(save.target==='self'){
    name=ru?'Вы':'You';
    const before=g.tempHP+g.hero.hp;
    if(save.damage)host.damageSelf!(g,save.damage,rng,'fire');
    lost=before-g.tempHP-g.hero.hp;
   }else if(save.target==='ally'){
    const ally=combatSupport(g);
    if(!ally||ally.dead)throw new RangeError('The committed support target changed');
    name=scene.tokens.ally.name;
    lost=burnSupport(ally,save.damage);
    scene.tokens.ally.alive=!ally.dead;
    if(ally.hp===0)notes.push(name+(ally.dead?(ru?' погибает.':' dies.'):(ru?' без сознания.':' is unconscious.')));
   }else{
    g.combatTarget=save.target;
    name=(save.target==='minion'?g.enemy!.minion!:g.enemy!).name[ru?'ru':'en'];
    lost=host.damageEnemy(g,save.damage,'fire');
   }
   const outcome=save.automaticFailure?(ru?'автопровал':'automatic failure'):
    String(save.face+save.bonus)+(save.success?(ru?' · успех':' · saved'):(ru?' · провал':' · failed'));
   notes.push(name+' — '+outcome+((b.aim.cover[save.target]??0)>0?(ru?' (укрытие +':' (cover +')+b.aim.cover[save.target]+')':'')+(ru?', потеря ХП: ':', HP lost: ')+lost+'.');
  }
 }finally{g.combatTarget=original;}
 const result=notes.join(' ');
 const extra=g.chronicle.slice(oldLog).join(' ');
 g.chronicle.push(result);
 g.gm=extra?result+' '+extra:result;
}
