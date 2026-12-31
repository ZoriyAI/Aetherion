// The generated setting supplies all world facts on this book leaf.
export function worldIntroduction(parent,{add,terms,locale,values,resumed=false,seat,seats}){
  const ru=locale==='RU',setting=terms?.setting;
  const leaf=add(parent,'article','','world-introduction');
  if(resumed){
    const note=add(leaf,'section','','setup-resume');
    note.setAttribute('role','status');
    add(note,'p',ru?'Выбор героев · Черновик':'Hero selection · Draft','world-kicker');
    add(note,'h3',ru?'Игрок '+seat+' из '+seats:'Player '+seat+' of '+seats);
    add(note,'p',ru?'Партия ещё не началась. Черновик хранится в этой вкладке до 24 часов.':
      'The campaign hasn’t started yet. This tab keeps your draft for up to 24 hours.');
    if(seats>1)add(note,'p',ru?'Передайте телефон игроку '+seat+'. Только он должен продолжить выбор.':
      'Pass the phone to player '+seat+'. Continue when they have it.');
  } else add(leaf,'p',ru?'Книга мира · Первая страница':'World book · The first page','world-kicker');
  if(!setting){
    if(values?.premise){
      add(leaf,'h3',ru?'Начало истории':'Opening scene');
      add(leaf,'p',values.premise,'world-premise-text');
    }
    return leaf;
  }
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
