import {tableText} from './shared-locale.js'
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const signed=n=>n<0?'− '+Math.abs(n):'+ '+n
const copy=locale=>(key,params)=>tableText(locale,key,params)
const roles={active_player:'S4Private',other_players:'S4Public',gm_keeper:'S4Keeper'}
const note={active_player:'S4Privacy',other_players:'S4Masked',gm_keeper:'S4KeeperNote'}
const sources={'01':'S4HpSource','02':'S4SaveSource','03':'S4MasterySource','04':'S4RitualSource','05':'S4TradeSource'}
const lock='<svg viewBox="0 0 16 18" width="13" height="15" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true"><path d="M4.5 8V5a3.5 3.5 0 0 1 7 0v3"/><rect x="2" y="8" width="12" height="9" rx="1.5"/></svg>'
const action=(id,label,detail='',badge='')=>({id,label,detail,badge})
const choice=({id,label,detail,badge},primary)=>'<button type="button" class="s4-choice'+(primary?' s4-primary':'')+'" '+(id?'data-s4-choice="'+esc(id)+'"':'disabled')+'><span><strong>'+esc(label)+'</strong>'+(detail?'<small>'+esc(detail)+'</small>':'')+'</span>'+(badge?'<b>'+esc(badge)+'</b>':'')+'</button>'

/** Data is already projected for the authorized viewer by the server. The
 * renderer cannot promote a player to GM or recover omitted information. */
export function panelMarkup(locale,{kind,role,title,subtitle,intro,metrics=[],choices=[],foot='',extra='',mark='',privacy}) {
 if(!Object.hasOwn(roles,role)||!Object.hasOwn(sources,kind))throw new RangeError('Unknown tabletop panel')
 const ui=copy(locale)
 return '<section class="s4" data-s4="'+kind+'" data-role="'+role+'" aria-label="'+esc(title)+'">'+
  '<div class="s4-heading"><i aria-hidden="true"></i><div><div class="s4-badge">'+lock+esc(ui(roles[role]))+'</div><h2>'+esc(title)+'</h2><small>'+esc(subtitle||ui(sources[kind]))+'</small></div></div>'+
  '<div class="s4-body">'+(intro?'<p class="s4-intro">'+esc(intro)+'</p>':'')+
  (metrics.length?'<dl class="s4-facts">'+metrics.map(({label,value})=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(value)+'</dd></div>').join('')+'</dl>':'')+
  '<div class="s4-buttons">'+choices.map((a,i)=>choice(a,i===0)).join('')+'</div>'+extra+
  '<div class="s4-privacy">'+lock+'<span>'+esc(privacy||ui(note[role]))+'</span></div></div>'+
  '<footer><span>'+esc(foot||ui(sources[kind]))+'</span><span>'+esc(mark)+'</span></footer></section>'
}
const metric=(label,value)=>({label,value})
export function levelPanel(view, className) {
 const d=view.levelDecision
 if(!d)return ''
 const ui=copy(view.locale),base='pilot:hp:'+d.classId+':'+d.level+':',die='1d'+d.die
 const allowed=id=>view.actions.some(a=>a.id===base+id)
 if(!allowed('roll')||!allowed('fixed'))return ''
 const title=ui('S4HpTitle',{From:d.level-1,To:d.level})
 return panelMarkup(view.locale,{kind:'01',role:'active_player',title,subtitle:[className,die,ui('S4HpCon')+' '+signed(d.con)].filter(Boolean).join(' · '),
  intro:ui('S4HpIntro',{Name:view.heroName,Level:d.level}),
  metrics:[metric(ui('S4HpNow'),d.previousMax),metric(ui('S4HpDie'),die),metric(ui('S4HpCon'),signed(d.con)),metric(ui('S4HpMin'),'+1')],
  choices:[action(base+'roll',ui('S4HpRoll',{Die:die,Bonus:signed(d.con)}),ui('S4HpRange',{Min:d.min,Max:d.max}),die),
   action(base+'fixed',ui('S4HpFixed',{Gain:d.fixed}),ui('S4HpTotal',{Max:d.previousMax+d.fixed}),ui('S4Fixed'))]})
}

