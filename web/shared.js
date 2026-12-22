import {render} from './shared-render.js'
import {mountSharedStage} from './shared-stage.js'
import {mountKeeper} from './keeper.js'
import {mountDice} from './dice.js'
import {createSharedVoice} from './shared-voice.js'

const $=s=>document.querySelector(s)
const storageKey='aetherion.shared.v16'
const get=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}}
const save=(key,v)=>{try{localStorage.setItem(key,JSON.stringify(v));return true}catch{return false}}
const prior=get(storageKey,[])
let identity=null,connection=null,request=null,reconnectTimer,commandTimer,keeper,stage,disposeDice,lastDie,spoken='',audio
let captured=null,transcriptSeat=0,transcriptTimer,secretSeat=null,affirm=null
const draft={}
// A shared device has one visible editor, but every player owns an unsent draft.
const intentDrafts=new Map()
const m={stage:'world',room:null,count:Math.max(1,Math.min(4,Number(new URLSearchParams(location.search).get('seats'))||4)),seat:1,
 locale:get('aetherion.language','ru-RU')==='en-US'?'en-US':'ru-RU',
 world:{setting:'steampunk',worldPrompt:'',lines:'',veils:'',startLevel:1,strictDnd2024:true,reactionSeconds:120},
 resume:prior.length>0,voice:get('aetherion.shared.sound',true),rotated:false,transcript:'',armed:null,busy:false,hero:{},
 get draftText(){return intentDrafts.get(this.seat)??''},
 set draftText(text){intentDrafts.set(this.seat,text)}}
