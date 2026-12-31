import {stepOrders,crossOrder,validateStepView} from './campaign-step-contract.mjs';
import {validateFrenzyView} from './campaign-frenzy.mjs';
import {targetedSpellIds,spellRiderActions} from './campaign-spellwords.mjs';
import {fontBattleOrder} from './campaign-font.mjs';
import {healingOrder} from './campaign-healing.mjs';
import {recklessOrder,validateRecklessView} from './campaign-reckless-contract.mjs';
import {validateRageView,rageOrders} from './campaign-rage-contract.mjs';
import {missileOrder} from './campaign-missile-contract.mjs';
import {actionDescription,validAppearances,addressedMessage} from './campaign-appearance.mjs';
import {validateArcaneView} from './campaign-arcane-contract.mjs';
import {isLongRest,validateLongRest} from './campaign-long-rest.mjs';
import {validateRecoveryWait} from './campaign-recovery-wait.mjs';
import {validateBardicView} from './campaign-bardic-contract.mjs';
import {martialOrder,martialReaction,validateMartialView} from './campaign-martial-contract.mjs';
import {mobilityOrders,validateMobilityView} from './campaign-mobility-contract.mjs';
import {validateHandsView} from './campaign-hands-contract.mjs';
import {validateSneakView} from './campaign-sneak.mjs';
import {validateWindView} from './campaign-wind-contract.mjs';
import {validateGrowthView} from './campaign-growth.mjs';
import {validateFightingStyleView} from './campaign-style-contract.mjs';
import {validateFactLog} from './campaign-fact-log.mjs';
import {validateChronicleLog} from './campaign-chronicle-log.mjs';
import {validateFinaleView} from './campaign-finale-contract.mjs';
import {validateReferenceCards} from './campaign-reference.mjs';
import {validateServiceLog} from './campaign-service-log.mjs';
import {validateWorkView} from './campaign-work.mjs';
import {validateHireView} from './campaign-hire.mjs';
import {validateParleyView} from './campaign-parley.mjs';
import {validateJourneyView} from './campaign-journey.mjs';
import {validatePurchaseView} from './campaign-purchase.mjs';
import {validateGearView,validateTrainingView} from './campaign-gear-contract.mjs';
import {classes} from './campaign-words.mjs';
// ADR-0108: unspecified identity fields stay absent, including restored operations.
const heroIdentity = hero => (!Object.hasOwn(hero ?? {},'gender') || ['MALE','FEMALE'].includes(hero.gender))
  && (!Object.hasOwn(hero ?? {},'heritage') || loreText(hero.heritage,60)
    && Object.keys(hero).every(key=>['seat','character','basis','skin','gender','heritage','originId','species','elvenLineage'].includes(key)))
  && (!Object.hasOwn(hero ?? {},'originId') || typeof hero.originId==='string' && /^origin-[1-6]$/.test(hero.originId) && loreText(hero.heritage,60))
  && validSpeciesChoice(hero);
