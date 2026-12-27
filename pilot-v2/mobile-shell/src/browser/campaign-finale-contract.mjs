const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join(',') === keys;
const named = value => typeof value === 'string' && Boolean(value.trim());
export const finaleWordsValid = value => typeof value === 'string' && value.length <= 200 && value === value.trim()
  && !/[\u0000-\u001f\u007f-\u009f\u2028\u2029\p{Cf}\p{Cs}]/u.test(value);
export function finaleInput(input) {
  if (!input || typeof input !== 'object') return false;
  return input.decision === 'SIGN' ? exact(input,'decision,words') && finaleWordsValid(input.words)
    : exact(input,'decision') && ['PROPOSE','REOPEN','DECLINE'].includes(input.decision);
}
export function finaleDecision(view,verb,input) {
  if (verb !== 'FINALE') return !view?.finale;
  if (view?.phase !== 'PLAY' || !finaleInput(input)) return false;
  const stage = view.finale?.stage;
  if (!stage) return input.decision === 'PROPOSE' && view.canFinish === true && finishIdle(view);
  if (stage === 'CLOSED') return input.decision === 'REOPEN';
  return ['CLOSE','REOPEN'].includes(stage) && !view.finale.signed.includes(view.seat)
    && (input.decision === 'DECLINE' || input.decision === 'SIGN' && (stage === 'CLOSE' || input.words === ''));
}
export function validateFinaleView(view) {
  if (Object.hasOwn(view,'canFinish') && (view.canFinish !== true || !finishIdle(view))) throw Error('INVALID_RESPONSE');
  if (!Object.hasOwn(view,'finale')) return false;
  const f = view.finale;
  if (!exact(view,'finale,phase,revision,seat') || view.phase !== 'PLAY'
    || !exact(f,'heroes,memories,minute,place,signed,stage,words') || !['CLOSE','CLOSED','REOPEN'].includes(f.stage)
    || !Array.isArray(f.heroes) || f.heroes.length < 1 || f.heroes.length > 4
    || f.heroes.some((hero,i) => !exact(hero,'name,seat') || hero.seat !== 'p'+(i+1) || !named(hero.name))
    || !f.heroes.some(hero => hero.seat === view.seat) || !named(f.place)
    || !Number.isSafeInteger(f.minute) || f.minute < 0) throw Error('INVALID_RESPONSE');
  const seats = f.heroes.map(hero => hero.seat);
  if (!validSeatList(f.signed,seats) || !circular(f.signed,seats)
    || f.stage === 'CLOSED' && f.signed.length !== seats.length
    || f.stage !== 'CLOSED' && (f.signed.length >= seats.length
      || f.signed.includes(view.seat) || f.signed.length && view.seat !== seats[(seats.indexOf(f.signed.at(-1))+1)%seats.length])) throw Error('INVALID_RESPONSE');
  validateWords(f,seats);
  if (!Array.isArray(f.memories) || f.memories.length < 1 || f.memories.length > 6
    || f.memories.some(memory => !exact(memory,'development,reply,seat') || !seats.includes(memory.seat)
      || typeof memory.reply !== 'string' || typeof memory.development !== 'string')) throw Error('INVALID_RESPONSE');
  return true;
}
function finishIdle(view) {
  return view.phase === 'PLAY' && !Object.hasOwn(view,'finale') && !view.pending && !view.plan && !view.activity
    && !view.rest && !view.rally && !view.parley && !view.pack?.offer && (!view.battle || view.battle.ended);
}
function validSeatList(values,seats) {
  return Array.isArray(values) && values.every(seat => seats.includes(seat)) && new Set(values).size === values.length;
}
function circular(values,seats) {
  return values.every((seat,i) => i === 0 || seat === seats[(seats.indexOf(values[i-1])+1)%seats.length]);
}
function validateWords(f,seats) {
  if (!Array.isArray(f.words) || f.words.some(word => !exact(word,'seat,text') || !finaleWordsValid(word.text))
    || !validSeatList(f.words.map(word => word.seat),seats) || !circular(f.words.map(word => word.seat),seats)
    || f.words.length !== (f.stage === 'CLOSE' ? f.signed.length : seats.length)
    || f.stage !== 'REOPEN' && f.words.some((word,i) => word.seat !== f.signed[i])) throw Error('INVALID_RESPONSE');
}
