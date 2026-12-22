import {corridor} from './corridor.js'
import {crest,rings} from './crest.js'
import {mountKeeper} from './keeper.js'
import {mountDice} from './dice.js'
import {icon} from './play-icons.js'
import {createAudio} from './audio.js'
import {createVoice} from './voice.js'
import {renderPlay} from './play.js'
import {rulesProfile} from './rules-profile.js'
import {mountRoster,canonical,heroProblems,abilityLabel} from './roster.js'

const $ = selector => document.querySelector(selector)
const root=$('#root'),modal=$('#options'),busy=$('#busy')
const read=(key,store=localStorage)=>{try{return JSON.parse(store.getItem('aetherion.'+key))}catch{return null}}
const write=(key,obj,store=localStorage)=>{try{store.setItem('aetherion.'+key,JSON.stringify(obj))}catch{}}
const esc=s=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]))
let lang=read('language')||'ru-RU',prefs={music:true,speech:true,...read('preferences')},save=read('save'),draftId=read('draft')
let catalog={},screen='main',socket,cleanup,keeper,turn=read('pending',sessionStorage),version=0,current,config,timeout,retry=300,online=false,interviewStep=0,localAI=false
let draftTimer,dirtyDraft=false,quietTurnId=null,afterDraftAction=null,setupStage='world'
const t=(r,e)=>lang==='ru-RU'?r:e
const audio=createAudio()
audio.setEnabled(prefs.music)
const speak=(s,persona='gm')=>{if(prefs.speech&&s)voice.speak(s,persona)}
function notice(s,kind="info"){
 $("#notice").dataset.kind=kind
 clearTimeout(timeout);$('#notice').textContent=s;$('#notice').classList.add('show')
 timeout=setTimeout(()=>$('#notice').classList.remove('show'),4400)
}
const speechWarnings = new Set()
function voiceNotice(message){
 if(/^(Локальный голос|Local speech is|Нажмите кнопку озвучивания|Press read aloud)/.test(message)){
    if(speechWarnings.has(message))return
    speechWarnings.add(message)
 }
 notice(message)
}
const voice=createVoice({onError:voiceNotice,onLevel:v=>keeper?.level(v),onSpectrum:v=>keeper?.spectrum?.(v),onText:text=>screen==='setup'?answer(text):screen==='play'&&send('say',text),
 onState:v=>{keeper?.phase?.(turn?'thinking':v.state==='speaking'?'speaking':v.state==='listening'?'listening':['processing','transcribing'].includes(v.state)?'thinking':'idle');audio.duck(v.state==='speaking'||v.state==='listening');document.body.dataset.voice=v.state
 const activity={listening:t('Слушаю…','Listening…'),speaking:t('Этерион говорит','Narrating'),starting:t('Включаю микрофон…','Starting microphone…'),processing:t('Обработка…','Processing…'),transcribing:t('Распознаю…','Transcribing…')}
 for(const label of document.querySelectorAll('#listen,.ae-voice-label'))label.textContent=v.interim||activity[v.state]||(v.recognitionSupported?t('Удерживай, чтобы говорить','Hold to speak'):t('Текстовый режим','Text mode'))}})
