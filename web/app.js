import {tableText} from './shared-locale.js'
import {corridor} from './corridor.js'
import {crest,rings} from './crest.js'
import {mountKeeper} from './keeper.js'
import {mountDice,mountDiceBatches,normalizePolyhedralResults} from './dice.js'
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
let catalog={},screen='main',socket,cleanup,keeper,turn=read('pending',sessionStorage),version=0,geometryDigest,current,config,timeout,retry=300,online=false,interviewStep=0,localAI=false
let draftTimer,dirtyDraft=false,quietTurnId=null,afterDraftAction=null,setupStage='world'
const ui=(key,args={})=>tableText(lang,key,args)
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
 const activity={listening:ui('SoloListening'),speaking:ui('SoloNarrating'),starting:ui('SoloStartingMicrophone'),processing:ui('SoloProcessing'),transcribing:ui('SoloTranscribing')}
 for(const label of document.querySelectorAll('#listen,.ae-voice-label'))label.textContent=v.interim||activity[v.state]||(v.recognitionSupported?ui('SoloHoldToSpeak'):ui('SoloTextMode'))}})
voice.setLocale(lang)
const labels=()=>({
 setting:{fantasy:ui('SoloFantasy'),cyberpunk:ui('SoloCyberpunk')},
 abilityMode:{standard:ui('SoloStandardArray'),pointBuy:ui('SoloPointBuy'),roll:ui('SoloRollAbilityScores')},
 gravityG:Object.fromEntries([0,.5,1,1.8].map(Gravity=>[String(Gravity),ui('SoloGravityValue',{Gravity})])),
 archetype:{VANGUARD:ui('SoloVanguard'),STRIKER:ui('SoloStriker'),MARKSMAN:ui('SoloMarksman'),CASTER:ui('SoloCaster'),SUPPORT:ui('SoloSupport'),SPECIALIST:ui('SoloSpecialist')},
 scope:{oneshot:ui('SoloOneShot'),campaign:ui('SoloCampaign'),sandbox:ui('SoloSandbox')},
 tone:{dark:ui('SoloDark'),heroic:ui('SoloHeroic'),cozy:ui('SoloCozy')}
})
function address(){return {campaign_id:crypto.randomUUID(),player_id:crypto.randomUUID()}}
function request(type,data={},identity=save){
 if(turn){if(turn.turn_id===quietTurnId&&type!=='DRAFT_ANSWER')afterDraftAction=()=>request(type,data,identity);return}
 turn={...identity,turn_id:crypto.randomUUID(),state_version:version,type,...data}
 if(type==='TURN'&&geometryDigest)turn.geometry_digest=geometryDigest
 if(type==='DRAFT_ANSWER'&&data.text==='')quietTurnId=turn.turn_id
 write('pending',turn,sessionStorage);waiting()
 transmit()
}
function transmit(){if(online&&turn)socket.send(JSON.stringify(turn))}
const stages=()=>[ui('SoloForgeWorldLaws'),ui('SoloForgeHeroAbilities'),ui('SoloForgeMapThreats'),ui('SoloForgeOpeningScene')]
function waiting(){
 keeper?.phase?.(turn?'thinking':'idle')
 if(!turn){busy.hidden=true;root.inert=false;return}
 if(turn.turn_id===quietTurnId){busy.hidden=true;root.inert=false;return}
 root.inert=true
 busy.hidden=false
 const words=turn.type==='FORGE'?ui('SoloOpeningStory'):turn.type==='PREPARE_WORLD'?ui('SoloPreparingWorld'):turn.type==='EDIT_WORLD'?ui('SoloReturningToPremise'):turn.type==='DRAFT_ANSWER'?ui('SoloStorytellerListening'):ui('SoloLinkingWorlds')
 busy.innerHTML=`<div class="working"><img src="/sigil.svg" alt=""><div>${online?words:ui('SoloReconnecting')}</div><small id="step"></small><progress max="100"></progress></div>`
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
   $('#step').textContent=ui('SoloForgeProgress',{HeroName:config?.heroName||'',Progress:m.progress})
   return
  }
  const prev=turn,quiet=quietTurnId===turn.turn_id&&screen==='setup'&&!!config
  quietTurnId=null
  turn=null;write('pending',null,sessionStorage);waiting()
  if(m.type==='ERROR'){
    if(m.code==='missing'&&prev.type==='RESUME'){save=null;write('save',null);home()}
    if(m.code==='missing'&&prev.type==='RESUME_DRAFT'){draftId=null;write('draft',null);home()}
    const errors={
     srd_snapshot_mismatch:ui('SrdSnapshotMismatch'),
     invalid_world:ui('SoloInvalidWorld'),
     world_not_ready:ui('SoloWorldNotReady'),
     stale_world:ui('SoloStaleWorld'),
     character_choice:ui('SoloCharacterChoice'),
     origin_bonuses:ui('SoloOriginBonusesError'),
     forbidden_conflict:ui('SoloForbiddenConflict'),
     unavailable_spell:ui('SoloUnavailableAbility'),
     clarification:ui('SoloClarifyIntent'),
     world_validation_failed:ui('SoloWorldValidationFailed'),
     forge_failed:ui('SoloForgeFailed'),
     missing:ui('SoloSaveMissing')
    }
    notice(errors[m.code]||ui('SoloActionUnavailable'),'turn-error')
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
  geometryDigest=m.geometry_digest
  if(m.result==='stale')notice(ui('SoloOtherTabSynchronized'))
  play(m.view,prev)
 }
}
const change=(next)=>{
 cleanup?.();cleanup=null;keeper=null;voice.stop()
 screen=next;document.body.dataset.screen=next;document.documentElement.lang=lang.slice(0,2)
 history.replaceState(null,'',next==='main'?location.pathname:next==='play'?'#play':'#session')
 window.scrollTo(0,0)
}
function status(){const el=$('#link');if(el){el.dataset.online=online;el.textContent=online?ui('SoloConnected'):ui('SoloConnecting')}}
function settings(){
 const ru=ui('SoloSettings')
 modal.innerHTML=`<div class="settings"><h2>${ru}</h2>
 ${[['music',ui('SoloMusicEffects')],['speech',ui('SoloStorytellerVoice')]].map(([id,l])=>`<label>${l}<input type="checkbox" name="${id}" ${prefs[id]?'checked':''}></label>`).join('')}
 <p>${ui('SoloMicrophoneInstructions')}</p>
 <p><a class="srd-license" href="/licenses/srd" target="_blank" rel="noopener noreferrer">${ui('SoloSrdAttribution')}</a></p>
 <button class="gilt" id="full">${ui('SoloFullScreen')}</button>
 <button class="gilt" id="done">${ui('Back')}</button></div>`
 modal.querySelectorAll('input').forEach(el=>el.onchange=()=>{prefs[el.name]=el.checked;write('preferences',prefs);audio.setEnabled(prefs.music);if(!prefs.speech)voice.stop()})
 $('#done').onclick=()=>modal.close()
 $('#full').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();modal.close()}catch{$('#full').textContent=ui('SoloAddHomeScreen')}}
 modal.showModal()
}
function nav(back=false){
 return `<header class="nav">${back?`<button class="icon" id="back" aria-label="${ui('Back')}">${icon('home')}</button>`:''}<span id="link"></span><div></div>
 ${back?'':`<select id="lang" aria-label="${ui('Language')}" data-testid="locale"><option value="ru-RU" ${lang==='ru-RU'?'selected':''}>RU</option><option value="en-US" ${lang==='en-US'?'selected':''}>EN</option></select>`}
 <button class="icon" aria-label="${ui('SoloSettings')}" id="settings">${icon('gear')}</button></header>`
}
function wireNav(){status();$('#settings').onclick=settings;if($('#back'))$('#back').onclick=home}
function home(){
 change('main');current=null;audio.scene('explore')
 root.innerHTML=`<div class="menu">${nav()}<main class="titlepage">
 <div class="oracle">${rings()}<div class="gm"></div></div>
 ${crest(ui('SoloVoiceOfWorlds'))}
 <section class="join"><div class="ruling"><i></i>${ui('SoloPlayers')}<i></i></div>
 <div class="seats">${[1,2,3,4].map(i=>`<button class="seat ${i===1?'chosen':''}" ${i>1?'data-table-seat="'+i+'"':'aria-pressed="true"'}><b>${i}</b><span>${i===1?ui('SoloSolo'):ui('SoloParty')}</span></button>`).join('')}</div></section>
 <a class="shared-entry" href="/shared.html">${icon('mic')}<span><strong>${ui('SoloSharedPhone')}</strong><small>${ui('SoloSharedPhoneHint')}</small></span>${icon('arrow')}</a>
 <div class="primary"><button class="gilt" id="new" data-testid="world-new">${ui('SoloCreateWorld')}</button><button class="gilt" id="resume" data-testid="world-resume" ${save||draftId?'':'disabled'}>${ui('Continue')}</button></div>
 <a class="table-entry" href="/table.html">${icon('hero')}<span><strong>${ui('SoloSeparateScreens')}</strong><small>${ui('SoloSeparateScreensHint')}</small></span>${icon('arrow')}</a>
 <div class="motto">${ui('SoloMotto')}</div>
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
  draft.textContent=ui('SoloContinueWorldCreation')
  draft.onclick=()=>request('RESUME_DRAFT',{},draftId)
  $('.motto').replaceChildren(draft)
 }
}
function selected(key,label,glyph){
 const list=catalog[key]?Object.fromEntries(catalog[key].map(x=>[x.id,x.name[lang==='ru-RU'?'ru':'en']])):labels()[key]
 if(key==='backgroundId')return `<label class="choice">${icon(glyph)}<div><small>${label}</small><select name="backgroundId"><option value="">${ui('SoloClassDefault')}</option>${Object.entries(list).map(([id,name])=>`<option value="${esc(id)}" ${config[key]===id?'selected':''}>${esc(name)}</option>`).join('')}</select></div></label>`
 return `<label class="choice">${icon(glyph)}<div><small>${label}</small><select name="${key}">${Object.entries(list).map(([v,name])=>`<option value="${v}" ${String(config[key])===v?'selected':''}>${name}</option>`).join('')}</select></div></label>`
}
const stats=['str','dex','con','int','wis','cha'],costs=[0,1,2,3,4,5,7,9]
function updateScores(reset=false){
 const area=$('#score-fields'),mode=$('[name=abilityMode]').value
 const klass=catalog.classId?.find(c=>c.id===canonical(config.classId))
 if(!klass||mode==='roll'){
  area.innerHTML=`<p>${mode==='roll'?ui('SoloRollScoresExplanation'):ui('SoloChoosePathForScores')}</p>`
  return
 }
 const initial=(!reset&&config.baseScores)||klass.defaultStats
 const values=mode==='pointBuy'?[8,9,10,11,12,13,14,15]:[15,14,13,12,10,8]
 area.innerHTML=`<div class="ae-assign">${stats.map((key,i)=>`<label>${abilityLabel(key,lang)}<select data-stat="${key}">${values.map(v=>`<option ${initial[key]===v?'selected':''}>${v}</option>`).join('')}</select></label>`).join('')}</div><output aria-live="polite" id="score-summary"></output>`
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
 $('#score-summary').textContent=buying?ui('SoloPointsRemaining',{Count:27-sum}):ui('SoloSwapScoresExplanation')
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
 if(!tallyScores()){notice(ui('SoloReduceScores'));return}
 config=gather();clearTimeout(draftTimer);dirtyDraft=false
 request('DRAFT_ANSWER',{config:wireConfig(config),text},draftId)
}
function prepareWorld(){
 config=gather()
 if(!config.worldPrompt){notice(ui('SoloDescribeWorld'));$('[data-testid=world-prompt]')?.focus();return}
 clearTimeout(draftTimer);dirtyDraft=false;voice.stop()
 request('PREPARE_WORLD',{config:wireConfig(config),offline:!localAI},draftId)
}
function editWorld(){
 config=gather();clearTimeout(draftTimer);dirtyDraft=false
 request('EDIT_WORLD',{config:wireConfig(config)},draftId)
}
function forge(){
 config=gather()
 const problems=heroProblems(config,lang)
 if(problems.length){notice(problems[0]);return}
 if(!tallyScores()){notice(ui('SoloReduceScores'));return}
 clearTimeout(draftTimer);dirtyDraft=false;voice.stop();audio.sound('forge')
 request('FORGE',{config:wireConfig(config),offline:!localAI},draftId)
}
function worldPassport(roster){
 const o=roster.ontology
 return `<section class="world-passport" data-testid="world-passport"><div class="world-passport-mark">${icon('rune')}</div><div><span class="roster-eyebrow">${ui('SoloWorldReady')}</span><h2>${esc(o.worldName)}</h2><p>${esc(o.corePremise)}</p></div><button type="button" class="text-action" data-testid="world-edit">${ui('SoloEditWorld')} ↗</button>
 <details class="world-laws"><summary>${ui('SoloWorldLawsCulture')}</summary><dl>${[[ui('SoloSourceOfPower'),o.powerParadigm],[ui('SoloSuppression'),o.suppressionRule],[ui('SoloMaterialCulture'),o.materialCulture],[ui('SoloCurrency'),o.currencyName],[ui('SoloShortRestDuration'),o.shortRestName],[ui('SoloLongRestDuration'),o.longRestName],[ui('SoloAttunementLimit'),o.attunementName]].map(([k,v])=>`<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl><p>${esc(config.worldPrompt)}</p></details></section>`
}
function reviewHero(){
 config=gather()
 const problems=heroProblems(config,lang)
 if(!tallyScores())problems.push(ui('SoloPointBudgetExceeded'))
 const errors=$('#hero-errors')
 if(problems.length){errors.hidden=false;errors.innerHTML=problems.map(s=>`<li>${esc(s)}</li>`).join('');errors.focus();return}
 setupStage='review';setup('',false);queueDraft(0)
}
function heroReview(){
 const roster=config.worldRoster,find=(list,key)=>roster[list].find(c=>canonical(c.canonicalId)===canonical(config[key]))
 const klass=find('classes','classId'),species=find('species','speciesId'),background=find('backgrounds','backgroundId')
 return `<div class="hero-review" data-testid="hero-confirmation"><span class="roster-eyebrow">${ui('SoloHeroReady')}</span><div class="review-sigil">${icon('hero')}</div><h2>${esc(config.heroName)}</h2><p class="review-world">${esc(roster.ontology.worldName)}</p><dl>${[[ui('SoloPath'),klass.diegeticName],[ui('SoloPeople'),species.diegeticName],[ui('SoloBackground'),background.diegeticName],[ui('SoloCulturalPath'),config.culturePath==='follow'?ui('SoloFollowCulture'):ui('SoloDefyCulture')],[ui('SoloOriginBonuses'),Object.entries(config.originBonuses).map(([key,v])=>`${abilityLabel(key,lang)} +${v}`).join(' · ')],[ui('SoloAbilities'),config.abilityMode==='roll'?ui('SoloServerRollsScores'):stats.map(key=>`${abilityLabel(key,lang)} ${config.baseScores?.[key]}`).join(' · ')]].map(([key,v])=>`<div><dt>${key}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl><p>${esc(klass.tagline)}</p><p class="roster-footnote">${ui('SoloPrepareStoryExplanation')}</p><button class="gilt" type="submit" id="forge" data-testid="forge">${ui('SoloBeginStory')} ${icon('arrow')}</button><button type="button" class="text-action" data-testid="hero-back">← ${ui('SoloBackToCharacter')}</button></div>`
}
function sessionBoundaries(locked){
 const heading=ui('SoloPhysicsBoundaries')
 const content=locked?`<p>${ui('SoloGravitySummary',{Gravity:Number(config.gravityG??1)})}</p><p>${ui('SoloExcludeStory')}: ${esc(config.lines)||ui('SoloNotSpecified')}</p><p>${ui('SoloKeepOffscreen')}: ${esc(config.veils)||ui('SoloNotSpecified')}</p><button type="button" class="text-action" data-testid="world-edit-limits">${ui('SoloEditPremiseBoundaries')} ↗</button>`:`<div class="choices">${selected('gravityG',ui('SoloGravity'),'moon')}</div><label>${ui('SoloExcludeStory')}<input maxlength="500" name="lines" value="${esc(config.lines)}" placeholder="${ui('SoloExcludedTopics')}"></label><label>${ui('SoloKeepOffscreen')}<input maxlength="500" name="veils" value="${esc(config.veils)}" placeholder="${ui('SoloOffscreenTopics')}"></label>`
 return `<details class="session-boundaries"><summary>${heading}</summary>${content}</details>`
}
function setup(question,announce=true){
 change('setup');voice.setLocale(lang)
 const locked=!!(config.worldId&&config.worldRoster)
 if(!locked)setupStage='world'
 if(locked&&!config.abilityMode)config.abilityMode='standard'
 const welcome=locked?ui('SoloWorldReadyWelcome'):ui('SoloWorldCreateWelcome')
 const review=locked&&setupStage==='review'
 root.innerHTML=`<div class="setup session-zero ${locked?'world-locked':'world-unlocked'} ${review?'session-review':''}">${nav(true)}<div class="session-heading"><span>${ui('SoloSessionZero')}</span><h1>${ui('SoloWorldHeroTitle')}</h1><ol class="session-steps" aria-label="${ui('SoloCreationSteps')}">${[[ui('SoloWorldPremise'),!locked],[ui('SoloYourCharacter'),locked&&!review],[ui('SoloStoryStartStep'),review]].map(([text,active],i)=>`<li ${active?'aria-current="step"':''} class="${(i===0&&locked)||(i===1&&review)?'done':''}"><b>${(i===0&&locked)||(i===1&&review)?'✓':'0'+(i+1)}</b><span>${text}</span></li>`).join('')}</ol></div><main class="workshop"><aside class="guide"><div class="ruling"><i></i>${ui('SoloStoryteller')}<i></i></div><div class="oracle">${rings()}<div class="gm"></div></div><p id="question">${esc(question||welcome)}</p><div class="interview"><button type="button" id="talk" data-testid="session-microphone" aria-label="${ui('SoloHoldToSpeakAccessible')}">${icon('mic')}</button><span id="listen">${ui('SoloHoldToSpeakAccessible')}</span></div><div class="session-guide-note">${ui('SoloVoiceDirectionHint')}</div></aside>
 <form id="brief" data-revision="${interviewStep}" data-stage="${locked?review?'review':'hero':'world'}">${locked?worldPassport(config.worldRoster):`<div class="world-intro"><span class="roster-eyebrow">${ui('SoloGiveWorldVoice')}</span><h2>${ui('SoloWorldQuestion')}</h2><p>${ui('SoloWorldInspirationHint')}</p></div><label class="world-prompt-label" for="world-prompt">${ui('SoloYourPremise')}</label><div class="promptbox"><textarea id="world-prompt" name="worldPrompt" data-testid="world-prompt" maxlength="1200" rows="5" placeholder="${ui('SoloWorldPromptExample')}">${esc(config.worldPrompt)}</textarea><button type="button" data-testid="answer" id="answer" class="icon" aria-label="${ui('SoloDiscussPremise')}">${icon('arrow')}</button></div><div class="world-prompt-actions"><span>${ui('SoloTypeOrSpeak')}</span><button type="button" id="auto" data-testid="world-inspire">${ui('SoloInspireMe')} ✧</button></div><div class="choices world-parameters"><label class="choice"><div><small>${ui('SoloSetting')}</small><input name="setting" maxlength="64" value="${esc(config.setting||'')}" placeholder="${ui('SoloSettingExample')}" list="world-settings"><datalist id="world-settings"><option value="fantasy">${ui('SoloFantasy')}</option><option value="cyberpunk">${ui('SoloCyberpunk')}</option><option value="noir">${ui('SoloNoir')}</option></datalist></div></label>${selected('tone',ui('SoloStoryTone'),'moon')}${selected('scope',ui('SoloStoryScope'),'map')}</div>`}
 ${review?heroReview():locked?`<div class="hero-intro"><span class="roster-eyebrow">${ui('SoloFindYourself')}</span><h2>${ui('SoloHeroQuestion')}</h2><p>${ui('SoloCardChoiceHint')}</p></div><div id="world-roster" data-testid="world-roster"></div><label class="hero-input">${icon('hero')}<span>${ui('SoloHeroName')}</span><input name="heroName" maxlength="60" aria-label="${ui('SoloHeroName')}" data-testid="hero-name" placeholder="${ui('SoloHeroNamePrompt')}" value="${esc(config.heroName)}"></label><details class="hero-abilities" open><summary>${ui('SoloHeroAbilities')}</summary>${selected('abilityMode',ui('SoloAbilityGeneration'),'shield')}<div id="score-fields"></div></details>`:''}
 ${rulesProfile(config,lang,{editable:!locked})}
 ${!review?`${sessionBoundaries(locked)}<ul id="hero-errors" class="hero-errors" tabindex="-1" hidden></ul><div class="session-footer"><span data-testid="session-readiness">${locked?ui('SoloChoiceShapesStory'):ui('SoloWorldBeforeHeroes')}</span><button class="gilt" type="submit" id="${locked?'hero-review':'world-prepare'}" data-testid="${locked?'hero-review':'world-prepare'}">${locked?ui('SoloReviewCharacter'):ui('SoloCreateWorld')} ${icon('arrow')}</button></div>`:''}</form></main></div>`
 wireNav()
 keeper=mountKeeper($('.gm'),config.setting||'fantasy')
 const unbind=voice.bind($('#talk'))
 cleanup=()=>{unbind?.();keeper?.dispose()}
 if(locked){$('[data-testid=world-edit]').onclick=editWorld;if($('[data-testid=world-edit-limits]'))$('[data-testid=world-edit-limits]').onclick=editWorld}
 if(locked&&!review){
  mountRoster($('#world-roster'),{getConfig:()=>config,locale:lang,esc,icon,onChange:patch=>{
   config={...gather(),...patch}
   if(Object.hasOwn(patch,'classId')){config.baseScores=undefined;updateScores(true);config={...gather(),...patch}}
   $('#hero-errors').hidden=true;queueDraft();updateReadiness()
  }})
  $('[name=abilityMode]').onchange=()=>{config=gather();config.baseScores=undefined;updateScores(true);config=gather();queueDraft()}
  updateScores()
 }
 if(review)$('[data-testid=hero-back]').onclick=()=>{setupStage='hero';setup('',false)}
 if(!locked){$('#answer').onclick=()=>answer($('[name=worldPrompt]').value);$('#auto').onclick=()=>answer(ui('SoloInspirationRequest'))}
 $('#brief').onsubmit=e=>{e.preventDefault();if(review)forge();else if(locked)reviewHero();else prepareWorld()}
 $('#brief').oninput=()=>{config=gather();const profile=$('[data-rules-summary]');if(profile)profile.innerHTML=rulesProfile(config,lang,{summaryOnly:true});queueDraft();updateReadiness()}
 if(!review)updateReadiness()
 if(announce)speak(question||welcome)
}
function updateReadiness(){
 const button=$('[data-testid=world-prepare]')
 if(button){button.disabled=!config.worldPrompt?.trim();return}
 const label=$('[data-testid=session-readiness]')
 if(label){const selected=['classId','speciesId','backgroundId'].filter(key=>config[key]).length;label.textContent=ui('SoloChosen',{Count:selected,Total:3,Status:config.heroName?ui('SoloHeroNamed'):ui('SoloNameHero')})}
}
function followDie(host,value,roll,{purpose}={}){
 const entries=normalizePolyhedralResults(value),d20=entries?.filter(entry=>entry.sides===20)||[]
 const committedFace=d20.some(entry=>entry.value===current?.lastRoll?.face)?current.lastRoll.face:d20.length===1?d20[0].value:undefined
 let target=keeper
 const resolveKeeper=()=>{if(!target)target=keeper;return target&&target===keeper?target:undefined}
 return mountDiceBatches(host,entries,roll,{mountDice,purpose,
  onPose(position,done){
   const active=resolveKeeper()
   active?.diceTarget?.(done?null:{x:position.x*.36,y:-.85+position.y*.3,z:2+position.z*.12})
  },
  onComplete(){
   const active=resolveKeeper();active?.diceTarget?.(null)
   if(committedFace!==undefined)active?.diceResult?.(committedFace)
  },
  onDispose(){if(target&&target===keeper)target.diceTarget?.(null)}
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

