import type {Game,RNG} from './game.ts';
import {sessionAct,sessionView,type Session} from './session.ts';
import {isClassCombat} from './class-actions.ts';
import {CHARACTER_WEAPONS,characterEquipment} from './character-equipment.ts';
import {PARTY_SPELLS} from './party-spells.ts';
import {soloGridView} from './solo-grid.ts';
import {weaponDeclarationTarget} from './table-combat-intent.ts';
import {coverBonus,evaluateCover,euclideanDistanceFt,gridDistanceFt} from '../packages/rules-engine/tactical-grid.ts';

type Clarification={error:'clarification'};
const clarify=():Clarification=>({error:'clarification'});
const normalize=(value:string)=>value.toLocaleLowerCase().replace(/ё/g,'е').replace(/[’']/g,"'").replace(/[.!]+$/u,'').trim();
const tokens=(value:string)=>normalize(value).match(/[\p{L}\p{N}]+/gu)??[];
const stem=(value:string)=>value.replace(/(?:ого|ему|ому|ыми|ими|ами|ями|ов|ев|ий|ый|ой|ая|яя|ые|ие|ую|юю|ым|им|ом|ем|ам|ям|а|я|ы|и|у|ю|е)$/u,'');
function sameName(value:string,label:string){
 const input=tokens(value),name=tokens(label);
 return input.length===name.length&&name.length>0&&name.every((word,index)=>word===input[index]||stem(word).length>=3&&stem(word)===stem(input[index]));
}
function containsName(value:string,label:string){
 const input=tokens(value),name=tokens(label);
 return name.length>0&&input.some((_word,index)=>sameName(input.slice(index,index+name.length).join(' '),label));
}
const ordinaryAttack=/^(?:(?:я|i)\s+)?(?:(?:не|not|do not|don't|никогда не|never)\s+)?(?:атакую|атаковать|бью|ударяю|ударить|рублю|наношу удар|attack|hit|strike)(?:\s+|$)/u;
const unsafe=/\?|\b(?:if|when|unless|would|could|not|no|never|don't|and|or|both|then|except|without)\b|(?:^|\s)(?:не|нет|ни|если|когда|вдруг|либо|или|и|всех|обоих|двух|затем|потом|кроме|без)(?:\s|$)/u;
const endTurn=/^(?:(?:я|i)\s+)?(?:завершаю ход|заканчиваю ход|завершить ход|закончить ход|end (?:my |the )?turn|finish (?:my |the )?turn)$/u;

/** Resolve one ordinary weapon declaration through the existing legal reducers.
 * No narration can supply a die face or apply damage. The optional RNG is the
 * same injection seam as sessionAct; production omission keeps its server RNG. */
export function declareSoloWeapon(source:Game,text:string,rng?:RNG):Game|Clarification|undefined{
 if(source.phase!=='combat')return;
 const value=normalize(text);
 // Magic, reactions and bonus attacks retain their own intent and rule owners.
 if(/заклин|магией|реакци|провоцирован|бонус|подготавли|готовлю|\b(?:cast|spell|magic|reaction|opportunity|bonus|ready)\b/u.test(value)||
  Object.values(PARTY_SPELLS).some(spell=>containsName(value,spell.ru)||containsName(value,spell.en)))return;
 const ending=endTurn.test(value.replace(/^(?:(?:я|i)\s+)?(?:не|not|do not|don't|never)\s+/u,''));
 const attack=ordinaryAttack.test(value);
 const conditional=/^(?:(?:я|i)\s+)?(?:если|когда|могу|можно|хочу|if|when|can|could|would|want|не|нет|никогда|not|never|do not|don't)(?:\s|$)/u.test(value)&&/(?:атак|удар|бью|\battack\b|\bhit\b|\bstrike\b)/u.test(value);
 if(!ending&&!attack&&!conditional)return;
 if(unsafe.test(value)||conditional)return clarify();
 if(source.phase!=='combat'||!source.enemy||source.hero.hp<=0||source.pending||source.shieldWindow||source.deflectWindow||
  source.classCombat?.fireballAim||source.classCombat?.smiteWindow||source.smiteAttackContinuation)return clarify();
 const legal=sessionView(source as Session).actions;
 if(ending)return legal.some(a=>a.id==='class:end-turn')?sessionAct(source as Session,'class:end-turn',undefined,rng):clarify();
 if(!isClassCombat(source))return clarify();
 const equipment=characterEquipment(source.pilot!.sheet),weapon=equipment.weapon?CHARACTER_WEAPONS[equipment.weapon]:undefined;
 const phrase=weaponDeclarationTarget(value.replace(ordinaryAttack,'').replace(/^(?:по|the|a|an)\s+/u,'').trim(),weapon?.name??'Unarmed Strike');
 if(phrase===undefined)return clarify();
 const candidates:('main'|'minion')[]=[];
 const aliases={main:['командир','главарь','главный враг','leader','commander','main enemy'],minion:['прислужник','миньон','minion','henchman']};
 const generic=!phrase||['враг','противник','enemy','opponent'].some(alias=>sameName(phrase,alias));
 for(const id of ['main','minion'] as const){
  const actor=id==='main'?source.enemy:source.enemy.minion;
  if(!actor||actor.hp<=0)continue;
  const guards=['дозорный','страж','стражник','guard','sentry'];
  const guardName=guards.some(alias=>sameName(alias,actor.name.ru)||sameName(alias,actor.name.en));
  if(generic||sameName(phrase,actor.name.ru)||sameName(phrase,actor.name.en)||aliases[id].some(alias=>sameName(phrase,alias))||guardName&&guards.some(alias=>sameName(phrase,alias)))candidates.push(id);
 }
 if(candidates.length!==1||!isClassCombat(source))return clarify();
 const target=candidates[0],switchId=target==='main'?'target-main':'target-minion';
 if(target!==source.combatTarget&&!legal.some(a=>a.id===switchId))return clarify();
 const board=soloGridView(source),from=board.tokens.hero,to=board.tokens[target];
 if(!from||!to?.alive)return clarify();
 const feet=board.distanceMetric==='euclidean'?euclideanDistanceFt(from,to):gridDistanceFt(from,to);
 if(feet>(weapon?.longRange??5)||!coverBonus(evaluateCover(board,from,to,['hero',target])).targetable)return clarify();
 const targetState=target===source.combatTarget?source as Session:sessionAct(source as Session,switchId,undefined,()=>{throw new RangeError('Selecting a weapon target cannot roll dice');});
 if(!sessionView(targetState).actions.some(a=>a.id==='attack'))return clarify();
 // Selection above is an internal legal validation, not a separately committed
 // turn. Rebase its private copy so the one public Attack message advances once.
 const admission=structuredClone(targetState);admission.version=source.version;
 return sessionAct(admission,'attack',undefined,rng);
}
