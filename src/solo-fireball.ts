import {coverBonus,evaluateSphereAoE,type UnifiedTacticalScene} from '../packages/rules-engine/tactical-grid.ts';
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
type Actor='main'|'minion'|'self';
type Payment={pool:'pact'|'standard';slotLevel:number};
export type FireballAim=Payment & {
 centerFt:number;radiusFt:number;rangeFt:number;casterHit:boolean;
 sideFt:number;heightFt:number;spellName:string;
 mainFt:number;mainSideFt:number;mainHeightFt:number;
 ally?:{x:number;y:number;z:number};
 minionFt?:number;minionSideFt?:number;minionHeightFt?:number;targets:Actor[];
 cover:Partial<Record<Actor,number|null>>;fires:number;
 obstacles:{x:number;y:number;widthFt:number;heightFt:number;cover:string}[];
};
type Save={target:Actor;face:number;bonus:number;success:boolean;automaticFailure:boolean;damage:number};
export type FireballBurst={aim:FireballAim;ignitions:string[];dc:number;dice:number[];saves:Save[]};

type PointChoice=Omit<FireballAim,keyof Payment>;
function evaluate(scene:UnifiedTacticalScene,centerFt:number,sideFt:number,heightFt:number){
 const hero=scene.tokens.hero;
 const origin={x:hero.x+centerFt,y:hero.y+sideFt,z:hero.z+heightFt};
 const bounds=scene.bounds;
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
 for(const token of [main,minion]){
  if(!token?.alive||Math.abs(token.y-hero.y-sideFt)>radiusFt||Math.abs(token.z-hero.z-heightFt)>radiusFt)continue;
  for(let i=-radiusFt;i<=radiusFt;i+=scene.gridStepFt){
   const x=token.x-hero.x+i;
   if(Math.abs(x)<=spell.range)centers.add(x);
  }
 }
 for(const centerFt of [...centers].sort((a,b)=>a-b)){
  const result=evaluate(scene,centerFt,sideFt,heightFt);
  if(!result?.validOrigin||result.affectedAllies.length)continue;
  if(result.affectedEnemies.some(id=>id!=='main'&&id!=='minion'))continue;
  const targets:Actor[]=[];
  if(result.affectedEnemies.includes('main'))targets.push('main');
  if(result.affectedEnemies.includes('minion'))targets.push('minion');
  if(!targets.length)continue;
  if(result.hitsCasterSelf)targets.push('self');
  const cover:FireballAim['cover']={};
  for(const id of ['hero','main','minion'] as const){
   const c=result.coverByTarget[id];
   if(c)cover[id==='hero'?'self':id]=coverBonus(c).dexSaveBonus;
  }
  yield {centerFt,sideFt,heightFt,rangeFt:spell.range,radiusFt,mainFt:main.x-hero.x,mainSideFt:main.y-hero.y,mainHeightFt:main.z-hero.z,
   ...(ally?.alive?{ally:{x:ally.x-hero.x,y:ally.y-hero.y,z:ally.z-hero.z}}:{}),
   ...(minion?.alive?{minionFt:minion.x-hero.x,minionSideFt:minion.y-hero.y,minionHeightFt:minion.z-hero.z}:{}),
   targets,casterHit:result.hitsCasterSelf,cover,obstacles,fires:result.ignitedFlammables.length,spellName:ru?spell.ru:spell.en};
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
 for(const t of [hero,main,minion]){
  if(!t)continue;
  const sideFt=t.y-hero.y,heightFt=t.z-hero.z;
  if(!positions(scene,sideFt,heightFt,false).next().done)return {sideFt,heightFt};
 }
}
export function fireballChoices(g:ClassGame):Action[]{
 const ru=g.config.locale==='ru-RU';
 const actions:Action[]=[{id:'class:aim:cancel',label:ru?'Отменить прицеливание':'Cancel aim',kind:'move'}];
 const aim=g.classCombat!.fireballAim!;
 if(aim.round!==g.enemy?.round||aim.combatId!==g.pilot!.combatSerial)return actions;
 const source=fireballSource(g,aim.classId);
 if(!source)return actions;
 const scene=soloGridView(g),y=aim.sideFt,z=aim.heightFt;
 const suffix=y||z?':'+y+':'+z:'';
 for(const point of positions(scene,y,z,ru))for(const pay of source.payments){
  const {slotLevel,pool}=pay,n=diceCount(slotLevel),distance=point.centerFt;
  const poolName=pool==='pact'?(ru?'магия договора':'Pact Magic'):(ru?'ячейка':'spell slot');
  const where=y||z?[distance,y,z].join(', '):String(distance);
  actions.push({id:'class:aim:fireball:'+distance+suffix+':'+slotLevel+':'+pool,
   label:point.spellName+' · '+where+(ru?' фт · ':' ft · ')+poolName+' '+slotLevel,
   detail:ru?n+'к6 огнём · ЛОВ, Сл '+source.dc+' · при успехе половина':n+'d6 fire · DEX DC '+source.dc+' · half on success',
   kind:point.casterHit?'danger':'skill',aim:{...point,...pay}});
 }
 for(const [dy,dz] of [[-5,0],[5,0],[0,-5],[0,5]]){
  const side=y+dy,height=z+dz;
  if(Math.max(Math.abs(side),Math.abs(height))>spell.range||positions(scene,side,height,ru).next().done)continue;
  const direction=dy?(ru?'Сместить по Y':'Move on Y'):(ru?'Изменить высоту Z':'Change height Z');
  actions.push({id:'class:aim:offset:'+side+':'+height,label:direction+' · '+(dy?side:height)+(ru?' фт':' ft'),kind:'move'});
 }
 return actions;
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
  const actor=target==='main'?g.enemy!:g.enemy!.minion!;
  const bonus=host.targetSaveBonus({...g,combatTarget:target},'dex')+(aim.cover[target]??0);
  if(!Number.isSafeInteger(bonus))throw new RangeError('Missing Dexterity saving throw');
  const conditions:Condition[]=actor.stunned>0?['Stunned']:[];
  return {target,bonus,conditions,advantage:false,disadvantage:false};
 });
 const rolls=actors.map(a=>{
  const face=rollD20(rng,a.advantage,a.disadvantage);
  const {success,automaticFailure}=resolveSavingThrow(face,a.bonus,dc,'dex',a.conditions);
  return {...a,face,success,automaticFailure};
 });
 const dice=Array.from({length:diceCount(aim.slotLevel)},()=>rollDie(rng,spell.sides));
 const rawDamage=dice.reduce((n,d)=>n+d,0);
 const saves=rolls.map(({target,face,bonus,conditions,success,automaticFailure})=>{
  let damage:number;
  if(target==='self'){
   const evasion=s.classes.some(c=>['rogue','monk'].includes(c.classId)&&c.level>=7);
   damage=resolveSaveDamage({damage:rawDamage,ability:'dex',success,onSuccess:'half',evasion,conditions}).damage;
  }else{
   const defense=(target==='main'?g.enemy!:g.enemy!.minion!)?.actor?.defenses;
   damage=resolveFinalDamage2024({rawDamage,saveForHalfSucceeded:success,immune:defense?.immunities?.includes('fire'),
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
 const notes=[(ru?'Огненный шар · ':'Fireball · ')+b.dice.length+(ru?'к6 = ':'d6 = ')+damage+(ru?' · Сл ':' · DC ')+b.dc+'.'];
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
