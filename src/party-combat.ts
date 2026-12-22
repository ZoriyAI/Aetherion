/** JSON encounter reducer. The room repository owns locking, window deadlines and replay IDs.
 * RAW 2024: https://www.dndbeyond.com/sources/dnd/br-2024/rules-glossary
 * https://www.dndbeyond.com/spells/2619072-counterspell
 * https://www.dndbeyond.com/spells/2619019-shield
 */
import type {Session} from './session.ts';
import type {RNG} from './game.ts';
import {spendClassResource,type Ability} from './classes.ts';
import {CombatTurnEngine,createCombatState,makeCombatant,combatDodgeBenefits,type CombatState,type CombatAdapters} from '../packages/rules-engine/combat.ts';
import {attackAdvantage,conditionEffects,modifier,movementSpeed,resolveAttack,resolveSavingThrow,rollD20,rollDice,type Condition} from '../packages/rules-engine/index.ts';
import {applyDamage,type DamageType} from '../packages/rules-engine/damage.ts';
import {cryptoRng} from '../packages/rules-engine/dice.ts';
import {beginSpellCast,completeSpellCast,openCounterspellWindow,resolveCounterspellWindow,rollHealingSpell,type SpellTurnState,type SpellPayment} from '../packages/rules-engine/spells.ts';
import {PARTY_SPELLS,partyHeroProfile,type PartyProfile,type PartyWeapon,type PartyBardicInspiration,type InspiredSession} from './party-combat-rules.ts';
type Choice={id:string;label:string};
type Attack={kind:'attack';from:string;to:string;weapon:PartyWeapon;face?:number;shieldChecked?:boolean;spellId?:string;inspirationChecked?:boolean;inspirationBonus?:number};
type DeathRoll={kind:'death-roll';from:string;face:number;previous:{success:number;failure:number};inspirationChecked?:boolean;inspirationBonus?:number};
type Effect=Attack|DeathRoll|{kind:'cast';from:string;to:string;spellId:string;stage?:'effect';shieldChecked?:boolean}|{kind:'move';from:string;to:number;opportunityChecked?:string[]}|{kind:'ready';from:string;trigger:string}|{kind:'enemy-action';from:string;to:string}|{kind:'end';from:string};
export type PartyD20Result={actorId:string;kind:'attack'|'death-save';face:number;bonus:number;total:number;success:boolean;bardicBonus?:number};
export type PartyCombat={schemaVersion:1;lastRoll?:PartyD20Result;state:CombatState;profiles:Record<string,PartyProfile>;positions:Record<string,number>;players:string[];startedAtMinute?:number;inspiration?:Record<string,PartyBardicInspiration>;queue:Effect[];casts:Record<string,SpellTurnState>;shields:string[];slow:Record<string,string>;guiding:Record<string,{from:string;turn:number}>;mockery:Record<string,{from:string;turn:number}>;window?:{id:string;trigger:string;eligible:string[];options:Record<string,Choice[]>};log:string[];outcome?:'won'|'lost'};
const activeId=(c:PartyCombat)=>c.state.initiative[c.state.activeIndex].actorId;
const distance=(c:PartyCombat,a:string,b:string)=>Math.abs(c.positions[a]-c.positions[b]);
const text=(g:Session|undefined,ru:string,en:string)=>g?.config.locale==='en-US'?en:ru;
const say=(c:PartyCombat,ru:string,en:string,actors:Record<string,Session>)=>c.log.push(text(actors[c.players[0]],ru,en));
const alive=(c:PartyCombat,id:string)=>!c.state.actors[id].dead&&c.state.actors[id].hp>0;
const opposing=(c:PartyCombat,a:string,b:string)=>c.state.actors[a].side!==c.state.actors[b].side;
const canReact=(c:PartyCombat,id:string)=>alive(c,id)&&c.state.actors[id].reactionAvailable&&conditionEffects(c.state.actors[id].conditions,c.state.actors[id].exhaustion).canReact;
function run(c:PartyCombat,rng:RNG,operation:(e:CombatTurnEngine)=>void){
 const adapters:CombatAdapters={
  attack:ctx=>{const to=ctx.targetId!;const payload=ctx.payload as {dagger?:boolean;melee?:boolean}|undefined;const weapon=structuredClone(payload?.dagger?c.profiles[ctx.actor.id].dagger:c.profiles[ctx.actor.id].weapon);if(payload?.melee){weapon.ranged=false;weapon.range=5;weapon.longRange=5;}c.queue.unshift({kind:'attack',from:ctx.actor.id,to,weapon});return {kind:'party-attack-pending',detail:{targetId:to}};},
  magic:ctx=>({kind:'party-spell-admitted',detail:ctx.payload??null}),
 };
 const e=new CombatTurnEngine(c.state,rng,adapters);operation(e);c.state=e.snapshot();
}
function slot(c:PartyCombat,id:string,minimum:number):Extract<SpellPayment,{kind:'slot'}>|undefined{
 if(c.state.slotSpentBy.includes(id)||c.casts[id]?.pendingCast?.payment.kind==='slot')return;
 const p=c.profiles[id],index=p.standardSlots.findIndex((n,i)=>i+1>=minimum&&n>0);
 if(index>=0)return {kind:'slot',level:index+1,pool:'standard'};
 if(p.pact.level>=minimum&&p.pact.remaining>0)return {kind:'slot',level:p.pact.level,pool:'pact'};
}
function spellsAllowed(c:PartyCombat,actors:Record<string,Session>,id:string){
 const g=actors[id];return !g||!g.flags.some(v=>['antimagic','emp_antimagic'].includes(v))&&!g.pilot!.sheet.active.rage;
}
function spellState(c:PartyCombat,actors:Record<string,Session>,id:string):SpellTurnState{
 const a=c.state.actors[id],p=c.profiles[id],current=activeId(c)===id;
 return {actorId:id,actionsRemaining:current&&c.state.ledger.action===null?1:0,bonusActionAvailable:current&&c.state.ledger.bonusAction===null,reactionAvailable:a.reactionAvailable,standardSlots:Array.from({length:9},(_,i)=>p.standardSlots[i]??0),pactSlots:{...p.pact},slotSpentOnTurn:c.state.slotSpentBy.includes(id)?String(c.state.turn):null,conditions:a.conditions,exhaustion:a.exhaustion,raging:actors[id]?.pilot?.sheet.active.rage??false,pendingCast:null};
}
function writeSpell(c:PartyCombat,id:string,s:SpellTurnState){
 c.profiles[id].standardSlots=s.standardSlots.slice(0,c.profiles[id].standardSlots.length);c.profiles[id].pact={...s.pactSlots};
 if(s.slotSpentOnTurn===String(c.state.turn)&&!c.state.slotSpentBy.includes(id))c.state.slotSpentBy.push(id);
}
function sync(c:PartyCombat,actors:Record<string,Session>){
 for(const id of c.players){const g=actors[id],a=c.state.actors[id];g.hero.hp=a.hp;g.hero.conditions=[...a.conditions];g.death={...a.death};g.reactionUsed=!a.reactionAvailable;g.ready=!!a.readied;
  const inspired=g as InspiredSession,token=inspirationToken(c,id);if(token)inspired.partyBardicInspiration=structuredClone(token);else delete inspired.partyBardicInspiration;
  g.minutes=Math.max(g.minutes,combatMinute(c));
  const p=c.profiles[id];g.pilot!.sheet.slots.standard=[...p.standardSlots];g.pilot!.sheet.slots.pact.remaining=p.pact.remaining;g.pilot!.sheet.slotUsedThisTurn=c.state.slotSpentBy.includes(id);g.pilot!.sheet.conditions=[...a.conditions];
 }
}
function open(c:PartyCombat,actors:Record<string,Session>,rng:RNG,trigger:string,options:Record<string,Choice[]>,opportunity?:{moverId:string;attackerId:string;to:number}){
 const eligible=Object.keys(options);if(!eligible.length)return false;
 let id='';run(c,rng,e=>{id=opportunity?e.openOpportunityWindow({moverId:opportunity.moverId,attackerId:opportunity.attackerId,distanceBefore:distance(c,opportunity.moverId,opportunity.attackerId),distanceAfter:Math.abs(opportunity.to-c.positions[opportunity.attackerId]),reach:5,canSeeMover:!c.state.actors[opportunity.attackerId].conditions.includes('Blinded')&&!c.state.actors[opportunity.moverId].conditions.includes('Invisible'),movement:'speed'})??'':e.openReactionWindow(trigger,eligible,trigger==='ready_trigger'?'after':'before');});
 if(!id)return false;c.window={id,trigger,eligible,options};say(c,'Окно реакции: '+trigger,'Reaction window: '+trigger,actors);return true;
}
function damage(c:PartyCombat,actors:Record<string,Session>,from:string,to:string,amount:number,type:DamageType,critical:boolean,rng:RNG){
 const a=c.state.actors[to],g=actors[to],p=c.profiles[to];
 const result=applyDamage({target:{hp:a.hp,maxHp:a.maxHp,tempHP:g?.tempHP??0,death:a.death,stable:a.stable,dead:a.dead,concentrating:!!a.concentrating,level:p.level,partySize:c.players.length},components:[{type,amount}],defenses:{resistances:p.resistances},critical,strictDnd2024:g?.config.strictDnd2024===true});
 a.hp=result.target.hp;a.death=result.target.death;a.stable=result.target.stable;a.dead=result.target.dead||(a.side==='enemy'&&a.hp===0);
 if(g)g.tempHP=result.target.tempHP;
 if(a.hp===0){a.conditions=[...new Set([...a.conditions,'Unconscious' as Condition,'Prone' as Condition])];a.concentrating=null;a.readied=null;}
 else if(result.concentration.required){const face=rollD20(rng);if(face+p.conSave<result.concentration.dc!){a.concentrating=null;a.readied=null;}}
 say(c,`${c.profiles[from].name} → ${p.name}: ${result.damage} урона.`,`${c.profiles[from].name} → ${p.name}: ${result.damage} damage.`,actors);
}
function finish(c:PartyCombat,actors:Record<string,Session>){
 if(Object.values(c.state.actors).filter(a=>a.side==='enemy').every(a=>a.hp===0||a.dead)){c.outcome='won';say(c,'Противники повержены.','The enemies are defeated.',actors);}
 else if(c.players.every(id=>c.state.actors[id].dead)){c.outcome='lost';say(c,'Группа погибла.','The party has fallen.',actors);}
 // An unconscious party continues death saves; zero HP alone is not an invented death result.
 if(c.outcome){c.queue=[];c.window=undefined;c.state.windows=[];}
}
function canSee(c:PartyCombat,observer:string,target:string){return !c.state.actors[observer].conditions.includes('Blinded')&&!c.state.actors[target].conditions.includes('Invisible');}

