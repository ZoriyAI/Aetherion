import {rosterWords} from './campaign-roster-words.mjs';
import {classes,words} from './campaign-words.mjs';
import {compareClass} from './campaign-class-comparison.mjs';

const copy={
  RU:{
    world:'Начать свой мир',choose:'Выберите класс',profile:'Ваш герой',review:'Ваша группа',
    count:'Сколько вас за телефоном?',more:'Источник и первый ход',chooseHelp:'Коснитесь класса, чтобы увидеть его сильные и слабые стороны. Решение можно изменить.',
    next:'Готово',check:'Проверить группу',send:'Создать мир',back:'Назад',again:'Выбрать другой класс',
    accept:'Выбрать героя',showWorld:'Замысел мира',change:'Изменить',player:'Игрок',all:'Все 12 классов',
    start:'Начинает',strong:'Сильная сторона',weak:'Ограничение',ability:'Главное',nameHelp:'Имя можно заменить. Происхождение и пол влияют на рассказ, но не на бонусы.',
    portrait:'Пол, происхождение и образ',auto:'Характеристики уже подобраны. Изменить их можно в листе героя.',
    reviewHelp:'Проверьте героев. Затем Архитектор предложит место и первую ситуацию. Вы сможете изменить или отклонить предложение.',
    missing:'Впишите имя героя.',empty:'Опишите, где вы хотите играть.',custom:'Создать героев без подбора',
  },
  EN:{
    world:'Begin your world',choose:'Choose a class',profile:'Your hero',review:'Your party',
    count:'How many are sharing this phone?',more:'Source and first turn',chooseHelp:'Tap a class to see its strengths and limits. You can change your mind.',
    next:'Done',check:'Review party',send:'Create world',back:'Back',again:'Choose another class',
    accept:'Choose hero',showWorld:'World idea',change:'Edit',player:'Player',all:'All 12 classes',
    start:'Starts',strong:'Strength',weak:'Limit',ability:'Key ability',nameHelp:'You can change the name. Origin and gender affect narration, not bonuses.',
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
    add(tile,'strong',title);
    if(detail.aliases.length)add(tile,'span',detail.aliases.join(' · '),'class-alias');
    if(name && name!==title)add(tile,'span',(locale==='RU'?'В мире · ':'In world · ')+name,'class-world-name');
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
    if(manual){manual.textContent=t.custom;extras.append(manual);}
    if(status && runtime.failed)world.prepend(status);
  }
  const summary=add(form,'section','','party-recap');
  // Pending tools must not displace an editor's active field on a late reply.
  const pending=form.querySelector('.preview-tools');
  if(pending)form.append(pending);
  const previous=()=>runtime.page==='profile'?go('classes',index()):index()?go('profile',index()-1):go('world');
  const accept=(basis)=>{
    pick(input(seats[index()]+'basis'),basis);
    go('profile',index());
  };
  const cards=classPage(form,add,locale,roles,terms,accept);
  const notes=add(form,'details','','group-notes');
  add(notes,'summary',t.showWorld);
  for(const note of form.querySelectorAll('.world-setting,.roster-sources,.world-terms'))notes.append(note);
  if(status && !runtime.busy && !runtime.failed && !runtime.clarify)notes.append(status);
  for (const b of notes.querySelectorAll('button'))b.onclick=()=>go('world');
  if(submitButton)submitButton.setAttribute('form',form.id='setup-party');
  for(const [i,hero] of heroes.entries()){
    const seat=seats[i],name=input(seat+'character');
    name.addEventListener('input',()=>name.setCustomValidity(''));
    input(seat+'basis').parentElement.hidden=true;
    const portrait=add(hero,'details','','hero-portrait');
    add(portrait,'summary',t.portrait);
    add(portrait,'p',t.nameHelp);
    for(const control of ['gender','originChoice','heritage','skin']){
      const field=input(seat+control);
      if(field)portrait.append(field.closest('.heritage-own')??field.parentElement);
    }
    const select=press(add,hero,t.again,()=>go('classes',i),'other-class');
    hero.querySelector('.roster-class-card').after(select);
    hero.querySelector('legend').hidden=true;
    const heading=hero.querySelector('.roster-role-class');
    name.parentElement.before(heading);
    const row=add(hero,'div','','choose-effects');
    name.parentElement.after(portrait);
    select.before(row);
    add(row,'small',t.auto);
  }
  function valid(i) {
    const name=input(seats[i]+'character');
    if(name.value.trim())return true;
    if(runtime.page!=='profile'||index()!==i)go('profile',i);
    name.setCustomValidity(t.missing);name.focus();name.reportValidity();return false;
  }
  function recap(){
    summary.replaceChildren();
    add(summary,'p',t.reviewHelp);
    for(const [i,seat] of seats.entries()) {
      const row=press(add,summary,'',()=>go('profile',i),'party-member');
      add(row,'small',book[seat]+(values.starter===seat?' · '+t.start:''));
      add(row,'strong',values[seat+'character']+' · '+book['class'+values[seat+'basis']]);
      if(values[seat+'skin'])add(row,'span',values[seat+'skin']);
      add(row,'em',t.change);
    }
  }
  let pageEvents;
  function go(page,i=0,focus=true){
    pageEvents?.abort();
    pageEvents=new AbortController();
    i=Math.min(i,seats.length-1);
    runtime.page=page;runtime.player=seats[i];
    if(!runtime.busy)runtime.resultReveal=false;
    const atWorld=page==='world',inClass=page==='classes',profile=page==='profile';
    form.setAttribute('data-setup',page);
    sheet.setAttribute('data-setup-page',page);
    title.textContent=atWorld?t.world:inClass||profile?book[seats[i]]+' · '+(profile?t.profile:t.choose):t.review;
    world.hidden=!atWorld;cards.section.hidden=!inClass;summary.hidden=page!=='review';
    if(choices)choices.hidden=!profile;
    for(const [n,hero] of heroes.entries())hero.hidden=!profile||n!==i;
    notes.hidden=atWorld||!notes.querySelector('.world-setting,.roster-sources,.world-terms,.roster-status');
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
          const resume=press(add,rail,t.all,()=>go('classes',index()),'setup-next');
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
        const current=press(add,rail,book['class'+c]+' · '+(locale==='RU'?'Подробнее':'Details'),()=>accept(c),'setup-next');
        for(const pick of cards.section.querySelectorAll('[data-class-choice]'))pick.setAttribute('aria-pressed',String(pick.dataset.classChoice===c));
        current.setAttribute('data-setup-current','');
      }
      if(page==='review' && submitButton){recap();submitButton.textContent=t.send;rail.append(submitButton);}
    }
    if(focus)resetPage(sheet);
  }
  const preview=runtime.busy && runtime.minimized;
  const showWorld=runtime.failed||runtime.clarify||!choices||(!preview && (runtime.busy||(!values.rosterModelReady&&!values.rosterManual)));
  if(runtime.clarify && status)world.prepend(status);
  if(runtime.clarify){
    const own=form.querySelector('.original-choice');
    if(own)status.after(own);
  }
  const page=showWorld?'world':runtime.page==='world' && (preview||runtime.resultReveal)?'classes':runtime.page??'classes';
  go(page,index(),false);
  if((!showWorld && runtime.reveal)||runtime.clarify||runtime.failed){runtime.reveal=false;resetPage(sheet);}
  return go;
}
