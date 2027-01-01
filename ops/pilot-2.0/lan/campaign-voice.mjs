// A projection of the current public scene only. No command, body text or credentials go to the speaker.
import {createHash} from 'node:crypto';
import {RequestError} from './access.mjs';
import {operatorError,operatorFailure,loggedOperation,failureCause,discardResponse} from './operator-log.mjs';
import {existsSync} from 'node:fs';
import {narrationParts,premiumNarrationParts} from './campaign-voice-parts.mjs';
export {narrationParts,premiumNarrationParts} from './campaign-voice-parts.mjs';
const portable=new URL('./browser/campaign-appearance.mjs',import.meta.url);
const actionPath=existsSync(portable)?portable:new URL('../../../pilot-v2/mobile-shell/src/browser/campaign-appearance.mjs',import.meta.url);
const {actionSpeech,hasAttackNarration,sceneConsequence,sharedScene,addressedMessage}=await import(actionPath.href);

const check=(ok,status=400)=>{if (!ok) throw new RequestError(status);};
const identify=token=>createHash('sha256').update(token).digest('hex');
const maxClip=8*1024*1024;
const line=(...parts)=>parts.filter(v=>typeof v==='string'&&v.trim()).join(' ').trim();
const scene=m=>line(m?.reply,sceneConsequence(m));

const units=['','один','два','три','четыре','пять','шесть','семь','восемь','девять'];
const teens=['десять','одиннадцать','двенадцать','тринадцать','четырнадцать','пятнадцать','шестнадцать','семнадцать','восемнадцать','девятнадцать'];
const tens=['','','двадцать','тридцать','сорок','пятьдесят','шестьдесят','семьдесят','восемьдесят','девяносто'];
const hundreds=['','сто','двести','триста','четыреста','пятьсот','шестьсот','семьсот','восемьсот','девятьсот'];
const scales=[null,['тысяча','тысячи','тысяч'],['миллион','миллиона','миллионов'],
  ['миллиард','миллиарда','миллиардов'],['триллион','триллиона','триллионов'],['квадриллион','квадриллиона','квадриллионов']];
function combatNumberWords(value) {
  if(value===0)return 'ноль';
  const groups=[];
  for(let scale=0;value>0;scale++,value=Math.floor(value/1000)) {
    const n=value%1000;if(!n)continue;
    const words=[hundreds[Math.floor(n/100)]],tail=n%100,last=n%10;
    if(tail>=10 && tail<20)words.push(teens[tail-10]);
    else words.push(tens[Math.floor(tail/10)],scale===1 && last===1?'одна':scale===1 && last===2?'две':units[last]);
    if(scale)words.push(scales[scale][tail>=11 && tail<=14?2:last===1?0:last>=2 && last<=4?1:2]);
    groups.unshift(words.filter(Boolean).join(' '));
  }
  return groups.join(' ');
}

// Pronunciation only, after the shared formatter has authorized the public line.
// Never parse model/player prose as a result, or expose further battle fields.
function russianCombatSpeech(view,text) {
  if(view?.phase!=='PLAY' || view.finale || view.lastRoll || !text || text!==actionSpeech(view,'RU'))return text;
  const match=/( (?:Урон(?: огнём)?|Итоговый урон|Половина урона огнём|Восстановлено хитов) — )(\d+)\.$/u.exec(text);
  if(!match)return text;
  const value=Number(match[2]);
  const battle=view.battle;
  const values=match[1].includes('Восстановлено')?[battle?.healed]:[battle?.damage,battle?.rebukeResult?.damage];
  if(!Number.isSafeInteger(value) || !values.includes(value))return text;
  const words=combatNumberWords(value);
  const prefix=text.slice(0,match.index);
  // The compact rule term is hard to distinguish in local speech. Expand only
  // the formatter's final result, retaining the world's own name and description.
  if(battle?.rebukeResult?.damage===value) {
    const save=/ Цель (прошла|автоматически провалила|провалила) спасбросок\.$/u.exec(prefix);
    if(save) {
      const opening=prefix.slice(0,save.index);
      if(save[1]==='прошла')return opening+' Бросок на спасение удался. Урон от огня снижен вдвое. Итого — '+words+'.';
      const failure=save[1]==='провалила'?'Бросок на спасение не удался.':'Автоматический провал броска на спасение.';
      return opening+' '+failure+' Урон огнём — '+words+'.';
    }
  }
  return prefix+match[1]+words+'.';
}

