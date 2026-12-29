import {originOptions} from './campaign-origin-rules.mjs';
import {abilityKeys,standardScoresFor} from './campaign-ability-standard.mjs';
import {words} from './campaign-words.mjs';

const copy={
  RU:{title:'Откуда ваш герой?',help:'Одна возможная история обучения в этом мире. Выберите другую, придумайте свою или оставьте вопрос открытым.',recommended:'Подходит классу',chosen:'Ваш выбор',none:'Оставить открытым',custom:'Своё происхождение',automatic:'Вернуть подбор по классу',training:'Подготовка',skills:'Освоенные навыки',growth:'Рост характеристик',example:'Как это помогает в мире',proficiency:'Владение добавляет +2 к проверке освоенного навыка на 1-м уровне.',independent:'Подготовку можно независимо изменить в листе героя. Происхождение не даёт автоматического успеха и не назначает вам роль.',noneHelp:'Прошлое героя остаётся открытым. Подготовку вы выберете в листе героя.',customHelp:'Опишите своё происхождение. Название само по себе не назначает подготовку или бонусы.',reason:(name,ability,gain)=>'Для класса «'+name+'» важно: '+ability+'. Эта подготовка даёт '+ability+' +'+gain+' и два освоенных навыка. Подбор сравнивает законные повышения и проверки навыков для стандартного набора класса.',explicitReason:(name)=>'Вы выбрали эту историю для класса «'+name+'». Показанные повышения рассчитаны для его стандартного набора. Ваш выбор сохранится при смене класса.'},
  EN:{title:'Where is your hero from?',help:'One possible training story in this world. Choose another, write your own or leave it open.',recommended:'Fits your class',chosen:'Your choice',none:'Leave it open',custom:'Your own origin',automatic:'Suggest for this class',training:'Training',skills:'Trained skills',growth:'Ability increases',example:'How this helps in the world',proficiency:'Proficiency adds +2 to a trained skill check at level 1.',independent:'You can change the background independently on your sheet. An origin grants no automatic success and assigns you no role.',noneHelp:'Your hero’s past stays open. Choose a background on your sheet.',customHelp:'Describe your own origin. A name alone assigns no training or bonuses.',reason:(name,ability,gain)=>name+' relies on '+ability+'. This training adds '+gain+' to '+ability+' and grants two trained skills. Suggestions compare legal increases and skill checks for the class’s standard array.',explicitReason:(name)=>'You chose this story for '+name+'. The increases shown use its standard array. Your choice will survive a class change.'},
};
export function originCopy(locale){return copy[locale];}

/** Only an automatic suggestion follows the class. Explicit decisions belong to the player. */
export function originSelection(values,seat,setting,basis,suggest=true){
  const options=originOptions(setting,basis),mode=values[seat+'originMode'];
  if(suggest && options.length && (!mode || mode==='automatic')){
    const suggestion=options[0];
    values[seat+'originMode']='automatic';values[seat+'originId']=suggestion.id;
    values[seat+'heritage']=suggestion.people;values[seat+'fromSetting']=true;
  }
  return options.find(option=>option.id===values[seat+'originId'] && option.people===values[seat+'heritage'])??null;
}
export function originGrowth(option,basis,locale){
  const base=standardScoresFor(basis),book=words[locale];
  return abilityKeys.filter(key=>option.bonuses[key]).map(key=>{
    const score=base[abilityKeys.indexOf(key)];
    return book[key]+' +'+option.bonuses[key]+' ('+score+' → '+(score+option.bonuses[key])+')';
  }).join(' · ');
}

function originChoices(parent,{add,values,seat,options,selected,t,changed}){
  const choices=add(parent,'div','','origin-options');choices.setAttribute('role','group');choices.setAttribute('aria-label',t.title);
  const choose=(id,label,action)=>{
    const button=add(choices,'button',label,'origin-option');button.type='button';button.setAttribute('data-origin-option',id);
    const active=id==='none'?values[seat+'originMode']==='none':id==='custom'?values[seat+'originMode']==='custom':selected?.id===id;
    button.setAttribute('aria-pressed',String(active));button.onclick=()=>{action();changed();};return button;
  };
  for(const option of options){
    const b=choose(option.id,option.people,()=>{
      values[seat+'originMode']='choice';values[seat+'originId']=option.id;
      values[seat+'heritage']=option.people;values[seat+'fromSetting']=true;
    });
    if(option.id===options[0].id)add(b,'small',t.recommended);
  }
  choose('none',t.none,()=>{values[seat+'originMode']='none';values[seat+'originId']='';values[seat+'heritage']='';values[seat+'fromSetting']=false;});
  choose('custom',t.custom,()=>{
    if(values[seat+'originMode']!=='custom')values[seat+'heritage']='';
    values[seat+'originMode']='custom';values[seat+'originId']='';values[seat+'fromSetting']=false;
  });
}
function originBenefits(parent,{add,selected,basis,locale,automatic}){
  const t=copy[locale],book=words[locale],selectedBox=add(parent,'section','','origin-selected');
  add(selectedBox,'h4',selected.people);add(selectedBox,'p',selected.life,'origin-life');
  const reason=add(selectedBox,'p',automatic?t.reason(book['class'+basis],book[selected.primary],selected.bonuses[selected.primary])
    :t.explicitReason(book['class'+basis]),'origin-reason');reason.setAttribute('data-origin-reason','');
  const effects=add(selectedBox,'section','','origin-benefits');effects.setAttribute('data-origin-benefits','');effects.setAttribute('data-background',selected.background);
  add(effects,'strong',t.training+': '+book[selected.background]);
  add(effects,'p',t.skills+': '+selected.skills.map(skill=>book[skill]).join(' · '));add(effects,'p',t.proficiency);
  add(effects,'p',t.growth+': '+originGrowth(selected,basis,locale));add(effects,'strong',t.example);add(effects,'p',selected.example);
}

/** Production profile component; every option changes only this seat's draft. */
export function originPicker(parent,{kit,values,seat,setting,locale,edited}){
  const {add,field}=kit,t=copy[locale];
  const panel=add(parent,'section','','origin-picker');panel.setAttribute('data-origin-panel','');
  const changed=()=>{edited();render();};
  const render=()=>{
    panel.textContent='';
    const basis=values[seat+'basis'],selected=originSelection(values,seat,setting,basis),options=originOptions(setting,basis);
    add(panel,'h3',t.title);add(panel,'p',t.help,'origin-help');
    originChoices(panel,{add,values,seat,options,selected,t,changed});
    if(selected)originBenefits(panel,{add,selected,basis,locale,automatic:values[seat+'originMode']==='automatic'});
    else if(values[seat+'originMode']==='custom'){
      const own=field(panel,seat+'heritage','heritageCustom',{maxLength:60,required:false});
      own.addEventListener('input',()=>{edited();values[seat+'fromSetting']=false;});add(panel,'p',t.customHelp);
    }else add(panel,'p',t.noneHelp);
    add(panel,'p',t.independent,'origin-boundary');
    if(values[seat+'originMode']!=='automatic'){
      const automatic=add(panel,'button',t.automatic,'origin-auto');automatic.type='button';
      automatic.onclick=()=>{values[seat+'originMode']='automatic';changed();};
    }
  };
  render();return {panel,refresh:render};
}
