import {corridor} from './corridor.js'
import {crest,rings} from './crest.js'
import {mountKeeper} from './keeper.js'
import {mountDice} from './dice.js'
import {icon} from './play-icons.js'
import {createAudio} from './audio.js'
import {createVoice} from './voice.js'
import {renderPlay} from './play.js'

const $ = selector => document.querySelector(selector)
const root=$('#root'),modal=$('#options'),busy=$('#busy')
const read=(key,store=localStorage)=>{try{return JSON.parse(store.getItem('aetherion.'+key))}catch{return null}}
const write=(key,obj,store=localStorage)=>{try{store.setItem('aetherion.'+key,JSON.stringify(obj))}catch{}}
const esc=s=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]))
let lang=read('language')||'ru-RU',prefs={music:true,speech:true,...read('preferences')},save=read('save'),draftId=read('draft')
let catalog={},screen='main',socket,cleanup,keeper,turn=read('pending',sessionStorage),version=0,current,config,timeout,retry=300,online=false,interviewStep=0,localAI=false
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
 if(turn)return
 turn={...identity,turn_id:crypto.randomUUID(),state_version:version,type,...data}
 write('pending',turn,sessionStorage);waiting()
 transmit()
}
function transmit(){if(online&&turn)socket.send(JSON.stringify(turn))}
const stages=()=>[t('Законы мира','Laws of the world'),t('Герой и способности','Hero and abilities'),t('Карта и угрозы','Map and threats'),t('Первая встреча','Opening scene')]
function waiting(){
 keeper?.phase?.(turn?'thinking':'idle')
 if(!turn){busy.hidden=true;root.inert=false;return}
 root.inert=true
 busy.hidden=false
 const words=turn.type==='FORGE'?t('Архитектор создаёт мир','The Architect is weaving a world'):turn.type==='DRAFT_ANSWER'?t('Этерион обдумывает ответ','The Storyteller is listening'):t('Связываю миры','Linking worlds')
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
   if(!turn&&screen==='play'&&m.state_version===version&&save?.campaign_id===m.campaign_id){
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
  const prev=turn
  turn=null;write('pending',null,sessionStorage);waiting()
  if(m.type==='ERROR'){
    if(m.code==='missing'&&prev.type==='RESUME'){save=null;write('save',null);home()}
    if(m.code==='missing'&&prev.type==='RESUME_DRAFT'){draftId=null;write('draft',null);home()}
    notice(prev.type==='FORGE'?t('Не удалось создать мир. Проверьте параметры героя и повторите попытку.','World creation failed. Please check your character and try again.'):m.code==='missing'?t('Сохранение не найдено на этом сервере','Save not found on this server'):t('Действие недоступно. Попробуй другой подход.','That action is unavailable. Try another approach.'),'turn-error')
    return
  }
  if((m.type==='DRAFT_UPDATED'||m.type==='STATE_SYNC')&&$('#notice').dataset.kind==='turn-error'){
   clearTimeout(timeout);$('#notice').classList.remove('show');$('#notice').textContent=''
  }
  if(m.type==='DRAFT_UPDATED'){
    config=m.config;lang=config.locale;draftId={campaign_id:m.campaign_id,player_id:prev.player_id};write('draft',draftId)
    if(prev.type==='DRAFT_ANSWER')interviewStep++
    setup(m.question)
    if(m.confirm&&config.heroName&&config.worldPrompt)forge()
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
 <div class="seats">${[1,2,3,4].map(i=>`<button class="seat ${i===1?'chosen':''}" ${i>1?'aria-disabled="true"':'aria-pressed="true"'}><b>${i}</b><span>${i===1?t('Соло','Solo'):'<svg viewBox="0 0 24 24"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>'}</span></button>`).join('')}</div></section>
 <div class="primary"><button class="gilt" id="new" data-testid="world-new">${t('Создать мир','Create world')}</button><button class="gilt" id="resume" data-testid="world-resume" ${save||draftId?'':'disabled'}>${t('Продолжить','Continue')}</button></div>
 <div class="motto">${t('Назови мир. Брось вызов судьбе.','Speak the World. Roll Your Fate.')}</div>
 </main></div>`
 wireNav()
 keeper=mountKeeper($('.gm'),'fantasy');cleanup=()=>keeper?.dispose()
 $('#lang').onchange=e=>{lang=e.target.value;write('language',lang);voice.setLocale(lang);home()}
 $('.chosen').onclick=()=>$('#new').focus()
 document.querySelectorAll('.seat[aria-disabled]').forEach(el=>el.onclick=()=>notice(t('Сейчас доступна одиночная игра. Групповой режим появится позже.','Solo is available now. Party play is coming later.')))
 $('#new').onclick=()=>{
   config={locale:lang,setting:'fantasy',archetype:'VANGUARD',classId:'barbarian',speciesId:'human',gravityG:1,tone:'heroic',scope:'campaign',worldPrompt:'',heroName:'',lines:'',veils:''}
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
 const klass=catalog.classId.find(c=>c.id===$('[name=classId]').value)
 if(!klass||mode==='roll'){
  area.innerHTML=`<p>${t('Сервер бросит 4d6 шесть раз при создании мира. В каждом броске остаются три старшие кости. Лучшие значения получат ключевые характеристики класса.','The server will roll 4d6 six times at world creation, keeping the highest three. Your class determines which attributes get the best scores.')}</p>`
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
 const buying=$('[name=abilityMode]').value==='pointBuy'
 selects.forEach(x=>x.dataset.previous=x.value)
 $('#score-summary').textContent=buying?`${t('Осталось очков','Points remaining')} · ${27-sum}`:t('При выборе значения характеристики меняются местами.','Select a score to swap the two attributes.')
 $('#score-summary').classList.toggle('over',buying&&sum>27)
 return !buying||sum<=27
}
function gather(){
 const values=Object.fromEntries(new FormData($('#brief')))
 const archetype=catalog.classId?.find(c=>c.id===values.classId)?.archetype||config.archetype
 const baseScores=values.abilityMode==='roll'?undefined:Object.fromEntries([...document.querySelectorAll('[data-stat]')].map(x=>[x.dataset.stat,Number(x.value)]))
 return {...config,...values,baseScores,archetype,gravityG:Number(values.gravityG??1),backgroundId:values.backgroundId||undefined,heroName:values.heroName.trim(),worldPrompt:values.worldPrompt.trim()}
}
function answer(text){
 if(!text?.trim()||turn)return
 if(!tallyScores()){notice(t('Снизь характеристики до бюджета 27 очков.','Reduce scores to the 27 point budget.'));return}
 const cfg=gather();cfg.worldPrompt=config.worldPrompt||''
 request('DRAFT_ANSWER',{config:cfg,text},draftId)
}
function forge(){
 if(!tallyScores()){notice(t('Снизь характеристики до бюджета 27 очков.','Reduce scores to the 27 point budget.'));return}
 const cfg=gather()
 if(!cfg.heroName||!cfg.worldPrompt){notice(t('Назови героя и опиши мир или нажми «Придумай сам».','Name your hero and describe a world, or choose “Surprise me”.'));return}
 voice.stop();audio.sound('forge')
 request('FORGE',{config:cfg,offline:!localAI},draftId)
}
function setup(question){
 change('setup');voice.setLocale(lang)
 const welcome=t('Приветствую, искатель. Я — Этерион, голос миров. Какой мир ты хочешь сотворить сегодня?','Welcome, seeker. I am Aetherion, the voice of worlds. What world shall we create today?')
 root.innerHTML=`<div class="setup">${nav(true)}<main class="workshop"><div class="guide">
 <div class="oracle">${rings()}<div class="gm"></div></div><div class="ruling"><i></i>${t('Этерион','Aetherion')}<i></i></div>
 <p id="question">${esc(question||welcome)}</p></div>
 <form id="brief" data-revision="${interviewStep}"><h2>${t('Сотворение мира','World creation')}</h2>
 <div class="promptbox"><textarea name="worldPrompt" data-testid="world-prompt" maxlength="1200" rows="2" aria-label="${t('Описание мира','World description')}" placeholder="${t('Например, город над облаками, где каждый звук становится заклинанием…','A city in the clouds where every sound becomes a spell…')}">${esc(config.worldPrompt)}</textarea>
 <button type="button" data-testid="answer" id="answer" class="icon" aria-label="${t('Передать рассказчику','Send to storyteller')}">${icon('arrow')}</button></div>
 <div class="interview"><button type="button" id="auto">${t('Придумай сам','Surprise me')}</button><button type="button" id="talk" aria-label="${t('Говорить','Speak')}">${icon('mic')}</button><span id="listen">${t('Удерживай, чтобы говорить','Hold to speak')}</span></div>
 <div class="choices">${selected('setting',t('Мир','World'),'rune')}${selected('tone',t('Тон','Tone'),'moon')}${selected(catalog.classId?'classId':'archetype',t('Класс героя','Hero class'),'shield')}${selected('scope',t('Масштаб','Scale'),'map')}</div>
 <label class="hero-input">${icon('hero')}<input name="heroName" maxlength="60" aria-label="${t('Имя героя','Hero name')}" data-testid="hero-name" placeholder="${t('Имя героя','Hero name')}" value="${esc(config.heroName)}"></label>
 <details><summary>${t('Происхождение, физика и границы','Origins, physics and boundaries')}</summary>
 <div class="choices origins">${selected('speciesId',t('Народ','Species'),'hero')}${selected('backgroundId',t('Предыстория','Background'),'map')}${selected('gravityG',t('Гравитация','Gravity'),'moon')}</div>
 ${selected('abilityMode',t('Характеристики','Abilities'),'shield')}<div id="score-fields"></div>
 <label>${t('Исключить','Avoid')}<input maxlength="500" name="lines" value="${esc(config.lines)}"></label>
 <label>${t('Оставить за кадром','Keep offscreen')}<input maxlength="500" name="veils" value="${esc(config.veils)}"></label>
 <p>${esc([config.playerConcept,...config.laws||[]].filter(Boolean).join(' · '))}</p></details>
 <button class="gilt" type="submit" id="forge" data-testid="forge">${t('Сотворить мир','Forge world')}</button></form></main></div>`
 wireNav()
 keeper=mountKeeper($('.gm'),config.setting)
 $('#brief [name=classId]').onchange=()=>updateScores(true)
 $('#brief [name=abilityMode]').onchange=()=>updateScores(true)
 updateScores()
 const unbind=voice.bind($('#talk'))
 cleanup=()=>{unbind?.();keeper?.dispose()}
 $('#answer').onclick=()=>answer($('#brief textarea').value)
 $('#auto').onclick=()=>answer(t('Придумай сам','Surprise me'))
 $('#brief').onsubmit=e=>{e.preventDefault();forge()}
 $('#brief').oninput=()=>$('#forge').classList.toggle('lit',!!(gather().heroName&&gather().worldPrompt))
 $('#brief').oninput()
 $('#brief select[name=setting]').onchange=e=>{keeper.dispose();keeper=mountKeeper($('.gm'),e.target.value)}
 speak(question||welcome)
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

