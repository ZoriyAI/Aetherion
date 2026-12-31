import {frenzySpeech} from './campaign-frenzy.mjs';
// Same public presentation on the phone and on the server-side speech channel.
// Only the JVM supplies actionTerm, never a selected button or a line of speech.
import {spellWords} from './campaign-spellwords.mjs';
const alphabet={RU:/^[А-Яа-яЁё .,;:!?«»„“”'’()—–-]+$/u, EN:/^[A-Za-z .,;:!?“”'’()—–-]+$/u};
// A new seat has no private answer. Use only the last public exchange in this
// projection. Never search past an intervening turn or redisplay an old opening.
export function sharedScene(view) {
  if(view?.phase!=='PLAY' || view.answer || view.finale || view.pending || view.battle ||
    view.activity || view.plan || view.rest || view.rally || view.parley || view.pack?.offer ||
    view.bardicOffer || view.tacticalMind || view.parleyMind || view.ruleAnswer || view.lastRoll ||
    view.actionTerm || !view.sheet || !Array.isArray(view.recent))return null;
  const latest=view.recent.at(-1);
  if(latest?.gm?.kind!=='SCENE' || !latest.hero?.seat || latest.hero.seat===view.seat ||
    !view.company?.heroes?.some(hero=>hero.seat===latest.hero.seat))return null;
  const {reply,development}=latest.gm;
  return typeof reply==='string' && reply.trim() && typeof development==='string'?latest.gm:null;
}

// ADR-0157: only the server identifies an addressed shared exchange. Never infer it from names in prose.
// Match Kotlin isPublicLine's UTF-16 Char check. Supplementary emoji tags use surrogate pairs.
export const publicLineText=(value,limit)=>typeof value==='string' && Boolean(value.trim()) && value.length<=limit
  && !value.split('').some(unit=>/[\p{Cc}\p{Cf}]/u.test(unit));
export function addressedMessage(view) {
  if(!Object.hasOwn(view??{},'addressedBy') || typeof view.addressedBy!=='string' || !/^p[1-4]$/.test(view.addressedBy)
    || !Array.isArray(view.recent) || !Array.isArray(view.company?.heroes)
    || !view.company.heroes.every(hero=>hero && typeof hero==='object') || !sharedScene(view))return null;
  const line=view.recent.at(-1).hero;
  const speakers=view.company.heroes.filter(hero=>hero?.seat===view.addressedBy);
  const speaker=speakers.length===1?speakers[0]:null;
  if(line.seat!==view.addressedBy || line.kind!=='FREE' || !publicLineText(line.words,512) || !speaker
    || !publicLineText(speaker.character,60) || view.company.heroes.filter(hero=>hero?.seat===view.seat).length!==1)return null;
  return {speaker:speaker.character,words:line.words};
}

// Compare complete lines within one event only. Keep the saved words, punctuation and any distinct consequence.
export function sceneConsequence(record) {
  const dev=record?.development;
  if(typeof dev!=='string' || !dev.trim())return '';
  const reply=record.reply;
  if(typeof reply!=='string')return dev;
  const norm=s=>s.normalize('NFC').trim().replace(/\s+/g,' ');
  return norm(dev)===norm(reply)?'':dev;
}
function validLine(value,language) {
  return typeof value==='string' && value.length>=12 && value.length<=132 && value.trim()===value
    && alphabet[language]?.test(value) && value.split(' ').filter(word=>/\p{L}/u.test(word)).length>=2;
}
export function validAppearances(terms) {
  if(!Object.hasOwn(terms??{},'appearances'))return true;
  const {names,appearances,locale}=terms;
  if(!Object.hasOwn(alphabet,locale) || !appearances || typeof appearances!=='object' || Array.isArray(appearances))return false;
  const keys=Object.keys(names??{}).filter(id=>!id.startsWith('class'));
  return keys.length>0 && keys.length<=144 && keys.length===Object.keys(appearances).length
    && keys.every(key=>Object.hasOwn(appearances,key) && validLine(appearances[key],locale))
    && new Set(Object.values(appearances).map(value=>value.toLowerCase())).size===keys.length;
}