function combatMinute(c:PartyCombat){return (c.startedAtMinute??0)+(c.state.round-1)/10;}
function inspirationToken(c:PartyCombat,id:string){const token=c.inspiration?.[id];return token&&token.expiresAtMinute>combatMinute(c)?token:undefined;}
function canPerceiveInspiration(c:PartyCombat,recipient:string,bard:string){const target=c.state.actors[recipient];return (!target.conditions.includes('Blinded')&&!c.state.actors[bard].conditions.includes('Invisible'))||!target.conditions.includes('Deafened');}
function inspirationWindow(c:PartyCombat,actors:Record<string,Session>,rng:RNG,id:string,effect:Attack|DeathRoll){
 const token=inspirationToken(c,id);if(!token||!actors[id]||c.state.actors[id].dead)return false;
 c.queue.unshift(effect);
 return open(c,actors,rng,'bardic_inspiration',{[id]:[{id:'bardic-inspiration',label:text(actors[id],`Вдохновение барда: добавить d${token.sides} после провала · без реакции`,`Bardic Inspiration: add d${token.sides} after failure · no Reaction`)}]});
}
function deathRoll(c:PartyCombat,actors:Record<string,Session>,effect:DeathRoll,rng:RNG){
 const a=c.state.actors[effect.from];
 if(!effect.inspirationChecked){effect.inspirationChecked=true;if(inspirationWindow(c,actors,rng,effect.from,effect))return;}
 const total=effect.face-2*a.exhaustion+(effect.inspirationBonus??0),success=effect.face!==1&&total>=10;
 c.lastRoll={actorId:effect.from,kind:'death-save',face:effect.face,bonus:-2*a.exhaustion,total,success,...(effect.inspirationBonus?{bardicBonus:effect.inspirationBonus}:{})};
 a.death={success:Math.min(3,effect.previous.success+(success?1:0)),failure:Math.min(3,effect.previous.failure+(success?0:effect.face===1?2:1))};
 a.stable=a.death.success>=3;a.dead=a.death.failure>=3;
}
function startTurn(c:PartyCombat,actors:Record<string,Session>,rng:RNG,ender?:string){
 const index=ender===undefined?c.state.activeIndex:(c.state.activeIndex+1)%c.state.initiative.length,id=c.state.initiative[index].actorId;
 const previous=structuredClone(c.state.actors[id]);
 run(c,rng,e=>{if(ender!==undefined)e.endTurn(ender);e.startTurn();});
 const event=c.state.events.findLast(e=>e.turn===c.state.turn&&e.actorId===id&&e.kind==='death-save');
 const detail=event?.detail as {face:number;revived:boolean}|undefined;
 if(detail)c.lastRoll={actorId:id,kind:'death-save',face:detail.face,bonus:-2*previous.exhaustion,total:detail.face-2*previous.exhaustion,success:detail.face===20||detail.face!==1&&detail.face-2*previous.exhaustion>=10};
 if(detail&&!detail.revived&&detail.face-2*previous.exhaustion<10&&inspirationToken(c,id)){
  const a=c.state.actors[id];a.death={...previous.death};a.dead=previous.dead;a.stable=previous.stable;
  c.queue.unshift({kind:'death-roll',from:id,face:detail.face,previous:{...previous.death}});
 }
}

