/** Solo player network projection. Authoritative state and store snapshots stay
 * server-owned; unknown difficulties are hidden, never replaced by a number. */
import type {Session} from './session.ts';
import type {View} from './contract.ts';
import type {PartyD20Result} from './party-combat.ts';

export type PublicHealth='unharmed'|'wounded'|'bloodied'|'defeated';
type Pending=NonNullable<View['pendingRoll']>;
type Last=NonNullable<View['lastRoll']>;
type Enemy=NonNullable<View['enemy']>;
export type PlayerView<V extends View=View>=Omit<V,'enemy'|'pendingRoll'|'lastRoll'>&{
 enemy?:Omit<Enemy,'hp'|'maxHp'|'minion'>&{hp:null;maxHp:null;alive:boolean;health:PublicHealth;
  minion?:Omit<NonNullable<Enemy['minion']>,'hp'|'maxHp'|'ac'>&{hp:null;maxHp:null;ac:null;alive:boolean;bloodied:boolean;health:PublicHealth}};
 pendingRoll?:Omit<Pending,'dc'|'bonus'>&{dc:number|null;bonus:number|null;dcVisibility:'public'|'hidden';roller:'hero'|'enemy'};
 lastRoll?:Omit<Last,'dc'|'bonus'|'total'>&{dc:number|null;bonus:number|null;total:number|null;dcVisibility:'public'|'hidden';roller:'hero'|'enemy'};
};
type TextPolicy={publicDCs?:readonly number[];publicACs?:readonly number[]};

/** Text is a second disclosure surface: recommendations, legacy saved prose
 * and late generated narration must not reintroduce redacted numeric fields. */
export function playerVisibleText(text:string,locale:View['locale'],policy:TextPolicy={}):string{
 const hidden=locale==='ru-RU'?'скрыта':'hidden';
 const hiddenAC=locale==='ru-RU'?'скрыт':'hidden',hiddenHP=locale==='ru-RU'?'скрыты':'hidden';
 return text
  .replace(/\b(DC|AC)\s*[:=]?\s*(\d+(?:\.\d+)?)/giu,(match,key:string,value:string)=>
   (key.toUpperCase()==='DC'?policy.publicDCs:policy.publicACs)?.includes(Number(value))?match:`${key} ${key.toUpperCase()==='DC'?hidden:hiddenAC}`)
  .replace(/(СЛ|КД)\s*[:=]?\s*(\d+(?:\.\d+)?)/giu,(match,key:string,value:string)=>
   (key.toUpperCase()==='СЛ'?policy.publicDCs:policy.publicACs)?.includes(Number(value))?match:`${key} ${key.toUpperCase()==='СЛ'?hidden:hiddenAC}`)
  .replace(/\b(?:HP|hit points?)\s*[:=]?\s*\d+(?:\s*\/\s*\d+)?/giu,()=>`${locale==='ru-RU'?'ХП':'HP'}: ${hiddenHP}`)
  .replace(/(?<!потеря )(?:ХП|хиты|здоровье)\s*[:=]?\s*\d+(?:\s*\/\s*\d+)?/giu,()=>`ХП: ${hiddenHP}`)
  .replace(/\d+\s*\/\s*\d+\s*(?:HP\b|ХП|хитов)/giu,()=>locale==='ru-RU'?'ХП скрыты':'HP hidden')
  .replace(/((?:enemy|foe|monster|minion|target|противник\p{L}*|враг\p{L}*|монстр\p{L}*|миньон\p{L}*|цел[ьи])[^.!?\n\d]{0,45})\d+(\s*(?:HP\b|hit points?\b|ХП|хитов))/giu,(_match,prefix:string,suffix:string)=>prefix+hiddenHP+suffix)
  .replace(/—\s*[-+]?\d+\s*·\s*(saved|failed|успех|провал)/giu,(_match,outcome:string)=>`— ${outcome}`)
  .replace(/((?:STR|DEX|CON|INT|WIS|CHA|СИЛ|ЛОВ|ТЕЛ|ИНТ|МДР|ХАР|Athletics|Acrobatics|Атлетика|Акробатика)\s*)[-+]?\d+\s*[-+]\s*\d+\s*=\s*[-+]?\d+/giu,(_match,ability:string)=>ability+'d20')
  .replace(/((?:Strength|Dexterity|Constitution|Wisdom|Intelligence|Charisma|Сила|Ловкость|Телосложение|Мудрость|Интеллект|Харизма)\s+)[-+]?\d+(\s+(?:vs|против)\s+(?:DC|СЛ))/giu,(_match,ability:string,target:string)=>ability+target.trimStart());
}