export function combatPanel(locale,d,handoff) {
 if(!d)return ''
 const ui=copy(locale),defense=d.kind==='grapple_defense',active=defense?d.target:d.source
 const items=d.choices.map(a=>action(a.id,a.label,a.detail,a.baseBonus==null?'':signed(a.baseBonus)))
 const metrics=[metric(ui('S4SaveActor'),d.source.name),...d.metrics]
 if(!defense&&!metrics.some(m=>m.value===d.target.name))metrics.push(metric(ui('S4Target'),d.target.name))
 if(d.role==='gm_keeper'&&d.gm){
  if(d.gm.dc!=null)metrics.push(metric(ui('SoloPlayDifficultyShort'),d.gm.dc))
  metrics.push(metric(ui('PartyHitPointsShort'),d.gm.targetHp+' / '+d.gm.targetMaxHp))
 }
 return panelMarkup(locale,{kind:defense?'02':'03',role:d.role,title:d.title,intro:d.summary,metrics,
  subtitle:d.rules.join(' · '),mark:ui('S4NoReaction'),choices:items.length?items:[handoff||action(null,ui('S4Wait',{Name:active.name}),'',ui('S4Waiting'))]})
}
function denominations(ui) {
 const values={pp:ui('S4Platinum'),gp:ui('S4Gold'),ep:ui('S4Electrum'),sp:ui('S4Silver'),cp:ui('S4Copper')}
 return p=>Object.entries(values).filter(([k])=>p[k]).map(([k,name])=>p[k]+' '+name).join(' · ')||'0 '+values.cp
}
const details=(label,items)=>items.length?'<details class="s4-more"><summary>'+esc(label)+'</summary>'+items.map(item=>choice(item,false)).join('')+'</details>':''
const asAction=(a,badge='')=>action(a.id,a.label,a.detail,badge)
export function marketPanel(locale,store,handoff,selectedId){
 if(!store)return ''
 const ui=copy(locale),mine=store.private,offers=mine?.offers??store.stock,money=denominations(ui)
 const price=cp=>cp==null?'—':cp%100===0?cp/100+' '+ui('S4Gold'):cp+' '+ui('S4Copper')
 const offerName=item=>ui('S4Count',{Name:item.name,Count:item.quantity??'—'})+' · '+price(item.buyPriceCp)
 const actions=mine?.actions??[]
 const option=(prefix,id)=>actions.find(a=>a.id===prefix+id)
 const pack=id=>option('market:buy-pack:',id)??actions.find(a=>a.id===(id==='potion'?'market:buy':'market:buy:'+id))
 const subject=offers.find(i=>i.id===selectedId)??offers.find(i=>pack(i.id))??offers.find(i=>i.quantity>0)??offers[0]
 const buttons=[]
 if(mine?.active&&subject){
  const buy=pack(subject.id),hold=option('market:buy-hand:',subject.id)
  if(buy)buttons.push(asAction(buy,ui('S4Pack')))
  if(hold)buttons.push(asAction(hold,ui('S4InHand')))
 }
 if(handoff)buttons.push(handoff)
 const metrics=mine?[metric(ui('S4Money'),money(mine.purse.denominations??{cp:mine.purse.totalCp})),metric(ui('S4Right'),mine.hands.right?.name??ui('S4Free')),metric(ui('S4Left'),mine.hands.left?.name??ui('S4Free'))]:[]
 if(subject)metrics.push(metric(ui('S4Stock'),offerName(subject)))
 const goods=offers.filter(i=>i!==subject).map(i=>action('inspect:'+i.id,offerName(i)))
 const other=actions.filter(a=>!a.id.startsWith('market:buy')).map(a=>asAction(a))
 return panelMarkup(locale,{kind:'05',title:ui('S4TradeTitle',{Name:store.title}),role:mine?.active?'active_player':'other_players',
  intro:ui(mine?.active?'S4TradeIntro':'S4PublicTrade'),metrics,choices:buttons,extra:details(ui('S4OtherGoods'),[...goods,...other])})
}
export function ritualPanels(locale,rituals,handoff) {
 if(!rituals)return ''
 const ui=copy(locale),minute=value=>ui('S4RitualTime',{Time:new Intl.NumberFormat(locale,{maximumFractionDigits:2}).format(value)})
 const buttons=items=>items.map(a=>asAction(a,a.id.startsWith('ritual:book:')?ui('S4Choose'):a.id==='ritual:cancel'?ui('S4Interrupt'):a.id.startsWith('ritual:cast:')?ui('S4Start'):ui('S4Now')))
 const view=(caster,timer,role,actions,title,subtitle)=>panelMarkup(locale,{kind:'04',role,title,subtitle,intro:ui('S4RitualRules'),
  metrics:[...(caster?[metric(ui('S4Caster'),caster)]:[]),...(timer?[metric(ui('S4Duration'),timer)]:[]),metric(ui('S4Slots'),0),metric(ui('S4Focus'),ui('S4Required'))],
  choices:actions.length?buttons(actions):handoff?[handoff]:[]})
 const entries=rituals.active.map(item=>view(item.casterName,minute(item.timer.elapsedMinutes)+' / '+minute(item.timer.requiredMinutes),
   rituals.role==='gm_keeper'?'gm_keeper':item.spell?'active_player':'other_players',item.actions,ui('S4RitualTitle',{Name:item.spell?.name??item.casterName})))
 const last=rituals.lastEvent
 if(last&&last.kind!=='started'&&!entries.length){
  const titles={interrupted:'S4RitualInterrupted',completed:'S4RitualComplete',ended:'S4RitualEnded'}
  entries.push('<p class="s4-result" role="status">'+esc([ui(titles[last.kind]),last.casterName,last.spell?.name,minute(last.elapsedMinutes)].filter(Boolean).join(' · '))+'</p>')
 }
 if(rituals.available.length)entries.push('<details class="s4-launch"><summary>'+esc(ui('S4RitualExtra'))+'</summary>'+view('','',rituals.role,rituals.available,ui('S4Ritual'))+'</details>')
 return entries.join('')
}

export function tablePanelMarkup(locale,panels,{handover,actions=[],product}={}){
 if(!panels)return ''
 const ui=copy(locale)
 const handoff=handover?action('handover',ui('S4HandOff',{Name:handover}),'',ui('S4PrivatePanel')):null
 if(panels.decision)return combatPanel(locale,panels.decision,handoff)
 const market=marketPanel(locale,panels.market,handoff,product)
 const magic=ritualPanels(locale,panels.rituals,handoff)
 const other=actions.filter(a=>a.id.startsWith('mastery:')||(!market&&a.id.startsWith('market:'))).map(a=>asAction(a))
 const extras=details(ui('S4ClassTraining'),other.filter(a=>a.id.startsWith('mastery:')))+details(ui('S4MarketExtra'),other.filter(a=>a.id.startsWith('market:')))
 return market+magic+extras+(handoff&&!market&&!panels.rituals?.active.length?choice(handoff,false):'')
}
