import {fontBattleAction} from './campaign-font.mjs';
import {healingControls,cureHelp} from './campaign-healing.mjs';
import {recklessControls,battleOrderAction} from './campaign-reckless.mjs'; import {rageAction,rageFacts} from './campaign-rage.mjs';
import {rageOrders} from './campaign-rage-contract.mjs';
import {attackCost,battleButtons,markTurnAction,versatileHelp} from './campaign-battle-buttons.mjs';
import {missileControls} from './campaign-missile.mjs'; import {arcaneControls} from './campaign-arcane.mjs'; import {martialControls} from './campaign-martial.mjs'; import {martialOrder} from './campaign-martial-contract.mjs';
import {mobilityAction,mobilityFacts} from './campaign-mobility.mjs'; import {sneakOffer} from './campaign-sneak.mjs';
import {secondWindAction,actionSurgeFacts} from './campaign-wind.mjs'; import {workOffer} from './campaign-work.mjs';
import {journeyActivity,journeyOffer} from './campaign-journey.mjs'; import {hireOffer} from './campaign-hire.mjs';
import {speedChoice} from './campaign-speed.mjs';
import {purchaseOffer} from './campaign-purchase.mjs';
import {formKit,fact,personLabel} from './campaign-forms.mjs';
import {spellHandsWarning} from './campaign-gear.mjs';
import {spellSaveResult,rebukePresentation,spellRiders} from './campaign-check-display.mjs';
import {targetedSpellIds,targetedCantrips} from './campaign-spellwords.mjs';
const targetedSpells = Object.keys(targetedSpellIds);
function encounterPerson(view, encounter) {
  if (encounter.person != null) return encounter.person;
  if (view.people?.length > 1) throw Error('INVALID_RESPONSE');
  return view.world.person;
}
export function openBattle(view) { return view.battle && !view.battle.ended ? view.battle : null; }
export function activity(parent, env) {
  const {client,add,button,t,actions,send,document} = env;
  const proposal = client.view.activity;
  if (!proposal) return;
  if (journeyActivity(client.view)) return journeyOffer(parent,env);
  add(parent,'h3',t(proposal.kind));
  button(actions,proposal.kind === 'WORK' ? 'declineWork' : 'cancel',() => send('CANCEL'));
  if (proposal.kind === 'BUY') purchaseOffer(parent,env);
  if (proposal.kind === 'HIRE') hireOffer(parent,env);
  if (proposal.kind === 'WORK') return workOffer(parent,env);
  if (client.view.pending) add(parent,'blockquote',client.view.pending.words);
  if (['BUY','HIRE'].includes(proposal.kind)) return;
  if (proposal.kind !== 'DUEL') return button(actions,'confirmActivity',() => send('CONFIRM'));
  spellHandsWarning(parent,env);
  fact(parent,'person',encounterPerson(client.view,proposal),env);
  add(parent,'p',t('duelFacts'));
  const values = env.state.activityForm ??= {};
  const kit = formKit(document,t,values);
  const form = kit.add(parent,'form');
  speedChoice(form,values,env,kit);
  kit.button(form,'confirmActivity',null,true);
  form.onsubmit = event => {
    event.preventDefault();
    if (form.reportValidity()) send('CONFIRM',{speed:Number(values.speed)});
  };
  if (proposal.group) groupProposal(form,proposal.group,values,env);
}
function groupProposal(form, group, values, env) {
  const {add,t,send,button,client} = env;
  const choices = add(form,'fieldset');
  add(choices,'legend',t('groupCombat'));
  add(choices,'p',t('groupHelp'));
  fact(choices,'primaryOpponent',encounterPerson(client.view,client.view.activity),env);
  values.opponents ??= [];
  const controls = [];
  for (const option of group.options) {
    const label = add(choices,'label',personLabel(client.view,option.name,option.id));
    const input = add(label,'input');
    input.type = 'checkbox'; input.name = 'opponents'; input.value = option.id;
    input.checked = values.opponents.includes(option.id);
    controls.push(input);
    input.onchange = () => {
      values.opponents = controls.filter(control => control.checked).map(control => control.value);
      confirm.disabled = !group.invitees.length && !values.opponents.length;
    };
  }
  if (group.invitees.length) {
    fact(choices,'inviteHeroes',group.invitees.map(seat => client.view.company.heroes.find(hero => hero.seat === seat).character).join(' · '),env);
  }
  const confirm = button(choices,'confirmGroup',() => {
    const opponents = [group.primary,...group.options.filter(option => values.opponents.includes(option.id)).map(option => option.id)];
    if ((group.invitees.length || opponents.length > 1) && form.reportValidity()) send('CONFIRM',{speed:Number(values.speed),opponents});
  });
  confirm.disabled = !group.invitees.length && !values.opponents.length;
}
export function rally(parent, env) {
  const {client,add,t,document,send,actions,button,state} = env;
  add(parent,'h3',t('groupInvitation'));
  fact(parent,'invitedBy',client.view.company.heroes.find(hero => hero.seat === client.view.rally.starter).character,env);
  fact(parent,'opponents',client.view.rally.opponents.join(' · '),env);
  add(parent,'p',t('rallyHelp'));
  spellHandsWarning(parent,env);
  const values = state.activityForm ??= {};
  const kit = formKit(document,t,values);
  const form = add(parent,'form');
  speedChoice(form,values,env,kit);
  kit.button(form,'joinCombat',null,true);
  form.onsubmit = event => {
    event.preventDefault();
    if (form.reportValidity()) send('CONFIRM',{join:true,speed:Number(values.speed)});
  };
  button(actions,'declineCombat',() => send('CONFIRM',{join:false}));
}
export function rest(parent, env) {
  const {client,add,button,t,actions,send} = env;
  const result = client.view.rest;
  if (!result) return;
  add(parent,'h3',t('SHORT'));
  if (result.face != null) fact(parent,'die',result.face,env); fact(parent,'healed',result.healed,env);
  arcaneControls(parent,env);
  if (result.canSpend) button(actions,'REST_SPEND',() => send('REST_SPEND'));
  button(actions,result.arcane ? 'arcaneSkip' : 'REST_FINISH',() => send('REST_FINISH'));
}
export function battle(parent, env) {
  const {client,add,button,t,actions,send} = env;
  const combat = client.view.battle;
  if (!combat) return;
  if (combat.sneak) return sneakOffer(parent,env);
  parent=rebukePresentation(parent,env);
  add(parent,'h3',t('battle'));
  if (!combat.ended) spellHandsWarning(parent,env,'battle');
  actionSurgeFacts(parent,env);
  const facts=add(parent,'div','','battle-facts'); defensiveFacts(facts,combat,env);
  fact(facts,'person',encounterPerson(client.view,combat),env);
  if (combat.healed != null) fact(facts,'healed',combat.healed,env);
  for (const key of ['round','distance']) fact(facts,key,combat[key],env);
  if (combat.dice.length) fact(facts,'recentDice',combat.dice.join(' · '),env);
  spellSaveResult(facts,combat,env);
  if (combat.hit != null) fact(facts,'attackOutcome',t(combat.hit ? 'hit' : 'miss'),env);
  if (combat.damage != null) fact(facts,'damage',combat.damage,env);
  if (combat.potentCantrip === true) fact(facts,'potentCantrip',t('potentCantripResult'),env);
  fact(facts,'battleNext',combat.members?.find(member => member.id === combat.acting)?.name ?? t(combat.next),env);
  attackCost(parent,combat,env); rageFacts(parent,env); recklessControls(parent,env);
  if (combat.members) {
    const members = add(parent,'details');
    add(members,'summary',t('combatMembers'));
    for (const member of combat.members) {
      const row = add(members,'section','','fact');
      add(row,'strong',member.name);
      fact(row,'positionX',member.x,env); fact(row,'positionY',member.y,env);
      if (member.prone) add(row,'p',t('PRONE'));
      if (member.down) add(row,'p',t('residentDown'));
    }
  }
  masteryEffects(parent,combat,env); spellRiders(parent,combat,env);
  if (combat.ended) return add(parent,'p',t(combat.outcome));
  if (combat.reaction && combat.next === client.view.seat) {
    if (combat.rebuke) return;
    martialControls(parent,env,true);
    versatileHelp(parent,combat,env);
    if (combat.legal.includes('ACCEPT')) button(actions,'acceptReaction',() => send('REACT',{accept:true}));
    if (combat.legal.includes('ACCEPT_WEAPON')) button(actions,'acceptWeaponReaction',() => send('REACT',{accept:true,weapon:true}));
    if (combat.legal.includes('ACCEPT_WEAPON_2H')) {
      button(actions,'ACCEPT_WEAPON_2H',() => send('REACT',{accept:true,weapon:true,twoHands:true}))
        .setAttribute('aria-describedby','versatile-attack-help');
    }
    for (const mastery of ['SAP','VEX','SLOW','TOPPLE']) {
      if (combat.legal.includes('ACCEPT_' + mastery)) {
        add(parent,'p',t(mastery + 'Help'));
        button(actions,'ACCEPT_' + mastery,() => send('REACT',{accept:true,weapon:true,mastery}));
      }
      if (['SAP','TOPPLE'].includes(mastery) && combat.legal.includes('ACCEPT_' + mastery + '_2H')) {
        add(parent,'p',t(mastery + 'Help'));
        button(actions,'ACCEPT_' + mastery + '_2H',() => send('REACT',{accept:true,weapon:true,twoHands:true,mastery}))
          .setAttribute('aria-describedby','versatile-attack-help');
      }
    }
    if (combat.legal.includes('DECLINE')) button(actions,'declineReaction',() => send('REACT',{accept:false}));
    return;
  }
  if (combat.next === 'npc') return button(actions,'NPC_STEP',() => send('NPC_STEP'));
  if (combat.next !== client.view.seat) return;
  if (combat.spellBeamsRemaining && combat.legal.length === 1 && combat.legal[0] === 'END_ELDRITCH_BLAST') add(parent,'p',t('eldritchNoTarget')).id = 'eldritch-no-target';
  versatileHelp(parent,combat,env);
  cureHelp(parent,env);
  spellHelp(parent,env);
  martialControls(parent,env); missileControls(parent,env);
  const healing = healingControls(parent,env);
  for (const order of battleButtons(combat)) {
    if (healing.some(action => order.startsWith(action + ':')) || order.startsWith('RECKLESS_') || martialOrder(order) || order.startsWith('MAGIC_MISSILE:')) continue;
    if (rageOrders.includes(order)) { rageAction(parent,order,env); continue; }
    if (fontBattleAction(parent,order,env)) continue;
    if (order === 'SECOND_WIND') { secondWindAction(parent,env,true); continue; }
    const separator = order.indexOf(':');
    const action = separator < 0 ? order : order.slice(0,separator);
    const baseAction = action.replace(/_2H$/,'');
    const mastery = ['SAP','VEX','SLOW','TOPPLE','PUSH5','PUSH10'].includes(baseAction) ? baseAction.replace(/5|10/g,'') : null;
    if (mastery) add(parent,'p',t(mastery + 'Help'));
    const continuedBeam = action === 'ELDRITCH_BLAST' && combat.spellBeamsRemaining;
    const control = button(actions,continuedBeam ? 'eldritchNextBeam' : action,battleOrderAction(env,order));
    if (continuedBeam) control.setAttribute('data-beam-continuation','true');
    markTurnAction(control,action);
    if (order === 'END_ELDRITCH_BLAST' && combat.legal.length === 1) control.setAttribute('aria-describedby','eldritch-no-target');
    if (order === 'ACTION_SURGE') control.setAttribute('aria-describedby','action-surge-help'
      + (client.view.runtime?.resources.some(pool => pool.pool === 'ACTION_SURGE') ? ' action-surge-stock' : ''));
    if (action.endsWith('_2H')) control.setAttribute('aria-describedby','versatile-attack-help');
    if (['DASH','DODGE'].includes(order)) {
      add(parent,'h4',t(order)).id = order + '-title';
      add(parent,'p',t(order + 'Help')).id = order + '-help';
      control.setAttribute('aria-describedby',order + '-help');
    }
    mobilityAction(parent,control,order,env);
    if (separator >= 0) {
      const target = combat.members.find(member => member.id === order.slice(separator + 1));
      control.className = 'target-order';
      if (targetedSpells.includes(action) || action === 'CURE') control.setAttribute('data-spell',action);
      add(control,'span',' · ' + t('target') + ': ' + personLabel(client.view,target.name,target.id),'order-target');
      if (targetedSpells.includes(action)) {
        add(control,'span',t(continuedBeam ? 'eldritchContinuationShort' : action + 'Cost'),'order-cost');
        control.setAttribute('aria-describedby',action + '-cost ' + action + '-help'
          + (action === 'HEALING_WORD' && target.id === client.view.seat && fullHp(client.view) ? ' healing-word-full-hp' : ''));
      }
      if (action === 'CURE') {
        add(control,'span',t('cureCost'),'order-cost');
        control.setAttribute('aria-describedby','cure-cost cure-explicit'
          + (target.id === client.view.seat && client.view.runtime && client.view.runtime.currentHp === client.view.runtime.maxHp ? ' cure-full-hp' : ''));
      }
    }
    if (order === 'CURE_SELF') control.setAttribute('aria-describedby',
      'cure-cost cure-explicit' + (client.view.runtime && client.view.runtime.currentHp === client.view.runtime.maxHp ? ' cure-full-hp' : ''));
  }
}
function defensiveFacts(parent, combat, env) {
  const {client} = env;
  if (combat.movementLeft !== undefined) fact(parent,'battleMovementLeft',combat.movementLeft,env);
  mobilityFacts(parent,combat,env);
  if (!combat.dodging) return;
  const name = id => combat.members?.find(member => member.id === id)?.name
    ?? (id === 'npc' ? encounterPerson(client.view,combat) : client.view.company.heroes.find(hero => hero.seat === id).character);
  fact(parent,'dodging',combat.dodging.map(name).join(' · '),env);
}
function fullHp(view) { return view.runtime && view.runtime.currentHp === view.runtime.maxHp; }
function spellHelp(parent,{client,add,t}) {
  for (const action of targetedSpells) {
    if (action === 'HEALING_WORD' && client.view.battle.legal.some(order => /^HEALING_WORD:[2-9]:/.test(order))) continue;
    if (!client.view.battle.legal.some(order => order.startsWith(action + ':'))) continue;
    add(parent,'p',t(action === 'ELDRITCH_BLAST' && client.view.battle.spellBeamsRemaining ? 'eldritchContinuationCost' : action === 'HEALING_WORD' && client.view.battle.legal.some(order => /^HEALING_WORD:[2-9]:/.test(order)) ? 'healingWordSlotCost' : action + 'Cost')).id = action + '-cost';
    add(parent,'p',t(action + (client.view.growth?.level >= 5 && targetedCantrips.includes(action) ? 'HelpFifth' : 'Help'))).id = action + '-help';
  }
  if (client.view.battle.legal.includes('HEALING_WORD:' + client.view.seat) && fullHp(client.view)) {
    add(parent,'p',t('healingWordFullHp'),'hint').id = 'healing-word-full-hp';
  }
}
function masteryEffects(parent, combat, env) {
  const {add,t} = env;
  if (!combat.effects?.length) return;
  const detail = add(parent,'details');
  add(detail,'summary',t('masteryEffects'));
  for (const effect of combat.effects) {
    const row = add(detail,'section','','fact');
    add(row,'strong',t(effect.mastery));
    fact(row,'effectSource',combat.members.find(member => member.id === effect.source).name,env);
    fact(row,'target',combat.members.find(member => member.id === effect.target).name,env);
    add(row,'p',t(effect.mastery + 'Help'));
  }
}
