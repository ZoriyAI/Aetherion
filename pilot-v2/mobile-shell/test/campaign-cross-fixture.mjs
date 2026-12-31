import {stepView} from './campaign-step-fixture.mjs';
export function crossView(locale='EN',steps=true,crawl=false) {
  const view=stepView(true,locale),ru=locale==='RU';
  view.company.heroes.push({seat:'p2',character:ru?'Марина':'Marina',basis:'FIGHTER'},
    {seat:'p3',character:ru?'Олег':'Oleg',basis:'FIGHTER'});
  view.battle.members.push({id:'p2',name:view.company.heroes[1].character,x:0,y:-5,down:false},
    {id:'p3',name:view.company.heroes[2].character,x:5,y:0,down:false});
  Object.assign(view.battle.members[1],{x:10,y:0});
  if(crawl){view.runtime.conditions.push('PRONE');view.battle.members[0].prone=true;view.battle.stepOptions.forEach(option=>option.cost=10);}
  if(!steps){view.battle.legal=['END_TURN'];delete view.battle.stepOptions;}
  else {
    view.battle.stepOptions=view.battle.stepOptions.filter(option=>!['STEP_N','STEP_E'].includes(option.order));
    view.battle.legal=view.battle.legal.filter(order=>!['STEP_N','STEP_E'].includes(order));
  }
  view.battle.crossOptions=[
    {order:'CROSS_N_E',via:'p2',cost:crawl?20:10,reactors:['resident:opening']},
    {order:'CROSS_N_N',via:'p2',cost:crawl?20:10,reactors:[]},
    {order:'CROSS_N_W',via:'p2',cost:crawl?20:10,reactors:[]},
    {order:'CROSS_E_S',via:'p3',cost:crawl?20:10,reactors:[]},
  ];
  view.battle.legal.push(...view.battle.crossOptions.map(option=>option.order));
  return view;
}
