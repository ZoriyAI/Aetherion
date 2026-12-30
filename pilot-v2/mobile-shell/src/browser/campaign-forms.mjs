import {rosterForm} from './campaign-roster.mjs';
import {rosterWords} from './campaign-roster-words.mjs';

// Presentation only. An explicit target ID never falls back to a namesake.
export function personLabel(view, name, id) {
  const people = view.people ?? [];
  const slot = ['resident:opening','resident:second','resident:third'].indexOf(id);
  const matches = id !== undefined ? (slot >= 0 ? [people[slot]] : people.filter(person => person.id === id))
    : view.company?.heroes.some(hero => hero.character === name) ? [] : people.filter(person => person.person === name);
  const person = matches.length === 1 && matches[0]?.person === name ? matches[0] : null;
  return person?.role ? name + ' · ' + person.role : name;
}

export function fact(parent, label, content, {add,t}) {
  const box = add(parent,'section','','fact');
  add(box,'strong',t(label));
  add(box,'p',String(content));
}

export function formKit(document, t, values) {
  function add(parent, tag, text = '', className = '') {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    parent.append(node);
    return node;
  }
  function field(parent, key, label, {type = 'text', maxLength, required = true} = {}) {
    const wrap = add(parent,'label',t(label));
    const input = add(wrap,type === 'textarea' ? 'textarea' : 'input');
    if (type !== 'textarea') input.type = type;
    input.name = key;
    input.required = required;
    if (maxLength) input.maxLength = maxLength;
    input.value = values[key] ?? '';
    input.oninput = () => { values[key] = input.value; };
    return input;
  }
  function select(parent, key, label, choices, optional = false) {
    const wrap = add(parent,'label',t(label));
    const input = add(wrap,'select');
    input.name = key;
    input.required = !optional;
    for (const [value,text] of choices) {
      const option = add(input,'option',text);
      option.value = value;
    }
    input.value = values[key] ?? '';
    input.onchange = () => { values[key] = input.value; };
    return input;
  }
  return {add,field,select,button:(parent,key,action,submit) => actionButton(parent,key,action,submit,add,t)};
}

function actionButton(parent, key, action, submit, add, t) {
  const item = add(parent,'button',t(key));
  item.type = submit ? 'submit' : 'button';
  if (action) item.onclick = action;
  return item;
}

export function creationForm(sheet, ctx) {
  const text = rosterWords[ctx.state.locale === 'EN' ? 'EN' : 'RU'];
  const t = key => text[key] ?? ctx.t(key);
  const kit = formKit(ctx.document,t,ctx.state.creation);
  kit.add(sheet,'h2',ctx.t('create'),'setup-title');
  kit.add(sheet,'p',ctx.t('premiseHelp'),'setup-intro');
  rosterForm(sheet,ctx,kit);
}

export function premiseForm(sheet, ctx) {
  const text = rosterWords[ctx.state.locale === 'EN' ? 'EN' : 'RU'];
  const t = key => text[key] ?? ctx.t(key);
  rosterForm(sheet,ctx,formKit(ctx.document,t,ctx.state.edits),true);
}

function speechLabel(kind,clarification) {
  return clarification && kind==='FREE' ? 'clarification' : kind;
}

export function speechForm(sheet, ctx, clarification = false) {
  const {state,t,document,draw} = ctx;
  const values = state.speech;
  values.kind ??= 'FREE';
  const {add,field,select,button} = formKit(document,t,values);
  const form = add(sheet,'form','','speech-compose'); form.id='turn-compose';
  const battle = ctx.client.view.battle;
  const kinds = ctx.client.view.pending || battle && !battle.ended ? ['FREE','QUESTION'] : ['FREE','QUESTION','FOLLOW','DECLINE'];
  if (!kinds.includes(values.kind)) values.kind = 'FREE';
  const kind = select(form,'kind','kind',kinds.map(key => [key,t(speechLabel(key,clarification))]));
  kind.onchange=()=>{values.kind=kind.value;ctx.saveSpeech?.();};
  kind.addEventListener('change',draw);
  if (['FOLLOW','DECLINE'].includes(values.kind)) {
    const thread=select(form,'thread','thread',[['',t('choose')],...['CENTRAL','SIDE'].map(key => [key,t(key)])]);
    thread.onchange=()=>{values.thread=thread.value;ctx.saveSpeech?.();};
  }
  const input=field(form,'words','words',{type:'textarea',maxLength:512});
  input.oninput=()=>{values.words=input.value;ctx.saveSpeech?.();};
  input.id='turn-words'; input.rows=4;
  const help=add(form,'p',t('speechHelp'),'speech-help'); help.id='speech-help';
  input.setAttribute('aria-describedby',help.id);
  button(form,'review',null,true);
  form.onsubmit = event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    state.review = {seat:ctx.client.view.seat,kind:values.kind,
      thread:['FOLLOW','DECLINE'].includes(values.kind) ? values.thread : null,words:values.words.trim()};
    state.reviewRevision = ctx.client.view.revision;
    draw();
    const title=document.getElementById('turn-review');
    title?.focus?.({preventScroll:true}); title?.scrollIntoView?.({block:'start'});
  };
  return form;
}

export function transferForm(sheet, ctx) {
  const {state,t,document,client,send} = ctx;
  const choices = client.view.company.heroes.filter(hero => hero.seat !== client.view.seat);
  if (!choices.length) return;
  const {add,select,button} = formKit(document,t,state.transfer);
  const form = add(sheet,'form');
  if(choices.length===1) state.transfer.next=choices[0].seat;
  select(form,'next','next',[['',t('choose')],...choices.map(hero => [hero.seat,hero.character])]);
  button(form,'pass',null,true);
  form.onsubmit = event => {
    event.preventDefault();
    if (form.reportValidity()) send('PASS',{next:state.transfer.next});
  };
  return form;
}

export function reviewingBattle(view) {
  const fight=view.battle;
  return fight && !fight.ended && !fight.reaction && !fight.sneak && fight.next===view.seat &&
    !view.parley && !view.parleyMind && !view.tacticalMind && !view.plan && !view.activity && !view.rest;
}

export function review(parent, env, clarification = false) {
  const {state,client,add,t,button,draw,send,actions} = env;
  if (state.reviewRevision !== client.view.revision || state.review.seat !== client.view.seat) { state.review = null; return speechForm(parent,env,clarification); }
  const title=add(parent,'h3',t('confirmTitle')); title.id='turn-review'; title.tabIndex=-1;
  add(parent,'p',t(speechLabel(state.review.kind,clarification)));
  if (state.review.thread) add(parent,'p',t(state.review.thread));
  add(parent,'blockquote',state.review.words);
  button(actions,'confirm',() => send('SPEAK',{line:state.review,confirmed:true}));
  button(actions,'change',() => {
    state.review = null; draw();
    const input=parent.querySelector?.('textarea[name=words]');
    input?.focus?.({preventScroll:true}); input?.scrollIntoView?.({block:'center'});
  });
}