export function actionDescription(view,locale) {
  if(view?.phase!=='PLAY' || view.finale || !Object.hasOwn(alphabet,locale))return null;
  const key=view.actionTerm,terms=view.company?.worldTerms;
  if(typeof key!=='string' || key.startsWith('class') || terms?.locale!==locale
    || !Object.hasOwn(terms.names??{},key) || !Object.hasOwn(terms.appearances??{},key))return null;
  const name=terms.names[key],text=terms.appearances[key];
  if(!validLine(text,locale) || typeof name!=='string' || !name.trim() || name.length>60)return null;
  return {name,text};
}

export function showAction(parent,env) {
  const {state,client,add}=env;
  const appearance=actionDescription(client.view,state.locale);
  if(!appearance)return;
  const block=add(parent,'div','','action-description');
  add(block,'h3',state.bookNames?env.t(client.view.actionTerm==='spell:cure-wounds'?'CURE':client.view.actionTerm):appearance.name);
  add(block,'p',appearance.text);
}

function rebukeSpeech(view,locale,action) {
  if(view?.phase!=='PLAY' || view.finale || !Object.hasOwn(alphabet,locale) || view.battle?.rebuke)return null;
  // Older worlds have no presentation entry for this spell. A fresh typed result still has an unambiguous name.
  const unlabelled=view.actionTerm==null && !view.answer && !view.pending && !view.activity && !view.plan;
  if(!unlabelled && view.actionTerm!=='spell:hellish-rebuke')return null;
  const result=view.battle?.rebukeResult;
  if(!result || typeof result.success!=='boolean' || typeof result.automaticFailure!=='boolean' ||
    (result.success && result.automaticFailure) || !Number.isSafeInteger(result.damage) || result.damage<0)return null;
  const ru=locale==='RU',name=action?.name??spellWords[locale]['spell:hellish-rebuke'];
  const description=name+'.'+(action?' '+action.text:'');
  const outcome=result.success?(ru?' Цель прошла спасбросок. Половина урона огнём — ':' The target made the save. Half Fire damage — ')
    :result.automaticFailure?(ru?' Цель автоматически провалила спасбросок. Урон огнём — ':' The target automatically failed the save. Fire damage — ')
    :(ru?' Цель провалила спасбросок. Урон огнём — ':' The target failed the save. Fire damage — ');
  return description+outcome+result.damage+'.';
}

// The public rule outcome remains speakable when an older world has no localized presentation.
function potentSpeech(view,locale,action) {
  const battle=view.battle;
  if(view.phase!=='PLAY' || view.finale || view.lastRoll || view.plan || battle.rebukeResult ||
      !Object.hasOwn(alphabet,locale) || !Number.isSafeInteger(battle.damage) || battle.damage<0)return '';
  const saved=battle.hit==null && battle.spellSave?.success===true;
  if(!saved && !(battle.hit===false && !Object.hasOwn(battle,'spellSave')))return '';
  const description=action?action.name+'. '+action.text+' ':'';
  const ru=locale==='RU',feature=spellWords[locale].potentCantrip;
  const outcome=saved?(ru?'Цель прошла спасбросок.':'The target made the save.'):(ru?'Промах.':'A miss.');
  const ruling=ru?'«'+feature+'» наносит половину урона без дополнительных эффектов. Итоговый урон':
    feature+' deals half damage with no additional effects. Final damage';
  return description+outcome+' '+ruling+' — '+battle.damage+'.';
}

