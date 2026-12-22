import {tableText} from './shared-locale.js'
// Presentation of the server-owned WorldRoster. Mechanical identities stay out of copy.
export const canonical = value => String(value || '').replace(/^[^:]+:/, '')
const abilities = ['str','dex','con','int','wis','cha']
const abilityKeys = ['SoloStrengthShort','SoloDexterityShort','SoloConstitutionShort','SoloIntelligenceShort','SoloWisdomShort','SoloCharismaShort']
// Legacy callers may still provide their pair translator; only its locale is used.
const resolveLocale = locale => typeof locale==='function'?locale('ru-RU','en-US'):locale
export const abilityLabel = (key,locale) => {
 const culture=resolveLocale(locale),index=abilities.indexOf(key)
 return index<0?(culture==='ru-RU'?key:key.toUpperCase()):tableText(culture,abilityKeys[index])
}
export function heroProblems(config,locale) {
 const ui=(key,args={})=>tableText(resolveLocale(locale),key,args)
 const roster=config.worldRoster,problems=[]
 if(!config.worldId||!roster)return [ui('SoloWorldRequired')]
 for(const [key,list,label] of [['classId','classes',ui('SoloPathRequired')],['speciesId','species',ui('SoloPeopleRequired')],['backgroundId','backgrounds',ui('SoloBackgroundRequired')]])
  if(!roster[list].some(card=>canonical(card.canonicalId)===canonical(config[key])))problems.push(label)
 if(!config.heroName?.trim())problems.push(ui('SoloHeroNameRequired'))
 if(!['follow','defy'].includes(config.culturePath))problems.push(ui('SoloCulturalPathRequired'))
 const background=roster.backgrounds.find(card=>canonical(card.canonicalId)===canonical(config.backgroundId))
 const bonus=Object.entries(config.originBonuses||{}).filter(([,v])=>v!==0),values=bonus.map(([,v])=>v).sort()
 const eligible=background?.abilities.map(key=>key.toLowerCase())||[]
 if(!background||bonus.some(([key,v])=>!eligible.includes(key)||![1,2].includes(v))||!(values.join(',')==='1,2'||values.join(',')==='1,1,1'))
  problems.push(ui('SoloBackgroundBonusesRequired'))
 return problems
}
export function mountRoster(host,{getConfig,onChange,locale,t,esc,icon}) {
 const culture=resolveLocale(locale??t),ui=(key,args={})=>tableText(culture,key,args)
 let tab='classes',browsing={classes:null,species:null,backgrounds:null},filter=''
 const groups=()=>[
  {id:'classes',key:'classId',name:ui('SoloHeroPaths'),one:ui('SoloHeroPath'),glyph:'shield'},
  {id:'species',key:'speciesId',name:ui('SoloPeoples'),one:ui('SoloPeople'),glyph:'hero'},
  {id:'backgrounds',key:'backgroundId',name:ui('SoloBackgrounds'),one:ui('SoloBackground'),glyph:'map'}
 ]
 const chosen=(list,value)=>list.find(c=>canonical(c.canonicalId)===canonical(value))
 const section=(title,body)=>`<section class="roster-detail-section"><h4>${title}</h4>${body}</section>`
 const list=items=>`<ul>${(items||[]).map(item=>`<li>${esc(item)}</li>`).join('')}</ul>`
 function detail(card,group){
  const config=getConfig(),selected=canonical(config[group.key])===canonical(card.canonicalId)
  let body=''
  if(tab==='classes')body=`<p class="roster-tagline">${esc(card.tagline)}</p><p>${esc(card.playerDescription)}</p>
   ${section(ui('SoloCombatStyle'),`<p>${esc(card.combatStyle)}</p>`)}
   ${section(ui('SoloWeaponsGear'),`<p>${esc(card.weaponsAndGear)}</p>`)}
   ${section(ui('SoloSkillsAbilities'),list(card.keySkills))}
   ${section(ui('SoloSignatureFeatures'),list(card.signatureFeatures))}
   ${section(ui('SoloSpecializations'),`<ol class="subclass-previews">${card.subclassPreviews.map((sub,i)=>`<li><span>0${i+1}</span><p>${esc(sub)}</p></li>`).join('')}</ol>`)}`
  else if(tab==='species')body=`<p>${esc(card.appearanceAndOrigin)}</p>
   ${section(ui('SoloInnateTraits'),list(card.diegeticTraits))}
   ${section(ui('SoloCultureReputation'),`<p>${esc(card.socialReputationSummary)}</p><div class="culture-axes">${[[ui('SoloEvilGood'),card.culturalGoodEvil],[ui('SoloChaosOrder'),card.culturalLawChaos]].map(([label,v])=>`<div><span>${label}</span><meter min="-100" max="100" value="${Number(v)}">${Number(v)}</meter><b>${Number(v)>0?'+':''}${Number(v)}</b></div>`).join('')}</div><p class="roster-footnote">${ui('SoloStrangerAttitude')}: ${card.startingNpcBias>0?'+':''}${Number(card.startingNpcBias)}. ${ui('SoloCultureExpectations')}</p>`)}`
  else body=`<p>${esc(card.playerDescription)}</p>
   ${section(ui('SoloAbilityBonuses'),`<p>${card.abilities.map(key=>abilityLabel(key.toLowerCase(),culture)).join(' · ')}</p><p class="roster-footnote">${ui('SoloBackgroundBonusesHint')}</p>`)}
   ${section(ui('SoloSkills'),list(card.skills))}
   ${section(ui('SoloOriginFeat'),`<p>${esc(card.originFeat)}</p>`)}
   ${section(ui('SoloStartingEquipment'),`<p>${esc(card.gear)}</p>`)}`
  return `<article class="roster-detail" data-testid="roster-detail" tabindex="-1"><div class="roster-detail-heading"><div class="roster-emblem">${icon(group.glyph)}</div><div><span class="roster-eyebrow">${group.one}</span><h3>${esc(card.diegeticName)}</h3></div></div>${body}<button type="button" class="gilt roster-pick" data-testid="roster-select" ${selected?'disabled':''}>${selected?'✓ '+ui('SoloSelected'):tab==='classes'?ui('SoloChoosePath'):tab==='species'?ui('SoloChoosePeople'):ui('SoloChooseBackground')}</button></article>`
 }
 function render(){
  const config=getConfig(),roster=config.worldRoster,group=groups().find(g=>g.id===tab),cards=roster[tab]
  const selected=chosen(cards,config[group.key]);let card=cards.find(c=>c.canonicalId===browsing[tab])||selected||cards[0]
  browsing[tab]=card?.canonicalId
  const found=cards.filter(c=>`${c.diegeticName} ${c.tagline||''} ${c.playerDescription||c.appearanceAndOrigin||''}`.toLocaleLowerCase().includes(filter.toLocaleLowerCase()))
  host.innerHTML=`<div class="roster-selection" aria-label="${ui('SoloCharacterChoices')}">${groups().map(g=>`<label><span>${g.one}</span><select name="${g.key}" data-testid="${g.key}-choice"><option value="">${ui('SoloChoose')}</option>${roster[g.id].map(c=>`<option value="${esc(canonical(c.canonicalId))}" ${canonical(config[g.key])===canonical(c.canonicalId)?'selected':''}>${esc(c.diegeticName)}</option>`).join('')}</select></label>`).join('')}</div>
  <div class="roster-tabs" role="tablist" aria-label="${ui('SoloWorldCatalog')}">${groups().map(g=>`<button type="button" role="tab" id="tab-${g.id}" aria-selected="${g.id===tab}" aria-controls="roster-panel" data-tab="${g.id}" data-testid="roster-tab-${g.id}">${icon(g.glyph)}<span>${g.name}</span><b>${roster[g.id].length}</b></button>`).join('')}</div>
  <div id="roster-panel" role="tabpanel" aria-labelledby="tab-${tab}"><div class="roster-toolbar"><label class="roster-search">${icon('search')}<input type="search" data-testid="roster-search" value="${esc(filter)}" placeholder="${ui('SoloSearchCatalogPlaceholder')}" aria-label="${ui('SoloSearchCatalog')}"></label><span data-testid="roster-count">${ui('SoloCatalogCount',{Count:found.length,Total:cards.length})}</span></div>
  <div class="roster-layout"><div class="roster-card-list" aria-label="${group.name}">${found.map((c,i)=>`<button type="button" class="roster-card ${c.canonicalId===card?.canonicalId?'viewing':''} ${canonical(c.canonicalId)===canonical(config[group.key])?'selected':''}" data-browse="${esc(c.canonicalId)}" data-testid="roster-card-${group.key.replace('Id','')}-${esc(canonical(c.canonicalId))}" aria-pressed="${c.canonicalId===card?.canonicalId}"><span class="roster-card-number">${String(cards.indexOf(c)+1).padStart(2,'0')}</span><span><strong>${esc(c.diegeticName)}</strong><small>${esc(c.tagline||c.appearanceAndOrigin||c.playerDescription)}</small></span><span class="roster-card-status">${canonical(c.canonicalId)===canonical(config[group.key])?'✓':'›'}</span></button>`).join('')||`<p class="roster-empty">${ui('SoloNoSearchMatches')}</p>`}</div><div class="roster-detail-host">${card?detail(card,group):''}</div></div>
  <div class="roster-pagination"><button type="button" data-roster-nav="-1" data-testid="roster-prev">← ${ui('SoloPrevious')}</button><span>${ui('SoloCatalogCount',{Count:card?cards.indexOf(card)+1:0,Total:cards.length})}</span><button type="button" data-roster-nav="1" data-testid="roster-next">${ui('SoloNext')} →</button></div></div>
  ${cultureAndBonuses(config,roster)}`
  for(const el of host.querySelectorAll('[data-tab]'))el.onclick=()=>{tab=el.dataset.tab;filter='';render();host.querySelector(`[data-tab="${tab}"]`).focus()}
  for(const el of host.querySelectorAll('[data-tab]'))el.onkeydown=e=>{const tabs=groups().map(g=>g.id),i=tabs.indexOf(tab);let next;if(e.key==='ArrowRight')next=tabs[(i+1)%tabs.length];if(e.key==='ArrowLeft')next=tabs[(i+tabs.length-1)%tabs.length];if(e.key==='Home')next=tabs[0];if(e.key==='End')next=tabs.at(-1);if(next){e.preventDefault();tab=next;filter='';render();host.querySelector(`[data-tab="${tab}"]`).focus()}}
  for(const el of host.querySelectorAll('[data-browse]'))el.onclick=()=>{browsing[tab]=el.dataset.browse;render();host.querySelector('.roster-detail').focus({preventScroll:true})}
  for(const el of host.querySelectorAll('[data-roster-nav]'))el.onclick=()=>{const i=cards.indexOf(card);browsing[tab]=cards[(i+Number(el.dataset.rosterNav)+cards.length)%cards.length].canonicalId;render()}
  for(const g of groups())host.querySelector(`[name=${g.key}]`).onchange=e=>{browsing[g.id]=roster[g.id].find(c=>canonical(c.canonicalId)===e.target.value)?.canonicalId;onChange({[g.key]:e.target.value,...(g.key==='backgroundId'?{originBonuses:{}}:{}),...(g.key==='speciesId'?{culturePath:undefined}:{})});render()}
  const pick=host.querySelector('[data-testid=roster-select]')
  if(pick)pick.onclick=()=>{onChange({[group.key]:canonical(card.canonicalId),...(group.key==='backgroundId'?{originBonuses:{}}:{}),...(group.key==='speciesId'?{culturePath:undefined}:{})});render()}
  const search=host.querySelector('[type=search]')
  search.oninput=()=>{const pos=search.selectionStart;filter=search.value;render();const next=host.querySelector('[type=search]');next.focus();if(pos!==null&&next.type!=='search')next.setSelectionRange(pos,pos)}
  for(const el of host.querySelectorAll('[name=culturePath]'))el.onchange=()=>onChange({culturePath:el.value})
  for(const el of host.querySelectorAll('[data-origin]'))el.onchange=()=>{const bonuses={...getConfig().originBonuses,[el.dataset.origin]:Number(el.value)};onChange({originBonuses:Object.fromEntries(Object.entries(bonuses).filter(([,v])=>v>0))});updateBonusStatus()}
  updateBonusStatus()
 }
 function cultureAndBonuses(config,roster){
  const species=chosen(roster.species,config.speciesId),background=chosen(roster.backgrounds,config.backgroundId)
  return `<div class="roster-origin-grid"><fieldset class="culture-choice"><legend>${ui('SoloYourCulturalPath')}</legend>${species?`<p>${esc(species.diegeticName)} · ${esc(species.socialReputationSummary)}</p><div class="culture-options">${[['follow',ui('SoloFollowCulture'),ui('SoloFollowCultureDescription')],['defy',ui('SoloDefyCulture'),ui('SoloDefyCultureDescription')]].map(([value,name,description])=>`<label><input type="radio" name="culturePath" value="${value}" data-testid="culture-${value}" ${config.culturePath===value?'checked':''}><span><strong>${name}</strong><small>${description}</small></span></label>`).join('')}</div>`:`<p>${ui('SoloChoosePeopleHint')}</p>`}</fieldset>
  <fieldset class="origin-choice"><legend>${ui('SoloBackgroundBonuses')}</legend>${background?`<p>${esc(background.diegeticName)} · ${ui('SoloBonusPattern')}</p><div class="origin-bonuses">${background.abilities.map(key=>{key=key.toLowerCase();return `<label>${abilityLabel(key,culture)}<select data-origin="${key}" data-testid="origin-bonus-${key}" aria-label="${ui('SoloAbilityBonusLabel',{Ability:abilityLabel(key,culture)})}">${[0,1,2].map(n=>`<option value="${n}" ${Number(config.originBonuses?.[key]||0)===n?'selected':''}>+${n}</option>`).join('')}</select></label>`}).join('')}</div><output id="origin-bonus-status" aria-live="polite"></output>`:`<p>${ui('SoloChooseBackgroundHint')}</p>`}</fieldset></div>`
 }
 function updateBonusStatus(){const el=host.querySelector('#origin-bonus-status');if(!el)return;const values=Object.values(getConfig().originBonuses||{}).filter(n=>n>0).sort();const valid=['1,2','1,1,1'].includes(values.join(','));el.textContent=valid?'✓ '+ui('SoloBonusesAssigned'):ui('SoloAssignThreePoints');el.dataset.valid=valid}
 render();updateBonusStatus()
 return {refresh:render}
}
