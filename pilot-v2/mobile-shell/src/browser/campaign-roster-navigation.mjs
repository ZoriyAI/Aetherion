import {classGuide} from './campaign-class-guide.mjs';
import {showVocabulary,termKey} from './campaign-world-terms.mjs';
import {worldIntroduction} from './campaign-world-introduction.mjs';
import {rosterWords} from './campaign-roster-words.mjs';
import {classes,words} from './campaign-words.mjs';
import {compareClass} from './campaign-class-comparison.mjs';
import {originSelection,originGrowth,originCopy} from './campaign-origin-picker.mjs';
import {speciesSummary,speciesImpact} from './campaign-species.mjs';

const copy={
  RU:{
    world:'Начать свой мир',choose:'Кем вы будете?',profile:'Ваш герой',review:'Ваша группа',
    count:'Сколько вас за телефоном?',more:'Источник и первый ход',chooseHelp:'Сверху — имя в мире, ниже — класс и его роль. Коснитесь карточки, чтобы узнать сильные и слабые стороны.',
    next:'Готово',check:'Проверить группу',send:'Собрать группу и открыть вступление',back:'Назад',again:'Выбрать другой класс',
    accept:'Выбрать героя',showWorld:'Замысел мира',change:'Изменить',player:'Игрок',all:'Все 12 классов',
    start:'Начинает',strong:'Сильная сторона',weak:'Ограничение',ability:'Главное',nameHelp:'Имя и пол можно изменить. Подготовка происхождения показана отдельно и меняется в листе героя.',
    portrait:'Пол, происхождение и образ',auto:'Характеристики уже подобраны. Изменить их можно в листе героя.',
    reviewHelp:'Проверьте героев. Затем Архитектор предложит место и первую ситуацию. Вы сможете изменить или отклонить предложение.',
    missing:'Впишите имя героя.',empty:'Опишите, где вы хотите играть.',custom:'Создать героев без подбора',
  },
  EN:{
    world:'Begin your world',choose:'Who will you be?',profile:'Your hero',review:'Your party',
    count:'How many are sharing this phone?',more:'Source and first turn',chooseHelp:'Each local name has a class and role below it. Tap a card to see strengths and limits.',
    next:'Done',check:'Review party',send:'Form party and open the introduction',back:'Back',again:'Choose another class',
    accept:'Choose hero',showWorld:'World idea',change:'Edit',player:'Player',all:'All 12 classes',
    start:'Starts',strong:'Strength',weak:'Limit',ability:'Key ability',nameHelp:'You can change the name and gender. Origin training is shown separately and can be changed on your sheet.',
    portrait:'Gender, origin and concept',auto:'Ability scores are picked for you. You can change them on your sheet.',
    reviewHelp:'Check your heroes. The Architect will suggest a place and an opening situation. You can edit or decline the proposal.',
    missing:'Enter a hero name.',empty:'Describe where you want to play.',custom:'Choose heroes without suggestions',
  },
};
function press(add,parent,label,action,style='') {
  const b=add(parent,'button',label,style); b.type='button';b.onclick=action;return b;
}
function pick(control,value) {
  control.value=value;
  control.dispatchEvent(new Event('change',{bubbles:true}));
}
function resetPage(sheet) {
  const active=sheet.ownerDocument.activeElement;
  if(active && sheet.contains(active))active.blur();
  sheet.scrollTop=0;
  const heading=sheet.querySelector('.setup-title');
  if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true});}
}
export function classBrief(parent,add,basis,locale) {
  const t=copy[locale],d=compareClass(basis,locale);
  const box=add(parent,'dl','','class-brief');
  for(const [term,detail] of [[t.strong,d.strong],[t.weak,d.weak],[t.ability,d.attribute]]){
    add(box,'dt',term);add(box,'dd',detail);
  }
}
function countPicker(select,add,t) {
  const label=select.parentElement;
  const row=add(label.parentElement,'div','','party-count');
  label.before(row);label.hidden=true;
  add(row,'strong',t.count);
  const buttons=add(row,'div','','seat-buttons');
  buttons.setAttribute('role','group');buttons.setAttribute('aria-label',t.count);
  for(const opt of select.options){
    const b=press(add,buttons,opt.textContent,()=>{if(opt.value!==select.value)pick(select,opt.value);});
    b.setAttribute('aria-pressed',String(opt.value===select.value));
  }
}
function classPage(parent,add,locale,roles,terms,onPick) {
  const t=copy[locale],book=words[locale];
  const section=add(parent,'section','','class-catalogue');
  const intro=add(section,'p',t.chooseHelp,'class-instructions');
  const grid=add(section,'div','','class-grid');
  grid.setAttribute('aria-label',t.all);grid.setAttribute('role','group');
  for(const basis of classes){
    const detail=compareClass(basis,locale), title=book['class'+basis];
    const role=roles.find(item=>item.basis===basis);
    const name=role?.title ?? terms?.names?.['class'+basis];
    const tile=press(add,grid,'',()=>onPick(basis),'class-pick');
    tile.setAttribute('data-class-choice',basis);
    add(tile,'strong',name||title,'class-world-name');
    const canonical=add(tile,'span',name && name!==title?title:'','class-canonical');
    if(detail.aliases.length)add(canonical,'span',(name && name!==title?' · ':'')+detail.aliases.join(' · '),'class-alias');

    add(tile,'span',detail.style,'class-specialty');
  }
  return {section,intro};
}

