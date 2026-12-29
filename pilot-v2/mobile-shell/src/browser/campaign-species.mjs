/** SRD 5.2.1 pp.84–86; Aasimar PHB 2024 RU p.187. Original short summaries only. */
export const speciesKeys = ['AASIMAR','DRAGONBORN','DWARF','ELF','GNOME','GOLIATH','HALFLING','HUMAN','ORC','TIEFLING'];
export const speciesWords = {
  RU:{species:'Вид героя',title:'Кем родился ваш герой?',help:'Выберите вид одним касанием. Его можно сочетать с любым классом и происхождением.',canonical:'Вид по правилам',worldRole:'В этом мире',openRole:'Место героя среди жителей и его отношение к ним выбираете вы.',change:'Посмотреть другие виды',legacy:'Вид пока не выбран',legacyHelp:'У этого сохранённого героя вид не указан. Можно оставить прежний лист или выбрать вид явно.',defaultHelp:'Человек — начальный вариант, который можно свободно изменить. Имя, класс и народ не определяют вид.',active:'Что учитывается сейчас',speed:'Базовая скорость',feet:'футов',dwarfHp:'Дварфская стойкость: максимум хитов +1 за каждый уровень героя.',boundary:'Остальные видовые черты пока не применяются автоматически. Выбор вида не выдаёт заклинания, сопротивления, навыки или черты и не повышает характеристики.',lineage:'Эльфийская линия',lineageHelp:'Выберите линию отдельно от народа и предыстории. У лесного эльфа базовая скорость 35 футов; у дроу и высшего — 30.',lineages:{DROW:'Дроу',HIGH:'Высший эльф',WOOD:'Лесной эльф'},
    names:{AASIMAR:'Аасимар',DRAGONBORN:'Драконорождённый',DWARF:'Дварф',ELF:'Эльф',GNOME:'Гном',GOLIATH:'Голиаф',HALFLING:'Полурослик',HUMAN:'Человек',ORC:'Орк',TIEFLING:'Тифлинг'},
    descriptions:{AASIMAR:'Гуманоид с небесным наследием.',DRAGONBORN:'Гуманоид с драконьими чертами и чешуёй.',DWARF:'Коренастый гуманоид с природной выносливостью.',ELF:'Гуманоид с фейским наследием; линия выбирается отдельно.',GNOME:'Небольшой гуманоид с врождёнными магическими способностями.',GOLIATH:'Высокий гуманоид, связанный с великанами.',HALFLING:'Небольшой гуманоид, способный незаметно двигаться среди более крупных существ.',HUMAN:'Гуманоид; внешность и место в обществе определяете вы.',ORC:'Гуманоид с природной стойкостью.',TIEFLING:'Гуманоид со сверхъестественным наследием Нижних планов.'}},
  EN:{species:'Hero species',title:'What species is your hero?',help:'Choose a species with one tap. Any species can have any class and origin.',canonical:'Rules species',worldRole:'In this world',openRole:'You choose your hero’s place among these people and relationship with them.',change:'Explore other species',legacy:'Species not selected',legacyHelp:'This saved hero has no recorded species. Keep the existing sheet or choose a species explicitly.',defaultHelp:'Human is an editable starting choice. Names, classes and peoples never determine species.',active:'Applied now',speed:'Base Speed',feet:'feet',dwarfHp:'Dwarven Toughness: Hit Point maximum +1 for each character level.',boundary:'Other species traits are not applied automatically yet. Selecting a species grants no spells, resistances, skills, feats or ability score increases.',lineage:'Elven lineage',lineageHelp:'Choose a lineage independently of culture and background. Wood Elf base Speed is 35 feet; Drow and High Elf base Speed is 30.',lineages:{DROW:'Drow',HIGH:'High Elf',WOOD:'Wood Elf'},
    names:{AASIMAR:'Aasimar',DRAGONBORN:'Dragonborn',DWARF:'Dwarf',ELF:'Elf',GNOME:'Gnome',GOLIATH:'Goliath',HALFLING:'Halfling',HUMAN:'Human',ORC:'Orc',TIEFLING:'Tiefling'},
    descriptions:{AASIMAR:'A humanoid with celestial ancestry.',DRAGONBORN:'A humanoid with draconic features and scales.',DWARF:'A sturdy humanoid with natural endurance.',ELF:'A humanoid with fey ancestry; choose a lineage separately.',GNOME:'A small humanoid with innate magic.',GOLIATH:'A tall humanoid descended from Giants.',HALFLING:'A small humanoid who can move quietly among larger creatures.',HUMAN:'A humanoid whose appearance and place in society are yours to choose.',ORC:'A humanoid with natural resilience.',TIEFLING:'A humanoid with supernatural Lower Planes ancestry.'}},
};
function language(locale){return locale === 'EN' ? 'EN' : 'RU';}
function localSpecies(id,terms,locale){
  if(terms?.locale !== locale)return null;
  const item=terms.species?.[id];
  return item && typeof item.title==='string' && typeof item.description==='string' ? item : null;
}
/** Null means a legacy hero still needs an explicit base-Speed choice. */
export function speciesBaseSpeed(hero){
  if(!speciesKeys.includes(hero?.species))return null;
  if(hero.species==='ELF' && !['DROW','HIGH','WOOD'].includes(hero.elvenLineage))return null;
  return hero.species==='GOLIATH' || hero.species==='ELF' && hero.elvenLineage==='WOOD' ? 35 : 30;
}
export function speciesSummary(hero,terms,locale){
  locale=language(locale);const text=speciesWords[locale];
  if(!speciesKeys.includes(hero?.species))return '';
  const canonical=text.names[hero.species],local=localSpecies(hero.species,terms,locale)?.title;
  const title=local && local!==canonical ? local+' — '+canonical : canonical;
  const lineage=hero.species==='ELF' ? text.lineages[hero.elvenLineage] : null;
  return lineage ? title+' · '+lineage : title;
}
export function speciesImpact(hero,locale){
  const text=speciesWords[language(locale)],speed=speciesBaseSpeed(hero);
  if(speed===null)return '';
  return text.speed+': '+speed+' '+text.feet+(hero.species==='DWARF'?' · '+text.dwarfHp:'');
}
function draftHero(values,seat){return {species:values[seat+'species'],elvenLineage:values[seat+'elvenLineage']};}
function normalizeChoice(values,seat,editing){
  const key=seat+'species',lineage=seat+'elvenLineage';
  if(!values[key] && !editing)values[key]='HUMAN';
  if(values[key]==='ELF') {
    if(!['DROW','HIGH','WOOD'].includes(values[lineage]))values[lineage]='HIGH';
  } else delete values[lineage];
}
function radio(parent,{add,name,value,title,description,required,checked,onchange}){
  const label=add(parent,'label','','species-option');
  const input=add(label,'input');input.type='radio';input.name=name;input.value=value;
  input.required=required;input.checked=checked;input.onchange=()=>{if(input.checked)onchange(value);};
  const copy=add(label,'span','','species-option-copy');add(copy,'strong',title);
  if(description)add(copy,'span',description,'species-option-description');
  return input;
}
function lineageChoices(parent,{kit,values,seat,text,locale,changed}){
  const {add}=kit;parent.textContent='';
  if(values[seat+'species']!=='ELF')return;
  const group=add(parent,'fieldset','','species-lineages');add(group,'legend',text.lineage);
  const help=add(group,'p',text.lineageHelp);help.id=seat+'-lineage-help';
  group.setAttribute('aria-describedby',help.id);const inputs=[];
  for(const id of ['DROW','HIGH','WOOD'])inputs.push(radio(group,{add,name:seat+'elvenLineage',value:id,
    title:text.lineages[id],description:speciesImpact({species:'ELF',elvenLineage:id},locale),
    required:true,checked:values[seat+'elvenLineage']===id,onchange:value=>{
      values[seat+'elvenLineage']=value;for(const input of inputs)input.checked=input.value===value;changed();
    }}));
}
function selectedSpecies(current,{add,values,seat,terms,locale,text,inputs,editing}){
  normalizeChoice(values,seat,editing);const hero=draftHero(values,seat),id=hero.species;
  current.textContent='';
  for(const input of inputs)input.checked=input.value===(id ?? '');
  if(!speciesKeys.includes(id)){add(current,'p',text.legacyHelp);return;}
  const local=localSpecies(id,terms,locale);add(current,'h4',speciesSummary(hero,terms,locale));
  add(current,'p',text.canonical+': '+text.names[id],'species-canonical');
  add(current,'p',text.descriptions[id],'species-description');
  add(current,'strong',text.worldRole);add(current,'p',local?.description ?? text.openRole,'species-world-role');
  add(current,'strong',text.active);add(current,'p',speciesImpact(hero,locale),'species-impact');
}
/** This control edits only typed species choices; prose, class and culture are never classifiers. */
export function buildSpeciesPicker(group,{kit,values,seat,locale,terms,edited=()=>{},editing=false}){
  locale=language(locale);const text=speciesWords[locale],{add}=kit;
  normalizeChoice(values,seat,editing);
  const panel=add(group,'section','','species-picker');panel.setAttribute('data-species-panel',seat);
  add(panel,'h3',text.title);add(panel,'p',text.help,'species-help');
  const current=add(panel,'section','','species-current');current.setAttribute('aria-live','polite');
  const lineages=add(panel,'div','','species-lineage-box');
  const choices=add(panel,'details','','species-alternatives');const summary=add(choices,'summary',text.change);
  const fieldset=add(choices,'fieldset');add(fieldset,'legend',text.species);const inputs=[];
  const refresh=()=>selectedSpecies(current,{add,values,seat,terms,locale,text,inputs,editing});
  const changed=()=>{edited();refresh();};
  const choose=value=>{
    values[seat+'species']=value;normalizeChoice(values,seat,editing);changed();
    lineageChoices(lineages,{kit,values,seat,text,locale,changed});
  };
  if(editing)inputs.push(radio(fieldset,{add,name:seat+'species',value:'',title:text.legacy,
    required:false,checked:!values[seat+'species'],onchange:choose}));
  for(const id of speciesKeys){
    const local=localSpecies(id,terms,locale),title=speciesSummary({species:id},terms,locale);
    inputs.push(radio(fieldset,{add,name:seat+'species',value:id,title,
      description:(local?.description ?? text.descriptions[id])+' '+speciesImpact({species:id,elvenLineage:id==='ELF'?'HIGH':undefined},locale),required:!editing,
      checked:values[seat+'species']===id,onchange:choose}));
  }
  if(!editing)add(panel,'p',text.defaultHelp,'species-default-help');
  add(panel,'p',text.boundary,'species-boundary');
  refresh();lineageChoices(lineages,{kit,values,seat,text,locale,changed});
  return {panel,refresh:()=>{refresh();lineageChoices(lineages,{kit,values,seat,text,locale,changed});},summary};
}
