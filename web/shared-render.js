import {tablePanelMarkup} from './s4-panel.js'
import {tableText} from './shared-locale.js'
import {aimHandoff,corners,tableHero,tableOrder} from './tabletop.js'
import {tableAtlas} from './table-atlas.js'
import {icon} from './play-icons.js'
import {rulesProfile} from './rules-profile.js'
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const colors=['emerald','gold','amethyst','sapphire']
let lastFloor=null
function control(label,cmd,{seat,id,kind='',disabled=false,title='',pressed,ariaLabel=''}={}){return `<button type="button" class="shared-button ${kind}" data-cmd="${cmd}" ${seat!==undefined?`data-seat="${seat}"`:''} ${id!==undefined?`data-id="${esc(id)}"`:''} ${disabled?'disabled':''} ${title?`title="${esc(title)}"`:''} ${pressed!==undefined?`aria-pressed="${pressed}"`:''} ${ariaLabel?`aria-label="${esc(ariaLabel)}"`:''}>${label}</button>`}
export function render(model){
 const ui=(key,args)=>tableText(model.locale,key,args)
 const localized=text=>(typeof text==='string'?text:text?.[model.locale==='ru-RU'?'ru':'en']??'').replace(/\s*;\s*/g,'. ')
 const room=model.room,world=model.world??{},count=Number(model.count)||1,seat=Number(model.seat)||1
 const seats=room?.seats??[],selected=seats.find(item=>item.seat_index===seat)
 const ownName=item=>item?.hero_name||ui('PlayerNumber',{SeatIndex:item?.seat_index??seat})
 const className=id=>localized(room?.world?.classes?.find(item=>item.id===id)?.name)
 const selectedColor=colors[seat-1]
  const ptt=(index,label='')=>control(`${icon('mic')}<span>${label||ui('PttShortPrompt')}</span>`,'ptt',{seat:index,kind:'shared-ptt',disabled:model.busy,ariaLabel:index===0?ui('PttWorldAria'):ui('PttSeatAria',{SeatIndex:index})})
 const transcript=model.transcript?`<section class="shared-transcript" id="transcript" role="status"><h2>${ui('TranscriptTitle')}</h2><p>${esc(model.transcript)}</p><div>${control(ui(model.stage==='world'?'ApplyTranscriptWorld':model.stage==='heroes'?'ApplyTranscriptHero':'ApplyTranscriptPlay'),'apply-transcript',{kind:'gilt-button',disabled:model.busy})}${control(ui('Cancel'),'cancel-transcript',{kind:'quiet-button'})}</div></section>`:''
 const armed=model.armed?`<div class="shared-confirm-backdrop"><section class="shared-confirm" role="alertdialog" aria-modal="true" aria-labelledby="shared-confirm-title" tabindex="-1"><span class="shared-confirm-mark">${icon('shield')}</span><h2 id="shared-confirm-title">${esc(model.armed.label)}</h2><p>${esc(model.armed.detail)}</p><p class="shared-hint">${ui('DecisionBelongsToSeat',{SeatIndex:model.armed.seat})}</p><div>${control(ui('Confirm'),'confirm',{kind:'gilt-button',disabled:model.busy})}${control(ui('Cancel'),'cancel',{kind:'quiet-button'})}</div></section></div>`:''
 const countPicker=`<div class="shared-count-picker" role="group" aria-label="${ui('PlayersAtTable')}">${[1,2,3,4].map(number=>control(`<b>${number}</b><span>${number===1?ui('Solo'):number===2?ui('Duo'):number===3?ui('Trio'):ui('Party')}</span>`,'count',{seat:number,kind:number===count?'is-selected':'',disabled:model.busy,pressed:number===count})).join('')}</div>`
 const classGlyph=id=>({barbarian:'sword',bard:'skills',cleric:'sun',druid:'moon',fighter:'shield',monk:'spark',paladin:'star',ranger:'bow',rogue:'skills',sorcerer:'flame',warlock:'eye',wizard:'rune'}[id]||'hero')
 function reactionLabel(option,window){
  if(['DivineSmiteFree','DivineSmiteSlot','DivineSmitePact'].includes(option.uiKey))return ui(option.uiKey,option.uiArgs)
  if(option.id==='decline'&&window.trigger==='divine_smite')return ui('DivineSmiteDecline')
  if(option.uiKey==='SneakAttackUse')return ui('SneakAttackUse',option.uiArgs)
  if(option.id==='decline'&&window.trigger==='sneak_attack')return ui('SneakAttackDecline')
  if(option.uiKey==='DeflectAttacksReaction')return ui('DeflectAttacksReaction',option.uiArgs)
  if(option.uiKey==='DeflectRedirectTarget')return ui('DeflectRedirectTarget',option.uiArgs)
  if(option.id==='decline')return window.trigger==='deflect_redirect'?ui('DeflectKeepFocus'):ui('ReactionDecline')
  return localized(option.label)
 }
 function seatCard(item,index,{setup=false}={}){
  const number=index+1,current=item?.player_id===room?.turn_floor,chosen=number===seat,reaction=room?.reactions?.find(window=>window.seat===number),spotlight=room?.spotlight===number
  const hasHp=item?.hp!==undefined&&item?.hp!==null&&item?.max_hp>0
  const dead=room?.combat?.participants?.find(participant=>participant.id===item?.player_id)?.dead===true
  const status=setup?item?.ready?ui('SeatReady'):ui('ChooseHero'):dead?ui('Dead'):item?.hp===0?ui('Unconscious'):reaction?ui('Reaction'):current?ui('YourTurn'):ui('AtTable')
  if(!setup)return tableHero({ui,item,number,chosen,current,status,reaction,spotlight,room,heroName:ownName(item),path:className(item.class_id),color:colors[index],ptt,control,esc,busy:model.busy})
  return `<article class="shared-seat seat-${colors[index]} ${chosen?'is-selected':''} ${current?'is-active':''} ${reaction?'has-reaction':''} ${item?.hp===0?'is-downed':''} ${spotlight?'is-spotlight':''}" data-seat-card="${number}"><div class="seat-corner seat-corner-a" aria-hidden="true"></div><div class="seat-corner seat-corner-b" aria-hidden="true"></div><header><div class="seat-art" data-class="${esc(item?.class_id||'')}" aria-hidden="true">${icon(classGlyph(item?.class_id))}</div>${control(`<span class="shared-seat-number">${ui('SeatNumber',{SeatIndex:number})}</span><strong>${esc(ownName(item??{seat_index:number}))}</strong><small>${esc(className(item?.class_id))||ui('ChoosePath')}</small>`,'seat',{seat:number,kind:'seat-select',disabled:model.busy,pressed:chosen})}${current?`<span class="seat-active-star" aria-label="${ui('ActiveTurn')}">${icon('star')}</span>`:''}</header><div class="seat-crest">${icon(classGlyph(item?.class_id))}</div><p class="seat-status">${item?.ready?icon('shield'):icon('hero')}<span>${status}</span></p><div class="seat-voice">${ptt(number)}</div></article>`
 }
 function seatGrid(setup=false){return `<section class="shared-seat-grid" data-count="${count}" ${model.rotated?'data-rotated="true"':''} aria-label="${ui('PlayerSeats')}">${Array.from({length:count},(_,index)=>seatCard(seats.find(item=>item.seat_index===index+1),index,{setup})).join('')}</section>`}
 function review(){return `<section class="shared-world-review engraved-panel" aria-label="${ui('WorldSectionTitle')}"><h1>${ui('WorldReviewTitle')}</h1><p class="shared-world-premise">${esc(world.worldPrompt)}</p><dl class="shared-world-facts"><div><dt>${ui('Setting')}</dt><dd>${esc(world.setting)}</dd></div><div><dt>${ui('AtTable')}</dt><dd>${count} · ${ui('Level')} ${world.startLevel??1}</dd></div><div><dt>${ui('ReactionWindow')}</dt><dd>${Number(world.reactionSeconds??0)===0?ui('NoTimer'):ui('SecondsCount',{Count:world.reactionSeconds??0})}</dd></div><div><dt>${ui('Exclude')}</dt><dd>${esc(world.lines)||ui('NotSpecified')}</dd></div><div><dt>${ui('Offscreen')}</dt><dd>${esc(world.veils)||ui('NotSpecified')}</dd></div></dl>${rulesProfile(world,model.locale)}<div class="shared-form-actions">${control(ui('ApproveWorld'),'world-create',{kind:'gilt-button',disabled:model.busy})}${control(ui('EditWorld'),'edit-world',{kind:'quiet-button',disabled:model.busy})}</div></section>`}
 let html='',overlay=''
 if(model.stage==='world'){
  html=`<section class="shared-world-form engraved-panel"><h1>${ui('WorldSetupTitle').replace('\n','<br>')}</h1><p class="shared-intro">${ui('WorldIntro')}</p>${countPicker}<form id="world-form" aria-label="${ui('WorldCreateTitle')}"><div class="shared-form-grid"><label>${ui('Setting')}<input name="setting" value="${esc(world.setting||'fantasy')}" maxlength="64" required placeholder="${ui('SettingPlaceholder')}"></label><label>${ui('HeroLevel')}<select name="startLevel">${Array.from({length:8},(_,index)=>`<option value="${index+1}" ${Number(world.startLevel??1)===index+1?'selected':''}>${index+1}</option>`).join('')}</select></label><label class="shared-form-full">${ui('ReactionTime')}<select name="reactionSeconds">${[0,15,30,60,120].map(seconds=>`<option value="${seconds}" ${Number(world.reactionSeconds??0)===seconds?'selected':''}>${seconds===0?ui('WaitWithoutTimer'):ui('SecondsCount',{Count:seconds})}</option>`).join('')}</select></label><label class="shared-form-full">${ui('WorldPromptLabel')}<textarea name="worldPrompt" rows="3" maxlength="1200" required placeholder="${ui('WorldPromptPlaceholder')}">${esc(world.worldPrompt)}</textarea></label><label>${ui('ExcludeStoryContent')}<input name="lines" value="${esc(world.lines)}" maxlength="500"></label><label>${ui('KeepOffscreen')}<input name="veils" value="${esc(world.veils)}" maxlength="500"></label></div>${rulesProfile(world,model.locale,{editable:true})}<div class="shared-world-voice">${ptt(0,ui('PttWorldPrompt'))}<span>${ui('MicrophoneClosedHint')}</span></div><div class="shared-form-actions">${control(ui('ReviewWorld'),'world-review',{kind:'gilt-button',disabled:model.busy})}${model.resume?control(ui('ResumeTable'),'resume',{kind:'quiet-button',disabled:model.busy}):''}</div></form><a class="shared-online-link" href="/table.html">${ui('DifferentDevicesPrompt')} ${icon('arrow')}</a></section>`
 }else if(model.stage==='review')html=review()
 else if(model.stage==='heroes'){
  const hero=model.hero??{},catalog=room?.world??{classes:[],species:[],backgrounds:[]}
  const options=(list,id)=>list.map(item=>`<option value="${esc(item.id)}" ${item.id===id?'selected':''}>${esc(localized(item.name))}</option>`).join('')
  const chosenClass=catalog.classes.find(item=>item.id===hero.classId)??catalog.classes[0]
  const ready=seats.length===count&&seats.every(item=>item.ready)
  html=`<section class="shared-world-banner engraved-panel"><div><h1>${esc(catalog.title)||ui('WorldReady')}</h1><p>${esc(catalog.prompt||world.worldPrompt)}</p></div><span>${world.strictDnd2024?ui('StrictDnd2024'):ui('AuthoredProfile')}</span>${control(ui('EditWorld'),'edit-world',{kind:'quiet-button',disabled:model.busy})}</section><section class="shared-hero-assignment engraved-panel seat-${selectedColor}"><div class="shared-section-heading"><h2>${ui('HeroAssignmentTitle')}</h2><span>${ui('SeatProgress',{SeatIndex:seat,Count:count})}</span></div><p class="shared-hint">${ui('HeroAssignmentHint')}</p><div class="shared-class-carousel" aria-label="${ui('WorldClasses')}">${catalog.classes.map(item=>control(`<span class="class-crest" data-class="${esc(item.id)}">${icon(classGlyph(item.id))}</span><strong>${esc(localized(item.name))}</strong>`,'class',{id:item.id,kind:`shared-class-card ${hero.classId===item.id?'is-selected':''}`,disabled:model.busy,pressed:hero.classId===item.id})).join('')}</div>${chosenClass?.description?`<details class="shared-class-description"><summary>${esc(ui('HeroClassDetails',{ClassName:localized(chosenClass.name)}))}</summary><p>${esc(localized(chosenClass.description))}</p></details>`:''}<form id="hero-form"><div class="shared-form-grid"><label>${ui('PlayerNameLabel')}<input name="playerRealName" value="${esc(hero.playerRealName)}" maxlength="60" required autocomplete="off"></label><label>${ui('HeroNameLabel')}<input name="heroName" value="${esc(hero.heroName)}" maxlength="60" required autocomplete="off"></label><label>${ui('ClassLabel')}<select name="classId">${options(catalog.classes,hero.classId)}</select></label><label>${ui('SpeciesLabel')}<select name="speciesId">${options(catalog.species,hero.speciesId)}</select></label><label class="shared-form-full">${ui('BackgroundLabel')}<select name="backgroundId">${options(catalog.backgrounds,hero.backgroundId)}</select></label></div><div class="shared-form-actions">${control(ui('ConfirmHero'),'ready',{seat,kind:'gilt-button',disabled:model.busy})}</div></form></section>${seatGrid(true)}<div class="shared-begin">${control(ui('BeginTable'),'begin',{kind:'gilt-button',disabled:model.busy||!ready})}<p aria-live="polite">${ready?ui('AllHeroesReady'):ui('ReadyCount',{Count:seats.filter(item=>item.ready).length,Total:count})+' · '+ui('WaitForHeroes')}</p></div>`
 }else if(room){
  const active=seats.find(item=>item.player_id===room.turn_floor),combat=room.combat,isExploration=['explore','free_table'].includes(room.phase),ended=['won','lost'].includes(room.phase)
  const activeIndex=active?.seat_index,changed=room.turn_floor!==lastFloor;lastFloor=room.turn_floor
  const initiative=tableOrder(combat,seats,colors,esc,ui)
  const handoff=`<section class="gold-handoff ${changed?'handoff-changed':''}" ${activeIndex?`data-active-seat="${activeIndex}"`:''}>
  ${activeIndex?`<svg class="handoff-path" aria-hidden="true"><path/><polygon points="-6,-10 0,1 6,-10 0,-7"/></svg>`:''}
  <span>${ended?ui('StoryComplete'):room.reactions?.length?ui('TurnPaused'):active?esc(ui(combat?'TurnSeat':'SpeakingSeat',{SeatIndex:activeIndex,HeroName:ownName(active)})):ui('StorytellerSpeaking')}</span></section>`
  const reactions=room.reactions?.length?`<section class="shared-reactions" role="status"><div class="shared-section-heading"><h2>${icon('spark')}${ui(room.reactions.every(window=>window.kind==='decision'||['sneak_attack','divine_smite','bardic_inspiration','deflect_redirect'].includes(window.trigger))?'SoloPlayAfterRollDecision':'ReactionWindow')}</h2>${control(ui('SkipAll'),'decline-all',{kind:'reaction-decline',ariaLabel:ui('DeclineAllReactions'),disabled:model.busy})}</div>${room.reactions.map(window=>`<div class="shared-reaction-seat seat-${colors[window.seat-1]}"><strong>${esc(ownName(seats.find(item=>item.seat_index===window.seat)))}</strong>${window.trigger==='divine_smite'?`<h3>${ui('DivineSmiteDecisionTitle')}</h3><p>${ui('DivineSmiteHelp')}</p>`:window.trigger==='sneak_attack'?`<h3>${ui('SneakAttackDecisionTitle')}</h3><p>${ui('SneakAttackHelp')}</p>`:window.trigger==='deflect_attacks'?`<h3>${ui('DeflectAttacksDecisionTitle')}</h3>`:window.trigger==='deflect_redirect'?`<h3>${ui('DeflectRedirectDecisionTitle')}</h3>${window.options[0]?.uiArgs?.ReducedDamage!==undefined?`<p>${esc(ui('DeflectAttacksReduction',window.options[0].uiArgs))}</p>`:''}`:''}${window.expires_at_ms?`<span class="shared-countdown" data-until="${window.expires_at_ms}">${ui('UntilTime',{Time:new Date(window.expires_at_ms).toLocaleTimeString(model.locale)})}</span>`:''}<div>${window.options.map(option=>control(esc(reactionLabel(option,window)),'react',{seat:window.seat,id:option.id,kind:option.id==='decline'?'quiet-button':'reaction-use',disabled:model.busy})).join('')}</div></div>`).join('')}</section>`:''
  const plans=room.plans?.length?`<section class="shared-plans" aria-live="polite" aria-label="${ui('ConfirmAction')}">
   ${room.conflict?`<p>${ui('PlanOrderPrompt')}</p>`:''}
   ${room.plans.map(plan=>{
    const who=ownName(seats.find(item=>item.seat_index===plan.seat))
    return `<article class="stake-card seat-${colors[plan.seat-1]}">${corners}
     <h3>${esc(ui('SeatIdentity',{HeroName:who,SeatIndex:plan.seat}))}</h3>
     <p class="shared-stake">${esc(plan.stake||plan.text)}</p>
     <div>${control(ui('Confirm'),'accept-plan',{id:plan.id,seat:plan.seat,kind:'gilt-button',disabled:model.busy})}${control(ui('CancelPlan'),'cancel-plan',{id:plan.id,seat:plan.seat,kind:'quiet-button',disabled:model.busy})}</div>
    </article>`
   }).join('')}</section>`:''
  overlay=reactions||plans
  const recipient=room.panel_seat&&seats.find(item=>item.seat_index===room.panel_seat)
  const s4=tablePanelMarkup(model.locale,room.panels,{handover:recipient?ownName(recipient):null,product:model.s4Product})
  if(room.panels?.decision)overlay=s4
  const actions=room.actions??[]
  const onTurn=activeIndex===seat&&actions.length>0
  const showInput=!overlay&&(isExploration||room.phase==='combat'&&onTurn)
  const declaring=room.strictDnd2024===true&&room.phase==='combat';
  const input=showInput?`<form id="intent-form"><label>${ui('IntentLabel')}<textarea name="text" rows="2" maxlength="500" required placeholder="${ui('IntentPlaceholder')}">${esc(model.draftText)}</textarea></label><div class="shared-form-actions">${control(ui(declaring?'DeclareAction':'ProposeAction'),'propose',{seat,kind:'gilt-button',disabled:model.busy})}</div>${declaring?`<p>${ui('DirectDeclarationHelp')}</p>`:''}</form>`:''
  const pass=isExploration?`<details class="shared-pass"><summary>${ui('PassSpotlight')}</summary><div>${seats.filter(item=>item.seat_index!==seat).map(item=>control(esc(ownName(item)),'pass',{seat:item.seat_index,kind:'quiet-button',disabled:model.busy})).join('')}</div></details>`:''
  const grid=(items,style='')=>items.length?`<div class="shared-quick-actions">${items.map(action=>control(`<strong>${esc(localized(action.label))}</strong>${action.detail?`<small>${esc(localized(action.detail))}</small>`:''}`,'action',{id:action.id,seat,kind:`shared-game-action ${style}`,disabled:model.busy})).join('')}</div>`:''
  const routes=actions.filter(a=>a.id.startsWith('travel:'))
  const other=actions.filter(a=>!a.id.startsWith('travel:')&&!a.id.startsWith('cast:'))
  const spells=new Map()
  for(const action of actions.filter(a=>a.id.startsWith('cast:'))){
   const key=action.id.split(':')[1]
   if(!spells.has(key))spells.set(key,[])
   spells.get(key).push(action)
  }
  const magic=[...spells.values()].map(items=>items.length===1?grid(items):`<details class="shared-magic"><summary>${esc(localized(items[0].label).split(':')[0])} · ${ui('OptionsCount',{Count:items.length})}</summary>${grid(items)}</details>`).join('')
  const choices=onTurn?`${grid(other)}${magic}${routes.length?`<h3 class="action-heading">${ui('Routes')}</h3>${grid(routes,'route-choice')}`:''}`:''
  const tools=`<div class="grimoire" data-reading="${esc(model.pane||'')}">
   ${[
    ['actions','sword',ui('Actions'),!ended&&!overlay&&(choices||pass)&&`<section class="shared-action-panel engraved-panel">${choices}${pass}</section>`],
    ['text','mic',ui('TextPane'),input],
    ['map','map',ui('MapPane'),tableAtlas(room,model.locale)],
    ['log','scroll',ui('Journal'),`<section class="table-record"><ol>${(room.log??[]).map(line=>`<li>${esc(line)}</li>`).join('')}</ol><div class="shared-game-footer">${control(ui('NewWorld'),'new',{kind:'quiet-button',disabled:model.busy})}<a href="/table.html">${ui('DifferentDevices')} ${icon('arrow')}</a></div></section>`]
   ].map(([key,glyph,label,contents])=>`<details data-pane="${key}" ${contents&&model.pane===key?'open':''}><summary ${contents?'':'aria-disabled="true"'}>${icon(glyph)}${label}</summary><div class="page-inset">${contents||''}</div></details>`).join('')}
  </div>`
  html=`<div class="table-caption"><span>${count===1?ui('Solo'):ui('SharedTable')+' · '+ui('PlayersCount',{Count:count})}</span><h1>${esc(room.campaign?.current.title||room.world?.title)}</h1></div>${initiative}${handoff}${seatGrid()}${!overlay&&s4?`<section class="s4-seat-decisions">${s4}</section>`:''}${tools}`
 }
 const stagePanel=document.querySelector('#encounter-overlay')
 stagePanel.innerHTML=overlay
 stagePanel.inert=!!armed
 const host=document.querySelector('#content')
 host.dataset.stage=model.stage;host.dataset.count=String(count);host.dataset.busy=String(model.busy);host.innerHTML=`<div class="shared-surface-tools"><span>${ui('OnePhoneAtTable')}</span>${control(model.locale==='ru-RU'?'EN':'RU','locale',{id:model.locale==='ru-RU'?'en-US':'ru-RU',kind:'shared-locale',disabled:model.busy})}</div>${transcript}<div class="shared-screen shared-${model.stage}" data-count="${count}">${html}</div>${armed}`
 document.querySelector('#subtitle').textContent=(room?.gm||ui('DefaultSpeakerHint')).replace(/\s*;\s*/g,'. ')
 if(model.stage==='play'){
  aimHandoff()
  const active=host.querySelector('.turn-order li.is-active')
  if(active)active.parentElement.scrollLeft=active.offsetLeft-(active.parentElement.clientWidth-active.offsetWidth)/2
 }
 if(model.busy)host.setAttribute('aria-busy','true');else host.removeAttribute('aria-busy')
}
