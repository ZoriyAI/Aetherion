import {stepDecision} from './campaign-step-contract.mjs';
import {recklessDecision} from './campaign-reckless-contract.mjs';
import {rageDecision} from './campaign-rage-contract.mjs';
import {arcaneDecision} from './campaign-arcane-contract.mjs';
import {longRestDecision} from './campaign-long-rest.mjs';
import {recoveryWaitDecision} from './campaign-recovery-wait.mjs';
import {bardicDecision} from './campaign-bardic-contract.mjs';
import {martialDecision,martialReaction} from './campaign-martial-contract.mjs';
import {mobilityDecision} from './campaign-mobility-contract.mjs';
import {handsDecision} from './campaign-hands-contract.mjs';
import {sneakDecision} from './campaign-sneak.mjs';
import {windDecision} from './campaign-wind-contract.mjs';
import {growthDecision} from './campaign-growth.mjs';
import {fightingStyleDecision} from './campaign-style-contract.mjs';
import {finaleDecision} from './campaign-finale-contract.mjs';
import {workFields,legalWork,workDecision} from './campaign-work.mjs';
import {hireFields,legalHire,hireDecision} from './campaign-hire.mjs';
import {parleyDecision} from './campaign-parley.mjs';
import {journeyActivity,journeyDecision} from './campaign-journey.mjs';
import {purchaseFields,goldInput,legalPurchase} from './campaign-purchase.mjs';
import {legalGear} from './campaign-gear-contract.mjs';
import {spellList,battleOrder,rebukeWindow,promptLocaleDecision,heroGenderInput,worldLoreInput} from './campaign-validation.mjs';

const projectedDecisions = [fightingStyleDecision,longRestDecision,recoveryWaitDecision,arcaneDecision,bardicDecision,promptLocaleDecision,
  handsDecision,windDecision,growthDecision,finaleDecision];
const objectInput = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
export const emptyInput = value => objectInput(value) && Object.keys(value).length === 0;
const rallyInput = value => objectInput(value)
  && (value.join === false && Object.keys(value).sort().join(',') === 'join'
    || value.join === true && [30,35].includes(value.speed) && Object.keys(value).sort().join(',') === 'join,speed');
export const battleInput = value => objectInput(value) && Object.keys(value).join(',') === 'order'
  && battleOrder(value.order) && !value.order.startsWith('ACCEPT') && !['DECLINE','HELLISH_REBUKE','DECLINE_REBUKE'].includes(value.order);
export function reactionOrder(value) {
  if (!objectInput(value) || typeof value.accept !== 'boolean') return null;
  const keys = Object.keys(value).sort().join(',');
  if (keys === 'accept,spell') return value.spell === 'spell:hellish-rebuke' ? (value.accept ? 'HELLISH_REBUKE' : 'DECLINE_REBUKE') : null;
  if (keys === 'accept,martial') return value.accept && martialReaction(value.martial) ? value.martial : null;
  if (keys === 'accept') return value.accept ? 'ACCEPT' : 'DECLINE';
  if (!value.accept || value.weapon !== true) return null;
  const twoHands = Object.hasOwn(value,'twoHands');
  const mastery = Object.hasOwn(value,'mastery');
  if (twoHands && value.twoHands !== true || mastery && !(twoHands ? ['SAP','TOPPLE'] : ['SAP','VEX','SLOW','TOPPLE']).includes(value.mastery)
    || keys !== ['accept',...(mastery ? ['mastery'] : []),...(twoHands ? ['twoHands'] : []),'weapon'].join(',')) return null;
  return 'ACCEPT_' + (mastery ? value.mastery : 'WEAPON') + (twoHands ? '_2H' : '');
}

/** @typedef {'ENVELOPE'|'ACTIVE'} CommandUse */
/**
 * Owns client eligibility for serialization, dispatch and pending recovery.
 * Domain contracts consume Kotlin projections; this class does not calculate effects.
 * ENVELOPE preserves the historical factory contract used to construct stale recovery
 * inputs. ACTIVE additionally enforces the current handoff, rally and purchase gates.
 */
export class CampaignCommandPolicy {
  /** @param {readonly string[]} verbs Existing protocol vocabulary. */
  constructor(verbs) { this.verbs = new Set(verbs); }

