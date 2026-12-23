import {tableText} from './shared-locale.js'
import {abilityLabel} from './roster.js'
import {rulesProfile} from './rules-profile.js'
import {icon,sigil} from './play-icons.js';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const labelKeys={"hero":"SoloPlayHero","skills":"SoloPlaySkills","bag":"SoloPlayBag","map":"SoloPlayMap","journal":"SoloPlayJournal","objective":"SoloPlayObjective","keeper":"SoloPlayKeeper","listening":"SoloPlayListening","voice":"SoloPlayVoice","text":"SoloPlayText","send":"SoloPlaySend","phase":"SoloPlayPhase","armor":"SoloPlayArmor","health":"SoloPlayHealth","gold":"SoloPlayGold","supplies":"SoloPlaySupplies","inspiration":"SoloPlayInspiration","active":"SoloPlayActive","used":"SoloPlayUsed","action":"Action","bonus":"SoloPlayBonus","reaction":"SoloPlayReaction","roll":"SoloPlayRoll","check":"SoloPlayCheck","success":"SoloPlaySuccess","failure":"SoloPlayFailure","close":"Close","settings":"SoloPlaySettings","home":"SoloPlayHome","location":"SoloPlayLocation","level":"SoloPlayLevel","equipment":"SoloPlayEquipment","empty":"SoloPlayEmpty","discovered":"SoloPlayDiscovered","current":"SoloPlayCurrent","unknown":"SoloPlayUnknown","go":"SoloPlayGo","known":"SoloPlayKnown","threat":"SoloPlayThreat","npc":"SoloPlayNpc","camp":"SoloPlayCamp","loot":"SoloPlayLoot","epilogue":"SoloPlayEpilogue","fate":"SoloPlayFate","export":"SoloPlayExport","newWorld":"SoloPlayNewWorld","death":"SoloPlayDeath","completed":"SoloPlayCompleted"};
const termKeys={"VANGUARD":"SoloPlayTermVanguard","STRIKER":"SoloPlayTermStriker","MARKSMAN":"SoloPlayTermMarksman","CASTER":"SoloPlayTermCaster","SUPPORT":"SoloPlayTermSupport","SPECIALIST":"SoloPlayTermSpecialist","Blinded":"SoloPlayTermBlinded","Charmed":"SoloPlayTermCharmed","Deafened":"SoloPlayTermDeafened","Exhaustion":"SoloPlayTermExhaustion","Frightened":"SoloPlayTermFrightened","Grappled":"SoloPlayTermGrappled","Incapacitated":"SoloPlayTermIncapacitated","Invisible":"SoloPlayTermInvisible","Paralyzed":"SoloPlayTermParalyzed","Petrified":"SoloPlayTermPetrified","Poisoned":"SoloPlayTermPoisoned","Prone":"SoloPlayTermProne","Restrained":"SoloPlayTermRestrained","Stunned":"SoloPlayTermStunned","Unconscious":"SoloPlayTermUnconscious","Engaged":"SoloPlayTermEngaged","Near":"SoloPlayTermNear","Far":"SoloPlayTermFar","Athletics":"SoloPlayTermAthletics","Acrobatics":"SoloPlayTermAcrobatics","Sleight of Hand":"SoloPlayTermSleightOfHand","Stealth":"SoloPlayTermStealth","Arcana":"SoloPlayTermArcana","History":"SoloPlayTermHistory","Investigation":"SoloPlayTermInvestigation","Nature":"SoloPlayTermNature","Religion":"SoloPlayTermReligion","Animal Handling":"SoloPlayTermAnimalHandling","Insight":"SoloPlayTermInsight","Medicine":"SoloPlayTermMedicine","Perception":"SoloPlayTermPerception","Survival":"SoloPlayTermSurvival","Deception":"SoloPlayTermDeception","Intimidation":"SoloPlayTermIntimidation","Performance":"SoloPlayTermPerformance","Persuasion":"SoloPlayTermPersuasion"};
const abilityNameKeys={"STR":"SoloPlayStrength","DEX":"SoloPlayDexterity","CON":"SoloPlayConstitution","INT":"SoloPlayIntelligence","WIS":"SoloPlayWisdom","CHA":"SoloPlayCharisma"};
const actIcon=k=>({primary:'sword',danger:'skull',skill:'spark',social:'eye',move:'map',rest:'camp',item:'ring',poi:'eye'}[k]||'rune');
const actionHtml=(a,i=0)=>`<button disabled type="button" class="ae-action ${a.kind==='primary'?'ae-gold':''} ${a.kind==='danger'?'ae-danger':''}" data-action="${esc(a.id)}">${icon(actIcon(a.kind))}<span><strong>${esc(a.label)}</strong>${a.detail?`<small>${esc(a.detail)}</small>`:''}</span>${icon('arrow','ae-action-arrow')}</button>`;
const globalClockHtml=clock=>`<div data-global-clock class="ae-front"><strong>${esc(clock.name)}</strong><span>${clock.value} / ${clock.max}</span><div><i style="width:${clock.max?Math.max(0,Math.min(100,clock.value/clock.max*100)):0}%"></i></div></div>`;
const frontHtml=(fronts)=>fronts.map(f=>`<div class="ae-front"><strong>${esc(f.name)}</strong><span>${f.value} / ${f.max}</span><div><i style="width:${f.max?Math.max(0,Math.min(100,f.value/f.max*100)):0}%"></i></div></div>`).join('');
const pips=(count,max=3,cls='')=>`<span class="ae-pips ${cls}">${Array.from({length:max},(_,i)=>`<i class="${i<count?'is-lit':''}"></i>`).join('')}</span>`;
const meter=(label,value,max,cls='')=>`<div class="ae-meter ${cls}"><div><span>${esc(label)}</span><b>${esc(value)} <small>/ ${esc(max)}</small></b></div><div class="ae-meter-track"><i style="width:${max>0?Math.max(0,Math.min(100,value/max*100)):0}%"></i></div></div>`;
const alignmentKeys={"LG":"SoloPlayAlignmentLG","NG":"SoloPlayAlignmentNG","CG":"SoloPlayAlignmentCG","LN":"SoloPlayAlignmentLN","N":"SoloPlayAlignmentN","CN":"SoloPlayAlignmentCN","LE":"SoloPlayAlignmentLE","NE":"SoloPlayAlignmentNE","CE":"SoloPlayAlignmentCE"};
function societyHtml(society,locale){
 if(!society)return '';
 const ui=(key,args={})=>tableText(locale,key,args);
 const signed=value=>`${Number(value)>0?'+':''}${esc(value)}`;
 const tags=(society.tags??[]).map(tag=>`<li>${esc(tag)}</li>`).join('');
 const consequences=[...(society.infamy??[]),...(society.effects??[])];
 const culture=society.culture;
 const bias=culture?Object.entries(culture.bias??{}).map(([id,value])=>({name:society.factions?.find(f=>f.id===id||f.name===id)?.name,value})).filter(f=>f.name):[];
 const culturalHtml=culture?`<section class="ae-culture" data-culture><h4>${ui('SoloPlayCultureFirstImpressions')}</h4><p><strong>${esc(culture.name)}</strong> · ${culture.path==='defy'?ui('SoloPlayDefyingTradition'):ui('SoloPlayFollowingTradition')}</p><p>${ui('SoloPlaySocialExpectations')}</p>${bias.length?`<dl class="ae-culture-bias">${bias.map(f=>`<div><dt>${esc(f.name)}</dt><dd>${signed(f.value)}</dd></div>`).join('')}</dl>`:''}<small>${culture.proved?ui('SoloPlayDeedsProveChoice'):ui('SoloPlayDeedsNotEstablished')}</small></section>`:'';
 return `<section class="ae-society" aria-labelledby="ae-society-title" data-society><header><span class="ae-society-sigil" aria-hidden="true">${icon('rune')}</span><div><h3 id="ae-society-title">${ui('SoloPlayAlignmentReputation')}</h3><p><strong>${esc(alignmentKeys[society.code]?ui(alignmentKeys[society.code]):society.code)}</strong><span>${esc(society.code)}</span></p></div></header><dl class="ae-society-axes"><div><dt>${ui('SoloPlayGoodEvil')}</dt><dd>${signed(society.moral)}</dd></div><div><dt>${ui('SoloPlayLawChaos')}</dt><dd>${signed(society.law)}</dd></div></dl>${culturalHtml}${tags?`<ul class="ae-society-tags" aria-label="${ui('SoloPlayCharacterReputation')}">${tags}</ul>`:''}${society.factions?.length?`<h4>${ui('SoloPlayFactionStandings')}</h4><ul class="ae-faction-list">${society.factions.map(f=>`<li><span><strong>${esc(f.name)}</strong><small>${esc(f.attitude)}</small></span><b aria-label="${ui('SoloPlayStanding')}: ${signed(f.standing)}">${signed(f.standing)}</b></li>`).join('')}</ul>`:''}${consequences.length||society.bounty>0?`<div class="ae-society-consequences"><h4>${ui('SoloPlayDeedConsequences')}</h4>${society.bounty>0?`<p class="ae-society-bounty">${icon('coin')}<span>${ui('SoloPlayBounty')} <strong>${esc(society.bounty)}</strong></span></p>`:''}${consequences.length?`<ul>${consequences.map(effect=>`<li>${esc(effect)}</li>`).join('')}</ul>`:''}</div>`:''}</section>`;
}
// A root keeps its local preview through a server refresh; only server actions can commit it.
const fireballSelections=new WeakMap();
export const fireballOptions=actions=>actions.filter(a=>{
 const m=/^class:aim:fireball:([+-]?\d+):(?:([+-]?\d+):([+-]?\d+):)?(\d+):(standard|pact)$/.exec(a.id),aim=a.aim;
 return m&&aim&&Number.isSafeInteger(aim.centerFt)&&Number(m[1])===aim.centerFt&&Number(m[2]??0)===(aim.sideFt??0)&&Number(m[3]??0)===(aim.heightFt??0)&&Number(m[4])===aim.slotLevel&&m[5]===aim.pool&&Number.isSafeInteger(aim.slotLevel)&&aim.slotLevel>0&&typeof aim.casterHit==='boolean'&&Number.isFinite(aim.mainFt)&&Number.isFinite(aim.radiusFt)&&aim.radiusFt>0&&Number.isFinite(aim.rangeFt)&&aim.rangeFt>0&&['sideFt','heightFt','mainSideFt','mainHeightFt','minionFt','minionSideFt','minionHeightFt'].every(k=>aim[k]===undefined||Number.isFinite(aim[k]))&&Array.isArray(aim.targets)&&aim.targets.every(t=>['main','minion','self'].includes(t));
});
/** Pure drawing geometry; hit membership and cover remain server-authored. */
export function fireballMap(aim){
 const width=360,height=192,pad=18,radius=aim.radiusFt;
 const center={x:aim.centerFt,y:aim.sideFt??0,z:aim.heightFt??0};
 const markers=[{id:'self',x:0,y:0,z:0},{id:'main',x:aim.mainFt,y:aim.mainSideFt??0,z:aim.mainHeightFt??0},...(aim.minionFt===undefined?[]:[{id:'minion',x:aim.minionFt,y:aim.minionSideFt??0,z:aim.minionHeightFt??0}])];
 if(aim.ally)markers.push({id:'ally',x:aim.ally.x,y:aim.ally.y,z:aim.ally.z});
 const obstacles=(aim.obstacles??[]).filter(o=>[o.x,o.y,o.widthFt,o.heightFt].every(Number.isFinite)&&o.widthFt>0&&o.heightFt>0);
 const xs=[...markers.map(m=>m.x),center.x-radius,center.x+radius,...obstacles.flatMap(o=>[o.x-o.widthFt/2,o.x+o.widthFt/2])];
 const ys=[...markers.map(m=>m.y),center.y-radius,center.y+radius,...obstacles.flatMap(o=>[o.y-o.heightFt/2,o.y+o.heightFt/2])];
 const bounds={left:Math.floor(Math.min(...xs)/5)*5-5,right:Math.ceil(Math.max(...xs)/5)*5+5,bottom:Math.floor(Math.min(...ys)/5)*5-5,top:Math.ceil(Math.max(...ys)/5)*5+5};
 const scale=Math.min((width-2*pad)/(bounds.right-bounds.left),(height-2*pad)/(bounds.top-bounds.bottom));
 const left=(width-(bounds.right-bounds.left)*scale)/2,top=(height-(bounds.top-bounds.bottom)*scale)/2;
 const x=feet=>left+(feet-bounds.left)*scale,y=feet=>top+(bounds.top-feet)*scale;
 return {width,height,bounds,scale,left,top,center,markers,obstacles,x,y,groundIntersects:Math.abs(center.z)<=radius};
}
const aimPoolKey=aim=>`${aim.slotLevel}:${aim.pool}`;
export function chooseFireballAim(options,previous){
 if(!options.length)return null;
 if(previous&&options.some(a=>a.aim.centerFt===previous.centerFt)){const atPoint=options.filter(a=>a.aim.centerFt===previous.centerFt);return {centerFt:previous.centerFt,pool:atPoint.some(a=>aimPoolKey(a.aim)===previous.pool)?previous.pool:aimPoolKey(atPoint[0].aim)}};
 const enemies=a=>a.aim.targets.filter(t=>t==='main'||t==='minion').length;
 const best=[...options].sort((a,b)=>Number(a.aim.casterHit)-Number(b.aim.casterHit)||enemies(b)-enemies(a)||Math.abs(a.aim.centerFt-a.aim.mainFt)-Math.abs(b.aim.centerFt-b.aim.mainFt)||a.aim.slotLevel-b.aim.slotLevel||Number(a.aim.pool==='pact')-Number(b.aim.pool==='pact')||a.aim.centerFt-b.aim.centerFt)[0];
 return {centerFt:best.aim.centerFt,pool:aimPoolKey(best.aim)};
}
export function renderPlay(root,view,api){
 const previousAim=!!root.querySelector('[data-fireball-aim]');
 const previousRollDecision=!!root.querySelector('.ae-roll-decision');
 const locale=view.locale,ui=(key,args={})=>tableText(locale,key,args);
 const t=Object.fromEntries(Object.entries(labelKeys).map(([name,key])=>[name,ui(key)])),h=view.hero, enemy=view.enemy, combat=['combat','death'].includes(view.phase),ending=view.phase==='epilogue',camp=view.phase==='camp', lootItem=view.phase==='loot'?view.inventory.find(i=>!i.equipped&&i.id!=='potion'):null;
 const lang=view.locale==='ru-RU'?'ru':'en'
 const nameFor=(key,id)=>api.catalog?.[key]?.find(x=>x.id===id)?.name[lang]||id
 const record=view.sheet,display=view.worldDisplay
 const classLabel=display?.className||(record?record.classes.map(c=>{
   const sub=api.catalog.classId.find(x=>x.id===c.classId)?.subclasses.find(x=>x.id===c.subclassId)
   return [nameFor('classId',c.classId),sub?.name[lang],c.level].filter(Boolean).join(' ')
 }).join(' · '):'')
 const inSheet=a=>/^pilot:(?:plan|asi|subclass|proficiency|expertise|origin-skill|origin-feat|origin-tool|attune|unattune):/.test(a.id)
 const heroActions=view.actions.filter(a=>/^pilot:(?:plan|asi|subclass|proficiency|expertise|origin-skill|origin-feat|origin-tool):/.test(a.id))
 const rollActions=view.actions.filter(a=>a.id==='accept-roll'||/^inspiration-reroll(?::[12])?$/.test(a.id))
 const revealAction=view.actions.find(a=>a.id==='reveal-roll')
 const pendingDisplay=view.actions.some(a=>a.id==='roll')?view.pendingRoll:null
 const aimOptions=fireballOptions(view.actions),aimOffsets=view.actions.filter(a=>/^class:aim:offset:[+-]?\d+:[+-]?\d+$/.test(a.id)),aimCancel=view.actions.find(a=>a.id==='class:aim:cancel');
 let aimSelection=chooseFireballAim(aimOptions,fireballSelections.get(root));
 if(aimSelection)fireballSelections.set(root,aimSelection);else fireballSelections.delete(root);
 const aiming=!!aimSelection,aimCenters=[...new Set(aimOptions.map(a=>a.aim.centerFt))].sort((a,b)=>a-b);
 const aimPools=[...new Map(aimOptions.map(a=>[aimPoolKey(a.aim),a.aim])).values()].sort((a,b)=>a.slotLevel-b.slotLevel||Number(a.pool==='pact')-Number(b.pool==='pact'));
 const currentAim=()=>aimOptions.find(a=>a.aim.centerFt===aimSelection?.centerFt&&aimPoolKey(a.aim)===aimSelection?.pool);
 const worldActions=view.actions.filter(a=>!inSheet(a)&&!rollActions.includes(a)&&a!==revealAction&&(!aiming||!a.id.startsWith('class:aim:')))
 const aimName=target=>target==='ally'?ui('PartyAlly'):target==='self'?view.heroName:target==='main'?(enemy?.name??ui('SoloPlayAimMain')):(enemy?.minion?.name??ui('SoloPlayAimMinion'));
 const aimFeet=value=>ui('SoloPlayAimFeet',{Feet:value});
 const aimCoordinates=aim=>ui('SoloPlayAimCoordinates',{X:aimSelection.centerFt,Y:aim.sideFt??0,Z:aim.heightFt??0});
 const aimSummary=()=>{
  const action=currentAim(),aim=action?.aim??aimOptions.find(a=>a.aim.centerFt===aimSelection.centerFt)?.aim??aimOptions[0].aim;
  const model=fireballMap({...aim,centerFt:aimSelection.centerFt}),{x,y,scale,bounds,center}=model,targets=action?.aim.targets??[];
  const grid=[];
  for(let feet=bounds.left;feet<=bounds.right;feet+=5)grid.push(`<path d="M${x(feet)} ${y(bounds.top)}V${y(bounds.bottom)}"/>`);
  for(let feet=bounds.bottom;feet<=bounds.top;feet+=5)grid.push(`<path d="M${x(bounds.left)} ${y(feet)}H${x(bounds.right)}"/>`);
  const mark=m=>`<g class="ae-aim-marker ae-aim-${m.id} ${targets.includes(m.id)?'is-hit':''}" data-aim-marker="${m.id}"><title>${esc(aimName(m.id))} · (${m.x}, ${m.y}, ${m.z})</title><circle cx="${x(m.x)}" cy="${y(m.y)}" r="8"/><text x="${x(m.x)}" y="${y(m.y)+4}">${m.id==='self'?'◆':m.id==='ally'?'◇':m.id==='main'?'I':'II'}</text></g>`;
  const cover=target=>aim.cover&&Object.hasOwn(aim.cover,target)?aim.cover[target]:undefined;
  const obstacle=o=>`<rect class="ae-aim-obstacle" x="${x(o.x-o.widthFt/2)}" y="${y(o.y+o.heightFt/2)}" width="${o.widthFt*scale}" height="${o.heightFt*scale}"><title>${esc(ui('SoloPlayAimObstacle'))}</title></rect>`;
  return `<figure class="ae-aim-chart"><svg data-aim-map viewBox="0 0 360 192" role="slider" tabindex="0" aria-label="${esc(ui('SoloPlayAimTactical'))}" aria-description="${esc(ui('SoloPlayAimChart',{Feet:aimSelection.centerFt,Radius:aim.radiusFt}))}" aria-orientation="horizontal" aria-valuemin="${aimCenters[0]}" aria-valuemax="${aimCenters.at(-1)}" aria-valuenow="${aimSelection.centerFt}" aria-valuetext="${esc(aimCoordinates(aim))}"><title>${esc(ui('SoloPlayAimTactical'))}</title><g class="ae-aim-grid">${grid.join('')}</g><path class="ae-aim-baseline" d="M${x(bounds.left)} ${y(0)}H${x(bounds.right)}M${x(0)} ${y(bounds.bottom)}V${y(bounds.top)}"/><rect class="ae-aim-sphere ${action?.aim.casterHit?'is-danger':''} ${model.groundIntersects?'':'is-elevated'}" x="${x(center.x-aim.radiusFt)}" y="${y(center.y+aim.radiusFt)}" width="${2*aim.radiusFt*scale}" height="${2*aim.radiusFt*scale}"/><g>${model.obstacles.map(obstacle).join('')}</g><path class="ae-aim-centerline" d="M${x(center.x)-7} ${y(center.y)}h14M${x(center.x)} ${y(center.y)-7}v14"/>${model.markers.map(mark).join('')}<text class="ae-aim-tick" x="342" y="${Math.min(185,Math.max(14,y(0)-5))}" text-anchor="end">X</text><text class="ae-aim-tick" x="${Math.min(340,Math.max(10,x(0)+6))}" y="14">Y</text></svg><figcaption>${esc(ui('SoloPlayAimGrid',{Radius:aim.radiusFt}))}</figcaption></figure><ul class="ae-aim-legend">${[...model.markers,...(!model.markers.some(m=>m.id==='minion')&&(enemy?.minion?.hp>0||targets.includes('minion'))?[{id:'minion'}]:[])].map(m=>`<li class="ae-aim-${m.id} ${targets.includes(m.id)?'is-hit':''}"><b aria-hidden="true">${m.id==='self'?'◆':m.id==='ally'?'◇':m.id==='main'?'I':'II'}</b><span>${esc(aimName(m.id))}${cover(m.id)===null?`<small>${esc(ui('SoloPlayAimFullCover'))}</small>`:cover(m.id)>0?`<small title="${esc(ui('SoloPlayAimCover',{Bonus:cover(m.id)}))}" aria-label="${esc(ui('SoloPlayAimCover',{Bonus:cover(m.id)}))}">${esc('+'+cover(m.id))}</small>`:''}</span><small>${esc(m.x===undefined?ui('SoloPlayAimPositionUnknown'):`(${m.x}, ${m.y}, ${m.z})`)}</small></li>`).join('')}</ul><div class="ae-aim-status"><p class="${!action||action.aim.casterHit?'ae-aim-warning':'ae-aim-safe'}">${icon(!action?'rune':action.aim.casterHit?'skull':'shield')}<span>${esc(!action?ui('SoloPlayAimPointUnavailable'):action.aim.casterHit?ui('SoloPlayAimSelfWarning'):ui('SoloPlayAimSafe'))}</span></p><p>${esc(ui('SoloPlayAimTargets',{Targets:targets.length?targets.map(aimName).join(' · '):ui('SoloPlayAimNoTargets')}))}</p>${aim.fires>0?`<p class="ae-aim-fire">${esc(ui('SoloPlayAimFireCount',{Count:aim.fires}))}</p>`:''}</div>`;
 };
 const aimDetails=()=>{
  const action=currentAim(),aim=action?.aim??aimOptions[0].aim;
  return `<p>${esc(ui('SoloPlayAimGeometry',{Radius:aim.radiusFt,Range:aim.rangeFt}))}</p>${Number.isInteger(aim.fires)?`<p>${esc(ui('SoloPlayAimFireCount',{Count:aim.fires}))}</p>`:''}${Object.entries(aim.cover??{}).filter(([,value])=>value===null||value>0).map(([target,value])=>`<p>${esc(aimName(target))} · ${esc(value===null?ui('SoloPlayAimFullCover'):ui('SoloPlayAimCover',{Bonus:value}))}</p>`).join('')}${action?.detail?`<p>${esc(action.detail)}</p>`:''}<p>${ui('SoloPlayAimCancelFree')}</p>`;
 };
 const aimPanelHtml=place=>{
  const aim=currentAim()?.aim??aimOptions[0].aim;
  const offsetGroup=(axis,key)=>{
   const current=axis==='Y'?(aim.sideFt??0):(aim.heightFt??0),index=axis==='Y'?3:4;
   const neighbors=aimOffsets.filter(a=>{const parts=a.id.split(':');return Number(parts[index])!==current&&Number(parts[axis==='Y'?4:3])===(axis==='Y'?(aim.heightFt??0):(aim.sideFt??0))}).sort((a,b)=>Number(a.id.split(':')[index])-Number(b.id.split(':')[index]));
   return neighbors.length?`<div class="ae-aim-offset"><span>${esc(ui(key,{Feet:current}))}</span><div>${neighbors.map(a=>`<button disabled type="button" data-action="${esc(a.id)}" aria-label="${esc(a.label)}" title="${esc(a.label)}">${Number(a.id.split(':')[index])<current?'↓':'↑'}<small>${esc(aimFeet(Number(a.id.split(':')[index])))}</small></button>`).join('')}</div></div>`:'';
  };
  return `<section class="ae-aim" data-fireball-aim aria-labelledby="ae-aim-title-${place}"><header><span>${icon('spark')}</span><h3 id="ae-aim-title-${place}">${esc(aim.spellName||ui('SoloPlayAimFireball'))}</h3></header><p id="ae-aim-help-${place}" class="ae-aim-announcement">${ui('SoloPlayAimHint')}</p><div data-aim-preview>${aimSummary()}</div><p id="ae-aim-state-${place}" class="ae-aim-announcement" data-aim-state role="status" aria-live="polite" aria-atomic="true"></p><div class="ae-aim-controls"><label for="ae-aim-range-${place}" data-aim-coordinate>${esc(aimCoordinates(aim))}</label><div class="ae-aim-stepper"><button disabled type="button" data-aim-step="-1" aria-label="${ui('SoloPlayAimBack')}">−</button><input disabled id="ae-aim-range-${place}" data-aim-range aria-label="${ui('SoloPlayAimPoint')}" type="range" min="0" max="${aimCenters.length-1}" step="1" value="${aimCenters.indexOf(aimSelection.centerFt)}" aria-describedby="ae-aim-help-${place} ae-aim-state-${place}" aria-valuetext="${esc(aimCoordinates(aim))}"><button disabled type="button" data-aim-step="1" aria-label="${ui('SoloPlayAimForward')}">+</button></div><div class="ae-aim-offsets">${offsetGroup('Y','SoloPlayAimLateral')}${offsetGroup('Z','SoloPlayAimHeight')}</div><label class="ae-aim-slot" for="ae-aim-slot-${place}"><span>${ui('SoloPlayAimSlot')}</span><select disabled id="ae-aim-slot-${place}" data-aim-slot>${aimPools.map(aim=>`<option value="${aimPoolKey(aim)}" ${aimPoolKey(aim)===aimSelection.pool?'selected':''}>${esc(ui(aim.pool==='pact'?'SoloPlayAimPactSlot':'SoloPlayAimStandardSlot',{Level:aim.slotLevel}))}</option>`).join('')}</select></label></div><div class="ae-aim-decisions"><button disabled type="button" class="ae-action ae-gold" data-aim-confirm aria-describedby="ae-aim-state-${place}">${icon('spark')}<span><strong>${ui('SoloPlayAimConfirm')}</strong></span></button>${aimCancel?`<button disabled type="button" class="ae-action ae-aim-cancel" data-action="${esc(aimCancel.id)}" aria-label="${esc(aimCancel.label)}">${icon('close')}<span><strong>${ui('Cancel')}</strong></span></button>`:''}</div><details class="ae-aim-details"><summary>${ui('SoloPlayAimDetails')}</summary><div data-aim-details-body>${aimDetails()}</div></details></section>`;
 };
 const worldActionsHtml=place=>aiming?aimPanelHtml(place):worldActions.map(a=>{
  if(!a.id.startsWith('poi:'))return actionHtml(a);
  const details={satchel:'SoloPlayClueSearch',trace:'SoloPlayClueSearch',cache:'SoloPlayRiskySupplies',survivor:'SoloPlayGiveAid',beacon:'SoloPlayDelayThreat'};
  const detail=display?a.detail:(details[a.id.split(':').at(-1)]?ui(details[a.id.split(':').at(-1)]):a.detail);
  return actionHtml({...a,detail});
 }).join('');
 const word=v=>{
  const key=termKeys[v]??termKeys[String(v).replace(/(^|_)([a-z])/g,(_,a,b)=>(a?' ':'')+b.toUpperCase())]
  return display?.terms?.[v]??(key?ui(key):v)
 }, rules=view.rules;
 const economy=rules?`<div class="ae-rule-economy">${[['sword',t.action,rules.actionAvailable],['spark',t.bonus,rules.bonusAvailable],['shield',t.reaction,rules.reactionAvailable],['map',ui('SoloPlayMovement'),rules.movementAvailable]].map(([i,l,v])=>`<span class="${v?'is-ready':'is-spent'}" title="${l}: ${v?t.active:t.used}">${icon(i)}<i></i>${l}</span>`).join('')}${rules.concentration?`<span class="ae-concentration">${icon('rune')}${ui('SoloPlayConcentration')}</span>`:''}</div>`:'';
 const controller=new AbortController(), cleanups=[]; let sheet=null,lastFocus=null;
 const owned=fn=>{if(typeof fn==='function')cleanups.push(fn);else if(fn&&typeof fn.dispose==='function')cleanups.push(()=>fn.dispose());};
 const title=ending?t.epilogue:camp?(display?.longRestName??t.camp):view.phase==='loot'?(display?ui('SoloPlayDiscovery'):t.loot):combat?ui('SoloPlayCombatTitle',{Round:enemy?.round??'—',Opponent:enemy?.name??t.death}):view.location;
 root.innerHTML=`<div class="ae-play ae-mode-${esc(view.phase)} ${aiming?'ae-is-aiming':''}">
 <header class="ae-top"><button disabled class="ae-icon-button" data-home aria-label="${t.home}">${icon('home')}</button><div class="ae-brand-mini"><span>AETHERION</span><small>${esc(title)}</small></div><button disabled class="ae-icon-button" data-settings aria-label="${t.settings}">${icon('gear')}</button></header>
 <div class="ae-location"><div>${icon(combat?'sword':'map')}<span><small>${t.location}</small><strong>${esc(view.location)}</strong></span></div><div>${icon(view.lightIcon??'clock')}<span><small>${esc(view.time)}</small><strong>${esc(view.light)}</strong></span></div><div data-global-clock class="ae-clock" aria-label="${esc(view.clock.name)} ${view.clock.value}/${view.clock.max}"><span class="ae-clock-face" style="--clock:${view.clock.max?view.clock.value/view.clock.max*100:0}%">${view.clock.value}<small>/${view.clock.max}</small></span><span><small>${t.threat}</small><strong>${esc(view.clock.name)}</strong></span></div></div>
 <main class="ae-stage" aria-label="${ui('SoloPlaySceneActions')}">
 <section class="ae-portal" aria-label="${t.keeper}"><div class="ae-portal-circuit"></div><div class="ae-keeper-host"></div><div class="ae-portal-ring">${sigil()}</div><div class="ae-portal-label"><span class="ae-live-dot"></span>${t.keeper}<i></i><small>${ui('SoloPlayLink')}</small></div>${enemy?`<div class="ae-enemy ae-frame"><div>${icon('skull')}<span><strong>${esc(enemy.name)}</strong><small>${t.phase} ${enemy.phase} · ${esc(word(enemy.zone))}${enemy.bloodied?(ui('SoloPlayBloodiedSuffix')):''}</small></span><b>${enemy.hp}<small> / ${enemy.maxHp}</small></b></div>${meter('',enemy.hp,enemy.maxHp,'ae-red')}${enemy.minion?.hp>0?`<small>${esc(enemy.minion.name)} · ${enemy.minion.hp} / ${enemy.minion.maxHp}</small>`:''}${enemy.intent?`<p>${esc(enemy.intent)}</p>`:''}</div>`:''}${view.npc&&!combat?`<div class="ae-npc ae-frame">${icon('hero')}<span><small>${t.npc}</small><strong>${esc(view.npc.name)}</strong><em>${esc(view.npc.attitude)}</em></span><div class="ae-attitude"><i style="width:${Math.max(0,Math.min(100,(view.reputation+100)/2))}%"></i></div></div>`:''}</section>
 <section class="ae-table" aria-label="${ui('SoloPlayAvailableActions')}">${combat?economy:''}${combat&&rules?.initiative?`<div class="ae-initiative"><span>${ui('SoloPlayInitiative')}</span><b>${esc(view.heroName)} ${rules.initiative.hero}</b><i></i><span>${esc(enemy?.name)} ${rules.initiative.enemy}</span></div>`:''}<div class="ae-objective"><span class="ae-diamond"></span><span><small>${t.objective}</small><strong>${esc(view.objective)}</strong></span></div>
 <div class="ae-dialogue ae-frame"><span class="ae-dialogue-mark">${icon('rune')}</span><p>${esc(view.gm)}</p><span class="ae-dialogue-rule"></span></div>
 ${view.phase==='death'?`<div class="ae-death ae-frame"><h2>${t.death}</h2><div><span>${t.success} ${pips(view.death?.success??0)}</span><span>${t.failure} ${pips(view.death?.failure??0,3,'ae-red-pips')}</span></div></div>`:''}
 ${ending?`<div class="ae-epilogue ae-frame"><div class="ae-award">${icon('star')}</div><small>${t.fate}</small><h1>${esc(view.outcome??t.epilogue)}</h1><div class="ae-ending-stats"><span>${icon('hero')}${t.level} ${h.level}</span><span>${icon('map')}${view.nodes.filter(n=>n.visited).length}</span><span>${icon('coin')}${h.gold}</span></div><ol>${view.chronicle.map(c=>`<li>${esc(c)}</li>`).join('')}</ol><button disabled data-export class="ae-action ae-gold">${icon('scroll')}<strong>${t.export}</strong>${icon('arrow')}</button><button disabled data-new-world class="ae-action ae-new-world">${icon('spark')}<strong>${t.newWorld}</strong>${icon('arrow')}</button></div>`:`
 ${pendingDisplay||view.lastRoll?`<div class="ae-dice-tray"><div class="ae-dice-caption"><small>${t.check}</small><h2>${esc(pendingDisplay?.label??view.lastRoll?.label)}</h2><span>${pendingDisplay?`${ui('SoloPlayDifficultyShort')} ${pendingDisplay.dc} · ${pendingDisplay.bonus>=0?'+':''}${pendingDisplay.bonus}`:t[view.lastRoll.success?'success':'failure']}</span></div><div class="ae-dice-mount"><div class="ae-die-fallback">${esc(pendingDisplay?'d20':view.lastRoll.face)}</div></div>${view.lastRoll&&!pendingDisplay?`<p class="ae-roll-math">d20 (${view.lastRoll.rawFaces?.length===2?view.lastRoll.rawFaces.join(" / ")+" → "+view.lastRoll.face:view.lastRoll.face}) ${view.lastRoll.bonus>=0?'+':'−'} ${Math.abs(view.lastRoll.bonus)} = <strong>${view.lastRoll.total}</strong> / ${ui('SoloPlayDifficultyShort')} ${view.lastRoll.dc}</p>`:''}${pendingDisplay?`<button disabled class="ae-roll-button" data-roll>${icon('rune')}${t.roll}${icon('rune')}</button>${revealAction?`<div class="ae-reveal-option">${actionHtml(revealAction)}<p>${ui('SoloPlayRevealRollExplanation')}</p></div>`:''}`:''}${rollActions.length?`<section class="ae-roll-decision" aria-label="${ui('SoloPlayAfterRollDecision')}"><p>${rollActions.some(a=>a.id.startsWith('inspiration-reroll'))?ui('SoloPlayAcceptOrReroll'):ui('SoloPlayAcceptNewRoll')}</p><div class="ae-actions">${rollActions.map(actionHtml).join('')}</div></section>`:''}</div>`:''}
 ${lootItem?`<div class="ae-loot-display ae-frame"><div class="ae-loot-sigil">${sigil()}${icon(lootItem.id.includes('ring')?'ring':'rune')}</div><h2>${esc(lootItem.name)}</h2><p>${esc(lootItem.detail)}</p></div>`:''}
 ${camp?`<div class="ae-camp-banner">${icon('camp')}<span><small>${t.level}</small><strong>${h.level}</strong></span><div>${esc(display?.longRestName??t.camp)}</div>${icon('star')}</div>`:''}
 <div class="ae-actions ${view.phase==='loot'?'ae-loot-actions':''}">${worldActionsHtml('scene')}</div>`}
 </section>
 <aside class="ae-side"><h2>${icon('scroll')}${t.journal}</h2>${view.chapter?`<p class="ae-chapter">${esc(view.chapter)}</p>`:''}${globalClockHtml(view.clock)}${frontHtml(view.fronts??[])}<div class="ae-side-objective"><small>${t.objective}</small><p>${esc(view.objective)}</p></div>${view.clues.map(c=>`<p class="ae-clue">${icon('eye')}<span>${esc(c)}</span></p>`).join('')}<div class="ae-side-rule"></div><small>${t.completed}</small><ol>${view.chronicle.slice(-5).map(c=>`<li>${esc(c)}</li>`).join('')}</ol><div class="ae-world-mark">${sigil()}</div></aside>
 </main>
 <div class="ae-scroll-guide"><button disabled type="button" class="ae-scroll-more" data-scroll-more hidden>${icon('arrow')}<span></span></button></div>
 <footer class="ae-console" ${aiming?'inert':''}><div class="ae-vitals"><div class="ae-hero-name">${icon('shield')}<span><strong>${esc(view.heroName)}</strong><small>${t.level} ${h.level} · ${t.armor} ${h.ac}</small></span></div>${meter(h.tempHP?ui('SoloPlayHealthWithTemporaryHp',{Count:h.tempHP}):t.health,h.hp,h.maxHp,'ae-hp')}${meter(h.resourceName,h.resource,h.maxResource,'ae-resource')}<div class="ae-conditions">${h.inspiration?`<span class="ae-inspired">${icon('star')}${t.inspiration}</span>`:''}${h.exhaustion?`<span class="ae-exhaustion">${ui('SoloPlayExhaustionCount',{Count:h.exhaustion})}</span>`:''}${h.bloodied?`<span class="ae-bloodied">${ui('SoloPlayBloodied')}</span>`:''}${h.conditions.map(c=>`<span>${esc(word(c))}</span>`).join('')}</div></div>
 <nav class="ae-dock" aria-label="${t.hero}"><button disabled class="ae-dock-tab" data-tab="hero">${icon('hero')}<span>${t.hero}${record?.pendingSubclass?.length||record?.pendingFeats?.length||heroActions.some(a=>/^pilot:(?:proficiency|expertise|origin-skill|origin-feat|origin-tool):/.test(a.id))?' ◆':''}</span></button><button disabled class="ae-dock-tab" data-tab="skills">${icon('skills')}<span>${t.skills}</span></button><div class="ae-voice-wrap"><button disabled class="ae-voice" data-mic aria-label="${t.voice}" data-voice="idle"><span></span>${icon('mic')}</button><small class="ae-voice-label">${t.listening}</small></div><button disabled class="ae-dock-tab" data-tab="bag">${icon('bag')}<span>${t.bag}</span></button><button disabled class="ae-dock-tab" data-tab="map">${icon('map')}<span>${t.map}</span></button></nav>
 <form class="ae-say"><input name="intent" maxlength="1000" aria-label="${t.text}" placeholder="${t.text}" autocomplete="off"><button disabled type="submit" aria-label="${t.send}">${icon('arrow')}</button></form></footer><div class="ae-sheet-slot"></div></div>`;
 const q=s=>root.querySelector(s),scope=q('.ae-play');
 const send=(id,text)=>{api.sound?.('tap');api.send(id,text);};
 const bindActions=el=>el.querySelectorAll('[data-action]').forEach(b=>b.addEventListener('click',()=>send(b.dataset.action),{signal:controller.signal}));
 const enable=el=>{el.querySelectorAll('button[disabled]').forEach(b=>b.disabled=false);syncAim();};
 function syncAim(){
  if(!aiming)return;
  const action=currentAim(),index=aimCenters.indexOf(aimSelection.centerFt);
  root.querySelectorAll('[data-fireball-aim]').forEach(panel=>{
   panel.querySelector('[data-aim-preview]').innerHTML=aimSummary();
   panel.querySelector('[data-aim-details-body]').innerHTML=aimDetails();
   panel.querySelector('[data-aim-state]').textContent=[ui('SoloPlayAimCenter',{Feet:aimSelection.centerFt}),ui('SoloPlayAimTargets',{Targets:action?.aim.targets.length?action.aim.targets.map(aimName).join(' · '):ui('SoloPlayAimNoTargets')}),!action?ui('SoloPlayAimPointUnavailable'):action.aim.casterHit?ui('SoloPlayAimSelfWarning'):ui('SoloPlayAimSafe')].join('. ');
   const aim=action?.aim??aimOptions.find(a=>a.aim.centerFt===aimSelection.centerFt)?.aim??aimOptions[0].aim;
   panel.querySelector('[data-aim-coordinate]').textContent=aimCoordinates(aim);
   const range=panel.querySelector('[data-aim-range]');range.value=String(index);range.disabled=aimCenters.length<2;range.setAttribute('aria-valuetext',aimCoordinates(aim));
   const slot=panel.querySelector('[data-aim-slot]');slot.value=aimSelection.pool;slot.disabled=aimPools.length<2;
   panel.querySelectorAll('[data-aim-step]').forEach(b=>b.disabled=Number(b.dataset.aimStep)<0?index<=0:index>=aimCenters.length-1);
   const confirm=panel.querySelector('[data-aim-confirm]');confirm.disabled=!action;confirm.dataset.action=action?.id??'';confirm.classList.toggle('ae-danger',!!action?.aim.casterHit);confirm.querySelector('strong').textContent=ui(action?.aim.casterHit?'SoloPlayAimConfirmSelf':'SoloPlayAimConfirm');
  });
 }
 function bindAim(el){
  el.querySelectorAll('[data-fireball-aim]').forEach(panel=>{
   panel.querySelector('[data-aim-range]').addEventListener('input',e=>{aimSelection.centerFt=aimCenters[Number(e.target.value)];syncAim();},{signal:controller.signal});
   panel.querySelector('[data-aim-slot]').addEventListener('change',e=>{aimSelection.pool=e.target.value;syncAim();},{signal:controller.signal});
   panel.querySelectorAll('[data-aim-step]').forEach(b=>b.addEventListener('click',()=>{const index=aimCenters.indexOf(aimSelection.centerFt)+Number(b.dataset.aimStep);if(aimCenters[index]!==undefined){aimSelection.centerFt=aimCenters[index];syncAim();}},{signal:controller.signal}));
   const selectIndex=index=>{if(aimCenters[index]!==undefined){aimSelection.centerFt=aimCenters[index];syncAim()}};
   panel.querySelector('[data-aim-preview]').addEventListener('click',event=>{
    const map=event.target.closest('[data-aim-map]');if(!map)return;
    const aim=currentAim()?.aim??aimOptions[0].aim,model=fireballMap({...aim,centerFt:aimSelection.centerFt}),rect=map.getBoundingClientRect();
    const displayScale=Math.min(rect.width/model.width,rect.height/model.height),insetX=(rect.width-model.width*displayScale)/2;
    const svgX=(event.clientX-rect.left-insetX)/displayScale;
    const feet=model.bounds.left+(svgX-model.left)/model.scale;
    selectIndex(aimCenters.reduce((best,center,index)=>Math.abs(center-feet)<Math.abs(aimCenters[best]-feet)?index:best,0));
   },{signal:controller.signal});
   panel.querySelector('[data-aim-preview]').addEventListener('keydown',event=>{
    if(!event.target.matches('[data-aim-map]'))return;
    const index=aimCenters.indexOf(aimSelection.centerFt),next=event.key==='Home'?0:event.key==='End'?aimCenters.length-1:event.key==='ArrowLeft'?index-1:event.key==='ArrowRight'?index+1:null;
    if(next!==null){event.preventDefault();selectIndex(next);panel.querySelector('[data-aim-map]').focus()}
   },{signal:controller.signal});
   panel.querySelector('[data-aim-confirm]').addEventListener('click',()=>{const action=currentAim();if(action)send(action.id);},{signal:controller.signal});
  });
 }
 const closeSheet=()=>{if(!sheet)return;sheet.remove();sheet=null;q('.ae-sheet-slot').innerHTML='';scope.classList.remove('ae-sheet-open');root.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-expanded','false'));lastFocus?.focus();};
 function openSheet(tab){closeSheet();lastFocus=q(`[data-tab="${tab}"]`);lastFocus?.setAttribute('aria-expanded','true');let content='';
 if(tab==='hero')content=`<div class="ae-sheet-identity">${icon('hero')}<div><h2>${esc(view.heroName)}</h2><p>${t.level} ${h.level} · ${esc(classLabel||word(view.archetype))} · ${t.armor} ${h.ac}</p></div></div><div class="ae-stats">${Object.entries(h.stats).map(([k,v])=>`<div class="ae-stat"><small>${esc(abilityLabel(k.toLowerCase(),locale))}</small><strong>${v}</strong><span>${Math.floor((v-10)/2)>=0?'+':''}${Math.floor((v-10)/2)}</span></div>`).join('')}</div><div class="ae-sheet-currency"><span title="${esc(display?.currencyDetail??t.gold)}">${icon('coin')}${h.gold} ${esc(display?.currencyName??t.gold)}</span><span>${icon('bag')}${h.supplies} ${t.supplies}</span></div>${rules?`<dl class="ae-rule-facts"><div><dt>${ui('SoloPlayProficiencyBonus')}</dt><dd>+${rules.proficiency}</dd></div><div><dt>${ui('SoloPlayPassivePerception')}</dt><dd>${rules.passivePerception}</dd></div><div><dt>${ui('SoloPlayHitDice')}</dt><dd>${rules.hitDice}</dd></div></dl><section class="ae-proficiencies" data-saving-throws><h3>${ui('SoloPlaySavingThrows')}</h3><p>${ui('SoloPlaySavingThrowProficiency')}</p><dl class="ae-save-list">${Object.entries(rules.saveBonuses??Object.fromEntries(rules.saves.map(k=>[k,null]))).map(([k,value])=>`<div><dt>${esc(abilityNameKeys[k.toUpperCase()]?ui(abilityNameKeys[k.toUpperCase()]):word(k))}<small>${rules.saves.some(save=>save.toUpperCase()===k.toUpperCase())?ui('SoloPlayProficient'):ui('SoloPlayNotProficient')}</small></dt><dd>${value===null?'—':`${value>=0?'+':''}${value}`}</dd></div>`).join('')}</dl></section><section class="ae-proficiencies" data-trained-skills><h3>${ui('SoloPlayTrainedSkills')}</h3><p>${rules.skills.map(k=>esc(view.skillSheet?.[k.replace(/[A-Z]/g,c=>'_'+c.toLowerCase())]?.name?.[lang]||word(k))).join(' · ')||ui('SoloPlayNoTrainedSkills')}</p></section>`:''}<h3>${t.equipment}</h3><div class="ae-item-list">${view.inventory.filter(i=>i.equipped).map(i=>`<article>${icon('sword')}<span><strong>${esc(i.name)}</strong><small>${esc(i.detail)}</small></span></article>`).join('')||`<p>${t.empty}</p>`}</div>`;
 if(tab==='hero')content+=rulesProfile(view,locale);
 if(tab==='hero')content+=societyHtml(view.society,locale);
 if(tab==='hero'&&display&&(display.resources.length||display.slots.length))content+=`<section class="ae-traits" data-world-resources><h3>${ui('SoloPlayResourcesRecovery')}</h3><dl class="ae-rule-facts">${[...display.resources,...display.slots].map(r=>`<div><dt>${esc(r.name)}${r.level?` · ${ui('SoloPlayTier',{Level:r.level})}`:''}<small>${esc(r.recovery)}</small></dt><dd>${r.remaining} / ${r.max}</dd></div>`).join('')}</dl></section>`;
 if(tab==='hero'&&record){
  const origin=record.origin, tags=display?[display.speciesName,display.backgroundName,display.originFeatName].filter(Boolean):[nameFor('speciesId',origin.speciesId),nameFor('backgroundId',origin.backgroundId),nameFor('feats',origin.featId)]
  content+=`<section class="ae-traits"><h3>${esc(tags.join(' · '))}</h3><p>${record.features.map(f=>esc(f.name[lang])).join(' · ')}</p>${h.tempHP?`<p>${ui('SoloPlayTemporaryHp',{Count:h.tempHP})}</p>`:''}<p>${ui('SoloPlayGravity',{Gravity:view.gravityG??1})}</p></section>`
  if(display?.speciesTraits?.length)content+=`<section class="ae-traits" data-species-traits><h3>${esc(display.speciesName)}</h3><ul>${display.speciesTraits.map(trait=>`<li>${esc(trait)}</li>`).join('')}</ul></section>`;
  if(display?.originFeatures?.length)content+=`<section class="ae-traits" data-origin-features><h3>${ui('SoloPlayOriginTraining')}</h3><p>${display.originFeatures.map(esc).join(' · ')}</p></section>`;
  if(view.generationRolls?.length)content+=`<section class="ae-traits"><h3>${ui('SoloPlayAbilityRolls')} · 4d6</h3><p>${view.generationRolls.map(r=>r.groups[0].rolls.join(' · ')+' → '+r.total).join('<br>')}</p></section>`
  if(heroActions.length)content+=`<section class="ae-traits"><h3>${ui('SoloPlayCharacterProgression')}</h3><div class="ae-actions">${heroActions.map(actionHtml).join('')}</div></section>`
 }
 if(tab==='skills')content=`${economy}<div class="ae-actions">${worldActionsHtml('skills')||`<p>${t.empty}</p>`}</div>`;
 if(tab==='skills'&&view.skillSheet){
  const abilities=Object.values(view.skillSheet)
  content=`<section class="ae-traits"><h3>${ui('SoloPlaySkillChecks',{Count:abilities.length})}</h3><ol class="ae-ability-list">${abilities.map(s=>`<li><span>${esc(s.name[lang])}<small class="ae-skill-status">${s.expertise?ui('SoloPlayExpertiseDescription'):s.proficient?ui('SoloPlayProficient'):ui('SoloPlayNotProficient')}</small></span><b>${s.modifier>=0?'+':''}${s.modifier}</b></li>`).join('')}</ol></section>`+content
 }
 if(tab==='bag')content=`<div class="ae-sheet-currency"><span title="${esc(display?.currencyDetail??t.gold)}">${icon('coin')}${h.gold} ${esc(display?.currencyName??t.gold)}</span><span>${icon('bag')}${h.supplies} ${t.supplies}</span></div><div class="ae-item-list">${view.inventory.map(i=>`<article class="${i.equipped?'is-equipped':''}">${icon(i.id.includes('ring')?'ring':'rune')}<span><strong>${esc(i.name)}</strong><small>${esc(i.detail)}</small>${i.equipped?`<em>${t.equipment}</em>`:''}</span>${i.actionId?`<button disabled data-action="${esc(i.actionId)}" aria-label="${esc(i.name)}">${icon('arrow')}</button>`:''}</article>`).join('')||`<p>${t.empty}</p>`}</div>`;
 if(tab==='bag'&&view.gear?.items.length)content=`<p class="ae-attuned">${esc(display?.attunementName??ui('SoloPlayAttunement'))} · ${view.gear.attunedIds.length}/3</p>`+content
 if(tab==='map')content=`<div class="ae-map-graph"><div class="ae-map-orbit"></div>${view.nodes.map((n,i)=>`<div data-node="${esc(n.id)}" class="ae-map-node ${n.current?'is-current':''} ${n.visited?'is-visited':''}" style="--i:${i}"><span class="ae-node-symbol">${icon(n.current?'eye':n.visited?'rune':'shield')}</span><strong>${esc(n.name)}</strong><small>${n.current?t.current:n.visited?t.known:t.unknown}</small>${n.actionId&&!n.current?`<button disabled data-action="${esc(n.actionId)}">${t.go}${icon('arrow')}</button>`:''}</div>`).join('')}</div><div class="ae-map-legend"><i></i>${t.current} <i></i>${t.discovered}</div><details class="ae-map-journal"><summary>${icon('scroll')}${t.journal}${icon('arrow')}</summary>${view.chapter?`<h3>${esc(view.chapter)}</h3>`:''}${globalClockHtml(view.clock)}${frontHtml(view.fronts??[])}${view.clues.map(c=>`<p class="ae-clue">${icon('eye')}<span>${esc(c)}</span></p>`).join('')}<ol>${view.chronicle.map(c=>`<li>${esc(c)}</li>`).join('')}</ol></details>`;
 q('.ae-sheet-slot').innerHTML=`<div class="ae-sheet-backdrop" data-dismiss></div><section class="ae-sheet ae-frame" role="dialog" aria-modal="true" aria-labelledby="ae-sheet-title" tabindex="-1"><div class="ae-sheet-handle"></div><header><h2 id="ae-sheet-title">${icon(tab)}${t[tab]}</h2><button disabled class="ae-icon-button" data-close aria-label="${t.close}">${icon('close')}</button></header><div class="ae-sheet-body">${content}</div></section>`;
 sheet=q('.ae-sheet');scope.classList.add('ae-sheet-open');q('[data-dismiss]').addEventListener('click',closeSheet,{signal:controller.signal});q('[data-close]').addEventListener('click',closeSheet,{signal:controller.signal});bindActions(sheet);bindAim(sheet);enable(sheet);sheet.focus();if(tab==='map')wireGraph();api.sound?.('open');
 }
 function wireGraph(){const graph=q('.ae-map-graph');const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.classList.add('ae-map-edges');svg.setAttribute('aria-hidden','true');graph.prepend(svg);const draw=()=>{const bounds=graph.getBoundingClientRect();svg.setAttribute('viewBox',`0 0 ${bounds.width} ${bounds.height}`);const nodes=[...graph.querySelectorAll('[data-node]')];const positions=new Map(nodes.map(el=>{const b=el.querySelector('.ae-node-symbol').getBoundingClientRect();return[el.dataset.node,{x:b.left+b.width/2-bounds.left,y:b.top+b.height/2-bounds.top}]}));const edges=new Set();svg.replaceChildren();for(const n of view.nodes)for(const id of n.links){const key=[n.id,id].sort().join('|');if(edges.has(key))continue;edges.add(key);const a=positions.get(n.id),b=positions.get(id);if(!a||!b)continue;const line=document.createElementNS('http://www.w3.org/2000/svg','line');line.setAttribute('x1',a.x);line.setAttribute('y1',a.y);line.setAttribute('x2',b.x);line.setAttribute('y2',b.y);svg.append(line);}};draw();const observer=new ResizeObserver(draw);observer.observe(graph);cleanups.push(()=>observer.disconnect());}
 const scrollButton=q('[data-scroll-more]'),stage=q('.ae-stage'),table=q('.ae-table');
 let scrollTarget=table;
 const updateScrollCue=()=>{
  const mobile=matchMedia('(max-width:700px)').matches&&getComputedStyle(stage).display!=='grid';
  scrollTarget=mobile?stage:table;
  const scrollable=scrollTarget.scrollHeight>scrollTarget.clientHeight+2;
  const more=scrollable&&scrollTarget.scrollTop+scrollTarget.clientHeight<scrollTarget.scrollHeight-2;
  scrollButton.hidden=!scrollable;
  scrollButton.dataset.direction=more?'down':'up';
  scrollButton.querySelector('span').textContent=more?ui('SoloPlayMoreActions'):ui('SoloPlaySceneStart');
  for(const el of [stage,table]){
   if(el!==scrollTarget&&el.scrollTop)el.scrollTop=0;
   el.classList.toggle('ae-scroll-fade',el===scrollTarget&&more);
   el.tabIndex=el===scrollTarget&&scrollable?0:-1;
  }
 };
 const scrollObserver=new ResizeObserver(updateScrollCue);
 for(const el of [stage,table,q('.ae-actions'),q('.ae-console')].filter(Boolean))scrollObserver.observe(el);
 cleanups.push(()=>scrollObserver.disconnect());
 for(const el of [stage,table])el.addEventListener('scroll',updateScrollCue,{passive:true,signal:controller.signal});
 window.addEventListener('resize',updateScrollCue,{signal:controller.signal});
 scrollButton.addEventListener('click',()=>{
  const top=scrollButton.dataset.direction==='up'?0:scrollTarget.scrollTop+Math.max(80,scrollTarget.clientHeight*.75);
  scrollTarget.scrollTo({top,behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'});
 },{signal:controller.signal});
 updateScrollCue();
 if(rollActions.length||previousRollDecision||aiming&&!previousAim){
  const tray=aiming?q('[data-fireball-aim]'):q('.ae-dice-tray');
  if(tray){scrollTarget.scrollTop+=tray.getBoundingClientRect().top-scrollTarget.getBoundingClientRect().top-6;updateScrollCue();}
 }
 bindActions(root);bindAim(root);q('[data-home]').addEventListener('click',()=>api.home(),{signal:controller.signal});q('[data-settings]').addEventListener('click',()=>api.settings(),{signal:controller.signal});root.querySelectorAll('[data-tab]').forEach(b=>{b.setAttribute('aria-expanded','false');b.addEventListener('click',()=>openSheet(b.dataset.tab),{signal:controller.signal});});
 q('.ae-say').addEventListener('submit',e=>{e.preventDefault();const input=q('.ae-say input');if(input.value.trim()){send('say',input.value.trim());input.value='';}},{signal:controller.signal});
 q('[data-roll]')?.addEventListener('click',()=>send('roll'),{signal:controller.signal});
 q('[data-new-world]')?.addEventListener('click',()=>api.home(),{signal:controller.signal});
 q('[data-export]')?.addEventListener('click',()=>{const text=`AETHERION — ${view.heroName}\n${view.outcome??''}\n\n${view.chronicle.join('\n\n')}`;const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='aetherion-chronicle.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);},{signal:controller.signal});
 scope.addEventListener('keydown',e=>{if(e.key==='Escape'){closeSheet();}if(sheet&&e.key==='Tab'){const focusable=[...sheet.querySelectorAll('button:not([disabled]),input:not([disabled]),select:not([disabled]),a[href]')];if(!focusable.length)return;const first=focusable[0],last=focusable.at(-1);if(e.shiftKey&&(document.activeElement===first||document.activeElement===sheet)){e.preventDefault();last.focus();}else if(!e.shiftKey&&(document.activeElement===last||document.activeElement===sheet)){e.preventDefault();first.focus();}}},{signal:controller.signal});
 if(!aiming){owned(api.keeper(q('.ae-keeper-host'),['camp','epilogue'].includes(view.phase)?'gold':combat?'danger':view.setting));owned(api.mic(q('[data-mic]')));}
 if(q('.ae-dice-mount'))owned(api.dice(q('.ae-dice-mount'),pendingDisplay?null:(view.lastRoll?.rawFaces?.length===2?view.lastRoll.rawFaces:view.lastRoll?.face),()=>pendingDisplay&&send('roll')));
 enable(root);return()=>{controller.abort();for(const dispose of cleanups)dispose();};
}
