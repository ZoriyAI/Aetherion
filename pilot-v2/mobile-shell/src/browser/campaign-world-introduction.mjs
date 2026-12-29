// The generated setting supplies all world facts on this book leaf.
export function worldIntroduction(parent,{add,terms,locale,values}){
  const ru=locale==='RU',setting=terms?.setting;
  const leaf=add(parent,'article','','world-introduction');
  add(leaf,'p',ru?'Книга мира · Первая страница':'World book · The first page','world-kicker');
  if(!setting)return leaf;
  if(values?.generatedPremise===values?.premise && values?.premise){
    const idea=add(leaf,'details','','world-generated-premise');
    idea.open=true;
    add(idea,'summary',ru?'Начало истории':'Opening scene');
    add(idea,'p',values.premise);
    add(idea,'p',ru?'Вернитесь к описанию, чтобы изменить текст или выбрать «Другой вариант».':'Edit returns to this text. You can change it or choose Another version.');
  }
  if(!['Эпоха на выбор','Open era'].includes(setting.era))add(leaf,'p',setting.era,'world-era');
  const scene=add(leaf,'section','','world-around');add(scene,'h3',ru?'Что вокруг':'Around you');
  for(const line of setting.principles??[])add(scene,'p',line);
  const life=add(leaf,'section','','world-lives');add(life,'h3',ru?'Здесь живут и действуют':'People and their lives');
  for(const [index,origin] of (setting.origins??[]).slice(0,2).entries()){
    add(life,'strong',setting.peoples?.[index]||'');add(life,'p',origin.life);
  }
  if(!setting.origins?.length)for(const people of (setting.peoples??[]).slice(0,2))add(life,'p',people);
  add(leaf,'p',ru?'Выберите того, чьими глазами хотите увидеть этот мир. Местная история героя станет отправной точкой; зачем он здесь и чего хочет, решаете вы.':'Choose whose eyes you want to see this world through. A local history offers a starting point; you decide why your hero is here and what they want.','world-your-place');
  return leaf;
}