// Navigation edits the same form controls and dispatches no campaign commands.
// The group recap alone contains the real submit button.
export function setupPages({sheet,form,ctx,kit,values,runtime,seats,exploreButton,manual,submitButton,roles,terms}) {
  const rail=ctx.actions;
  if(!rail || !form.ownerDocument)return;
  const {add}=kit,locale=ctx.state.locale,t=copy[locale],book=words[locale];
  const input=name=>form.elements.namedItem(name);
  const title=sheet.querySelector('.setup-title');
  const premise=input('premise'),world=form.querySelector('.setup-world');
  const choices=form.querySelector('.roster-choices');
  const heroes=Array.from(form.querySelectorAll('.roster-hero'));
  const index=()=>Math.max(0,seats.indexOf(runtime.player));
  const status=form.querySelector('.roster-status');
  countPicker(input('count'),add,t);
  const extras=add(world,'details','','setup-more');
  add(extras,'summary',t.more);
  extras.append(input('sourceKind').parentElement,world.querySelector('.source-help'),input('starter').parentElement);
  if(!runtime.busy && !runtime.clarify) {
    if(manual){manual.hidden=true;extras.append(manual);}
    if(status && runtime.failed)world.prepend(status);
  }
  const summary=add(form,'section','','party-recap');
  // Pending tools must not displace an editor's active field on a late reply.
  const pending=form.querySelector('.preview-tools');
  if(pending)form.append(pending);
  const previous=()=>runtime.page==='profile'?go('classes',index()):index()?go('profile',index()-1):go('world');
  const accept=(basis)=>{
    if(!(values.rosterModelReady || values.rosterManual) || runtime.busy || runtime.failed || runtime.clarify)return go('world');
    if(!runtime.worldAccepted)return go('introduction');
    pick(input(seats[index()]+'basis'),basis);
    go('profile',index());
  };
  const cards=classPage(form,add,locale,roles,terms,accept);
  const introduction=worldIntroduction(form,{add,terms,locale,values,resumed:runtime.resumed,seat:index()+1,seats:seats.length});
  const library=add(form,'section','','setup-library');
  showVocabulary(library,{terms,state:ctx.state,add,draw:ctx.draw});
  (choices??cards.section).before(introduction,library);
  const returnWorld=press(add,library,locale==='RU'?'Снова к миру':'Return to the world',()=>go('introduction',index()),'world-return');
  returnWorld.setAttribute('data-world-return','');
  const notes=add(form,'details','','group-notes');
  add(notes,'summary',t.showWorld);
  for(const note of form.querySelectorAll('.world-setting,.roster-sources'))notes.append(note);
  if(status && !runtime.busy && !runtime.failed && !runtime.clarify)notes.append(status);
  for (const b of notes.querySelectorAll('button'))b.onclick=()=>go('world');
  if(submitButton)submitButton.setAttribute('form',form.id='setup-party');
  for(const [i,hero] of heroes.entries()){
    const seat=seats[i],name=input(seat+'character');
    name.addEventListener('input',()=>name.setCustomValidity(''));
    input(seat+'basis').parentElement.hidden=true;
    const portrait=add(hero,'details','','hero-portrait');
    add(portrait,'summary',hero.querySelector('[data-origin-panel]')?(locale==='RU'?'Пол и свой образ':'Gender and your concept'):t.portrait);
    add(portrait,'p',t.nameHelp);
    for(const control of ['gender','originChoice','heritage','skin']){
      const field=input(seat+control);
      if(field && !field.closest('[data-origin-panel]'))portrait.append(field.closest('.heritage-own')??field.parentElement);
    }
    const select=press(add,hero,t.again,()=>go('classes',i),'other-class');
    hero.querySelector('.roster-class-card').after(select);
    hero.querySelector('legend').hidden=true;
    const heading=hero.querySelector('.roster-role-class');
    name.parentElement.before(heading);
    const worldTitle=hero.querySelector('.roster-role-title'),hook=hero.querySelector('[data-class-preview]');
    heading.before(worldTitle);
    name.parentElement.after(hook,hero.querySelector('.roster-class-card'));
    const origins=hero.querySelector('[data-origin-panel]');
    if(origins)disclose(origins,'origin-disclosure',()=>{
      const selected=classes.includes(values[seat+'basis'])?originSelection(values,seat,terms?.setting,values[seat+'basis'],false):null;
      return (locale==='RU'?'Происхождение: ':'Origin: ')+(selected?selected.people+' · '+originGrowth(selected,values[seat+'basis'],locale):values[seat+'heritage']||originCopy(locale).none);
    });
    const species=hero.querySelector('.species-picker');
    if(species)disclose(species,'species-disclosure',()=>{
      const identity={species:values[seat+'species'],elvenLineage:values[seat+'elvenLineage']};
      return (speciesSummary(identity,terms,locale)||(locale==='RU'?'Вид героя':'Hero species'))+' · '+speciesImpact(identity,locale);
    });
    const row=add(hero,'div','','choose-effects');
    hero.append(portrait);
    select.before(row);
    add(row,'small',t.auto);
  }
  function disclose(panel,style,label){
    const details=add(panel.parentElement,'details','',style);panel.before(details);
    const summary=add(details,'summary','');
    const update=()=>summary.textContent=label()+' · '+t.change;
    details.append(panel);update();
    panel.addEventListener('click',update);panel.addEventListener('change',update);details.addEventListener('refresh',update);
  }
  function valid(i) {
    if(!classes.includes(values[seats[i]+'basis'])){go('classes',i);return false;}
    const name=input(seats[i]+'character');
    if(name.value.trim())return true;
    if(runtime.page!=='profile'||index()!==i)go('profile',i);
    name.setCustomValidity(t.missing);name.focus();name.reportValidity();return false;
  }
  function recap(){
    summary.replaceChildren();
    add(summary,'p',t.reviewHelp);
    const description=add(summary,'details','','recap-world');
    add(description,'summary',locale==='RU'?'Описание мира':'World description');
    add(description,'p',values.premise,'recap-premise');
    if(terms?.setting)add(description,'p',terms.setting.world+' · '+terms.setting.era);
    for(const [i,seat] of seats.entries()) {
      const row=press(add,summary,'',()=>go('profile',i),'party-member');
      add(row,'small',book[seat]+(values.starter===seat?' · '+t.start:''));
      add(row,'strong',values[seat+'character']+' · '+book['class'+values[seat+'basis']]);
      const detail=compareClass(values[seat+'basis'],locale);
      add(row,'span',detail.style,'recap-role');
      if(values[seat+'skin'])add(row,'span',values[seat+'skin']);
      const species=speciesSummary({species:values[seat+'species'],elvenLineage:values[seat+'elvenLineage']},terms,locale);
      if(species)add(row,'span',species);
      add(row,'em',t.change);
      const details=add(summary,'details','','recap-origin');
      add(details,'summary',(locale==='RU'?'История и навыки · ':'Story and skills · ')+values[seat+'character']);
      const role=roles.find(role=>role.basis===values[seat+'basis']),hook=role?.hook ?? terms?.lore?.[values[seat+'basis']]?.hook;
      if(hook && !values[seat+'skinEdited'])add(details,'span',hook,'recap-world-hook');
      add(details,'span',t.strong+' · '+detail.strong);
      add(details,'span',t.weak+' · '+detail.weak);
      if(values[seat+'gender'])add(details,'span',rosterWords[locale].gender+': '+rosterWords[locale][values[seat+'gender']]);
      const origin=originSelection(values,seat,terms?.setting,values[seat+'basis'],false),originText=originCopy(locale);
      add(details,'span',rosterWords[locale].heritage+': '+(values[seat+'heritage'] || originText.none));
      if(origin){
        add(details,'span',origin.life);
        add(details,'span',originText.training+': '+book[origin.background]);
        add(details,'span',originText.skills+': '+origin.skills.map(skill=>book[skill]).join(' · '));
        add(details,'span',originText.proficiency);
        add(details,'span',originText.growth+': '+originGrowth(origin,values[seat+'basis'],locale));
        add(details,'span',origin.example);
      }

    }
    summary.append(description);
  }
  let pageEvents;
  function go(page,i=0,focus=true){
    const ready=(values.rosterModelReady || values.rosterManual) && !runtime.busy && !runtime.failed && !runtime.clarify;
    if(page!=='world' && !ready)page='world';
    if(['classes','profile','review'].includes(page) && !runtime.worldAccepted)page='introduction';
    pageEvents?.abort();
    pageEvents=new AbortController();
    i=Math.min(i,seats.length-1);
    if(page==='profile' && !classes.includes(values[seats[i]+'basis']))page='classes';
    runtime.page=page;runtime.player=seats[i];
    values.rosterPlayer=seats[i];values.rosterPage=page;ctx.saveCreation?.();
    if(!runtime.busy)runtime.resultReveal=false;
    const atWorld=page==='world',inWorld=page==='introduction',inClass=page==='classes',profile=page==='profile';
    form.setAttribute('data-setup',page);
    sheet.setAttribute('data-setup-page',page);
    title.textContent=atWorld?t.world:inWorld?(terms?.setting?.world||t.showWorld):inClass||profile?book[seats[i]]+' · '+(profile?t.profile:t.choose):t.review;
    introduction.hidden=!inWorld;library.hidden=atWorld||page==='review';returnWorld.hidden=inWorld;
    world.hidden=!atWorld;cards.section.hidden=!inClass;summary.hidden=page!=='review';
    if(choices)choices.hidden=!profile;
    for(const [n,hero] of heroes.entries())hero.hidden=!profile||n!==i;
    if(profile){
      const hero=heroes[i],card=hero.querySelector('.roster-class-card');
      let sample=card.querySelector('[data-hero-example]');if(sample)sample.hidden=true;
      const key=classGuide(values[seats[i]+'basis'],locale).terms.map(termKey).find(id=>terms?.appearances?.[id]);
      if(key){sample??=add(card,'p','','hero-action-example');sample.hidden=false;sample.textContent=(locale==='RU'?'Можно попробовать: ':'You could try: ')+terms.names[key]+'. '+terms.appearances[key];sample.setAttribute('data-hero-example','');}
      for(const details of hero.querySelectorAll('.origin-disclosure,.species-disclosure'))details.dispatchEvent(new Event('refresh'));
    }
    notes.hidden=atWorld||inWorld||!notes.querySelector('.world-setting,.roster-sources,.world-terms,.roster-status');
    if(rail.contains(exploreButton))world.append(exploreButton);
    exploreButton.hidden=!atWorld||runtime.busy;
    if(submitButton && rail.contains(submitButton))form.append(submitButton);
    if(submitButton)submitButton.hidden=page!=='review';
    rail.replaceChildren();rail.setAttribute('data-setup-actions',page);
    if(atWorld){
      if(!runtime.busy){
        exploreButton.textContent=runtime.failed?rosterWords[locale].retry:rosterWords[locale].explore;
        rail.append(exploreButton);
        if(values.rosterReady && !runtime.clarify && !runtime.failed && !runtime.busy){
          const resume=press(add,rail,t.showWorld,()=>go('introduction',index()),'setup-next');
          const sync=()=>{
            const changed=values.rosterPremise!==values.premise?.trim();
            resume.hidden=changed;
            if(!world.hidden){
              exploreButton.textContent=changed?rosterWords[locale].explore:rosterWords[locale].retry;
              (changed?rail:extras).append(exploreButton);
            }
          };
          sync();
          premise.addEventListener('input',sync,{signal:pageEvents.signal});
        }
      }
      runtime.positionIdea?.();
    } else if(inWorld){
      const back=press(add,rail,t.change,()=>{runtime.resumed=false;go('world',index());},'setup-back');back.setAttribute('data-world-edit','');
      const resumeLabel=seats.length>1?(locale==='RU'?'Я игрок '+(i+1):'I’m player '+(i+1)):
        (locale==='RU'?'Продолжить выбор':'Continue choosing');
      const acceptLabel=runtime.resumed?resumeLabel:t.accept;
      const next=press(add,rail,acceptLabel,()=>{runtime.resumed=false;runtime.worldAccepted=true;go('classes',index());},'setup-next');next.setAttribute('data-world-accept','');
    } else {
      const back=press(add,rail,t.back,page==='review'?()=>go('profile',seats.length-1):previous,'setup-back');
      back.setAttribute('data-setup-back','');
      if(profile){
        const more=i+1<seats.length;
        const next=press(add,rail,more?t.next+' · '+book[seats[i+1]]:t.check,()=>{
          if(!valid(i))return;
          if(more)go('classes',i+1);
          else if(seats.every((_,n)=>valid(n)))go('review');
        },'setup-next');
        next.setAttribute('data-setup-next','');
      }
      if(inClass){
        const c=values[seats[i]+'basis'];
        const wanted=!values[seats[i]+'basisEdited'] && values.suggestedClasses?.[i]===c;
        cards.intro.textContent=wanted?(locale==='RU'?'По вашему описанию подходит класс «'+book['class'+c]+'». Сравните его с остальными.':'Based on your idea, try '+book['class'+c]+'. Compare it with the others.'):t.chooseHelp;
        for(const pick of cards.section.querySelectorAll('[data-class-choice]'))pick.setAttribute('aria-pressed',String(pick.dataset.classChoice===c));
        if(classes.includes(c)){
          const current=press(add,rail,book['class'+c]+' · '+(locale==='RU'?'Подробнее':'Details'),()=>accept(c),'setup-next');
          current.setAttribute('data-setup-current','');
        }
      }
      if(page==='review' && submitButton){recap();submitButton.textContent=t.send;rail.append(submitButton);}
    }
    if(focus)resetPage(sheet);
  }
  const preview=false;
  const showWorld=runtime.failed||runtime.clarify||!choices||(!preview && (runtime.busy||(!values.rosterModelReady&&!values.rosterManual)));
  if(runtime.clarify && status)world.prepend(status);
  if(runtime.clarify){
    const own=form.querySelector('.original-choice');
    if(own)status.after(own);
  }
  const page=showWorld || runtime.restoreWorld?'world':!runtime.worldAccepted?'introduction':runtime.page==='world' && runtime.resultReveal?'introduction':runtime.page??'classes';
  runtime.restoreWorld=false;
  go(page,index(),false);
  if((!showWorld && runtime.reveal)||runtime.clarify||runtime.failed){runtime.reveal=false;resetPage(sheet);}
  return go;
}
