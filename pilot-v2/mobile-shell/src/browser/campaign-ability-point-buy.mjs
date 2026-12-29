import {abilityKeys,pointBuyCosts,pointBuyBudget,pointBuySpent,choosePointBuy,setPointBuyScore} from './campaign-ability-standard.mjs';
const words={
  RU:{summary:'Распределить отдельные очки (27 очков)',help:'Можно уменьшить одну характеристику и потратить освободившиеся очки на другую. Значения до бонусов: от 8 до 15. Повышение до 14 и 15 стоит по 2 очка за шаг; остальные шаги стоят по 1. Нужно потратить ровно 27 очков.',activate:'Настроить отдельные очки',remaining:'Осталось очков',spent:'Потрачено',cost:'стоимость',points:'очков',required:'Распределите все 27 очков перед принятием листа.'},
  EN:{summary:'Allocate individual points (27 points)',help:'Lower one ability and spend the released points on another. Scores before background increases range from 8 to 15. Steps to 14 and 15 cost 2 points each; other steps cost 1. Spend exactly 27 points.',activate:'Customize individual points',remaining:'Points remaining',spent:'Spent',cost:'cost',points:'points',required:'Spend all 27 points before accepting the sheet.'},
};
export function pointBuyFields(parent,{kit,values,t,locale,render,changed,scoreOutput}) {
  const text=words[locale]??words.EN,draft=values.abilityDraft;
  const detail=kit.add(parent,'details');detail.setAttribute('data-point-buy','');detail.open=draft.generation==='POINT_BUY';
  kit.add(detail,'summary',text.summary);kit.add(detail,'p',text.help);
  if(draft.generation!=='POINT_BUY') {
    const activate=kit.add(detail,'button',text.activate);activate.type='button';activate.setAttribute('data-point-buy-activate','');
    activate.onclick=()=>{choosePointBuy(values);render();changed();};
    return;
  }
  const spent=pointBuySpent(draft.base),remaining=pointBuyBudget-spent;
  const status=kit.add(detail,'p',text.remaining+': '+remaining+' · '+text.spent+': '+spent+' / '+pointBuyBudget);
  status.setAttribute('data-point-buy-budget','');status.setAttribute('role','status');
  for(const [index,key]of abilityKeys.entries()) {
    const row=kit.add(detail,'div','','ability-row');row.setAttribute('data-ability-row',key);
    const label=kit.add(row,'label',t(key)),select=kit.add(label,'select');select.name=key;select.required=true;
    for(const [score,cost]of Object.entries(pointBuyCosts)) {
      const option=kit.add(select,'option',score+' · '+text.cost+' '+cost+' '+text.points);option.value=score;
      option.disabled=spent-pointBuyCosts[draft.base[index]]+cost>pointBuyBudget;
    }
    select.value=String(draft.base[index]);select.setCustomValidity(remaining===0?'':text.required);
    select.onchange=()=>{
      const score=Number(select.value);
      if(!Number.isInteger(score)||!Object.hasOwn(pointBuyCosts,score)||!setPointBuyScore(values,key,score)){select.value=String(draft.base[index]);return;}
      render();changed();
    };
    scoreOutput(row,key,index,select);
  }
}