voice.setLocale(lang)
const labels=()=>({
 setting:{fantasy:t('Фэнтези','Fantasy'),cyberpunk:t('Киберпанк','Cyberpunk')},
 abilityMode:{standard:t('Стандартный набор','Standard array'),pointBuy:t('Распределить 27 очков','27 point buy'),roll:t('Бросить 4d6 × 6','Roll 4d6 × 6')},
 gravityG:{'0':'0 g','0.5':'0.5 g','1':'1 g','1.8':'1.8 g'},
 archetype:{VANGUARD:t('Страж','Vanguard'),STRIKER:t('Воитель','Striker'),MARKSMAN:t('Следопыт','Marksman'),CASTER:t('Арканист','Caster'),SUPPORT:t('Хранитель','Support'),SPECIALIST:t('Теневик','Specialist')},
 scope:{oneshot:t('Один вечер','One-shot'),campaign:t('Кампания','Campaign'),sandbox:t('Песочница','Sandbox')},
 tone:{dark:t('Мрачный','Dark'),heroic:t('Героический','Heroic'),cozy:t('Уютный','Cozy')}
})
function address(){return {campaign_id:crypto.randomUUID(),player_id:crypto.randomUUID()}}
function request(type,data={},identity=save){
 if(turn){if(turn.turn_id===quietTurnId&&type!=='DRAFT_ANSWER')afterDraftAction=()=>request(type,data,identity);return}
 turn={...identity,turn_id:crypto.randomUUID(),state_version:version,type,...data}
 if(type==='DRAFT_ANSWER'&&data.text==='')quietTurnId=turn.turn_id
 write('pending',turn,sessionStorage);waiting()
 transmit()
}
function transmit(){if(online&&turn)socket.send(JSON.stringify(turn))}
const stages=()=>[t('Законы мира','Laws of the world'),t('Герой и способности','Hero and abilities'),t('Карта и угрозы','Map and threats'),t('Первая встреча','Opening scene')]
function waiting(){
 keeper?.phase?.(turn?'thinking':'idle')
 if(!turn){busy.hidden=true;root.inert=false;return}
 if(turn.turn_id===quietTurnId){busy.hidden=true;root.inert=false;return}
 root.inert=true
 busy.hidden=false
 const words=turn.type==='FORGE'?t('Открываем вашу историю','Opening your story'):turn.type==='PREPARE_WORLD'?t('Архитектор создаёт мир и его народы…','Preparing your world and its people…'):turn.type==='EDIT_WORLD'?t('Возвращаемся к замыслу мира','Returning to your world’s premise'):turn.type==='DRAFT_ANSWER'?t('Этерион обдумывает ответ','The Storyteller is listening'):t('Связываю миры','Linking worlds')
 busy.innerHTML=`<div class="working"><img src="/sigil.svg" alt=""><div>${online?words:t('Восстанавливаю связь','Reconnecting')}</div><small id="step"></small><progress max="100"></progress></div>`
}
function send(id,text){
 if(turn)return
 voice.stop()
 if(id==='roll'){audio.sound('roll');navigator.vibrate?.(15)}
 request('TURN',{action:id,text:text?.slice(0,500)})
}
function connect(){
 socket=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/play')
 socket.onclose=()=>{online=false;status();waiting();setTimeout(connect,retry);retry=Math.min(retry*1.8,5000)}
 socket.onmessage=e=>{
  const m=JSON.parse(e.data)
  if(m.type==='HELLO'){
    online=true;catalog=m.catalog||catalog;localAI=m.localAI;retry=300;status()
    if(turn){waiting();transmit()}else if(location.hash==='#play'&&save)request('RESUME')
    else if(location.hash==='#session'&&draftId&&screen!=='setup')request('RESUME_DRAFT',{},draftId)
    return
  }
  if(m.type==='NARRATION'){
   if(!turn&&screen==='play'&&m.state_version===version&&save?.campaign_id===m.campaign_id&&m.scene_id===current?.nodes?.find(n=>n.current)?.id){
    const p=$('.ae-dialogue p')
    if(p&&m.text&&m.text!==current.gm&&!['listening','transcribing','speaking'].includes(document.body.dataset.voice)){p.textContent=m.text;speak(m.text,current.npc?'npc':'gm')}
   }
   return
  }
  if(!turn||m.turn_id!==turn.turn_id)return
  if(m.type==='FORGE_PROGRESS'){
   let list=$('.forge-steps')
   if(!list){
     list=document.createElement('ol');list.className='forge-steps'
     $('.working').append(list)
     for(const name of stages()){const row=document.createElement('li');list.append(row);row.textContent=name}
   }
   for(const [i,row] of Array.from(list.children).entries()){
      row.className=i<m.progress/25?'done':i===m.progress/25?'active':''
      const marker=document.createElement('b')
      marker.textContent=row.className==='done'?'✓':'0'+(i+1)
      row.replaceChildren(marker,stages()[i])
   }
   $('#busy progress').value=m.progress
   $('#step').textContent=(config?.heroName||'')+' · '+m.progress+'%'
   return
  }
  const prev=turn,quiet=quietTurnId===turn.turn_id&&screen==='setup'&&!!config
  quietTurnId=null
  turn=null;write('pending',null,sessionStorage);waiting()
  if(m.type==='ERROR'){
    if(m.code==='missing'&&prev.type==='RESUME'){save=null;write('save',null);home()}
    if(m.code==='missing'&&prev.type==='RESUME_DRAFT'){draftId=null;write('draft',null);home()}
    const errors={
     invalid_world:t('Не удалось подтвердить замысел мира. Проверьте описание и повторите создание.','The world premise could not be confirmed. Check its description and prepare it again.'),
     world_not_ready:t('Сначала создайте мир, затем выберите персонажа.','Create your world before choosing a character.'),
     stale_world:t('Мир изменился. Вернитесь к замыслу и создайте актуальный каталог.','The world has changed. Return to its premise and prepare a fresh catalog.'),
     character_choice:t('Выберите путь, народ и предысторию из каталога этого мира.','Choose a path, people and background from this world’s catalog.'),
     origin_bonuses:t('Проверьте бонусы предыстории: +2/+1 или +1/+1/+1 по доступным характеристикам.','Check background bonuses: +2/+1 or +1/+1/+1 among its eligible abilities.'),
     forbidden_conflict:t('Замысел противоречит указанным границам. Уточните описание мира.','The premise conflicts with your boundaries. Revise the world description.'),
     unavailable_spell:t('Эта способность сейчас недоступна вашему герою. Выберите доступное действие.','This ability is currently unavailable to your hero. Choose an available action.'),
     clarification:t('Уточните намерение: что именно вы хотите сделать?','Clarify your intent: what exactly would you like to do?'),
     world_validation_failed:t('Каталог мира не прошёл проверку. Черновик сохранён; измените замысел или повторите создание.','World catalog validation failed. Your draft is preserved; revise the premise or prepare it again.'),
     forge_failed:t('Не удалось открыть историю. Черновик сохранён; повторите подтверждение.','Your story could not be opened. Your draft is preserved; confirm again.'),
     missing:t('Сохранение не найдено на этом сервере.','Save not found on this server.')
    }
    notice(errors[m.code]||t('Действие недоступно. Проверьте параметры и попробуйте снова.','This action is unavailable. Check your choices and try again.'),'turn-error')
    afterDraftAction=null
    return
  }
  if((m.type==='DRAFT_UPDATED'||m.type==='STATE_SYNC')&&$('#notice').dataset.kind==='turn-error'){
   clearTimeout(timeout);$('#notice').classList.remove('show');$('#notice').textContent=''
  }
  if(m.type==='DRAFT_UPDATED'){
    config=quiet?{...m.config,...config,worldRoster:m.config.worldRoster,worldId:m.config.worldId}:m.config
    lang=config.locale;draftId={campaign_id:m.campaign_id,player_id:prev.player_id};write('draft',draftId)
    if(prev.type==='DRAFT_ANSWER'&&!quiet)interviewStep++
    if(!quiet){setupStage=config.worldId&&config.worldRoster?'hero':'world';setup(m.question)}
    if(afterDraftAction){const action=afterDraftAction;afterDraftAction=null;action()}
    else if(dirtyDraft)queueDraft()
    return
  }
  if(m.type!=='STATE_SYNC')return
  save={campaign_id:m.campaign_id,player_id:prev.player_id};write('save',save)
  if(prev.type==='FORGE'){draftId=null;write('draft',null)}
  version=m.state_version
  if(m.result==='stale')notice(t('В другой вкладке уже сделан ход. Мир синхронизирован.','Another tab played this turn. World synchronized.'))
  play(m.view,prev)
 }
}
const change=(next)=>{
 cleanup?.();cleanup=null;keeper=null;voice.stop()
 screen=next;document.body.dataset.screen=next;document.documentElement.lang=lang.slice(0,2)
 history.replaceState(null,'',next==='main'?location.pathname:next==='play'?'#play':'#session')
 window.scrollTo(0,0)
}
function status(){const el=$('#link');if(el){el.dataset.online=online;el.textContent=online?t('Связь установлена','Connected'):t('Подключение…','Connecting…')}}
function settings(){
 const ru=t('Настройки','Settings')
 modal.innerHTML=`<div class="settings"><h2>${ru}</h2>
 ${[['music',t('Музыка и эффекты','Music and effects')],['speech',t('Голос рассказчика','Storyteller voice')]].map(([id,l])=>`<label>${l}<input type="checkbox" name="${id}" ${prefs[id]?'checked':''}></label>`).join('')}
 <p>${t('Чтобы говорить, удерживай микрофон. Отпусти, чтобы отправить реплику. Действие можно ввести и текстом.','Hold the microphone to talk. Release to send, or type an action instead.')}</p>
 <button class="gilt" id="full">${t('На весь экран','Full screen')}</button>
 <button class="gilt" id="done">${t('Назад','Back')}</button></div>`
 modal.querySelectorAll('input').forEach(el=>el.onchange=()=>{prefs[el.name]=el.checked;write('preferences',prefs);audio.setEnabled(prefs.music);if(!prefs.speech)voice.stop()})
 $('#done').onclick=()=>modal.close()
 $('#full').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();modal.close()}catch{$('#full').textContent=t('Добавь игру на экран «Домой»','Add to Home Screen')}}
 modal.showModal()
}
function nav(back=false){
 return `<header class="nav">${back?`<button class="icon" id="back" aria-label="${t('Назад','Back')}">${icon('home')}</button>`:''}<span id="link"></span><div></div>
 ${back?'':`<select id="lang" aria-label="Language" data-testid="locale"><option value="ru-RU" ${lang==='ru-RU'?'selected':''}>RU</option><option value="en-US" ${lang==='en-US'?'selected':''}>EN</option></select>`}
 <button class="icon" aria-label="${t('Настройки','Settings')}" id="settings">${icon('gear')}</button></header>`
}
function wireNav(){status();$('#settings').onclick=settings;if($('#back'))$('#back').onclick=home}
function home(){
 change('main');current=null;audio.scene('explore')
 root.innerHTML=`<div class="menu">${nav()}<main class="titlepage">
 <div class="oracle">${rings()}<div class="gm"></div></div>
 ${crest(t('Голос миров','Voice of Worlds'))}
 <section class="join"><div class="ruling"><i></i>${t('Игроки','Players')}<i></i></div>
 <div class="seats">${[1,2,3,4].map(i=>`<button class="seat ${i===1?'chosen':''}" ${i>1?'data-table-seat="'+i+'"':'aria-pressed="true"'}><b>${i}</b><span>${i===1?t('Соло','Solo'):t('Вместе','Party')}</span></button>`).join('')}</div></section>
 <a class="shared-entry" href="/shared.html">${icon('mic')}<span><strong>${t('Один телефон на столе','One phone at the table')}</strong><small>${t('1–4 игрока · своя кнопка речи у каждого','1–4 players · a talk button for every hero')}</small></span>${icon('arrow')}</a>
 <div class="primary"><button class="gilt" id="new" data-testid="world-new">${t('Создать мир','Create world')}</button><button class="gilt" id="resume" data-testid="world-resume" ${save||draftId?'':'disabled'}>${t('Продолжить','Continue')}</button></div>
 <a class="table-entry" href="/table.html">${icon('hero')}<span><strong>${t('У каждого свой экран','Everyone has their own screen')}</strong><small>${t('2–4 игрока · разные устройства · приглашение по ссылке','2–4 players · different devices · join by link')}</small></span>${icon('arrow')}</a>
 <div class="motto">${t('Назови мир. Брось вызов судьбе.','Speak the World. Roll Your Fate.')}</div>
 </main></div>`
 wireNav()
 keeper=mountKeeper($('.gm'),'fantasy');cleanup=()=>keeper?.dispose()
 $('#lang').onchange=e=>{lang=e.target.value;write('language',lang);voice.setLocale(lang);home()}
 $('.chosen').onclick=()=>$('#new').focus()
 document.querySelectorAll('[data-table-seat]').forEach(el=>el.onclick=()=>{location.href='/shared.html?seats='+el.dataset.tableSeat})
 $('#new').onclick=()=>{
   config={worldFirst:true,strictDnd2024:true,setting:'fantasy',locale:lang,gravityG:1,tone:'heroic',scope:'campaign',worldPrompt:'',lines:'',veils:''}
   setupStage='world'
   interviewStep=0;draftId=address()
   request('SESSION_CREATE',{locale:lang,player_count:1,config},draftId)
 }
 $('#resume').onclick=()=>save?request('RESUME'):request('RESUME_DRAFT',{},draftId)
 if(save&&draftId){
  const draft=document.createElement('button');draft.className='restore-draft'
  draft.textContent=t('Вернуться к сотворению мира','Continue world creation')
  draft.onclick=()=>request('RESUME_DRAFT',{},draftId)
  $('.motto').replaceChildren(draft)
 }
}
function selected(key,label,glyph){
 const list=catalog[key]?Object.fromEntries(catalog[key].map(x=>[x.id,x.name[lang==='ru-RU'?'ru':'en']])):labels()[key]
 if(key==='backgroundId')return `<label class="choice">${icon(glyph)}<div><small>${label}</small><select name="backgroundId"><option value="">${t('По классу','Class default')}</option>${Object.entries(list).map(([id,name])=>`<option value="${esc(id)}" ${config[key]===id?'selected':''}>${esc(name)}</option>`).join('')}</select></div></label>`
 return `<label class="choice">${icon(glyph)}<div><small>${label}</small><select name="${key}">${Object.entries(list).map(([v,name])=>`<option value="${v}" ${String(config[key])===v?'selected':''}>${name}</option>`).join('')}</select></div></label>`
}
const stats=['str','dex','con','int','wis','cha'],costs=[0,1,2,3,4,5,7,9]
function updateScores(reset=false){
 const area=$('#score-fields'),mode=$('[name=abilityMode]').value
 const klass=catalog.classId?.find(c=>c.id===canonical(config.classId))
 if(!klass||mode==='roll'){
  area.innerHTML=`<p>${mode==='roll'?t('Сервер бросит 4d6 шесть раз при начале истории. В каждом броске остаются три старшие кости. Лучшие значения получат ключевые характеристики выбранного пути.','The server will roll 4d6 six times when your story begins, keeping the highest three. Your chosen path determines which abilities get the best scores.'):t('Выберите путь героя, чтобы распределить характеристики.','Choose a hero path to assign your ability scores.')}</p>`
  return
 }
 const initial=(!reset&&config.baseScores)||klass.defaultStats
 const values=mode==='pointBuy'?[8,9,10,11,12,13,14,15]:[15,14,13,12,10,8]
 area.innerHTML=`<div class="ae-assign">${stats.map((key,i)=>`<label>${t(['СИЛ','ЛОВ','ТЕЛ','ИНТ','МДР','ХАР'][i],key.toUpperCase())}<select data-stat="${key}">${values.map(v=>`<option ${initial[key]===v?'selected':''}>${v}</option>`).join('')}</select></label>`).join('')}</div><output aria-live="polite" id="score-summary"></output>`
 area.onchange=e=>{
  const sel=e.target
  if(mode==='standard'&&sel.dataset.stat){
   const duplicate=[...area.querySelectorAll('select')].find(x=>x!==sel&&x.value===sel.value)
   if(duplicate) duplicate.value=sel.dataset.previous
  }
  tallyScores()
 }
 tallyScores()
}
function tallyScores(){
 const selects=[...document.querySelectorAll('[data-stat]')]
 if(!selects.length)return true
 const sum=selects.reduce((s,x)=>s+costs[Number(x.value)-8],0)
 const buying=$('[name=abilityMode]')?.value==='pointBuy'
 selects.forEach(x=>x.dataset.previous=x.value)
 $('#score-summary').textContent=buying?`${t('Осталось очков','Points remaining')} · ${27-sum}`:t('При выборе значения характеристики меняются местами.','Select a score to swap the two attributes.')
 $('#score-summary').classList.toggle('over',buying&&sum>27)
 return !buying||sum<=27
}
function wireConfig(value){
 const {worldRoster,seed,...compact}=value
 const choices=['classId','speciesId','backgroundId']
 return Object.fromEntries(Object.entries(compact).filter(([key,v])=>
  !(choices.includes(key)&&!v)&&!(['abilityMode','baseScores'].includes(key)&&!compact.classId)
 ).map(([key,v])=>[key,choices.includes(key)?canonical(v):v]))
}
function gather(){
 const form=$('#brief')
 if(!form)return {...config}
 const values=Object.fromEntries(new FormData(form))
 const scores=[...document.querySelectorAll('[data-stat]')]
 const baseScores=values.abilityMode==='roll'?undefined:scores.length?Object.fromEntries(scores.map(x=>[x.dataset.stat,Number(x.value)])):config.baseScores
 return {...config,...values,strictDnd2024:form.elements.strictDnd2024?form.elements.strictDnd2024.checked:config.strictDnd2024===true,baseScores,archetype:catalog.classId?.find(c=>c.id===canonical(values.classId||config.classId))?.archetype||config.archetype,
 gravityG:Number(values.gravityG??config.gravityG??1),heroName:(values.heroName??config.heroName??'').trim(),worldPrompt:(values.worldPrompt??config.worldPrompt??'').trim()}
}
function queueDraft(delay=700){
 clearTimeout(draftTimer);dirtyDraft=true
 draftTimer=setTimeout(()=>{
  if(screen!=='setup'||!draftId)return
  if(turn)return
  config=gather()
  if(!tallyScores())return
  dirtyDraft=false
  request('DRAFT_ANSWER',{config:wireConfig(config),text:''},draftId)
 },delay)
}
function answer(text){
 if(!text?.trim()||turn)return
 if(!tallyScores()){notice(t('Снизьте характеристики до бюджета 27 очков.','Reduce scores to the 27 point budget.'));return}
 config=gather();clearTimeout(draftTimer);dirtyDraft=false
 request('DRAFT_ANSWER',{config:wireConfig(config),text},draftId)
}
function prepareWorld(){
 config=gather()
 if(!config.worldPrompt){notice(t('Опишите мир или расскажите о нём Этериону.','Describe your world or tell Aetherion about it.'));$('[data-testid=world-prompt]')?.focus();return}
 clearTimeout(draftTimer);dirtyDraft=false;voice.stop()
 request('PREPARE_WORLD',{config:wireConfig(config),offline:!localAI},draftId)
}
function editWorld(){
 config=gather();clearTimeout(draftTimer);dirtyDraft=false
 request('EDIT_WORLD',{config:wireConfig(config)},draftId)
}
function forge(){
 config=gather()
 const problems=heroProblems(config,t)
 if(problems.length){notice(problems[0]);return}
 if(!tallyScores()){notice(t('Снизьте характеристики до бюджета 27 очков.','Reduce scores to the 27 point budget.'));return}
 clearTimeout(draftTimer);dirtyDraft=false;voice.stop();audio.sound('forge')
 request('FORGE',{config:wireConfig(config),offline:!localAI},draftId)
}
function worldPassport(roster){
 const o=roster.ontology
 return `<section class="world-passport" data-testid="world-passport"><div class="world-passport-mark">${icon('rune')}</div><div><span class="roster-eyebrow">${t('Ваш мир создан','Your world is ready')}</span><h2>${esc(o.worldName)}</h2><p>${esc(o.corePremise)}</p></div><button type="button" class="text-action" data-testid="world-edit">${t('Изменить мир','Edit world')} ↗</button>
 <details class="world-laws"><summary>${t('Законы и устройство мира','World laws & culture')}</summary><dl>${[[t('Источник силы','Source of power'),o.powerParadigm],[t('Подавление силы','Suppression'),o.suppressionRule],[t('Материальная культура','Material culture'),o.materialCulture],[t('Валюта','Currency'),o.currencyName],[t('Короткий отдых · 1 час','Short rest · 1 hour'),o.shortRestName],[t('Долгий отдых · 8 часов','Long rest · 8 hours'),o.longRestName],[t('Настройка · до 3 предметов','Attunement · up to 3 items'),o.attunementName]].map(([k,v])=>`<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl><p>${esc(config.worldPrompt)}</p></details></section>`
}
function reviewHero(){
 config=gather()
 const problems=heroProblems(config,t)
 if(!tallyScores())problems.push(t('Превышен бюджет 27 очков.','The 27 point budget is exceeded.'))
 const errors=$('#hero-errors')
 if(problems.length){errors.hidden=false;errors.innerHTML=problems.map(s=>`<li>${esc(s)}</li>`).join('');errors.focus();return}
 setupStage='review';setup('',false);queueDraft(0)
}
function heroReview(){
 const roster=config.worldRoster,find=(list,key)=>roster[list].find(c=>canonical(c.canonicalId)===canonical(config[key]))
 const klass=find('classes','classId'),species=find('species','speciesId'),background=find('backgrounds','backgroundId')
 return `<div class="hero-review" data-testid="hero-confirmation"><span class="roster-eyebrow">${t('Готовность · 1 из 1','Readiness · 1 of 1')}</span><div class="review-sigil">${icon('hero')}</div><h2>${esc(config.heroName)}</h2><p class="review-world">${esc(roster.ontology.worldName)}</p><dl>${[[t('Путь','Path'),klass.diegeticName],[t('Народ','People'),species.diegeticName],[t('Предыстория','Background'),background.diegeticName],[t('Культурный путь','Cultural path'),config.culturePath==='follow'?t('Следовать пути народа','Follow your people'):t('Пойти наперекор','Defy expectations')],[t('Бонусы происхождения','Origin bonuses'),Object.entries(config.originBonuses).map(([key,v])=>`${abilityLabel(key,t)} +${v}`).join(' · ')],[t('Характеристики','Abilities'),config.abilityMode==='roll'?t('Сервер бросит 4d6 × 6','Server rolls 4d6 × 6'):stats.map(key=>`${abilityLabel(key,t)} ${config.baseScores?.[key]}`).join(' · ')]].map(([key,v])=>`<div><dt>${key}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl><p>${esc(klass.tagline)}</p><p class="roster-footnote">${t('После подтверждения Архитектор подготовит карту, угрозы и первую сцену вашей истории.','After you confirm, the Architect will prepare your map, threats and opening scene.')}</p><button class="gilt" type="submit" id="forge" data-testid="forge">${t('Начать историю','Begin your story')} ${icon('arrow')}</button><button type="button" class="text-action" data-testid="hero-back">← ${t('Вернуться к персонажу','Back to character')}</button></div>`
}
function sessionBoundaries(locked){
 const heading=t('Физика мира и личные границы','World physics & personal boundaries')
 const content=locked?`<p>${t('Гравитация','Gravity')}: ${Number(config.gravityG??1)} g</p><p>${t('Исключить из истории','Exclude from the story')}: ${esc(config.lines)||t('Не указано','Not specified')}</p><p>${t('Оставить за кадром','Keep offscreen')}: ${esc(config.veils)||t('Не указано','Not specified')}</p><button type="button" class="text-action" data-testid="world-edit-limits">${t('Изменить замысел и границы','Edit premise & boundaries')} ↗</button>`:`<div class="choices">${selected('gravityG',t('Гравитация','Gravity'),'moon')}</div><label>${t('Исключить из истории','Exclude from the story')}<input maxlength="500" name="lines" value="${esc(config.lines)}" placeholder="${t('Темы, которых не должно быть','Topics that must not appear')}"></label><label>${t('Оставить за кадром','Keep offscreen')}<input maxlength="500" name="veils" value="${esc(config.veils)}" placeholder="${t('Темы без подробного описания','Topics without detailed depiction')}"></label>`
 return `<details class="session-boundaries"><summary>${heading}</summary>${content}</details>`
}
function setup(question,announce=true){
 change('setup');voice.setLocale(lang)
 const locked=!!(config.worldId&&config.worldRoster)
 if(!locked)setupStage='world'
 if(locked&&!config.abilityMode)config.abilityMode='standard'
 const welcome=locked?t('Мир обрёл форму. Кем вы станете в этой истории? Изучите пути, народы и предыстории этого мира.','Your world has taken shape. Who will you become? Explore its paths, peoples and backgrounds.'):t('Я — Этерион, голос миров. Расскажите, какой мир вы хотите сотворить. Всё начинается с вашей идеи.','I am Aetherion, the voice of worlds. Tell me the world you want to create. Everything begins with your idea.')
 const review=locked&&setupStage==='review'
 root.innerHTML=`<div class="setup session-zero ${locked?'world-locked':'world-unlocked'} ${review?'session-review':''}">${nav(true)}<div class="session-heading"><span>${t('НУЛЕВАЯ СЕССИЯ','SESSION ZERO')}</span><h1>${t('Мир и ваш герой','Your world. Your hero.')}</h1><ol class="session-steps" aria-label="${t('Этапы создания','Creation steps')}">${[[t('Замысел мира','World premise'),!locked],[t('Ваш персонаж','Your character'),locked&&!review],[t('Начало истории','Begin your story'),review]].map(([text,active],i)=>`<li ${active?'aria-current="step"':''} class="${(i===0&&locked)||(i===1&&review)?'done':''}"><b>${(i===0&&locked)||(i===1&&review)?'✓':'0'+(i+1)}</b><span>${text}</span></li>`).join('')}</ol></div><main class="workshop"><aside class="guide"><div class="ruling"><i></i>${t('Рассказчик','The Storyteller')}<i></i></div><div class="oracle">${rings()}<div class="gm"></div></div><p id="question">${esc(question||welcome)}</p><div class="interview"><button type="button" id="talk" data-testid="session-microphone" aria-label="${t('Удерживайте, чтобы говорить','Hold to speak')}">${icon('mic')}</button><span id="listen">${t('Удерживайте, чтобы говорить','Hold to speak')}</span></div><div class="session-guide-note">${t('Ваш голос задаёт направление. Выбор всегда за вами.','Your voice sets the direction. The choice is always yours.')}</div></aside>
 <form id="brief" data-revision="${interviewStep}" data-stage="${locked?review?'review':'hero':'world'}">${locked?worldPassport(config.worldRoster):`<div class="world-intro"><span class="roster-eyebrow">${t('01 · Дайте миру голос','01 · Give your world a voice')}</span><h2>${t('Каким будет ваш мир?','What is your world like?')}</h2><p>${t('Эпоха, необычный закон, источник силы, главный конфликт — начните с того, что вас вдохновляет.','An era, an extraordinary law, a source of power, a central conflict — start with what inspires you.')}</p></div><label class="world-prompt-label" for="world-prompt">${t('Ваш замысел','Your premise')}</label><div class="promptbox"><textarea id="world-prompt" name="worldPrompt" data-testid="world-prompt" maxlength="1200" rows="5" placeholder="${t('Город над облаками, где каждый звук меняет реальность. Кто хранит тишину — и почему?','A city above the clouds, where every sound changes reality. Who guards the silence — and why?')}">${esc(config.worldPrompt)}</textarea><button type="button" data-testid="answer" id="answer" class="icon" aria-label="${t('Обсудить замысел с рассказчиком','Discuss your premise with the storyteller')}">${icon('arrow')}</button></div><div class="world-prompt-actions"><span>${t('Можно написать или рассказать голосом','Type or describe it in your own voice')}</span><button type="button" id="auto" data-testid="world-inspire">${t('Предложи идею','Inspire me')} ✧</button></div><div class="choices world-parameters"><label class="choice"><div><small>${t('Сеттинг','Setting')}</small><input name="setting" maxlength="64" value="${esc(config.setting||'')}" placeholder="${t('Например: нуар, космоопера','For example: noir, space opera')}" list="world-settings"><datalist id="world-settings"><option value="fantasy">${t('Фэнтези','Fantasy')}</option><option value="cyberpunk">${t('Киберпанк','Cyberpunk')}</option><option value="noir">${t('Нуар','Noir')}</option></datalist></div></label>${selected('tone',t('Тон истории','Story tone'),'moon')}${selected('scope',t('Масштаб истории','Story scope'),'map')}</div>`}
 ${review?heroReview():locked?`<div class="hero-intro"><span class="roster-eyebrow">${t('02 · Найдите себя в этом мире','02 · Find yourself in this world')}</span><h2>${t('Кем вы станете?','Who will you become?')}</h2><p>${t('Откройте карточку, изучите её особенности и сделайте свой выбор.','Open a card, discover its features and make your choice.')}</p></div><div id="world-roster" data-testid="world-roster"></div><label class="hero-input">${icon('hero')}<span>${t('Имя героя','Hero name')}</span><input name="heroName" maxlength="60" aria-label="${t('Имя героя','Hero name')}" data-testid="hero-name" placeholder="${t('Как вас будут звать?','What will they call you?')}" value="${esc(config.heroName)}"></label><details class="hero-abilities" open><summary>${t('Характеристики героя','Hero abilities')}</summary>${selected('abilityMode',t('Способ определения','Ability generation'),'shield')}<div id="score-fields"></div></details>`:''}
 ${rulesProfile(config,t,{editable:!locked})}
 ${!review?`${sessionBoundaries(locked)}<ul id="hero-errors" class="hero-errors" tabindex="-1" hidden></ul><div class="session-footer"><span data-testid="session-readiness">${locked?t('Каждый выбор определяет вашу историю','Every choice shapes your story'):t('Сначала мир. Затем его герои.','First the world. Then its heroes.')}</span><button class="gilt" type="submit" id="${locked?'hero-review':'world-prepare'}" data-testid="${locked?'hero-review':'world-prepare'}">${locked?t('Подтвердить персонажа','Review character'):t('Создать мир','Create world')} ${icon('arrow')}</button></div>`:''}</form></main></div>`
 wireNav()
 keeper=mountKeeper($('.gm'),config.setting||'fantasy')
 const unbind=voice.bind($('#talk'))
 cleanup=()=>{unbind?.();keeper?.dispose()}
 if(locked){$('[data-testid=world-edit]').onclick=editWorld;if($('[data-testid=world-edit-limits]'))$('[data-testid=world-edit-limits]').onclick=editWorld}
 if(locked&&!review){
  mountRoster($('#world-roster'),{getConfig:()=>config,t,esc,icon,onChange:patch=>{
   config={...gather(),...patch}
   if(Object.hasOwn(patch,'classId')){config.baseScores=undefined;updateScores(true);config={...gather(),...patch}}
   $('#hero-errors').hidden=true;queueDraft();updateReadiness()
  }})
  $('[name=abilityMode]').onchange=()=>{config=gather();config.baseScores=undefined;updateScores(true);config=gather();queueDraft()}
  updateScores()
 }
 if(review)$('[data-testid=hero-back]').onclick=()=>{setupStage='hero';setup('',false)}
 if(!locked){$('#answer').onclick=()=>answer($('[name=worldPrompt]').value);$('#auto').onclick=()=>answer(t('Предложи идею необычного мира. Героя я выберу после создания мира.','Suggest an unusual world. I will choose my hero after the world is created.'))}
 $('#brief').onsubmit=e=>{e.preventDefault();if(review)forge();else if(locked)reviewHero();else prepareWorld()}
 $('#brief').oninput=()=>{config=gather();const profile=$('[data-rules-summary]');if(profile)profile.innerHTML=rulesProfile(config,t,{summaryOnly:true});queueDraft();updateReadiness()}
 if(!review)updateReadiness()
 if(announce)speak(question||welcome)
}
function updateReadiness(){
 const button=$('[data-testid=world-prepare]')
 if(button){button.disabled=!config.worldPrompt?.trim();return}
 const label=$('[data-testid=session-readiness]')
 if(label){const selected=['classId','speciesId','backgroundId'].filter(key=>config[key]).length;label.textContent=`${t('Выбрано','Chosen')} ${selected}/3 · ${config.heroName?t('Герой назван','Hero named'):t('Назовите героя','Name your hero')}`}
}
function followDie(host,value,roll){
 const target=keeper
 return mountDice(host,value,roll,(position,done)=>{
  if(target!==keeper)return
  if(done){target?.diceTarget?.(null);target?.diceResult?.(current.lastRoll?.face);return}
  target?.diceTarget?.({x:position.x*.36,y:-.85+position.y*.3,z:2+position.z*.12})
 })
}
function play(v,prev){
 change('play')
 if(lang!==v.locale){lang=v.locale;voice.setLocale(lang)}
 if(current&&current.hero.hp>v.hero.hp)audio.sound('hit')
 if(v.phase==='epilogue')audio.sound('win')
 current=v
 audio.scene(v.enemy?.phase===2?'boss_phase_2':v.enemy?'combat':v.pendingRoll?'mystery':'explore')
 cleanup=renderPlay(root,v,{send,home,settings,mic:button=>voice.bind(button),catalog,dice:followDie,keeper:(el,mode)=>(keeper=mountKeeper(el,mode)),sound:id=>audio.sound(id)})
 keeper?.emotion?.(v.phase==='death'?'sympathetic':v.phase==='epilogue'?'triumphant':v.hero.hp<v.hero.maxHp*.3?'urgent':v.enemy?'warning':v.npc?'amused':'mysterious')
 if(prev.type!=='RESUME'&&!v.pendingRoll)speak(v.gm,v.npc?'npc':'gm')
}
document.addEventListener('pointerdown',()=>audio.unlock(),{passive:true})
document.addEventListener('keydown',()=>audio.unlock())
document.addEventListener('click',e=>{if(e.target.closest('button'))audio.sound('tap')})
const initialHash=location.hash
home()
if(['#play','#session'].includes(initialHash))history.replaceState(null,'',initialHash)
connect()
try{corridor($('#sky'))}catch(e){console.warn('Corridor in low graphics mode')}

