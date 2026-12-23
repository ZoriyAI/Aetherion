import {tableText} from './shared-locale.js'
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const uiFor=locale=>(key,params)=>tableText(locale,key,params)
const roleKeys={active_player:'S4Private',other_players:'S4Public',gm_keeper:'S4Keeper'}
const time=(ui,n)=>n>=60?ui('S4HoursMinutes',{Hours:Math.floor(n/60),Minutes:n%60}):ui('S4Minutes',{Count:n})
const card=(label,value,detail='')=>({label,value,detail})
const sceneActions=view=>(view.actions??[]).filter(a=>!a.id.startsWith('pilot:'))
const orderedActions=(view,preferred)=>[...preferred,...sceneActions(view).filter(a=>!preferred.some(p=>p.id===a.id))]
/** Only server-projected fields are rendered. This module never computes a
 * roll, spends a resource, or adds a choice absent from the legal action list. */
export function journeyPanelMarkup(locale,{kind,role='active_player',title,subtitle='',chips=[],cards=[],actions=[],detail='',source='',closeAction}){
 if(!Object.hasOwn(roleKeys,role)||!['06','07','08'].includes(kind))throw new RangeError('Unknown journey panel')
 const ui=uiFor(locale)
 const button=(a,i)=>'<button type="button" class="s4-journey-action'+(i===0?' is-primary':'')+'" data-s4-choice="'+esc(a.id)+'"><strong>'+esc(a.label)+'</strong>'+(a.detail?'<small>'+esc(a.detail)+'</small>':'')+'</button>'
 return '<section class="s4-journey" data-s4="'+kind+'" data-role="'+role+'" aria-label="'+esc(title)+'"><header><span class="s4-journey-role">S4-'+kind+' · '+esc(ui(roleKeys[role]))+'</span><span class="s4-journey-source">'+esc(source)+'</span>'+(closeAction?'<button type="button" class="s4-journey-close" data-s4-choice="'+esc(closeAction.id)+'">'+esc(closeAction.label)+'</button>':'')+'</header><h2>'+esc(title)+'</h2>'+(subtitle?'<p class="s4-journey-subtitle">'+esc(subtitle)+'</p>':'')+'<div class="s4-journey-chips">'+chips.map(c=>'<span>'+esc(c)+'</span>').join('')+'</div><div class="s4-journey-cards">'+cards.map(c=>'<section><h3>'+esc(c.label)+'</h3><strong>'+esc(c.value)+'</strong>'+(c.detail?'<p>'+esc(c.detail)+'</p>':'')+'</section>').join('')+'</div><div class="s4-journey-actions">'+actions.slice(0,2).map(button).join('')+'</div>'+(actions.length>2?'<details class="s4-journey-more"><summary>'+esc(ui('S4OtherActions'))+'</summary>'+actions.slice(2).map(button).join('')+'</details>':'')+(detail?'<p class="s4-journey-detail">'+esc(detail)+'</p>':'')+'<footer>'+esc(ui('S4DirectAction'))+'</footer></section>'
}
export function restPanel(view){
 const r=view.longRest??view.rest
 if(!r)return ''
 const ui=uiFor(view.locale),role=r.role??'active_player',privateView=role!=='other_players',h=view.hero
 const elapsed=r.restedMinutes,total=elapsed+r.remainingMinutes
 const cards=[card(ui('S4RestStatus'),ui(r.status==='interrupted'?'S4RestResumable':'S4RestResting'),r.shortGranted?ui('S4RestShortGranted'):ui('S4RestShortPending'))]
 if(privateView&&h)cards.push(card(ui('S4OwnResources'),ui('S4RestResources',{Hp:h.hp,Max:h.maxHp,Dice:view.rules?.hitDice??'—'})))
 cards.push(card(ui('S4RestRemaining'),ui('S4RestTimeLeft',{Time:time(ui,r.remainingMinutes)})))
 return journeyPanelMarkup(view.locale,{kind:'06',role,title:ui(r.status==='interrupted'?'S4RestInterrupted':'S4RestTitle'),source:ui('S4RestSource'),subtitle:[view.location,ui('S4RestClock',{Elapsed:time(ui,elapsed),Total:time(ui,total)})].filter(Boolean).join(' · '),chips:[ui('S4RestInterruptions',{Count:r.interruptions?.length??0}),...(r.shortGranted?[ui('S4RestShortGranted')]:[])],cards,actions:orderedActions(view,(view.actions??[]).filter(a=>a.id==='rest:continue'||a.id==='rest:abandon'||a.id==='rest:hit-die'))})
}
export function crossingPanel(view){
 const c=view.crossing
 if(!c)return ''
 const ui=uiFor(view.locale),role=c.role??'active_player'
 const cards=[]
 if(c.standingFeet!=null&&c.runningFeet!=null)cards.push(card(ui('S4JumpCalculation'),ui('S4JumpRange',{Standing:c.standingFeet,Running:c.runningFeet}),ui('S4JumpSpan',{Span:c.spanFeet,Run:c.runUpFeet})))
 if(c.heightFeet!=null)cards.push(card(ui('S4Falling'),ui('S4FallHeight',{Height:c.heightFeet}),ui('S4FallRules')))
 if(c.breathRounds!=null)cards.push(card(ui('S4Breath'),ui('S4BreathRounds',{Count:c.breathRounds}),ui(c.liquid&&c.canReact?'S4LiquidReaction':'S4NoLiquidReaction')))
 const title={jump:'S4CrossingJump',fall:'S4CrossingFall',landed:'S4CrossingLanded'}[c.kind]??'S4CrossingTitle'
 return journeyPanelMarkup(view.locale,{kind:'07',role,title:ui(title),source:ui('S4CrossingSource'),subtitle:c.source??view.location,cards,actions:orderedActions(view,(view.actions??[]).filter(a=>a.id.startsWith('crossing:')))})
}
const eventKeys={attack:'S4BastionEventAttack',refugees:'S4BastionEventRefugees',all_is_well:'S4BastionEventAllIsWell',guest:'S4BastionEventGuest',friendly_visitors:'S4BastionEventFriendlyVisitors',extraordinary_opportunity:'S4BastionEventExtraordinaryOpportunity',magical_discovery:'S4BastionEventMagicalDiscovery',criminal_hireling:'S4BastionEventCriminalHireling',lost_hirelings:'S4BastionEventLostHirelings',request_for_aid:'S4BastionEventRequestForAid',treasure:'S4BastionEventTreasure'}
const localName=(value,locale)=>typeof value==='object'&&value?value[locale==='ru-RU'?'ru':'en']??value.name??'':value
export function bastionPanel(view){
 const b=view.bastion
 if(!b)return ''
 const ui=uiFor(view.locale),role=b.role==='owner'?'active_player':b.role??'active_player',facilities=b.facilities?.length?b.facilities:b.selectedFacilities??[]
 const names=facilities.map(f=>(view.locale==='ru-RU'?f.definition?.nameRu:f.definition?.nameEn)??localName(f.name,view.locale)??f.id).join(' · ')
 const cards=[card(ui('S4BastionFacilities'),names||ui('S4NoFacilities'),facilities.filter(f=>f.disabled||f.disabledUntilDay!=null).map(f=>localName(f.name,view.locale)+' · '+ui('S4BastionDisabled')).join(' · '))]
 if(b.defenders!=null)cards.push(card(ui('S4BastionDefenders'),ui('S4BastionDefenderCount',{Count:b.defenders}),b.hirelings!=null?ui('S4BastionHirelings',{Count:b.hirelings}):''))
 const eventId=b.pendingEvent?.id??b.lastTurn?.kind
 const event=eventKeys[eventId]?ui('S4BastionLastEvent',{Event:ui(eventKeys[eventId])}):null
 cards.push(card(ui('S4BastionOrders'),event??ui(b.pendingEvent?'S4BastionPending':b.actions?.some(a=>a.id.endsWith(':maintain'))?'S4BastionMaintain':'S4BastionAwait'),b.nextTurnDay!=null?ui('S4BastionNext',{Day:b.nextTurnDay}):''))
 const chips=[]
 if(b.treasuryCp!=null)chips.push(ui('S4BastionWallet',{Count:b.treasuryCp}))
 if(b.level!=null)chips.push(tableText(view.locale,'SoloPlayLevel')+' '+b.level)
 return journeyPanelMarkup(view.locale,{kind:'08',role,title:localName(b.name,view.locale)??ui('S4BastionTitle',{Name:view.heroName}),source:ui('S4BastionSource'),closeAction:(view.actions??[]).find(a=>a.id==='bastion:close'),subtitle:role==='other_players'?ui('S4BastionPublic'):'',chips,cards,actions:orderedActions(view,b.actions??(view.actions??[]).filter(a=>a.id.startsWith('journey:bastion:'))).filter(a=>a.id!=='bastion:close'),detail:localName(b.pendingEvent?.description,view.locale)??''})
}
export function journeyPanels(view){
 if(['combat','death','epilogue'].includes(view.phase)||view.pendingRoll||(view.actions??[]).some(a=>a.id==='roll'))return ''
 return crossingPanel(view)||restPanel(view)||bastionPanel(view)
}
