import {surgeView} from './campaign-surge-fixture.mjs';
import {stepOrders} from '../src/browser/campaign-step-contract.mjs';
export function stepView(grouped=false,locale='EN') {
  const view=surgeView(grouped),name=locale==='RU'?'Дина':'Dina';
  view.company.heroes[0].character=locale==='RU'?'Ива':'Iva';
  view.world={place:locale==='RU'?'Площадь':'Square',person:name,need:locale==='RU'?'Разговор':'A conversation',
    opening:locale==='RU'?'Тихий вечер.':'A quiet evening.',central:'',side:''};
  view.growth.evidence=locale==='RU'?'Защита переправы':'Defending the crossing';
  Object.assign(view.battle,{person:name,movementLeft:30,canAct:true,legal:['APPROACH'+(grouped?':resident:opening':''),
    'RETREAT'+(grouped?':resident:opening':''),'END_TURN',...stepOrders],stepOptions:stepOrders.map(order=>({order,cost:5,reactors:order==='STEP_W'?[grouped?'resident:opening':'npc']:[]}))});
  if(grouped) {
    view.battle.members[0].name=view.company.heroes[0].character;
    Object.assign(view.battle.members[1],{name,x:5,y:-5});
  } else view.battle.duelOffset={x:5,y:-5};
  return view;
}