function linkedIdentity(hero,terms) {
  if (!hero.originId) return true;
  const index=Number(hero.originId.at(-1))-1;
  return terms?.setting?.origins?.[index]?.id===hero.originId && terms.setting.peoples?.[index]===hero.heritage;
}
const speciesKeys=['AASIMAR','DRAGONBORN','DWARF','ELF','GNOME','GOLIATH','HALFLING','HUMAN','ORC','TIEFLING'];
function validSpeciesChoice(hero) {
  if (Object.hasOwn(hero ?? {},'species') && !speciesKeys.includes(hero.species)) return false;
  return hero?.species==='ELF' ? ['DROW','HIGH','WOOD'].includes(hero.elvenLineage) : !Object.hasOwn(hero ?? {},'elvenLineage');
}
function validPortraits(terms) {
  if (!Object.hasOwn(terms ?? {},'portraits')) return true;
  const entries=terms.portraits;
  return !!entries && typeof entries==='object' && !Array.isArray(entries) && Object.keys(entries).length>0
    && Object.entries(entries).every(([basis,p])=>classes.includes(basis) && !!p && Object.keys(p).sort().join(',')==='hook,path'
      && loreText(terms.names?.['class'+basis],60) && loreText(p.path,39) && loreText(p.hook,180)
      && (!terms.lore?.[basis] || terms.lore[basis].hook===p.hook));
}
function validSpecies(terms) {
  if (!Object.hasOwn(terms ?? {},'species')) return true;
  const map=terms.species;
  return !!map && typeof map==='object' && !Array.isArray(map) && Object.keys(map).length===speciesKeys.length
    && speciesKeys.every(key=>map[key] && Object.keys(map[key]).sort().join(',')==='description,title'
      && loreText(map[key].title,45) && loreText(map[key].description,180))
    && new Set(Object.values(map).map(it=>it.title.trim().toLowerCase())).size===speciesKeys.length;
}
export function heroGenderInput(verb,input) {
  return !['CREATE','EDIT'].includes(verb) || !Array.isArray(input?.heroes) || input.heroes.every(hero=>heroIdentity(hero)
    && (verb==='EDIT' && !Object.hasOwn(input,'worldTerms') || linkedIdentity(hero,input.worldTerms)));
}
// Only the new optional evidence is checked here; legacy dictionaries retain their wire shape.
export function worldLoreInput(verb,input) {
  return !['CREATE','EDIT'].includes(verb) || validWorldLore(input?.worldTerms) && validWorldSetting(input?.worldTerms);
}
export function validWorldSetting(terms) {
  if (!validSpecies(terms) || !validPortraits(terms) || !validAppearances(terms)) return false;
  const hasSetting=Object.hasOwn(terms ?? {},'setting');
  if (!hasSetting && !terms?.species && !terms?.portraits && !terms?.appearances) return true;
  const setting = terms.setting;
  return ['RU','EN'].includes(terms.locale)
    && Object.keys(terms).filter(key=>!['lore','setting','species','portraits','appearances'].includes(key)).sort().join(',') === 'locale,names'
    && terms.names && typeof terms.names === 'object' && !Array.isArray(terms.names)
    && (!hasSetting || !!setting && typeof setting==='object' && !Array.isArray(setting)
    && Object.keys(setting).filter(key=>key!=='origins').sort().join(',') === 'era,peoples,principles,world'
    && loreText(setting.world,90) && loreText(setting.era,90)
    && settingList(setting.principles,1,4,160) && settingList(setting.peoples,0,6,60) && validOrigins(setting));
}
function validOrigins(setting) {
  if (!Object.hasOwn(setting,'origins')) return true;
  const {origins,peoples}=setting;
  return Array.isArray(origins) && origins.length>0 && origins.length===peoples.length
    && [...origins].every((entry,index)=>entry && Object.keys(entry).sort().join(',')==='background,example,id,life'
      && entry.id==='origin-'+(index+1) && ['ACOLYTE','CRIMINAL','SAGE','SOLDIER'].includes(entry.background)
      && loreText(entry.life,140) && loreText(entry.example,140));

}
function settingList(value,min,max,limit) {
  return Array.isArray(value) && value.length >= min && value.length <= max
    && [...value].every(item=>loreText(item,limit)) && new Set(value).size === value.length;
}
function validWorldLore(terms) {
  if (!Object.hasOwn(terms ?? {},'lore')) return true;
  const lore = terms.lore;
  if (!['RU','EN'].includes(terms.locale) || !lore || typeof lore !== 'object' || Array.isArray(lore)) return false;
  const entries = Object.entries(lore);
  return entries.length >= 1 && entries.length <= 12 && entries.every(([basis,entry]) => classes.includes(basis)
    && entry && typeof entry === 'object' && !Array.isArray(entry)
    && Object.keys(entry).sort().join(',') === 'hook,pageId,sourceTitle,title'
    && loreText(entry.title,36) && /^[\p{L}\p{M}]+(?:[ '\u2019-][\p{L}\p{M}]+)*$/u.test(entry.title)
    && entry.title === terms.names?.['class'+basis]
    && loreText(entry.hook,180) && loreText(entry.sourceTitle,85)
    && Number.isSafeInteger(entry.pageId) && entry.pageId >= 1 && entry.pageId <= 2147483647);
}
function loreText(value,limit) {
  return typeof value === 'string' && value.length >= 1 && value.length <= limit
    && /\p{L}/u.test(value) && !/[\u0000-\u001f\u007f-\u009f\p{Cf}\p{Zl}\p{Zp}<>\[\]{}\\`]/u.test(value)
    && !/(?:[a-z][a-z0-9+.-]*:\/\/|www\.|(?:https?|ftp|mailto|javascript|data):|(?<![\p{L}\p{N}_])[\p{L}\p{N}-]+\.(?:org|com|net|ru|io|wiki)(?![\p{L}\p{N}_]))/iu.test(value);
}
// ADR-0092: the optional locale belongs to the saved FREE battle speech input.
export function promptLocaleInput(verb,input) {
  if (!Object.hasOwn(input ?? {},'promptLocale')) return true;
  return verb === 'SPEAK' && ['EN','RU'].includes(input.promptLocale) && input.confirmed === true
    && Object.keys(input).sort().join(',') === 'confirmed,line,promptLocale' && input.line?.kind === 'FREE'
    && /^p[1-4]$/.test(input.line.seat) && typeof input.line.words === 'string';
}
export function promptLocaleDecision(view,verb,input) {
  return promptLocaleInput(verb,input) && (!Object.hasOwn(input ?? {},'promptLocale')
    || view?.phase === 'PLAY' && view.battle && !view.battle.ended && input.line.seat === view.seat);
}
export function validateCampaignView(view) {
  if (view === null) return null;
  if (!view || Object.hasOwn(view,'speechReceived') || !Number.isSafeInteger(view.revision) || view.revision < 1 || !/^p[1-4]$/.test(view.seat)
    || !['DRAFT','REJECTED','PLAY','HANDOFF'].includes(view.phase)) throw Error('INVALID_RESPONSE');
  // ADR-0137: the server supplies the first public scene only for a changed PLAY place.
  if (Object.hasOwn(view,'firstVisitOpening') && (view.phase !== 'PLAY' || Object.hasOwn(view,'finale')
    || typeof view.firstVisitOpening !== 'string' || !view.firstVisitOpening.trim() || view.firstVisitOpening.length > 600)) throw Error('INVALID_RESPONSE');
  if (Object.hasOwn(view,'addressedBy') && !addressedMessage(view)) throw Error('INVALID_RESPONSE');
  validateRecoveryWait(view);
  validateFightingStyleView(view);
  if (validateFinaleView(view)) return view;
  if (view.phase === 'HANDOFF') {
    if (Object.keys(view).sort().join(',') !== 'phase,revision,seat') throw Error('INVALID_RESPONSE');
  } else if (!view.company || !Array.isArray(view.company.heroes) || !view.company.heroes.some(hero => hero.seat === view.seat)) {
    throw Error('INVALID_RESPONSE');
  }
  if (['DRAFT','PLAY'].includes(view.phase) && !view.world) throw Error('INVALID_RESPONSE');
  // Validate arrays and counter entries before class features inspect or filter them.
  if (view.phase === 'PLAY') validateRuntimeView(view);
  validateRageView(view); validateRecklessView(view); validateFrenzyView(view);
  validateBardicView(view);
  validateArcaneView(view);
  validateMobilityView(view); validateStepView(view);
  validateMartialView(view);
  validateHandsView(view);
  validateGrowthView(view);
  validateParleyView(view);
  validatePurchaseView(view);
  validateHireView(view);
  validateWorkView(view);
  validateServiceLog(view);
  validateFactLog(view);
  validateChronicleLog(view);
  validateJourneyView(view);
  validateContent(view);
  if (view.phase !== 'PLAY') validateWindView(view);
  validateSceneAdditions(view);
  validateGroupView(view);
  validateRebukeView(view);
  validateSneakView(view);
  validateGearView(view);
  validateTrainingView(view);
  validateSpellView(view);
  validateReferenceCards(view);
  return view;
}
// Same ownership and line constraints for a persisted draft and for its receipt.
export function validSpeechInput({seat,input}) {
  const line=input?.line;
  if (!/^p[1-4]$/.test(seat) || !input || typeof input!=='object' || Array.isArray(input)
    || !line || typeof line!=='object' || Array.isArray(line) || line.seat!==seat ||
    typeof line.words!=='string' || !line.words.trim() || line.words.length>512 || /[\p{Cc}\p{Cf}]/u.test(line.words) ||
    !['FREE','QUESTION','FOLLOW','DECLINE'].includes(line.kind)) return false;
  const branch=['FOLLOW','DECLINE'].includes(line.kind);
  // Legacy FREE/QUESTION commands omit the nullable thread. Validate without
  // filling it in: receipt lookup and retry must keep the original wire bytes.
  const threaded=Object.hasOwn(line,'thread');
  if (branch ? !['CENTRAL','SIDE'].includes(line.thread) : threaded && line.thread!==null) return false;
  const localized=Object.hasOwn(input,'promptLocale');
  return Object.keys(line).sort().join(',')===(threaded?'kind,seat,thread,words':'kind,seat,words')
    && Object.keys(input).sort().join(',')===(localized?'confirmed,line,promptLocale':'confirmed,line')
    && (!localized || line.kind==='FREE' && promptLocaleInput('SPEAK',input))
    && typeof input.confirmed==='boolean' && (line.kind==='QUESTION'||input.confirmed);
}
// ADR-0088: this temporary marker belongs only to an exact speech-check read.
export function speechProjection(input,result) {
  const view = result.view, check = input.checkSpeech;
  if (Object.hasOwn(result,'speechReceived')) throw Error('INVALID_RESPONSE');
  if (!view || !Object.hasOwn(view,'speechReceived')) return {view,received:false};
  if (Object.keys(input).sort().join(',') !== 'checkSpeech,gameId'
    || typeof input.gameId !== 'string' || !/^[a-f0-9]{32}$/.test(input.gameId) || result.gameId !== input.gameId
    || !check || Object.keys(check).sort().join(',') !== 'expected,input,operation,seat,verb'
    || typeof check.operation !== 'string' || !/^[a-f0-9]{32}$/.test(check.operation)
    || !Number.isSafeInteger(check.expected) || check.expected < 0 || !/^p[1-4]$/.test(check.seat) || check.verb !== 'SPEAK'
    || !validSpeechInput(check) || view.speechReceived !== true || view.phase !== 'PLAY'
    || view.seat !== check.seat || view.revision !== check.expected + 1) throw Error('INVALID_RESPONSE');
  const {speechReceived,...projection} = view;
  return {view:projection,received:true};
}
function validateContent(view) {
  if (Object.hasOwn(view,'actionTerm') && !actionDescription(view,view.company?.worldTerms?.locale))throw Error('INVALID_RESPONSE');
  if (view.phase === 'HANDOFF') return;
  const {company,world} = view;
  if (company.heroes.length < 1 || company.heroes.length > 4 || typeof company.premise !== 'string'
    || !company.heroes.some(hero => hero.seat === company.starter)
    || company.heroes.some((hero,i) => hero.seat !== 'p' + (i + 1) || typeof hero.character !== 'string'
      || !heroIdentity(hero) || !linkedIdentity(hero,company.worldTerms)) || !validWorldLore(company.worldTerms) || !validWorldSetting(company.worldTerms)) throw Error('INVALID_RESPONSE');
  if (view.phase === 'REJECTED') return;
  if (['place','person','need','opening','central','side'].some(key => typeof world[key] !== 'string')) throw Error('INVALID_RESPONSE');
  if (view.phase === 'DRAFT') return;
  if (!Array.isArray(view.recent) || !view.decisions || typeof view.decisions !== 'object') throw Error('INVALID_RESPONSE');
  validateWindView(view);
  validateWeaponView(view);
  if (view.answer) validateNarration(view.answer);
  for (const event of view.recent) { validateNarration(event.gm); validateLine(event.hero); }
  if (view.pending) validateLine(view.pending);
  if (view.plan && (typeof view.plan.skill !== 'string' || typeof view.plan.ability !== 'string'
    || !Number.isSafeInteger(view.plan.dc) || typeof view.plan.onSuccess !== 'string'
    || typeof view.plan.onFailure !== 'string')) throw Error('INVALID_RESPONSE');
}
function validateSceneAdditions(view) {
  const {people,activity,battle,canPrepareCure,preparedCureWounds} = view;
  const residentIds = ['resident:opening','resident:second','resident:third'];
  // The extension is atomic across the roster; old saved views keep their exact shape.
  const identified = Array.isArray(people) && people.some(person => person && (Object.hasOwn(person,'id') || Object.hasOwn(person,'role')));
  const suffix = identified && typeof people[0]?.id === 'string' ? people[0].id.slice(residentIds[0].length) : '';
  if (people !== undefined && (!['DRAFT','PLAY'].includes(view.phase) || !Array.isArray(people)
    || people.length < 1 || people.length > 3 || identified && suffix !== '' && !/^:[a-f0-9]{32}$/.test(suffix)
    || people.some((person,index) => !person || typeof person !== 'object' || Array.isArray(person)
      || Object.keys(person).sort().join(',') !== (identified ? 'down,id,need,person,role,wounded' : 'down,need,person,wounded')
      || identified && (person.id !== residentIds[index] + suffix || typeof person.role !== 'string' || !person.role.trim() || person.role.length > 80)
      || typeof person.person !== 'string' || !person.person.trim() || typeof person.need !== 'string'
      || typeof person.down !== 'boolean' || typeof person.wounded !== 'boolean')
    || people[0].person !== view.world.person || people[0].need !== view.world.need)) throw Error('INVALID_RESPONSE');
  const named = value => typeof value === 'string' && value.trim() && (!people || people.some(person => person.person === value));
  for (const target of [activity?.kind === 'DUEL' ? activity : null,battle]) {
    if (target && (target.person !== undefined && !named(target.person)
      || (people?.length > 1 && target.person === undefined))) throw Error('INVALID_RESPONSE');
  }
  if (activity && !['DUEL','BUY','HIRE','WORK','AID'].includes(activity.kind) && activity.person != null) throw Error('INVALID_RESPONSE');
  for (const value of [canPrepareCure,preparedCureWounds]) {
    if (value !== undefined && (view.phase !== 'PLAY' || typeof value !== 'boolean')) throw Error('INVALID_RESPONSE');
  }
  if (canPrepareCure === true && view.sheet) throw Error('INVALID_RESPONSE');
  if (battle?.healed != null && (!Number.isSafeInteger(battle.healed) || battle.healed < 0)) throw Error('INVALID_RESPONSE');
}
function validateRuntimeView(view) {
  const {runtime,activity,rest,battle} = view;
  const integer = value => Number.isSafeInteger(value) && value >= 0;
  const count = value => value && integer(value.left) && integer(value.maximum) && value.left <= value.maximum;
  if (runtime && (!integer(runtime.currentHp) || !integer(runtime.maxHp) || runtime.currentHp > runtime.maxHp
    || !integer(runtime.tempHp) || !runtime.death || !integer(runtime.death.successes) || !integer(runtime.death.failures)
    || typeof runtime.death.stable !== 'boolean' || typeof runtime.death.dead !== 'boolean'
    || !Array.isArray(runtime.conditions) || runtime.conditions.some(key => !conditionNames.includes(key))
    || !integer(runtime.exhaustion) || !Array.isArray(runtime.slots) || runtime.slots.some(slot => !integer(slot.circle)
      || !integer(slot.used) || !integer(slot.maximum) || slot.used > slot.maximum || !integer(slot.shortRestRecovery))
    || !(runtime.concentration === null || typeof runtime.concentration === 'string')
    || !Array.isArray(runtime.resources) || runtime.resources.some(pool => !count(pool) || !poolNames.includes(pool.pool))
    || !Number.isFinite(runtime.movementLeft) || runtime.movementLeft < 0 || !Array.isArray(runtime.availableHitDice)
    || runtime.availableHitDice.some(sides => ![4,6,8,10,12,20,100].includes(sides))
    || !(runtime.lastLongRest === null || integer(runtime.lastLongRest)))) throw Error('INVALID_RESPONSE');
  if (activity && !['SHORT','LONG','DUEL','BUY','HIRE','WORK','WALK','AID'].includes(activity.kind)) throw Error('INVALID_RESPONSE');
  validateLongRest(view);
  if (rest && !isLongRest(view) && (typeof rest.canSpend !== 'boolean' || !integer(rest.healed)
    || !(rest.face == null || integer(rest.face)))) throw Error('INVALID_RESPONSE');
  if (battle && (!/^p[1-4]$|^npc$/.test(battle.next) || typeof battle.reaction !== 'boolean'
    || typeof battle.ended !== 'boolean' || !integer(battle.round) || !Number.isFinite(battle.distance) || battle.distance < 0
    || typeof battle.canAct !== 'boolean' || typeof battle.canMove !== 'boolean'
    || !(battle.hit == null || typeof battle.hit === 'boolean') || !(battle.damage == null || integer(battle.damage))
    || !Array.isArray(battle.dice) || battle.dice.some(face => !integer(face)) || !Array.isArray(battle.legal)
    || battle.legal.some(order => !battleOrder(order))
    || battle.ended && !battleOutcomes.includes(battle.outcome))) throw Error('INVALID_RESPONSE');
}
const residentIds = ['resident:opening','resident:second','resident:third'];
export function battleOrder(value) { return stepOrders.includes(value) || Boolean(crossOrder(value)) || fontBattleOrder(value) !== null || Boolean(recklessOrder(value)) || battleOrders.includes(value) || martialOrder(value) || martialReaction(value) || targetOrder(value) || Boolean(missileOrder(value)); }
function targetOrder(value) {
  if (typeof value !== 'string') return false;
  const separator = value.indexOf(':');
  if (Object.hasOwn(targetedSpellIds,value.slice(0,separator)) && /^(p[1-4]|resident:(opening|second|third))$/.test(value.slice(separator+1))) return true;
  return /^HELP_STABILIZE:p[1-4]$/.test(value) || Boolean(healingOrder(value)) || /^(STRIKE|WEAPON(?:_2H)?|APPROACH|RETREAT|HELP_ATTACK|CURE|SAP(?:_2H)?|VEX|SLOW|PUSH5(?:_2H)?|PUSH10(?:_2H)?|TOPPLE(?:_2H)?):(p[1-4]|resident:(opening|second|third))$/.test(value);
}
function validateGroupView(view) {
  const {activity,battle,rally,company,people} = view;
  const names = new Map(company?.heroes.map(hero => [hero.seat,hero.character]) ?? []);
  for (const [index,person] of (people ?? (view.world ? [view.world] : [])).entries()) names.set(residentIds[index],person.person);
  const group = activity?.group;
  if (group !== undefined) {
    if (view.phase !== 'PLAY' || activity.kind !== 'DUEL' || !group
      || Object.keys(group).sort().join(',') !== 'invitees,options,primary'
      || !residentIds.includes(group.primary) || !names.has(group.primary)
      || names.get(group.primary) !== (activity.person ?? view.world.person)
      || !Array.isArray(group.options) || group.options.some(option => !option
        || Object.keys(option).sort().join(',') !== 'id,name'
        || !residentIds.includes(option.id) || option.id === group.primary || names.get(option.id) !== option.name)
      || new Set(group.options.map(option => option.id)).size !== group.options.length
      || !Array.isArray(group.invitees) || group.invitees.some(seat => seat === view.seat || !company.heroes.some(hero => hero.seat === seat))
      || new Set(group.invitees).size !== group.invitees.length) throw Error('INVALID_RESPONSE');
  }
  if (rally !== undefined && (view.phase !== 'PLAY' || !rally
    || Object.keys(rally).sort().join(',') !== 'opponents,starter'
    || rally.starter === view.seat || !company.heroes.some(hero => hero.seat === rally.starter)
    || !Array.isArray(rally.opponents) || !rally.opponents.length
    || rally.opponents.some(name => typeof name !== 'string' || !name.trim() || !residentIds.some(id => names.get(id) === name))
    || new Set(rally.opponents).size !== rally.opponents.length
    || activity || battle || view.rest || view.plan)) throw Error('INVALID_RESPONSE');
  if (!battle) return;
  const grouped = battle.members !== undefined || battle.acting !== undefined;
  if (grouped && (view.phase !== 'PLAY' || !Array.isArray(battle.members) || !battle.members.length
    || battle.members.some(member => !member || Object.keys(member).sort().join(',') !== ['down','id','name',...(Object.hasOwn(member,'prone') ? ['prone'] : []),...(Object.hasOwn(member,'stable') ? ['stable'] : []),'x','y'].join(',')
      || Object.hasOwn(member,'stable') && (member.stable !== true || !member.down || !company.heroes.some(hero => hero.seat === member.id))
      || Object.hasOwn(member,'prone') && typeof member.prone !== 'boolean'
      || !names.has(member.id) || names.get(member.id) !== member.name
      || !Number.isSafeInteger(member.x) || !Number.isSafeInteger(member.y) || typeof member.down !== 'boolean')
    || new Set(battle.members.map(member => member.id)).size !== battle.members.length
    || !battle.members.some(member => member.id === battle.acting)
    || (battle.next === 'npc' ? !residentIds.includes(battle.acting) : battle.acting !== battle.next)
    || battle.next !== 'npc' && !battle.members.some(member => member.id === battle.next))) throw Error('INVALID_RESPONSE');
  if (battle.effects !== undefined && (!grouped || !Array.isArray(battle.effects)
    || battle.effects.some(effect => !effect || Object.keys(effect).sort().join(',') !== 'mastery,source,target'
      || !['SAP','VEX','SLOW'].includes(effect.mastery)
      || !battle.members.some(member => member.id === effect.source) || !battle.members.some(member => member.id === effect.target)))) throw Error('INVALID_RESPONSE');
  validateStabilization(battle,grouped,company);
  validateAttackHelp(battle,grouped);
  validateSpellRiders(battle,grouped);
  validateDefensiveState(view,grouped);
  validateSpellSave(battle,grouped);
  validatePotentCantrip(battle);
  for (const order of battle.legal) {
    const missile = missileOrder(order);
    if (missile && (!grouped || battle.reaction || battle.ended || battle.next !== view.seat
      || missile.targets.some(id => !battle.members.some(member => member.id === id)))) throw Error('INVALID_RESPONSE');
    const targeted=recklessOrder(order)??order;
    if (targetOrder(targeted) && (!grouped || !battle.members.some(member => member.id === (healingOrder(targeted)?.target ?? targeted.slice(targeted.indexOf(':') + 1))))) throw Error('INVALID_RESPONSE');
  }
}
// Public result only: Kotlin owns Medicine modifiers, the roll and the stable transition.
function validateStabilization(battle, grouped, company) {
  if (!Object.hasOwn(battle,'stabilization')) return;
  const result=battle.stabilization;
  if (!grouped || !result || typeof result !== 'object' || Array.isArray(result)
    || Object.keys(result).sort().join(',') !== 'dc,success,target,total'
    || !company.heroes.some(hero => hero.seat === result.target)
    || !battle.members.some(member => member.id === result.target)
    || result.dc !== 10 || !Number.isSafeInteger(result.total) || typeof result.success !== 'boolean') throw Error('INVALID_RESPONSE');
}
// ADR-0154: validate public references only; the core owns alliance, reach and expiry.
function validateAttackHelp(battle, grouped) {
  if (!Object.hasOwn(battle,'attackHelp')) return;
  const help = battle.attackHelp;
  if (!Array.isArray(help) || help.length > 0 && !grouped
    || help.some(entry => !entry || typeof entry !== 'object' || Array.isArray(entry)
      || Object.keys(entry).sort().join(',') !== 'helper,target'
      || entry.helper === entry.target
      || !battle.members.some(member => member.id === entry.helper)
      || !battle.members.some(member => member.id === entry.target))
    || new Set(help.map(entry => JSON.stringify([entry.helper,entry.target]))).size !== help.length) throw Error('INVALID_RESPONSE');
}
function validateSpellRiders(battle, grouped) {
  if (!Object.hasOwn(battle,'spellRiders')) return;
  const riders=battle.spellRiders;
  if (!grouped || battle.ended || !Array.isArray(riders) || !riders.length
    || riders.some(rider => !rider || Array.isArray(rider) || typeof rider !== 'object'
      || Object.keys(rider).sort().join(',') !== 'source,spell,target'
      || !Object.hasOwn(spellRiderActions,rider.spell) || rider.source === rider.target
      || !battle.members.some(member => member.id === rider.source)
      || !battle.members.some(member => member.id === rider.target))
    || new Set(riders.map(rider => JSON.stringify([rider.source,rider.target,rider.spell]))).size !== riders.length) throw Error('INVALID_RESPONSE');
}
function validateDefensiveState(view, grouped) {
  const {battle,company,pending} = view;
  const beams = Object.hasOwn(battle,'spellBeamsRemaining');
  if ((beams || battle.legal.includes('END_ELDRITCH_BLAST')) && (!beams || battle.spellBeamsRemaining !== 1
    || view.growth?.level !== 5 || battle.next !== view.seat || battle.reaction || battle.ended || pending
    || !battle.legal.includes('END_ELDRITCH_BLAST')
    || battle.legal.some(order => order !== 'END_ELDRITCH_BLAST' && !/^ELDRITCH_BLAST:(p[1-4]|resident:(opening|second|third))$/.test(order)))) throw Error('INVALID_RESPONSE');
  if (Object.hasOwn(battle,'movementLeft') && (!Number.isFinite(battle.movementLeft) || battle.movementLeft < 0
    || battle.ended || battle.reaction || pending || !battle.legal.includes('END_TURN'))) throw Error('INVALID_RESPONSE');
  if (!Object.hasOwn(battle,'dodging')) return;
  const active = id => grouped ? battle.members.some(member => member.id === id && !member.down)
    : id === 'npc' || company.heroes.some(hero => hero.seat === id);
  if (battle.ended || !Array.isArray(battle.dodging) || !battle.dodging.length
    || battle.dodging.some(id => typeof id !== 'string' || !active(id))
    || new Set(battle.dodging).size !== battle.dodging.length) throw Error('INVALID_RESPONSE');
}
function validateSpellSave(battle, grouped) {
  if (!Object.hasOwn(battle,'spellSave')) return;
  const save = battle.spellSave;
  if (!grouped || !save || Array.isArray(save) || typeof save !== 'object'
    || Object.keys(save).sort().join(',') !== 'ability,automaticFailure,dc,success,target'
    || !battle.members.some(member => member.id === save.target) || save.ability !== 'DEX'
    || !Number.isSafeInteger(save.dc) || save.dc <= 0 || typeof save.success !== 'boolean'
    || typeof save.automaticFailure !== 'boolean' || save.automaticFailure && save.success
    || battle.hit !== null || !Number.isSafeInteger(battle.damage) || battle.damage < 0
    || save.success && battle.damage > 0 && battle.potentCantrip !== true) throw Error('INVALID_RESPONSE');
}
// The server identifies the feature; the browser never recalculates its damage.
function validatePotentCantrip(battle) {
  if (!Object.hasOwn(battle,'potentCantrip')) return;
  const avoided = battle.hit === false && !Object.hasOwn(battle,'spellSave')
    || battle.hit === null && battle.spellSave?.success === true;
  if (battle.potentCantrip !== true || !avoided || !Number.isSafeInteger(battle.damage) || battle.damage < 0) throw Error('INVALID_RESPONSE');
}
const rebukeOrders = ['HELLISH_REBUKE','DECLINE_REBUKE'];
const exactRebuke = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join(',') === keys;
function rebukeTarget(view, id) {
  return view.battle?.members ? residentIds.includes(id) && view.battle.members.some(member => member.id === id)
    : id === 'npc';
}
// Server legal choices own eligibility. The phone checks the complete projected window.
export function rebukeWindow(view) {
  const battle = view?.battle, offer = battle?.rebuke;
  return view?.phase === 'PLAY' && battle && !battle.ended && battle.reaction === true && battle.next === view.seat
    && !Object.hasOwn(battle,'rebukeResult') && !Object.hasOwn(battle,'spellSave')
    && exactRebuke(offer,'attacker,damage,dc') && rebukeTarget(view,offer.attacker)
    && Number.isSafeInteger(offer.damage) && offer.damage > 0 && Number.isSafeInteger(offer.dc) && offer.dc > 0
    && Array.isArray(battle.legal) && battle.legal.length === 2 && rebukeOrders.every(order => battle.legal.includes(order));
}
function validateRebukeView(view) {
  const battle = view.battle;
  if (!battle) return;
  if ((Object.hasOwn(battle,'rebuke') || battle.legal?.some(order => rebukeOrders.includes(order)))
    && !rebukeWindow(view)) throw Error('INVALID_RESPONSE');
  if (!Object.hasOwn(battle,'rebukeResult')) return;
  const result = battle.rebukeResult;
  if (view.phase !== 'PLAY' || Object.hasOwn(battle,'rebuke') || Object.hasOwn(battle,'spellSave')
    || !exactRebuke(result,'automaticFailure,damage,dc,success,target')
    || !rebukeTarget(view,result.target) || !Number.isSafeInteger(result.dc) || result.dc <= 0
    || !Number.isSafeInteger(result.damage) || result.damage < 0 || typeof result.success !== 'boolean'
    || typeof result.automaticFailure !== 'boolean' || result.automaticFailure && result.success) throw Error('INVALID_RESPONSE');
}
export function spellList(value) {
  return Array.isArray(value) && value.every(id => typeof id === 'string' && /^spell:[a-z]+(?:-[a-z]+)*$/.test(id))
    && new Set(value).size === value.length;
}
function validateSpellView(view) {
  if (!Object.hasOwn(view,'spellOptions') && !Object.hasOwn(view,'selectedSpells')) return;
  if (view.phase !== 'PLAY' || !spellList(view.spellOptions) || !spellList(view.selectedSpells)
    || view.sheet && view.spellOptions.length || !view.sheet && view.selectedSpells.length) throw Error('INVALID_RESPONSE');
}
function validateWeaponView({weaponOptions, equippedWeapon}) {
  const identity = value => typeof value === 'string' && /^weapon:[a-z]+(?:-[a-z]+)*$/.test(value);
  if (weaponOptions !== undefined && (!Array.isArray(weaponOptions)
    || weaponOptions.some(option => !option || !identity(option.id) || typeof option.finesse !== 'boolean')
    || weaponOptions.some(option => Object.hasOwn(option,'versatile') && typeof option.versatile !== 'boolean')
    || new Set(weaponOptions.map(option => option.id)).size !== weaponOptions.length)) throw Error('INVALID_RESPONSE');
  if (equippedWeapon == null) return;
  const option = weaponOptions?.find(option => option.id === equippedWeapon.id);
  if (!option || !['STR','DEX'].includes(equippedWeapon.ability) || equippedWeapon.ability === 'DEX' && !option.finesse
    || typeof equippedWeapon.instanceId !== 'string' || !equippedWeapon.instanceId) throw Error('INVALID_RESPONSE');
}
const conditionNames = ['BLINDED','CHARMED','DEAFENED','EXHAUSTION','FRIGHTENED','GRAPPLED','INCAPACITATED','INVISIBLE','PARALYZED','PETRIFIED','POISONED','PRONE','RESTRAINED','STUNNED','UNCONSCIOUS'];
const poolNames = ['ACTION','BONUS_ACTION','REACTION','SPELL_SLOT','FOCUS','RAGE','CHANNEL_DIVINITY','SECOND_WIND','ACTION_SURGE','LAY_ON_HANDS','BARDIC_INSPIRATION'];
const battleOrders = [...rageOrders,...rebukeOrders,...mobilityOrders,'SNEAK_ATTACK','SKIP_SNEAK','ACTION_SURGE','SECOND_WIND','STRIKE','WEAPON','WEAPON_2H','ACCEPT_WEAPON_2H','ACCEPT_SAP_2H','ACCEPT_TOPPLE_2H','ACCEPT_WEAPON','ACCEPT_SAP','ACCEPT_VEX','ACCEPT_SLOW','ACCEPT_TOPPLE','APPROACH','RETREAT','DISENGAGE','DASH','DODGE','END_ELDRITCH_BLAST','END_TURN','ACCEPT','DECLINE','DEATH_SAVE','TRUCE','STAND','CONCENTRATION_SAVE','CURE_SELF'];
const battleOutcomes = ['NPC_DOWN','TRUCE','HERO_DEAD','HERO_STABLE'];
function validateNarration(value) {
  if (!value || !['ASK','RULE','ANSWER','SCENE'].includes(value.kind) || typeof value.reply !== 'string'
    || typeof value.development !== 'string') throw Error('INVALID_RESPONSE');
}
function validateLine(value) {
  if (!value || !/^p[1-4]$/.test(value.seat) || typeof value.words !== 'string'
    || !['FREE','QUESTION','FOLLOW','DECLINE'].includes(value.kind)) throw Error('INVALID_RESPONSE');
}
