import {reportCampaignEvent} from './campaign-operation.mjs';

// Same codes are sent by the LAN Architect. Only public task states are projected here.
const copy={
  RU:{
    title:'Создаётся мир',back:'Вернуться к описанию',stop:'Отменить подбор',sources:'Статей прочитано',
    steps:['Замысел и эпоха','Среда и народы','Классы и умения','Проверка образов'],
    CONCEPT:'Разбираю ваш замысел и ищу, с чего начать исследование.',
    LOOKUP:'Ищу источники. Для вашего мира изучаю, как устроены похожие места и ремёсла.',
    CONNECTIONS:'Ищу недостающие связи между природой, ремёслами и обычаями.',
    SOCIETY:'Сверяю эпоху и народы. Смотрю, как здесь живут, чем торгуют и откуда берётся магия.',
    SPECIES:'Подбираю для вашего мира названия и истории десяти видов героев.',
    APPEARANCES:'Описываю, как здесь звучат заклинания, выглядят вещи и действуют герои.',
    HEROES:'Готовлю 12 классов на выбор. Подбираю для вашего мира их историю, снаряжение и заклинания.',
    PROOFREAD:'Сверяю образы с миром и проверяю, что умения сохранили свой смысл.',
    REPAIR:'Исправляю несоответствия в названиях и описаниях героев.',
    DRAFT:'Связываю ваших героев с местом, его жителями и событиями. Первое решение останется за вами.',
  },
  EN:{
    title:'Creating your world',back:'Back to description',stop:'Cancel suggestions',sources:'Articles read',
    steps:['Premise and era','Environment and peoples','Classes and skills','Review'],
    CONCEPT:'Reading your premise and deciding which sources to look up.',
    LOOKUP:'Looking for sources and real examples of places and crafts like yours.',
    CONNECTIONS:'Tracing links between the landscape, crafts and customs.',
    SOCIETY:'Checking the era and peoples, how they live and trade, and where magic comes from.',
    SPECIES:'Finding names and histories for ten playable peoples in your world.',
    APPEARANCES:'Describing what spells sound like, how gear looks and how people act here.',
    HEROES:'Preparing 12 classes to choose from, with histories, gear and spells for your world.',
    PROOFREAD:'Checking that the concepts fit the setting and preserve each ability.',
    REPAIR:'Revising inconsistent character names and descriptions.',
    DRAFT:'Connecting your heroes with a place, its people and events. The first choice is yours.',
  },
};
const index={CONCEPT:0,LOOKUP:0,CONNECTIONS:1,SOCIETY:1,SPECIES:1,HEROES:2,PROOFREAD:3,REPAIR:3,APPEARANCES:3};
export async function readPreview(response,progress) {
  if(!response.ok)throw Error('ROLE_PREVIEW_FAILED');
  if(!response.headers?.get?.('content-type')?.startsWith('application/x-ndjson'))return response.json();
  const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
  let cache='',bytes=0,terminal;
  try {
    for(;;) {
      const {done,value}=await reader.read();
      if(done)break;
      bytes+=value.length;
      if(bytes>196608)throw Error('PREVIEW_TOO_LARGE');
      const lines=(cache+decoder.decode(value,{stream:true})).split('\n');
      cache=lines.pop();
      for(const line of lines) {
        if(terminal || !line)throw Error('BAD_PREVIEW_STREAM');
        const frame=JSON.parse(line);
        if(Object.hasOwn(frame,'result')) {
          if(!frame.result || typeof frame.result!=='object' || Array.isArray(frame.result) || Object.keys(frame).length!==1)throw Error('BAD_PREVIEW_STREAM');
          terminal=frame.result;
        }
        else if(frame.error===503 && ['INVALID_WORLD_ORIGINS','INVALID_WORLD_SPECIES'].includes(frame.reason))throw Error('INVALID_WORLD_ORIGINS');
        else if(Object.hasOwn(index,frame.stage) && !Object.hasOwn(frame,'error'))progress(frame);
        else throw Error('BAD_PREVIEW_STREAM');
      }
    }
    if(cache+decoder.decode()!=='' || !terminal)throw Error('PREVIEW_TRUNCATED');
    return terminal;
  } finally {reader.releaseLock();}
}
export function creatingWorld(sheet,add,locale,{back,cancel,idea,reroll}={}) {
  const text=copy[locale],draft=!back;
  for(const node of [...(sheet.children??[])])node.inert=true;
  const panel=add(sheet,'section','','world-creation');
  panel.setAttribute('data-mode',draft?'draft':'research');
  panel.setAttribute('aria-label',text.title);panel.setAttribute('tabindex','-1');
  const dial=add(panel,'div','','world-astrolabe');dial.setAttribute('aria-hidden','true');
  add(dial,'i');add(dial,'b');
  add(panel,'h2',text.title);
  const status=add(panel,'p','','world-stage');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  const count=add(panel,'p','','world-count');
  const steps=draft?null:add(panel,'ol','','world-process');
  const rows=steps?text.steps.map(label=>add(steps,'li',label)):[];
  if(idea && back) {
    const preview=add(panel,'section','','world-idea-preview');
    add(preview,'h3',locale==='RU'?'Начало истории':'Opening scene');
    add(preview,'p',idea);
  }
  if(back) {
    const actions=add(panel,'div','','world-actions');
    const controls=[[text.back,back],[text.stop,cancel]];
    if(idea && reroll)controls.unshift([locale==='RU'?'Другой вариант':'Another version',reroll]);
    for(const [label,fn] of controls) {
      const button=add(actions,'button',label);button.type='button';button.onclick=fn;
    }
  }
  sheet.scrollTop=0;
  panel.focus?.({preventScroll:true});
  function update(event) {
    const stage=event.stage;
    status.textContent=text[stage];
    if(Number.isSafeInteger(event.count) && event.count>0) {
      const titles=Array.isArray(event.titles)?event.titles.filter(t=>typeof t==='string' && t.length<=85).slice(0,2):[];
      count.textContent=text.sources+' · '+event.count+(titles.length?' — '+titles.join(', '):'');
    }
    rows.forEach((row,i)=>row.setAttribute('data-state',i===index[stage]?'now':i<index[stage]?'done':'later'));
  }
  update({stage:draft?'DRAFT':'CONCEPT'});
  return update;
}