function attackRoll(c:PartyCombat,actors:Record<string,Session>,effect:Attack,rng:RNG){
 const {from,to,weapon}=effect;if(!alive(c,from)||c.state.actors[to].dead)return;
 const a=c.state.actors[from],b=c.state.actors[to],d=distance(c,from,to);if(d>weapon.longRange)return;
 if(effect.face===undefined){const advantage=attackAdvantage(a.conditions,b.conditions,{distanceFeet:d});const nearEnemy=weapon.ranged&&Object.values(c.state.actors).some(v=>v.side!==a.side&&alive(c,v.id)&&distance(c,from,v.id)<=5&&canSee(c,v.id,from));
  effect.face=rollD20(rng,advantage.advantage||!!c.guiding[to],advantage.disadvantage||combatDodgeBenefits(b,canSee(c,to,from)).attackDisadvantage||d>weapon.range||nearEnemy||!!c.mockery[from]);
  delete c.guiding[to];delete c.mockery[from];
 }
 const hit=resolveAttack(effect.face,weapon.bonus+(effect.inspirationBonus??0),c.profiles[to].ac+(c.shields.includes(to)?5:0),{targetConditions:b.conditions,distanceFeet:d});
 c.lastRoll={actorId:from,kind:'attack',face:effect.face,bonus:weapon.bonus,total:hit.total,success:hit.hit,...(effect.inspirationBonus?{bardicBonus:effect.inspirationBonus}:{})};
 if(!hit.hit&&!effect.inspirationChecked){effect.inspirationChecked=true;if(inspirationWindow(c,actors,rng,from,effect))return;}
 if(hit.hit&&!effect.shieldChecked){effect.shieldChecked=true;c.queue.unshift(effect);if(shieldWindow(c,actors,rng,to,'attack_hit'))return;c.queue.shift();}
 const final=resolveAttack(effect.face,weapon.bonus+(effect.inspirationBonus??0),c.profiles[to].ac+(c.shields.includes(to)?5:0),{targetConditions:b.conditions,distanceFeet:d});
 if(final.hit){damage(c,actors,from,to,Math.max(0,rollDice(rng,weapon.count*(final.critical?2:1),weapon.sides)+weapon.flat),weapon.type,final.critical,rng);
  if(effect.spellId==='guiding-bolt')c.guiding[to]={from,turn:c.state.turn};
  if(effect.spellId==='ray-of-frost'){if(!c.slow[to])b.speed=Math.max(0,b.speed-10);c.slow[to]=from;}
 }else say(c,`${c.profiles[from].name}: промах (${final.total}).`,`${c.profiles[from].name}: miss (${final.total}).`,actors);
}
function shieldWindow(c:PartyCombat,actors:Record<string,Session>,rng:RNG,to:string,trigger:string){
 if(!actors[to]||!canReact(c,to)||!c.profiles[to].spells.shield||!slot(c,to,1)||!spellsAllowed(c,actors,to))return false;
 return open(c,actors,rng,trigger,{[to]:[{id:'shield',label:text(actors[to],'Щит · реакция, ячейка ≥ 1, +5 КД','Shield · reaction, slot ≥ 1, +5 AC')}]});
}
function casting(c:PartyCombat,actors:Record<string,Session>,effect:Extract<Effect,{kind:'cast'}>,rng:RNG){
 const {from,to,spellId}=effect,spell=PARTY_SPELLS[spellId];
 if(effect.stage!=='effect'){
  effect.stage='effect';c.queue.unshift(effect);
  const options:Record<string,Choice[]>={};for(const id of c.players)if(opposing(c,id,from)&&canReact(c,id)&&canSee(c,id,from)&&distance(c,id,from)<=60&&c.profiles[id].spells.counterspell&&slot(c,id,3)&&spellsAllowed(c,actors,id))options[id]=[{id:'counterspell',label:text(actors[id],'Контрзаклинание · реакция, ячейка ≥ 3','Counterspell · reaction, slot ≥ 3')}];
  if(open(c,actors,rng,'spell_cast',options))return;c.queue.shift();
 }
 const cast=c.casts[from];if(!cast)return;
 if(!alive(c,from)){delete c.casts[from];return;}
 if(spellId==='magic-missile'&&!effect.shieldChecked){effect.shieldChecked=true;c.queue.unshift(effect);if(shieldWindow(c,actors,rng,to,'magic_missile'))return;c.queue.shift();}
 const resolved=completeSpellCast(cast,cast.pendingCast!.castId,'resolved');writeSpell(c,from,resolved.state);delete c.casts[from];
 const slotLevel=resolved.cast.payment.kind==='slot'?resolved.cast.payment.level:0;
 const scale=c.profiles[from].level>=17?4:c.profiles[from].level>=11?3:c.profiles[from].level>=5?2:1;
 const count=spell.level?spell.dice+(spell.upcast??0)*(slotLevel-spell.level):spell.dice*scale;
 const castingProfile=c.profiles[from].spells[spellId];
 c.queue.unshift({kind:'ready',from,trigger:`spell:${from}`});
 if(spell.kind==='attack'){
  const beam=spellId==='eldritch-blast';for(let i=0;i<(beam?scale:1);i++)c.queue.unshift({kind:'attack',from,to,spellId,weapon:{name:spell.en,count:beam?1:count,sides:spell.sides,flat:0,bonus:castingProfile.bonus,range:spell.range,longRange:spell.range,type:spell.type,ranged:true}});
 }else if(spell.kind==='heal'){
  const result=rollHealingSpell(spellId as 'healing-word'|'cure-wounds',slotLevel,castingProfile.dc-8-(2+Math.floor((c.profiles[from].level-1)/4)),rng),a=c.state.actors[to];
  if(!a.dead){a.hp=Math.min(a.maxHp,a.hp+result.amount);if(a.hp>0){a.death={success:0,failure:0};a.stable=false;a.conditions=a.conditions.filter(v=>v!=='Unconscious');}}
  say(c,`${c.profiles[from].name}: ${spell.ru}, ${result.amount} ХП.`,`${c.profiles[from].name}: ${spell.en}, ${result.amount} HP.`,actors);
 }else if(spell.kind==='auto'){
  if(!c.shields.includes(to)){const dart=rollDice(rng,1,4)+1;damage(c,actors,from,to,dart*count,spell.type,false,rng);}else say(c,'Щит поглотил волшебные стрелы.','Shield blocked Magic Missile.',actors);
 }else if(spell.kind==='save'){
  const a=c.state.actors[to],face=rollD20(rng,spell.ability==='dex'&&combatDodgeBenefits(a,true).dexteritySaveAdvantage,spell.ability==='dex'&&a.conditions.includes('Restrained'));
  const save=resolveSavingThrow(face,c.profiles[to].saves[spell.ability!],castingProfile.dc,spell.ability!,a.conditions);
  const amount=rollDice(rng,count,spell.sides);damage(c,actors,from,to,save.success?(spell.half?Math.floor(amount/2):0):amount,spell.type,false,rng);
  if(!save.success&&spellId==='vicious-mockery')c.mockery[to]={from,turn:c.state.turn};
 }
}
function startCast(c:PartyCombat,actors:Record<string,Session>,from:string,to:string,spellId:string,rng:RNG){
 const spell=PARTY_SPELLS[spellId],payment=spell.level?slot(c,from,spell.level):{kind:'slotless' as const};if(!payment)throw new RangeError('No legal spell payment');
 const state=beginSpellCast(spellState(c,actors,from),{castId:`cast:${c.state.turn}:${c.state.events.length+1}:${from}`,turnId:String(c.state.turn),spellId,spellLevel:spell.level,cost:spell.cost,payment,components:spell.components});
 run(c,rng,e=>{if(spell.cost==='bonusAction')e.bonusAction(from,spellId,{payload:{spellId,to}});else e.takeAction(from,{action:'Magic',slotSpent:false,payload:{spellId,to},verbal:spell.components.includes('V')});});
 c.casts[from]=state;c.queue.unshift({kind:'cast',from,to,spellId});
}
function move(c:PartyCombat,actors:Record<string,Session>,effect:Extract<Effect,{kind:'move'}>,rng:RNG){
 if(!alive(c,effect.from))return;
 const from=effect.from,checked=effect.opportunityChecked??=[];
 for(const id of Object.keys(c.state.actors))if(opposing(c,id,from)&&!checked.includes(id)&&canReact(c,id)&&distance(c,from,id)<=5&&Math.abs(effect.to-c.positions[id])>5&&!c.state.actors[from].disengaged&&canSee(c,id,from)){
  checked.push(id);c.queue.unshift(effect);
  const opts={[id]:[{id:'opportunity',label:text(actors[id],'Провоцированная атака · реакция','Opportunity Attack · reaction')}]};
  if(open(c,actors,rng,'opportunity_attack',opts,{moverId:from,attackerId:id,to:effect.to})){
   if(!actors[id])respond(c,actors,id,'opportunity',rng);return;
  }c.queue.shift();
 }
 const feet=Math.abs(effect.to-c.positions[from]);run(c,rng,e=>e.move(from,{feet}));c.positions[from]=effect.to;
 c.queue.unshift({kind:'ready',from,trigger:`movement:${from}`});
}
function ready(c:PartyCombat,actors:Record<string,Session>,effect:Extract<Effect,{kind:'ready'}>,rng:RNG){
 const options:Record<string,Choice[]>={};for(const id of c.players){const a=c.state.actors[id];if(a.readied?.trigger===effect.trigger&&canReact(c,id)&&canSee(c,id,effect.from)&&distance(c,id,effect.from)<=c.profiles[id].dagger.longRange)options[id]=[{id:'ready',label:text(actors[id],'Выполнить подготовленную атаку · реакция','Release readied attack · reaction')}];}
 // The underlying engine matches the concrete perceivable trigger, retained for resolution.
 if(open(c,actors,rng,effect.trigger,options))c.window!.trigger='ready_trigger';
}
function nextTurn(c:PartyCombat,actors:Record<string,Session>,rng:RNG,id:string){
 for(const [target,entry] of Object.entries(c.guiding))if(entry.from===id&&entry.turn!==c.state.turn)delete c.guiding[target];
 for(const [target,entry] of Object.entries(c.mockery))if(entry.from===id&&entry.turn!==c.state.turn)delete c.mockery[target];
 startTurn(c,actors,rng,id);
 const next=activeId(c);c.shields=c.shields.filter(v=>v!==next);
 for(const [target,source] of Object.entries(c.slow))if(source===next){delete c.slow[target];c.state.actors[target].speed=actors[target]?.pilot!.sheet.originMechanics.speedFt??30;}
 const a=c.state.actors[next];a.speed=(actors[next]?.pilot!.sheet.originMechanics.speedFt??30)-(c.slow[next]?10:0);
 say(c,`Ход: ${c.profiles[next].name}.`,`Turn: ${c.profiles[next].name}.`,actors);
}
function pump(c:PartyCombat,actors:Record<string,Session>,rng:RNG){
 while(!c.window&&!c.outcome){
  finish(c,actors);if(c.outcome)break;
  const effect=c.queue.shift();if(effect){
   if(effect.kind==='death-roll')deathRoll(c,actors,effect,rng);
   else if(effect.kind==='attack'){attackRoll(c,actors,effect,rng);if(!c.window)c.queue.unshift({kind:'ready',from:effect.from,trigger:`attack:${effect.from}`});}
   else if(effect.kind==='cast')casting(c,actors,effect,rng);
   else if(effect.kind==='move')move(c,actors,effect,rng);
   else if(effect.kind==='ready')ready(c,actors,effect,rng);
   else if(effect.kind==='end')nextTurn(c,actors,rng,effect.from);
   else if(alive(c,effect.from)&&alive(c,effect.to)){
    if(c.profiles[effect.from].spells['magic-missile'])startCast(c,actors,effect.from,effect.to,slot(c,effect.from,1)?'magic-missile':'fire-bolt',rng);
    else {run(c,rng,e=>{e.takeAction(effect.from,{action:'Attack'});e.attack(effect.from,effect.to,{});});}
   }
   continue;
  }
  const id=activeId(c),a=c.state.actors[id];
  if(c.players.includes(id))break;
  if(!alive(c,id)){nextTurn(c,actors,rng,id);continue;}
  const targets=c.players.filter(p=>!c.state.actors[p].dead),target=targets.find(p=>alive(c,p))??targets[0];
  if(!target){finish(c,actors);continue;}
  if(c.profiles[id].spells['magic-missile'])c.queue.push({kind:'enemy-action',from:id,to:target},{kind:'end',from:id});
  else {const near=c.positions[target]+5;c.queue.push({kind:'move',from:id,to:near},{kind:'enemy-action',from:id,to:target},{kind:'move',from:id,to:near+10},{kind:'end',from:id});}
 }
 sync(c,actors);
}
function respond(c:PartyCombat,actors:Record<string,Session>,id:string,action:string,rng:RNG){
 const w=c.window;if(!w||!w.eligible.includes(id)||c.state.windows.at(-1)!.responded.includes(id))throw new RangeError('Reaction participant unavailable');
 if(action!=='decline'&&!w.options[id]?.some(o=>o.id===action))throw new RangeError('Reaction choice unavailable');
 const before=spellState(c,actors,id);
 if(action==='decline')run(c,rng,e=>e.react(id,w.id,{kind:'pass'}));
 else if(action==='bardic-inspiration'){
  const effect=c.queue[0];if(!effect||!('inspirationChecked' in effect))throw new RangeError('Inspired roll is no longer pending');
  const token=inspirationToken(c,id);if(!token)throw new RangeError('Bardic Inspiration expired');
  effect.inspirationBonus=rollDice(rng,1,token.sides);delete c.inspiration![id];
  run(c,rng,e=>e.react(id,w.id,{kind:'pass'}));
  say(c,`${c.profiles[id].name}: Вдохновение барда +${effect.inspirationBonus}.`,`${c.profiles[id].name}: Bardic Inspiration +${effect.inspirationBonus}.`,actors);
 }
 else if(action==='ready')run(c,rng,e=>e.react(id,w.id,{kind:'ready'}));
 else if(action==='opportunity')run(c,rng,e=>e.react(id,w.id,{kind:'opportunity',payload:{dagger:c.profiles[id].weapon.ranged,melee:true}}));
 else if(action==='shield'){
  const payment=slot(c,id,1);if(!payment)throw new RangeError('Shield slot unavailable');
  const begun=beginSpellCast(before,{castId:`shield:${w.id}:${id}`,turnId:String(c.state.turn),spellId:'shield',spellLevel:1,cost:'reaction',payment,components:['V','S']});
  run(c,rng,e=>e.react(id,w.id,{kind:'feature',feature:'shield',payload:null,slotSpent:true,verbal:true}));
  writeSpell(c,id,completeSpellCast(begun,begun.pendingCast!.castId,'resolved').state);c.shields.push(id);
 }else if(action==='counterspell'){
  const pending=c.queue.find(e=>e.kind==='cast') as Extract<Effect,{kind:'cast'}>|undefined;
  if(!pending||!c.casts[pending.from])throw new RangeError('Spell window closed');
  const payment=slot(c,id,3);if(!payment)throw new RangeError('Counterspell slot unavailable');
  const counter=openCounterspellWindow({target:c.casts[pending.from],counterspeller:before,castId:`counter:${w.id}:${id}`,turnId:String(c.state.turn),payment,distanceFeet:distance(c,id,pending.from),canSeeCaster:canSee(c,id,pending.from),saveDC:c.profiles[id].spells.counterspell.dc,targetConSaveBonus:c.profiles[pending.from].conSave});
  run(c,rng,e=>e.react(id,w.id,{kind:'feature',feature:'counterspell',payload:null,slotSpent:true}));
  const result=resolveCounterspellWindow(counter,rng);writeSpell(c,id,result.counterspeller.state);
  // On a successful target save the original cast remains pending. Other eligible
  // counterspellers still choose independently, and its slot commits exactly once.
  if(result.countered){writeSpell(c,pending.from,result.target.state);delete c.casts[pending.from];c.queue=c.queue.filter(e=>e!==pending);say(c,'Контрзаклинание: заклинание прервано, ячейка цели сохранена.','Counterspell: interrupted; target spell slot retained.',actors);
   for(const other of c.state.windows.at(-1)!.eligible.filter(p=>p!==id&&!c.state.windows.at(-1)!.responded.includes(p)))run(c,rng,e=>e.react(other,w.id,{kind:'pass'}));
  }
 }
 const top=c.state.windows.at(-1)!;
 if(top.eligible.every(p=>top.responded.includes(p))){run(c,rng,e=>e.closeReactionWindow(w.id));c.window=undefined;}
}
/** Gate encounter: a spear guard and a wizard with explicit legal spell preparation.
 * Existing encounter main/minion sheets take precedence over the guard's combat values.
 * Initiative tie order is the announced table policy: seat order, then NPC order.
 */
