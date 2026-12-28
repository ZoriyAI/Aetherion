import {martialKey,martialOrder,martialReaction} from './campaign-martial-contract.mjs';
import {formKit} from './campaign-forms.mjs';
export function martialLabel(key,t) {
  const base=key.replace(/^ACCEPT_/,'');
  if(base.startsWith('ART_WEAPON_')) return [t('martialWeapon'),t(base.includes('_DEX')?'DEX':'STR'),
    t(base.includes('_DIE')?'martialDieDamage':'martialWeaponDamage'),t(base.endsWith('_2H')?'martialTwoHands':'martialOneHand')].join(' · ');
  return t('martial'+(base==='ART_STR_DIE'?'STR_DIE':base.slice(base.indexOf('_')+1)));
}
function compactLabel(key,t) {
  const stat=t(key.includes('_DEX')?'DEX':'STR'),weapon=key.includes('_WEAPON_');
  const damage=key.includes('_DIE')?t('martialDie'):weapon?t('martialWeapon'):'1';
  const grip=weapon?t(key.endsWith('_2H')?'martialGripTwo':'martialGripOne'):null;
  return [stat,damage,grip].filter(Boolean).join(' · ');
}
export function martialControls(parent,env,reaction=false) {
  const {client,add,t}=env,battle=client.view.battle;
  if(battle.flurryRemaining===1) {
    const status=add(parent,'p',t('flurryRemaining'));status.id='flurry-remaining';status.setAttribute('role','status');
  }
  const offered=battle.legal.filter(reaction?martialReaction:martialOrder);
  if(!offered.length) return;
  add(parent,'h4',t(reaction?'martialReaction':'martialTitle')).id='martial-title';
  const kit=formKit(env.document,t,{}),form=kit.add(parent,'form');
  form.id=reaction?'martial-reactions':'martial-strikes';
  form.setAttribute('aria-labelledby','martial-title');form.setAttribute('aria-describedby','martial-cost martial-help');
  const action=kit.select(form,'action','martialAction',choices(offered,reaction).map(key=>[key,t(reaction?'martialReaction':'martial'+key)]));
  action.id='martial-action';action.value=choices(offered,reaction)[0];
  const variant=kit.select(form,'variant','martialVariant',[]);variant.id='martial-variant';
  const detail=kit.add(form,'p');detail.id='martial-detail';detail.setAttribute('aria-live','polite');
  variant.setAttribute('aria-describedby',detail.id);
  const target=battle.members&&!reaction?kit.select(form,'target','martialTarget',[]):null;
  if(target) target.id='martial-target';
  const cost=kit.add(form,'p');cost.id='martial-cost';
  const help=kit.add(form,'p');help.id='martial-help';
  const submit=kit.button(form,reaction?'martialReactionSubmit':'martialSubmit',null,true);submit.id='martial-submit';
  submit.setAttribute('aria-describedby','martial-cost martial-help');
  const fields={form,action,variant,detail,target,cost,help,submit};
  action.onchange=()=>updateVariants(fields,offered,reaction,kit,t,battle);
  variant.onchange=()=>updateTargets(fields,offered,reaction,kit,t,battle);
  updateVariants(fields,offered,reaction,kit,t,battle);
  form.onsubmit=event=>submitStrike(event,fields,offered,reaction,env);
}
function choices(offered,reaction) {
  const keys=new Set(offered.map(order=>reaction?'ART':order.slice(0,order.indexOf('_'))));
  return keys.delete('FOLLOW')?['FOLLOW',...keys]:[...keys];
}
function updateVariants(fields,offered,reaction,kit,t,battle) {
  const {variant,action,cost,help}=fields;
  const keys=[...new Set(offered.filter(order=>reaction||order.startsWith(action.value+'_')).map(order=>order.split(':')[0]))];
  replaceOptions(variant,keys.map(key=>[key,compactLabel(key,t)]),kit);
  cost.textContent=t('martial'+(reaction?'Reaction':action.value)+'Cost');
  help.textContent=t(action.value==='FLURRY'?'martialFirstHelp':action.value==='FOLLOW'?'martialFlurryHelp':'martialHelp');
  updateTargets(fields,offered,reaction,kit,t,battle);
}
function updateTargets({variant,target,detail},offered,reaction,kit,t,battle) {
  detail.textContent=martialLabel(variant.value,t);
  if(!target) return;
  const ids=offered.filter(order=>order.startsWith(variant.value+':')).map(order=>order.slice(order.indexOf(':')+1));
  replaceOptions(target,ids.map(id=>[id,battle.members.find(member=>member.id===id).name]),kit);
}
function replaceOptions(select,choices,kit) {
  const old=select.value;select.replaceChildren();
  for(const [value,label] of choices) {const option=kit.add(select,'option',label);option.value=value;}
  select.value=choices.some(([key])=>key===old)?old:choices[0]?.[0]??'';
}
function submitStrike(event,{form,variant,target,submit},offered,reaction,{send}) {
  event.preventDefault();
  if(submit.disabled||!form.reportValidity()) return;
  const key=variant.value,order=key+(target?':'+target.value:'');
  if(!offered.includes(order)||!(reaction?martialReaction(key):martialKey(key))) return;
  submit.disabled=true;
  send(reaction?'REACT':'BATTLE',reaction?{accept:true,martial:key}:{order});
}
