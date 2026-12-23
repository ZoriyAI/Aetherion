import {tablePanelMarkup} from './s4-panel.js'
import {tableText} from './shared-locale.js'
import {pickSpokenClass} from './spoken-class.js'
import {aimHandoff} from './tabletop.js'
import {render} from './shared-render.js'
import {mountSharedStage} from './shared-stage.js'
import {mountKeeper} from './keeper.js'
import {mountDice} from './dice.js'
import {publicSharedDiceResults} from './dice-polyhedra.js'
import {createSharedVoice} from './shared-voice.js'
import {createSharedPrivacy} from './shared-privacy.js'
import {sharedNarration,createSharedNarrationPlayback} from './shared-narration.js'

const $=s=>document.querySelector(s)
const storageKey='aetherion.shared.v16'
const get=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}}
const save=(key,v)=>{try{localStorage.setItem(key,JSON.stringify(v));return true}catch{return false}}
const prior=get(storageKey,[])
let identity=null,connection=null,request=null,reconnectTimer,commandTimer,keeper,stage,disposeDice,lastDie,audio
let captured=null,transcriptSeat=0,transcriptTimer,affirm=null
const privacy=createSharedPrivacy()
const draft={}
// A shared device has one visible editor, but every player owns an unsent draft.
const intentDrafts=new Map()
const m={pane:'',stage:'world',room:null,count:Math.max(1,Math.min(4,Number(new URLSearchParams(location.search).get('seats'))||4)),seat:1,
 locale:get('aetherion.language','ru-RU')==='en-US'?'en-US':'ru-RU',
 world:{setting:'steampunk',worldPrompt:'',lines:'',veils:'',startLevel:1,strictDnd2024:true,reactionSeconds:0},
 resume:prior.length>0,voice:get('aetherion.shared.sound',true),rotated:false,transcript:'',armed:null,busy:false,hero:{},
 get draftText(){return intentDrafts.get(this.seat)??''},
 set draftText(text){intentDrafts.set(this.seat,text)}}