export function beginPartyCombat(actors:Record<string,Session>,rng:RNG=cryptoRng):PartyCombat{
 const players=Object.keys(actors);if(!players.length||players.length>4||players.some(id=>id.startsWith('npc-')))throw new RangeError('Party requires one to four unique player identities');
 const profiles:Record<string,PartyProfile>={},positions:Record<string,number>={};
 const fighters=players.map(id=>{const g=actors[id],s=g.pilot?.sheet;profiles[id]=partyHeroProfile(g);positions[id]=0;
  return makeCombatant({id,side:'party',dexterity:s!.abilities.dex,strength:s!.abilities.str,speed:s!.originMechanics.speedFt,hp:g.hero.hp,maxHp:g.hero.maxHp,conditions:g.hero.conditions as Condition[],exhaustion:g.hero.exhaustion,death:{...g.death},dead:g.death.failure>=3,stable:g.death.success>=3,attacksPerAction:s!.mechanics.attacksPerAction,reactionFeatures:Object.keys(profiles[id].spells).filter(v=>['shield','counterspell'].includes(v)),bonusActions:[...Object.keys(profiles[id].spells).filter(v=>PARTY_SPELLS[v].cost==='bonusAction'),...(s!.resources['bardic-inspiration']?['bardic-inspiration']:[])],...(s!.feats.includes('alert')?{alertLevel:s!.totalLevel}:{})});
 });
 const seed=players.map(id=>actors[id].enemy).find(e=>e!==undefined),weapon:PartyWeapon={name:'Spear',count:seed?.damageDice?.count??1,sides:seed?.damageDice?.sides??6,flat:seed?.damageDice?.flat??3,bonus:seed?.bonus??5,range:5,longRange:5,type:'piercing',ranged:false};
 const saves={str:3,dex:1,con:2,int:0,wis:0,cha:0};
 profiles['npc-guard']={name:text(actors[players[0]],'Дозорный','Gate guard'),ac:seed?.ac??16,level:3,conSave:seed?.actor?modifier(seed.actor.abilities.con)+(seed.actor.trained.includes('con')?seed.actor.pb:0):2,saves,weapon,dagger:{...weapon,name:'Spear (thrown)',range:20,longRange:60,ranged:true},spells:{},standardSlots:[],pact:{level:0,remaining:0},resistances:[]};
 positions['npc-guard']=5;
 fighters.push(makeCombatant({id:'npc-guard',side:'enemy',dexterity:seed?.actor?.abilities.dex??12,strength:16,speed:30,hp:seed?.hp??28,maxHp:seed?.maxHp??28}));
 profiles['npc-mage']={name:text(actors[players[0]],'Маг у ворот','Gate mage'),ac:12,level:5,conSave:2,saves:{str:-1,dex:2,con:2,int:6,wis:4,cha:0},weapon:{name:'Dagger',count:1,sides:4,flat:2,bonus:5,range:5,longRange:5,type:'piercing',ranged:false},dagger:{name:'Thrown dagger',count:1,sides:4,flat:2,bonus:5,range:20,longRange:60,type:'piercing',ranged:true},spells:{'magic-missile':{classId:'wizard',ability:'int',bonus:6,dc:14},'fire-bolt':{classId:'wizard',ability:'int',bonus:6,dc:14}},standardSlots:[4,3,2],pact:{level:0,remaining:0},resistances:[]};
 positions['npc-mage']=30;fighters.push(makeCombatant({id:'npc-mage',side:'enemy',dexterity:14,strength:8,speed:30,hp:32,maxHp:32,bonusActions:[],reactionFeatures:[]}));
 const state=createCombatState(fighters,rng,[...players,'npc-guard','npc-mage']);
 const c:PartyCombat={schemaVersion:1,state,profiles,positions,players,startedAtMinute:Math.max(...players.map(id=>actors[id].minutes)),inspiration:Object.fromEntries(players.flatMap(id=>{const token=(actors[id] as InspiredSession).partyBardicInspiration;return token?[[id,structuredClone(token)]]:[];})),queue:[],casts:{},shields:[],slow:{},guiding:{},mockery:{},log:[]};
 say(c,'Инициатива: при равенстве сначала места игроков, затем противники. Снаряжение и подготовленные заклинания доступны в личном листе.','Initiative ties: player seat order, then enemies. Selected equipment and prepared spells appear in your own sheet.',actors);
 startTurn(c,actors,rng);pump(c,actors,rng);return c;
}
function actionsFor(c:PartyCombat,actors:Record<string,Session>,id:string):Choice[]{
 if(!actors[id]||c.outcome)return [];
 if(c.window){const w=c.state.windows.at(-1)!;if(!w.eligible.includes(id)||w.responded.includes(id))return [];
  return [...c.window.options[id]??[],{id:'decline',label:text(actors[id],'Пропустить реакцию','Decline reaction')}];
 }
 if(activeId(c)!==id)return [];
 const a=c.state.actors[id],g=actors[id],p=c.profiles[id];
 const end={id:'end-turn',label:text(g,'Завершить ход','End turn')};if(!alive(c,id)||!conditionEffects(a.conditions,a.exhaustion).canAct)return [end];
 const choices:Choice[]=[end],speed=movementSpeed(a.speed,a.conditions,a.exhaustion),left=speed*(1+c.state.ledger.dashCount)-c.state.ledger.movementSpent;
 if(a.conditions.includes('Prone')&&left>=speed/2&&speed>0)choices.unshift({id:'stand',label:text(g,'Встать · половина скорости','Stand up · half Speed')});
 const stepCost=a.conditions.includes('Prone')?10:5;
 if(left>=stepCost)for(const n of [-5,5])choices.push({id:`move:${n}`,label:text(g,`Движение ${n>0?'к воротам':'от ворот'} · 5 фт`,`Move ${n>0?'toward gate':'away from gate'} · 5 ft`)});
 const enemies=Object.keys(c.state.actors).filter(to=>opposing(c,id,to)&&alive(c,to));
 if(c.state.ledger.action===null||c.state.ledger.attacksRemaining>0){
  for(const to of enemies){if(distance(c,id,to)<=p.weapon.longRange)choices.push({id:`attack:${to}`,label:text(g,`Атака: ${c.profiles[to].name} · ${p.weapon.name}`,`Attack ${c.profiles[to].name} · ${p.weapon.name}`)});
   if(distance(c,id,to)<=p.dagger.longRange)choices.push({id:`throw:${to}`,label:text(g,`Метнуть кинжал: ${c.profiles[to].name}`,`Throw dagger at ${c.profiles[to].name}`)});
  }
 }
 if(c.state.ledger.action===null){
  for(const [id,ru,en] of [['dodge','Уклонение','Dodge'],['disengage','Отход','Disengage'],['dash','Рывок','Dash']])choices.push({id,label:text(g,ru,en)});
  for(const to of enemies)for(const trigger of ['spell','attack','movement'])choices.push({id:`ready:${trigger}:${to}`,label:text(g,`Подготовить бросок кинжала: ${c.profiles[to].name} завершает ${trigger==='spell'?'заклинание':trigger==='attack'?'атаку':'движение'}`,`Ready dagger: ${c.profiles[to].name} finishes ${trigger}`)});
 }
 if(c.state.ledger.bonusAction===null&&(g.pilot!.sheet.resources['bardic-inspiration']?.remaining??0)>0)for(const to of c.players)if(to!==id&&alive(c,to)&&distance(c,id,to)<=60&&!inspirationToken(c,to)&&canPerceiveInspiration(c,to,id))choices.push({id:`inspire:${to}`,label:text(g,`Вдохновение барда: ${c.profiles[to].name} · бонусное действие`,`Bardic Inspiration: ${c.profiles[to].name} · Bonus Action`)});
 if(spellsAllowed(c,actors,id))for(const [spellId] of Object.entries(p.spells)){
  const spell=PARTY_SPELLS[spellId];if(spell.cost==='reaction'||(spell.level&&!slot(c,id,spell.level))||(spell.cost==='action'?c.state.ledger.action!==null:c.state.ledger.bonusAction!==null))continue;
  const targets=spell.kind==='heal'?c.players.filter(to=>!c.state.actors[to].dead&&c.state.actors[to].hp<c.state.actors[to].maxHp):enemies;
  for(const to of targets)if(distance(c,id,to)<=spell.range)choices.push({id:`cast:${spellId}:${to}`,label:text(g,`${spell.ru}: ${c.profiles[to].name}`,`${spell.en}: ${c.profiles[to].name}`)});
 }
 return choices;
}
/** Validate before mutation; rejected choices preserve the input and every resource. */
export function partyCombatStep(combat:PartyCombat,actors:Record<string,Session>,playerId:string,action:string,rng:RNG=cryptoRng):void{
 if(!actionsFor(combat,actors,playerId).some(a=>a.id===action))throw new RangeError('Party action unavailable or turn belongs to another player');
 const c=structuredClone(combat),draft=structuredClone(actors);c.startedAtMinute??=Math.max(...c.players.map(id=>draft[id].minutes));
 if(c.window)respond(c,draft,playerId,action,rng);
 else {
  const [kind,part,target]=action.split(':');
  if(kind==='end-turn')nextTurn(c,draft,rng,playerId);
  else if(kind==='stand')run(c,rng,e=>e.standUp(playerId));
  else if(kind==='move')c.queue.push({kind:'move',from:playerId,to:c.positions[playerId]+Number(part)});
  else if(kind==='attack'||kind==='throw')run(c,rng,e=>{if(c.state.ledger.action===null)e.takeAction(playerId,{action:'Attack'});e.attack(playerId,part,{dagger:kind==='throw'});});
  else if(kind==='ready')run(c,rng,e=>e.takeAction(playerId,{action:'Ready',trigger:`${part}:${target}`,response:{kind:'action',intent:{action:'Attack'},targetId:target,payload:{dagger:true}}}));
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
 if(!c.window)delete combat.window;
 for(const id of c.players)Object.assign(actors[id],draft[id]);
}
/** The repository supplies its persisted deadline; stale timeout is an idempotent no-op. */
export function partyCombatExpire(combat:PartyCombat,actors:Record<string,Session>,windowId:string,rng:RNG=cryptoRng):boolean{
 if(combat.window?.id!==windowId)return false;
 const c=structuredClone(combat),draft=structuredClone(actors),w=c.state.windows.at(-1)!;
 for(const id of w.eligible.filter(id=>!w.responded.includes(id)))respond(c,draft,id,'decline',rng);
 say(c,'Время выбора истекло: без расхода ресурсов.','Decision deadline elapsed: no resources spent.',draft);pump(c,draft,rng);Object.assign(combat,c);if(!c.window)delete combat.window;for(const id of c.players)Object.assign(actors[id],draft[id]);return true;
}

function publicPartyActor(c:PartyCombat,actors:Record<string,Session>,id:string){
 const a=c.state.actors[id],g=actors[id],sheet=g.pilot!.sheet,active=activeId(c)===id;
 const canAct=active&&!c.window&&!c.outcome&&alive(c,id)&&conditionEffects(a.conditions,a.exhaustion).canAct;
 const speed=movementSpeed(a.speed,a.conditions,a.exhaustion);
 return {playerId:id,classId:sheet.classId,level:sheet.totalLevel,hp:a.hp,maxHp:a.maxHp,tempHP:g.tempHP,ac:c.profiles[id].ac+(c.shields.includes(id)?5:0),
  reactionUsed:!a.reactionAvailable,initiative:c.state.initiative.find(i=>i.actorId===id)!.total,active,
  actionAvailable:canAct&&c.state.ledger.action===null,bonusActionAvailable:canAct&&c.state.ledger.bonusAction===null,
  attacksRemaining:canAct?c.state.ledger.attacksRemaining:0,movementLeft:active?Math.max(0,speed*(1+c.state.ledger.dashCount)-c.state.ledger.movementSpent):speed,
  death:{...a.death},stable:a.stable,hasBardicInspiration:!!inspirationToken(c,id)};
}

export function partyCombatView(c:PartyCombat,actors:Record<string,Session>,playerId:string){
 const own=actors[playerId],a=c.state.actors[playerId];if(!own||!a)throw new RangeError('Not a party participant');
 const actions=actionsFor(c,actors,playerId);
 return {...(c.lastRoll?{lastRoll:structuredClone(c.lastRoll)}:{}),active:c.window||c.outcome||!c.players.includes(activeId(c))?null:activeId(c),actions,log:[...c.log],round:c.state.round,turn:c.state.turn,phase:c.window?'reaction_window':c.outcome?'finished':'active_turn',
  initiative:c.state.initiative.map(i=>({actorId:i.actorId,playerId:c.players.includes(i.actorId)?i.actorId:null,side:c.state.actors[i.actorId].side,name:c.profiles[i.actorId].name,total:i.total,active:i.actorId===activeId(c)})),
  participants:Object.values(c.state.actors).map(v=>({id:v.id,name:c.profiles[v.id].name,side:v.side,position:c.positions[v.id],conditions:[...v.conditions],dead:v.dead,bloodied:v.hp>0&&v.hp<=v.maxHp/2,...(v.side==='party'?publicPartyActor(c,actors,v.id):{} )})),
  self:{...publicPartyActor(c,actors,playerId),abilities:{...own.pilot!.sheet.abilities},abilityModifiers:Object.fromEntries(Object.entries(own.pilot!.sheet.abilities).map(([key,value])=>[key,modifier(value)])),savingThrows:[...own.pilot!.sheet.savingThrows],resources:structuredClone(own.pilot!.sheet.resources),bardicInspiration:inspirationToken(c,playerId)?structuredClone(inspirationToken(c,playerId)):null,hp:a.hp,maxHp:a.maxHp,tempHP:own.tempHP,reactionUsed:!a.reactionAvailable,death:{...a.death},slots:{standard:[...c.profiles[playerId].standardSlots],pact:{...c.profiles[playerId].pact}},preparedSpells:Object.keys(c.profiles[playerId].spells),equipment:{weapon:c.profiles[playerId].weapon.name,readyWeapon:c.profiles[playerId].dagger.name},movementLeft:publicPartyActor(c,actors,playerId).movementLeft},
  ...(c.window?{window:{id:c.window.id,trigger:c.window.trigger,eligible:[...c.window.eligible],kind:c.window.trigger==='bardic_inspiration'?'decision':'reaction',consumesReaction:c.window.trigger!=='bardic_inspiration',options:actions}}:{}),...(c.outcome?{outcome:c.outcome}:{})};
}
export function partyCombatOutcome(combat:PartyCombat):'won'|'lost'|undefined{return combat.outcome;}
