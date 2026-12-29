import {pointBuyBudget,pointBuySpent} from './campaign-ability-standard.mjs';
import {sheetStyleChoice} from './campaign-style.mjs';
const words = {
  RU:{summary:'Готовый лист',current:'Текущий лист',method:'Способ определения характеристик',standard:'Стандарт класса',pointBuy:'Распределение очков',remaining:'Осталось очков',ready:'Принять готовый лист',edited:'Принять лист',scores:'Характеристики',equipment:'Экипировка'},
  EN:{summary:'Ready character sheet',current:'Current character sheet',method:'Ability score method',standard:'Class standard',pointBuy:'Point allocation',remaining:'Points remaining',ready:'Accept ready sheet',edited:'Accept sheet',scores:'Ability scores',equipment:'Equipment'},
};
export function readySheetSummary(form,{kit,values,t,locale,hero,spellOptions,weaponOptions}) {
  const text=words[locale]??words.EN;
  const panel=kit.add(form,'div');panel.setAttribute('data-ready-sheet','');
  const detail=kit.add(panel,'details');
  const title=kit.add(detail,'summary');
  const content=kit.add(detail,'div');content.setAttribute('data-ready-summary','');
  const updateStyle = sheetStyleChoice(panel,{kit,values,t,basis:hero.basis,weaponOptions});
  const button=kit.add(panel,'button');button.type='submit';button.setAttribute('data-accept-ready-sheet','');
  const named = list => list.length ? list.map(value=>t(value)).join(' · ') : t('none');
  function update() {
    updateStyle?.();
    const className=hero.skin?.trim() || t('class'+hero.basis);
    title.textContent=(values.sheetCustomized?text.current:text.summary)+' · '+className;
    button.textContent=values.sheetCustomized?text.edited:text.ready;
    content.replaceChildren();
    const row=(label,value)=>{kit.add(content,'strong',label);kit.add(content,'p',value);};
    row(t('basis'),className+(hero.skin?.trim()?' · '+t('class'+hero.basis):''));
    row(text.scores,['strength','dexterity','constitution','intelligence','wisdom','charisma'].map(key=>t(key)+' '+values[key]).join(' · '));
    const pointBuy=values.abilityDraft?.generation==='POINT_BUY';
    row(text.method,pointBuy?text.pointBuy+' · '+text.remaining+': '+(pointBuyBudget-pointBuySpent(values.abilityDraft.base)):text.standard);
    row(t('background'),t(values.background));
    row(t('classSkills'),named(values.classSkills??[]));
    if(values.expertise?.length)row(t('expertise'),named(values.expertise));
    const spells=[...(values.spells??[]).filter(id=>spellOptions.includes(id)),...(values.preparedCureWounds?['CURE']:[])];
    row(t('spells'),named(spells));
    const gear=[t(values.weapon||'unarmed'),t(values.armor||'none'),...(values.shield?[t('shield')]:[])];
    row(text.equipment,gear.join(' · '));
    row(t('defense'),t(values.defense));
    if(hero.basis==='FIGHTER')row(t('fightingStyle'),t(values.fightingStyle?'fightingStyle'+values.fightingStyle:'fightingStyleNone'));
    if(values.order!=='NONE')row(t('order'),t(values.order));
    if(values.masteries?.length)row(t('masteries'),named(values.masteries));
  }
  function changed() {values.sheetCustomized=true;update();}
  form.addEventListener('input',changed);
  form.addEventListener('change',changed);
  update();
  return {update,changed};
}
