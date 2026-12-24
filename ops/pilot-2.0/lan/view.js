import {ledger,parcel,drawer} from './client/scenes.mjs';
const byId=id=>document.getElementById(id);
function add(parent,tag,css,value) {
  const node=document.createElement(tag);
  if(css) node.className=css;
  if(value!=null) node.textContent=value;
  parent.append(node);
  return node;
}
const choices=['staff','baton','key','pouch'];
export function createView(state,messages,{begin,home,changeLanguage,retry}) {
  const mobile=matchMedia('(max-width:900px), (pointer:coarse) and (max-width:1100px)');
  mobile.addEventListener('change',()=>draw());
  const stage=byId('stage');
  const picker=byId('picker');
  const text=(key,args={})=>{
    const pattern=messages[state.locale]['UI.'+key];
    if(!pattern) throw Error('Missing message '+key);
    return pattern.replace(/\{(\w+)\}/g,(_,name)=>String(args[name]));
  };
  const entry=(key,args)=>text('Entry.'+key,args);
  function button(parent,key,fn,css='') {
    const btn=add(parent,'button',css,text(key));
    btn.type='button';
    btn.onclick=fn;
    return btn;
  }
  function panel(css='') {return add(stage,'section',(mobile.matches?'notice ':'panel ')+css);}
  function choicesList(parent) {
    const list=add(parent,'div','choices');
    for(const item of choices) {
      const btn=button(list,'Entry.Choose.'+item,()=>{
        if(picker.open) {
          // Commit the choice in place. An asynchronous Back can land after the next UI action.
          if(history.state?.picker) history.replaceState({sheet:true},'');
          picker.close();
        }
        begin('create',{item});
      },'choice');
      btn.dataset.item=item;
      if(item===state.chosen) btn.setAttribute('aria-current','true');
    }
  }
  function fillPicker() {
    const tray=byId('tray');
    tray.replaceChildren();
    if(mobile.matches) return drawer({tray,add,text,entry,close:()=>picker.close(),changeLanguage,choicesList});
    add(tray,'h2','',entry('Samples')).id='choiceTitle';
    choicesList(tray);
    button(tray,'Entry.Close',()=>picker.close(),'secondary');
  }
  let trigger;
  function openPicker(event) {
    if (picker.open) return;
    trigger=event.currentTarget;
    fillPicker();
    picker.showModal();
    picker.scrollTop=0;
    if(history.state?.sheet) history.replaceState({picker:true,fromSheet:true},'');
    else history.pushState({picker:true},'');
  }
  picker.addEventListener('close',()=>{
    if(picker.open) return;
    if(history.state?.picker && history.state.fromSheet) history.replaceState({sheet:true},'');
    else if(history.state?.picker) history.back();
    if(!state.pending && trigger?.isConnected) trigger.focus();
  });
  window.addEventListener('popstate',()=>{
    if(picker.open) picker.close();
    else if(!state.pending && state.current?.details && !history.state?.picker) home();
  });
  let top;
  picker.addEventListener('touchstart',ev=>{top=picker.scrollTop===0?ev.touches[0].clientY:null;},{passive:true});
  picker.addEventListener('touchend',ev=>{
    if(top!=null&&ev.changedTouches[0].clientY-top>70) picker.close();
  },{passive:true});
  function inspect({session,stateVersion}) {begin('inspect',{session},stateVersion);}
  function lobby() {
    if(mobile.matches) return ledger({stage,add,entry,button,state,openPicker,inspect,begin,draw});
    const intro=panel('intro');
    add(intro,'h2','',text('Host.Title'));
    add(intro,'p','online',text('Host.StatusReady'));
    const link=add(intro,'div','link');
    add(link,'strong','',entry('Link'));
    const address=add(link,'a','address',location.origin+'/');
    address.href=location.origin+'/';
    add(link,'p','hint',entry('Hint'));
    if(state.canWatch) button(intro,'Entry.Watch',()=>begin('watch'),'primary watch');
    const saves=panel('saves');
    add(saves,'p','connected',entry('Connected'));
    if(state.sessions.length) {
      add(saves,'h2','',entry('Saved'));
      const list=add(saves,'div','savedList');
      for(const record of state.sessions) {
        const btn=add(list,'button','save');
        const title=add(btn,'span','');
        add(title,'b','',entry('Choose.'+record.item));
        const date=record.created&&new Intl.DateTimeFormat(state.locale==='RU'?'ru-RU':'en-US',
          {day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(record.created);
        add(title,'small','',['v2.0',date].filter(Boolean).join(' · '));
        add(btn,'span','open',entry('Open'));
        btn.onclick=()=>inspect(record);
      }
      button(saves,'Host.CreateSession',openPicker,'primary new');
    } else {
      add(saves,'h2','',entry('Samples'));
      add(saves,'p','hint',entry('First'));
      choicesList(saves);
    }
  }
  function fact(parent,label,values) {
    const box=add(parent,'div','fact');
    add(box,'strong','',entry(label));
    add(box,'p','',values.filter(Boolean).join(' · '));
  }
  function inspection(parent,details) {
    const {weapon,capacityLb,materials}=details.inspection;
    if(weapon) fact(parent,'Weapon',[entry(weapon.code),weapon.damage,
      weapon.versatile&&entry('Versatile',{dice:weapon.versatile}),entry(weapon.type),
      weapon.hands===1?entry('One'):weapon.hands===2?entry('Two'):null,
      weapon.light&&entry('LightWeapon')]);
    if(details.bright!=null&&details.dim!=null) fact(parent,'Light',[entry('Glow',details)]);
    if(capacityLb!=null) fact(parent,'Capacity',[entry('Pounds',{amount:new Intl.NumberFormat(
      state.locale==='RU'?'ru-RU':'en-US',{minimumFractionDigits:1}).format(capacityLb)})]);
    const parts=Object.entries(materials).map(([part,material])=>entry(part)+' · '+entry(material));
    if(details.detection==='CONFIRMED_NONMAGICAL') parts.push(entry('Nonmagical'));
    if(parts.length) fact(parent,'Materials',parts);
  }
  // In a short viewport the scrolling text must stay to the right of the binding.
  const pageSize = new ResizeObserver(entries => {
    for (const {target} of entries) {
      if (!target.isConnected) continue;
      target.classList.remove('scrolling');
      target.classList.toggle('scrolling',target.scrollHeight > target.clientHeight + 1);
    }
  });
  function item() {
    const current=state.current;
    const label=current.labels[state.locale];
    if (mobile.matches && !current.details) return parcel({stage,add,entry,button,state,home});
    const main=mobile.matches?add(stage,'section','item'):panel('item');
    const sheet=add(main,'div','sheet');
    add(sheet,'p','role',entry(current.details?'Owner':'Guest'));
    add(sheet,'h2','',label.name);
    add(sheet,'p','description',label.description);
    if(current.details) {
      inspection(sheet,current.details);
      // Changing the inner inset must not re-trigger the measurement.
      pageSize.observe(sheet,{box:'border-box'});
      if(current.shown) add(sheet,'p','online',entry('Showing'));
    }
    const actions=add(main,'div','actions');
    if(current.details) {
      button(actions,current.shown?'Entry.Hide':'Entry.Show',()=>{
        begin(current.shown?'hide':'show',{session:current.session},current.stateVersion);
      },'share');
    }
    const back=button(actions,'Entry.Home',home,'home');
    if(current.details) {
      const full=back.textContent;
      back.textContent='';
      add(back,'span','long',full);
      add(back,'span','short',entry('Table'));
      button(actions,'Entry.Items',openPicker,'more');
    }
  }
  function countdown() {
    if(byId('count')&&state.fault) byId('count').textContent=entry('Retry',state.fault);
  }
  function draw() {
    document.documentElement.lang=state.locale.toLowerCase();
    byId('lang').textContent=text('Locale.Toggle');
    byId('intro').textContent=entry('Preview');
    document.querySelector('.book-title').textContent=entry('Book');
    document.title=text('Brand.Title')+' · '+text('Host.Title');
    const mode=state.fault?'fault':state.pending?'busy':!state.current?'lobby':state.current.details?'owner':'guest';
    document.body.dataset.mode=mode;
    document.body.toggleAttribute('data-exhibit',mode==='lobby' && !!state.canWatch);
    document.body.toggleAttribute('data-saved',mode==='lobby' && state.sessions.length>0);
    stage.setAttribute('aria-busy',String(mode==='busy'));
    document.body.dataset.skin=mode==='owner'&&state.chosen==='baton'?'scifi':'hearth';
    document.documentElement.scrollTop=0;
    pageSize.disconnect();
    stage.replaceChildren();
    if(mode==='busy') {
      add(panel('working'),'h2','',entry('Pending'));
    } else if(mode==='fault') {
      const box=panel('error');
      add(box,'h2','',text(state.fault.key));
      if(['Error.Disconnected','Entry.Busy'].includes(state.fault.key)) {
        add(box,'p','hint').id='count';
        countdown();
        button(box,'Error.RetryNow',retry,'primary retry');
      }
      button(box,'Entry.Home',home,'home');
    } else if(mode==='lobby') lobby();
    else item();
    if(picker.open) fillPicker();
  }
  return {draw,countdown};
}