export function waiting({document,client,state,waitStatus},t,stage,add) {
  const status = document.getElementById('campaign-status');
  if (status) status.textContent = client.busy && client.loaded && !['CREATE','EDIT'].includes(client.pending?.verb) ? t('waiting') : '';
  waitStatus?.sync(t);
  stage.setAttribute('aria-busy',String(client.busy));
  document.getElementById('lang').disabled = Boolean(client.busy);
  if (client.busy && client.loaded) {
    // The phone may change hands before PASS is acknowledged. Conceal the old
    // observer now; only Kotlin's HANDOFF may enable reveal. An uncertain write
    // keeps its original operation and uses the existing recovery screen.
    if(client.pending?.verb==='PASS') {
      if(status)status.textContent=t('recovery');
      const sheet=document.getElementById('campaign-sheet');
      sheet.replaceChildren();document.getElementById('campaign-actions').replaceChildren();
      add(sheet,'h2',t('handoff'),'handoff-title');
      add(sheet,'p',t(client.pending.input.next),'handoff-seat');
      return true;
    }
    if(['CREATE','EDIT'].includes(client.pending?.verb)) {
      const sheet=document.getElementById('campaign-sheet');
      sheet.replaceChildren();document.getElementById('campaign-actions').replaceChildren();
      creatingWorld(sheet,add,state.locale);
      return true;
    }
    for (const control of stage.querySelectorAll?.('button,input,select,textarea') ?? []) control.disabled = true;
    return true;
  }
}


// Presentation owns elapsed waiting only. CampaignAttempt and SpeechDelivery retain
// exclusive ownership of deadlines, dispatch and acknowledgement. Never redraw the
// scene from a timer: its controls, scrolling and voice lifecycle must stay intact.
export function createCampaignWaitingStatus(document,host,client,state) {
  const clock=host.performance??globalThis.performance;
  const schedule=(host.setTimeout??globalThis.setTimeout).bind(host);
  const unschedule=(host.clearTimeout??globalThis.clearTimeout).bind(host);
  let current=null,timer=null,translate=null,suspended=false,failed=false,armed=false,generation=0;
  const scope=()=>armed && client.busy && client.loaded && client.pending?.verb==='SPEAK' && client.view?.phase==='PLAY'
    ? {pending:client.pending,view:client.view,gameId:client.gameId,locale:state.locale} : null;
  const same=(left,right)=>left && right && ['pending','view','gameId','locale'].every(key=>left[key]===right[key]);
  const clear=()=>{generation++;if(timer!==null){unschedule(timer);timer=null;}};
  const stop=()=>{clear();current=null;suspended=client.busy;};
  const update=()=>{
    timer=null;
    if(suspended || failed || !same(current,scope())) {clear();current=null;return;}
    if(document.hidden){clear();return;}
    try {
      const seconds=Math.max(0,Math.floor((clock.now()-current.started)/1000));
      const status=document.getElementById('campaign-status');
      if(status)status.textContent=seconds>=55
        ? translate('waitingElapsed').replace('{0}',String(seconds)) : translate('waiting');
      const version=generation;
      timer=schedule(()=>{if(version===generation)update();},1000);
    } catch {
      clear();current=null;failed=true;reportCampaignEvent('DRAW_FAILED');
    }
  };
  host.addEventListener('pagehide',stop);
  // Hiding pauses presentation, not the in-flight operation or its elapsed clock.
  document.addEventListener('visibilitychange',()=>{
    clear();
    if(!same(current,scope()))current=null;
    if(!document.hidden && current)update();
  });
  return {stop,async run(task){
    if(armed)return task();
    armed=true;
    try {return await task();}
    finally {armed=false;clear();current=null;}
  },sync(t){
    translate=t;
    const next=scope();
    if(!client.busy){suspended=false;failed=false;}
    if(!next || suspended || failed){clear();current=null;return;}
    if(document.hidden){clear();if(!same(current,next))current=null;return;}
    if(!same(current,next)) {
      clear();
      try {current={...next,started:clock.now()};}
      catch {failed=true;reportCampaignEvent('DRAW_FAILED');return;}
    }
    clear();update();
  }};
}