const health=(hp:number,maxHp:number):PublicHealth=>hp<=0?'defeated':hp>=maxHp?'unharmed':hp<=Math.floor(maxHp/2)?'bloodied':'wounded';
// Old saves may lack a last-roll discriminant. Trust only a matching revealed
// event, never localized text or an unrelated previous turn.
function rollKind(g:Session,roll:Pending|Last,last:boolean):string|undefined{
 if(!last)return g.pending?.kind;
 if('kind' in roll&&roll.kind)return roll.kind;
 const pending=g.pending;
 if(pending?.revealed&&'face' in roll&&pending.face===roll.face&&pending.dc===roll.dc)return pending.kind;
 return undefined;
}
function ownSpellDCs(g:Session):number[]{
 return (g.pilot?.sheet.spellcasting??[]).map(c=>c.saveDC+Number(c.classId==='sorcerer'&&g.pilot!.sheet.active.innateSorcery));
}
function rollPolicy(g:Session,roll:Pending|Last,last:boolean){
 const kind=rollKind(g,roll,last),concentration=roll.purpose==='concentration'||kind?.startsWith('trap-concentration:');
 const publicSave=kind==='death'||kind==='malnutrition-save';
 const heroSave=concentration||publicSave||kind?.startsWith('trap-save:');
 const enemy=roll.test==='save'&&!heroSave&&(!!g.classCombat?.pending&&g.classCombat.pending.kind==='save'||kind?.startsWith('class:')||kind?.startsWith('support:')||!!g.enemy&&!kind);
 const fixed=publicSave&&roll.dc===10||['hide','class:rogue-hide','object:pick_lock','object:force','object:push'].includes(kind??'')&&roll.dc===15;
 const objectAC=kind==='object:break'&&Object.values(g.objects??{}).some(object=>object.ac===roll.dc);
 const known=Boolean(concentration||fixed||objectAC||enemy&&ownSpellDCs(g).includes(roll.dc));
 return {enemy:Boolean(enemy),known};
}
const textFields=new Set(['gm','objective','outcome','detail','label','reason','summary','hint','text','chronicle','clues']);
function sanitizeDescriptions<T>(value:T,locale:View['locale'],policy:TextPolicy={},field=''):T{
 if(typeof value==='string')return (textFields.has(field)?playerVisibleText(value,locale,policy):value) as T;
 if(Array.isArray(value))return value.map(v=>sanitizeDescriptions(v,locale,policy,field)) as T;
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([key,v])=>[key,sanitizeDescriptions(v,locale,policy,key)])) as T;
 return value;
}

/** Additional view fields are preserved (for example levelDecision). The
 * caller must supply the same persisted state that produced this exact view. */
export function projectSoloPlayerView<V extends View>(view:V,state:Session):V|PlayerView<V>{
 if(!state.config.strictDnd2024)return structuredClone(view);
 const {enemy,pendingRoll,lastRoll,...rest}=structuredClone(view);
 const safe=sanitizeDescriptions(rest,view.locale);
 // Preserve explicitly public mechanics in offered actions; trap difficulties
 // remain hidden even when the trap itself has already been detected.
 safe.actions=view.actions.map(action=>{
  const publicDCs=/^class:(?:spell:|aim:fireball:)/u.test(action.id)?ownSpellDCs(state):
   /^(?:hide|class:rogue:hide|object:(?:pick_lock|force|push))$/u.test(action.id)?[15]:[];
  const publicACs=action.id==='object:break'?Object.values(state.objects??{}).map(object=>object.ac):[];
  return sanitizeDescriptions(structuredClone(action),view.locale,{publicDCs,publicACs});
 });
 const target:PlayerView['enemy']=enemy?(()=>{
  const {minion,...fields}=sanitizeDescriptions(enemy,view.locale);
  return {...fields,hp:null,maxHp:null,alive:enemy.hp>0,health:health(enemy.hp,enemy.maxHp),
   ...(minion?{minion:{...minion,hp:null,maxHp:null,ac:null,alive:minion.hp>0,bloodied:minion.hp>0&&minion.hp<=Math.floor(minion.maxHp/2),health:health(minion.hp,minion.maxHp)}}:{})};
 })():undefined;
 const pending=pendingRoll?(()=>{
  const policy=rollPolicy(state,pendingRoll,false);
  return {...sanitizeDescriptions(pendingRoll,view.locale,policy.known?{publicDCs:[pendingRoll.dc]}:{}),dc:policy.known?pendingRoll.dc:null,
   bonus:policy.enemy?null:pendingRoll.bonus,dcVisibility:policy.known?'public' as const:'hidden' as const,roller:policy.enemy?'enemy' as const:'hero' as const};
 })():undefined;
 const last=lastRoll?(()=>{
  const policy=rollPolicy(state,lastRoll,true);
  // Pending kind may include private trap or NPC identifiers.
  const {kind,...shown}=lastRoll;
  return {...(kind==='death'||kind==='malnutrition-save'?{kind}:{}),...sanitizeDescriptions(shown,view.locale,policy.known?{publicDCs:[lastRoll.dc]}:{}),dc:policy.known?lastRoll.dc:null,
   bonus:policy.enemy?null:lastRoll.bonus,total:policy.enemy?null:lastRoll.total,
   dcVisibility:policy.known?'public' as const:'hidden' as const,roller:policy.enemy?'enemy' as const:'hero' as const};
 })():undefined;
 return {...safe,...(target?{enemy:target}:{}),...(pending?{pendingRoll:pending}:{}),...(last?{lastRoll:last}:{})};
}

type PartyPresentation={grapples:{from:string;to:string;dc:number;reach:number}[];lastRoll?:PartyD20Result;log:string[]};
/** Apply at the player/ROOM_SYNC boundary, never to the saved combat or the
 * internal partyCombatView API. A shared screen has no private viewing seat. */
export function projectPartyPlayerCombat<C extends PartyPresentation>(combat:C,viewer:string|null,locale:View['locale']){
 const {grapples,lastRoll,log,...rest}=structuredClone(combat);
 const own=lastRoll&&lastRoll.actorId===viewer;
 return {...sanitizeDescriptions(rest,locale),grapples:grapples.map(grip=>({...grip,dc:grip.from===viewer?grip.dc:null})),
  ...(lastRoll?{lastRoll:own?lastRoll:{actorId:lastRoll.actorId,kind:lastRoll.kind,...(lastRoll.ability?{ability:lastRoll.ability}:{}),face:lastRoll.face,success:lastRoll.success}}:{}),
  log:log.map(line=>playerVisibleText(line,locale))};
}
