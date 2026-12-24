// One movable layer per painting. The mechanics and visibility of a save come from the host.
export function ledger({stage,add,entry,button,state,openPicker,inspect,begin,play,draw}) {
  const scene=add(stage,'section','ledger');
  add(scene,'h2','ribbon',entry('Ribbon'));
  const links=add(scene,'nav','at-table');
  if(play) button(links,'Entry.Play',play,'play');
  if(state.canWatch) button(links,'Entry.Visit',()=>begin('watch'),'watch');
  const total=state.sessions.length;
  const page=Math.min(state.page||0,Math.max(0,Math.ceil(total/8)-1));
  const offset=page*8;
  const seals=add(scene,'div','seals');
  seals.setAttribute('aria-label',entry('Saved'));
  const dates=new Intl.DateTimeFormat(state.locale==='RU'?'ru-RU':'en-US',
    {day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
  for(const [i,record] of state.sessions.slice(offset,offset+8).entries()) {
    const seal=add(seals,'button','seal save',String(total-offset-i));
    seal.title=[entry('Choose.'+record.item),record.created&&dates.format(record.created)].filter(Boolean).join(' · ');
    seal.setAttribute('aria-label',seal.title);
    seal.onclick=()=>inspect(record);
  }
  if(total) add(scene,'p','folio',entry('Saved')+' · '+total);
  if(total>8) {
    const nav=add(scene,'nav','pages');
    for(const step of [-1,1]) {
      const turn=add(nav,'button','',step<0?'←':'→');
      turn.setAttribute('aria-label',entry(step<0?'Previous':'Next'));
      turn.disabled=offset+8*step<0||offset+8*step>=total;
      turn.onclick=()=>{state.page=page+step;draw();};
    }
  }
  const handle=button(scene,'Entry.Drawer',openPicker,'drawer-handle new');
  handle.setAttribute('aria-haspopup','dialog');
  let y;
  handle.addEventListener('touchstart',e=>{y=e.touches[0].clientY;},{passive:true});
  handle.addEventListener('touchend',e=>{
    if(y-e.changedTouches[0].clientY>42) handle.click();
  },{passive:true});
}

export function parcel({stage,add,entry,button,state,home}) {
  const scene=add(stage,'section','parcel');
  const note=add(scene,'div','note');
  const label=state.current.labels[state.locale];
  add(note,'p','stamp',entry('Seal'));
  add(note,'h2','',label.name);
  add(note,'p','description',label.description);
  button(scene,'Entry.Home',home,'home');
}

export function drawer({tray,add,text,entry,close,changeLanguage,choicesList}) {
  add(tray,'h2','sr-only',entry('Samples')).id='choiceTitle';
  const head=add(tray,'div','drawer-header');
  add(head,'strong','',text('Brand.Title'));
  const lang=add(head,'button','drawer-lang',text('Locale.Toggle'));
  lang.onclick=changeLanguage;
  choicesList(tray);
  for(const cell of tray.querySelectorAll('[data-item]')) {
    const title=cell.textContent;
    cell.replaceChildren();
    cell.className='socket';
    add(cell,'span','plate',title);
  }
  const back=add(tray,'button','close-tray',entry('Shut'));
  back.onclick=close;
}
