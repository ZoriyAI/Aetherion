/** S4 detail projection. Reads the current authoritative interruption only;
 * never opens windows, recomputes offered actions, rolls dice or changes combat. */
import type {PartyCombat} from './party-combat.ts';
import type {Session} from './session.ts';
import type {PartyMasteryEffect} from './party-mastery.ts';
import {partyControlDC} from './party-grapple.ts';
import {proficiency} from '../packages/rules-engine/index.ts';

type Locale='ru-RU'|'en-US';
export type TableDecisionChoice={id:string;label:string;detail?:string;baseBonus?:number};
export type TableDecisionDetail={
 id:string;kind:'grapple_defense'|'weapon_mastery';role:'active_player'|'other_players';
 title:string;summary:string;source:{id:string;name:string};target:{id:string;name:string};
 consumesReaction:false;choices:TableDecisionChoice[];metrics:{label:string;value:string}[];rules:string[];
};
export type TableDecisionGMDetail=Omit<TableDecisionDetail,'role'>&{
 role:'gm_keeper';gm:{dc:number|null;dcFormula:string|null;targetHp:number;targetMaxHp:number;optionIds:string[]};
};
const masteryNames:Record<PartyMasteryEffect['mastery'],[string,string]>={
 cleave:['Рассекающее','Cleave'],graze:['Задевающее','Graze'],nick:['Быстрое','Nick'],
 push:['Отталкивающее','Push'],sap:['Ослабляющее','Sap'],slow:['Замедляющее','Slow'],
 topple:['Опрокидывающее','Topple'],vex:['Отвлекающее','Vex'],
};
const signed=(n:number)=>n>=0?'+'+n:String(n);

function pending(c:PartyCombat){
 const window=c.window,top=c.state.windows.at(-1),effect=c.queue[0];
 if(c.outcome||!window||!top||window.id!==top.id||window.trigger!==top.trigger||!effect)return null;
 if(window.trigger==='grapple_defense'&&effect.kind==='unarmed-control'&&!effect.ability&&!effect.save||
    window.trigger==='weapon_mastery'&&effect.kind==='weapon-mastery'&&effect.offered&&!effect.choice&&!effect.save){
  if(effect.kind!=='unarmed-control'&&effect.kind!=='weapon-mastery')return null;
  const seat=effect.kind==='unarmed-control'?effect.to:effect.from;
  if(!c.players.includes(seat)||!window.eligible.includes(seat)||!top.eligible.includes(seat)||top.responded.includes(seat)||
     !c.profiles[effect.from]||!c.profiles[effect.to]||!c.state.actors[effect.from]||!c.state.actors[effect.to]||!window.options[seat]?.length)return null;
  return {window,effect,seat};
 }
 return null;
}