export function sharedNarration(view,language) {
  if (!view || !['PLAY','DRAFT'].includes(view.phase)) return '';
  const addressed=addressedMessage(view);
  if (Object.hasOwn(view,'addressedBy') && !addressed) throw operatorError(503,'INVALID_DATA');
  const f=view.finale;
  if (f) return f.stage==='CLOSED' ? f.memories.map(scene).join(' ') : '';
  if (view.battle?.rebuke) return '';
  if (hasAttackNarration(view) || (view.battle?.rebukeResult && !view.answer)) return actionSpeech(view,language);
  if (view.battle && !view.answer) return '';
  if (view.phase==='DRAFT') return line(view.world?.opening);
  if (!view.answer) {
    const latest=sharedScene(view);
    return latest ? line(addressed && addressed.speaker+': '+addressed.words,scene(latest))
      : view.recent?.length ? '' : line(view.world?.opening);
  }
  if (view.ruleAnswer) return line(view.ruleAnswer[language]);
  const last=view.recent?.at(-1)?.gm;
  if (last?.kind!=='SCENE' || view.answer.kind!=='SCENE') return '';
  return last.reply===view.answer.reply && last.development===view.answer.development ? scene(last) : '';
}

async function readClip(req,limit) {
  const size=Number(req.headers['content-length']);
  check(!req.headers['transfer-encoding']&&!req.headers['content-encoding']&&Number.isSafeInteger(size)&&size>0);
  check(size<=limit,413);
  const chunks=[];
  let total=0;
  for await (const chunk of req) {
    total+=chunk.length;
    check(total<=size,413);
    chunks.push(chunk);
  }
  check(total===size);
  return Buffer.concat(chunks);
}

