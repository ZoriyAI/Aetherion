import {formKit} from './campaign-forms.mjs';
import {targetedSpellIds,targetedCantrips} from './campaign-spellwords.mjs';

// These admitted spells need V/S; Healing Word needs V only. Kotlin still owns legality.
const handSpells = new Set([...targetedCantrips.map(action => targetedSpellIds[action]),'spell:magic-missile','spell:hellish-rebuke']);
export function spellHandsWarning(parent, {client,add,t}, mode = 'before') {
  const view = client.view;
  if (view.phase !== 'PLAY' || view.sheet?.shield !== true || !view.equippedWeapon?.id) return;
  const blocked = (view.selectedSpells ?? []).filter(id => handSpells.has(id));
  if (view.preparedCureWounds === true) blocked.push('CURE');
  if (!blocked.length) return;
  const copy = [t('spellHandsBlocked') + ' ' + blocked.map(id => t(id)).join(', ') + '.',
    t(mode === 'battle' ? 'spellHandsBattle' : mode === 'pack' ? 'spellHandsStow' : 'spellHandsBefore')];
  if (view.selectedSpells?.includes('spell:healing-word')) copy.push(t('spellHandsHealingWord'));
  const note = add(parent,'p',copy.join(' '),'hint');
  note.setAttribute('data-spell-hands-warning',mode);
}

export function carriedEquipment(parent, ctx, kit) {
  const {client,state,t} = ctx;
  const pack = client.view.pack;
  if (!pack) return;
  const detail = kit.add(parent,'details');
  kit.add(detail,'summary',t('pack'));
  kit.add(detail,'p',t('packHelp'));
  if (!pack.items.length) kit.add(detail,'p',t('none'));
  const view = client.view;
  const available = !view.pending && !view.activity && !view.rest && !view.rally && (!view.battle || view.battle.ended) && !state.review;
  if (available) spellHandsWarning(detail,{...ctx,add:kit.add},'pack');
  for (const item of pack.items) {
    const row = kit.add(detail,'fieldset');
    kit.add(row,'legend',t(item.id));
    kit.add(row,'p',t(item.held ? 'held' : 'stowed'));
    kit.add(row,'p',t(item.ability));
    if (available) gearControls(row,item,ctx);
  }
}
function gearControls(parent, item, ctx) {
  const {client,state,document,t,send} = ctx;
  const values = (state.gear ??= {})[item.instanceId] ??= {};
  const kit = formKit(document,t,values);
  if (item.held) kit.button(parent,'stowWeapon',() => send('GEAR',{action:'STOW',instanceId:item.instanceId}));
  const equip = kit.add(parent,'form');
  kit.select(equip,'ability','weaponAbility',[['',t('choose')],['STR',t('STR')],...(item.finesse ? [['DEX',t('DEX')]] : [])]);
  kit.button(equip,'equipWeapon',null,true);
  equip.onsubmit = event => {
    event.preventDefault();
    if (equip.reportValidity()) send('GEAR',{action:'EQUIP',instanceId:item.instanceId,ability:values.ability});
  };
  if (!client.view.pack.recipients.length) return;
  const offer = kit.add(parent,'form');
  kit.select(offer,'to','recipient',[['',t('choose')],...client.view.pack.recipients.map(recipient => [recipient.seat,recipient.name])]);
  kit.button(offer,'offerWeapon',null,true);
  offer.onsubmit = event => {
    event.preventDefault();
    if (offer.reportValidity()) send('GEAR',{action:'OFFER',instanceId:item.instanceId,to:values.to});
  };
}
export function incomingGearOffer(parent, {client,add,t,actions,button,send}) {
  const offer = client.view.pack.offer;
  add(parent,'h3',t('gearOffer'));
  add(parent,'strong',t('offeredBy')); add(parent,'p',offer.name);
  add(parent,'strong',t('offeredWeapon')); add(parent,'p',t(offer.id));
  add(parent,'p',t('gearOfferHelp'));
  for (const [action,label] of [['ACCEPT','acceptGear'],['DECLINE','declineGear']]) {
    button(actions,label,() => send('GEAR',{action,instanceId:offer.instanceId}));
  }
}
