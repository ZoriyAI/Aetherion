import {tableText} from './shared-locale.js';

/** Compose one public utterance per snapshot transition. Private replies never
 * enter this function. A durable public sequence permits an unseen committed
 * GM event on resume while an already-dispatched event is never restarted. */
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
   append(ui('ReactionWindow'));
   if(Number.isFinite(reaction.expires_at_ms))append(ui('SecondsCount',{Count:Math.max(0,Math.ceil((reaction.expires_at_ms-now)/1000))}));
   const choices=reaction.options.filter(option=>option.id!=='decline');
   append(ui('RespondPrompt',{HeroName:target.hero_name}));
   if(choices.length===1){
    const choice=choices[0];
    if(choice.uiKey==='DeflectAttacksReaction')append(ui('DeflectAttacksReaction',choice.uiArgs));
    else if(choice.uiKey==='DeflectRedirectTarget')append(ui('DeflectRedirectTarget',choice.uiArgs));
    else append(choice.label);
   }else if(choices.length>1)append(ui('OptionsCount',{Count:choices.length}));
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
