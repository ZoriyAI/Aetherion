import {surgeView} from './campaign-surge-fixture.mjs';
export function martialView(grouped=false,level=2) {
  const view=surgeView(grouped);view.company.heroes[0].basis='MONK';
  Object.assign(view.growth,{level,die:8,fixedGain:7,gain:level===1?null:7,mode:level===1?'LOCKED':'EARNED'});
  view.runtime.resources=[{pool:'ACTION',left:1,maximum:1},{pool:'BONUS_ACTION',left:1,maximum:1},
    {pool:'REACTION',left:1,maximum:1},...(level===2?[{pool:'FOCUS',left:2,maximum:2}]:[])];
  view.runtime.availableHitDice=Array(level).fill(8);
  Object.assign(view.battle,{canAct:true,legal:['ART_STR_DIE','ART_DEX_FIXED','ART_DEX_DIE',
    'ART_WEAPON_STR_DIE','ART_WEAPON_DEX_2H',...['BONUS','FLURRY'].flatMap(prefix=>
      ['STR_FIXED','STR_DIE','DEX_FIXED','DEX_DIE'].map(key=>prefix+'_'+key))].filter(key=>level===2||!key.startsWith('FLURRY_'))});
  if(grouped) view.battle.legal=view.battle.legal.flatMap(key=>[key+':resident:opening',key+':p2']);
  view.battle.legal.push('END_TURN');
  if(grouped) {
    view.company.heroes.push({seat:'p2',character:'Companion',basis:'ROGUE'});
    view.battle.members.push({id:'p2',name:'Companion',x:0,y:5,down:false});
  }
  return view;
}
export function flurryView(grouped=false) {
  const view=martialView(grouped);view.runtime.resources[1].left=0;view.runtime.resources[3].left=1;
  view.battle.flurryRemaining=1;view.battle.legal=['FOLLOW_STR_FIXED','FOLLOW_DEX_DIE'].map(key=>key+(grouped?':p2':''));
  view.battle.legal.push('END_TURN');return view;
}
export function reactionView(grouped=false) {
  const view=martialView(grouped);view.battle.reaction=true;
  view.battle.legal=['ACCEPT_ART_STR_DIE','ACCEPT_ART_WEAPON_DEX_DIE_2H','DECLINE'];return view;
}
