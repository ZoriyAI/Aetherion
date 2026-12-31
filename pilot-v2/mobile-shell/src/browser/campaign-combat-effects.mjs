import {fact,personLabel} from './campaign-forms.mjs';

// Read-only combat effects that have already been resolved by the server.
export function attackHelpFacts(parent, combat, env) {
  if (!combat.attackHelp?.length) return;
  const {add,t,client} = env;
  const status = add(parent,'section','','battle-attack-help');
  status.setAttribute('role','status');
  add(status,'h4',t('attackHelp'));
  for (const help of combat.attackHelp) {
    const row = add(status,'section','','fact');
    const label = id => {
      const member = combat.members.find(member => member.id === id);
      return personLabel(client.view,member.name,id);
    };
    fact(row,'attackHelpHelper',label(help.helper),env);
    fact(row,'target',label(help.target),env);
  }
  add(status,'p',t('attackHelpUntil'));
}

export function masteryEffects(parent, combat, env) {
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