const t=(ru,en)=>m.locale==='ru-RU'?ru:en
const button=(cmd,index)=>$('[data-cmd="'+cmd+'"]'+(index===undefined?'':'[data-seat="'+index+'"]'))
const member=index=>m.room?.seats.find(x=>x.seat_index===index)
const active=()=>m.room?.seats.find(x=>x.player_id===m.room.turn_floor)
function notice(message=''){
 const el=$('#notice');el.hidden=!message;el.textContent=message
}
const voice=createSharedVoice({
 onText(index,text){
  m.transcript=text;transcriptSeat=index
  clearTimeout(transcriptTimer);draw()
  $('#transcript')?.scrollIntoView({block:'nearest'})
  // Review never submits a roll. After the grace period, fill an editable field.
  transcriptTimer=setTimeout(applyTranscript,1500)
 },
 onPhase(phase,index){
  document.body.dataset.voicePhase=phase
  for(const el of document.querySelectorAll('[data-cmd="ptt"]'))el.dataset.recording=String(Number(el.dataset.seat)===index&&phase==='listening')
  if(phase==='listening')notice(t('Слушаю. Отпустите кнопку, когда закончите.','Listening. Release when finished.'))
  else if(phase==='thinking'||phase==='processing')notice(t('Распознаю речь…','Transcribing…'))
  else if(phase==='idle')notice()
  keeper?.phase(phase==='speaking'?'speaking':(phase==='thinking'||phase==='processing')?'thinking':phase==='idle'?'idle':'listening')
 },
 onLevel:v=>keeper?.level(v),onSpectrum:v=>{if(v?.bins)keeper?.spectrum(v)},
 onError:()=>notice(t('Голос сейчас недоступен. Напишите заявку или выберите действие.','Voice is unavailable. Type a proposal or select an action.'))
})
function say(text){
 if(!text||!m.voice||document.hidden||secretSeat!==null||captured||m.transcript)return
 void voice.speak(text,m.locale)
}
function chime(seat){
 if(!m.voice||!seat||!audio||audio.state!=='running'||document.hidden||secretSeat!==null)return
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
 render(m)
 $('#voice-toggle')?.setAttribute('aria-pressed',String(m.voice))
 $('#rotate-toggle')?.setAttribute('aria-pressed',String(m.rotated))
 const modal=$('.shared-confirm')
 if(modal){for(const el of $('#content').children)el.inert=!el.contains(modal);modal.focus({preventScroll:true})}
 if(m.stage==='play'){
  try{
   stage??=mountSharedStage($('#arena'))
   stage.update(m.room)
  }catch{$('#arena').dataset.fallback='true'}
  const combatRoll=m.room.combat?.lastRoll,roll=combatRoll??m.room.last_public_roll
  const fingerprint=JSON.stringify(roll??null)
  if(!disposeDice||lastDie!==fingerprint){
   lastDie=fingerprint
   disposeDice?.()
   // No fabricated random result: until the first check the idle die is decorative.
   const values=combatRoll?.face??roll?.faces??null
   try{
    disposeDice=mountDice($('#dice'),values,()=>{},(p,done)=>{
     keeper?.diceTarget(done?null:{x:p.x*.36,y:-.85+p.y*.3,z:2+p.z*.12})
     if(done&&values)keeper?.diceResult(Array.isArray(values)?Math.max(...values):values)
    })
    if(!values){const el=$('#dice canvas');if(el){el.inert=true;el.setAttribute('aria-hidden','true');el.style.pointerEvents='none'}}
   }catch{$('#dice').textContent=values?String(values):'d20'}
  }
 }
}
function readDraft(){
 if($('#world-form')){
  const form=$('#world-form'),data=new FormData(form)
  m.world={...m.world,...Object.fromEntries(data),strictDnd2024:data.has('strictDnd2024'),
   startLevel:Number(data.get('startLevel')||1),reactionSeconds:Number(data.get('reactionSeconds')??120)}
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
 if(m.stage==='world'&&index===0)m.world.worldPrompt=text.slice(0,1200)
 if(m.stage==='heroes'&&member(index)){
  selectSeat(index)
  const speaker=text.match(/(?:^|\s)(?:я|меня зовут|i am|my name is)\s+([\p{L}’'-]+)/iu)
  const hero=text.match(/(?:м(?:ой|оя)\s+)?(?:герой|героиня|персонаж|character|hero)(?:а зовут|а| зовут| is| —| -)?\s+([\p{L}’'-]+)/iu)
  const cls=m.room.world.classes.find(c=>text.toLowerCase().includes(c.name.toLowerCase())||text.toLowerCase().includes(c.id))
  m.hero={...m.hero,...(speaker?{playerRealName:speaker[1]}:{}),...(hero?{heroName:hero[1]}:{}),...(cls?{classId:cls.id}:{})}
  draft[index]=m.hero
  notice(t('Проверьте имя, героя и класс перед подтверждением.','Check the player, hero and class before confirming.'))
 }
 if(m.stage==='play'&&member(index)){selectSeat(index);m.draftText=text.slice(0,500)}
 draw()
 const target=m.stage==='play'?'#intent-form':m.stage==='world'?'#world-form':'#hero-form'
 $(target)?.scrollIntoView({block:'nearest'})
}
function handoff(prev){
 const r=m.room,a=active(),reaction=r.reactions?.[0],step=r.combat?.turn
 if(r.phase==='lobby'){if(r.gm!==prev?.gm)say(r.gm);return}
 if(reaction){
  const key=reaction.window_id+'-'+reaction.seat
  if(key!==spoken){spoken=key;chime(reaction.seat)
   say(t('Можно ответить. ','You can respond. ')+member(reaction.seat).hero_name+'. '+(reaction.options.find(a=>a.id!=='decline')?.label??''))}
  return
 }
 if(a&&(!prev||prev.turn_floor!==r.turn_floor||prev.combat?.turn!==step||prev.phase!==r.phase)){
  const badge=r.combat?.participants.find(p=>p.id===a.player_id)
  const move=badge?.movementLeft
  chime(a.seat_index)
  const line=t('Сейчас ходит ','It is now the turn of ')+a.hero_name+
   (Number.isFinite(move)?t('. Можно пройти '+move+' футов.','. You can move '+move+' feet.') : '.')
  const publicLine=r.phase==='explore'?r.gm+' ':''
  say(publicLine+line)
 }else if(r.gm!==prev?.gm)say(r.gm)
}
function storeSeat(token){
 identity.token=token
 const list=[identity,...get(storageKey,[]).filter(x=>x.campaign!==identity.campaign)]
 if(!save(storageKey,list))notice(t('Браузер не сохранил доступ. Не закрывайте вкладку.','The browser could not save access. Keep this tab open.'))
 m.resume=true
}
function endCommand(){
 const req=request;request=null;m.busy=false;clearTimeout(commandTimer);return req
}
function disconnect(){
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
   const msg={seat_denied:t('Не удалось подтвердить место.','Could not resume this seat.'),not_your_turn:t('Сейчас ход другого героя.','Another hero is acting.'),proposal:t('Сначала решите, что делать с текущей заявкой.','Resolve the current proposal first.'),window_closed:t('Окно уже закрыто.','This window has already closed.'),character_choice:t('Проверьте имя, класс, народ и предысторию.','Check your names, class, species and background.')}
   notice(msg[packet.code]??t('Не удалось применить выбор. Проверьте поля и повторите.','Check your choices and try again.'));return
  }
  if(packet.campaign_id!==identity?.campaign)return
  if(packet.type==='PRIVATE_INFO'){
   if(packet.turn_id!==request?.turn_id)return
   endCommand()
   if(secretSeat===packet.seat_index&&$('#curtain').open&&!document.hidden)reveal(packet.observations)
   return
  }
  if(packet.type!=='ROOM_SYNC'||packet.table_mode!=='shared_device'||packet.player_id!==identity?.player)return
  const req=packet.turn_id&&packet.turn_id===request?.turn_id?endCommand():null
  const prev=m.room
  if(prev&&packet.state_version<prev.state_version)return
  if(captured)cancelCapture()
  if(m.armed)disarm()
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
   if(req?.type==='TABLE_PROPOSE'&&packet.result==='ok'&&packet.plans.some(p=>p.seat===req.seat_index))intentDrafts.set(req.seat_index,'')
   if(packet.phase==='combat'||prev?.turn_floor!==packet.turn_floor||!member(m.seat))selectSeat(active()?.seat_index??packet.reactions[0]?.seat??1)
  }
  draw()
  if(!prev||prev.phase!==packet.phase)scrollTo({top:0,behavior:'instant'})
  handoff(prev)
  if(packet.result==='stale')notice(t('Стол обновился. Проверьте действие ещё раз.','The table changed. Check the action again.'))
  if(packet.plans.length&&req&&['TABLE_ACTION','TABLE_PROPOSE'].includes(req.type))$('.shared-plans')?.scrollIntoView({block:'nearest'})
  if(packet.reactions.length&&!prev?.reactions?.length)$('.shared-reactions')?.scrollIntoView({block:'nearest'})
 }
 ws.onclose=()=>{
  if(ws!==connection)return
  endCommand();draw()
  if(identity?.token){
   notice(t('Связь прервалась. Восстанавливаю стол…','Reconnecting to the table…'))
   reconnectTimer=setTimeout(()=>connect(()=>send('SEAT_RESUME')),1100)
  }else notice(t('Сервер недоступен. Повторите создание стола.','Server unavailable. Try again.'))
 }
}
function send(type,body={}){
 if(request||connection?.readyState!==WebSocket.OPEN||!identity)return
 const packet={type,campaign_id:identity.campaign,player_id:identity.player,turn_id:crypto.randomUUID(),
  state_version:m.room?.state_version??0,seat_token:identity.token,seat_index:m.seat,...body}
 request=packet;m.busy=true;notice()
 if(type!=='PRIVATE_REVEAL')draw()
 commandTimer=setTimeout(()=>{if(request===packet)connection?.close()},45000)
 connection.send(JSON.stringify(packet))
}
function newWorld(){
 disconnect();voice.stop();clearTranscript();disarm();conceal();identity=null
 m.stage='world';m.room=null;m.seat=1;m.hero={};intentDrafts.clear();m.rotated=false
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
 voice.stop();clearTranscript();secretSeat=index
 const el=$('#curtain')
 el.replaceChildren(curtainText('h2',t('Лично для героя ','Only for ')+member(index).hero_name),
  curtainText('p',t('Возьмите телефон. Покажите запись только когда вы готовы.','Take the phone and reveal the note when ready.')),
  curtainButton('reveal-secret',t('Показать','Reveal')),curtainButton('hide-secret',t('Вернуть на стол','Return to table')))
 el.showModal()
}
function reveal(lines){
 $('#curtain').replaceChildren(curtainText('h2',member(secretSeat).hero_name),...lines.map(line=>curtainText('p',line)),
  curtainButton('hide-secret',t('Скрыть и вернуть на стол','Hide and return')))
 button('hide-secret')?.focus()
}
function conceal(){
 secretSeat=null
 const el=$('#curtain');el.replaceChildren();if(el.open)el.close()
}
$('#curtain').addEventListener('cancel',e=>{e.preventDefault();conceal()})
function click(cmd,index,id){
 if(cmd==='hide-secret'){conceal();return}
 if(m.busy||captured)return
 if(m.armed&&!['confirm','cancel'].includes(cmd))return
 if(secretSeat!==null&&cmd!=='reveal-secret')return
 readDraft();preloadAudio();notice()
 const room=m.room
 switch(cmd){
  case 'voice':m.voice=!m.voice;save('aetherion.shared.sound',m.voice);if(!m.voice)voice.stop();else say($('#subtitle').textContent);break
  case 'locale':m.locale=m.locale==='ru-RU'?'en-US':'ru-RU';save('aetherion.language',m.locale);break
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
   send('TABLE_PROPOSE',{text:m.draftText.trim()});return
  case 'action':send('TABLE_ACTION',{seat_index:active()?.seat_index,action:id});return
  case 'accept-plan':case 'cancel-plan':send('STAKE_CONFIRM',{seat_index:index,proposal_id:id,accept:cmd==='accept-plan'});return
  case 'react':{
   const w=room.reactions.find(r=>r.seat===index),option=w?.options.find(o=>o.id===id)
   if(!option)return
   const submit=()=>send('REACTION_DECISION',{seat_index:index,window_id:w.window_id,decision:id==='decline'?'decline':'use',action_id:id})
   if(id==='decline')submit()
   else arm(option.label,member(index).hero_name+' · '+t('Применить сейчас?','Apply now?'),submit,index)
   return
  }
  case 'decline-all':send('DECLINE_ALL',{seat_index:1,window_id:room.reactions[0]?.window_id});return
  case 'confirm':{const run=affirm;disarm();run?.();return}
  case 'cancel':disarm();break
  case 'secret':secret(index);return
  case 'reveal-secret':send('PRIVATE_REVEAL',{seat_index:secretSeat});return
  case 'cancel-transcript':clearTranscript();break
  case 'apply-transcript':applyTranscript();return
  default:return
 }
 draw()
}
document.addEventListener('click',e=>{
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
 if(!el||el.disabled||captured||m.busy||m.armed||secretSeat!==null)return
 readDraft();clearTranscript()
 const index=Number(el.dataset.seat)
 if(voice.start(index,m.locale))captured={index,key}
}
function cancelCapture(){if(captured){voice.cancel(captured.index);captured=null}}
function release(key){
 if(captured?.key!==key)return
 const {index}=captured;captured=null;voice.release(index)
}
document.addEventListener('pointerdown',e=>{
 const el=e.target.closest('[data-cmd="ptt"]')
 if(!el||e.button!==0)return
 e.preventDefault();press(el,e.pointerId)
 if(captured?.key===e.pointerId)el.setPointerCapture(e.pointerId)
})
document.addEventListener('pointerup',e=>release(e.pointerId))
document.addEventListener('pointercancel',e=>{if(captured?.key===e.pointerId)cancelCapture()})
document.addEventListener('lostpointercapture',e=>{if(captured?.key===e.pointerId)cancelCapture()})
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&m.armed){disarm();draw();return}
 const el=e.target.closest('[data-cmd="ptt"]')
 if(!el||!['Space','Enter'].includes(e.code))return
 e.preventDefault();if(!e.repeat)press(el,e.code)
})
document.addEventListener('keyup',e=>release(e.code))
function cover(){cancelCapture();voice.stop();clearTranscript();conceal();if($('#transcript'))draw()}
document.addEventListener('visibilitychange',()=>{if(document.hidden)cover()})
window.addEventListener('pagehide',cover)
window.addEventListener('blur',cancelCapture)
setInterval(()=>{for(const el of document.querySelectorAll('[data-until]')){
 const at=Number(el.dataset.until);if(at>0)el.textContent=Math.max(0,Math.ceil((at-Date.now())/1000))+' '+t('с','s')
}},500)
draw()
try{keeper=mountKeeper($('#keeper'),'fantasy')}catch{notice(t('Трёхмерный портрет недоступен.','3D portrait unavailable.'))}
