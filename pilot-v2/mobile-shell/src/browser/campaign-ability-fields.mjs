import {sheetHelpText,abilityPurpose,fieldHint} from './campaign-sheet-help.mjs';
import {abilityKeys,standardArray,backgroundAbilities,initializeAbilities,applyAbilityScores,swapAbilityScore,resetAbilityScores} from './campaign-ability-standard.mjs';
import {pointBuyFields} from './campaign-ability-point-buy.mjs';
export const abilityWords = {
  RU:{title:'Характеристики по классу',pointBuyTitle:'Характеристики за очки',pointBuyHelp:'Базовые характеристики меняются по стоимости в пределах 27 очков. Бонусы предыстории добавляются отдельно.',help:'Готовый стандарт из SRD 5.2.1, стр. 21: 15, 14, 13, 12, 10, 8. Выберите другое число — две характеристики обменяются значениями. Бонусы предыстории считаются отдельно.',
    reset:'Вернуть стандарт класса',swap:'обмен с',bonus:'Бонусы предыстории',twoOne:'+2 к одной, +1 к другой',threeOnes:'+1 ко всем трём',primary:'Бонус +2',secondary:'Бонус +1',final:'Итого',modifier:'модификатор',
    ready:'Всё заполнено. Настройки можно изменить ниже.',choices:'Навыки и снаряжение',choicesHelp:'Это готовый вариант для класса. Раскройте, чтобы изменить предысторию, навыки, защиту и доступное снаряжение.'},
  EN:{title:'Ability scores by class',pointBuyTitle:'Ability scores by points',pointBuyHelp:'Base scores change according to their cost within 27 points. Background increases are added separately.',help:'Ready standard from SRD 5.2.1, p.21: 15, 14, 13, 12, 10, 8. Choose another number to swap the two abilities. Background increases are applied separately.',
    reset:'Restore class standard',swap:'swap with',bonus:'Background increases',twoOne:'+2 to one, +1 to another',threeOnes:'+1 to all three',primary:'+2 increase',secondary:'+1 increase',final:'Total',modifier:'modifier',
    ready:'All set. Adjust your choices below if you like.',choices:'Skills and equipment',choicesHelp:'A ready choice for this class. Open to change background, skills, defense and available equipment.'},
};
export function abilityText(locale) { return abilityWords[locale] ?? abilityWords.EN; }
export function abilityFields(parent,{kit,values,t,basis,locale,changed=()=>{}}) {
  const text = abilityText(locale);
  const group = kit.add(parent,'fieldset'); group.setAttribute('data-ability-builder','');
  const legend=kit.add(group,'legend',text.title),help=kit.add(group,'p',text.help);
  kit.add(group,'p',sheetHelpText(locale).ability,'sheet-field-help');
  const body = kit.add(group,'div');
  const render = () => {
    initializeAbilities(values,basis);
    const draft = values.abilityDraft, bonuses = applyAbilityScores(values);
    legend.textContent=draft.generation==='POINT_BUY'?text.pointBuyTitle:text.title;
    help.textContent=draft.generation==='POINT_BUY'?text.pointBuyHelp:text.help;
    body.replaceChildren();
    const scoreOutput=(row,key,index,select)=>{
      const modifier = Math.floor((values[key]-10)/2);
      const output = kit.add(row,'output',text.final + ': ' + draft.base[index] + ' + ' + bonuses[key] + ' = ' + values[key]
        + ' · ' + text.modifier + ' ' + (modifier >= 0 ? '+' : '') + modifier);
      output.setAttribute('aria-live','polite');
      fieldHint(row,select,kit,abilityPurpose(key,locale),'ability-'+key);
    };
    if(draft.generation!=='POINT_BUY')for (const [index,key] of abilityKeys.entries()) {
      const row = kit.add(body,'div','','ability-row'); row.setAttribute('data-ability-row',key);
      const label = kit.add(row,'label',t(key));
      const select = kit.add(label,'select'); select.name = key; select.required = true;
      for (const score of standardArray) {
        const holder = abilityKeys[draft.base.indexOf(score)];
        const option = kit.add(select,'option',String(score) + (holder === key ? '' : ' · ' + text.swap + ' ' + t(holder)));
        option.value = String(score);
      }
      select.value = String(draft.base[index]);
      select.onchange = () => {
        const score = Number(select.value);
        if (!standardArray.includes(score)) { select.value = String(draft.base[index]); return; }
        swapAbilityScore(values,key,score); render(); changed();
      };
      scoreOutput(row,key,index,select);
    }
    pointBuyFields(body,{kit,values,t,locale,render,changed,scoreOutput});
    const bonusesGroup = kit.add(body,'fieldset'); kit.add(bonusesGroup,'legend',text.bonus + ' · ' + t(values.background));
    const modeLabel = kit.add(bonusesGroup,'label',text.bonus);
    const mode = kit.add(modeLabel,'select'); mode.name = 'abilityBonusMode';
    for (const [value,label] of [['TWO_ONE',text.twoOne],['THREE_ONES',text.threeOnes]]) {
      const option = kit.add(mode,'option',label); option.value = value;
    }
    mode.value = draft.mode;
    mode.onchange = () => { if (!['TWO_ONE','THREE_ONES'].includes(mode.value)) return; draft.mode = mode.value; render(); changed(); };
    if (draft.mode === 'TWO_ONE') for (const [key,label] of [['primary',text.primary],['secondary',text.secondary]]) {
      const wrap = kit.add(bonusesGroup,'label',label), select = kit.add(wrap,'select'); select.name = 'abilityBonus' + key;
      for (const ability of backgroundAbilities[values.background]) { const option = kit.add(select,'option',t(ability)); option.value = ability; }
      select.value = draft[key];
      select.onchange = () => {
        if (!backgroundAbilities[values.background].includes(select.value)) return;
        const other = key === 'primary' ? 'secondary' : 'primary';
        if (draft[other] === select.value) draft[other] = draft[key];
        draft[key] = select.value; render(); changed();
      };
    }
  };
  const reset = kit.add(group,'button',text.reset); reset.type = 'button'; reset.setAttribute('data-ability-reset','');
  reset.onclick = () => { resetAbilityScores(values,basis); render(); changed(); };
  render();
  return render;
}