function project(c:PartyCombat,viewer:string|null,locale:Locale):TableDecisionDetail|null{
 const current=pending(c);if(!current)return null;
 const {window,effect,seat}=current,active=viewer===seat,t=(ru:string,en:string)=>locale==='en-US'?en:ru;
 const source={id:effect.from,name:c.profiles[effect.from].name},target={id:effect.to,name:c.profiles[effect.to].name};
 const base:TableDecisionDetail={id:window.id,kind:effect.kind==='unarmed-control'?'grapple_defense':'weapon_mastery',
  role:active?'active_player':'other_players',title:'',summary:'',source,target,consumesReaction:false,choices:[],metrics:[],
  rules:[t('Реакция не тратится.','No Reaction is spent.'),t('Одно касание выполняет выбранный вариант.','One tap executes the selected option.')]};
 if(effect.kind==='unarmed-control'){
  const mode=effect.mode==='grapple'?t('захват','Grapple'):effect.mode==='push'?t('толчок на 5 фт','Shove 5 ft'):t('сбивание с ног','Shove Prone');
  base.title=effect.mode==='grapple'?t('Защита от захвата','Grapple Defense'):t('Защита от толчка','Shove Defense');
  base.summary=active?t(`${source.name}: ${mode}. Выберите спасбросок Силы или Ловкости.`,`${source.name}: ${mode}. Choose a Strength or Dexterity saving throw.`):
   t(`${target.name} выбирает защиту: ${mode}.`,`${target.name} chooses a defense: ${mode}.`);
  base.rules.push(t('Спасбросок защищающегося; встречной проверки нет.','The defender makes a saving throw; there is no contested check.'));
  if(active){
   const saves=c.profiles[seat].saves;
   for(const option of window.options[seat]){
    if(option.id==='control-save:str'||option.id==='control-save:dex'){
     const ability=option.id==='control-save:str'?'str':'dex',bonus=saves[ability];
     base.choices.push({id:option.id,label:t(ability==='str'?'Спасбросок Силы':'Спасбросок Ловкости',ability==='str'?'Strength saving throw':'Dexterity saving throw'),baseBonus:bonus,
      detail:t(`Базовый бонус ${signed(bonus)}; остальные эффекты учитывает движок.`,`Base bonus ${signed(bonus)}; the engine applies other effects.`)});
    }else if(option.id==='control-save:fail')base.choices.push({id:option.id,label:t('Не сопротивляться','Do not resist'),detail:t('Добровольный провал без броска.','Voluntary failure without rolling.')});
   }
   base.metrics.push({label:t('При провале','On failure'),value:effect.mode==='grapple'?t('Схваченный','Grappled'):effect.mode==='push'?t('Толчок на 5 фт от атакующего','Pushed 5 ft away from the attacker'):t('Лежащий ничком','Prone')});
  }
 }else{
  const name=masteryNames[effect.mastery][locale==='en-US'?1:0];
  base.title=t(`Мастерство оружия: ${name}`,`Weapon Mastery: ${name}`);
  base.summary=active?t(`${source.name} → ${target.name}. Примените мастерство или продолжите без эффекта.`,`${source.name} → ${target.name}. Apply the mastery or continue without the effect.`):
   t(`${source.name} выбирает эффект мастерства для ${target.name}.`,`${source.name} chooses a mastery effect for ${target.name}.`);
  if(active){
   for(const option of window.options[seat]){
    const id=option.id;let choice:TableDecisionChoice|undefined;
    if(effect.mastery==='push'&&(id==='mastery:push:5'||id==='mastery:push:10')){
     const feet=id==='mastery:push:5'?5:10;choice={id,label:t(`Оттолкнуть на ${feet} фт`,`Push ${feet} ft`),detail:t('Строго от себя; без спасброска и провоцированной атаки.','Straight away; no saving throw or Opportunity Attack.')};
    }else if(effect.mastery==='topple'&&id==='mastery:topple')choice={id,label:t('Опрокинуть','Topple'),detail:t('Цель делает спасбросок Телосложения; при провале падает ничком.','The target makes a Constitution saving throw; on failure it falls Prone.')};
    else if(effect.mastery==='slow'&&id==='mastery:slow')choice={id,label:t('Замедлить','Slow'),detail:t('Скорость цели снижается на 10 фт до начала вашего следующего хода.','Target Speed decreases by 10 ft until the start of your next turn.')};
    else if(effect.mastery==='graze'&&id==='mastery:graze')choice={id,label:t('Применить Задевающее','Apply Graze'),detail:t(`Урон ${effect.abilityModifier}; защиты применяет движок.`,`Damage ${effect.abilityModifier}; the engine applies defenses.`)};
    else if(effect.mastery==='cleave'&&id.startsWith('mastery:cleave:')){
     const targetId=id.slice('mastery:cleave:'.length),profile=c.profiles[targetId];
     if(profile)choice={id,label:t(`Рассекающее: ${profile.name}`,`Cleave: ${profile.name}`),detail:t('Дополнительная атака без положительного модификатора характеристики к урону.','Extra attack without a positive ability modifier to damage.')};
    }
    if(choice)base.choices.push(choice);
   }
   // partyCombat.actions offers decline for every current mastery window.
   // It is an engine action, although it is not stored in window.options.
   base.choices.push({id:'decline',label:t('Без эффекта Мастерства','Without the mastery effect')});
   base.metrics.push({label:t('Мастерство','Mastery'),value:name});
   if(effect.mastery==='push')base.metrics.push({label:t('Спасбросок цели','Target saving throw'),value:t('Не требуется','Not required')});
   if(effect.mastery==='topple')base.metrics.push({label:t('Спасбросок цели','Target saving throw'),value:t('Телосложение','Constitution')});
  }
 }
 return base;
}

/** Seat IDs (including the literal "gm") never confer GM privileges. The
 * transport must bind viewer to its authenticated/selected seat, not user text. */
export function tableDecisionDetail(combat:PartyCombat,viewer:string|null,locale:Locale,_actors?:Record<string,Session>):TableDecisionDetail|null{
 return project(combat,viewer,locale);
}

/** Server-internal projection only. Do not send this through player ROOM_SYNC,
 * shared screens, seat messages, or a role selected by an external request. */
export function tableDecisionDetailForGM(combat:PartyCombat,locale:Locale,actors?:Record<string,Session>):TableDecisionGMDetail|null{
 const current=pending(combat),base=project(combat,null,locale);if(!current||!base)return null;
 const {effect,seat,window}=current;let dc:number|null=null,dcFormula:string|null=null;
 if(effect.kind==='unarmed-control'&&actors&&(actors[effect.from]||!combat.players.includes(effect.from))){
  dc=partyControlDC(combat,actors,effect.from);const pb=proficiency(combat.profiles[effect.from].level);
  dcFormula=`8 + ${dc-8-pb} + ${pb}`;
 }else if(effect.kind==='weapon-mastery'&&effect.mastery==='topple'){
  dc=8+effect.abilityModifier+effect.proficiency;dcFormula=`8 + ${effect.abilityModifier} + ${effect.proficiency}`;
 }
 const target=combat.state.actors[effect.to];
 return {...base,role:'gm_keeper',gm:{dc,dcFormula,targetHp:target.hp,targetMaxHp:target.maxHp,
  optionIds:[...window.options[seat].map(option=>option.id),...(effect.kind==='weapon-mastery'?['decline']:[])]}};
}
