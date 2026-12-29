// The idea is an editable preview. Only the normal party confirmation can create a save.
export function ideaTools(parent,{add,premise,form,values,state,locale,runtime,client,explore,draw,actions}) {
  const ru=locale==='RU';
  const box=add(parent,'div','','world-idea-tools');
  const suggest=add(box,'button'),undo=add(box,'button',ru?'Вернуть мой текст':'Restore my text','idea-undo');
  suggest.type=undo.type='button';
  suggest.setAttribute('data-world-idea','');
  undo.setAttribute('data-idea-undo','');
  const status=add(box,'p','','idea-status');
  status.setAttribute('role','status');
  const generated=()=>!!values.generatedPremise && values.generatedPremise===premise.value;
  const cleaned=value=>value.replace(/[\p{Cc}]/gu,' ').trim();
  const update=runtime.positionIdea=()=>{
    const pending=!!runtime.ideaController,empty=!premise.value.trim();
    suggest.textContent=pending?(ru?'Отменить':'Cancel'):generated()?(ru?'Другой вариант':'Another version'):
      empty?(ru?'Придумать мир':'Imagine a world'):(ru?'Развить замысел':'Expand my idea');
    suggest.disabled=!!runtime.busy;
    // Keep the generator within reach on short screens. Text opens a second,
    // explicit path: either play this description as written or expand it.
    const primary=runtime.exploreButton;
    if(primary && runtime.page==='world' && !runtime.busy) {
      if(empty && !pending && !runtime.clarify) {
        primary.hidden=true;
        if(suggest.parentElement!==actions)actions.append(suggest);
      } else {
        if(suggest.parentElement!==box)box.prepend(suggest);
        primary.hidden=pending;
      }
    }
    undo.hidden=!Object.hasOwn(values,'ideaSeed') || values.ideaSeed===premise.value || pending || !!runtime.busy;
    if(!undo.hidden)undo.textContent=values.ideaSeed?(ru?'Вернуть мой текст':'Restore my text'):(ru?'С чистого листа':'Clear the draft');
    box.setAttribute('aria-busy',String(pending));
  };
  function finish() {
    if(runtime.originalIdea?.premise!==premise.value)runtime.originalIdea=null;
    runtime.ideaController?.abort();
    runtime.ideaController=null;
    actions.inert=false;
    status.textContent='';
    update();
  }
  premise.addEventListener('input',finish);
  undo.onclick=()=>{
    if(runtime.busy || runtime.ideaController || runtime.form!==form)return;
    const original=values.ideaSeed;
    runtime.originalIdea=null;
    delete values.ideaSeed;delete values.generatedPremise;
    premise.value=original;
    premise.dispatchEvent(new Event('input',{bubbles:true}));
    runtime.page='world';runtime.worldAccepted=false;
    runtime.failed=false;runtime.clarify=null;values.rosterReady=false;values.rosterPremise=undefined;
    draw();
  };
  suggest.onclick=async()=>{
    if(runtime.form!==form || runtime.busy)return;
    if(runtime.ideaController){finish();return;}
    const text=premise.value,again=generated(),seed=again?values.ideaSeed:text;
    const kind=values.sourceKind;
    const seats=Number(values.count),input=cleaned(seed).normalize('NFC');
    if(input.length>838) {
      status.textContent=ru?'Для дополнения оставьте до 838 знаков. Полный текст можно использовать без дополнений.':
        'Use up to 838 characters for an expansion. You can play with the full text as written.';
      return;
    }
    const controller=new AbortController();
    runtime.ideaController=controller;
    const current=()=>runtime.ideaController===controller && runtime.form===form && state.creation===values &&
      state.locale===locale && premise.value===text && Number(values.count)===seats;
    actions.inert=true;
    status.textContent=ru?'Архитектор придумывает место, его жителей и первый повод для приключения…':
      'The Architect is imagining a place, its people and the first hint of adventure…';
    update();
    const timer=setTimeout(()=>controller.abort(),45000);
    let result;
    try {
      const response=await client.fetcher('/api/architect/roles',{method:'POST',signal:controller.signal,
        headers:{'Content-Type':'application/json','X-Preview':'1',Accept:'application/json'},
        body:JSON.stringify({inspire:true,premise:input,locale,seats,...(kind && input?{sourceKind:kind}:{})})});
      if(!response.ok)throw Error('IDEA_UNAVAILABLE');
      result=await response.json();
      if(controller.signal.aborted || result?.mode!=='idea' || typeof result.premise!=='string' ||
        !result.premise.trim() || result.premise.length>1000 || result.premise===cleaned(text) ||
        (input && !result.premise.startsWith(input+' ')))throw Error('BAD_IDEA');
    } catch {
      if(current()){
        finish();
        status.textContent=ru?'Не удалось придумать вариант. Текст сохранён. Попробуйте ещё раз или опишите мир сами.':
          'Could not generate a version. Your text is safe. Try again or describe the world yourself.';
      }
      return;
    } finally {clearTimeout(timer);}
    if(!current())return;
    finish();
    values.ideaSeed=seed;values.generatedPremise=result.premise;
    runtime.originalIdea=input?null:{premise:result.premise,sourceKind:kind};
    premise.value=result.premise;
    premise.dispatchEvent(new Event('input',{bubbles:true}));
    await explore(!input);
  };
  runtime.retryIdea=()=>suggest.onclick();
  update();
}
