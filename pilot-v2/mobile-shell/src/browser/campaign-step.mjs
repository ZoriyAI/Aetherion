import {stepDecision,crossOrder} from './campaign-step-contract.mjs';
const layout=['NW','N','NE','W',null,'E','SW','S','SE'];
function identity(client) {
  return JSON.stringify([client.gameId,client.view?.revision,client.view?.seat,client.view?.battle]);
}
export function reconcileStepChoice({client,state}) {
  const battle=client.view?.battle;
  if(state.review || client.busy || client.fault || client.pending || !client.loaded || !battle?.stepOptions && !battle?.crossOptions) {
    state.stepCompass=null;return;
  }
  const key=identity(client);
  if(state.stepCompass?.key!==key)state.stepCompass={key,chosen:null,via:null,open:state.stepCompass?.open===true};
}
function current(env,offer) {
  const {client,state}=env;
  return state.stepCompass===offer && offer.key===identity(client) && !state.review
    && !client.busy && !client.fault && !client.pending && client.loaded;
}
function direction(x,y) {
  return x===0 && y===0 ? 'stepSame' : 'STEP_'+(y<0?'N':y>0?'S':'')+(x<0?'W':x>0?'E':'');
}
/** One local choice and explicit commit for projected steps and allied transits. */
export function stepControls(parent,env) {
  const {client,state,add,t,button}=env,battle=client.view.battle;
  const steps=battle.stepOptions??[],crosses=battle.crossOptions??[],options=[...steps,...crosses];
  if(!state.stepCompass || !options.length)return;
  const offer={...state.stepCompass};state.stepCompass=offer;
  const panel=add(parent,'details','','step-compass');panel.id='step-compass';panel.open=offer.open;
  add(panel,'summary',t(crosses.length?'crossCompass':'stepCompass'));
  panel.ontoggle=()=>{if(current(env,offer))offer.open=panel.open;};
  add(panel,'p',t('stepCompassHelp')).id='step-compass-help';
  const positions=add(panel,'p','','step-positions');
  const hero=battle.members?.find(member=>member.id===client.view.seat);
  const enemies=hero ? battle.members.filter(member=>!/^p[1-4]$/.test(member.id) && !member.down)
    .map(member=>({name:member.name,x:member.x-hero.x,y:member.y-hero.y})) : [{name:battle.person,...battle.duelOffset}];
  positions.textContent=t('stepPositions')+': '+enemies.map(enemy=>enemy.name+' · '+t(direction(enemy.x,enemy.y))+' · '+(hero?Math.max(Math.abs(enemy.x),Math.abs(enemy.y)):battle.distance)+' '+t('stepFeet')).join('; ');
  const stepInputs=[],allyInputs=[],exitInputs=[];
  if(steps.length) {
    const group=add(panel,'fieldset');add(group,'legend',t('stepChoose'));
    group.setAttribute('aria-describedby','step-compass-help');
    compass(group,'step-direction','stepYou',(heading,input,label)=>{
      const order='STEP_'+heading;input.value=order;input.setAttribute('aria-label',t(order));
      input.onchange=()=>{
        if(!input.checked || !current(env,offer) || !stepDecision(client.view,'BATTLE',{order}))return;
        offer.chosen=order;offer.via=null;preview();
      };stepInputs.push({input,label});
    });
  }
  if(crosses.length) {
    add(panel,'p',t('crossHelp')).id='cross-help';
    const allies=add(panel,'fieldset');add(allies,'legend',t('crossChooseAlly'));allies.setAttribute('aria-describedby','cross-help');
    for(const via of new Set(crosses.map(option=>option.via))) {
      const option=crosses.find(option=>option.via===via),route=crossOrder(option.order);
      const label=add(allies,'label','','step-direction cross-ally'),input=add(label,'input');
      const text=t('crossVia')+': '+memberName(via)+' · '+t('STEP_'+route.first);
      input.type='radio';input.name='cross-ally';input.value=via;input.setAttribute('aria-label',text);
      input.setAttribute('aria-describedby','cross-help');add(label,'span',text);allyInputs.push(input);
      input.onchange=()=>{
        if(!input.checked || !current(env,offer) || !crosses.some(candidate=>candidate.via===via && stepDecision(client.view,'BATTLE',{order:candidate.order})))return;
        offer.via=via;offer.chosen=null;preview();
      };
    }
    const exits=add(panel,'fieldset');add(exits,'legend',t('crossChooseExit'));exits.setAttribute('aria-describedby','cross-help');
    compass(exits,'cross-direction','crossAlly',(heading,input,label)=>{
      input.setAttribute('data-cross-exit',heading);input.setAttribute('aria-label',t('STEP_'+heading));
      input.onchange=()=>{
        const option=crosses.find(candidate=>candidate.via===offer.via && crossOrder(candidate.order)?.second===heading);
        if(!input.checked || !current(env,offer) || !option || !stepDecision(client.view,'BATTLE',{order:option.order}))return;
        offer.chosen=option.order;preview();
      };exitInputs.push({input,label,heading});
    });
  }
  // Reserve the largest offered preview before a selection, including long names.
  const previewWrap=add(panel,'div','','step-preview-wrap');
  const sizing=add(previewWrap,'div','','step-preview-size');sizing.setAttribute('aria-hidden','true');
  for(const option of options) {
    const sample=add(sizing,'div','','step-preview');
    add(sample,'p',costText(option));add(sample,'p',riskText(option));
  }
  const status=add(previewWrap,'div','','step-preview');status.id='step-preview';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  const cost=add(status,'p'),risk=add(status,'p');
  const confirm=button(panel,'stepConfirm',()=>{
    if(current(env,offer) && options.some(option=>option.order===offer.chosen) && stepDecision(client.view,'BATTLE',{order:offer.chosen}))env.send('BATTLE',{order:offer.chosen});
  });confirm.id='step-confirm';confirm.setAttribute('aria-describedby','step-preview');confirm.setAttribute('data-turn-move','true');
  function preview() {
    for(const {input,label} of stepInputs) {
      input.disabled=!steps.some(option=>option.order===input.value);input.checked=offer.chosen===input.value;
      label.setAttribute('data-unavailable',String(input.disabled));
    }
    for(const input of allyInputs)input.checked=input.value===offer.via;
    for(const {input,label,heading} of exitInputs) {
      const exit=crosses.find(candidate=>candidate.via===offer.via && crossOrder(candidate.order)?.second===heading);
      input.value=exit?.order??'';input.disabled=!exit;input.checked=!!exit && offer.chosen===exit.order;
      label.setAttribute('data-unavailable',String(input.disabled));
    }
    const option=options.find(option=>option.order===offer.chosen);confirm.disabled=!option;
    confirm.textContent=t(offer.via?'crossConfirm':'stepConfirm');
    cost.textContent=option ? costText(option) : t(offer.via?'crossChooseExit':'stepChoose');
    risk.textContent=option ? riskText(option) : '';
  }
  function compass(parent,name,center,configure) {
    const grid=add(parent,'div','','step-grid');
    for(const heading of layout) {
      if(!heading){const middle=add(grid,'span',t(center),'step-center');middle.setAttribute('aria-hidden','true');continue;}
      const label=add(grid,'label','','step-direction'),input=add(label,'input');
      input.type='radio';input.name=name;input.setAttribute('aria-describedby','step-preview');
      label.setAttribute('data-step-direction',heading);add(label,'span',t('stepShort'+heading));configure(heading,input,label);
    }
  }
  function memberName(id) {return battle.members?.find(member=>member.id===id)?.name??battle.person;}
  function costText(option) {
    const route=crossOrder(option.order);
    const label=route ? t('crossVia')+': '+memberName(option.via)+' · '+t('STEP_'+route.first)+' → '+t('STEP_'+route.second) : t(option.order);
    return label+' · '+t('stepCost')+': '+option.cost+' '+t('stepFeet');
  }
  function riskText(option) {
    return option.reactors.length ? t('stepReactors')+': '+option.reactors.map(memberName).join(' · ') : t('stepSafe');
  }
  preview();
}