  /** @param {CommandUse} use */
  allows(view,verb,input,use = 'ACTIVE') {
    if (!this.verbs.has(verb) || !objectInput(input)) return false;
    if (!this.contractsAllow(view,verb,input) || !this.activityAllows(view,verb,input)
      || !this.selectionAllows(view,verb,input)) return false;
    return use === 'ENVELOPE' || this.activeAllows(view,verb,input);
  }

  contractsAllow(view,verb,input) {
    return Boolean(heroGenderInput(verb,input) && worldLoreInput(verb,input)
      && projectedDecisions.every(decision => decision(view,verb,input)) && this.battleAllows(view,verb,input));
  }

  battleAllows(view,verb,input) {
    if (!stepDecision(view,verb,input) || !recklessDecision(view,verb,input) || !rageDecision(view,verb,input) || !martialDecision(view,verb,input)
      || !sneakDecision(view,verb,input) || !mobilityDecision(view,verb,input)) return false;
    if (!['BATTLE','REACT'].includes(verb)) return true;
    const battle = view?.battle;
    if (view?.phase !== 'PLAY' || !battle || battle.ended || battle.next !== view.seat) return false;
    if (verb === 'BATTLE') return !battle.reaction && battleInput(input) && battle.legal.includes(input.order);
    const order = reactionOrder(input);
    if (Object.hasOwn(input,'spell') && !rebukeWindow(view)) return false;
    return Boolean(battle.reaction && order !== null && battle.legal.includes(order));
  }

  activityAllows(view,verb,input) {
    if (journeyActivity(view) && !journeyDecision(verb,input)) return false;
    if (view?.activity?.kind === 'WORK' && !workDecision(view,verb,input)) return false;
    if (view?.activity?.kind === 'HIRE' && !hireDecision(view,verb,input)) return false;
    if (view?.parley && !parleyDecision(verb,input)) return false;
    if (verb !== 'CONFIRM') return true;
    if (workFields(input) && !legalWork(view,input)) return false;
    if (hireFields(input) && !legalHire(view,input)) return false;
    return !(view?.activity?.kind === 'BUY' || !hireFields(input) && purchaseFields(input)) || legalPurchase(view,input);
  }

  selectionAllows(view,verb,input) {
    if (verb === 'SHEET' && !this.sheetAllows(view,input)) return false;
    if (verb === 'CONTINUE' && (view?.phase !== 'PLAY' || !emptyInput(input))) return false;
    if (verb === 'CONFIRM' && Object.hasOwn(input,'opponents') && !this.groupAllows(view,input)) return false;
    if (verb === 'GEAR' && !legalGear(view,input)) return false;
    return !view?.pack?.offer || verb === 'CONTINUE' || verb === 'GEAR' && legalGear(view,input);
  }

  sheetAllows(view,input) {
    if (!goldInput(input)) return false;
    if (['classGold','backgroundGold'].some(key => Object.hasOwn(input,key))
      && (view?.phase !== 'PLAY' || view.sheet || !view.startingGold)) return false;
    return !Object.hasOwn(input,'spells') || view?.phase === 'PLAY' && !view.sheet
      && spellList(input.spells) && input.spells.length > 0
      && input.spells.every(id => view.spellOptions?.includes(id));
  }

  groupAllows(view,input) {
    const group = view?.activity?.group;
    return Boolean(group && [30,35].includes(input.speed) && Object.keys(input).sort().join(',') === 'opponents,speed'
      && Array.isArray(input.opponents) && input.opponents[0] === group.primary
      && input.opponents.every(id => id === group.primary || group.options.some(option => option.id === id))
      && new Set(input.opponents).size === input.opponents.length
      && (group.invitees.length > 0 || input.opponents.length >= 2));
  }

  activeAllows(view,verb,input) {
    if (view?.phase === 'HANDOFF') return verb === 'REVEAL' && emptyInput(input);
    if (verb === 'REVEAL') return false;
    if (verb === 'CONFIRM' && Object.hasOwn(input,'join') && !view?.rally) return false;
    if (view?.activity?.kind === 'BUY'
      && !(['CONTINUE','CANCEL'].includes(verb) && emptyInput(input) || verb === 'CONFIRM' && legalPurchase(view,input))) return false;
    return !view?.rally || verb === 'CONTINUE' || verb === 'CONFIRM' && rallyInput(input);
  }
}
