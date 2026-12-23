import {tablePanelMarkup} from './s4-panel.js'
import {tableText} from './shared-locale.js'
import {tableAtlas} from './table-atlas.js'
import {rulesProfile} from './rules-profile.js'
import {mountKeeper} from './keeper.js'
import {createVoice} from './voice.js'

const $=selector=>document.querySelector(selector)
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const storage={read(key,fallback){try{return JSON.parse(localStorage.getItem('aetherion.table.'+key))??fallback}catch{return fallback}},write(key,value){try{localStorage.setItem('aetherion.table.'+key,JSON.stringify(value));return true}catch{return false}}}
let lang=storage.read('language',null)||(()=>{try{return JSON.parse(localStorage.getItem('aetherion.language'))}catch{return null}})()||'ru-RU'
let identities=storage.read('seats',[]),identity=null,room=null,socket,online=false,boundKey='',pending=null,retry=400,reconnectTimer,replyTimer,keeper,characterKey='',channel='public',privateSeen=0,browsingEntrance=true
const ui=(key,args)=>tableText(lang,key,args)
const text=value=>typeof value==='string'?value:value?.[lang==='ru-RU'?'ru':'en']??''
const inviteParams=new URLSearchParams(location.hash.slice(1))
const invitedCampaign=inviteParams.get('join')||''
const copy={brand:'PartyShellBrand',table:'PartyShellTable',inviteLabel:'PartyShellInviteLabel',inviteHelp:'PartyShellInviteHelp',conversation:'PartyShellConversation',mode:'PartyShellMode',recipient:'PartyShellRecipient',message:'PartyShellMessage',journal:'PartyShellJournal',storyteller:'PartyShellStoryteller',keeperHelp:'PartyShellKeeperHelp',home:'PartyShellHome',footer:'PartyShellFooter'}
const keeperCard=$('.keeper-card')
function layoutKeeper(){if(matchMedia('(max-width:760px)').matches)$('#character-setup').before(keeperCard);else $('.table-aside').prepend(keeperCard)}
matchMedia('(max-width:760px)').addEventListener('change',layoutKeeper)
layoutKeeper()
const voice=createVoice({onError:message=>notice(message,'error'),onText:()=>{},onLevel:value=>keeper?.level(value),onSpectrum:value=>keeper?.spectrum?.(value),onState:value=>keeper?.phase?.(value.state==='speaking'?'speaking':'idle')})
function notice(message,kind='info'){$('#table-notice').hidden=false;$('#table-notice').textContent=message;$('#table-notice').dataset.kind=kind}
function clearNotice(){$('#table-notice').hidden=true}
function translatedShell(){
 document.documentElement.lang=lang==='ru-RU'?'ru':'en'
 document.title=ui('PartyDocumentTitle')
 $('#table-lang').value=lang
 for(const el of document.querySelectorAll('[data-copy]')){const key=copy[el.dataset.copy];if(key)el.textContent=ui(key)}
 $('#refresh-table').textContent=ui('PartyRefreshTable');$('#invite').textContent=ui('PartyInviteFriends');$('#copy-invite').textContent=ui('PartyCopyInvitation');$('#switch-table').textContent=ui('PartyMyTables')
 $('#public-tab').textContent=ui('PartyPublicChannel');$('#private-tab').textContent=ui('PartyPrivateChannel')
 $('#say-mode option[value=ic]').textContent=ui('PartyInCharacter')
 $('#say-mode option[value=ooc]').textContent=ui('PartyOutOfCharacter')
 $('#say-mode option[value=whisper]').textContent=ui('PartyPrivateWhisper')
 $('#send-say').textContent=ui('PartySendMessage');$('#say-text').placeholder=ui('PartyMessagePlaceholder')
 $('#reconnect').textContent=ui('PartyReconnect');voice.setLocale(lang);connectionStatus();routing()
}
function connectionStatus(){
 $('#connection').dataset.online=String(online)
 $('#connection').textContent=online?pending?ui('PartyWaitingForReply'):ui('PartyConnected'):ui('PartyReconnecting')
 $('#reconnect').hidden=online&&!pending
 for(const el of document.querySelectorAll('[data-wire],#send-say'))el.disabled=!online||!!pending||el.dataset.unavailable==='true'
}
function persistIdentity(){
 if(!identity?.seat_token)return
 const index=identities.findIndex(item=>item.campaign_id===identity.campaign_id)
 const entry={...identity,title:room?.world?.title||identity.title||ui('PartySavedTable')}
 if(index<0)identities.push(entry);else identities[index]=entry
 if(!storage.write('seats',identities))notice(ui('PartySeatStorageFailure'),'error')
 storage.write('active',identity.campaign_id)
}
function packet(type,data={},newIdentity=identity){
 if(pending){notice(ui('PartyWaitForAction'));return}
 if(!online){notice(ui('PartyWaitForReconnect'));return}
 clearNotice();identity=newIdentity
 pending={type,...identity,turn_id:crypto.randomUUID(),state_version:room?.state_version??0,...data}
 if(['TABLE_ACTION','TABLE_PROPOSE','STAKE_CONFIRM'].includes(type)){
  delete pending.geometry_digest
  const digest=room?.combat?.tacticalScene?.tacticalLock?.geometry_digest
  if(typeof digest==='string')pending.geometry_digest=digest
 }
 // The credential is carried only over the seat socket; invitation URLs never contain it.
 delete pending.title
 if(boundKey&&boundKey!==identity.campaign_id+':'+identity.player_id){socket?.close();connect()}else transmit();connectionStatus()
}
function transmit(){
 if(!online||!pending)return
 socket.send(JSON.stringify(pending));clearTimeout(replyTimer)
 replyTimer=setTimeout(()=>{if(pending){notice(ui('PartyDelayedReply'));$('#reconnect').hidden=false}},18000)
}
function finishPending(message,accepted=true){if(pending&&message.turn_id===pending.turn_id){if(accepted&&pending.type==='TABLE_SAY'&&$('#say-text').value.trim()===pending.text)$('#say-text').value='';if(accepted&&pending.type==='TABLE_PROPOSE'&&$('#intent-form [name=intent]')?.value.trim()===pending.text)$('#intent-form [name=intent]').value='';pending=null;clearTimeout(replyTimer)}}
function resume(saved){
 if(!online){notice(ui('PartyWaitForConnection'));return}
 room=null;characterKey='';identity={campaign_id:saved.campaign_id,player_id:saved.player_id,seat_token:saved.seat_token,title:saved.title};browsingEntrance=false
 packet('SEAT_RESUME',{},identity)
}
function connect(){
 online=false;boundKey=''
 clearTimeout(reconnectTimer)
 const activeSocket=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/play');socket=activeSocket
 activeSocket.onclose=()=>{if(socket!==activeSocket)return;online=false;connectionStatus();reconnectTimer=setTimeout(connect,retry);retry=Math.min(retry*1.7,6000)}
 activeSocket.onerror=()=>{if(socket===activeSocket){online=false;connectionStatus()}}
 activeSocket.onmessage=event=>{
  if(socket!==activeSocket)return
  let message;try{message=JSON.parse(event.data)}catch{notice(ui('PartyUnreadableReply'),'error');return}
  if(message.type==='HELLO'){
   online=true;retry=400
   if(pending){if(identity?.seat_token)pending.seat_token=identity.seat_token;transmit()}
   else if(identity?.seat_token)packet('SEAT_RESUME')
   else{const active=invitedCampaign||storage.read('active',null),saved=identities.find(item=>item.campaign_id===active);if(saved)resume(saved)}
   connectionStatus();return
  }
  if(message.type==='ERROR'){
   if(pending&&message.turn_id!==pending.turn_id)return
   finishPending(message,false);showError(message.code);connectionStatus();return
  }
  if(message.type==='DRAFT_UPDATED'&&message.seat_token){
   if(message.campaign_id!==identity?.campaign_id)return
   boundKey=identity.campaign_id+':'+identity.player_id;identity.seat_token=message.seat_token;persistIdentity();return
  }
  if(message.type==='PRIVATE_WHISPER'){
   if(message.campaign_id!==identity?.campaign_id)return
   if(room){room.whispers??=[];if(!room.whispers.some(item=>item.turn_id===message.turn_id))room.whispers.push(message);renderMessages()}
   finishPending(message);connectionStatus();return
  }
  if(message.type!=='ROOM_SYNC'||message.campaign_id!==identity?.campaign_id)return
  if(message.player_id&&message.player_id!==identity.player_id)return
  if(room&&message.state_version<room.state_version){finishPending(message,false);connectionStatus();return}
  if(message.seat_token)identity.seat_token=message.seat_token
  finishPending(message,message.result!=='stale')
  if(message.result==='stale')notice(ui('PartyStaleState'))
  boundKey=identity.campaign_id+':'+identity.player_id;room=message;persistIdentity();renderRoom();connectionStatus()
 }
 connectionStatus()
}
function showError(code){
 const errors={srd_snapshot_mismatch:'SrdSnapshotMismatch',character_choice:'PartyErrorCharacterChoice',invalid_text:'PartyErrorInvalidText',not_lobby:'PartyErrorNotLobby',proposal:'PartyErrorProposal',busy:'PartyErrorBusy',invalid:'PartyErrorInvalid',missing:'PartyErrorMissing',invalid_invite:'PartyErrorInvalidInvite',seat_auth:'PartyErrorSeatAuth',not_your_turn:'PartyErrorNotYourTurn',table_full:'PartyErrorTableFull',not_ready:'PartyErrorNotReady',forbidden:'PartyErrorForbidden',reaction_closed:'PartyErrorReactionClosed',stale:'PartyErrorStale'}
 const aliases={seat_denied:'seat_auth',invite_denied:'invalid_invite',full:'table_full',window:'reaction_closed'}
 const key=errors[aliases[code]||code];notice(key?ui(key):ui('PartyActionRejected'),'error')
}
function entrance(){
 browsingEntrance=true;$('#entrance').hidden=false;$('#room').hidden=true;voice.stop();keeper?.dispose();keeper=null
 const seats=Number(new URLSearchParams(location.search).get('seats'));const target=[2,3,4].includes(seats)?seats:4
 $('#entrance').innerHTML=`<div class="entrance-intro"><span class="table-eyebrow">${ui('PartyEntranceEyebrow')}</span><h1>${ui('PartyEntranceTitle')}</h1><p>${ui('PartyEntranceDescription')}</p></div><div class="entrance-grid"><section class="table-card"><h2>${ui('PartyCreateTable')}</h2><p class="card-intro">${ui('PartyCreateTableHelp')}</p><form id="create-table"><div class="form-grid"><label>${ui('PartyPlayersLabel')}<select name="player_count">${[2,3,4].map(count=>`<option value="${count}" ${count===target?'selected':''}>${ui('PartyPlayerCount',{Count:count})}</option>`).join('')}</select></label><label>${ui('PartyStartingLevel')}<select name="startLevel">${Array.from({length:8},(_,index)=>`<option value="${index+1}">${index+1}${index===0?ui('PartyNoviceLevelSuffix'):index===4?ui('PartyExperiencedLevelSuffix'):''}</option>`).join('')}</select></label><label>${ui('PartySetting')}<input name="setting" maxlength="64" value="fantasy" list="table-settings" required><datalist id="table-settings"><option value="fantasy">${ui('PartyFantasy')}</option><option value="cyberpunk">${ui('PartyCyberpunk')}</option><option value="noir">${ui('PartyNoir')}</option></datalist></label><label>${ui('PartyStoryTone')}<select name="tone"><option value="heroic">${ui('PartyHeroicTone')}</option><option value="dark">${ui('PartyDarkTone')}</option><option value="cozy">${ui('PartyCozyTone')}</option></select></label><label class="full">${ui('PartyWorldPremise')}<textarea name="worldPrompt" rows="3" maxlength="1200" required placeholder="${ui('PartyWorldPremisePlaceholder')}"></textarea></label><label>${ui('PartyExcludeStory')}<input name="lines" maxlength="500" placeholder="${ui('PartyPersonalBoundaries')}"></label><label>${ui('PartyKeepOffscreen')}<input name="veils" maxlength="500" placeholder="${ui('PartyVeilsPlaceholder')}"></label></div>${rulesProfile({strictDnd2024:true},lang,{editable:true})}<p class="table-hint">${ui('PartyAdventureScope')}</p><div class="form-submit"><button class="table-button primary" data-wire type="submit">${ui('PartyOpenTable')} →</button><span class="table-hint">${ui('PartySeatOwnershipHelp')}</span></div></form></section><section class="table-card"><h2>${ui('PartyJoinTable')}</h2><p class="card-intro">${ui('PartyJoinTableHelp')}</p><form id="join-table"><label>${ui('PartyInvitationLink')}<input type="text" name="invitation" autocomplete="off" required placeholder="${esc(location.origin)}/table.html#join=…&code=…" value="${esc(invitedCampaign?location.href:'')}"></label><div class="form-submit"><button type="submit" class="table-button" data-wire>${ui('PartyTakeSeat')} →</button></div></form>${identities.length?`<div class="saved-tables"><h3>${ui('PartySavedTables')}</h3>${identities.map((item,index)=>`<div class="saved-table"><div><strong>${esc(item.title)}</strong><small>${ui('PartySeatKeySaved')}</small></div><button type="button" class="table-button subtle" data-wire data-resume="${index}">${ui('PartyResume')}</button></div>`).join('')}</div>`:`<p class="table-hint">${ui('PartySeatRestoreHelp')}</p>`}</section></div>`
 $('#create-table').onsubmit=event=>{
  event.preventDefault();const form=event.currentTarget,values=Object.fromEntries(new FormData(form));room=null;characterKey='';browsingEntrance=false
  packet('SESSION_CREATE',{player_count:Number(values.player_count),config:{worldFirst:true,locale:lang,setting:values.setting.trim(),tone:values.tone,scope:'campaign',worldPrompt:values.worldPrompt.trim(),lines:values.lines.trim(),veils:values.veils.trim(),strictDnd2024:form.elements.strictDnd2024.checked,startLevel:Number(values.startLevel)}},{campaign_id:crypto.randomUUID(),player_id:crypto.randomUUID()})
 }
 $('#create-table [name=strictDnd2024]').onchange=event=>{$('#create-table [data-rules-summary]').innerHTML=rulesProfile({strictDnd2024:event.target.checked},lang,{summaryOnly:true})}
 $('#join-table').onsubmit=event=>{
  event.preventDefault();let url;try{url=new URL(event.currentTarget.elements.invitation.value.trim(),location.origin)}catch{notice(ui('PartyFullInvitationRequired'),'error');return}
  const params=new URLSearchParams(url.hash.slice(1)),campaign=params.get('join'),code=params.get('code')
  if(!campaign||!code){notice(ui('PartyInvitationFieldsRequired'),'error');return}
  const saved=identities.find(item=>item.campaign_id===campaign)
  if(saved){resume(saved);return}
  room=null;characterKey='';browsingEntrance=false;packet('SEAT_JOIN',{invite_code:code},{campaign_id:campaign,player_id:crypto.randomUUID()})
 }
 for(const button of document.querySelectorAll('[data-resume]'))button.onclick=()=>resume(identities[Number(button.dataset.resume)])
 connectionStatus()
}
function playerName(id){if(!id)return ui('PartyStoryteller');const seat=room?.seats.find(item=>item.player_id===id);return seat?.hero_name||ui('PartyPlayerSeat',{SeatIndex:seat?.seat_index??'?'})}
function button(label,type,data={},className='',detail=''){return `<button type="button" class="table-button ${className}" data-wire data-command="${esc(type)}" data-payload="${esc(JSON.stringify(data))}">${esc(label)}${detail?`<small>${esc(detail)}</small>`:''}</button>`}
function wireCommands(region){for(const control of region.querySelectorAll('[data-command]'))control.onclick=()=>{
 const type=control.dataset.command,data=JSON.parse(control.dataset.payload)
 if(type==='TABLE_ACTION'&&data.action?.startsWith('cast:fireball:')){
  const action=room?.actions?.find(a=>a.id===data.action)
  if(!action)return
  const review=region.querySelector('[data-declaration-review]')||document.createElement('section');review.className='table-card';review.dataset.declarationReview='';review.hidden=false;review.tabIndex=-1;review.setAttribute('role','region')
  review.innerHTML=`<h2>${ui('PartyProposalHeading')}</h2><p>${esc(text(action.label))}</p><p>${esc(localizedDetail(action.detail))}</p><p>${ui('PartyProposalHelp')}</p><div class="proposal-controls"><button type="button" class="table-button primary" data-confirm>${esc(action.confirmation||ui('PartyConfirmAction'))}</button><button type="button" class="table-button" data-cancel>${ui('PartyCancel')}</button></div>`
  const version=room.state_version,campaign=room.campaign_id
  region.append(review);review.querySelector('[data-cancel]').onclick=()=>{review.hidden=true;control.focus()}
  review.querySelector('[data-confirm]').onclick=()=>{review.hidden=true;if(room?.campaign_id!==campaign||room?.state_version!==version){notice(ui('PartyStaleState'));return}packet(type,data)}
  review.focus();review.scrollIntoView({block:'nearest'});return
 }
 packet(type,data)
}}
let s4Product
function renderRoom(){
 if(browsingEntrance)return
 const intentDraft=$('#intent-form [name=intent]')?.value
 const focused=document.activeElement?.getAttribute('name')
 $('#room').hidden=false;$('#entrance').hidden=true
 $('#world-title').textContent=room.world.title;$('#room-meta').textContent=`${ui('PartySeatCount',{Count:room.seats.length,Total:room.player_count})} · ${ui('LevelNumber',{Level:room.startLevel??room.self_actor?.level??1})} · ${room.strictDnd2024?ui('PartyStrictRules'):ui('PartyAuthoredRules')}`
 $('#invite').hidden=!room.invite_code
 if(room.invite_code){const url=new URL('/table.html',location.origin);url.hash=new URLSearchParams({join:identity.campaign_id,code:room.invite_code}).toString();$('#invite-url').value=url.href}
 else $('#invite-panel').hidden=true
 const ownFloor=room.turn_floor===identity.player_id,ownSeat=room.seats.find(item=>item.player_id===identity.player_id),isHost=room.host_id===identity.player_id
 const phase={lobby:ui('PartyLobbyPhase'),explore:ui('PartyExplorationPhase'),combat:ui('PartyCombatPhase'),won:ui('PartyCompletePhase'),lost:ui('PartyCompletePhase')}[room.phase]??room.phase
 $('#scene').innerHTML=`<div class="scene-overline"><span>${esc(phase)}</span><span>${room.campaign?esc(room.campaign.current.title):ui('PartyGateChapter')}</span></div><h2>${room.phase==='lobby'?ui('PartyLobbyHeading'):['won','lost'].includes(room.phase)?ui('PartyEndingHeading'):ui('PartyExplorationHeading')}</h2><p class="narration">${esc(room.gm)}</p>${tableAtlas(room,lang)}${room.phase==='lobby'?`<p class="lobby-help">${ui('PartyLobbyReadyHelp')}</p>${isHost?button(ui('PartyStartStory'),'TABLE_START',{},'primary table-start'):`<p class="table-hint">${ui('PartyWaitForHost')}</p>`}`:!['won','lost'].includes(room.phase)?`<div class="floor-banner ${ownFloor?'is-own':''}"><i></i><span>${ui('PartyFloorOwnerLabel')} <strong>${esc(playerName(room.turn_floor))}</strong>${ownFloor?` · ${ui('PartyOwnFloor')}`:''}</span>${!ownFloor&&room.phase==='explore'?button(room.requests?.includes(identity.player_id)?ui('PartyFloorRequested'):ui('PartyRequestFloor'),'FLOOR_REQUEST'):''}</div>`:''}<div class="scene-speech">${button(ui('PartyReadStoryteller'),'READ_GM',{},'subtle')}</div>`
 if(room.phase==='lobby'&&isHost){const start=$('#scene [data-command=TABLE_START]');start.dataset.unavailable=String(room.seats.length!==room.player_count||room.seats.some(item=>!item.ready))}
 $('#scene [data-command=READ_GM]').removeAttribute('data-wire')
 if(room.requests?.includes(identity.player_id)&&$('#scene [data-command=FLOOR_REQUEST]'))$('#scene [data-command=FLOOR_REQUEST]').dataset.unavailable='true'
 wireCommands($('#scene'));$('#scene [data-command=READ_GM]').onclick=()=>voice.speak(room.gm,'gm')
 if(!keeper)keeper=mountKeeper($('#table-keeper'),room.phase==='combat'?'danger':'fantasy')
 $('#party').innerHTML=`<h2>${ui('PartyHeading')}</h2><ol class="party-list">${Array.from({length:room.player_count},(_,index)=>{const seat=room.seats.find(item=>item.seat_index===index+1);return seat?`<li class="${seat.player_id===identity.player_id?'is-self':''}"><span class="seat-index">${index+1}</span><div class="seat-description"><strong>${esc(playerName(seat.player_id))}${seat.player_id===identity.player_id?` · ${ui('PartySelfMarker')}`:''}</strong><small>${esc(text(room.world.classes.find(item=>item.id===seat.class_id)?.name))}${seat.hp!==undefined?` · ${ui('PartyHitPointsShort')} ${seat.hp}/${seat.max_hp}`:''}${seat.player_id===room.host_id?` · ${ui('PartyHost')}`:''}</small></div><span class="seat-ready" title="${seat.ready?ui('Ready'):ui('PartyChoosingHero')}">${seat.ready?'✓':'…'}</span></li>`:`<li class="empty-seat"><span class="seat-index">${index+1}</span><div class="seat-description"><strong>${ui('PartyOpenSeat')}</strong><small>${ui('PartyWaitingForFriend')}</small></div></li>`}).join('')}</ol>`
 renderCharacter(ownSeat)
 renderCombat()
 const actor=room.self_actor
 $('#self').innerHTML=actor?`<div class="character-heading"><h2>${esc(actor.name)}</h2><span>${ui('PartyHeroLevel',{Level:actor.level})}</span></div><p class="character-facts">${esc(text(room.world.classes.find(item=>item.id===actor.classId)?.name))}<br>${esc(text(room.world.species.find(item=>item.id===actor.speciesId)?.name))} · ${esc(text(room.world.backgrounds.find(item=>item.id===actor.backgroundId)?.name))}</p><dl class="character-vitals"><div><dt>${ui('PartyHitPoints')}</dt><dd>${actor.hp} / ${actor.maxHp}</dd><div class="hp-track"><i style="width:${actor.maxHp>0?Math.min(100,Math.max(0,actor.hp/actor.maxHp*100)):0}%"></i></div></div><div><dt>${ui('PartyArmorClass')}</dt><dd>${actor.ac}</dd></div></dl>${actor.slots?.length?`<p class="character-facts">${ui('PartySpellSlots')}: ${actor.slots.map((value,index)=>`${index+1}: ${value}`).join(' · ')}</p>`:''}${characterDetails(actor)}`:`<h2>${ui('PartyYourHero')}</h2><p class="table-hint">${ui('PartyChooseCharacterHelp')}</p>`
 $('#profile').innerHTML=rulesProfile(room,lang)
 const active=!['lobby','won','lost'].includes(room.phase)
 const panels=room.panels
 const actions=(room.actions??[]).filter(a=>!(panels?.market&&a.id.startsWith('market:')||panels?.rituals&&a.id.startsWith('ritual:')))
 const s4=tablePanelMarkup(lang,panels,{product:s4Product})
 const bindS4=host=>{for(const button of host.querySelectorAll('[data-s4-choice]'))button.onclick=()=>{
  const id=button.dataset.s4Choice
  if(id.startsWith('inspect:')){s4Product=id.slice(8);renderRoom();return}
  if(panels?.decision){
   if(!panels.decision.choices.some(c=>c.id===id))return
   packet('REACTION_DECISION',{window_id:panels.decision.id,decision:id==='decline'?'decline':'use',action_id:id})
  }else packet('TABLE_ACTION',{action:id,intent_mode:'declaration'})
 }}
 $('#table-actions').hidden=!active
 $('#table-actions').innerHTML=active?`<h2>${ui('PartyYourTurn')}</h2>${actions.length?availableActions(actions):`<p class="table-hint">${ui('PartyNoActions')}</p>`}${ownFloor&&(room.phase==='explore'||room.phase==='combat'&&room.strictDnd2024===true)&&!room.proposal?`<form class="intent-form" id="intent-form"><label>${ui('PartyCustomAction')}<textarea name="intent" rows="2" maxlength="500" required placeholder="${ui('PartyCustomActionPlaceholder')}"></textarea></label><button data-wire type="submit" class="table-button primary">${ui(room.phase==='combat'?'DeclareAction':'ProposeAction')}</button><p class="table-hint">${ui(room.phase==='combat'?'DirectDeclarationHelp':'PartyProposalHelp')}</p></form>`:''}${ownFloor&&room.phase==='explore'&&room.seats.length>1?`<details class="floor-handoff"><summary>${ui('PartyPassFloor')}</summary><div class="proposal-controls">${room.seats.filter(item=>item.player_id!==identity.player_id).map(item=>button(playerName(item.player_id),'FLOOR_PASS',{target_player_id:item.player_id})).join('')}</div></details>`:''}`:''
 if(s4&&!panels.decision){$('#table-actions').insertAdjacentHTML('afterbegin',s4);bindS4($('#table-actions'))}
 wireCommands($('#table-actions'))
 if(intentDraft&&$('#intent-form [name=intent]')){$('#intent-form [name=intent]').value=intentDraft;if(focused==='intent')$('#intent-form [name=intent]').focus()}
 if($('#intent-form'))$('#intent-form').onsubmit=event=>{event.preventDefault();const input=event.currentTarget.elements.intent;packet('TABLE_PROPOSE',{text:input.value.trim(),intent_mode:room.strictDnd2024===true?'declaration':'draft'})}
 $('#proposal').hidden=!room.proposal
 $('#proposal').innerHTML=room.proposal?`<span class="table-eyebrow">${ui('PartyProposalEyebrow')}</span><h2>${ui('PartyProposalHeading')}</h2><p>${esc(room.proposal.text)}</p><p><strong>${ui('PartyStakes')}:</strong> ${esc(room.proposal.stake)}</p>${ownFloor?`<div class="proposal-controls">${button(ui('PartyConfirmAction'),'STAKE_CONFIRM',{proposal_id:room.proposal.id,accept:true},'primary')}${button(ui('PartyCancel'),'STAKE_CONFIRM',{proposal_id:room.proposal.id,accept:false},'subtle')}</div>`:`<p class="table-hint">${ui('PartyActingPlayerHelp')}</p>`}`:''
 wireCommands($('#proposal'))
 $('#reaction').hidden=!room.window
 $('#reaction').innerHTML=room.window?`<span class="table-eyebrow">${ui('PartyReactionEyebrow')}</span><h2>${ui(room.window.kind==='decision'?'SoloPlayAfterRollDecision':'PartyReactionHeading')}</h2><p>${esc(reactionLabel(room.window.trigger))}</p><p class="table-hint">${ui(room.window.trigger==='divine_smite'?'DivineSmiteHelp':room.window.trigger==='sneak_attack'?'SneakAttackHelp':'PartyReactionHelp')}</p>${room.window.expires_at_ms?`<p class="table-hint">${esc(ui('PartyReactionDeadline',{Time:new Date(room.window.expires_at_ms).toLocaleTimeString(lang)}))}</p>`:''}<div class="proposal-controls">${room.window.options.filter(option=>option.id!=='decline').map(option=>button(['DivineSmiteFree','DivineSmiteSlot','DivineSmitePact'].includes(option.uiKey)?ui(option.uiKey,option.uiArgs):option.uiKey==='SneakAttackUse'?ui('SneakAttackUse',option.uiArgs):text(option.label),'REACTION_DECISION',{window_id:room.window.id,decision:'use',action_id:option.id},'primary')).join('')}${button(ui(room.window.trigger==='divine_smite'?'DivineSmiteDecline':room.window.trigger==='sneak_attack'?'SneakAttackDecline':'ReactionDecline'),'REACTION_DECISION',{window_id:room.window.id,decision:'decline'},'subtle')}</div>`:''
 if(panels?.decision){$('#reaction').hidden=false;$('#reaction').innerHTML=s4;bindS4($('#reaction'))}
 wireCommands($('#reaction'))
 $('#events').innerHTML=(room.log??[]).map(item=>`<li>${esc(item)}</li>`).join('')
 const previousRecipient=$('#recipient').value
 $('#recipient').innerHTML=room.seats.filter(item=>item.player_id!==identity.player_id).map(item=>`<option value="${esc(item.player_id)}">${esc(playerName(item.player_id))}</option>`).join('')
 if([...$('#recipient').options].some(item=>item.value===previousRecipient))$('#recipient').value=previousRecipient
 renderMessages();routing();connectionStatus()
}
function characterDetails(actor){
 const names={str:ui('PartyStrength'),dex:ui('PartyDexterity'),con:ui('PartyConstitution'),int:ui('PartyIntelligence'),wis:ui('PartyWisdom'),cha:ui('PartyCharisma')}
 if(!actor.stats&&!actor.skills?.length)return ''
 return `<details class="character-details"><summary>${ui('PartyAbilitiesAndSkills')}</summary>${actor.stats?`<dl class="character-abilities">${Object.entries(actor.stats).map(([key,value])=>`<div><dt>${esc(names[key.toLowerCase()]??key)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>`:''}${actor.skills?.length?`<h3>${ui('PartyTrainedSkills')}</h3><ul>${actor.skills.map(value=>`<li>${esc(lang==='ru-RU'?localizedDetail(value):value.replace(/([A-Z])/g,' $1').replace(/^./,c=>c.toUpperCase()))}</li>`).join('')}</ul>`:''}</details>`
}
function availableActions(actions){
 const render=list=>`<div class="table-actions-grid">${list.map(action=>button(text(action.label),'TABLE_ACTION',{action:action.id},'table-action',localizedDetail(action.detail))).join('')}</div>`
 if(room.phase!=='combat'){
  const routes=actions.filter(a=>a.id.startsWith('travel:'))
  return render(actions.filter(a=>!a.id.startsWith('travel:')))+(routes.length?`<h3>${ui('PartyRoutes')}</h3>${render(routes)}`:'')
 }
 const categories=[['movement',ui('PartyMovementCategory')],['attacks',ui('PartyAttacksCategory')],['magic',ui('PartyMagicCategory')],['tactics',ui('PartyTacticsCategory')],['other',ui('PartyOtherActionsCategory')],['end',ui('PartyEndTurnCategory')]]
 const group=action=>action.id==='end-turn'?'end':/^(move:|stand$)/.test(action.id)?'movement':/^(attack:|throw:)/.test(action.id)?'attacks':action.id.startsWith('cast:')?'magic':/^(ready:|dodge$|disengage$|dash$)/.test(action.id)?'tactics':'other'
 return categories.map(([key,label])=>{const list=actions.filter(action=>group(action)===key);return list.length?`<section class="combat-action-group"><h3>${label}</h3>${render(list)}</section>`:''}).join('')
}
function renderCombat(){
 const host=$('#combat'),combat=room.combat;host.hidden=!combat
 if(!combat)return
 const conditionNames={Blinded:'PartyConditionBlinded',Charmed:'PartyConditionCharmed',Deafened:'PartyConditionDeafened',Exhaustion:'PartyConditionExhaustion',Frightened:'PartyConditionFrightened',Grappled:'PartyConditionGrappled',Incapacitated:'PartyConditionIncapacitated',Invisible:'PartyConditionInvisible',Paralyzed:'PartyConditionParalyzed',Petrified:'PartyConditionPetrified',Poisoned:'PartyConditionPoisoned',Prone:'PartyConditionProne',Restrained:'PartyConditionRestrained',Stunned:'PartyConditionStunned',Unconscious:'PartyConditionUnconscious'}
 const own=combat.self
 host.innerHTML=`<div class="card-heading"><h2>${ui('PartyBattlefield')}</h2><span class="table-eyebrow">${ui('PartyRoundNumber',{Round:combat.round})}</span></div><ol class="combat-initiative" aria-label="${ui('PartyInitiativeOrder')}">${combat.initiative.map(item=>`<li class="${item.active?'is-active':''}" ${item.active?'aria-current="step"':''}><span>${esc(item.name)}</span><b>${item.total}</b></li>`).join('')}</ol><div class="combat-participants">${combat.participants.map(item=>`<article class="combat-participant ${item.side==='enemy'?'is-enemy':''}"><strong>${esc(item.name)}</strong><small>${item.side==='party'?ui('PartyAlly'):ui('PartyEnemy')} · ${item.position} ${ui('PartyFeetShort')}</small><p>${item.dead?ui('PartyDead'):item.hp!==undefined?`${ui('PartyHitPointsShort')} ${item.hp} / ${item.maxHp}`:item.bloodied?ui('PartyBloodied'):ui('PartyStanding')}</p>${item.conditions.length?`<div class="combat-conditions">${item.conditions.map(value=>`<span>${esc(conditionNames[value]?ui(conditionNames[value]):value)}</span>`).join('')}</div>`:''}</article>`).join('')}</div>${own?`<dl class="combat-economy"><div><dt>${ui('PartyMovementLeft')}</dt><dd>${ui('RemainingMovement',{Count:own.movementLeft})}</dd></div><div><dt>${ui('PartyReaction')}</dt><dd>${own.reactionUsed?ui('PartyReactionUsed'):ui('PartyReactionUnused')}</dd></div>${own.tempHP?`<div><dt>${ui('PartyTemporaryHitPoints')}</dt><dd>${own.tempHP}</dd></div>`:''}${own.hp===0?`<div><dt>${ui('DeathSaves')}</dt><dd>${ui('PartySuccess')} ${own.death.success} · ${ui('PartyFailure')} ${own.death.failure}</dd></div>`:''}</dl>${own.slots?.standard?.some(value=>value>0)?`<p class="table-hint">${ui('PartySlotsByLevel')}: ${own.slots.standard.map((value,index)=>value?`${index+1}: ${value}`:'').filter(Boolean).join(' · ')}</p>`:''}${own.slots?.pact?.remaining?`<p class="table-hint">${ui('PartyPactMagic')}: ${own.slots.pact.remaining} · ${ui('PartySpellLevel')} ${own.slots.pact.level}</p>`:''}`:''}`
}
function renderCharacter(seat){
 const host=$('#character-setup');host.hidden=room.phase!=='lobby'
 if(host.hidden){characterKey='';return}
 const key=JSON.stringify([room.campaign_id,lang,room.world.classes,room.world.species,room.world.backgrounds])
 if(characterKey===key&&host.querySelector('form')){const ready=host.querySelector('.ready-status');ready.textContent=seat?.ready?ui('PartyHeroReady'):'';return}
 characterKey=key
 const actor=room.self_actor
 const options=(list,id)=>list.map(item=>`<option value="${esc(item.id)}" ${item.id===id?'selected':''}>${esc(text(item.name))}</option>`).join('')
 host.innerHTML=`<span class="table-eyebrow">${ui('PartySeatHeading',{SeatIndex:seat?.seat_index??''})}</span><h2>${ui('PartyCreateHero')}</h2><form id="ready-form"><div class="form-grid"><label>${ui('PartyHeroName')}<input name="heroName" maxlength="60" value="${esc(actor?.name||'')}" required autocomplete="off" placeholder="${ui('PartyHeroNamePlaceholder')}"></label><label>${ui('PartyClass')}<select name="classId">${options(room.world.classes,actor?.classId)}</select></label><label>${ui('PartySpecies')}<select name="speciesId">${options(room.world.species,actor?.speciesId)}</select></label><label>${ui('PartyBackground')}<select name="backgroundId">${options(room.world.backgrounds,actor?.backgroundId)}</select></label></div><p class="ready-status">${seat?.ready?ui('PartyHeroReady'):''}</p><button data-wire type="submit" class="table-button primary">${ui('PartyConfirmReady')} ✓</button></form>`
 $('#ready-form').onsubmit=event=>{event.preventDefault();const values=Object.fromEntries(new FormData(event.currentTarget));packet('SEAT_READY',{hero:{...values,heroName:values.heroName.trim()}})}
}
function localizedDetail(value){
 const detail=text(value)
 if(lang!=='ru-RU')return detail
 const terms={STR:'PartyDetailStrengthAbbreviation',DEX:'PartyDetailDexterityAbbreviation',CON:'PartyDetailConstitutionAbbreviation',INT:'PartyDetailIntelligenceAbbreviation',WIS:'PartyDetailWisdomAbbreviation',CHA:'PartyDetailCharismaAbbreviation',athletics:'PartyDetailAthletics',acrobatics:'PartyDetailAcrobatics',sleightOfHand:'PartyDetailSleightOfHand',stealth:'PartyDetailStealth',arcana:'PartyDetailArcana',history:'PartyDetailHistory',investigation:'PartyDetailInvestigation',nature:'PartyDetailNature',religion:'PartyDetailReligion',animalHandling:'PartyDetailAnimalHandling',insight:'PartyDetailInsight',medicine:'PartyDetailMedicine',perception:'PartyDetailPerception',survival:'PartyDetailSurvival',deception:'PartyDetailDeception',intimidation:'PartyDetailIntimidation',performance:'PartyDetailPerformance',persuasion:'PartyDetailPersuasion'}
 return detail.replace(/\b[A-Za-z]+\b/g,token=>terms[token]?ui(terms[token]):token)
}
function reactionLabel(trigger){const labels={divine_smite:'DivineSmiteDecisionTitle',sneak_attack:'SneakAttackDecisionTitle',opportunity_attack:'PartyTriggerOpportunityAttack',spell_cast:'PartyTriggerSpellCast',attack_hit:'PartyTriggerAttackHit',ready_trigger:'PartyTriggerReadyTrigger'};return labels[trigger]?ui(labels[trigger]):trigger}
function renderMessages(){
 if(!room)return
 const whispers=room.whispers??[],observations=room.observations??[],privateCount=whispers.length+observations.length;$('#private-tab').textContent=ui('PartyPrivateChannel')+(channel!=='private'&&privateCount>privateSeen?` · ${privateCount-privateSeen}`:'')
 $('#public-tab').setAttribute('aria-pressed',String(channel==='public'));$('#private-tab').setAttribute('aria-pressed',String(channel==='private'))
 const pane=$('#messages'),nearEnd=pane.scrollHeight-pane.scrollTop-pane.clientHeight<50
 const messages=channel==='private'?whispers:room.messages??[]
 if(channel==='private')privateSeen=privateCount
 const observationHtml=channel==='private'?observations.map(value=>`<article class="table-message is-private"><header><strong>${ui('PartyPrivateObservation')}</strong><span>${ui('PartyPrivateStoryteller')}</span></header><p>${esc(value)}</p></article>`).join(''):''
 pane.innerHTML=observationHtml+(messages.length?messages.map(message=>`<article class="table-message ${channel==='private'?'is-private':''}"><header><strong>${esc(playerName(message.from))}</strong><span>${channel==='private'?`→ ${esc(playerName(message.recipient_id))} · ${ui('PartyPrivateWhisper')}`:message.mode==='ooc'?ui('PartyOutOfCharacterShort'):ui('PartyInCharacter')}</span></header><p>${esc(message.text)}</p></article>`).join(''):observationHtml?'':`<p class="table-hint">${channel==='private'?ui('PartyPrivateChannelHelp'):ui('PartyPublicChannelHelp')}</p>`)
 if(nearEnd)pane.scrollTop=pane.scrollHeight
}
function routing(){
 const whisper=$('#say-mode').value==='whisper';$('#recipient-label').hidden=!whisper
 $('#channel-help').textContent=whisper?ui('PartyPrivateRoutingHelp'):ui('PartyPublicRoutingHelp')
}
$('#table-lang').onchange=event=>{lang=event.target.value;storage.write('language',lang);translatedShell();if(browsingEntrance)entrance();else{characterKey='';renderRoom()}}
$('#reconnect').onclick=()=>{clearTimeout(reconnectTimer);socket?.close();connect()}
$('#refresh-table').onclick=()=>packet('SEAT_RESUME')
$('#switch-table').onclick=()=>{if(pending){notice(ui('PartyWaitBeforeSwitch'));return}entrance()}
$('#invite').onclick=()=>{$('#invite-panel').hidden=!$('#invite-panel').hidden;if(!$('#invite-panel').hidden){$('#invite-url').focus();$('#invite-url').select()}}
$('#copy-invite').onclick=async()=>{try{await navigator.clipboard.writeText($('#invite-url').value);notice(ui('PartyInvitationCopied'))}catch{$('#invite-url').focus();$('#invite-url').select();notice(ui('PartyInvitationCopyReady'))}}
$('#say-mode').onchange=()=>{routing();if($('#say-mode').value==='whisper'){channel='private';renderMessages()}}
$('#public-tab').onclick=()=>{channel='public';renderMessages()}
$('#private-tab').onclick=()=>{channel='private';renderMessages()}
$('#say-form').onsubmit=event=>{event.preventDefault();const input=$('#say-text'),value=input.value.trim();if(!value)return;const mode=$('#say-mode').value,target=$('#recipient').value;if(mode==='whisper'&&!target){notice(ui('PartyChooseWhisperRecipient'));return}packet('TABLE_SAY',{mode,text:value,...(mode==='whisper'?{target_player_id:target}:{})})}
window.addEventListener('beforeunload',()=>{voice.stop();keeper?.dispose()})
translatedShell();entrance();connect()
