// Presentation of the server-owned WorldRoster. Mechanical identities stay out of copy.
export const canonical = value => String(value || '').replace(/^[^:]+:/, '')
const abilities = ['str','dex','con','int','wis','cha']
const ruAbilities = ['СИЛ','ЛОВ','ТЕЛ','ИНТ','МДР','ХАР']
export const abilityLabel = (key,t) => t(ruAbilities[abilities.indexOf(key)] || key, key.toUpperCase())
export function heroProblems(config,t) {
 const roster=config.worldRoster,problems=[]
 if(!config.worldId||!roster)return [t('Сначала создайте мир.','Create a world first.')]
 for(const [key,list,label] of [['classId','classes',t('Выберите путь героя.','Choose a hero path.')],['speciesId','species',t('Выберите народ.','Choose a people.')],['backgroundId','backgrounds',t('Выберите предысторию.','Choose a background.')]])
  if(!roster[list].some(card=>canonical(card.canonicalId)===canonical(config[key])))problems.push(label)
 if(!config.heroName?.trim())problems.push(t('Назовите героя.','Name your hero.'))
 if(!['follow','defy'].includes(config.culturePath))problems.push(t('Решите, следовать ли культуре своего народа.','Choose how you relate to your people’s culture.'))
 const background=roster.backgrounds.find(card=>canonical(card.canonicalId)===canonical(config.backgroundId))
 const bonus=Object.entries(config.originBonuses||{}).filter(([,v])=>v!==0),values=bonus.map(([,v])=>v).sort()
 const eligible=background?.abilities.map(key=>key.toLowerCase())||[]
 if(!background||bonus.some(([key,v])=>!eligible.includes(key)||![1,2].includes(v))||!(values.join(',')==='1,2'||values.join(',')==='1,1,1'))
  problems.push(t('Распределите бонусы предыстории: +2/+1 или +1/+1/+1.','Assign background bonuses: +2/+1 or +1/+1/+1.'))
 return problems
}
export function mountRoster(host,{getConfig,onChange,t,esc,icon}) {
 let tab='classes',browsing={classes:null,species:null,backgrounds:null},filter=''
 const groups=()=>[
  {id:'classes',key:'classId',name:t('Пути героя','Hero paths'),one:t('Путь героя','Hero path'),glyph:'shield'},
  {id:'species',key:'speciesId',name:t('Народы мира','Peoples'),one:t('Народ','People'),glyph:'hero'},
  {id:'backgrounds',key:'backgroundId',name:t('Предыстории','Backgrounds'),one:t('Предыстория','Background'),glyph:'map'}
 ]
 const chosen=(list,value)=>list.find(c=>canonical(c.canonicalId)===canonical(value))
 const section=(title,body)=>`<section class="roster-detail-section"><h4>${title}</h4>${body}</section>`
 const list=items=>`<ul>${(items||[]).map(item=>`<li>${esc(item)}</li>`).join('')}</ul>`
 function detail(card,group){
  const config=getConfig(),selected=canonical(config[group.key])===canonical(card.canonicalId)
  let body=''
  if(tab==='classes')body=`<p class="roster-tagline">${esc(card.tagline)}</p><p>${esc(card.playerDescription)}</p>
   ${section(t('Как вы сражаетесь','Your combat style'),`<p>${esc(card.combatStyle)}</p>`)}
   ${section(t('Оружие и снаряжение','Weapons & gear'),`<p>${esc(card.weaponsAndGear)}</p>`)}
   ${section(t('Навыки и характеристики','Skills & abilities'),list(card.keySkills))}
   ${section(t('Знаковые способности','Signature features'),list(card.signatureFeatures))}
   ${section(t('Четыре специализации · с 3-го уровня','Four specializations · from level 3'),`<ol class="subclass-previews">${card.subclassPreviews.map((sub,i)=>`<li><span>0${i+1}</span><p>${esc(sub)}</p></li>`).join('')}</ol>`)}`
  else if(tab==='species')body=`<p>${esc(card.appearanceAndOrigin)}</p>
   ${section(t('Природные особенности','Innate traits'),list(card.diegeticTraits))}
   ${section(t('Культура и репутация','Culture & reputation'),`<p>${esc(card.socialReputationSummary)}</p><div class="culture-axes">${[[t('Зло ↔ Добро','Evil ↔ Good'),card.culturalGoodEvil],[t('Хаос ↔ Порядок','Chaos ↔ Order'),card.culturalLawChaos]].map(([label,v])=>`<div><span>${label}</span><meter min="-100" max="100" value="${Number(v)}">${Number(v)}</meter><b>${Number(v)>0?'+':''}${Number(v)}</b></div>`).join('')}</div><p class="roster-footnote">${t('Первое отношение незнакомцев','Initial stranger attitude')}: ${card.startingNpcBias>0?'+':''}${Number(card.startingNpcBias)}. ${t('Культура задаёт ожидания общества. Ваши поступки и мораль принадлежат вам.','Culture shapes society’s expectations. Your choices and morality remain yours.')}</p>`)}`
  else body=`<p>${esc(card.playerDescription)}</p>
   ${section(t('Бонусы характеристик','Ability score bonuses'),`<p>${card.abilities.map(key=>abilityLabel(key.toLowerCase(),t)).join(' · ')}</p><p class="roster-footnote">${t('Выберите +2 к одной и +1 к другой либо +1 ко всем трём. Бонусы определяет предыстория.','Choose +2 to one and +1 to another, or +1 to all three. Your background determines these bonuses.')}</p>`)}
   ${section(t('Навыки','Skills'),list(card.skills))}
   ${section(t('Черта происхождения','Origin feat'),`<p>${esc(card.originFeat)}</p>`)}
   ${section(t('Начальное снаряжение','Starting equipment'),`<p>${esc(card.gear)}</p>`)}`
  return `<article class="roster-detail" data-testid="roster-detail" tabindex="-1"><div class="roster-detail-heading"><div class="roster-emblem">${icon(group.glyph)}</div><div><span class="roster-eyebrow">${group.one}</span><h3>${esc(card.diegeticName)}</h3></div></div>${body}<button type="button" class="gilt roster-pick" data-testid="roster-select" ${selected?'disabled':''}>${selected?'✓ '+t('Выбрано','Selected'):tab==='classes'?t('Выбрать этот путь','Choose this path'):tab==='species'?t('Выбрать этот народ','Choose these people'):t('Выбрать эту предысторию','Choose this background')}</button></article>`
 }
 function render(){
  const config=getConfig(),roster=config.worldRoster,group=groups().find(g=>g.id===tab),cards=roster[tab]
  const selected=chosen(cards,config[group.key]);let card=cards.find(c=>c.canonicalId===browsing[tab])||selected||cards[0]
  browsing[tab]=card?.canonicalId
  const found=cards.filter(c=>`${c.diegeticName} ${c.tagline||''} ${c.playerDescription||c.appearanceAndOrigin||''}`.toLocaleLowerCase().includes(filter.toLocaleLowerCase()))
  host.innerHTML=`<div class="roster-selection" aria-label="${t('Выбранный персонаж','Character choices')}">${groups().map(g=>`<label><span>${g.one}</span><select name="${g.key}" data-testid="${g.key}-choice"><option value="">${t('Сделайте выбор','Choose…')}</option>${roster[g.id].map(c=>`<option value="${esc(canonical(c.canonicalId))}" ${canonical(config[g.key])===canonical(c.canonicalId)?'selected':''}>${esc(c.diegeticName)}</option>`).join('')}</select></label>`).join('')}</div>
  <div class="roster-tabs" role="tablist" aria-label="${t('Каталог мира','World catalog')}">${groups().map(g=>`<button type="button" role="tab" id="tab-${g.id}" aria-selected="${g.id===tab}" aria-controls="roster-panel" data-tab="${g.id}" data-testid="roster-tab-${g.id}">${icon(g.glyph)}<span>${g.name}</span><b>${roster[g.id].length}</b></button>`).join('')}</div>
  <div id="roster-panel" role="tabpanel" aria-labelledby="tab-${tab}"><div class="roster-toolbar"><label class="roster-search">${icon('search')}<input type="search" data-testid="roster-search" value="${esc(filter)}" placeholder="${t('Найти в каталоге','Search the catalog')}" aria-label="${t('Поиск в каталоге','Search catalog')}"></label><span data-testid="roster-count">${found.length} / ${cards.length}</span></div>
  <div class="roster-layout"><div class="roster-card-list" aria-label="${group.name}">${found.map((c,i)=>`<button type="button" class="roster-card ${c.canonicalId===card?.canonicalId?'viewing':''} ${canonical(c.canonicalId)===canonical(config[group.key])?'selected':''}" data-browse="${esc(c.canonicalId)}" data-testid="roster-card-${group.key.replace('Id','')}-${esc(canonical(c.canonicalId))}" aria-pressed="${c.canonicalId===card?.canonicalId}"><span class="roster-card-number">${String(cards.indexOf(c)+1).padStart(2,'0')}</span><span><strong>${esc(c.diegeticName)}</strong><small>${esc(c.tagline||c.appearanceAndOrigin||c.playerDescription)}</small></span><span class="roster-card-status">${canonical(c.canonicalId)===canonical(config[group.key])?'✓':'›'}</span></button>`).join('')||`<p class="roster-empty">${t('Ничего не найдено. Измените запрос.','No matches. Try another search.')}</p>`}</div><div class="roster-detail-host">${card?detail(card,group):''}</div></div>
  <div class="roster-pagination"><button type="button" data-roster-nav="-1" data-testid="roster-prev">← ${t('Предыдущая','Previous')}</button><span>${card?cards.indexOf(card)+1:0} / ${cards.length}</span><button type="button" data-roster-nav="1" data-testid="roster-next">${t('Следующая','Next')} →</button></div></div>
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
  return `<div class="roster-origin-grid"><fieldset class="culture-choice"><legend>${t('Ваш путь в культуре','Your cultural path')}</legend>${species?`<p>${esc(species.diegeticName)} · ${esc(species.socialReputationSummary)}</p><div class="culture-options">${[['follow',t('Следовать пути народа','Follow your people'),t('Разделить традиции и стартовую связь с родной фракцией.','Share your traditions and an initial bond with your home faction.')],['defy',t('Пойти наперекор','Defy expectations'),t('Выбрать путь бунтаря. Поступки изменят отношение к вам.','Take a rebel’s path. Your deeds will reshape your reputation.')]].map(([value,name,description])=>`<label><input type="radio" name="culturePath" value="${value}" data-testid="culture-${value}" ${config.culturePath===value?'checked':''}><span><strong>${name}</strong><small>${description}</small></span></label>`).join('')}</div>`:`<p>${t('Сначала выберите народ, чтобы решить, какую историю вы расскажете о себе.','Choose your people to decide which story you will tell about yourself.')}</p>`}</fieldset>
  <fieldset class="origin-choice"><legend>${t('Бонусы предыстории','Background bonuses')}</legend>${background?`<p>${esc(background.diegeticName)} · ${t('+2/+1 или +1/+1/+1','+2/+1 or +1/+1/+1')}</p><div class="origin-bonuses">${background.abilities.map(key=>{key=key.toLowerCase();return `<label>${abilityLabel(key,t)}<select data-origin="${key}" data-testid="origin-bonus-${key}" aria-label="${t('Бонус','Bonus')} ${abilityLabel(key,t)}">${[0,1,2].map(n=>`<option value="${n}" ${Number(config.originBonuses?.[key]||0)===n?'selected':''}>+${n}</option>`).join('')}</select></label>`}).join('')}</div><output id="origin-bonus-status" aria-live="polite"></output>`:`<p>${t('Выберите предысторию, чтобы открыть три доступные характеристики.','Choose a background to reveal its three eligible abilities.')}</p>`}</fieldset></div>`
 }
 function updateBonusStatus(){const el=host.querySelector('#origin-bonus-status');if(!el)return;const values=Object.values(getConfig().originBonuses||{}).filter(n=>n>0).sort();const valid=['1,2','1,1,1'].includes(values.join(','));el.textContent=valid?'✓ '+t('Бонусы распределены','Bonuses assigned'):t('Распределите ровно 3 очка: +2/+1 или +1/+1/+1.','Assign exactly 3 points: +2/+1 or +1/+1/+1.');el.dataset.valid=valid}
 render();updateBonusStatus()
 return {refresh:render}
}
