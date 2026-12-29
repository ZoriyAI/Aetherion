// Explicit slot and target selection. Only server-offered complete orders may be sent.
export function healingOrder(order) {
  const match = /^(CURE|HEALING_WORD):(?:([2-9]):)?(p[1-4]|resident:(?:opening|second|third))$/.exec(order);
  return match ? {action:match[1],circle:Number(match[2] ?? 1),target:match[3]} : null;
}
export function healingControls(parent,{client,state,add,t,send}) {
  const view=client.view,offered=view.battle.legal.map(order=>[order,healingOrder(order)]).filter(([,p])=>p);
  const controlled=[];
  for (const action of ['CURE','HEALING_WORD']) {
    const rows=offered.filter(([,p])=>p.action===action);
    if (!rows.some(([,p])=>p.circle>1)) continue;
    controlled.push(action);
    const form=add(parent,'form');form.id='healing-'+action;
    add(form,'h4',t(action));add(form,'p',t('healingSlot'+action));
    if (view.growth?.third?.subclass === 'LIFE') add(form,'p',t('healingLifeBonus'));
    const identity=view.seat+':'+view.revision+':'+action;
    const values=(state.healing??={})[action]?.identity===identity?state.healing[action]:(state.healing[action]={identity,circle:'',target:''});
    const circleLabel=add(form,'label',t('circle')),circle=add(circleLabel,'select');circle.required=true;
    const targetLabel=add(form,'label',t('target')),target=add(targetLabel,'select');target.required=true;
    const populate=(node,entries,value)=>{
      node.replaceChildren();for(const [key,label] of [['',t('missileChoose')],...entries]){const option=add(node,'option',label);option.value=String(key);}
      node.value=entries.some(([key])=>String(key)===value)?value:'';
    };
    const circles=[...new Set(rows.map(([,p])=>p.circle))].sort((a,b)=>a-b);
    populate(circle,circles.map(n=>[n,String(n)]),values.circle);
    const submit=add(form,'button',t('healingCast'));submit.type='submit';
    const selection=()=>rows.find(([,p])=>p.circle===Number(values.circle)&&p.target===values.target)?.[0];
    const update=()=>{submit.disabled=!selection();};
    const targets=()=>{
      const ids=[...new Set(rows.filter(([,p])=>p.circle===Number(values.circle)).map(([,p])=>p.target))];
      populate(target,ids.map(id=>[id,view.battle.members.find(member=>member.id===id).name]),values.target);values.target=target.value;update();
    };
    circle.onchange=()=>{values.circle=circle.value;values.target='';targets();};
    target.onchange=()=>{values.target=target.value;update();};targets();
    form.onsubmit=event=>{event.preventDefault();update();const order=selection();
      if(order&&!submit.disabled&&client.view===view&&form.reportValidity()){submit.disabled=true;send('BATTLE',{order});}};
  }
  return controlled;
}

export function cureHelp(parent,{client,add,t}) {
  if (client.view.battle.legal.some(order => /^CURE:[2-9]:/.test(order))) return;
  if (client.view.battle.legal.some(order => order === 'CURE_SELF' || order.startsWith('CURE:'))) {
    add(parent,'p',t(client.view.battle.legal.some(order => /^CURE:[2-9]:/.test(order)) ? 'cureSlotCost' : 'cureCost')).id = 'cure-cost';
    add(parent,'p',t(client.view.battle.members ? 'cureTargetExplicit' : 'cureExplicit')).id = 'cure-explicit';
    const runtime = client.view.runtime;
    const self = client.view.battle.legal.includes('CURE_SELF') || client.view.battle.legal.includes('CURE:' + client.view.seat);
    if (self && runtime && runtime.currentHp === runtime.maxHp) add(parent,'p',t('cureFullHp'),'hint').id = 'cure-full-hp';
  }
}
