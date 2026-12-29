import {checkDevelopment} from './campaign-check-display.mjs';
import {formKit,fact} from './campaign-forms.mjs';
import {finaleWordsValid} from './campaign-finale-contract.mjs';
export function finishOption(parent,env) {
  const {add,t,button,send,client} = env;
  const detail = add(parent,'details');
  add(detail,'summary',t('finaleOptions'));
  add(detail,'p',t('finalePause')).setAttribute('data-finale-pause','');
  if (client.view.canFinish !== true) return;
  add(detail,'p',t('finaleProposalHelp')).id = 'finale-proposal-help';
  const propose = button(detail,'finalePropose',() => send('FINALE',{decision:'PROPOSE'}));
  propose.setAttribute('data-action','finish');
  propose.setAttribute('aria-describedby','finale-proposal-help');
}
export function finale(env) {
  const {client,sheet,add,t,button,actions,send} = env;
  const f = client.view.finale;
  const hero = seat => f.heroes.find(item => item.seat === seat).name;
  add(sheet,'h2',t({CLOSE:'finaleClose',CLOSED:'finaleClosed',REOPEN:'finaleReopen'}[f.stage]));
  if (f.stage !== 'CLOSED') { add(sheet,'p',t('active'),'role'); add(sheet,'h3',hero(client.view.seat)); }
  add(sheet,'p',t({CLOSE:'finaleConsent',CLOSED:'finaleClosedHelp',REOPEN:'finaleReopenConsent'}[f.stage])).id = 'finale-consent';
  if (f.stage !== 'CLOSED') finaleConsent(sheet,env,f);
  finaleRecord(sheet,env,f,hero);
  finaleStatus(sheet,env,f,hero);
  if (f.stage === 'CLOSED') {
    const reopen = button(actions,'finaleReopenProposal',() => send('FINALE',{decision:'REOPEN'}));
    reopen.setAttribute('data-action','finale-reopen');
    reopen.setAttribute('aria-describedby','finale-consent');
    return;
  }
}
function finaleStatus(parent,env,f,hero) {
  const {add,t} = env;
  const consent = add(parent,'details'); add(consent,'summary',t('finaleStatus'));
  add(consent,'h3',t('finaleSigned'));
  const agreed = add(consent,'ul');
  for (const seat of f.signed) add(agreed,'li',hero(seat));
  if (f.stage !== 'CLOSED') add(consent,'h3',t('finaleWaiting'));
  for (const h of f.heroes.filter(h => !f.signed.includes(h.seat))) add(consent,'p',h.name);
  fact(consent,'place',f.place,env); fact(consent,'finaleMinute',f.minute,env);
}
function finaleRecord(parent,env,f,hero) {
  const {add,t} = env;
  const memories = add(parent,'details'); memories.open = f.stage === 'CLOSED';
  add(memories,'summary',t('finaleMemories'));
  for (const memory of f.memories) {
    add(memories,'h3',hero(memory.seat)); add(memories,'p',memory.reply);
    if (memory.development) add(memories,'p',checkDevelopment(memory.development,t));
  }
  if (!f.words.some(word => word.text)) return;
  const quotes = add(parent,'section'); add(quotes,'h3',t(f.stage === 'CLOSE' ? 'finaleWordsSoFar' : 'finaleWordsTitle'));
  for (const word of f.words) {
    if (!word.text) continue;
    add(quotes,'h3',hero(word.seat)); add(quotes,'blockquote',word.text);
  }
}
function finaleConsent(parent,env,f) {
  const {state,document,t,send,actions} = env;
  const values = state.finale ??= {};
  const {add,field,button} = formKit(document,t,values);
  const form = add(parent,'form'); form.id = 'finale-sign-form'; form.setAttribute('data-form','finale-sign');
  if (f.stage === 'CLOSE') {
    // Wrap long memories visually. Newlines still fail the single-line wire contract.
    const input = field(form,'words','finaleWords',{type:'textarea',required:false,maxLength:200});
    input.rows=4;
    input.wrap='soft';
    const counter = add(form,'p',String(input.value.length)+' / 200','hint'); counter.id = 'finale-words-counter';
    counter.setAttribute('data-finale-counter','');
    add(form,'p',t('finaleWordsHelp'),'hint').id = 'finale-words-help';
    input.setAttribute('aria-describedby','finale-words-help finale-words-counter');
    const update = input.oninput;
    input.oninput = () => {
      update(); counter.textContent = String(input.value.length)+' / 200';
      input.setCustomValidity(finaleWordsValid(input.value.trim()) ? '' : t('finaleWordsInvalid'));
    };
  }
  const sign = button(actions,f.stage === 'CLOSE' ? 'finaleSign' : 'finaleSignReopen',null,true);
  sign.setAttribute('form',form.id); sign.setAttribute('data-action','finale-sign');
  sign.setAttribute('aria-describedby','finale-consent');
  form.onsubmit = event => {
    event.preventDefault();
    const words = f.stage === 'CLOSE' ? (values.words ?? '').trim() : '';
    if (form.reportValidity() && finaleWordsValid(words)) send('FINALE',{decision:'SIGN',words});
  };
  const decline = button(actions,'finaleDecline',() => send('FINALE',{decision:'DECLINE'}));
  decline.setAttribute('data-action','finale-decline'); decline.setAttribute('aria-describedby','finale-consent');
}
