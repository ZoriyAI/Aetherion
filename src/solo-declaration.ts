import {classCombatActions,type ClassGame} from './class-actions.ts';
import {sessionAct,type Session} from './session.ts';
import {soloGridView} from './solo-grid.ts';
import type {Action} from './contract.ts';
import type {Game,RNG} from './game.ts';

const noRoll:RNG=()=>{throw new RangeError('A declaration cannot roll dice');};
const normalized=(text:string)=>text.toLocaleLowerCase().replace(/ё/g,'е').replace(/[’']/g,"'").trim();
const words=(text:string)=>normalized(text).match(/[\p{L}\p{N}]+/gu)??[];
// Russian case endings are a name-search aid, never an inference of an actor's role.
const stem=(text:string)=>text.replace(/(?:ого|ему|ому|ыми|ими|ами|ями|ов|ев|ий|ый|ой|ая|яя|ые|ие|ую|юю|ом|ем|ам|ям|а|я|ы|и|у|ю|е)$/u,'');
function mentions(text:string,label:string){
 const tokens=words(text),name=words(label).filter(w=>w.length>2);
 return name.length>0&&name.every(n=>tokens.some(w=>w===n||stem(w).length>=3&&stem(w)===stem(n)));
}

/** Language chooses only an already offered server action. It never executes a
 * spell, rolls dice, or accepts a confirmation embedded in a speech transcript. */
export function declareSoloFireball(source:Game,text:string):Game|undefined{
 const value=normalized(text),active=source.classCombat?.fireballAim;
 const fireball=/огненн\p{L}*\s+шар\p{L}*|\bfire\s*ball\b/u.test(value);
 // The setting's normal intent resolver owns exploration, social play and
 // general movement. A preposition alone is never an instruction to cast.
 if(!active&&source.phase!=='combat')return;
 if(!active&&!fireball&&!/^(?:поджиг|подожг|ignite\b|set .+ on fire\b)/u.test(value))return;
 const ru=source.config.locale==='ru-RU';
 const copy=()=>{const g=structuredClone(source);g.version++;return g;};
 const reply=(g:Game,ruText:string,enText:string)=>{g.gm=ru?ruText:enText;return g;};
 const clarify=(g:Game)=>{
  if(g.classCombat?.fireballAim)g.classCombat.fireballAim.suggestedActionId=undefined;
  return reply(g,'Уточните место. Кто или что окажется в огне? Вы пока ничего не потратили.','Where exactly? Who or what should be caught in the flames? Nothing has been spent.');
 };
 if(active&&/^(?:отмена|отменить|отменяю|стоп|cancel|never mind|nevermind|stop)[.!\s]*$/u.test(value)){
  const cancel=classCombatActions(source).find(a=>a.id==='class:aim:cancel');
  const g=cancel?sessionAct(source as Session,cancel.id,undefined,noRoll):copy();
  return reply(g,'Заявка отменена. Ячейка и действие сохранены.','Declaration cancelled. Your slot and action are preserved.');
 }
 let g:Game;
 if(active)g=copy();
 else{
  const openers=classCombatActions(source).filter(a=>/^class:spell:[^:]+:fireball$/u.test(a.id));
  if(!openers.length)return fireball?reply(copy(),'Сейчас Огненный шар недоступен. Выберите доступное действие.','Fireball is unavailable now. Choose an available action.'):undefined;
  if(openers.length!==1)return clarify(copy());
  g=sessionAct(source as Session,openers[0].id,undefined,noRoll);
 }
 if(!active&&/^(?:огненный шар|fire ?ball)[.!]?$/u.test(value))return g;
 const avoidAllies=/(?:не\s+(?:задень|задевай|тронь|тронуть|попади|попасть)\s+(?:моих\s+)?союзник\p{L}*|(?:do not|don't|without|avoid)\s+(?:hit(?:ting)?|harm(?:ing)?|catch(?:ing)?)?\s*(?:my\s+)?allies)/u.test(value);
 const remaining=value.replace(/не\s+(?:задень|задевай|тронь|тронуть|попади|попасть)\s+(?:моих\s+)?союзник\p{L}*|(?:do not|don't|without|avoid)\s+(?:hit(?:ting)?|harm(?:ing)?|catch(?:ing)?)?\s*(?:my\s+)?allies/gu,'');
 if(/\b(?:not|no|don't|never|instead|or|without|avoid|except)\b|(?:^|\s)(?:не|нет|ни|либо|или|без|кроме)(?:\s|$)|передум|отмен|исключ|\?|\bthen\b|затем|потом|\bslot\b|ячейк|(?:^|\s)и(?:\s|$)|\band\b|\d/u.test(remaining))return clarify(g);
 const choices=classCombatActions(g).filter((a):a is Action&{aim:NonNullable<Action['aim']>}=>!!a.aim);
 const scene=soloGridView(g),hero=scene.tokens.hero;
 const enemies=Object.values(scene.tokens).filter(t=>t.side==='enemy'&&t.alive);
 const matched=enemies.filter(t=>mentions(value,t.name));
 const objects=scene.flammables.filter(o=>!o.ignited&&!o.wornOrCarried&&(mentions(value,o.labelRu)||mentions(value,o.labelEn)));
 const behind=/(?:^|\s)за\s|\bbehind\b/u.test(value);
 const group=/групп\p{L}*|враг\p{L}*|противник\p{L}*|\benemies\b|\bgroup\b/u.test(value);
 const center=/центр|\bcent(?:er|re)\b/u.test(value);
 const ignite=/поджиг|подожг|\bignite\b|\bset .+ on fire\b/u.test(value);
 if(matched.length>1||objects.length>1||matched.length&&objects.length||ignite&&!objects.length||!objects.length&&!matched.length&&!group||behind&&!group&&!matched.length)return clarify(g);
 const selectedEnemies=matched.length?matched:group?enemies:[];
 const only=/(?:^|\s)только(?:\s|$)|\bonly\b/u.test(value);
 let candidates=choices.filter(a=>(!avoidAllies||!a.aim.targets.some(t=>t==='self'||t==='ally'))&&
  (!only||a.aim.targets.length===selectedEnemies.length)&&
  selectedEnemies.every(t=>a.aim.targets.includes(t.id as 'main'|'minion'))&&
  objects.every(o=>a.aim.ignitions?.includes(o.id)));
 // Plain affirmations, unrelated words and ambiguous multi-action declarations
 // cannot reuse a previously suggested spell as accidental consent.
 if(!behind&&!center&&!objects.length&&!matched.length)return clarify(g);
 const anchors=objects.length?objects:selectedEnemies;
 if(!anchors.length)return clarify(g);
 const target={x:anchors.reduce((n,t)=>n+t.x,0)/anchors.length-hero.x,
  y:anchors.reduce((n,t)=>n+t.y,0)/anchors.length-hero.y,
  z:anchors.reduce((n,t)=>n+(t.z??0),0)/anchors.length-hero.z};
 if(behind)candidates=candidates.filter(a=>{
  const p=a.aim;
  return selectedEnemies.every(t=>(p.centerFt-(t.x-hero.x))*(t.x-hero.x)+(p.sideFt-(t.y-hero.y))*(t.y-hero.y)+(p.heightFt-(t.z-hero.z))*(t.z-hero.z)>0);
 });
 const score=(a:typeof candidates[number])=>{
  const p=a.aim;
  return (p.centerFt-target.x)**2+(p.sideFt-target.y)**2+(p.heightFt-target.z)**2;
 };
 candidates.sort((a,b)=>a.aim.slotLevel-b.aim.slotLevel||Number(a.aim.pool==='pact')-Number(b.aim.pool==='pact')||score(a)-score(b)||a.id.localeCompare(b.id));
 const chosen=candidates[0];
 if(!chosen)return reply(clarify(g),'В предложенных правилами вариантах такого места без указанных последствий нет. Уточните другое место. Ресурсы не потрачены.','No offered legal result meets those location and safety constraints. Specify another place. No resources have been spent.');
 g.classCombat!.fireballAim!.suggestedActionId=chosen.id;
 const names=chosen.aim.targets.map(id=>id==='self'?(ru?'вы':'you'):scene.tokens[id].name);
 const burning=scene.flammables.filter(o=>chosen.aim.ignitions?.includes(o.id)).map(o=>ru?o.labelRu:o.labelEn);
 const occupants=names.length?(ru?'В области: ':'In the area: ')+names.join(', ')+'. ':(ru?'Существ в области нет. ':'No creatures are in the area. ');
 const ignition=burning.length?(ru?'Загорятся ничейные предметы: ':'Unattended objects ignite: ')+burning.join(', ')+'. ':'';
 const danger=chosen.aim.targets.some(t=>t==='self'||t==='ally')||burning.length>0;
 return reply(g,occupants+ignition+(names.length?'Каждый делает спасбросок Ловкости. ':'Спасбросков нет. ')+(danger?'Рискнёте или измените место?':'Какой ячейкой колдуете?'),
  occupants+ignition+(names.length?'Each makes a Dexterity save. ':'No saving throws. ')+(danger?'Take that risk or choose another place?':'Which spell slot do you use?'));
}

// A spoken answer can specify the missing slot. Resolve it against fresh server
// offers rather than trusting coordinates, action IDs or an inferred payment.
export function spokenFireball(source:Game,text:string):{game:Game,castId?:string}|undefined{
 const value=normalized(text);
 const slot=value.match(/(?:^|[\s,]+)(?:(?:ячейк(?:а|у|ой|и)|слот(?:ом)?|slot)\s+([3-9])(?:-го уровня)?|(?:using (?:a )?)?level\s+([3-9])\s+slot)[.!]?$/u);
 const place=slot?value.slice(0,slot.index).trim():value;
 const answering=!!slot&&!place&&!!source.classCombat?.fireballAim?.suggestedActionId;
 const game=answering?structuredClone(source):declareSoloFireball(source,place||value);
 if(!game)return;
 if(answering)game.version++;
 const suggested=game.classCombat?.fireballAim?.suggestedActionId;
 if(!suggested||!source.config.strictDnd2024)return {game};
 // Only explicit declarations can spend. A descriptive phrase can still be
 // used to explore locations and a question or a negation never commits.
 const direct=/^(?:я\s+)?(?:бросаю|применяю|кастую|колдую)\s+огненный шар\s|^(?:i\s+)?cast\s+(?:a\s+)?fire\s*ball\s/u.test(place);
 if(!answering&&!direct)return {game};
 const offers=classCombatActions(game).filter(a=>a.aim);
 const selected=offers.find(a=>a.id===suggested)?.aim;
 if(!selected||selected.casterHit||selected.fires||selected.targets.some(t=>t==='ally'||t==='self'))return {game};
 const level=slot?Number(slot[1]??slot[2]):undefined;
 const options=offers.filter(a=>a.aim!.effectKey===selected.effectKey&&(!level||a.aim!.slotLevel===level));
 const payments=new Set(options.map(a=>a.aim!.pool+':'+a.aim!.slotLevel));
 if(payments.size!==1){
  if(!options.length)game.gm=game.config.locale==='ru-RU'?'Такой ячейки нет. Какую из доступных используете?':'That slot is unavailable. Which available slot do you use?';
  return {game};
 }
 return {game,castId:options.find(a=>a.id===suggested)?.id??options[0].id};
}