// Speak only a public ally and the recorded outcome. A prior scene must never fill a missing result.
function stabilizationSpeech(view,locale) {
  const battle=view.battle,result=battle.stabilization;
  if(view.phase!=='PLAY' || view.finale || view.lastRoll || view.plan || battle.rebuke || battle.rebukeResult ||
    !Object.hasOwn(alphabet,locale) || !result || result.dc!==10 || !Number.isSafeInteger(result.total) ||
    typeof result.success!=='boolean' || !/^p[1-4]$/.test(result.target) ||
    !Array.isArray(view.company?.heroes) || !Array.isArray(battle.members))return '';
  const target=battle.members.find(m=>m?.id===result.target);
  if(!target?.down || (target.stable===true)!==result.success ||
    typeof target.name!=='string' || !target.name.trim() || !view.company.heroes.some(h=>h?.seat===result.target))return '';
  if(locale==='RU')return 'Первая помощь. '+target.name+' остаётся без сознания. '+(result.success
    ?'Состояние удалось стабилизировать. Здоровье не восстановлено.'
    :'Стабилизировать состояние не удалось. Действие потрачено.');
  return target.name+(result.success?' is stable but still unconscious.':' is still unconscious. Stabilization failed. The action was spent.');
}

// Phone and LAN must select the same result even when an older world has no action wording.
// A malformed result still owns this slot. actionSpeech suppresses it instead of reading a stale reply.
export function hasAttackNarration(view) {
  return Boolean(Object.hasOwn(view?.battle??{},'stabilization') || view?.actionTerm || view?.battle?.potentCantrip || Object.hasOwn(view?.battle??{},'frenzyDice'));
}

// Read the *resolved* public result only. No private sheet, raw die faces or hidden target stats.
export function actionSpeech(view,locale) {
  if(Object.hasOwn(view?.battle??{},'stabilization'))return stabilizationSpeech(view,locale);
  if(view?.battle?.rebuke || (view?.battle?.rebukeResult && view.actionTerm!=null && view.actionTerm!=='spell:hellish-rebuke'))return '';
  const action=actionDescription(view,locale);
  if(Object.hasOwn(view?.battle??{},'frenzyDice'))return frenzySpeech(view,locale,action);
  if(view?.battle?.potentCantrip===true)return potentSpeech(view,locale,action);
  const rebuke=rebukeSpeech(view,locale,action);
  if(rebuke!==null)return rebuke;
  const canDescribeCheck=view?.phase==='PLAY' && !view.finale && view.lastRoll && !view.plan &&
    view.company?.worldTerms?.locale!==locale && Object.hasOwn(alphabet,locale) && typeof view.actionTerm==='string';
  if(!action && !canDescribeCheck)return '';
  const description=action?action.name+'. '+action.text:'';
  const ru=locale==='RU';
  if(view.lastRoll && !view.plan) {
    const latest=view.recent?.at(-1)?.gm;
    if(latest?.kind!=='SCENE' || typeof latest.reply!=='string' || latest.reply!==view.lastRoll.outcome || latest.reply!==view.answer?.reply ||
       latest.development!==view.answer?.development || view.answer?.kind!=='SCENE')return '';
    const extra=sceneConsequence(latest).trim();
    const consequence=extra?' '+extra:'';
    if(!action)return (latest.reply+consequence).trim();
    return (description+' '+(view.lastRoll.success?(ru?'Успех. ':'Success. '):(ru?'Неудача. ':'Failure. '))+latest.reply+consequence).trim();
  }
  const battle=view.battle,martial=['MARTIAL_ARTS','FLURRY_OF_BLOWS'].includes(view.actionTerm);
  if(!battle || view.actionTerm==='spell:hellish-rebuke' || !['spell:','weapon:'].some(prefix=>view.actionTerm.startsWith(prefix)) && !martial)return description;
  const healing=['spell:healing-word','spell:cure-wounds'].includes(view.actionTerm);
  if(healing && Number.isSafeInteger(battle.healed))return description+(ru?' Восстановлено хитов — ':' Hit points restored — ')+battle.healed+'.';
  // Outcome and actual damage are independent public facts, including Potent Cantrip.
  // Never derive damage or ongoing riders from whether the attack/save succeeded.
  const outcome=battle.spellSave?.success===true?(ru?' Цель прошла спасбросок.':' The target made the save.')
    :!healing && battle.hit===false?(ru?' Промах.':' A miss.') : '';
  const damage=!healing && battle.spellSave?.success!==true && (!martial || battle.hit===true) && Number.isSafeInteger(battle.damage) && battle.damage>0
    ?(ru?' Урон — ':' Damage — ')+battle.damage+'.' : '';
  return description+outcome+damage;
}
