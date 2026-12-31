import {sourceLink,validRosterSource} from './campaign-roster-sources.mjs';
import {rageHelp} from './campaign-rage.mjs';
import {words as campaignWords} from './campaign-words.mjs';
import {ideaTools} from './campaign-world-idea.mjs';
import {creatingWorld,readPreview} from './campaign-creation.mjs';
import {setupPages,classBrief} from './campaign-roster-navigation.mjs';
import {classes,words} from './campaign-words.mjs';
import {heroGuide} from './hero-guide.mjs';
import {classGuide} from './campaign-class-guide.mjs';
import {vocabulary} from './campaign-world-terms.mjs';
import {rosterWords} from './campaign-roster-words.mjs';
import {validWorldSetting} from './campaign-validation.mjs';
import {originPicker,originSelection} from './campaign-origin-picker.mjs';
import {buildSpeciesPicker} from './campaign-species.mjs';

const requests = new WeakMap();
const cleanText = value => String(value ?? '').replace(/[\p{Cc}]/gu,' ').trim();
export function roleChoices(premise, locale, generated = []) {
  const seen = new Set();
  return generated.filter(role => {
    if (!role || !classes.includes(role.basis) || !['title','path','hook'].every(key => typeof role[key] === 'string' && role[key].trim())) return false;
    const key = role.basis;
    if (seen.has(key)) return false;
    seen.add(key); return true;
  }).map(role => ({basis:role.basis,title:role.title.trim(),path:role.path.trim(),hook:role.hook.trim()}));
}
export {sourceLink};
const seatsFor = count => Array.from({length:Number(count)},(_,i) => 'p' + (i+1));
function suggestedName(values,seat) {
  const index=Number(seat.slice(1))-1;
  const gender=values[seat+'gender'] || (index%2?'FEMALE':'MALE');
  const suggestion=values.rosterNames?.[gender]?.[index];
  if(typeof suggestion==='string' && /^[\p{L}][\p{L} ’'-]{0,27}$/u.test(suggestion))return suggestion;
  return '';
}
const skinFor = role => (role.title + ' · ' + role.path).slice(0,80);
function applyRole(values,seat,role) {
  values[seat+'basis']=role.basis;
  if(!values[seat+'skinEdited'])values[seat+'skin']=skinFor(role);
  values[seat+'automatic']={basis:role.basis,skin:skinFor(role)};
}
function clearPreview(values,seats,retainedTerms) {
  for (const seat of seats) {
    const previous=values[seat+'automatic'];
    if(!retainedTerms) {
      values[seat+'originId']='';
      if(['automatic','choice'].includes(values[seat+'originMode']))values[seat+'originMode']=undefined;
      if(values[seat+'fromSetting']) {
        values[seat+'heritage']='';values[seat+'fromSetting']=false;
      }
    }
    if (previous && !values[seat+'skinEdited'] && values[seat+'skin']===previous.skin) values[seat+'skin']='';
    if (!values[seat+'basisEdited'] && !values[seat+'skinEdited'])values[seat+'basis']='';
    values[seat+'automatic']=undefined;
  }
  values.rosterRoles=[]; values.rosterNames=undefined; values.suggestedClasses=undefined; values.rosterSources=[]; values.worldTerms=retainedTerms;
  values.rosterModelReady=false; values.rosterSourceStatus=undefined; values.rosterResearchMode=undefined;
}
function fillHeroes(values,seats,roles,locale) {
  seats.forEach((seat,i) => {
    const name=seat+'character', auto=seat+'suggested';
    if(values[name]===undefined || (!values[seat+'nameEdited'] && values[name]===values[auto])) {
      values[auto]=suggestedName(values,seat); values[name]=values[auto];
    }
    const chosen=values[seat+'basis'];
    const fixed=values[seat+'basisEdited'] || values[seat+'skinEdited'];
    const preference=fixed ? chosen : values.suggestedClasses?.[i] ?? chosen;
    const role=roles.find(item=>item.basis===preference);
    if(role)applyRole(values,seat,role);
    else if(classes.includes(preference))values[seat+'basis']=preference;
    else if(!chosen)values[seat+'basis']='';
  });
}
function article(add,parent,title,url) {
  const safe=sourceLink(url);
  if(!safe)return;
  const link=add(parent,'a',title);
  link.href=safe;link.target='_blank';link.rel='noopener noreferrer';
}
function classCard(parent,add,basis,locale,terms,custom) {
  const text=rosterWords[locale], base=vocabulary(locale);
  if(!classes.includes(basis)){add(parent,'p',text.chooseClass);return;}
  const {identity,play,ability,terms:examples}=classGuide(basis,locale);
  classBrief(parent,add,basis,locale);
  add(parent,'p',identity,'class-identity');
  const lore=terms?.locale===locale && !custom && terms.lore?.[basis];
  if(lore) {
    const source=add(parent,'p',text.origin+' · ','class-inspiration');
    article(add,source,lore.sourceTitle,'https://'+locale.toLowerCase()+'.wikipedia.org/?curid='+lore.pageId);
  }
  const info=add(parent,'details','','class-guide'); add(info,'summary',text.details);
  add(info,'p',play);add(info,'p',ability);
  if(basis==='BARBARIAN')rageHelp(info,{add,t:key=>campaignWords[locale][key]});
  if(['BARD','CLERIC','DRUID','PALADIN','RANGER','SORCERER','WARLOCK','WIZARD'].includes(basis)) {
    add(info,'p',locale==='RU'
      ? 'Заговор можно применять снова без отдыха. Ячейка позволяет один раз сотворить заклинание, которое её требует.'
      : 'You can use a cantrip again without resting. A spell slot pays for one casting of a spell that requires it.','class-terms');
  }
  add(info,'strong',text.meanings);
  const list=add(info,'ul');
  for(const id of examples) {
    const label=terms?.locale===locale && terms.names[id];
    if(base[id])add(list,'li',label && label!==base[id]?label+' — '+base[id]:base[id]);
  }
}

/** Shared pregame/group editor. Requests are previews, never campaign commands. */
export function rosterForm(sheet,ctx,kit,editing = false) {
  const {state,client,draw,send} = ctx;
  const values = editing ? state.edits : state.creation;
  const locale = state.locale === 'EN' ? 'EN' : 'RU', text = rosterWords[locale];
  const t = key => text[key] ?? ctx.t(key);
  const {add,field,select,button} = kit;
  const runtime = requests.get(values) ?? {
    generation:0,player:values.rosterPlayer,restoreWorld:values.rosterPage==='world',
    resumed:Boolean(values.rosterReady && values.rosterPlayer && values.rosterPage!=='world')
  }; requests.set(values,runtime);
  if(runtime.ideaController){
    runtime.ideaController.abort();runtime.ideaController=null;
    if(ctx.actions)ctx.actions.inert=false;
  }
  const company = client.view?.company;
  if (editing && !values.rosterInitialized) {
    values.premise ??= company.premise; values.count = String(company.heroes.length); values.starter = company.starter;
    for (const hero of company.heroes) {
      for(const key of ['character','basis','skin','gender','heritage','species','elvenLineage'])values[hero.seat+key] ??= hero[key] ?? '';
      if(hero.originId){values[hero.seat+'originId']=hero.originId;values[hero.seat+'fromSetting']=true;}
      values[hero.seat+'originMode']=hero.originId?'choice':hero.heritage?'custom':'none';
      const portrait=company.worldTerms?.portraits?.[hero.basis],title=company.worldTerms?.names?.['class'+hero.basis];
      const generated=portrait && title && hero.skin===skinFor({title,path:portrait.path});
      values[hero.seat+'nameEdited']=true;values[hero.seat+'basisEdited']=true;values[hero.seat+'skinEdited']=!!hero.skin && !generated;
    }
    values.rosterInitialized = true;
    values.rosterBaseline = {...values};
  }
  const currentTerms=()=>{
    if(values.rosterPremise===cleanText(values.premise) && values.worldTerms)return values.worldTerms;
    return editing && values.premise===company.premise ? company.worldTerms : undefined;
  };
  if (values.rosterLocale && values.rosterLocale !== locale) {
    runtime.generation++;runtime.controller?.abort();runtime.busy=false;runtime.failed=false;runtime.failureCode=null;runtime.clarify=null;
    clearPreview(values,seatsFor(4),currentTerms());values.rosterLocale=locale;
  }
  values.count ??= '1'; values.starter ??= 'p1';
  const seats = editing ? company.heroes.map(hero => hero.seat) : seatsFor(values.count);
  const render=runtime.render=(runtime.render ?? 0)+1;
  const form = add(sheet,'form','','campaign-roster');runtime.form=form;
  runtime.exploreButton=null;runtime.positionIdea=null;runtime.retryIdea=null;
  if(!editing){
    form.addEventListener('input',()=>ctx.saveCreation?.());
    form.addEventListener('change',()=>ctx.saveCreation?.());
  }
  const world = editing ? form : add(form,'section','','setup-world');
  const premise = field(world,'premise','premise',{type:'textarea',maxLength:1000});
  if(!editing && ctx.actions && form.ownerDocument)ideaTools(world,{add,premise,form,values,state,locale,runtime,client,explore,draw,actions:ctx.actions});
  const origin=select(world,'sourceKind','sourceKind',Object.entries(text.media),true);
  add(world,'p',text.sourceHelp,'source-help');
  origin.addEventListener('change',()=>{
    if(!editing)ctx.clearCreation?.();
    runtime.originalIdea=null;
    runtime.worldAccepted=false;runtime.generation++;runtime.controller?.abort();runtime.busy=false;runtime.clarify=null;runtime.failed=false;runtime.failureCode=null;
    clearPreview(values,seatsFor(4));values.rosterReady=false;values.rosterManual=false;
    values.rosterPremise=undefined;runtime.reveal=false;runtime.player=null;runtime.page='world';draw();
  });
  if (!editing) {
    const count = select(world,'count','count',[1,2,3,4].map(n => [String(n),String(n)]));
    count.addEventListener('change',() => {
      if (!seatsFor(values.count).includes(values.starter)) values.starter='p1';
      draw();
    });
    select(world,'starter','starter',seats.map(seat => [seat,ctx.t(seat)]));
  } else add(form,'p',text.editHelp);
  const redraw = () => {
    if ((editing ? state.edits : state.creation) !== values) return;
    const active=ctx.document.activeElement;
    const preserve=active && ['INPUT','TEXTAREA'].includes(active.tagName) && runtime.form?.contains?.(active);
    const selection=preserve ? [active.selectionStart,active.selectionEnd] : null;
    const top=preserve ? active.getBoundingClientRect?.().top : null;
    draw();
    if (preserve) {
      const replacement=ctx.document.querySelector?.('[name="'+active.name+'"]');
      replacement?.focus({preventScroll:true});
      if (selection?.[0] != null) replacement?.setSelectionRange?.(...selection);
      const scroller=runtime.form.closest?.('.scrolling');
      if(scroller && top != null && replacement)scroller.scrollTop+=replacement.getBoundingClientRect().top-top;
    }
  };
  const dismissKeyboard = () => {
    const active=ctx.document.activeElement;
    if (active && ['INPUT','TEXTAREA'].includes(active.tagName) && form.contains?.(active)) active.blur();
  };
  const requestReveal = () => { runtime.reveal=true; };

  function cancel() { runtime.creationId=null; runtime.generation++; runtime.controller?.abort(); runtime.busy=false; redraw(); }
  async function explore(original=false) {
    if(runtime.ideaController)return;
    original=original===true || !!runtime.originalIdea && runtime.originalIdea.premise===values.premise && runtime.originalIdea.sourceKind===values.sourceKind;
    if (!values.premise?.trim()) { premise.setCustomValidity(text.required); premise.reportValidity(); return; }
    premise.setCustomValidity('');
    runtime.controller?.abort(); const generation = ++runtime.generation;
    const selectedPremise = cleanText(values.premise), selectedLocale = locale;
    // Only retry the same failed draft. A matching premise is never a world identity.
    const creationId=runtime.failed && runtime.creationId || globalThis.crypto.randomUUID?.();
    runtime.creationId=creationId;
    const controller = new AbortController(); runtime.controller=controller; runtime.busy=true; runtime.failed=false;runtime.failureCode=null;runtime.clarify=null;
    const firstChoice=!editing && (!values.rosterReady || runtime.page==='world');
    if(!editing){runtime.worldAccepted=false;runtime.player=null;runtime.page='classes';}
    clearPreview(values,seatsFor(4),original===true?undefined:currentTerms());
    if (firstChoice) {dismissKeyboard();requestReveal();}
    runtime.resultReveal=firstChoice;
    runtime.minimized=false;runtime.latest={stage:'CONCEPT'};runtime.alternatives=[];
    const editVersion=runtime.editVersion ?? 0;
    values.rosterManual=false; values.rosterModelReady=false;
    values.rosterReady=true;values.rosterPremise=selectedPremise;values.rosterLocale=locale;
    fillHeroes(values,seats,[],locale);redraw();
    // Both timers start together. Only the final wording pass may use the extra time.
    const openingTimer=setTimeout(()=>controller.abort(),225000);
    const overallTimer=setTimeout(()=>controller.abort(),345000);
    try {
      const response = await client.fetcher('/api/architect/roles',{method:'POST',headers:{'Content-Type':'application/json','X-Preview':'1','Accept':'application/x-ndjson'},
        body:JSON.stringify({premise:selectedPremise,locale:selectedLocale,creationId,...(original===true?{original:true}:values.sourceKind?{sourceKind:values.sourceKind}:{})}),signal:controller.signal});
      const result = await readPreview(response,event=>{
        if(generation===runtime.generation) {
          if(event.stage==='APPEARANCES')clearTimeout(openingTimer);
          runtime.latest=event;runtime.update?.(event);
          if(runtime.inline)runtime.inline.textContent=text.waiting+(event.count?' · '+event.count:'');
        }
      });
      if (generation !== runtime.generation || cleanText(values.premise) !== selectedPremise || state.locale !== selectedLocale
        || (editing ? state.edits : state.creation) !== values) return;
      if(result.mode==='clarify') {
        runtime.alternatives=Array.isArray(result.alternatives)?result.alternatives.slice(0,4):[];
        runtime.clarify=result.sourceStatus==='disabled'?text.sourceDisabled:result.sourceStatus==='offline'?text.verifyOffline:text.verifyTitle;
        runtime.reveal=false;return;
      }
      if(result.worldTerms && !validWorldSetting(result.worldTerms))throw new Error('INVALID_WORLD_ORIGINS');
      const roles=roleChoices(selectedPremise,locale,Array.isArray(result.roles) ? result.roles : []);
      if(result.mode!=='model' || !roles.length)throw new Error('ROLE_PREVIEW_EMPTY');
      const currentSeats=editing ? seats : seatsFor(values.count);
      values.rosterRoles=roles;values.rosterModelReady=true;values.rosterNames=result.givenNames;
      values.suggestedClasses=Array.isArray(result.suggestedClasses) && result.suggestedClasses.length<=4 && result.suggestedClasses.every(c=>classes.includes(c)) ? result.suggestedClasses : [];
      values.rosterResearchMode=result.researchMode;
      if (result.worldTerms) values.worldTerms=result.worldTerms;
      values.rosterMode=result.mode === 'model' ? 'model' : 'local';
      values.rosterSourceStatus=result.sourceStatus; values.rosterSources=Array.isArray(result.sources) ? result.sources.filter(validRosterSource) : [];
      fillHeroes(values,currentSeats,roles,locale);
      if (runtime.resultReveal && editVersion === (runtime.editVersion ?? 0)) requestReveal();
    } catch (error) {
      if (generation === runtime.generation) {runtime.failed=true;runtime.failureCode=error.message;values.rosterSourceStatus='offline';}
    } finally {
      clearTimeout(openingTimer);clearTimeout(overallTimer);
      if (generation === runtime.generation) { runtime.busy=false; redraw(); }
    }
  }
  const exploreButton = button(form,values.rosterReady ? 'retry' : 'explore',explore);
  exploreButton.disabled=runtime.busy;
  runtime.exploreButton=exploreButton;
  let waitingStatus, submitButton;
  runtime.update=null;runtime.inline=null;
  const pending=runtime.busy && runtime.minimized && !editing && ctx.actions ? add(form,'section','','preview-tools') : form;
  if(runtime.busy && runtime.minimized) button(pending,'showProgress',()=>{runtime.minimized=false;redraw();});
  if (runtime.busy) { waitingStatus=add(pending,'p',text.waiting,'roster-status');waitingStatus.setAttribute('role','status'); button(pending,'cancel',cancel);runtime.inline=waitingStatus; }
  const manual=button(world,'manual',() => {
    if(!editing && ctx.actions && !values.premise?.trim()){premise.setCustomValidity(text.required);premise.reportValidity();return;}
    runtime.page='classes';runtime.player=null;runtime.worldAccepted=true;
    const firstChoice=!editing && !values.rosterReady;
    if(values.rosterPremise!==cleanText(values.premise))clearPreview(values,seatsFor(4),currentTerms());
    if(firstChoice){dismissKeyboard();requestReveal();}
    runtime.generation++;runtime.controller?.abort();runtime.busy=false;
    runtime.failed=false;runtime.clarify=null;values.rosterLocale=locale;
    values.rosterReady=true; values.rosterManual=true; values.rosterPremise=cleanText(values.premise);
    values.rosterRoles ??= []; fillHeroes(values,seats,[],locale); redraw();
  });
  const previousInput = premise.oninput;
  premise.oninput = () => {
    const changed=values.rosterPremise && values.rosterPremise!==cleanText(premise.value);
    if(!editing && changed)ctx.clearCreation?.();
    previousInput();runtime.creationId=null;premise.setCustomValidity('');runtime.worldAccepted=false;
    const previousPremise=values.rosterPremise ?? (editing?company.premise:undefined);
    if(previousPremise && previousPremise!==cleanText(values.premise))clearPreview(values,seatsFor(4));
    if(runtime.busy) {
      runtime.generation++;runtime.controller?.abort();runtime.busy=false;
      exploreButton.disabled=false;
      if(waitingStatus)waitingStatus.textContent=text.stale;
      if(!editing && ctx.actions && runtime.minimized) {
        runtime.page='world';runtime.minimized=false;runtime.resultReveal=false;
        runtime.reveal=false;runtime.inline=null;values.rosterReady=false;
        clearPreview(values,seatsFor(4));values.rosterPremise=undefined;
        redraw();return;
      }
    }
    if(submitButton)submitButton.disabled=submitBlocked();
  };
  const navigate=(roles,terms)=>!editing && setupPages({sheet,form,ctx,kit,values,runtime,seats,exploreButton,manual,submitButton,roles,terms});
  if(runtime.clarify) {
    add(form,'p',runtime.clarify,'roster-status').setAttribute('role','status');
    form.onsubmit=e=>e.preventDefault();
    for (const item of runtime.alternatives??[]) {
      if(!item || !Object.hasOwn(text.media,item.kind) || !item.kind || typeof item.title!=='string' || item.title.length>85)continue;
      const choose=add(form,'button',text.media[item.kind]+' · '+item.title);
      choose.type='button';
      choose.onclick=()=>{
        values.sourceKind=item.kind;
        const title='«'+item.title+'»';
        const updated=/[«“"]([^»"”]{2,85})[»"”]/u.test(values.premise)
          ?values.premise.replace(/[«“"]([^»"”]{2,85})[»"”]/u,()=>title)
          :title+'. '+values.premise;
        if(updated.length<=1000)values.premise=updated;
        explore();
      };
    }
    const own=button(form,'original',()=>{values.sourceKind='ORIGINAL';runtime.originalIdea=null;return explore(true);});
    if(!editing && ctx.actions && own)own.classList.add('original-choice');
    button(form,'editWorld',()=>{premise.scrollIntoView?.({block:'center'});premise.focus?.();});
    navigate([],null);
    return;
  }
  if (runtime.failed) add(form,'p',runtime.failureCode==='INVALID_WORLD_ORIGINS'
    ?locale==='RU'?'Архитектору не удалось связать народы с миром. Ваш текст сохранён. Повторите подбор.'
      :'The Architect could not match the peoples to this world. Your text is safe. Try again.'
    :text.failed,'roster-status').setAttribute('role','status');
  const ready = editing || values.rosterReady;
  if (!ready) {navigate([],null);return;}
  if (values.rosterPremise && values.rosterPremise !== cleanText(values.premise)) add(form,'p',text.stale);
  if (values.rosterModelReady && !values.rosterManual) {
    const status=values.rosterSourceStatus;
    const copy=values.rosterResearchMode==='UNCERTAIN' ? text.uncertain :
      values.rosterResearchMode==='ORIGINAL' && status==='online' ? text.analogues : text[status] ?? text.offline;
    add(form,'p',copy,'roster-status');
    if(values.rosterSources?.length){
      const refs=add(form,'details','','roster-sources');add(refs,'summary',text.sources+' · '+values.rosterSources.length);
      for(const source of values.rosterSources)article(add,refs,String(source.title),source.url);
    }
  }
  if(!runtime.busy)add(form,'p',text.boundary,'roster-boundary');
  const restored=editing && values.premise===company.premise && company.worldTerms?.locale===locale ? company.worldTerms : null;
  const savedRoles=Object.entries(restored?.portraits??{}).map(([basis,portrait])=>({
    basis,title:restored.names['class'+basis],...portrait,
  }));
  const roles = values.rosterRoles?.length ? values.rosterRoles : !values.rosterReady ? savedRoles : [];
  const choices=add(form,'section','','roster-choices');
  choices.setAttribute('aria-label',text.role);
  if (runtime.reveal) {
    const reveal=()=>{
      if(!runtime.reveal || runtime.render !== render || (editing ? state.edits : state.creation) !== values)return;
      runtime.reveal=false;
      const active=ctx.document.activeElement;
      if(active && ['INPUT','TEXTAREA','SELECT'].includes(active.tagName) && choices.contains?.(active))return;
      const bounds=choices.getBoundingClientRect?.();
      const height=ctx.document.defaultView?.visualViewport?.height ?? ctx.document.defaultView?.innerHeight;
      if(!bounds || !height || bounds.top < 0 || bounds.top > height-100)choices.scrollIntoView?.({block:'start',behavior:'instant'});
    };
    if(ctx.document.defaultView?.requestAnimationFrame)ctx.document.defaultView.requestAnimationFrame(reveal);else queueMicrotask(reveal);
  }
  fillHeroes(values,seats,roles,locale);
  const terms=values.worldTerms ?? (editing && !values.rosterReady && values.premise===company.premise ? company.worldTerms : null);
  const matching=(!values.rosterReady || values.rosterModelReady || values.rosterManual) && !runtime.busy
    && terms?.locale===locale && validWorldSetting(terms) ? terms : null;
  if(matching?.setting) {
    const setting=matching.setting, overview=add(choices,'details','','world-setting');
    add(overview,'summary',setting.world+' · '+setting.era);
    add(overview,'strong',text.setting);
    const list=add(overview,'ul');
    for(const principle of setting.principles)add(list,'li',principle);
    button(overview,'editWorld',()=>{premise.scrollIntoView?.({block:'center'});premise.focus?.();});
  }
  const characterFields=new Map();
  for (const seat of seats) {
    const group=add(choices,'fieldset','','roster-hero'); add(group,'legend',ctx.t(seat));
    const edited=()=>{runtime.editVersion=(runtime.editVersion ?? 0)+1;runtime.reveal=false;};
    const character=field(group,seat+'character','character',{maxLength:60});
    characterFields.set(seat,character);
    character.placeholder=text.namePlaceholder;
    character.addEventListener('input',()=>character.setCustomValidity(''));
    const gender=select(group,seat+'gender','gender',[['',text.genderUnspecified],['FEMALE',text.FEMALE],['MALE',text.MALE]],true);
    const peoples=matching?.setting?.peoples ?? [];
    const origin=seat+'heritage', pickKey=seat+'originChoice';
    let originControl;
    if(matching?.setting?.origins) {
      const panel=add(group,'div');panel.setAttribute('data-origin-panel','');
      const refresh=()=>{
        panel.textContent='';
        if(classes.includes(values[seat+'basis']))originPicker(panel,{kit,values,seat,setting:matching.setting,locale,edited});
        else add(panel,'p',text.chooseClass);
      };
      originControl={refresh};refresh();
    } else if(peoples.length) {
      values[pickKey]=!values[origin]?'':peoples.includes(values[origin])?values[origin]:'*';
      const pick=select(group,pickKey,'heritage',[['',text.heritageNone],...peoples.map(value=>[value,value]),['*',text.heritageCustom]],true);
      const ownBox=add(group,'div','','heritage-own');
      const own=field(ownBox,origin,'heritageCustom',{maxLength:60,required:false});
      ownBox.hidden=pick.value!=='*';
      pick.addEventListener('change',()=>{
        edited();values[seat+'originMode']=pick.value==='*'?'custom':pick.value?'choice':'none';values[seat+'originId']='';values[seat+'fromSetting']=peoples.includes(pick.value);
        values[origin]=values[seat+'fromSetting']?pick.value:'';
        own.value=values[origin]; ownBox.hidden=pick.value!=='*';
        if(!ownBox.hidden)own.focus?.();
      });
      own.addEventListener('input',()=>{edited();values[seat+'originMode']='custom';values[seat+'originId']='';values[seat+'fromSetting']=false;});
    } else {
      const own=field(group,origin,'heritage',{maxLength:60,required:false});
      own.addEventListener('input',()=>{edited();values[seat+'originMode']='custom';values[seat+'originId']='';values[seat+'fromSetting']=false;});
    }
    buildSpeciesPicker(group,{kit,values,seat,locale,terms:matching,edited,editing});
    const basis=select(group,seat+'basis','classChoice',[['',text.chooseClass],...classes.map(key=>{
      const book=words[locale]['class'+key], local=roles.find(option=>option.basis===key)?.title ?? matching?.names['class'+key];
      return [key,local && local!==book ? book+' — '+local : book];
    })]);
    const title=add(group,'h3','','roster-role-title');
    const classLabel=add(group,'p','','roster-role-class');
    const hook=add(group,'p','','roster-hook');hook.setAttribute('data-class-preview','');
    const card=add(group,'section','','roster-class-card');
    const skin=field(group,seat+'skin','skin',{type:'textarea',maxLength:80,required:false});
    const details=add(group,'details'); add(details,'summary',text.customize);
    heroGuide(details,kit,values,seat,key=>words[locale][key] ?? ctx.t(key));
    const refreshHeading=()=>{
      const key=values[seat+'basis'], role=roles.find(item=>item.basis===key);
      const saved=matching?.lore?.[key];
      const custom=!!values[seat+'skinEdited'] && !(!values.rosterReady && saved && values[seat+'skin']?.startsWith(saved.title+' · '));
      const concept=cleanText(values[seat+'skin']);
      title.textContent=concept && !editing && ctx.actions ? (locale==='RU'?'Образ в мире · ':'World role · ')+concept : concept||'';
      classLabel.textContent=classes.includes(key)?text.canonicalClass+': '+words[locale]['class'+key]:text.chooseClass;
      hook.textContent=custom?'':role?.hook ?? saved?.hook ?? '';
      card.textContent='';
      classCard(card,add,key,locale,matching,custom);
    };
    refreshHeading();
    character.addEventListener('input',()=>{edited();values[seat+'nameEdited']=true;});
    gender.addEventListener('change',()=>{
      edited();
      if(!values[seat+'nameEdited'] && values[seat+'character']===values[seat+'suggested']) {
        const name=suggestedName(values,seat);
        values[seat+'character']=name;values[seat+'suggested']=name;character.value=name;
      }
    });
    basis.addEventListener('change',()=>{
      edited();basis.setCustomValidity('');values[seat+'basisEdited']=true;
      const chosen=roles.find(item=>item.basis===basis.value);
      if(chosen)applyRole(values,seat,chosen);
      else if(!values[seat+'skinEdited'])values[seat+'skin']='';
      skin.value=values[seat+'skin'] ?? '';originControl?.refresh();refreshHeading();
    });
    skin.addEventListener('input',()=>{edited();values[seat+'skinEdited']=true;refreshHeading();});
  }
  if(matching && (editing || !ctx.actions || !form.ownerDocument)) {
    const dictionary=add(form,'details','','world-terms');add(dictionary,'summary',text.dictionary);
    const base=vocabulary(locale),list=add(dictionary,'dl');
    for(const [key,alias] of Object.entries(matching.names))if(base[key]){
      add(list,'dt',alias);add(list,'dd',base[key]);
    }
  }
  if (editing) button(form,'undo',() => { cancel(); runtime.failed=false; const baseline=values.rosterBaseline; Object.assign(values,baseline);
    values.rosterReady=false;values.rosterModelReady=false;values.rosterPremise=undefined;values.rosterRoles=[];values.worldTerms=undefined;redraw(); });
  submitButton=button(form,editing ? 'edit' : 'create',null,true);
  function submitBlocked() { return !!values.rosterPremise && values.rosterPremise !== cleanText(values.premise) || !!values.rosterReady && !values.rosterManual && (!values.rosterModelReady || runtime.busy || runtime.failed); }
  submitButton.disabled=submitBlocked();
  form.onsubmit=event => {
    event.preventDefault(); if (!editing && ctx.actions && runtime.page && runtime.page!=='review')return;
    for(const seat of seats){
      if(!cleanText(values[seat+'character'])){characterFields.get(seat).setCustomValidity(text.missingName);form.reportValidity();return;}
      if(!classes.includes(values[seat+'basis'])){form.reportValidity();return;}
    }
    if (submitBlocked() || !form.reportValidity()) return;
    const identityTerms=currentTerms();
    const heroes=seats.map(seat => ({seat,character:cleanText(values[seat+'character']),basis:values[seat+'basis'],skin:cleanText(values[seat+'skin']) || null,
      ...(values[seat+'gender']?{gender:values[seat+'gender']}:{}),
      ...(values[seat+'species']?{species:values[seat+'species'],...(values[seat+'species']==='ELF'?{elvenLineage:values[seat+'elvenLineage']}:{})}:{}),
      ...(cleanText(values[seat+'heritage'])?{heritage:cleanText(values[seat+'heritage'])}:{}),
      ...(originSelection(values,seat,identityTerms?.setting,values[seat+'basis'],false) && (!editing || cleanText(values.premise)===company.premise || values.worldTerms)
        ?{originId:values[seat+'originId']}:{} )}));
    const input={premise:cleanText(values.premise),heroes};
    if (values.worldTerms && values.rosterPremise === input.premise) input.worldTerms=values.worldTerms;
    else if (editing && company.worldTerms && input.premise !== company.premise) input.worldTerms=null;
    if (!editing) input.starter=values.starter;
    send(editing ? 'EDIT' : 'CREATE',input,editing ? undefined : values.starter);
  };
  navigate(roles,matching);
  if(runtime.busy && !runtime.minimized && ctx.document.getElementById?.('campaign-sheet')===sheet) {
    runtime.reveal=false;
    const rail=ctx.document.getElementById('campaign-actions');
    if(rail)rail.inert=true;
    const idea=values.generatedPremise===values.premise?values.premise:undefined;
    const reroll=()=>{
      runtime.creationId=null;runtime.generation++;runtime.controller?.abort();runtime.busy=false;runtime.page='world';
      runtime.resultReveal=false;runtime.reveal=false;values.rosterReady=false;
      redraw();runtime.retryIdea?.();
    };
    runtime.update=creatingWorld(sheet,add,locale,{idea,reroll,back:()=>{
      runtime.minimized=true;runtime.reveal=true;runtime.resultReveal=false;redraw();
    },cancel});
    runtime.update(runtime.latest);
  }
}
