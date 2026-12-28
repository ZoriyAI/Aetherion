import {classes} from './campaign-words.mjs';
import {heroGuide} from './hero-guide.mjs';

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
  const {state,t,send,draw,document} = ctx;
  const values = state.creation;
  const {add,field,select,button} = formKit(document,t,values);
  add(sheet,'h2',t('create'));
  add(sheet,'p',t('premiseHelp'));
  const form = add(sheet,'form');
  values.count ??= '1';
  values.starter ??= 'p1';
  const count = select(form,'count','count',[1,2,3,4].map(n => [String(n),String(n)]));
  count.addEventListener('change',() => {
    if (Number(values.starter.slice(1)) > Number(values.count)) values.starter = 'p1';
    draw();
  });
  const seats = Array.from({length:Number(values.count)},(_,i) => 'p' + (i + 1));
  select(form,'starter','starter',seats.map(seat => [seat,t(seat)]));
  field(form,'premise','premise',{type:'textarea',maxLength:1000});
  for (const seat of seats) heroFields(form,seat,{add,field,select},t,values);
  button(form,'create',null,true);
  form.onsubmit = event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const heroes = seats.map(seat => ({seat, character:values[seat + 'character'].trim(),
      basis:values[seat + 'basis'], skin:values[seat + 'skin']?.trim() || null}));
    send('CREATE',{starter:values.starter,premise:values.premise.trim(),heroes},values.starter);
  };
}

function heroFields(form, seat, {add,field,select}, t, formGuideValues) {
  const group = add(form,'fieldset');
  add(group,'legend',t(seat));
  field(group,seat + 'character','character',{maxLength:60});
  heroGuide(group,{add,select},formGuideValues,seat,t);
  select(group,seat + 'basis','basis',[['',t('choose')],...classes.map(key => [key,t('class' + key)])]);
  field(group,seat + 'skin','skin',{maxLength:80,required:false});
}

export function premiseForm(sheet, ctx) {
  const {state,t,document,send,client} = ctx;
  const values = state.edits;
  values.premise ??= client.view.company.premise;
  const {add,field,button} = formKit(document,t,values);
  const form = add(sheet,'form');
  field(form,'premise','premise',{type:'textarea',maxLength:1000});
  button(form,'edit',null,true);
  form.onsubmit = event => {
    event.preventDefault();
    if (form.reportValidity()) send('EDIT',{premise:values.premise.trim()});
  };
}

export function speechForm(sheet, ctx) {
  const {state,t,document,draw} = ctx;
  const values = state.speech;
  values.kind ??= 'FREE';
  const {add,field,select,button} = formKit(document,t,values);
  const form = add(sheet,'form');
  const battle = ctx.client.view.battle;
  const kinds = ctx.client.view.pending || battle && !battle.ended ? ['FREE','QUESTION'] : ['FREE','QUESTION','FOLLOW','DECLINE'];
  if (!kinds.includes(values.kind)) values.kind = 'FREE';
  const kind = select(form,'kind','kind',kinds.map(key => [key,t(key)]));
  kind.addEventListener('change',draw);
  if (['FOLLOW','DECLINE'].includes(values.kind)) {
    select(form,'thread','thread',[['',t('choose')],...['CENTRAL','SIDE'].map(key => [key,t(key)])]);
  }
  field(form,'words','words',{type:'textarea',maxLength:512});
  button(form,'review',null,true);
  form.onsubmit = event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    state.review = {seat:ctx.client.view.seat,kind:values.kind,
      thread:['FOLLOW','DECLINE'].includes(values.kind) ? values.thread : null,words:values.words.trim()};
    state.reviewRevision = ctx.client.view.revision;
    draw();
  };
}

export function transferForm(sheet, ctx) {
  const {state,t,document,client,send} = ctx;
  const choices = client.view.company.heroes.filter(hero => hero.seat !== client.view.seat);
  if (!choices.length) return;
  const {add,select,button} = formKit(document,t,state.transfer);
  const form = add(sheet,'form');
  select(form,'next','next',[['',t('choose')],...choices.map(hero => [hero.seat,hero.character])]);
  button(form,'pass',null,true);
  form.onsubmit = event => {
    event.preventDefault();
    if (form.reportValidity()) send('PASS',{next:state.transfer.next});
  };
}