// These hints belong to this projection only. Never forward browser-supplied headers.
function speechNames(view) {
  if (view?.phase!=='PLAY') return;
  const names=[], keys=new Set();
  const people=view.people??[view.world];
  const candidates=[...(view.company?.heroes??[]).map(hero=>hero.character),...people.map(row=>row?.person)];
  let total=0;
  for (const value of candidates) {
    if (typeof value!=='string') continue;
    const name=value.normalize('NFC').trim();
    if (name.length>32 || total+name.length>128 || !/^[a-zA-Zа-яА-ЯёЁ]+(?:[ ’'-][a-zA-Zа-яА-ЯёЁ]+)*$/u.test(name)) continue;
    const key=name.toLowerCase();
    if (keys.has(key)) continue;
    names.push(name);
    keys.add(key);
    total+=name.length;
    if (names.length===8) break;
  }
  if (names.length) return Buffer.from(JSON.stringify(names)).toString('base64');
}

async function forward(port,kind,locale,body,signal,names) {
  const tts=kind==='tts';
  const headers={'Content-Type':tts?'application/json':'application/octet-stream','X-Speech-Locale':locale};
  if (!tts && names) headers['X-Speech-Names']=names;
  const deadline=AbortSignal.any([signal,AbortSignal.timeout(45000)]);
  try {
    const result=await fetch('http://127.0.0.1:'+port+'/'+kind,{
      method:'POST',headers,body,redirect:'error',signal:deadline,
    });
    if (!result.ok) {
      await discardResponse(result,tts?'TTS':'STT');
      throw operatorError(result.status>=400 && result.status<500?result.status:503,
        result.status>=400 && result.status<500?'UPSTREAM_4XX':'UPSTREAM_5XX');
    }
    const length=Number(result.headers.get('content-length'));
    if(!(length>0 && length<=(tts?24*1024*1024:16384))) {
      await discardResponse(result,tts?'TTS':'STT');
      throw operatorError(503,'INVALID_DATA');
    }
    const bytes=Buffer.from(await result.arrayBuffer());
    check(length===bytes.length,503);
    if (tts) {
      check(result.headers.get('content-type')==='audio/wav' && bytes.length>44 &&
        bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WAVE',503);
      return [bytes,'audio/wav'];
    }
    const resultText=JSON.parse(bytes.toString('utf8'));
    check(resultText?.local===true && typeof resultText.text==='string' && resultText.text.length<=2000,503);
    return [JSON.stringify({text:resultText.text.trim()}),'application/json; charset=utf-8'];
  } catch(error) {
    const cause=failureCause(error,deadline);
    throw operatorError(error instanceof RequestError?error.status:503,
      cause==='UNKNOWN' && error instanceof RequestError?'INVALID_DATA':cause);
  }
}

export function voiceMode(env, secure) {
  const { AETHERION_SPEECH_PORT: speech, AETHERION_NARRATION_PORT: narration, AETHERION_GM_VOICE_PORT: gmPort } = env;
  if (speech && narration) throw Error('Choose either microphone or narration only');
  if (speech && !secure) throw Error('Voice requires HTTPS and a trusted certificate');
  if (gmPort && !speech && !narration) throw Error('GM voice requires a speech or narration port');
  const extra=gmPort?{gmPort}:{};
  if (speech) return {mode:'local', port:speech,...extra};
  if (narration) return {mode:'dictation', port:narration,...extra};
  return null;
}

export class CampaignVoice {
  #pages=new Map();
  #busy=false;
  constructor(port, mode='local', gmPort) {
    check(/^\d+$/.test(port) && Number(port)>=1024 && Number(port)<=65535);
    if (gmPort!==undefined) check(/^\d+$/.test(gmPort) && Number(gmPort)>=1024 && Number(gmPort)<=65535 && Number(gmPort)!==Number(port));
    check(['local','dictation'].includes(mode));
    this.mode=mode;
    this.port=Number(port);
    this.gmPort=gmPort===undefined?null:Number(gmPort);
  }
  observe(token,result) {
    if (!token || result.status!==200) return;
    const v=result.view, key=identify(token);
    // Invalidate first: a rejected projection cannot leave the previous seat's speech reachable.
    this.#pages.get(key)?.cancel.abort();
    this.#pages.delete(key);
    let page;
    try {
      page={id:[result.gameId??'-',v?.revision??0,v?.seat??'-'].join('/'),
        disabled:v?.phase==='HANDOFF',cancel:new AbortController(),names:speechNames(v),
        RU:russianCombatSpeech(v,sharedNarration(v,'RU')),EN:sharedNarration(v,'EN')};
    } catch {
      const error=operatorError(503,'INVALID_DATA');
      operatorFailure('TTS','REQUEST',error);
      throw error;
    }
    if (this.#pages.size>=32) {
      const oldest=this.#pages.keys().next().value;
      this.#pages.get(oldest).cancel.abort();this.#pages.delete(oldest);
    }
    this.#pages.set(key,page);
  }
  request(token,req,signal) {
    return loggedOperation(req.url==='/api/voice/stt'?'STT':'TTS','REQUEST',
      ()=>this.#request(token,req,signal),signal);
  }
  async #request(token,req,signal) {
    const sample=req.url==='/api/voice/sample';
    check(sample || req.url==='/api/voice/tts' || (this.mode==='local' && req.url==='/api/voice/stt'),403);
    check(token,403);
    const key=identify(token), page=this.#pages.get(key);
    check(page && !page.disabled && page.id===req.headers['x-table-view'],409);
    const locale=req.headers['x-speech-locale'];
    check(['ru-RU','en-US'].includes(locale));
    check(!this.#busy,429);
    const tts=sample || req.url==='/api/voice/tts';
    const variant=req.headers['x-voice-variant']??'first';
    check(['first','second'].includes(variant));
    const premium=tts && locale==='ru-RU' && variant==='first' && this.gmPort!==null;
    if (sample) check(page.id==='-/0/-',409);
    const mime=req.headers['content-type']?.split(';')[0].trim().toLowerCase();
    check(tts?mime==='application/json':['audio/mp4','audio/webm','audio/ogg','audio/wav','audio/x-wav'].includes(mime));
    const clip=await readClip(req,tts?32:maxClip);
    check(this.#pages.get(key)===page,409);
    check(!this.#busy,429);
    const parts=sample?[locale==='ru-RU'?'Зажгите свет над столом. Впереди ваша история. Хорошо ли меня слышно?':
      'Light the lantern above the table. Your story is about to begin. Can you hear me clearly?']:
      tts?(premium?premiumNarrationParts:narrationParts)(page[locale==='ru-RU'?'RU':'EN']):[];
    const index=req.headers['x-voice-part']??'0';
    if (tts) {
      check(clip.toString()==='{}');
      check(/^(?:0|[1-9]\d?)$/.test(index) && Number(index)<parts.length,422);
    }
    this.#busy=true;
    try {
      const body=tts?JSON.stringify({text:parts[Number(index)],locale,speaker:variant==='second'?'npc':'gm'}):clip;
      const response=await forward(premium?this.gmPort:this.port,tts?'tts':'stt',locale,body,
        premium?AbortSignal.any([signal,page.cancel.signal]):signal,page.names);
      check(this.#pages.get(key)===page,409);
      return tts?[...response,parts.length]:response;
    } catch(error) {
      check(this.#pages.get(key)===page,409);
      throw error;
    } finally {this.#busy=false;}
  }
}
