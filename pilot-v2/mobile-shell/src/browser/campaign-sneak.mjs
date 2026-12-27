// ADR-0093: Kotlin offers this decision after a hit and before rolling damage.
const orders = ['SNEAK_ATTACK','SKIP_SNEAK'];
export function validateSneakView(view) {
  const battle = view.battle;
  if (!battle) return;
  const offered = Object.hasOwn(battle,'sneak');
  if (!offered) {
    if (battle.legal.some(order => orders.includes(order))) throw Error('INVALID_RESPONSE');
    return;
  }
  const sneak = battle.sneak;
  if (view.phase !== 'PLAY' || !sneak || typeof sneak !== 'object' || Array.isArray(sneak)
    || Object.keys(sneak).sort().join(',') !== 'critical,dice,opportunity,target'
    || typeof sneak.target !== 'string' || !sneak.target.trim()
    || !Number.isSafeInteger(sneak.dice) || sneak.dice <= 0 || sneak.dice > 10
    || !Array.isArray(battle.dice) || ![1,2].includes(battle.dice.length)
    || battle.dice.some(face => !Number.isSafeInteger(face) || face < 1 || face > 20)
    || typeof sneak.critical !== 'boolean' || typeof sneak.opportunity !== 'boolean'
    || battle.ended || battle.reaction || battle.hit !== true || battle.damage != null
    || battle.next !== view.seat || view.pending || view.plan || view.activity || view.rest || view.rally
    || battle.legal.length !== 2 || !orders.every(order => battle.legal.includes(order))) throw Error('INVALID_RESPONSE');
}
export function sneakDecision(view,verb,input) {
  if (!view?.battle?.sneak) return verb !== 'BATTLE' || !orders.includes(input?.order);
  if (verb === 'CONTINUE') return input && typeof input === 'object' && !Array.isArray(input) && !Object.keys(input).length;
  return view.phase === 'PLAY' && !view.battle.ended && view.battle.next === view.seat
    && verb === 'BATTLE' && input && typeof input === 'object' && !Array.isArray(input)
    && Object.keys(input).join(',') === 'order' && orders.includes(input.order)
    && view.battle.legal.includes(input.order);
}
export function sneakOffer(parent, {client,add,t,button,actions,send}) {
  const sneak = client.view.battle.sneak;
  const card = add(parent,'section');
  card.id = 'sneak-attack-choice';
  card.setAttribute('aria-labelledby','sneak-attack-title');
  add(card,'h3',t('sneakTitle')).id = 'sneak-attack-title';
  add(card,'p',t('sneakHelp')).id = 'sneak-attack-help';
  const target = add(card,'section','','fact');
  target.id = 'sneak-attack-target';
  add(target,'strong',t('target')); add(target,'p',sneak.target);
  const attack = add(card,'section','','fact');
  attack.id = 'sneak-attack-roll';
  add(attack,'strong',t('sneakRoll')); add(attack,'p',client.view.battle.dice.join(' · '));
  const dice = add(card,'section','','fact');
  dice.id = 'sneak-attack-dice';
  add(dice,'strong',t('sneakExtraDice'));
  add(dice,'p',String(sneak.dice * (sneak.critical ? 2 : 1)) + t('sneakDie'));
  if (sneak.critical) add(card,'p',t('sneakCritical'));
  if (sneak.opportunity) add(card,'p',t('sneakOpportunity'));
  for (const [order,id] of [['SNEAK_ATTACK','sneak-attack-accept'],['SKIP_SNEAK','sneak-attack-skip']]) {
    const control = button(actions,order,() => send('BATTLE',{order}));
    control.id = id;
    control.setAttribute('aria-describedby','sneak-attack-help sneak-attack-target sneak-attack-dice');
  }
}
