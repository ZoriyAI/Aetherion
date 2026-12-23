import type {Game,RNG} from './game.ts';
import type {Action} from './contract.ts';
import type {ClassCharacter} from './classes.ts';
import {detectTrap,disarmTrap,triggerTrap,trapSeverityForLevel,type WorldTrap,type TrapDefense} from './world-physics.ts';
import {modifier,proficiency,conditionEffects,savingThrowBonus} from '../packages/rules-engine/index.ts';
import {visualCheck} from './campaign-environment.ts';
import {campaignMarketCount} from './campaign-market.ts';
import type {Text} from './rules-content.ts';

type Cache=Game['pois'][number];
type TrapHost={
 queue:(g:Game,kind:string,label:Text,dc:number,bonus:number,rng:RNG,advantage?:number)=>void;
 narrate:(g:Game,ru:string,en:string)=>void;
 advance:(g:Game,minutes:number)=>void;
 damage:(g:Game,amount:number,rng:RNG,deferConcentration:(dc:number)=>void)=>void;
 concentrationSave:(g:Game)=>number;
 loseConcentration:(g:Game)=>void;
 milestone:(g:Game,id:string,xp:number)=>void;
 perception:(g:Game)=>number;
 sleightOfHand:(g:Game)=>number;
 dexteritySave:(g:Game)=>number;
 armorClass:(g:Game)=>number;
};
const label=(ru:string,en:string):Text=>({ru,en});
const text=(g:Game,ru:string,en:string)=>g.config.locale==='ru-RU'?ru:en;
const sheet=(g:Game)=>(g as Game&{pilot?:{sheet:ClassCharacter}}).pilot?.sheet;
export type SoloTrapPolicy={source:string;triggerOnDisarmFailure:boolean;defense:{kind:'save';ability:'str'|'dex'|'con'|'int'|'wis'|'cha';dc:number;successDamage:'none'|'half'}|{kind:'attack';bonus:number}};
type AuthoredTrap=WorldTrap&{soloPolicy?:SoloTrapPolicy};
export function setSoloTrapPolicy(g:Game,poiId:string,policy:SoloTrapPolicy){
 const poi=g.pois.find(p=>p.id===poiId),trap=poi&&bladeTrap(poi,g.hero.level);if(!poi||!trap)throw new RangeError('Unknown authored trap');
 if(!policy.source?.trim()||typeof policy.triggerOnDisarmFailure!=='boolean')throw new RangeError('Trap policy requires source and failure trigger');
 if(policy.defense.kind==='save'){if(!['str','dex','con','int','wis','cha'].includes(policy.defense.ability)||!Number.isFinite(policy.defense.dc)||policy.defense.dc<0||!['none','half'].includes(policy.defense.successDamage))throw new RangeError('Invalid authored trap save');}
 else if(policy.defense.kind!=='attack'||!Number.isFinite(policy.defense.bonus))throw new RangeError('Invalid authored trap attack');
 poi.bladeTrap={...trap,soloPolicy:structuredClone(policy)} as AuthoredTrap;
}
function policyFor(trap:WorldTrap):SoloTrapPolicy{return (trap as AuthoredTrap).soloPolicy??{source:'authored cache blade',triggerOnDisarmFailure:false,defense:{kind:'save',ability:'dex',dc:trap.detectDC,successDamage:'none'}};}
function queueTrapDefense(g:Game,poi:Cache,rng:RNG,h:TrapHost){
 const trap=poi.bladeTrap!,policy=policyFor(trap),d=policy.defense;poi.bladeTrap={...trap,armed:false,detected:true};
 if(d.kind==='attack')h.queue(g,'trap-attack:'+poi.id,label('Ловушка · бросок атаки','Trap · attack roll'),h.armorClass(g),d.bonus,rng);
 else {
  const s=sheet(g),bonus=d.ability==='dex'?h.dexteritySave(g):savingThrowBonus(g.hero.stats[d.ability],g.hero.level,Boolean(s?.savingThrows.includes(d.ability)),g.hero.exhaustion);
  const incapacitated=conditionEffects(g.hero.conditions as Parameters<typeof conditionEffects>[0],g.hero.exhaustion).incapacitated;
  const advantage=d.ability==='dex'&&Boolean(s?.classes.some(c=>c.classId==='barbarian'&&c.level>=2))&&!incapacitated,disadvantage=d.ability==='dex'&&g.hero.conditions.includes('Restrained');
  h.queue(g,'trap-save:'+poi.id,label('Ловушка · спасбросок '+d.ability.toUpperCase(),'Trap · '+d.ability.toUpperCase()+' saving throw'),d.dc,bonus,rng,advantage?(disadvantage?0:1):disadvantage?-1:0);
 }
}

