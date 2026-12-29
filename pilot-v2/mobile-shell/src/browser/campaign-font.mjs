// ADR-0134: the server offers eligible circles; the player explicitly spends one slot.
const exact = value => value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).join(',') === 'circle';
export const fontInput = input => exact(input) && Number.isSafeInteger(input.circle) && input.circle >= 1 && input.circle <= 3;
function eligible(view) {
  const pool = view?.runtime?.resources?.find(pool => pool.pool === 'BARDIC_INSPIRATION');
  return view?.phase === 'PLAY' && view.sheet && view.growth?.level === 5
    && view.company?.heroes?.find(hero => hero.seat === view.seat)?.basis === 'BARD'
    && view.runtime?.currentHp > 0 && !view.runtime.death.dead && pool && pool.left < pool.maximum
    && !view.runtime.conditions.some(key => ['INCAPACITATED','PARALYZED','PETRIFIED','STUNNED','UNCONSCIOUS'].includes(key))
    && !view.finale && !view.pending && !view.plan && !view.activity && !view.rest && !view.rally && !view.parley
    && !view.parleyMind && !view.tacticalMind && !view.bardicOffer && !view.pack?.offer;
}
function ready(view) {
  return eligible(view) && (!view.battle || view.battle.ended);
}
function validOffer(view) {
  const circles = view.canFontOfInspiration;
  return ready(view) && Array.isArray(circles) && circles.length > 0 && circles.length <= 3
    && new Set(circles).size === circles.length && circles.every(circle => fontInput({circle})
      && view.runtime.slots.some(slot => slot.circle === circle && slot.used < slot.maximum));
}
export function fontDecision(view,verb,input) {
  if (verb === 'BATTLE' && typeof input?.order === 'string' && input.order.startsWith('FONT_OF_INSPIRATION')) return fontBattleReady(view,input);
  return verb !== 'FONT_OF_INSPIRATION' || validOffer(view) && fontInput(input) && view.canFontOfInspiration.includes(input.circle);
}
export function validateFont(view) {
  if (Object.hasOwn(view,'canFontOfInspiration') && !validOffer(view)) throw Error('INVALID_RESPONSE');
  for (const order of view.battle?.legal ?? []) {
    if (typeof order === 'string' && order.startsWith('FONT_OF_INSPIRATION') && !fontBattleReady(view,{order})) throw Error('INVALID_RESPONSE');
  }
}
export function fontControls(parent,{client,add,t,button,send}) {
  const view = client.view;
  if (!view.canFontOfInspiration?.length) return;
  const box = add(parent,'details'); box.id = 'font-controls';
  add(box,'summary',t('FONT_OF_INSPIRATION'));
  add(box,'p',t('fontHelp')).id = 'font-help';
  for (const circle of view.canFontOfInspiration) {
    const control = button(box,'fontSpend',() => {
      if (fontDecision(client.view,'FONT_OF_INSPIRATION',{circle})) send('FONT_OF_INSPIRATION',{circle});
    });
    add(control,'span',t('circle') + ': ' + circle);
    control.setAttribute('data-font-circle',String(circle)); control.setAttribute('aria-describedby','font-help');
  }
}

export function fontBattleOrder(order) {
  const match = /^FONT_OF_INSPIRATION:([1-3])$/.exec(order);
  return match ? Number(match[1]) : null;
}
function fontBattleReady(view,input) {
  const circle = fontBattleOrder(input?.order), battle = view?.battle;
  return input && Object.keys(input).join(',') === 'order' && circle !== null && eligible(view)
    && battle && !battle.ended && !battle.reaction && !battle.sneak && battle.next === view.seat
    && battle.legal.includes(input.order) && battle.legal.includes('END_TURN')
    && !battle.legal.some(order => ['DEATH_SAVE','CONCENTRATION_SAVE'].includes(order))
    && view.runtime.slots.some(slot => slot.circle === circle && slot.used < slot.maximum);
}
export function fontBattleAction(parent,order,env) {
  const circle = fontBattleOrder(order);
  if (circle === null) return false;
  const {add,t,button,actions,client,send} = env;
  if (!parent.querySelector?.('#font-battle-help')) {
    const help=add(parent,'section');help.id='font-battle-help';
    add(help,'h4',t('FONT_OF_INSPIRATION'));add(help,'p',t('fontHelp'));
  }
  const control = button(actions,'fontBattleSpend',() => {
    if (fontDecision(client.view,'BATTLE',{order})) send('BATTLE',{order});
  });
  add(control,'span',t('circle') + ': ' + circle);
  control.setAttribute('data-font-circle',String(circle));control.setAttribute('aria-describedby','font-battle-help');
  return true;
}
