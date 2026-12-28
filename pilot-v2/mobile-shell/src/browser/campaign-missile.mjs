import {missileOrder,missileSelection} from './campaign-missile-contract.mjs';

export function missileControls(parent,{client,state,add,t,send}) {
  const view=client.view, battle=view.battle;
  const offered=battle.legal.map(order=>[order,missileOrder(order)]).filter(([,parsed])=>parsed);
  if (!offered.length) { state.missile=null; return; }
  const identity=view.seat + ':' + view.revision;
  if (state.missile?.identity !== identity) state.missile={identity,circle:'',targets:[]};
  const values=state.missile;
  const form=add(parent,'form'); form.id='missile-form';
  form.setAttribute('aria-labelledby','missile-title');
  const title=add(form,'h4',t('missileTitle')); title.id='missile-title';
  const help=add(form,'p',t('missileHelp')); help.id='missile-help';
  const cost=add(form,'p',t('missileCost')); cost.id='missile-cost';
  const group=add(form,'fieldset'); add(group,'legend',t('MAGIC_MISSILE'));
  const label=add(group,'label',t('missileCircle')), circle=add(label,'select'); circle.id='missile-circle'; circle.required=true;
  const circles=[...new Set(offered.map(([,parsed])=>parsed.circle))].sort((a,b)=>a-b);
  function options(control,entries,value) {
    control.replaceChildren();
    for (const [key,name] of [['',t('missileChoose')],...entries]) {
      const option=add(control,'option',name); option.value=String(key);
    }
    control.value=entries.some(([key])=>String(key)===value)?value:'';
  }
  options(circle,circles.map(n=>[n,String(n)]),values.circle);
  const darts=add(group,'div'); darts.id='missile-darts';
  const status=add(form,'p'); status.id='missile-status'; status.setAttribute('role','status');
  const submit=add(form,'button',t('missileSubmit')); submit.type='submit'; submit.id='missile-submit';
  submit.setAttribute('aria-describedby','missile-help missile-cost missile-status');
  let controls=[];
  function selectedOrder() {
    return missileSelection(offered.map(([order])=>order),Number(values.circle),values.targets);
  }
  function update() {
    const complete=values.circle && values.targets.length && values.targets.every(Boolean);
    const order=selectedOrder();
    status.textContent=complete && !order ? t('missileInvalid') : '';
    submit.disabled=!order;
  }
  function drawDarts() {
    darts.replaceChildren(); controls=[];
    const level=Number(values.circle);
    if (!circles.includes(level)) { values.targets=[]; update(); return; }
    const ids=[...new Set(offered.filter(([,p])=>p.circle===level).flatMap(([,p])=>p.targets))];
    const members=battle.members ?? [];
    const choices=ids.map(id=>[id,members.find(member=>member.id===id)?.name ?? id]);
    values.targets=Array.from({length:level+2},(_,i)=>ids.includes(values.targets[i])?values.targets[i]:'');
    for (let i=0;i<level+2;i++) {
      const label=add(darts,'label',t('missileDart') + ' ' + (i+1));
      const control=add(label,'select'); control.id='missile-dart-' + (i+1); control.required=true;
      options(control,choices,values.targets[i]); controls.push(control);
      control.onchange=()=>{ values.targets[i]=control.value; update(); };
    }
    update();
  }
  circle.onchange=()=>{ values.circle=circle.value; values.targets=[]; drawDarts(); };
  drawDarts();
  form.onsubmit=event=>{
    event.preventDefault(); update();
    const order=selectedOrder();
    if (!order || submit.disabled || !form.reportValidity()) return;
    submit.disabled=true; send('BATTLE',{order});
  };
}
