// Suggestions are starting points. Every rules class remains selectable.
export const heroStyles = {
  protect: ['FIGHTER','PALADIN','BARBARIAN'],
  heal: ['CLERIC','BARD','DRUID','PALADIN'],
  explore: ['RANGER','ROGUE','DRUID','MONK'],
  speak: ['BARD','SORCERER','WARLOCK','PALADIN'],
  magic: ['WIZARD','SORCERER','WARLOCK','DRUID'],
  endure: ['BARBARIAN','FIGHTER','MONK'],
};

export function heroGuide(parent, kit, values, seat, t) {
  const {add,select} = kit;
  const key = seat + 'style';
  const choice = select(parent,key,'guideStyle',[
    ['',t('guideSkip')],...Object.keys(heroStyles).map(style => [style,t('guide_' + style)])
  ],true);
  const advice = add(parent,'p','','hero-advice');
  const update = () => {
    const suggestions = heroStyles[choice.value];
    advice.textContent = suggestions
      ? t('guideSuggestions') + ' ' + suggestions.map(basis => t('class' + basis) + ' — ' + t('guideClass' + basis)).join('; ') + '. ' + t('guideBoundary')
      : '';
  };
  choice.onchange = () => { values[key] = choice.value; update(); };
  update();
}
