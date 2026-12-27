function stock(view) {
  const uses = view.runtime.resources.find(r => r.pool === 'SECOND_WIND');
  return uses.left + '\u00a0/\u00a0' + uses.maximum;
}
export function secondWindAction(parent,env,combat = false) {
  const {client,add,t,button,actions,send} = env;
  add(parent,'p',t(combat ? 'windBattleCost' : 'windCost')).id = 'second-wind-cost';
  add(parent,'p',t('windHelp')).id = 'second-wind-help';
  const full = client.view.runtime.currentHp === client.view.runtime.maxHp;
  if (full) add(parent,'p',t('windFullHp'),'hint').id = 'second-wind-full-hp';
  const control = button(combat ? actions : parent,'SECOND_WIND',() => combat ? send('BATTLE',{order:'SECOND_WIND'}) : send('SECOND_WIND'));
  control.setAttribute('aria-describedby','second-wind-cost second-wind-help' + (full ? ' second-wind-full-hp' : ''));
}
export function tacticalMindOffer(parent,{client,add,t,button,actions,send}) {
  const {tacticalMind:mind,plan} = client.view;
  add(parent,'h3',t('TACTICAL_MIND'));
  const check = t(plan.skill) + ' · ' + t('total') + ' ' + mind.total + ' / ' + t('dc') + ' ' + plan.dc;
  add(parent,'p',check).id = 'tactical-mind-summary';
  add(parent,'p',t('mindHelp')).id = 'tactical-mind-help';
  if (mind.total + 10 < plan.dc) add(parent,'p',t('mindTooFar'),'hint');
  add(parent,'p',t('SECOND_WIND') + ' · ' + stock(client.view));
  const dice = mind.dice.length > 1 ? t('dice') + ' ' + mind.dice.join(' · ') + ' — ' : '';
  add(parent,'p',dice + t('die') + ' ' + mind.roll);
  for (const [key,use] of [['mindUse',true],['mindDecline',false]]) {
    button(actions,key,() => send('TACTICAL_MIND',{use})).setAttribute('aria-describedby','tactical-mind-summary tactical-mind-help');
  }
}
export function windResults(parent,{client,add,t}) {
  if (client.view.windResult) {
    add(parent,'h3',t('SECOND_WIND'));
    const {face,healed} = client.view.windResult;
    const values = t('die') + ' ' + face + ' · ' + t('healed') + ' ' + healed;
    add(parent,'p',values + ' · ' + t('windLeft') + ' ' + stock(client.view)).id = 'second-wind-summary';
  }
  if (client.view.mindResult) {
    add(parent,'h3',t('TACTICAL_MIND'));
    add(parent,'p',t('die') + ' +' + client.view.mindResult.face + ' · ' + t('total') + ' ' + client.view.lastRoll.total);
    add(parent,'p',t(client.view.mindResult.spent ? 'mindSpent' : 'mindKept'));
  }
}
