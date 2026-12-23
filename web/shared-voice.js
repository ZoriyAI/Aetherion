import {tableText} from './shared-locale.js'
import {createVoice} from './voice.js';

/** Per-attempt ownership over the existing local voice transport. Nothing is
 * recorded until start(); text is a transcript for review, never a game action.
 * Seat 0 is the leader; seats 1..4 belong to players.
 * @param {{onText?:(seat:number,text:string)=>void,onError?:(message:string)=>void,onLevel?:(level:number)=>void,onSpectrum?:(value:any)=>void,onPhase?:(phase:string,seat:number|null)=>void}} callbacks
 * @param {{createTransport?:(callbacks:any)=>any,document?:any,window?:any}} dependencies
 */
export function createSharedVoice({onText=()=>{},onError=()=>{},onLevel=()=>{},onSpectrum=()=>{},onPhase=()=>{}}={}, {createTransport=createVoice,document:doc=globalThis.document,window:win=globalThis.window}={}){
 let current=null,phase='idle',destroyed=false;
 const validSeat=seat=>{if(!Number.isInteger(seat)||seat<0||seat>4)throw new RangeError('Voice seat must be 0 (leader) or 1..4');};
 const validLocale=locale=>{if(!['ru-RU','en-US'].includes(locale))throw new TypeError('Unsupported voice locale');};
 const owns=op=>!destroyed&&current===op;
 function publish(next,seat=null){phase=next;onPhase(next,seat);}
 function dispose(op){op.cancelled?.(false);if(op.unbind){const unbind=op.unbind;op.unbind=null;unbind();}else op.voice?.stop();}
 function finish(op){
  if(current!==op)return;
  current=null;dispose(op);onLevel(0);publish('idle');
 }
 function cancel(seat){
  if(seat!==undefined){validSeat(seat);if(!current||current.seat!==seat)return false;}
  const op=current;current=null;
  if(op)dispose(op);
  onLevel(0);publish('idle');return !!op;
 }
 function fail(op,message){if(!owns(op))return;finish(op);onError(message);}
 function unavailable(locale){return tableText(locale,'LocalVoiceUnavailable')}
 // The transport intentionally exposes bind() rather than raw microphone methods.
 // A detached button exercises that public interface without mounting extra UI.
 function key(op,type){
  const ControlEvent=win?.Event||globalThis.Event,event=new ControlEvent(type,{cancelable:true});
  Object.defineProperties(event,{code:{value:'Space'},repeat:{value:false}});
  op.button.dispatchEvent(event);
 }
 function operation(mode,seat,locale){
  if(!doc?.createElement)throw new Error(unavailable(locale));
  const op={mode,seat,locale,held:mode==='capture',begun:false,listened:false,voice:null,button:null,unbind:null,ready:null};
  op.cancellation=new Promise(resolve=>{op.cancelled=resolve;});
  current=op;
  op.voice=createTransport({
   onText(text){
    if(!owns(op)||op.mode!=='capture'||op.held)return;
    const value=typeof text==='string'?text.trim():'';
    if(!value)return;
    const owner=op.seat;finish(op);onText(owner,value);
   },
   onError(message){fail(op,message);},
   onLevel(level){if(owns(op))onLevel(level);},
   onSpectrum(value){if(owns(op))onSpectrum(value);},
   onState(state){
    if(!owns(op))return;
    const next=state.state;
    // bind(), locale changes and readiness can publish idle before the press.
    if(next==='idle'&&!op.begun)return;
    if(['starting','listening','processing','speaking'].includes(next))op.begun=true;
    if(next==='listening')op.listened=true;
    if(next==='processing'&&op.mode==='capture'&&op.listened)op.held=false;
    if(next==='idle'){
     // Narration owns its lifetime through the explicit natural-end result.
     // An idle notification precedes that promise and is not an acknowledgement.
     if(op.mode==='narration')return;
     // createVoice publishes idle immediately before its final text/error callback.
     // Preserve seat ownership through that callback; empty recordings still unlock.
     queueMicrotask(()=>{if(owns(op))finish(op);});
     return;
    }
    publish(next,op.seat);
   }
  });
  op.voice.setLocale(locale);
  op.button=doc.createElement('button');op.unbind=op.voice.bind(op.button);
  op.ready=Promise.resolve(op.voice.setLocal('/audio'));
  return op;
 }
 function start(seat,locale='ru-RU'){
  validSeat(seat);validLocale(locale);
  if(destroyed||current?.mode==='capture')return false;
  // Invalidate and silence narration synchronously, before local readiness or capture.
  cancel();
  let op;
  try{op=operation('capture',seat,locale);publish('starting',seat);}
  catch(error){cancel();onError(error.message);return false;}
  void op.ready.then(ready=>{
   if(!owns(op)||!op.held)return;
   if(!ready){fail(op,unavailable(locale));return;}
   key(op,'keydown');
  }).catch(error=>fail(op,error.message||unavailable(locale)));
  return true;
 }
 function release(seat){
  validSeat(seat);
  const op=current;
  if(!op||op.mode!=='capture'||op.seat!==seat||!op.held)return false;
  op.held=false;
  // Permission/readiness cannot be allowed to open a microphone after release.
  if(!op.listened){finish(op);return true;}
  key(op,'keyup');return true;
 }
 async function speak(text,locale='ru-RU'){
  validLocale(locale);
  if(destroyed||current?.mode==='capture')return false;
  cancel();let op;
  try{
   op=operation('narration',null,locale);
   if(!await Promise.race([op.ready,op.cancellation])){if(owns(op))fail(op,unavailable(locale));return false;}
   if(!owns(op))return false;
   const completed=await Promise.race([op.voice.speak(text),op.cancellation]);
   if(!owns(op))return false;
   finish(op);
   return completed===true;
  }catch(error){if(op)fail(op,error.message||unavailable(locale));else{cancel();onError(error.message);}return false;}
 }
 const hidden=()=>{if(doc?.hidden)cancel();},pagehide=()=>cancel();
 doc?.addEventListener?.('visibilitychange',hidden);win?.addEventListener?.('pagehide',pagehide);
 function destroy(){if(destroyed)return;cancel();destroyed=true;doc?.removeEventListener?.('visibilitychange',hidden);win?.removeEventListener?.('pagehide',pagehide);}
 return {start,release,cancel,speak,stop:()=>cancel(),getState:()=>({seat:current?.seat??null,phase,held:current?.held??false}),destroy};
}
