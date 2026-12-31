import {stepDecision} from './campaign-step-contract.mjs';
const layout=['NW','N','NE','W',null,'E','SW','S','SE'];
function identity(client) {
  return JSON.stringify([client.gameId,client.view?.revision,client.view?.seat,client.view?.battle]);
}
export function reconcileStepChoice({client,state}) {
  if(state.review || client.busy || client.fault || client.pending || !client.loaded || !client.view?.battle?.stepOptions) {
    state.stepCompass=null;return;
  }
  const key=identity(client);
  if(state.stepCompass?.key!==key)state.stepCompass={key,chosen:null,open:state.stepCompass?.open===true};
}
function current(env,offer) {
  const {client,state}=env;
  return state.stepCompass===offer && offer.key===identity(client) && !state.review
    && !client.busy && !client.fault && !client.pending && client.loaded;
}
function direction(x,y) {
  return x===0 && y===0 ? 'stepSame' : 'STEP_'+(y<0?'N':y>0?'S':'')+(x<0?'W':x>0?'E':'');
}
export function stepControls(parent,env) {
  const {client,state,add,t,button}=env,battle=client.view.battle;
  if(!state.stepCompass || !battle.stepOptions?.length)return;
  const offer={...state.stepCompass};state.stepCompass=offer;
  const panel=add(parent,'details','','step-compass');panel.id='step-compass';panel.open=offer.open;
  add(panel,'summary',t('stepCompass'));
  panel.ontoggle=()=>{if(current(env,offer))offer.open=panel.open;};
  add(panel,'p',t('stepCompassHelp')).id='step-compass-help';
  const positions=add(panel,'p','','step-positions');
  const hero=battle.members?.find(member=>member.id===client.view.seat);
  const enemies=hero ? battle.members.filter(member=>!/^p[1-4]$/.test(member.id) && !member.down)
    .map(member=>({name:member.name,x:member.x-hero.x,y:member.y-hero.y})) : [{name:battle.person,...battle.duelOffset}];
  positions.textContent=t('stepPositions')+': '+enemies.map(enemy=>enemy.name+' · '+t(direction(enemy.x,enemy.y))+' · '+(hero?Math.max(Math.abs(enemy.x),Math.abs(enemy.y)):battle.distance)+' '+t('stepFeet')).join('; ');
  const group=add(panel,'fieldset');add(group,'legend',t('stepChoose'));
  group.setAttribute('aria-describedby','step-compass-help');
  const grid=add(group,'div','','step-grid');
  const controls=[];
  for(const heading of layout) {
    if(!heading){const center=add(grid,'span',t('stepYou'),'step-center');center.setAttribute('aria-hidden','true');continue;}
    const order='STEP_'+heading,option=battle.stepOptions.find(option=>option.order===order);
    const label=add(grid,'label','','step-direction'),input=add(label,'input');
    input.type='radio';input.name='step-direction';input.value=order;input.disabled=!option;input.checked=offer.chosen===order;
    input.setAttribute('aria-label',t(order));input.setAttribute('aria-describedby','step-preview');
    label.setAttribute('data-step-direction',heading);if(!option)label.setAttribute('data-unavailable','true');
    add(label,'span',t('stepShort'+heading));controls.push(input);
    input.onchange=()=>{
      if(!input.checked || !current(env,offer) || !stepDecision(client.view,'BATTLE',{order}))return;
      offer.chosen=order;for(const control of controls)control.checked=control===input;preview();
    };
  }
  // Reserve the largest offered preview at this text size before any selection.
  const previewWrap=add(panel,'div','','step-preview-wrap');
  const sizing=add(previewWrap,'div','','step-preview-size');sizing.setAttribute('aria-hidden','true');
  for(const option of battle.stepOptions) {
    const sample=add(sizing,'div','','step-preview');
    add(sample,'p',costText(option));add(sample,'p',riskText(option));
  }
  const status=add(previewWrap,'div','','step-preview');status.id='step-preview';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  const cost=add(status,'p'),risk=add(status,'p');
  const confirm=button(panel,'stepConfirm',()=>{
    if(current(env,offer) && battle.stepOptions.some(option=>option.order===offer.chosen) && stepDecision(client.view,'BATTLE',{order:offer.chosen}))env.send('BATTLE',{order:offer.chosen});
  });confirm.id='step-confirm';confirm.setAttribute('aria-describedby','step-preview');confirm.setAttribute('data-turn-move','true');
  function preview() {
    const option=battle.stepOptions.find(option=>option.order===offer.chosen);confirm.disabled=!option;
    cost.textContent=option ? costText(option) : t('stepChoose');
    risk.textContent=option ? riskText(option) : '';
  }
  function costText(option) {return t(option.order)+' · '+t('stepCost')+': '+option.cost+' '+t('stepFeet');}
  function riskText(option) {
    return option.reactors.length ? t('stepReactors')+': '+option.reactors.map(id=>battle.members?.find(member=>member.id===id)?.name ?? battle.person).join(' · ') : t('stepSafe');
  }
  preview();
}
