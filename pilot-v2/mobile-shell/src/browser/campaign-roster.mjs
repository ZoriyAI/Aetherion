import {classes} from './campaign-words.mjs';
import {heroGuide} from './hero-guide.mjs';
import {bylinaRoles} from './campaign-bylina.mjs';
import {bylinaNames} from './campaign-bylina-names.mjs';
import {rosterWords} from './campaign-roster-words.mjs';

const requests = new WeakMap();
export const isBylinaWorld = premise => !/(?:без|не|no|without)\s+(?:русских?\s+)?(?:былин|богатыр|bylin|russian (?:epic|folk))/iu.test(premise) && /былин|богатыр|кощ[её]й|\bbylin|\bbogatyr|\bkos[hc]chei|\brussian (?:epic|folk)/iu.test(premise);
const cleanText = value => String(value ?? '').replace(/[\p{Cc}]/gu,' ').trim();
export function roleChoices(premise, locale, generated = []) {
  const local = isBylinaWorld(premise) ? bylinaRoles(locale) : [];
  if (!local.length && /некромант|necroman/iu.test(premise)) local.push(bylinaRoles(locale).find(role => role.title === (locale === 'EN' ? 'Necromancer' : 'Некромант')));
  const seen = new Set();
  return [...generated,...local].filter(role => {
    if (!role || !classes.includes(role.basis) || !['title','path','hook'].every(key => typeof role[key] === 'string' && role[key].trim())) return false;
    const key = [role.basis,role.title.trim().toLocaleLowerCase(),role.path.trim().toLocaleLowerCase()].join('|');
    if (seen.has(key)) return false;
    seen.add(key); return true;
  }).map(role => ({basis:role.basis,title:role.title.trim(),path:role.path.trim(),hook:role.hook.trim()}));
}
export function sourceLink(value) {
  try {
    if (typeof value !== 'string' || !/^https:\/\/(?:ru|en)\.wikipedia\.org\//.test(value)) return null;
    const url = new URL(value);
    return url.protocol === 'https:' && /^(?:ru|en)\.wikipedia\.org$/.test(url.hostname)
      && !url.username && !url.password && !url.port && ['/', '/w/index.php'].includes(url.pathname)
      && /^\d+$/.test(url.searchParams.get('curid') ?? '') && [...url.searchParams.keys()].every(key => key === 'curid') ? url.href : null;
  } catch { return null; }
}
const seatsFor = count => Array.from({length:Number(count)},(_,i) => 'p' + (i+1));
const defaultName = (seat,locale) => (locale === 'EN' ? ['Ari','Mira','Rowan','Tessa'] : ['Иван','Марья','Данила','Алёна'])[Number(seat.slice(1))-1];
const skinFor = role => (role.title + ' · ' + role.path).slice(0,80);
function applyRole(values,seat,role,preserveCustom = false) {
  values[seat+'basis'] = role.basis;
  if (!preserveCustom || !values[seat+'skinEdited']) values[seat+'skin'] = skinFor(role);
  values[seat+'automatic']={basis:role.basis,skin:skinFor(role),premise:values.rosterPremise};
}
function resetWorldDefaults(values,seats,nextPremise) {
  if (!values.rosterPremise || values.rosterPremise === nextPremise) return;
  for (const seat of seats) {
    const previous=values[seat+'automatic'];
    if (previous) {
      if (!values[seat+'basisEdited'] && values[seat+'basis'] === previous.basis) values[seat+'basis']='';
      if (!values[seat+'skinEdited'] && values[seat+'skin'] === previous.skin) values[seat+'skin']='';
    }
    values[seat+'role']='';values[seat+'autofill']=!values[seat+'basis'];
  }
}

function fillHeroes(values,seats,roles,locale) {
  const defaults=values.rosterModelReady ? roles.slice(0,values.rosterGeneratedCount) : roles;
  const preferred=defaults.filter((role,index)=>defaults.findIndex(other=>other.basis===role.basis)===index);
  seats.forEach((seat,i) => {
    values[seat+'character'] ??= defaultName(seat,locale);
    if (!values[seat+'basis']) {
      const role = preferred[i % preferred.length];
      if (role) { values[seat+'autofill']=true; values[seat+'role'] = String(roles.indexOf(role)); applyRole(values,seat,role,true); }
      else { values[seat+'basis']='FIGHTER'; values[seat+'skin'] ??= ''; values[seat+'autofill']=true; }
    }
  });
}

/** Shared pregame/group editor. Requests are previews, never campaign commands. */
export function rosterForm(sheet,ctx,kit,editing = false) {
  const {state,client,draw,send} = ctx;
  const values = editing ? state.edits : state.creation;
  const locale = state.locale === 'EN' ? 'EN' : 'RU', text = rosterWords[locale];
  const t = key => text[key] ?? ctx.t(key);
  const {add,field,select,button} = kit;
  const runtime = requests.get(values) ?? {generation:0}; requests.set(values,runtime);
  const company = client.view?.company;
  if (editing && !values.rosterInitialized) {
    values.premise ??= company.premise; values.count = String(company.heroes.length); values.starter = company.starter;
    for (const hero of company.heroes) for (const key of ['character','basis','skin']) values[hero.seat+key] ??= hero[key] ?? '';
    values.rosterInitialized = true;
    values.rosterBaseline = {...values};
  }
  if (values.rosterLocale && values.rosterLocale !== locale) {
    const previousLocal=bylinaRoles(values.rosterLocale), currentLocal=bylinaRoles(locale);
    const oldRoles=values.rosterRoles ?? [];
    values.rosterRoles=oldRoles.map(role => {
      const index=previousLocal.findIndex(local => local.basis===role.basis && local.title===role.title && local.path===role.path);
      return index < 0 ? role : currentLocal[index];
    });
    for (const seat of editing ? company.heroes.map(hero=>hero.seat) : seatsFor(values.count ?? '1')) {
      const index=values[seat+'role'] === '' ? -1 : Number(values[seat+'role']);
      if (oldRoles[index] && values[seat+'skin'] === skinFor(oldRoles[index])) values[seat+'skin']=skinFor(values.rosterRoles[index]);
    }
    if (isBylinaWorld(values.rosterPremise ?? '')) values.worldTerms={locale,names:bylinaNames(locale)};
    values.rosterLocale=locale;
  }
  values.count ??= '1'; values.starter ??= 'p1';
  const seats = editing ? company.heroes.map(hero => hero.seat) : seatsFor(values.count);
  const render=runtime.render=(runtime.render ?? 0)+1;
  const form = add(sheet,'form','','campaign-roster');runtime.form=form;
  const premise = field(form,'premise','premise',{type:'textarea',maxLength:1000});
  if (!editing) {
    const count = select(form,'count','count',[1,2,3,4].map(n => [String(n),String(n)]));
    count.addEventListener('change',() => {
      if (!seatsFor(values.count).includes(values.starter)) values.starter='p1';
      draw();
    });
    select(form,'starter','starter',seats.map(seat => [seat,ctx.t(seat)]));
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

  function cancel() { runtime.generation++; runtime.controller?.abort(); runtime.busy=false; redraw(); }
  async function explore() {
    if (!values.premise?.trim()) { premise.setCustomValidity(text.required); premise.reportValidity(); return; }
    premise.setCustomValidity('');
    runtime.controller?.abort(); const generation = ++runtime.generation;
    const selectedPremise = cleanText(values.premise), selectedLocale = locale;
    const controller = new AbortController(); runtime.controller=controller; runtime.busy=true; runtime.failed=false;
    const firstChoice=!editing && !values.rosterReady;
    resetWorldDefaults(values,seats,selectedPremise);
    if (firstChoice) {dismissKeyboard();requestReveal();}
    runtime.resultReveal=firstChoice && !roleChoices(selectedPremise,locale).length;
    const editVersion=runtime.editVersion ?? 0;
    values.rosterManual=false; values.rosterModelReady=false;
    runtime.chosen = Object.fromEntries(seats.map(seat=>[seat,values[seat+'role'] !== '' ? values.rosterRoles?.[Number(values[seat+'role'])] : null]));
    values.rosterReady=true; values.rosterPremise=selectedPremise; values.rosterLocale=locale;
    values.rosterRoles=roleChoices(selectedPremise,locale);
    for (const seat of seats) { const chosen=runtime.chosen[seat]; values[seat+'role']=chosen ? String(values.rosterRoles.findIndex(role=>role.basis===chosen.basis && role.title===chosen.title && role.path===chosen.path)) : ''; }
    values.rosterMode='local'; values.rosterSourceStatus='disabled'; values.rosterSources=[];
    values.worldTerms = isBylinaWorld(selectedPremise) ? {locale,names:bylinaNames(locale)} : undefined;
    fillHeroes(values,seats,values.rosterRoles,locale); redraw();
    const timer = setTimeout(() => { controller.abort(); },90000);
    try {
      const response = await client.fetcher('/api/architect/roles',{method:'POST',headers:{'Content-Type':'application/json','X-Preview':'1'},
        body:JSON.stringify({premise:selectedPremise,locale:selectedLocale}),signal:controller.signal});
      if (!response.ok) throw new Error('ROLE_PREVIEW_FAILED');
      const result = await response.json();
      if (generation !== runtime.generation || cleanText(values.premise) !== selectedPremise || state.locale !== selectedLocale
        || (editing ? state.edits : state.creation) !== values) return;
      const generatedRoles = roleChoices('',locale,Array.isArray(result.roles) ? result.roles : []);
      const roles = roleChoices(selectedPremise,locale,generatedRoles);
      if (result.mode !== 'model' || !generatedRoles.length) throw new Error('ROLE_PREVIEW_EMPTY');
      // Keep current concepts by identity when the asynchronous list expands.
      const previous = values.rosterRoles;
      const currentSeats=editing ? seats : seatsFor(values.count);
      for (const [index,seat] of currentSeats.entries()) {
        if (!editing && values[seat+'autofill'] && !values[seat+'roleEdited'] && !values[seat+'basisEdited'] && !values[seat+'skinEdited']) {
          const preferred=roles.slice(0,generatedRoles.length).filter((role,i,list)=>list.findIndex(other=>other.basis===role.basis)===i);
          const generated = preferred[index % preferred.length];
          values[seat+'role']=String(roles.indexOf(generated)); applyRole(values,seat,generated,true); values[seat+'autofill']=true; continue;
        }
        const chosen = values[seat+'roleEdited'] && runtime.chosen[seat] === null ? null : runtime.chosen[seat] ?? (values[seat+'role'] !== '' ? previous[Number(values[seat+'role'])] : null);
        if (chosen) { const index=roles.findIndex(role => role.basis === chosen.basis && role.title === chosen.title && role.path === chosen.path); values[seat+'role']=index < 0 ? '' : String(index); }
      }
      values.rosterRoles=roles; values.rosterGeneratedCount=generatedRoles.length; values.rosterModelReady=true;
      if (result.worldTerms) values.worldTerms=result.worldTerms;
      values.rosterMode=result.mode === 'model' ? 'model' : 'local';
      values.rosterSourceStatus=result.sourceStatus; values.rosterSources=Array.isArray(result.sources) ? result.sources : [];
      fillHeroes(values,currentSeats,roles,locale);
      if (runtime.resultReveal && editVersion === (runtime.editVersion ?? 0)) requestReveal();
    } catch {
      if (generation === runtime.generation) {runtime.failed=true;values.rosterSourceStatus='offline';}
    } finally {
      clearTimeout(timer);
      if (generation === runtime.generation) { runtime.busy=false; redraw(); }
    }
  }
  const exploreButton = button(form,values.rosterReady ? 'retry' : 'explore',explore);
  exploreButton.disabled=runtime.busy;
  let waitingStatus, submitButton;
  if (runtime.busy) { waitingStatus=add(form,'p',text.waiting,'roster-status');waitingStatus.setAttribute('role','status'); button(form,'cancel',cancel); }
  button(form,'manual',() => {
    const firstChoice=!editing && !values.rosterReady;
    resetWorldDefaults(values,seats,cleanText(values.premise));
    if(firstChoice){dismissKeyboard();requestReveal();}
    cancel(); if (values.rosterPremise !== cleanText(values.premise)) {values.worldTerms=undefined;values.rosterRoles=[];for(const seat of seats)values[seat+'role']='';}
    values.rosterReady=true; values.rosterManual=true; values.rosterPremise=cleanText(values.premise);
    values.rosterRoles ??= []; fillHeroes(values,seats,[],locale); redraw();
  });
  const previousInput = premise.oninput;
  premise.oninput = () => { previousInput(); premise.setCustomValidity(''); if(runtime.busy) { runtime.generation++;runtime.controller?.abort();runtime.busy=false;exploreButton.disabled=false;if(waitingStatus)waitingStatus.textContent=text.stale; } if(submitButton)submitButton.disabled=submitBlocked(); };
  if (runtime.failed) add(form,'p',text.failed,'roster-status').setAttribute('role','status');
  const ready = editing || values.rosterReady;
  if (!ready) return;
  if (values.rosterPremise && values.rosterPremise !== cleanText(values.premise)) add(form,'p',text.stale);
  if (values.rosterReady && !values.rosterManual) {
    add(form,'p',values.rosterMode === 'model' ? text.generated : text.local);
    if (!runtime.busy) add(form,'p',text[values.rosterSourceStatus] ?? text.offline);
    for (const source of values.rosterSources ?? []) {
      const url = sourceLink(source.url); if (!url) continue;
      const link = add(form,'a',String(source.title)); link.href=url; link.target='_blank'; link.rel='noopener noreferrer';
    }
  }
  add(form,'p',text.boundary);
  const roles = values.rosterRoles ?? [];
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
  for (const seat of seats) {
    const group=add(choices,'fieldset','','roster-hero'); add(group,'legend',ctx.t(seat));
    const role = select(group,seat+'role','role',[['',text.own],...roles.map((role,i) => [String(i),role.title+' · '+role.path])],true);
    const title=add(group,'h3','','roster-role-title');
    const classLabel=add(group,'p','','roster-role-class');
    const hook=add(group,'p',values[seat+'role'] !== '' ? roles[Number(values[seat+'role'])]?.hook ?? '' : '','roster-hook');
    const character=field(group,seat+'character','character',{maxLength:60});
    const edited=()=>{runtime.editVersion=(runtime.editVersion ?? 0)+1;runtime.reveal=false;};
    character.addEventListener('input',edited);
    const details=add(group,'details'); add(details,'summary',text.customize);
    heroGuide(details,kit,values,seat,ctx.t);
    const basis=select(details,seat+'basis','basis',classes.map(key => [key,ctx.t('class'+key)]));
    const skin=field(group,seat+'skin','skin',{type:'textarea',maxLength:80,required:false});
    const selectedRole=()=>role.value === '' ? null : roles[Number(role.value)];
    const refreshHeading=()=>{
      const chosen=selectedRole();
      title.textContent=values[seat+'skinEdited'] ? cleanText(values[seat+'skin']) || text.own : chosen ? chosen.title+' · '+chosen.path : text.own;
      classLabel.textContent=text.canonicalClass+': '+ctx.t('class'+values[seat+'basis']);
    };
    refreshHeading();
    basis.addEventListener('change',() => { edited();values[seat+'basisEdited']=true; const chosen=selectedRole();if(chosen && values[seat+'skin']===skinFor(chosen)){values[seat+'skin']='';skin.value='';}values[seat+'autofill']=false;if(runtime.busy)runtime.chosen[seat]=null;values[seat+'role']='';role.value='';hook.textContent='';refreshHeading(); });
    skin.addEventListener('input',() => { edited();values[seat+'skinEdited']=true;values[seat+'autofill']=false;refreshHeading(); });
    role.onchange=() => {
      edited();values[seat+'roleEdited']=true;values[seat+'basisEdited']=false;
      if(role.value !== '') values[seat+'skinEdited']=false;
      values[seat+'role']=role.value; values[seat+'autofill']=false;
      const chosen=role.value === '' ? null : roles[Number(role.value)];
      if (runtime.busy) runtime.chosen[seat]=chosen;
      hook.textContent=chosen?.hook ?? '';
      if (chosen) { applyRole(values,seat,chosen); basis.value=chosen.basis;skin.value=values[seat+'skin']; }
      refreshHeading();
    };
  }
  if (editing) button(form,'undo',() => { cancel(); runtime.failed=false; const baseline=values.rosterBaseline; Object.assign(values,baseline);
    values.rosterReady=false;values.rosterRoles=[];values.worldTerms=undefined;redraw(); });
  submitButton=button(form,editing ? 'edit' : 'create',null,true);
  function submitBlocked() { return !!values.rosterPremise && values.rosterPremise !== cleanText(values.premise) || !!values.rosterReady && !values.rosterManual && (!values.rosterModelReady || runtime.busy || runtime.failed); }
  submitButton.disabled=submitBlocked();
  form.onsubmit=event => {
    event.preventDefault(); if (submitBlocked() || !form.reportValidity()) return;
    const heroes=seats.map(seat => ({seat,character:cleanText(values[seat+'character']),basis:values[seat+'basis'],skin:cleanText(values[seat+'skin']) || null}));
    const input={premise:cleanText(values.premise),heroes};
    if (values.worldTerms && values.rosterPremise === input.premise) input.worldTerms=values.worldTerms;
    else if (editing && company.worldTerms && input.premise !== company.premise) input.worldTerms=null;
    if (!editing) input.starter=values.starter;
    send(editing ? 'EDIT' : 'CREATE',input,editing ? undefined : values.starter);
  };
}