const ui=(key,args)=>tableText(m.locale,key,args)
const button=(cmd,index)=>$('[data-cmd="'+cmd+'"]'+(index===undefined?'':'[data-seat="'+index+'"]'))
const member=index=>m.room?.seats.find(x=>x.seat_index===index)
const active=()=>m.room?.seats.find(x=>x.player_id===m.room.turn_floor)
function notice(message=''){
 const el=$('#notice');el.hidden=!message;el.textContent=message
}
const voice=createSharedVoice({
 onText(index,text){
  if(privacy.seat!==null||document.hidden||m.armed||m.busy)return
  if(m.stage==='play'&&m.room?.strictDnd2024===true&&m.room.phase==='combat'&&active()?.seat_index===index&&!m.room.plans.length&&!m.room.reactions.length){
   selectSeat(index);m.draftText=text.slice(0,500)
   send('TABLE_PROPOSE',{text:m.draftText,intent_mode:'declaration'});return
  }
  readDraft();m.transcript=text;transcriptSeat=index
  clearTimeout(transcriptTimer);draw()
  $('#transcript')?.scrollIntoView({block:'nearest'})
  // Review never submits a roll. After the grace period, fill an editable field.
  transcriptTimer=setTimeout(applyTranscript,1500)
 },
 onPhase(phase,index){
  document.body.dataset.voicePhase=phase
  for(const el of document.querySelectorAll('[data-cmd="ptt"]'))el.dataset.recording=String(Number(el.dataset.seat)===index&&phase==='listening')
  if(phase==='listening')notice(ui('ListeningNotice'))
  else if(phase==='thinking'||phase==='processing')notice(ui('TranscribingNotice'))
  else if(phase==='idle')notice()
  keeper?.phase(phase==='speaking'?'speaking':(phase==='thinking'||phase==='processing')?'thinking':phase==='idle'?'idle':'listening')
 },
 onLevel:v=>keeper?.level(v),onSpectrum:v=>{if(v?.bins)keeper?.spectrum(v)},
 onError:()=>notice(ui('VoiceUnavailable'))
})
function say(text){
 if(!text||!m.voice||document.hidden||privacy.seat!==null||captured||m.transcript)return
 return voice.speak(text,m.locale)
}
const narration=createSharedNarrationPlayback({
 speak:(text,context)=>voice.speak(text,context.locale),stop:()=>voice.stop(),
 canPlay:context=>identity===context.identity&&identity?.campaign===context.campaign&&identity?.player===context.player&&connection===context.socket&&
  connection?.readyState===WebSocket.OPEN&&m.locale===context.locale&&m.voice&&!document.hidden&&privacy.seat===null&&!captured&&!m.transcript,
 onComplete:(seq,context)=>rememberNarration(seq,context),onError:()=>notice(ui('VoiceUnavailable'))
})
function stopNarration(){narration.cancel()}
const narrationContext=()=>({identity,campaign:identity?.campaign,player:identity?.player,socket:connection,locale:m.locale})
function chime(seat){
 if(!m.voice||!seat||!audio||audio.state!=='running'||document.hidden||privacy.seat!==null)return
 const now=audio.currentTime,osc=audio.createOscillator(),gain=audio.createGain()
 osc.frequency.value=[0,392,493.88,587.33,659.25][seat]
 gain.gain.setValueAtTime(0,now);gain.gain.linearRampToValueAtTime(.055,now+.016);gain.gain.exponentialRampToValueAtTime(.0001,now+.55)
 osc.connect(gain).connect(audio.destination);osc.start(now);osc.stop(now+.56)
}
function preloadAudio(){
 if(!m.voice)return
 try{audio??=new AudioContext();if(audio.state==='suspended')void audio.resume().catch(()=>{})}catch{}
}
function draw(){
 document.documentElement.lang=m.locale.slice(0,2)
 document.body.dataset.stage=m.stage
 document.title='AETHERION · '+ui('SharedTable')
 $('.shared-footer a').textContent=ui('DifferentDevices')
 $('#voice-toggle').setAttribute('aria-label',ui('VoiceToggle'))
 $('#rotate-toggle').setAttribute('aria-label',ui('RotateSeat'))
 $('.shared-home').setAttribute('aria-label',ui('Home'))
 $('.shared-theatre').setAttribute('aria-label',ui('GmAndDice'))
 $('.shared-arena-case').setAttribute('aria-label',ui('SharedTable'))
 render(m)
 $('#voice-toggle')?.setAttribute('aria-pressed',String(m.voice))
 $('#rotate-toggle')?.setAttribute('aria-pressed',String(m.rotated))
 const modal=$('.shared-confirm')
 if(modal){for(const el of $('#content').children)el.inert=!el.contains(modal);modal.focus({preventScroll:true})}
 if(m.stage==='play'){
  try{
   stage??=mountSharedStage($('#arena'))
   stage.update(m.room)
   $('#arena').removeAttribute('data-fallback')
  }catch(error){
   $('#arena').dataset.fallback='true'
   console.warn('Table stage unavailable',error?.name)
  }
  const combatRoll=m.room.combat?.lastRoll,roll=combatRoll??m.room.last_public_roll
  const fingerprint=JSON.stringify(roll??null)
  if(!disposeDice||lastDie!==fingerprint){
   lastDie=fingerprint
   disposeDice?.()
   // No fabricated random result: until the first check the idle die is decorative.
   const faces=combatRoll?.face??roll?.faces??null
   const values=publicSharedDiceResults(combatRoll,roll)
   try{
    disposeDice=mountDice($('#dice'),values,()=>{},(p,done)=>{
     keeper?.diceTarget(done?null:{x:p.x*.36,y:-.85+p.y*.3,z:2+p.z*.12})
     if(done&&faces)keeper?.diceResult(Array.isArray(faces)?Math.max(...faces):faces)
    })
    if(!values){const el=$('#dice canvas');if(el){el.inert=true;el.setAttribute('aria-hidden','true');el.style.pointerEvents='none'}}
   }catch{$('#dice').textContent=faces?String(faces):'d20'}
  }
 }
}
function readDraft(){
 if($('#world-form')){
  const form=$('#world-form'),data=new FormData(form)
  m.world={...m.world,...Object.fromEntries(data),strictDnd2024:data.has('strictDnd2024'),
   startLevel:Number(data.get('startLevel')||1),reactionSeconds:Number(data.get('reactionSeconds')??0)}
 }
 if($('#hero-form')){m.hero=Object.fromEntries(new FormData($('#hero-form')));draft[m.seat]=m.hero}
 if($('#intent-form'))m.draftText=String(new FormData($('#intent-form')).get('text')??'')
}
function selectSeat(index){
 if(!member(index))return
 m.seat=index
 if(m.stage!=='heroes')return
 const seat=member(index),w=m.room.world
 m.hero=draft[index]??{playerRealName:seat.player_name||'',heroName:seat.hero_name||'',classId:seat.class_id||w.classes[0].id,
  speciesId:seat.species_id||w.species[0].id,backgroundId:seat.background_id||w.backgrounds[0].id}
}
function clearTranscript(){
 clearTimeout(transcriptTimer);m.transcript='';transcriptSeat=0
}
function applyTranscript(){
 if(!m.transcript)return
 const text=m.transcript,index=transcriptSeat
 clearTranscript()
 if(m.stage==='world'&&index===0){m.world.worldPrompt=text.slice(0,1200);notice(ui('VoiceDraftHint'))}
 if(m.stage==='heroes'&&member(index)){
  selectSeat(index)
  // A first-person action, such as “Я не хочу”, must never become a player's name.
  const speaker=text.match(/(?:^|\s)(?:меня зовут|мо[её] имя|my name is)\s+([\p{L}’'-]+)/iu) ??
   text.match(/^(?:я|i am)\s+([\p{L}’'-]+)(?=\s*[,.;!]|$)/iu)
  const hero=text.match(/(?:м(?:ой|оя)\s+)?(?:герой|героиня|персонаж|character|hero)(?:а зовут|а| зовут| is| —| -)?\s+([\p{L}’'-]+)/iu)
  let clarify=false
  const cls=pickSpokenClass(text,m.room.world.classes,()=>{clarify=true})
  m.hero={...m.hero,...(speaker?{playerRealName:speaker[1]}:{}),...(hero?{heroName:hero[1]}:{}),...(cls?{classId:cls.id}:{})}
  draft[index]=m.hero
  notice(ui(clarify?'ClassClarify':'CheckHeroBeforeConfirm'))
 }
 if(m.stage==='play'&&member(index)){selectSeat(index);m.pane='text';m.draftText=text.slice(0,500);notice(ui('VoiceDraftHint'))}
 draw()
 const target=m.stage==='play'?'#intent-form':m.stage==='world'?'#world-form':'#hero-form'
 $(target)?.scrollIntoView({block:'nearest'})
}
function handoff(prev,resumed=false){
 // The legacy narrationSeq field acknowledged dispatch, so it is deliberately
 // not a completion baseline. Replay the current unconfirmed event once.
 const last=identity?.completedNarrationSeq;
 const cue=sharedNarration(m.room,prev,m.locale,{resumed,lastNarrationSeq:Number.isSafeInteger(last)&&last>=0?last:0});
 if(cue.chimeSeat)chime(cue.chimeSeat);
 narration.offer(cue,narrationContext());
}
// This cursor acknowledges the natural end of local audio playback.
// It survives a page/socket restart and contains no narration or private body.
function rememberNarration(seq,context){
 if(identity!==context.identity||connection!==context.socket||identity?.campaign!==context.campaign||identity?.player!==context.player||!identity?.token||!Number.isSafeInteger(seq)||seq<0)return
 const previous=Number.isSafeInteger(identity.completedNarrationSeq)&&identity.completedNarrationSeq>=0?identity.completedNarrationSeq:-1
 if(seq<=previous)return
 identity.completedNarrationSeq=seq;storeSeat(identity.token)
}
function storeSeat(token){
 identity.token=token
 const list=[identity,...get(storageKey,[]).filter(x=>x.campaign!==identity.campaign)]
 if(!save(storageKey,list))notice(ui('AccessNotSaved'))
 m.resume=true
}
function endCommand(){
 const req=request;request=null;m.busy=false;clearTimeout(commandTimer);return req
}
function disconnect(){
 cancelCapture();stopNarration();conceal()
 clearTimeout(reconnectTimer);endCommand()
 const old=connection;connection=null;old?.close()
}
function connect(start){
 disconnect()
 const ws=connection=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/play')
 m.busy=true;draw()
 ws.onmessage=e=>{
  if(ws!==connection)return
  const packet=JSON.parse(e.data)
  if(packet.type==='HELLO'){m.busy=false;start();return}
  if(packet.type==='DRAFT_UPDATED'&&packet.campaign_id===identity?.campaign&&packet.turn_id===request?.turn_id){storeSeat(packet.seat_token);return}
  if(packet.type==='ERROR'){
   if(request&&request.turn_id!==packet.turn_id)return
   endCommand();draw()
   const msg={srd_snapshot_mismatch:ui('SrdSnapshotMismatch'),seat_denied:ui('SeatResumeFailed'),not_your_turn:ui('AnotherHeroTurn'),proposal:ui('ResolveProposalFirst'),window_closed:ui('ReactionWindowClosed'),character_choice:ui('CheckHeroFields')}
   notice(msg[packet.code]??ui('ChoiceFailed'));return
  }
  if(packet.campaign_id!==identity?.campaign)return
  if(packet.type==='PRIVATE_INFO'){
   if(request?.type!=='PRIVATE_REVEAL'||packet.turn_id!==request.turn_id)return
   endCommand()
   if(panelRequest===packet.turn_id){
    panelRequest=null
    if(packet.seat_index===privacy.seat&&packet.state_version===m.room.state_version&&$('#curtain').open&&!document.hidden)showDecision(packet)
    else conceal()
    return
   }
   const lines=privacy.accept(packet)
   if(lines&&$('#curtain').open&&!document.hidden)reveal(lines)
   return
  }
  if(packet.type!=='ROOM_SYNC'||packet.table_mode!=='shared_device'||packet.player_id!==identity?.player)return
  const req=packet.turn_id&&packet.turn_id===request?.turn_id?endCommand():null
  const prev=m.room
  if(prev&&packet.state_version<prev.state_version)return
  if(captured)cancelCapture()
  if(prev?.phase!==packet.phase||packet.reactions?.length||packet.plans?.length)clearTranscript()
  if(m.armed)disarm()
  if(privacy.seat!==null)conceal()
  if(prev?.turn_floor!==packet.turn_floor||prev?.panels?.market?.nodeId!==packet.panels?.market?.nodeId)m.s4Product=null
  m.count=packet.player_count;m.room=packet
  m.stage=packet.phase==='lobby'?'heroes':'play'
  m.world={...m.world,setting:packet.world.setting,worldPrompt:packet.world.prompt,strictDnd2024:packet.strictDnd2024,
   startLevel:packet.startLevel,reactionSeconds:packet.reaction_seconds}
  const ready=packet.seats.find(s=>!s.ready)
  if(m.stage==='heroes'){
   if(req?.type==='SEAT_READY'&&packet.result==='ok')draft[m.seat]=undefined
   selectSeat(ready?.seat_index??m.seat)
  }else{
   if(prev?.phase!==packet.phase)intentDrafts.clear()
   if(packet.plans.length||packet.reactions.length||prev?.phase!==packet.phase||prev?.turn_floor!==packet.turn_floor)m.pane=''
   if(req?.type==='TABLE_PROPOSE'&&packet.result==='ok')intentDrafts.set(req.seat_index,'')
   if(packet.phase==='combat'||prev?.turn_floor!==packet.turn_floor||!member(m.seat))selectSeat(active()?.seat_index??packet.reactions[0]?.seat??1)
  }
  draw()
  if(!prev||prev.phase!==packet.phase)scrollTo({top:0,behavior:'instant'})
  handoff(prev,req?.type==='SEAT_RESUME')
  if(packet.result==='stale')notice(ui('TableChanged'))
  if(packet.plans.length&&req&&['TABLE_ACTION','TABLE_PROPOSE'].includes(req.type))scrollTo({top:0,behavior:'instant'})
  if(packet.reactions.length&&!prev?.reactions?.length)scrollTo({top:0,behavior:'instant'})
 }
 ws.onclose=()=>{
  if(ws!==connection)return
  cancelCapture();stopNarration();conceal();endCommand();draw()
  if(identity?.token){
   notice(ui('Reconnecting'))
   reconnectTimer=setTimeout(()=>connect(()=>send('SEAT_RESUME')),1100)
  }else notice(ui('CreateTableUnavailable'))
 }
}
function send(type,body={}){
 if(request||connection?.readyState!==WebSocket.OPEN||!identity)return
 const packet={type,locale:m.locale,campaign_id:identity.campaign,player_id:identity.player,turn_id:crypto.randomUUID(),
  state_version:m.room?.state_version??0,geometry_digest:m.room?.combat?.tacticalScene?.tacticalLock?.geometry_digest,seat_token:identity.token,seat_index:m.seat,...body}
 request=packet;m.busy=true;notice()
 if(type!=='PRIVATE_REVEAL')draw()
 commandTimer=setTimeout(()=>{if(request===packet)connection?.close()},45000)
 connection.send(JSON.stringify(packet))
 return packet
}
function newWorld(){
 disconnect();stopNarration();clearTranscript();disarm();conceal();identity=null
 m.stage='world';m.pane='';m.room=null;m.seat=1;m.hero={};intentDrafts.clear();m.rotated=false
 for(let i=1;i<=4;i++)draft[i]=undefined
 lastDie=undefined;disposeDice?.();disposeDice=null;stage?.dispose();stage=null
 notice();draw()
}
function create(){
 identity={campaign:crypto.randomUUID(),player:crypto.randomUUID()}
 connect(()=>send('SESSION_CREATE',{table_mode:'shared_device',player_count:m.count,reaction_seconds:m.world.reactionSeconds,
  config:{...m.world,worldFirst:true,locale:m.locale,tone:m.world.setting,scope:'campaign',archetype:'SPECIALIST',heroName:''}}))
}
function resume(){
 identity=get(storageKey,[])[0]
 if(identity?.token)connect(()=>send('SEAT_RESUME'))
}
function arm(label,detail,callback,seat=m.seat){
 m.armed={label,detail,seat};affirm=callback;draw()
}
function disarm(){affirm=null;m.armed=null}
function curtainButton(cmd,label){
 const el=document.createElement('button');el.type='button';el.dataset.cmd=cmd;el.textContent=label;return el
}
function curtainText(tag,line){const el=document.createElement(tag);el.textContent=line;return el}
function secret(index){
 const target=member(index);if(!target)return
 cancelCapture();stopNarration();clearTranscript();privacy.open(index)
 const el=$('#curtain'),body=document.createElement('div');body.dataset.privateBody=''
 const revealButton=curtainButton('reveal-secret',ui('SharedHoldToReveal'))
 revealButton.setAttribute('aria-pressed','false');revealButton.title=ui('OpenCurtain');revealButton.style.touchAction='none'
 const hint=curtainText('p',ui('SharedHoldToRevealHint'));hint.id='private-hold-hint';revealButton.setAttribute('aria-describedby',hint.id)
 el.replaceChildren(curtainText('p',ui('PrivateCurtainHandover',{PlayerName:target.player_name||ui('PlayerNumber',{SeatIndex:index})})),curtainText('h2',ui('PrivateCurtainTitle',{HeroName:target.hero_name})),
  curtainText('p',ui('PrivateCurtainHint')),hint,revealButton,body,curtainButton('hide-secret',ui('ReturnToTable')))
 el.showModal();revealButton.focus()
}
function reveal(lines){
 const el=$('#curtain');el.querySelector('h2').textContent=member(privacy.seat)?.hero_name??''
 el.querySelector('[data-private-body]').replaceChildren(...lines.map(line=>curtainText('p',line)))
 button('hide-secret').textContent=ui('CloseCurtain')
}
// One private handoff per server version. No private content enters room state,
 // storage, messages or speech. Dropping focus, reconnect or an update erases it.
let panelRequest=null
function handOver(){
 const index=m.room?.panel_seat
 if(!index||m.busy||captured||document.hidden||privacy.seat!==null)return
 stopNarration()
 const dialog=$('#curtain')
 privacy.open(index)
 dialog.classList.add('s4-curtain')
 dialog.replaceChildren(curtainText('h2',member(index)?.hero_name),curtainButton('hide-secret',ui('ReturnToTable')))
 dialog.showModal()
 const packet=send('PRIVATE_REVEAL',{seat_index:index,mode:'decision'})
 if(!packet){conceal();return}
 panelRequest=packet.turn_id
}
function showDecision(packet){
 const dialog=$('#curtain'),body=document.createElement('div')
 const renderChoices=product=>{
  body.innerHTML=tablePanelMarkup(m.locale,packet.panels,{actions:packet.panelActions,product})
  if(!body.textContent)body.append(curtainText('p',ui('ActionUnavailable')))
 }
 renderChoices(m.s4Product)
 body.onclick=e=>{
  const button=e.target.closest('button[data-s4-choice]')
  if(!button||button.disabled||!dialog.open||packet.state_version!==m.room?.state_version||privacy.seat!==packet.seat_index)return
  const id=button.dataset.s4Choice,w=packet.panels?.decision
  if(id.startsWith('inspect:')){renderChoices(id.slice(8));return}
  if(w&&!w.choices.some(c=>c.id===id))return
  const seat_index=packet.seat_index
  conceal()
  if(w)send('REACTION_DECISION',{seat_index,window_id:w.id,decision:id==='decline'?'decline':'use',action_id:id})
  else send('TABLE_ACTION',{seat_index,action:id,intent_mode:'declaration'})
 }
 dialog.replaceChildren(body,curtainButton('hide-secret',ui('ReturnToTable')))
 dialog.querySelector('button:not(:disabled),summary')?.focus({preventScroll:true})
}
function conceal(){
 panelRequest=null
 if($('#curtain').open)$('#curtain').classList.remove('s4-curtain')
 privacy.close()
 if(request?.type==='PRIVATE_REVEAL')endCommand()
 const el=$('#curtain');el.replaceChildren();if(el.open)el.close()
}
function holdSecret(el,key){
 if(m.busy||captured||document.hidden||!$('#curtain').open||!privacy.hold(key))return false
 stopNarration();el.setAttribute('aria-pressed','true')
 const packet=send('PRIVATE_REVEAL',{seat_index:privacy.seat})
 if(!packet||!privacy.expect(packet.turn_id)){conceal();return false}
 return true
}
function releaseSecret(key){if(privacy.release(key))conceal()}
$('#curtain').addEventListener('cancel',e=>{e.preventDefault();conceal()})
function click(cmd,index,id){
 if(cmd==='hide-secret'){conceal();return}
 if(m.busy||captured)return
 if(m.armed&&!['confirm','cancel'].includes(cmd))return
 if(privacy.seat!==null&&cmd!=='reveal-secret')return
 readDraft();preloadAudio();notice()
 if(m.transcript&&!['apply-transcript','cancel-transcript'].includes(cmd))clearTranscript()
 const room=m.room
 switch(cmd){
  case 'voice':
   m.voice=!m.voice;save('aetherion.shared.sound',m.voice);stopNarration()
   if(m.voice){if(m.room)narration.offer({text:$('#subtitle').textContent,narrationSeq:m.room.narration_seq},narrationContext());else say($('#subtitle').textContent)}
   break
  case 'locale':
   stopNarration()
   m.locale=m.locale==='ru-RU'?'en-US':'ru-RU'
   save('aetherion.language',m.locale)
   if(identity?.token&&connection?.readyState===WebSocket.OPEN){send('SEAT_RESUME');return}
   break
  case 'rotate':m.rotated=!m.rotated;break
  case 'count':m.count=index;break
  case 'world-review':
   if(!$('#world-form').reportValidity()||!m.world.worldPrompt.trim())return
   m.stage='review';say(m.world.worldPrompt);scrollTo({top:0,behavior:'instant'});break
  case 'world-create':create();return
  case 'resume':resume();return
  case 'new':case 'edit-world':newWorld();return
  case 'seat':selectSeat(index);break
  case 'class':m.hero.classId=id;draft[m.seat]=m.hero;break
  case 'ready':
   if(!$('#hero-form').reportValidity())return
   send('SEAT_READY',{hero:m.hero});return
  case 'begin':send('TABLE_START',{seat_index:1});return
  case 'pass':send('FLOOR_PASS',{seat_index:active()?.seat_index,target_player_id:member(index).player_id});return
  case 'propose':
   if(!m.draftText.trim())return
   send('TABLE_PROPOSE',{text:m.draftText.trim(),intent_mode:room.strictDnd2024===true?'declaration':'draft'});return
  case 'action':send('TABLE_ACTION',{seat_index:active()?.seat_index,action:id,intent_mode:room.strictDnd2024===true&&(room.phase==='combat'||/^(?:ritual|mastery|market):/.test(id))?'declaration':'draft'});return
  case 'accept-plan':case 'cancel-plan':send('STAKE_CONFIRM',{seat_index:index,proposal_id:id,accept:cmd==='accept-plan'});return
  case 'react':{
   const w=room.reactions.find(r=>r.seat===index),option=w?.options.find(o=>o.id===id)
   if(!option)return
   const submit=()=>send('REACTION_DECISION',{seat_index:index,window_id:w.window_id,decision:id==='decline'?'decline':'use',action_id:id})
   if(id==='decline')submit()
   else arm(option.label,member(index).hero_name+' · '+ui('ApplyNow'),submit,index)
   return
  }
  case 'decline-all':send('DECLINE_ALL',{seat_index:1,window_id:room.reactions[0]?.window_id});return
  case 'confirm':{const run=affirm;disarm();run?.();return}
  case 'cancel':disarm();break
  case 'secret':secret(index);return
  case 'reveal-secret':return
  case 'cancel-transcript':clearTranscript();break
  case 'apply-transcript':applyTranscript();return
  default:return
 }
 draw()
}
new ResizeObserver(aimHandoff).observe($('.shared-cabinet'))
document.addEventListener('click',e=>{
 const tab=e.target.closest('.grimoire > details > summary')
 if(tab){
  e.preventDefault()
  if(tab.hasAttribute('aria-disabled')||m.busy||m.armed)return
  const selected=tab.parentElement
  m.pane=selected.open?'':selected.dataset.pane
  for(const pane of document.querySelectorAll('.grimoire > details'))pane.open=pane.dataset.pane===m.pane
  if(!m.pane)scrollTo({top:0,behavior:'instant'})
  else{
   tab.closest('.grimoire').scrollIntoView({block:'start'})
   if(m.pane==='text')$('#intent-form textarea')?.focus({preventScroll:true})
  }
  return
 }
 const selection=e.target.closest('[data-s4-choice]')
 if(selection&&!selection.closest('#curtain')&&!m.busy){
  const id=selection.dataset.s4Choice
  if(id==='handover')handOver()
  else if(id.startsWith('inspect:')){m.s4Product=id.slice(8);draw()}
  return
 }
 const el=e.target.closest('button[data-cmd]')
 if(el&&!el.disabled&&el.dataset.cmd!=='ptt')click(el.dataset.cmd,Number(el.dataset.seat),el.dataset.id)
})
document.addEventListener('input',e=>{
 if(e.target.matches('#intent-form [name="text"]'))m.draftText=e.target.value
})
document.addEventListener('submit',e=>{
 e.preventDefault()
 const cmd={'world-form':'world-review','hero-form':'ready','intent-form':'propose'}[e.target.id]
 if(cmd)click(cmd)
})
function press(el,key){
 if(!el||el.disabled||captured||m.busy||m.armed||privacy.seat!==null)return
 readDraft();clearTranscript();stopNarration()
 const index=Number(el.dataset.seat)
 if(voice.start(index,m.locale))captured={index,key}
}
function cancelCapture(){if(captured){voice.cancel(captured.index);captured=null}}
function release(key){
 if(captured?.key!==key)return
 const {index}=captured;captured=null;voice.release(index)
}
document.addEventListener('pointerdown',e=>{
 const secret=e.target.closest('[data-cmd="reveal-secret"]')
 if(secret&&e.button===0){e.preventDefault();if(holdSecret(secret,e.pointerId))secret.setPointerCapture(e.pointerId);return}
 const el=e.target.closest('[data-cmd="ptt"]')
 if(!el||e.button!==0)return
 e.preventDefault();press(el,e.pointerId)
 if(captured?.key===e.pointerId)el.setPointerCapture(e.pointerId)
})
document.addEventListener('pointerup',e=>{releaseSecret(e.pointerId);release(e.pointerId)})
document.addEventListener('pointercancel',e=>{releaseSecret(e.pointerId);if(captured?.key===e.pointerId)cancelCapture()})
document.addEventListener('lostpointercapture',e=>{releaseSecret(e.pointerId);if(captured?.key===e.pointerId)cancelCapture()})
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&m.armed){disarm();draw();return}
 const secret=e.target.closest('[data-cmd="reveal-secret"]')
 if(secret&&['Space','Enter'].includes(e.code)){e.preventDefault();if(!e.repeat)holdSecret(secret,e.code);return}
 const el=e.target.closest('[data-cmd="ptt"]')
 if(!el||!['Space','Enter'].includes(e.code))return
 e.preventDefault();if(!e.repeat)press(el,e.code)
})
document.addEventListener('keyup',e=>{releaseSecret(e.code);release(e.code)})
function cover(){cancelCapture();stopNarration();clearTranscript();conceal();if($('#transcript'))draw()}
document.addEventListener('visibilitychange',()=>{if(document.hidden)cover()})
window.addEventListener('pagehide',cover)
window.addEventListener('blur',cover)
setInterval(()=>{for(const el of document.querySelectorAll('[data-until]')){
 const at=Number(el.dataset.until);if(at>0)el.textContent=ui('SecondsCount',{Count:Math.max(0,Math.ceil((at-Date.now())/1000))})
}},500)
draw()
try{keeper=mountKeeper($('#keeper'),'fantasy')}catch{notice(ui('PortraitUnavailable'))}