/** Existing cache hazard: its scene DC and nuisance tier remain adventure data.
 * SRD 5.2 p94 supplies the thieves' tools disarm DC; no XP for finding/disarming. */
export function bladeTrap(poi:Cache,level:number):WorldTrap|undefined {
 if(poi.kind!=='loot'||!poi.id.endsWith(':cache'))return;
 return poi.bladeTrap??{id:poi.id+':blade',severity:'nuisance',level,
  detectDC:poi.activeDC,disarmDC:15,trigger:'open',resets:false,armed:true,detected:false,
  disarmSkills:['thieves-tools'],damageDice:Number(trapSeverityForLevel(level).nuisanceDice.split('d')[0])};
}
export function noticeBladeTrap(g:Game,poi:Cache,total:number){
 if(!g.config.strictDnd2024||poi.state==='resolved')return;
 const trap=bladeTrap(poi,g.hero.level);if(!trap)return;
 poi.bladeTrap=detectTrap(trap,total);
 if(poi.bladeTrap.detected&&poi.state==='hidden')poi.state='noticed';
}
function ownsTools(g:Game){return campaignMarketCount(g,'thieves-tools')>0||Number.isSafeInteger(g.inventory['thieves-tools'])&&g.inventory['thieves-tools']>0;}
function toolProficiency(g:Game){const s=sheet(g);return Boolean(s?.toolProficiencies.includes('thieves-tools')||s?.classes.some(c=>c.classId==='rogue'));}
function skillProficiency(g:Game){return Boolean(g.hero.skillProficiencies?.includes('sleightOfHand')??sheet(g)?.skillProficiencies.includes('sleightOfHand'));}
export function bladeTrapActions(g:Game):Action[]{
 if(!g.config.strictDnd2024)return[];
 const result:Action[]=[];
 for(const poi of g.pois.filter(p=>p.node===g.node&&p.state==='noticed')){
  const trap=bladeTrap(poi,g.hero.level);if(!trap?.armed)continue;
  const title=text(g,poi.title.ru,poi.title.en);
  if(!trap.detected)result.push({id:'trap-search:'+poi.id,label:text(g,'Осмотреть на ловушки: ','Search for traps: ')+title,kind:'skill',detail:text(g,'Поиск · Мудрость (Восприятие). Осмотр не открывает тайник.','Search · Wisdom (Perception). Inspecting does not open the cache.')});
  else if(ownsTools(g))result.push({id:'trap-disarm:'+poi.id,label:text(g,'Обезвредить лезвие: ','Disarm blade trap: ')+title,kind:'skill',detail:text(g,'Использование · Ловкость с воровскими инструментами · СЛ ','Utilize · Dexterity with thieves’ tools · DC ')+trap.disarmDC});
 }
 return result;
}
export function bladeCacheDetail(g:Game,poi:Cache):string|undefined {
 if(!g.config.strictDnd2024)return;
 const trap=bladeTrap(poi,g.hero.level);if(!trap)return;
 if(!trap.armed)return text(g,'Лезвие не взведено. Можно забрать содержимое.','The blade is not armed. You can collect the contents.');
 if(trap.detected)return text(g,'Обнаружено взведённое лезвие. Открытие запускает ловушку.','An armed blade is detected. Opening triggers the trap.')+(ownsTools(g)?'':text(g,' Для обезвреживания нужны воровские инструменты; наличие не подтверждено.',' Disarming requires thieves’ tools; possession is not established.'));
 return text(g,'Открыть тайник. Его безопасность ещё не проверена.','Open the cache. Its safety has not been established.');
}
export function beginBladeTrapAction(g:Game,id:string,rng:RNG,h:TrapHost):boolean {
 if(!g.config.strictDnd2024)return false;
 const operation=id.startsWith('trap-search:')?'search':id.startsWith('trap-disarm:')?'disarm':id.startsWith('poi:')?'open':null;
 if(!operation)return false;
 const poi=g.pois.find(p=>p.id===id.slice(operation==='search'?12:operation==='disarm'?12:4)&&p.node===g.node&&p.state==='noticed');
 if(!poi)return false;
 const trap=bladeTrap(poi,g.hero.level);if(!trap)return false;
 poi.bladeTrap=trap;
 if(operation==='search'){
  h.queue(g,'trap-search:'+poi.id,label(g.config.heroName+' · Поиск ловушек · Мудрость (Восприятие)',g.config.heroName+' · Search for traps · Wisdom (Perception)'),trap.detectDC,h.perception(g),rng,visualCheck(g).disadvantage||g.hero.conditions.includes('Poisoned')?-1:0);
 }else if(operation==='disarm'){
  if(!trap.armed||!trap.detected||!ownsTools(g))throw new RangeError('Trap disarm unavailable');
  // SRD 5.2 p93: tool proficiency supplies PB once; a relevant trained skill
  // also grants Advantage. Skill Expertise is retained without adding PB twice.
  const base=modifier(g.hero.stats.dex)-2*g.hero.exhaustion;
  const bonus=Math.max(h.sleightOfHand(g),base+(toolProficiency(g)?proficiency(g.hero.level):0));
  const poisoned=g.hero.conditions.includes('Poisoned');
  const advantage=toolProficiency(g)&&skillProficiency(g);
  h.queue(g,'trap-disarm:'+poi.id,label(g.config.heroName+' · Обезвреживание лезвия · Ловкость, воровские инструменты',g.config.heroName+' · Disarm blade trap · Dexterity, thieves’ tools'),trap.disarmDC,bonus,rng,advantage?(poisoned?0:1):poisoned?-1:0);
 }else if(trap.armed){
  // Opening is the authored trigger. Commit only the required save now;
  // damage is generated after the save has been revealed and accepted.
  h.advance(g,.1);
  queueTrapDefense(g,poi,rng,h);
  h.narrate(g,'Открытие тайника запускает лезвие. Сделайте спасбросок Ловкости. Содержимое пока не забрано.','Opening the cache releases the blade. Make a Dexterity saving throw. The contents have not been collected.');
 }else {
  poi.state='resolved';g.inventory.potion=(g.inventory.potion||0)+1;
  h.milestone(g,'poi:'+poi.id,30);
  h.narrate(g,'Вы забираете зелье из тайника. Лезвие не срабатывает.','You collect the potion from the cache. The blade does not trigger.');
 }
 return true;
}
export function resolveBladeTrap(g:Game,kind:string,total:number,success:boolean,rng:RNG,h:TrapHost):boolean {
 if(!g.config.strictDnd2024||!/^trap-(search|disarm|save|attack|concentration):/.test(kind))return false;
 const poi=g.pois.find(p=>p.id===kind.slice(kind.indexOf(':')+1));
 if(!poi||poi.state==='resolved'||!poi.bladeTrap)throw new RangeError('Pending trap identity is unavailable');
 if(kind.startsWith('trap-concentration:')){
  if(!success)h.loseConcentration(g);
  h.narrate(g,success?'После урона от лезвия вы сохраняете Концентрацию.':'После урона от лезвия Концентрация потеряна.',success?'You maintain Concentration after the blade damage.':'Concentration breaks after the blade damage.');
 }else if(kind.startsWith('trap-search:')){
  noticeBladeTrap(g,poi,total);h.advance(g,.1);
  h.narrate(g,success?'Вы обнаружили взведённое лезвие в тайнике. Осмотр не запустил механизм.':'Осмотр не обнаружил ловушку. Это не подтверждает безопасность тайника.',success?'You discover an armed blade in the cache. Inspecting did not trigger it.':'Your search reveals no trap. This does not establish that the cache is safe.');
 }else if(kind.startsWith('trap-disarm:')){
  const result=disarmTrap(poi.bladeTrap,'thieves-tools',total);if(!result.attempted)throw new RangeError('Pending trap is no longer disarmable');
  poi.bladeTrap=result.trap;h.advance(g,.1);
  if(!result.success&&policyFor(poi.bladeTrap).triggerOnDisarmFailure){queueTrapDefense(g,poi,rng,h);h.narrate(g,'Неудачное обезвреживание запускает ловушку. Требуется отдельный защитный бросок.','Failed disarming triggers this trap. Resolve its separate defense roll.');return true;}
  h.narrate(g,result.success?'Вы обезвредили лезвие. Содержимое тайника ещё не забрано.':'Лезвие осталось взведённым. Тайник не открыт; ловушка не сработала.',result.success?'You disarm the blade. The cache contents remain uncollected.':'The blade remains armed. The cache is unopened; the trap did not trigger.');
 }else {
  const faces:number[]=[];
  const policy=policyFor(poi.bladeTrap),d=policy.defense,s=sheet(g),effects=conditionEffects(g.hero.conditions as Parameters<typeof conditionEffects>[0],g.hero.exhaustion),evasion=Boolean(s?.classes.some(c=>['rogue','monk'].includes(c.classId)&&c.level>=7));
  const defense:TrapDefense=d.kind==='attack'?{kind:'attack',face:g.lastRoll!.face,bonus:d.bonus,armorClass:g.lastRoll!.dc}:{kind:'save',ability:d.ability,dc:d.dc,total,evasion,incapacitated:effects.incapacitated,successDamage:d.successDamage};
  const outcome=triggerTrap({...poi.bladeTrap,armed:true},poi.bladeTrap.trigger,(lo,hi)=>{const face=rng(lo,hi);faces.push(face);return face;},defense),damage=outcome.damage;
  const avoided=damage===0;
  if(g.lastRoll){g.lastRoll.dice=faces.map(value=>({sides:10,value}));g.lastRoll.dicePurposes=faces.map(()=>'damage');}
  const detail=faces.length?`${faces.length}d10 [${faces.join(', ')}] = ${damage}`:'';
  h.narrate(g,avoided?'Вы уклонились от лезвия. Одноразовый механизм больше не взведён. Содержимое осталось в тайнике.':'Лезвие наносит рубящий урон: '+detail+'. Одноразовый механизм больше не взведён.',avoided?'You avoid the blade. The one-use mechanism is no longer armed. The contents remain in the cache.':'The blade deals Slashing damage: '+detail+'. The one-use mechanism is no longer armed.');
  if(damage>0)h.damage(g,damage,rng,dc=>{
   h.queue(g,'trap-concentration:'+poi.id,label(g.config.heroName+' · Концентрация · спасбросок Телосложения',g.config.heroName+' · Concentration · Constitution saving throw'),dc,h.concentrationSave(g),rng);
   g.gm+=' '+text(g,'Сделайте спасбросок Телосложения для сохранения Концентрации.','Make a Constitution saving throw to maintain Concentration.');
   g.chronicle.push(g.gm);
  });
 }
 return true;
}
