import {tableAtlas} from './table-atlas.js'
import {rulesProfile} from './rules-profile.js'
import {mountKeeper} from './keeper.js'
import {createVoice} from './voice.js'

const $=selector=>document.querySelector(selector)
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const storage={read(key,fallback){try{return JSON.parse(localStorage.getItem('aetherion.table.'+key))??fallback}catch{return fallback}},write(key,value){try{localStorage.setItem('aetherion.table.'+key,JSON.stringify(value));return true}catch{return false}}}
let lang=storage.read('language',null)||(()=>{try{return JSON.parse(localStorage.getItem('aetherion.language'))}catch{return null}})()||'ru-RU'
let identities=storage.read('seats',[]),identity=null,room=null,socket,online=false,boundKey='',pending=null,retry=400,reconnectTimer,replyTimer,keeper,characterKey='',channel='public',privateSeen=0,browsingEntrance=true
const t=(ru,en)=>lang==='ru-RU'?ru:en
const text=value=>typeof value==='string'?value:value?.[lang==='ru-RU'?'ru':'en']??''
const inviteParams=new URLSearchParams(location.hash.slice(1))
const invitedCampaign=inviteParams.get('join')||''
const copy={brand:['Голос миров','Voice of Worlds'],table:['ОБЩИЙ СТОЛ','SHARED TABLE'],inviteLabel:['Ссылка для друзей','Invitation for your friends'],inviteHelp:['Ссылка открывает свободное место. Ваш ключ места остаётся в этом браузере.','The link admits a new player. Your seat key stays in this browser.'],conversation:['Разговор за столом','Table conversation'],mode:['Как сказать','Speaking as'],recipient:['Кому','Recipient'],message:['Сообщение','Message'],journal:['Журнал событий','Event journal'],storyteller:['ЭТЕРИОН · ВЕДУЩИЙ','AETHERION · STORYTELLER'],keeperHelp:['Рассказывайте, что делает герой. Ведущий предложит ставку; движок подтвердит исход.','Describe what your hero does. The storyteller offers the stakes; the engine resolves the outcome.'],home:['← К одиночной игре','← Back to solo play'],footer:['Общая история. Ваш собственный герой.','One shared story. Your own hero.']}
const keeperCard=$('.keeper-card')
function layoutKeeper(){if(matchMedia('(max-width:760px)').matches)$('#character-setup').before(keeperCard);else $('.table-aside').prepend(keeperCard)}
matchMedia('(max-width:760px)').addEventListener('change',layoutKeeper)
layoutKeeper()
const voice=createVoice({onError:message=>notice(message,'error'),onText:()=>{},onLevel:value=>keeper?.level(value),onSpectrum:value=>keeper?.spectrum?.(value),onState:value=>keeper?.phase?.(value.state==='speaking'?'speaking':'idle')})
function notice(message,kind='info'){$('#table-notice').hidden=false;$('#table-notice').textContent=message;$('#table-notice').dataset.kind=kind}
function clearNotice(){$('#table-notice').hidden=true}
function translatedShell(){
 document.documentElement.lang=lang==='ru-RU'?'ru':'en'
 document.title=t('AETHERION · Общий стол','AETHERION · Shared table')
 $('#table-lang').value=lang
 for(const el of document.querySelectorAll('[data-copy]')){const pair=copy[el.dataset.copy];if(pair)el.textContent=t(...pair)}
 $('#refresh-table').textContent=t('Обновить стол','Refresh table');$('#invite').textContent=t('Пригласить друзей','Invite friends');$('#copy-invite').textContent=t('Копировать','Copy link');$('#switch-table').textContent=t('Мои столы','My tables')
 $('#public-tab').textContent=t('Общий','Public');$('#private-tab').textContent=t('Личный','Private')
 $('#say-mode option[value=ic]').textContent=t('От лица героя','In character')
 $('#say-mode option[value=ooc]').textContent=t('Вне роли','Out of character')
 $('#say-mode option[value=whisper]').textContent=t('Личный шёпот','Private whisper')
 $('#send-say').textContent=t('Отправить','Send');$('#say-text').placeholder=t('Реплика героя или вопрос группе…','Speak as your hero or ask the party…')
 $('#reconnect').textContent=t('Переподключиться','Reconnect');voice.setLocale(lang);connectionStatus();routing()
}
function connectionStatus(){
 $('#connection').dataset.online=String(online)
 $('#connection').textContent=online?pending?t('Ждём ответ…','Waiting for reply…'):t('Связь со столом','Connected to table'):t('Восстанавливаем связь','Reconnecting')
 $('#reconnect').hidden=online&&!pending
 for(const el of document.querySelectorAll('[data-wire],#send-say'))el.disabled=!online||!!pending||el.dataset.unavailable==='true'
}
function persistIdentity(){
 if(!identity?.seat_token)return
 const index=identities.findIndex(item=>item.campaign_id===identity.campaign_id)
 const entry={...identity,title:room?.world?.title||identity.title||t('Сохранённый стол','Saved table')}
 if(index<0)identities.push(entry);else identities[index]=entry
 if(!storage.write('seats',identities))notice(t('Браузер не разрешил сохранить ключ места. Не закрывайте вкладку до окончания игры.','The browser could not save your seat key. Keep this tab open until you finish.'),'error')
 storage.write('active',identity.campaign_id)
}
function packet(type,data={},newIdentity=identity){
 if(pending){notice(t('Подождите ответ на предыдущее действие.','Wait for the previous action to finish.'));return}
 if(!online){notice(t('Связь восстанавливается. Дождитесь подключения и повторите действие.','Reconnecting. Wait for the connection and try again.'));return}
 clearNotice();identity=newIdentity
 pending={type,...identity,turn_id:crypto.randomUUID(),state_version:room?.state_version??0,...data}
 // The credential is carried only over the seat socket; invitation URLs never contain it.
 delete pending.title
 if(boundKey&&boundKey!==identity.campaign_id+':'+identity.player_id){socket?.close();connect()}else transmit();connectionStatus()
}
function transmit(){
 if(!online||!pending)return
 socket.send(JSON.stringify(pending));clearTimeout(replyTimer)
 replyTimer=setTimeout(()=>{if(pending){notice(t('Ответ задерживается. Можно переподключиться: действие будет повторено с тем же номером, без двойного применения.','The reply is delayed. Reconnect to retry the same request without applying it twice.'));$('#reconnect').hidden=false}},18000)
}
function finishPending(message,accepted=true){if(pending&&message.turn_id===pending.turn_id){if(accepted&&pending.type==='TABLE_SAY'&&$('#say-text').value.trim()===pending.text)$('#say-text').value='';pending=null;clearTimeout(replyTimer)}}
function resume(saved){
 if(!online){notice(t('Подождите восстановления связи.','Wait for the connection to return.'));return}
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
  let message;try{message=JSON.parse(event.data)}catch{notice(t('Сервер прислал нечитаемый ответ. Переподключитесь.','The server reply could not be read. Reconnect.'),'error');return}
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
  if(message.result==='stale')notice(t('Стол уже изменился. Показано актуальное состояние; проверьте действие и повторите его.','The table changed. Review the current state and try your action again.'))
  boundKey=identity.campaign_id+':'+identity.player_id;room=message;persistIdentity();renderRoom();connectionStatus()
 }
 connectionStatus()
}
function showError(code){
 const errors={character_choice:['Проверьте имя, класс, вид и предысторию героя. Выбор не был сохранён.','Check your hero’s name, class, species and background. The choice was not saved.'],invalid_text:['Напишите сообщение длиной от 1 до 500 символов.','Write a message between 1 and 500 characters.'],not_lobby:['История уже началась. Вернитесь к текущей сцене.','The story has started. Return to the current scene.'],proposal:['Эта ставка уже изменилась. Обновите стол и проверьте текущее предложение.','These stakes have changed. Refresh the table and review the current proposal.'],busy:['Сервер обрабатывает предыдущее действие. Повторите попытку через несколько секунд.','The server is processing an earlier action. Try again in a few seconds.'],invalid:['Проверьте заполненные поля.','Check the form fields.'],missing:['Стол не найден. Проверьте приглашение.','Table not found. Check your invitation.'],invalid_invite:['Приглашение не подошло. Попросите ведущего игрока скопировать ссылку ещё раз.','The invitation did not match. Ask the host for a fresh copy of the link.'],seat_auth:['Ключ этого места не принят. Откройте стол в браузере, где вы его занимали.','This seat key was not accepted. Use the browser where you took the seat.'],not_your_turn:['Сейчас слово у другого игрока. Можно отправить реплику или попросить слово.','Another player has the floor. You may chat or ask for the floor.'],table_full:['Все места уже заняты.','All seats are taken.'],not_ready:['Дождитесь готовности всех героев.','Wait until all heroes are ready.'],forbidden:['Это действие недоступно вашему месту.','This action is unavailable to your seat.'],reaction_closed:['Окно реакции уже закрыто. Обновите состояние стола.','The reaction window has closed. Refresh the table state.'],stale:['Стол уже изменился. Обновите состояние и повторите действие.','The table changed. Refresh and try again.']}
 const aliases={seat_denied:'seat_auth',invite_denied:'invalid_invite',full:'table_full',window:'reaction_closed'}
 const pair=errors[aliases[code]||code];notice(pair?t(...pair):t('Действие не принято. Обновите состояние стола и проверьте доступные варианты.','The action was not accepted. Refresh the table and check the available options.'),'error')
}
function entrance(){
 browsingEntrance=true;$('#entrance').hidden=false;$('#room').hidden=true;voice.stop();keeper?.dispose();keeper=null
 const seats=Number(new URLSearchParams(location.search).get('seats'));const target=[2,3,4].includes(seats)?seats:4
 $('#entrance').innerHTML=`<div class="entrance-intro"><span class="table-eyebrow">${t('2–4 ИГРОКА · ОДНА ИСТОРИЯ','2–4 PLAYERS · ONE STORY')}</span><h1>${t('Истории рождаются<br>за одним столом.','Every story starts<br>around one table.')}</h1><p>${t('Пригласите друзей, выберите собственных героев и отправьтесь в общий мир. Этерион ведёт историю и передаёт слово каждому.','Invite your friends, create your own heroes and enter a shared world. Aetherion tells the story and gives every player a turn.')}</p></div><div class="entrance-grid"><section class="table-card"><h2>${t('Создать стол','Create a table')}</h2><p class="card-intro">${t('Вы задаёте замысел. Друзья присоединяются по приглашению.','You set the premise. Your friends join by invitation.')}</p><form id="create-table"><div class="form-grid"><label>${t('Игроков','Players')}<select name="player_count">${[2,3,4].map(count=>`<option value="${count}" ${count===target?'selected':''}>${count} ${t('игрока','players')}</option>`).join('')}</select></label><label>${t('Начальный уровень','Starting level')}<select name="startLevel">${Array.from({length:8},(_,index)=>`<option value="${index+1}">${index+1}${index===0?t(' · Начало пути',' · New adventurers'):index===4?t(' · Опытные герои',' · Experienced heroes'):''}</option>`).join('')}</select></label><label>${t('Сеттинг','Setting')}<input name="setting" maxlength="64" value="fantasy" list="table-settings" required><datalist id="table-settings"><option value="fantasy">${t('Фэнтези','Fantasy')}</option><option value="cyberpunk">${t('Киберпанк','Cyberpunk')}</option><option value="noir">${t('Нуар','Noir')}</option></datalist></label><label>${t('Тон истории','Story tone')}<select name="tone"><option value="heroic">${t('Героический','Heroic')}</option><option value="dark">${t('Мрачный','Dark')}</option><option value="cozy">${t('Уютный','Cozy')}</option></select></label><label class="full">${t('Замысел мира','World premise')}<textarea name="worldPrompt" rows="3" maxlength="1200" required placeholder="${t('Город в вечных сумерках. Вы должны раскрыть тайну запертых ворот…','A city in eternal twilight. Your party must uncover the secret of a locked gate…')}"></textarea></label><label>${t('Исключить из истории','Exclude from the story')}<input name="lines" maxlength="500" placeholder="${t('Личные границы','Personal boundaries')}"></label><label>${t('Оставить за кадром','Keep offscreen')}<input name="veils" maxlength="500" placeholder="${t('Без подробного описания','Without detailed depiction')}"></label></div>${rulesProfile({strictDnd2024:true},t,{editable:true})}<p class="table-hint">${t('Сейчас доступна законченная сцена у запертых ворот: ищите улики, договаривайтесь или вступайте в бой. Замысел задаёт её мир.','The current adventure is a complete scene at a locked gate: discover clues, negotiate or enter combat. Your premise sets its world.')}</p><div class="form-submit"><button class="table-button primary" data-wire type="submit">${t('Открыть стол','Open table')} →</button><span class="table-hint">${t('Каждый игрок занимает своё место','Each player has their own seat')}</span></div></form></section><section class="table-card"><h2>${t('Присоединиться','Join a table')}</h2><p class="card-intro">${t('Откройте ссылку друга или вставьте её сюда. Для своего занятого места используйте сохранённый стол ниже.','Open a friend’s invitation or paste it below. Use a saved table below to return to your own seat.')}</p><form id="join-table"><label>${t('Ссылка приглашения','Invitation link')}<input type="text" name="invitation" autocomplete="off" required placeholder="${esc(location.origin)}/table.html#join=…&code=…" value="${esc(invitedCampaign?location.href:'')}"></label><div class="form-submit"><button type="submit" class="table-button" data-wire>${t('Занять место','Take a seat')} →</button></div></form>${identities.length?`<div class="saved-tables"><h3>${t('Ваши столы в этом браузере','Your tables in this browser')}</h3>${identities.map((item,index)=>`<div class="saved-table"><div><strong>${esc(item.title)}</strong><small>${t('Ключ места сохранён','Seat key saved')}</small></div><button type="button" class="table-button subtle" data-wire data-resume="${index}">${t('Вернуться','Resume')}</button></div>`).join('')}</div>`:`<p class="table-hint">${t('После входа браузер запомнит ваше место. На другом устройстве понадобится отдельное свободное место.','After joining, this browser remembers your seat. A different device needs its own available seat.')}</p>`}</section></div>`
 $('#create-table').onsubmit=event=>{
  event.preventDefault();const form=event.currentTarget,values=Object.fromEntries(new FormData(form));room=null;characterKey='';browsingEntrance=false
  packet('SESSION_CREATE',{player_count:Number(values.player_count),config:{worldFirst:true,locale:lang,setting:values.setting.trim(),tone:values.tone,scope:'campaign',worldPrompt:values.worldPrompt.trim(),lines:values.lines.trim(),veils:values.veils.trim(),strictDnd2024:form.elements.strictDnd2024.checked,startLevel:Number(values.startLevel)}},{campaign_id:crypto.randomUUID(),player_id:crypto.randomUUID()})
 }
 $('#create-table [name=strictDnd2024]').onchange=event=>{$('#create-table [data-rules-summary]').innerHTML=rulesProfile({strictDnd2024:event.target.checked},t,{summaryOnly:true})}
 $('#join-table').onsubmit=event=>{
  event.preventDefault();let url;try{url=new URL(event.currentTarget.elements.invitation.value.trim(),location.origin)}catch{notice(t('Вставьте полную ссылку приглашения.','Paste the full invitation link.'),'error');return}
  const params=new URLSearchParams(url.hash.slice(1)),campaign=params.get('join'),code=params.get('code')
  if(!campaign||!code){notice(t('В ссылке нет номера стола или кода приглашения.','The link is missing the table ID or invitation code.'),'error');return}
  const saved=identities.find(item=>item.campaign_id===campaign)
  if(saved){resume(saved);return}
  room=null;characterKey='';browsingEntrance=false;packet('SEAT_JOIN',{invite_code:code},{campaign_id:campaign,player_id:crypto.randomUUID()})
 }
 for(const button of document.querySelectorAll('[data-resume]'))button.onclick=()=>resume(identities[Number(button.dataset.resume)])
 connectionStatus()
}
function playerName(id){if(!id)return t('Ведущий','Storyteller');const seat=room?.seats.find(item=>item.player_id===id);return seat?.hero_name||`${t('Игрок','Player')} ${seat?.seat_index??'?'}`}
function button(label,type,data={},className='',detail=''){return `<button type="button" class="table-button ${className}" data-wire data-command="${esc(type)}" data-payload="${esc(JSON.stringify(data))}">${esc(label)}${detail?`<small>${esc(detail)}</small>`:''}</button>`}
function wireCommands(region){for(const control of region.querySelectorAll('[data-command]'))control.onclick=()=>packet(control.dataset.command,JSON.parse(control.dataset.payload))}
function renderRoom(){
 if(browsingEntrance)return
 const intentDraft=$('#intent-form [name=intent]')?.value
 const focused=document.activeElement?.getAttribute('name')
 $('#room').hidden=false;$('#entrance').hidden=true
 $('#world-title').textContent=room.world.title;$('#room-meta').textContent=`${room.seats.length} / ${room.player_count} ${t('игрока','players')} · ${t('Уровень','Level')} ${room.startLevel??room.self_actor?.level??1} · ${room.strictDnd2024?t('Строгий D&D 2024','Strict D&D 2024'):t('Авторский профиль','Authored profile')}`
 $('#invite').hidden=!room.invite_code
 if(room.invite_code){const url=new URL('/table.html',location.origin);url.hash=new URLSearchParams({join:identity.campaign_id,code:room.invite_code}).toString();$('#invite-url').value=url.href}
 else $('#invite-panel').hidden=true
 const ownFloor=room.turn_floor===identity.player_id,ownSeat=room.seats.find(item=>item.player_id===identity.player_id),isHost=room.host_id===identity.player_id
 const phase={lobby:t('Сессия 0','Session zero'),explore:t('Исследование','Exploration'),combat:t('Бой','Combat'),won:t('История завершена','Story complete'),lost:t('История завершена','Story complete')}[room.phase]??room.phase
 $('#scene').innerHTML=`<div class="scene-overline"><span>${esc(phase)}</span><span>${room.campaign?esc(room.campaign.current.title):t('Глава I · Врата','Chapter I · The gate')}</span></div><h2>${room.phase==='lobby'?t('Кто войдёт в эту историю?','Who will enter this story?'):['won','lost'].includes(room.phase)?t('Ваши поступки стали историей','Your deeds have become a story'):t('За порогом — неизвестность','Beyond the threshold')}</h2><p class="narration">${esc(room.gm)}</p>${tableAtlas(room,t)}${room.phase==='lobby'?`<p class="lobby-help">${t('Каждый выбирает своего героя и подтверждает готовность. Историю начинает создатель стола, когда все на месте.','Choose your own hero and confirm you are ready. The host starts the story when everyone is seated and ready.')}</p>${isHost?button(t('Начать общую историю','Begin the shared story'),'TABLE_START',{},'primary table-start'):`<p class="table-hint">${t('Ожидаем начала от создателя стола.','Waiting for the host to begin.')}</p>`}`:!['won','lost'].includes(room.phase)?`<div class="floor-banner ${ownFloor?'is-own':''}"><i></i><span>${t('Слово у','The floor belongs to')} <strong>${esc(playerName(room.turn_floor))}</strong>${ownFloor?` · ${t('это вы','that’s you')}`:''}</span>${!ownFloor&&room.phase==='explore'?button(room.requests?.includes(identity.player_id)?t('Слово запрошено','Floor requested'):t('Попросить слово','Ask for the floor'),'FLOOR_REQUEST'):''}</div>`:''}<div class="scene-speech">${button(t('Озвучить ведущего','Read storyteller aloud'),'READ_GM',{},'subtle')}</div>`
 if(room.phase==='lobby'&&isHost){const start=$('#scene [data-command=TABLE_START]');start.dataset.unavailable=String(room.seats.length!==room.player_count||room.seats.some(item=>!item.ready))}
 $('#scene [data-command=READ_GM]').removeAttribute('data-wire')
 if(room.requests?.includes(identity.player_id)&&$('#scene [data-command=FLOOR_REQUEST]'))$('#scene [data-command=FLOOR_REQUEST]').dataset.unavailable='true'
 wireCommands($('#scene'));$('#scene [data-command=READ_GM]').onclick=()=>voice.speak(room.gm,'gm')
 if(!keeper)keeper=mountKeeper($('#table-keeper'),room.phase==='combat'?'danger':'fantasy')
 $('#party').innerHTML=`<h2>${t('Ваша группа','Your party')}</h2><ol class="party-list">${Array.from({length:room.player_count},(_,index)=>{const seat=room.seats.find(item=>item.seat_index===index+1);return seat?`<li class="${seat.player_id===identity.player_id?'is-self':''}"><span class="seat-index">${index+1}</span><div class="seat-description"><strong>${esc(playerName(seat.player_id))}${seat.player_id===identity.player_id?` · ${t('вы','you')}`:''}</strong><small>${esc(text(room.world.classes.find(item=>item.id===seat.class_id)?.name))}${seat.hp!==undefined?` · ${t('ХП','HP')} ${seat.hp}/${seat.max_hp}`:''}${seat.player_id===room.host_id?` · ${t('Создатель стола','Host')}`:''}</small></div><span class="seat-ready" title="${seat.ready?t('Готов','Ready'):t('Выбирает героя','Choosing a hero')}">${seat.ready?'✓':'…'}</span></li>`:`<li class="empty-seat"><span class="seat-index">${index+1}</span><div class="seat-description"><strong>${t('Свободное место','Open seat')}</strong><small>${t('Ждём друга','Waiting for a friend')}</small></div></li>`}).join('')}</ol>`
 renderCharacter(ownSeat)
 renderCombat()
 const actor=room.self_actor
 $('#self').innerHTML=actor?`<div class="character-heading"><h2>${esc(actor.name)}</h2><span>${t('Ур.','Lv.')} ${actor.level}</span></div><p class="character-facts">${esc(text(room.world.classes.find(item=>item.id===actor.classId)?.name))}<br>${esc(text(room.world.species.find(item=>item.id===actor.speciesId)?.name))} · ${esc(text(room.world.backgrounds.find(item=>item.id===actor.backgroundId)?.name))}</p><dl class="character-vitals"><div><dt>${t('Хиты','Hit points')}</dt><dd>${actor.hp} / ${actor.maxHp}</dd><div class="hp-track"><i style="width:${actor.maxHp>0?Math.min(100,Math.max(0,actor.hp/actor.maxHp*100)):0}%"></i></div></div><div><dt>${t('Класс доспеха','Armor class')}</dt><dd>${actor.ac}</dd></div></dl>${actor.slots?.length?`<p class="character-facts">${t('Ячейки заклинаний','Spell slots')}: ${actor.slots.map((value,index)=>`${index+1}: ${value}`).join(' · ')}</p>`:''}${characterDetails(actor)}`:`<h2>${t('Ваш герой','Your hero')}</h2><p class="table-hint">${t('Выберите персонажа, чтобы увидеть его лист.','Choose your character to see their sheet.')}</p>`
 $('#profile').innerHTML=rulesProfile(room,t)
 const active=!['lobby','won','lost'].includes(room.phase),actions=room.actions??[]
 $('#table-actions').hidden=!active
 $('#table-actions').innerHTML=active?`<h2>${t('Ваш ход','Your turn')}</h2>${actions.length?availableActions(actions):`<p class="table-hint">${t('Сейчас нет доступных действий. Следите за очередью слова и окнами реакций.','No actions are available right now. Follow the floor and reaction windows.')}</p>`}${ownFloor&&room.phase==='explore'&&!room.proposal?`<form class="intent-form" id="intent-form"><label>${t('Своё действие героя','Your hero’s own action')}<textarea name="intent" rows="2" maxlength="500" required placeholder="${t('Что вы хотите сделать и как?','What do you want to do, and how?')}"></textarea></label><button data-wire type="submit" class="table-button primary">${t('Предложить действие','Propose action')}</button><p class="table-hint">${t('Сначала обсудим ставку. Реплики в разговоре ниже не запускают действие.','Review the stakes first. Messages in the conversation below do not execute actions.')}</p></form>`:''}${ownFloor&&room.phase==='explore'&&room.seats.length>1?`<details class="floor-handoff"><summary>${t('Передать слово игроку','Give another player the floor')}</summary><div class="proposal-controls">${room.seats.filter(item=>item.player_id!==identity.player_id).map(item=>button(playerName(item.player_id),'FLOOR_PASS',{target_player_id:item.player_id})).join('')}</div></details>`:''}`:''
 wireCommands($('#table-actions'))
 if(intentDraft&&$('#intent-form [name=intent]')){$('#intent-form [name=intent]').value=intentDraft;if(focused==='intent')$('#intent-form [name=intent]').focus()}
 if($('#intent-form'))$('#intent-form').onsubmit=event=>{event.preventDefault();const input=event.currentTarget.elements.intent;packet('TABLE_PROPOSE',{text:input.value.trim()})}
 $('#proposal').hidden=!room.proposal
 $('#proposal').innerHTML=room.proposal?`<span class="table-eyebrow">${t('ДЕЙСТВИЕ ЖДЁТ ВАШЕГО РЕШЕНИЯ','AN ACTION AWAITS YOUR DECISION')}</span><h2>${t('На что вы готовы пойти?','What are you willing to risk?')}</h2><p>${esc(room.proposal.text)}</p><p><strong>${t('Ставка','Stakes')}:</strong> ${esc(room.proposal.stake)}</p>${ownFloor?`<div class="proposal-controls">${button(t('Подтвердить действие','Confirm action'),'STAKE_CONFIRM',{proposal_id:room.proposal.id,accept:true},'primary')}${button(t('Отменить','Cancel'),'STAKE_CONFIRM',{proposal_id:room.proposal.id,accept:false},'subtle')}</div>`:`<p class="table-hint">${t('Решение принимает игрок, которому принадлежит действие.','The acting player decides whether to proceed.')}</p>`}`:''
 wireCommands($('#proposal'))
 $('#reaction').hidden=!room.window
 $('#reaction').innerHTML=room.window?`<span class="table-eyebrow">${t('ОКНО РЕАКЦИИ','REACTION WINDOW')}</span><h2>${t('Вы можете вмешаться','You can intervene')}</h2><p>${esc(reactionLabel(room.window.trigger))}</p><p class="table-hint">${t('Действие ждёт решения. Выберите реакцию или явно откажитесь.','The action is paused. Choose a reaction or explicitly decline.')}</p>${room.window.expires_at_ms?`<p class="table-hint">${t('Сервер закроет окно в','The server closes this window at')} ${esc(new Date(room.window.expires_at_ms).toLocaleTimeString(lang))}</p>`:''}<div class="proposal-controls">${room.window.options.filter(option=>option.id!=='decline').map(option=>button(text(option.label),'REACTION_DECISION',{window_id:room.window.id,decision:'use',action_id:option.id},'primary')).join('')}${button(t('Без реакции','Decline reaction'),'REACTION_DECISION',{window_id:room.window.id,decision:'decline'},'subtle')}</div>`:''
 wireCommands($('#reaction'))
 $('#events').innerHTML=(room.log??[]).map(item=>`<li>${esc(item)}</li>`).join('')
 const previousRecipient=$('#recipient').value
 $('#recipient').innerHTML=room.seats.filter(item=>item.player_id!==identity.player_id).map(item=>`<option value="${esc(item.player_id)}">${esc(playerName(item.player_id))}</option>`).join('')
 if([...$('#recipient').options].some(item=>item.value===previousRecipient))$('#recipient').value=previousRecipient
 renderMessages();routing();connectionStatus()
}
function characterDetails(actor){
 const names={str:t('Сила','Strength'),dex:t('Ловкость','Dexterity'),con:t('Телосложение','Constitution'),int:t('Интеллект','Intelligence'),wis:t('Мудрость','Wisdom'),cha:t('Харизма','Charisma')}
 if(!actor.stats&&!actor.skills?.length)return ''
 return `<details class="character-details"><summary>${t('Характеристики и навыки','Abilities & skills')}</summary>${actor.stats?`<dl class="character-abilities">${Object.entries(actor.stats).map(([key,value])=>`<div><dt>${esc(names[key.toLowerCase()]??key)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>`:''}${actor.skills?.length?`<h3>${t('Владение навыками','Trained skills')}</h3><ul>${actor.skills.map(value=>`<li>${esc(lang==='ru-RU'?localizedDetail(value):value.replace(/([A-Z])/g,' $1').replace(/^./,c=>c.toUpperCase()))}</li>`).join('')}</ul>`:''}</details>`
}
function availableActions(actions){
 const render=list=>`<div class="table-actions-grid">${list.map(action=>button(text(action.label),'TABLE_ACTION',{action:action.id},'table-action',localizedDetail(action.detail))).join('')}</div>`
 if(room.phase!=='combat'){
  const routes=actions.filter(a=>a.id.startsWith('travel:'))
  return render(actions.filter(a=>!a.id.startsWith('travel:')))+(routes.length?`<h3>${t('Маршруты','Routes')}</h3>${render(routes)}`:'')
 }
 const categories=[['movement',t('Движение','Movement')],['attacks',t('Атаки','Attacks')],['magic',t('Магия','Magic')],['tactics',t('Тактика и подготовка','Tactics & readying')],['other',t('Другие действия','Other actions')],['end',t('Завершение хода','End your turn')]]
 const group=action=>action.id==='end-turn'?'end':/^(move:|stand$)/.test(action.id)?'movement':/^(attack:|throw:)/.test(action.id)?'attacks':action.id.startsWith('cast:')?'magic':/^(ready:|dodge$|disengage$|dash$)/.test(action.id)?'tactics':'other'
 return categories.map(([key,label])=>{const list=actions.filter(action=>group(action)===key);return list.length?`<section class="combat-action-group"><h3>${label}</h3>${render(list)}</section>`:''}).join('')
}
function renderCombat(){
 const host=$('#combat'),combat=room.combat;host.hidden=!combat
 if(!combat)return
 const conditionNames={Blinded:['Ослеплён','Blinded'],Charmed:['Очарован','Charmed'],Deafened:['Оглохший','Deafened'],Exhaustion:['Истощение','Exhaustion'],Frightened:['Испуган','Frightened'],Grappled:['Схвачен','Grappled'],Incapacitated:['Недееспособен','Incapacitated'],Invisible:['Невидимый','Invisible'],Paralyzed:['Парализован','Paralyzed'],Petrified:['Окаменевший','Petrified'],Poisoned:['Отравлен','Poisoned'],Prone:['Лежащий ничком','Prone'],Restrained:['Опутан','Restrained'],Stunned:['Ошеломлён','Stunned'],Unconscious:['Без сознания','Unconscious']}
 const own=combat.self
 host.innerHTML=`<div class="card-heading"><h2>${t('Поле боя','Battlefield')}</h2><span class="table-eyebrow">${t('РАУНД','ROUND')} ${combat.round}</span></div><ol class="combat-initiative" aria-label="${t('Порядок инициативы','Initiative order')}">${combat.initiative.map(item=>`<li class="${item.active?'is-active':''}" ${item.active?'aria-current="step"':''}><span>${esc(item.name)}</span><b>${item.total}</b></li>`).join('')}</ol><div class="combat-participants">${combat.participants.map(item=>`<article class="combat-participant ${item.side==='enemy'?'is-enemy':''}"><strong>${esc(item.name)}</strong><small>${item.side==='party'?t('Союзник','Ally'):t('Противник','Enemy')} · ${item.position} ${t('фут.','ft')}</small><p>${item.dead?t('Погиб','Dead'):item.hp!==undefined?`${t('ХП','HP')} ${item.hp} / ${item.maxHp}`:item.bloodied?t('Изранен','Bloodied'):t('Держится на ногах','Standing')}</p>${item.conditions.length?`<div class="combat-conditions">${item.conditions.map(value=>`<span>${esc(conditionNames[value]?t(...conditionNames[value]):value)}</span>`).join('')}</div>`:''}</article>`).join('')}</div>${own?`<dl class="combat-economy"><div><dt>${t('Движение осталось','Movement left')}</dt><dd>${own.movementLeft} ${t('фут.','ft')}</dd></div><div><dt>${t('Реакция','Reaction')}</dt><dd>${own.reactionUsed?t('Использована','Used'):t('Доступна','Available')}</dd></div>${own.tempHP?`<div><dt>${t('Временные хиты','Temporary HP')}</dt><dd>${own.tempHP}</dd></div>`:''}${own.hp===0?`<div><dt>${t('Спасброски от смерти','Death saves')}</dt><dd>${t('Успех','Success')} ${own.death.success} · ${t('Провал','Failure')} ${own.death.failure}</dd></div>`:''}</dl>${own.slots?.standard?.some(value=>value>0)?`<p class="table-hint">${t('Ячейки по кругам','Slots by level')}: ${own.slots.standard.map((value,index)=>value?`${index+1}: ${value}`:'').filter(Boolean).join(' · ')}</p>`:''}${own.slots?.pact?.remaining?`<p class="table-hint">${t('Магия договора','Pact magic')}: ${own.slots.pact.remaining} · ${t('круг','level')} ${own.slots.pact.level}</p>`:''}`:''}`
}
function renderCharacter(seat){
 const host=$('#character-setup');host.hidden=room.phase!=='lobby'
 if(host.hidden){characterKey='';return}
 const key=JSON.stringify([room.campaign_id,lang,room.world.classes,room.world.species,room.world.backgrounds])
 if(characterKey===key&&host.querySelector('form')){const ready=host.querySelector('.ready-status');ready.textContent=seat?.ready?t('✓ Герой готов. Вы можете изменить выбор до начала истории.','✓ Your hero is ready. You may change your choices before the story starts.'):'';return}
 characterKey=key
 const actor=room.self_actor
 const options=(list,id)=>list.map(item=>`<option value="${esc(item.id)}" ${item.id===id?'selected':''}>${esc(text(item.name))}</option>`).join('')
 host.innerHTML=`<span class="table-eyebrow">${t('ВАШЕ МЕСТО','YOUR SEAT')} ${seat?.seat_index??''}</span><h2>${t('Создайте своего героя','Create your hero')}</h2><form id="ready-form"><div class="form-grid"><label>${t('Имя героя','Hero name')}<input name="heroName" maxlength="60" value="${esc(actor?.name||'')}" required autocomplete="off" placeholder="${t('Как вас будут звать?','What will they call you?')}"></label><label>${t('Класс','Class')}<select name="classId">${options(room.world.classes,actor?.classId)}</select></label><label>${t('Вид','Species')}<select name="speciesId">${options(room.world.species,actor?.speciesId)}</select></label><label>${t('Предыстория','Background')}<select name="backgroundId">${options(room.world.backgrounds,actor?.backgroundId)}</select></label></div><p class="ready-status">${seat?.ready?t('✓ Герой готов. Вы можете изменить выбор до начала истории.','✓ Your hero is ready. You may change your choices before the story starts.'):''}</p><button data-wire type="submit" class="table-button primary">${t('Подтвердить готовность','Confirm ready')} ✓</button></form>`
 $('#ready-form').onsubmit=event=>{event.preventDefault();const values=Object.fromEntries(new FormData(event.currentTarget));packet('SEAT_READY',{hero:{...values,heroName:values.heroName.trim()}})}
}
function localizedDetail(value){
 const detail=text(value)
 if(lang!=='ru-RU')return detail
 const terms={STR:'СИЛ',DEX:'ЛОВ',CON:'ТЕЛ',INT:'ИНТ',WIS:'МДР',CHA:'ХАР',athletics:'Атлетика',acrobatics:'Акробатика',sleightOfHand:'Ловкость рук',stealth:'Скрытность',arcana:'Магия',history:'История',investigation:'Анализ',nature:'Природа',religion:'Религия',animalHandling:'Уход за животными',insight:'Проницательность',medicine:'Медицина',perception:'Внимательность',survival:'Выживание',deception:'Обман',intimidation:'Запугивание',performance:'Выступление',persuasion:'Убеждение'}
 return detail.replace(/\b[A-Za-z]+\b/g,token=>terms[token]??token)
}
function reactionLabel(trigger){const labels={opportunity_attack:['Провоцированная атака','Opportunity attack'],spell_cast:['Накладывается заклинание','A spell is being cast'],attack_hit:['Атака попала в цель','An attack has hit'],ready_trigger:['Сработало подготовленное действие','A readied action was triggered']};return labels[trigger]?t(...labels[trigger]):trigger}
function renderMessages(){
 if(!room)return
 const whispers=room.whispers??[],observations=room.observations??[],privateCount=whispers.length+observations.length;$('#private-tab').textContent=t('Личный','Private')+(channel!=='private'&&privateCount>privateSeen?` · ${privateCount-privateSeen}`:'')
 $('#public-tab').setAttribute('aria-pressed',String(channel==='public'));$('#private-tab').setAttribute('aria-pressed',String(channel==='private'))
 const pane=$('#messages'),nearEnd=pane.scrollHeight-pane.scrollTop-pane.clientHeight<50
 const messages=channel==='private'?whispers:room.messages??[]
 if(channel==='private')privateSeen=privateCount
 const observationHtml=channel==='private'?observations.map(value=>`<article class="table-message is-private"><header><strong>${t('Личное наблюдение','Private observation')}</strong><span>${t('Ведущий · только вам','Storyteller · only you')}</span></header><p>${esc(value)}</p></article>`).join(''):''
 pane.innerHTML=observationHtml+(messages.length?messages.map(message=>`<article class="table-message ${channel==='private'?'is-private':''}"><header><strong>${esc(playerName(message.from))}</strong><span>${channel==='private'?`→ ${esc(playerName(message.recipient_id))} · ${t('Личный шёпот','Private whisper')}`:message.mode==='ooc'?t('Вне роли','OOC'):t('От лица героя','In character')}</span></header><p>${esc(message.text)}</p></article>`).join(''):observationHtml?'':`<p class="table-hint">${channel==='private'?t('Здесь только ваши личные шёпоты. Они не озвучиваются и не попадают в общий разговор.','Only your private whispers appear here. They are never read aloud or shown in public.'):t('Здесь можно говорить от лица героя и обсуждать игру вне роли.','Speak in character or discuss the game out of character here.')}</p>`)
 if(nearEnd)pane.scrollTop=pane.scrollHeight
}
function routing(){
 const whisper=$('#say-mode').value==='whisper';$('#recipient-label').hidden=!whisper
 $('#channel-help').textContent=whisper?t('Сообщение увидите только вы и выбранный игрок.','Only you and the chosen player will see this message.'):t('Все за столом увидят реплику. Действия героя предлагаются отдельно выше.','Everyone at the table can read this. Propose your hero’s actions separately above.')
}
$('#table-lang').onchange=event=>{lang=event.target.value;storage.write('language',lang);translatedShell();if(browsingEntrance)entrance();else{characterKey='';renderRoom()}}
$('#reconnect').onclick=()=>{clearTimeout(reconnectTimer);socket?.close();connect()}
$('#refresh-table').onclick=()=>packet('SEAT_RESUME')
$('#switch-table').onclick=()=>{if(pending){notice(t('Дождитесь ответа перед сменой стола.','Wait for the reply before switching tables.'));return}entrance()}
$('#invite').onclick=()=>{$('#invite-panel').hidden=!$('#invite-panel').hidden;if(!$('#invite-panel').hidden){$('#invite-url').focus();$('#invite-url').select()}}
$('#copy-invite').onclick=async()=>{try{await navigator.clipboard.writeText($('#invite-url').value);notice(t('Ссылка приглашения скопирована.','Invitation link copied.'))}catch{$('#invite-url').focus();$('#invite-url').select();notice(t('Выделенная ссылка готова к копированию.','The selected link is ready to copy.'))}}
$('#say-mode').onchange=()=>{routing();if($('#say-mode').value==='whisper'){channel='private';renderMessages()}}
$('#public-tab').onclick=()=>{channel='public';renderMessages()}
$('#private-tab').onclick=()=>{channel='private';renderMessages()}
$('#say-form').onsubmit=event=>{event.preventDefault();const input=$('#say-text'),value=input.value.trim();if(!value)return;const mode=$('#say-mode').value,target=$('#recipient').value;if(mode==='whisper'&&!target){notice(t('Выберите игрока для личного шёпота.','Choose a player for the private whisper.'));return}packet('TABLE_SAY',{mode,text:value,...(mode==='whisper'?{target_player_id:target}:{})})}
window.addEventListener('beforeunload',()=>{voice.stop();keeper?.dispose()})
translatedShell();entrance();connect()
