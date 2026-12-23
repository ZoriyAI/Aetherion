import {tableText} from './shared-locale.js';

/** Compose one public utterance per snapshot transition. Private replies never
 * enter this function. A durable public sequence permits an unseen committed
 * GM event on resume while an already-completed event is never restarted. */
export function sharedNarration(room,previous,locale,{resumed=false,now=Date.now(),lastNarrationSeq=NaN}={}){
 const ui=(key,args={})=>tableText(locale,key,args);
 const actor=room.seats?.find(seat=>seat.player_id===room.turn_floor);
 const reaction=room.reactions?.[0],oldReaction=previous?.reactions?.[0];
 const newReaction=!!reaction&&(!oldReaction||reaction.window_id!==oldReaction.window_id||reaction.seat!==oldReaction.seat);
 const newTurn=!!actor&&(!previous||room.turn_floor!==previous.turn_floor||room.combat?.turn!==previous.combat?.turn||room.phase!==previous.phase);
 const lines=[],append=line=>{if(typeof line==='string'&&line.trim()&&!lines.includes(line.trim()))lines.push(line.trim());};
 const validSeq=value=>Number.isSafeInteger(value)&&value>=0;
 const sequence=validSeq(room.narration_seq)?room.narration_seq:null;
 const priorSequence=validSeq(lastNarrationSeq)?lastNarrationSeq:validSeq(previous?.narration_seq)?previous.narration_seq:0;
 const newNarration=sequence!==null?sequence>priorSequence:!resumed&&room.gm!==previous?.gm;
 if(resumed)append(ui('PartyConnected'));
 if(newNarration)append(room.gm);
 let chimeSeat=null;
 if(reaction&&(resumed||newReaction)){
  const target=room.seats?.find(seat=>seat.seat_index===reaction.seat);
  if(target){
   if(resumed&&actor)append(ui('TurnSpoken',{HeroName:actor.hero_name}));
   append(ui(reaction.trigger==='divine_smite'?'DivineSmiteDecisionTitle':reaction.trigger==='sneak_attack'?'SneakAttackDecisionTitle':'ReactionWindow'));
   if(Number.isFinite(reaction.expires_at_ms))append(ui('SecondsCount',{Count:Math.max(0,Math.ceil((reaction.expires_at_ms-now)/1000))}));
   const choices=reaction.options.filter(option=>option.id!=='decline');
   if(['sneak_attack','divine_smite'].includes(reaction.trigger)){
    append(ui('DecisionBelongsToSeat',{SeatIndex:reaction.seat}));
    append(ui(reaction.trigger==='divine_smite'?'DivineSmiteHelp':'SneakAttackHelp'));
   }else append(ui('RespondPrompt',{HeroName:target.hero_name}));
   if(choices.length===1){
    const choice=choices[0];
    if(['DivineSmiteFree','DivineSmiteSlot','DivineSmitePact'].includes(choice.uiKey))append(ui(choice.uiKey,choice.uiArgs));
    else if(choice.uiKey==='SneakAttackUse')append(ui('SneakAttackUse',choice.uiArgs));
    else if(choice.uiKey==='DeflectAttacksReaction')append(ui('DeflectAttacksReaction',choice.uiArgs));
    else if(choice.uiKey==='DeflectRedirectTarget')append(ui('DeflectRedirectTarget',choice.uiArgs));
    else append(choice.label);
   }else if(choices.length>1)append(ui('OptionsCount',{Count:choices.length}));
   if(reaction.trigger==='divine_smite')append(ui('DivineSmiteDecline'));
   if(reaction.trigger==='sneak_attack')append(ui('SneakAttackDecline'));
   chimeSeat=reaction.seat;
  }
 }else if(actor&&(resumed||newTurn)&&room.phase!=='lobby'){
  append(ui('TurnSpoken',{HeroName:actor.hero_name}));
  const move=room.combat?.participants?.find(participant=>participant.id===actor.player_id)?.movementLeft;
  if(Number.isFinite(move)&&move>=0)append(ui('MovementAvailable',{Count:move}));
  chimeSeat=actor.seat_index;
 }
 return {text:lines.join(' '),chimeSeat,narrationSeq:newNarration?sequence:null};
}

/** Volatile public speech only. Receipt, dispatch and natural-end completion are
 * separate; the caller persists only onComplete's numeric sequence. Context is
 * the exact identity/socket/locale captured when the public cue was received. */
export function createSharedNarrationPlayback({speak,stop,canPlay,onComplete,onError=()=>{}}){
 let generation=0,current=null,queue=[],received=null,dispatched=null,completed=null;
 const valid=value=>Number.isSafeInteger(value)&&value>=0;
 function cancel(){
  generation++;current=null;queue=[];received=dispatched=completed=null;stop();
 }
 async function drain(){
  if(current||!queue.length)return;
  const item=queue.shift(),token=generation;
  if(!canPlay(item.context)){queue=[];return;}
  current=item;dispatched=item.cue.narrationSeq;
  let ok=false;
  try{ok=await speak(item.cue.text,item.context);}catch(error){if(token===generation&&current===item&&canPlay(item.context))onError(error);}
  if(token!==generation||current!==item)return;
  current=null;
  if(ok!==true||!canPlay(item.context)){queue=[];return;}
  if(valid(item.cue.narrationSeq)){
   completed=item.cue.narrationSeq;onComplete(completed,item.context);
  }
  void drain();
 }
 function offer(cue,context){
  const seq=cue.narrationSeq;
  const stale=valid(seq)&&received!==null&&seq<received;
  if(valid(seq))received=received===null?seq:Math.max(received,seq);
  if(stale||!cue.text||!canPlay(context))return false;
  // Repeated ROOM_SYNC during synthesis/playback cannot restart the source.
  if(valid(seq)&&((valid(completed)&&seq<=completed)||current?.cue.narrationSeq===seq||queue.some(item=>item.cue.narrationSeq===seq)))return false;
  queue.push({cue,context});void drain();return true;
 }
 return {offer,cancel,getState:()=>({receivedNarrationSeq:received,dispatchedNarrationSeq:dispatched,completedNarrationSeq:completed})};
}
