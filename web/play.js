import {levelPanel} from './s4-panel.js'
import {journeyPanels} from './s4-journey.js'
import {tableText} from './shared-locale.js'
import {abilityLabel} from './roster.js'
import {rulesProfile} from './rules-profile.js'
import {icon,sigil} from './play-icons.js';
import {revealedDiceResults} from './dice-polyhedra.js';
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
export const fireballOptions=actions=>actions.filter(a=>{
 const m=/^class:aim:fireball:([+-]?\d+):(?:([+-]?\d+):([+-]?\d+):)?(\d+):(standard|pact)$/.exec(a.id),aim=a.aim;
 return m&&aim&&Number.isSafeInteger(aim.centerFt)&&Number(m[1])===aim.centerFt&&Number(m[2]??0)===(aim.sideFt??0)&&Number(m[3]??0)===(aim.heightFt??0)&&Number(m[4])===aim.slotLevel&&m[5]===aim.pool&&Number.isSafeInteger(aim.slotLevel)&&aim.slotLevel>0&&typeof aim.casterHit==='boolean'&&Number.isFinite(aim.mainFt)&&Number.isFinite(aim.radiusFt)&&aim.radiusFt>0&&Number.isFinite(aim.rangeFt)&&aim.rangeFt>0&&['sideFt','heightFt','mainSideFt','mainHeightFt','minionFt','minionSideFt','minionHeightFt'].every(k=>aim[k]===undefined||Number.isFinite(aim[k]))&&(aim.ally===undefined||aim.ally&&['x','y','z'].every(k=>Number.isFinite(aim.ally[k]))&&(aim.ally.name===undefined||typeof aim.ally.name==='string'))&&(aim.fires===undefined||Number.isSafeInteger(aim.fires)&&aim.fires>=0)&&Array.isArray(aim.targets)&&aim.targets.every(t=>['main','minion','self','ally'].includes(t));
});
/** Preview text and consent describe exposure, never a guaranteed damage result. */
export function fireballRisk(aim){
 const self=!!(aim?.casterHit||aim?.targets.includes('self')),ally=!!aim?.targets.includes('ally');
 return {danger:self||ally,
  warningKey:!aim?'SoloPlayAimPointUnavailable':self&&ally?'SoloPlayAimBothWarning':self?'SoloPlayAimSelfWarning':ally?'SoloPlayAimAllyWarning':!aim.targets.length&&aim.fires>0?'SoloPlayAimObjectsWarning':'SoloPlayAimSafe',
  confirmKey:self&&ally?'SoloPlayAimConfirmBoth':self?'SoloPlayAimConfirmSelf':ally?'SoloPlayAimConfirmAlly':aim&&!aim.targets.length&&aim.fires>0?'SoloPlayAimConfirmObjects':'SoloPlayAimConfirm'};
}
// A GM suggestion must match this server view. A local phrase choice is
// provisional until confirmed and cannot cross a refresh or a new turn.
const slotKey=({slotLevel,pool})=>`${slotLevel}:${pool}`;
const effectOf=({aim})=>aim.effectKey??JSON.stringify([aim.targets,aim.cover,aim.ignitions,aim.fires,aim.casterHit]);
export function declarationChoices(actions,slot,effect){
 const valid=fireballOptions(actions);
 const slots=[...new Map(valid.map(a=>[slotKey(a.aim),a.aim])).values()]
  .sort((a,b)=>a.slotLevel-b.slotLevel||Number(a.pool==='pact')-Number(b.pool==='pact'));
 const suggestions=valid.filter(a=>a.suggested===true);
 const suggestion=suggestions.length===1?suggestions[0]:undefined;
 const payment=slot??(suggestion?slotKey(suggestion.aim):slots.length?slotKey(slots[0]):undefined);
 const offers=new Map();
 for(const a of valid){
  if(slotKey(a.aim)!==payment)continue;
  const key=effectOf(a);
  if(!offers.has(key)||a===suggestion)offers.set(key,a);
 }
 return {slots,payment,choices:[...offers.values()],selected:slot===undefined?suggestion:offers.get(effect)};
}
export function renderPlay(root,view,api){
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
 const journeyPanel=journeyPanels(view)
 const hpPanel=levelPanel(view,display?.className||classLabel)||journeyPanel
 const healthTag=actor=>ui(({unharmed:'S4HealthUnharmed',wounded:'S4HealthWounded',bloodied:'S4HealthBloodied',defeated:'S4HealthDefeated'})[actor.health]??'S4Hidden')
 const inSheet=a=>/^pilot:(?:hp|plan|asi|subclass|proficiency|expertise|origin-skill|origin-feat|origin-tool|attune|unattune):/.test(a.id)
 const heroActions=view.actions.filter(a=>/^pilot:(?:hp|plan|asi|subclass|proficiency|expertise|origin-skill|origin-feat|origin-tool):/.test(a.id))
 const rollActions=view.actions.filter(a=>a.id==='accept-roll'||/^inspiration-reroll(?::[12])?$/.test(a.id))
 const revealAction=view.actions.find(a=>a.id==='reveal-roll')
 const pendingDisplay=view.actions.some(a=>a.id==='roll')?view.pendingRoll:null
 const declaring=view.actions.some(a=>a.id==='class:aim:cancel');
 let proposal=declaring?declarationChoices(view.actions):null;
 const worldActions=view.actions.filter(a=>a.id!=='roll'&&!inSheet(a)&&!rollActions.includes(a)&&a!==revealAction&&!a.id.startsWith('class:aim:'));
 function declarationHtml(){
  const {slots,payment,choices,selected}=proposal;
  const aim=selected?.aim,risk=fireballRisk(aim);
  const usesSlot=aim&&!risk.danger&&!aim.fires;
  const targetName=id=>id==='self'?view.heroName:id==='ally'?(aim.ally?.name||ui('PartyAlly')):id==='main'?(enemy?.name??ui('SoloPlayAimMain')):(enemy?.minion?.name??ui('SoloPlayAimMinion'));
  const covered=aim?.targets.filter(id=>aim.cover?.[id]>0)??[];
  const spell=aim?.spellName||choices[0]?.aim.spellName||ui('SoloPlayAimFireball');
  const answer=aim?`<div class="ae-impact ${risk.danger?'ae-at-risk':''}" data-declaration-impact aria-live="polite">
    <strong>${esc(ui('SoloPlayAimTargets',{Targets:aim.targets.length?aim.targets.map(targetName).join(' · '):ui('SoloPlayAimNoTargets')}))}</strong>
    <p>${esc(ui(risk.warningKey))}</p>
    ${aim.fires?`<span>${esc(ui('SoloPlayAimFireCount',{Count:aim.fires}))}</span>`:''}
    ${covered.map(id=>`<span>${esc(targetName(id))} · ${esc(ui('SoloPlayAimCover',{Bonus:aim.cover[id]}))}</span>`).join('')}
    <small>${esc(selected.detail)}</small>
   </div>`:'';
  return `<h3>${icon('spark')}${esc(spell)}</h3>
   ${aim?'':`<p class="ae-phrase-help">${esc(ui(choices.length?'SoloPlayAimHint':'SoloPlayAimPointUnavailable'))}</p>`}
   <div class="ae-phrases">${choices.map(a=>`<button type="button" class="ae-action" data-declaration-option="${esc(a.id)}" aria-pressed="${a===selected}">${icon(a.kind==='danger'?'shield':'rune')}<strong>${esc(a.label)}</strong>${icon('arrow')}</button>`).join('')}</div>
   ${slots.length&&(!usesSlot||slots.length>1)?`<div class="ae-payments" role="group" aria-label="${esc(ui('SoloPlayAimSlot'))}"><span>${esc(ui('SoloPlayAimSlot'))}</span>${slots.map(s=>`<button type="button" data-declaration-slot="${esc(slotKey(s))}" aria-pressed="${slotKey(s)===payment}">${usesSlot?esc(ui('SoloPlayAimConfirm'))+' · ':''}${esc(ui(s.pool==='pact'?'SoloPlayAimPactSlot':'SoloPlayAimStandardSlot',{Level:s.slotLevel}))}</button>`).join('')}</div>`:''}
   ${answer}
   <div class="ae-consent"><button type="button" data-action="class:aim:cancel">${esc(ui('SoloPlayAimCancelFree'))}</button>
   <button type="button" class="ae-action ${risk.danger?'ae-danger':'ae-gold'}" data-declaration-confirm ${!selected||usesSlot&&slots.length>1?'hidden':''} ${selected?`data-action="${esc(selected.id)}"`:'disabled'}><strong>${esc(ui(risk.confirmKey))}</strong>${icon('rune')}</button></div>`;
 }
 const worldActionsHtml=place=>declaring?`<section data-spell-declaration="${place}" class="ae-declaration">${declarationHtml()}</section>`:worldActions.map(a=>{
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
 const inBattle=view.phase==='combat';
 const lastShown=declaring?null:view.lastRoll;
 const shownRoll=pendingDisplay||lastShown;
 const dieTest=shownRoll?.test;
 const hitDie=!pendingDisplay&&lastShown?.hitDie;
 const effectOnly=!pendingDisplay&&lastShown?.diceOnly;
 const effects=lastShown?.dice??[];
 const faces=lastShown?.rawFaces?.length?lastShown.rawFaces:[lastShown?.face];
 // Only committed faces from the server. An HP die is not a d20 test.
 const resultDice=revealedDiceResults(lastShown);
 const testLabel=hitDie||lastShown?.purpose==='hit-points'?ui('SoloPlayHitDice'):effectOnly&&lastShown?.purpose==='healing'?t.health:dieTest==='attack'?ui('SoloPlayAttackRoll'):dieTest==='save'?ui('SoloPlaySavingThrow'):t.check;
 const targetLabel=dieTest==='attack'?t.armor:ui('SoloPlayDifficultyShort');
 const verdict=hitDie||lastShown?.purpose==='healing'||lastShown?.purpose==='hit-points'?`+${lastShown.total} ${ui("PartyHitPointsShort")}`:effectOnly?String(lastShown.total):lastShown&&(dieTest==='attack'?ui(lastShown.success?'SoloPlayHit':'SoloPlayMiss'):
    dieTest==='save'?ui(lastShown.saveSucceeded?'SoloPlaySaveSuccess':'SoloPlaySaveFailure'):t[lastShown.success?'success':'failure']);
 const rollMath=lastShown&&(lastShown.bonus==null||lastShown.total==null)?(lastShown.face!=null?'d20 ('+lastShown.face+') · ':'')+ui('S4Hidden'):effectOnly?`${effects.map(d=>`d${d.sides} (${d.value})`).join(' + ')} ${lastShown.bonus>=0?'+':'−'} ${Math.abs(lastShown.bonus)} = <strong>${lastShown.total}</strong>`:
   lastShown?`d${hitDie||20} (${lastShown.rawFaces?.length===2?lastShown.rawFaces.join(" / ")+" → "+lastShown.face:lastShown.face}) ${lastShown.bonus>=0?'+':'−'} ${Math.abs(lastShown.bonus)} = <strong>${lastShown.total}</strong>${hitDie||lastShown.dc==null?'':` / ${esc(targetLabel)} ${lastShown.dc}`}${!hitDie&&effects.length?` · ${effects.map(d=>`d${d.sides} (${d.value})`).join(" + ")}`:''}`:'';
 const initiative=combat&&rules?.initiative?`<div class="ae-initiative" aria-label="${ui('SoloPlayInitiative')}">
   <span>${ui('SoloPlayInitiative')}</span><b>${esc(view.heroName)} ${rules.initiative.hero}</b><i></i><span>${esc(enemy?.name)} ${rules.initiative.enemy}</span></div>`:'';
 const dial=inBattle?`<div class="ae-turn-dial"><strong>${esc(ui('RoundNumber',{Round:enemy?.round??'—'}))}</strong>${initiative}</div>`:
   `<div class="ae-brand-mini"><span>AETHERION</span><small>${esc(title)}</small></div>`;
 const locationBar=`<div class="ae-location"><div>${icon(combat?'sword':'map')}<span><small>${t.location}</small><strong>${esc(view.location)}</strong></span></div><div>${icon(view.lightIcon??'clock')}<span><small>${esc(view.time)}</small><strong>${esc(view.light)}</strong></span></div><div data-global-clock class="ae-clock" aria-label="${esc(view.clock.name)} ${view.clock.value}/${view.clock.max}"><span class="ae-clock-face" style="--clock:${view.clock.max?view.clock.value/view.clock.max*100:0}%">${view.clock.value}<small>/${view.clock.max}</small></span><span><small>${t.threat}</small><strong>${esc(view.clock.name)}</strong></span></div></div>`;
 root.innerHTML=`<div class="ae-play ${hpPanel?'s4-level':''} ${journeyPanel?'s4-journey-level':''} ae-mode-${esc(view.phase)} ${declaring?'ae-spell-dialogue':''}">
 <header class="ae-top"><button disabled class="ae-icon-button" data-home aria-label="${t.home}">${icon('home')}</button>${dial}<button disabled class="ae-icon-button" data-settings aria-label="${t.settings}">${icon('gear')}</button></header>
 ${inBattle?'':locationBar}
 <main class="ae-stage" aria-label="${ui('SoloPlaySceneActions')}">
 <section class="ae-portal" aria-label="${t.keeper}"><div class="ae-portal-circuit"></div><div class="ae-keeper-host"></div><div class="ae-portal-ring">${sigil()}</div><div class="ae-portal-label"><span class="ae-live-dot"></span>${hpPanel?ui('S4Worlds'):t.keeper}<i></i><small>${ui('SoloPlayLink')}</small></div>${enemy?`<div class="ae-enemy ae-frame"><div>${icon('skull')}<span><strong>${esc(enemy.name)}</strong><small>${t.phase} ${enemy.phase} · ${esc(word(enemy.zone))}${enemy.bloodied?(ui('SoloPlayBloodiedSuffix')):''}</small></span><b>${enemy.hp==null?healthTag(enemy):`${enemy.hp}<small> / ${enemy.maxHp}</small>`}</b></div>${enemy.hp==null?'':meter('',enemy.hp,enemy.maxHp,'ae-red')}${enemy.minion?.hp>0||enemy.minion?.alive?`<small>${esc(enemy.minion.name)} · ${enemy.minion.hp==null?healthTag(enemy.minion):`${enemy.minion.hp} / ${enemy.minion.maxHp}`}</small>`:''}${enemy.intent?`<p>${esc(enemy.intent)}</p>`:''}</div>`:''}${view.npc&&!combat?`<div class="ae-npc ae-frame">${icon('hero')}<span><small>${t.npc}</small><strong>${esc(view.npc.name)}</strong><em>${esc(view.npc.attitude)}</em></span><div class="ae-attitude"><i style="width:${Math.max(0,Math.min(100,(view.reputation+100)/2))}%"></i></div></div>`:''}</section>
 <section class="ae-table" aria-label="${ui('SoloPlayAvailableActions')}">${hpPanel}${inBattle?'':(combat?economy+initiative:'')}<div class="ae-objective"><span class="ae-diamond"></span><span><small>${t.objective}</small><strong>${esc(view.objective)}</strong></span></div>
 <div class="ae-dialogue ae-frame"><span class="ae-dialogue-mark">${icon('rune')}</span><p>${esc(view.gm)}</p><span class="ae-dialogue-rule"></span></div>
 ${view.phase==='death'?`<div class="ae-death ae-frame"><h2>${t.death}</h2><div><span>${t.success} ${pips(view.death?.success??0)}</span><span>${t.failure} ${pips(view.death?.failure??0,3,'ae-red-pips')}</span></div></div>`:''}
 ${ending?`<div class="ae-epilogue ae-frame"><div class="ae-award">${icon('star')}</div><small>${t.fate}</small><h1>${esc(view.outcome??t.epilogue)}</h1><div class="ae-ending-stats"><span>${icon('hero')}${t.level} ${h.level}</span><span>${icon('map')}${view.nodes.filter(n=>n.visited).length}</span><span>${icon('coin')}${h.gold}</span></div><ol>${view.chronicle.map(c=>`<li>${esc(c)}</li>`).join('')}</ol><button disabled data-export class="ae-action ae-gold">${icon('scroll')}<strong>${t.export}</strong>${icon('arrow')}</button><button disabled data-new-world class="ae-action ae-new-world">${icon('spark')}<strong>${t.newWorld}</strong>${icon('arrow')}</button></div>`:`
 ${!declaring&&(pendingDisplay||view.lastRoll)?`<div class="ae-dice-tray"><div class="ae-dice-caption"><small>${esc(testLabel)}</small><h2>${esc(pendingDisplay?.label??view.lastRoll?.label)}</h2><span>${pendingDisplay?`${pendingDisplay.dc==null?ui('S4Hidden'):esc(targetLabel)+' '+pendingDisplay.dc}${pendingDisplay.bonus==null?'':' · '+(pendingDisplay.bonus>=0?'+':'')+pendingDisplay.bonus}`:esc(verdict)}</span></div><div class="ae-dice-mount"><div class="ae-throw-seal" aria-hidden="true">${sigil()}</div><div class="ae-die-fallback">${esc(pendingDisplay?'d20':view.lastRoll.face)}</div></div>${view.lastRoll&&!pendingDisplay?`<p class="ae-roll-math">${rollMath}</p>`:''}${pendingDisplay?`<button disabled class="ae-roll-button" data-roll data-action="roll">${icon('rune')}${t.roll}${icon('rune')}</button>${revealAction?`<div class="ae-reveal-option">${actionHtml(revealAction)}<p>${ui('SoloPlayRevealRollExplanation')}</p></div>`:''}`:''}${rollActions.length?`<section class="ae-roll-decision" aria-label="${ui('SoloPlayAfterRollDecision')}"><p>${rollActions.some(a=>a.id.startsWith('inspiration-reroll'))?ui('SoloPlayAcceptOrReroll'):ui('SoloPlayAcceptNewRoll')}</p><div class="ae-actions">${rollActions.map(actionHtml).join('')}</div></section>`:''}</div>`:''}
 ${lootItem?`<div class="ae-loot-display ae-frame"><div class="ae-loot-sigil">${sigil()}${icon(lootItem.id.includes('ring')?'ring':'rune')}</div><h2>${esc(lootItem.name)}</h2><p>${esc(lootItem.detail)}</p></div>`:''}
 ${camp?`<div class="ae-camp-banner">${icon('camp')}<span><small>${t.level}</small><strong>${h.level}</strong></span><div>${esc(display?.longRestName??t.camp)}</div>${icon('star')}</div>`:''}
 ${inBattle&&!declaring&&!pendingDisplay?economy:''}<div class="ae-actions ${view.phase==='loot'?'ae-loot-actions':''}">${worldActionsHtml('scene')}</div>`}
 </section>
 <aside class="ae-side"><h2>${icon('scroll')}${hpPanel?ui('S4Journal'):t.journal}</h2>${view.chapter?`<p class="ae-chapter">${esc(view.chapter)}</p>`:''}${globalClockHtml(view.clock)}${frontHtml(view.fronts??[])}<div class="ae-side-objective"><small>${t.objective}</small><p>${esc(view.objective)}</p></div>${view.clues.map(c=>`<p class="ae-clue">${icon('eye')}<span>${esc(c)}</span></p>`).join('')}<div class="ae-side-rule"></div><small>${t.completed}</small><ol>${view.chronicle.slice(-5).map(c=>`<li>${esc(c)}</li>`).join('')}</ol><div class="ae-world-mark">${sigil()}</div></aside>
 </main>
 <div class="ae-scroll-guide"><button disabled type="button" class="ae-scroll-more" data-scroll-more hidden>${icon('arrow')}<span></span></button></div>
 <footer class="ae-console"><div class="ae-vitals"><div class="ae-hero-name">${icon('shield')}<span><strong>${esc(view.heroName)}</strong><small>${t.level} ${h.level} · ${t.armor} ${h.ac}</small></span></div>${meter(h.tempHP?ui('SoloPlayHealthWithTemporaryHp',{Count:h.tempHP}):t.health,h.hp,h.maxHp,'ae-hp')}${meter(h.resourceName,h.resource,h.maxResource,'ae-resource')}<div class="ae-conditions">${h.inspiration?`<span class="ae-inspired">${icon('star')}${t.inspiration}</span>`:''}${h.exhaustion?`<span class="ae-exhaustion">${ui('SoloPlayExhaustionCount',{Count:h.exhaustion})}</span>`:''}${h.bloodied?`<span class="ae-bloodied">${ui('SoloPlayBloodied')}</span>`:''}${h.conditions.map(c=>`<span>${esc(word(c))}</span>`).join('')}</div></div>
 <nav class="ae-dock" aria-label="${t.hero}"><button disabled class="ae-dock-tab" data-tab="hero">${icon('hero')}<span>${t.hero}${record?.pendingSubclass?.length||record?.pendingFeats?.length||heroActions.some(a=>/^pilot:(?:hp|proficiency|expertise|origin-skill|origin-feat|origin-tool):/.test(a.id))?' ◆':''}</span></button><button disabled class="ae-dock-tab" data-tab="skills">${icon('skills')}<span>${t.skills}</span></button><div class="ae-voice-wrap"><button disabled class="ae-voice" data-mic aria-label="${t.voice}" data-voice="idle"><span></span>${icon('mic')}</button><small class="ae-voice-label">${t.listening}</small></div><button disabled class="ae-dock-tab" data-tab="bag">${icon('bag')}<span>${t.bag}</span></button><button disabled class="ae-dock-tab" data-tab="map">${icon('map')}<span>${t.map}</span></button></nav>
 <form class="ae-say"><input name="intent" maxlength="1000" aria-label="${t.text}" placeholder="${t.text}" autocomplete="off"><button disabled type="submit" aria-label="${t.send}">${icon('arrow')}</button></form></footer><div class="ae-sheet-slot"></div></div>`;
 const q=s=>root.querySelector(s),scope=q('.ae-play');
 const send=(id,text)=>{api.sound?.('tap');api.send(id,text);};
 const bindActions=el=>el.querySelectorAll('[data-action]').forEach(b=>{
  if(!b.closest('[data-spell-declaration]'))b.addEventListener('click',()=>send(b.dataset.action),{signal:controller.signal});
 });
 const enable=el=>el.querySelectorAll('button[disabled]:not([data-declaration-confirm])').forEach(b=>b.disabled=false);
 function bindDeclaration(el){
  el.querySelectorAll('[data-spell-declaration]').forEach(panel=>{
   panel.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!button||button.disabled)return;
    const {action,declarationSlot,declarationOption}=button.dataset;
    if(action){
     if(action==='class:aim:cancel'||action===proposal.selected?.id){
      root.querySelectorAll('[data-spell-declaration] button').forEach(b=>b.disabled=true);
      send(action);
     }
     return;
    }
    const chosen=declarationOption?proposal.choices.find(a=>a.id===declarationOption):proposal.selected;
    if(!declarationSlot&&!chosen)return;
    proposal=declarationChoices(view.actions,declarationSlot??proposal.payment,chosen?effectOf(chosen):undefined);
    const pick=proposal.selected;
    if(pick&&!fireballRisk(pick.aim).danger&&!pick.aim.fires&&(declarationSlot||proposal.slots.length===1)){
     root.querySelectorAll('[data-spell-declaration] button').forEach(b=>b.disabled=true);
     send(pick.id);
     return;
    }
    api.sound?.('tap');
    root.querySelectorAll('[data-spell-declaration]').forEach(p=>{p.innerHTML=declarationHtml()});
    const selector=declarationSlot?'[data-declaration-slot][aria-pressed="true"]':'[data-declaration-option][aria-pressed="true"]';
    panel.querySelector(selector)?.focus({preventScroll:true});
    panel.querySelector('[data-declaration-impact] p')?.scrollIntoView({block:'center'});
    updateScrollCue();
   },{signal:controller.signal});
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
 if(tab==='map')content=`${inBattle?locationBar:''}<div class="ae-map-graph"><div class="ae-map-orbit"></div>${view.nodes.map((n,i)=>`<div data-node="${esc(n.id)}" class="ae-map-node ${n.current?'is-current':''} ${n.visited?'is-visited':''}" style="--i:${i}"><span class="ae-node-symbol">${icon(n.current?'eye':n.visited?'rune':'shield')}</span><strong>${esc(n.name)}</strong><small>${n.current?t.current:n.visited?t.known:t.unknown}</small>${n.actionId&&!n.current?`<button disabled data-action="${esc(n.actionId)}">${t.go}${icon('arrow')}</button>`:''}</div>`).join('')}</div><div class="ae-map-legend"><i></i>${t.current} <i></i>${t.discovered}</div><details class="ae-map-journal"><summary>${icon('scroll')}${t.journal}${icon('arrow')}</summary>${view.chapter?`<h3>${esc(view.chapter)}</h3>`:''}${globalClockHtml(view.clock)}${frontHtml(view.fronts??[])}${view.clues.map(c=>`<p class="ae-clue">${icon('eye')}<span>${esc(c)}</span></p>`).join('')}<ol>${view.chronicle.map(c=>`<li>${esc(c)}</li>`).join('')}</ol></details>`;
 q('.ae-sheet-slot').innerHTML=`<div class="ae-sheet-backdrop" data-dismiss></div><section class="ae-sheet ae-frame" role="dialog" aria-modal="true" aria-labelledby="ae-sheet-title" tabindex="-1"><div class="ae-sheet-handle"></div><header><h2 id="ae-sheet-title">${icon(tab)}${t[tab]}</h2><button disabled class="ae-icon-button" data-close aria-label="${t.close}">${icon('close')}</button></header><div class="ae-sheet-body">${content}</div></section>`;
 sheet=q('.ae-sheet');scope.classList.add('ae-sheet-open');q('[data-dismiss]').addEventListener('click',closeSheet,{signal:controller.signal});q('[data-close]').addEventListener('click',closeSheet,{signal:controller.signal});bindActions(sheet);bindDeclaration(sheet);enable(sheet);sheet.focus();if(tab==='map')wireGraph();api.sound?.('open');
 }
 function wireGraph(){const graph=q('.ae-map-graph');const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.classList.add('ae-map-edges');svg.setAttribute('aria-hidden','true');graph.prepend(svg);const draw=()=>{const bounds=graph.getBoundingClientRect();svg.setAttribute('viewBox',`0 0 ${bounds.width} ${bounds.height}`);const nodes=[...graph.querySelectorAll('[data-node]')];const positions=new Map(nodes.map(el=>{const b=el.querySelector('.ae-node-symbol').getBoundingClientRect();return[el.dataset.node,{x:b.left+b.width/2-bounds.left,y:b.top+b.height/2-bounds.top}]}));const edges=new Set();svg.replaceChildren();for(const n of view.nodes)for(const id of n.links){const key=[n.id,id].sort().join('|');if(edges.has(key))continue;edges.add(key);const a=positions.get(n.id),b=positions.get(id);if(!a||!b)continue;const line=document.createElementNS('http://www.w3.org/2000/svg','line');line.setAttribute('x1',a.x);line.setAttribute('y1',a.y);line.setAttribute('x2',b.x);line.setAttribute('y2',b.y);svg.append(line);}};draw();const observer=new ResizeObserver(draw);observer.observe(graph);cleanups.push(()=>observer.disconnect());}
 const scrollButton=q('[data-scroll-more]'),stage=q('.ae-stage'),table=q('.ae-table');
 let scrollTarget=table;
 const updateScrollCue=()=>{
  // In compact S4 layouts the stage owns scrolling even in a landscape grid.
  // Resetting it on scroll moved the HP buttons out from under the pointer.
  const mobile=hpPanel ? getComputedStyle(stage).overflowY==='auto' :
   matchMedia('(max-width:700px)').matches&&getComputedStyle(stage).display!=='grid';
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
 if(pendingDisplay||rollActions.length||previousRollDecision){
  const tray=q('.ae-dice-tray');
  if(tray){
   // Show the actual throw. On a short screen the dialogue remains one swipe up.
   const top=tray.getBoundingClientRect().top-scrollTarget.getBoundingClientRect().top;
   if(top+tray.offsetHeight>scrollTarget.clientHeight)scrollTarget.scrollTop+=top-4;
   updateScrollCue();
  }
 }
 for(const button of root.querySelectorAll('[data-s4-choice]'))button.addEventListener('click',()=>{
  if(button.disabled)return
  for(const option of root.querySelectorAll('[data-s4-choice]'))option.disabled=true
  send(button.dataset.s4Choice)
 },{signal:controller.signal})
 bindActions(root);bindDeclaration(root);q('[data-home]').addEventListener('click',()=>api.home(),{signal:controller.signal});q('[data-settings]').addEventListener('click',()=>api.settings(),{signal:controller.signal});root.querySelectorAll('[data-tab]').forEach(b=>{b.setAttribute('aria-expanded','false');b.addEventListener('click',()=>openSheet(b.dataset.tab),{signal:controller.signal});});
 q('.ae-say').addEventListener('submit',e=>{e.preventDefault();const input=q('.ae-say input');if(input.value.trim()){send('say',input.value.trim());input.value='';}},{signal:controller.signal});
 q('[data-new-world]')?.addEventListener('click',()=>api.home(),{signal:controller.signal});
 q('[data-export]')?.addEventListener('click',()=>{const text=`AETHERION — ${view.heroName}\n${view.outcome??''}\n\n${view.chronicle.join('\n\n')}`;const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='aetherion-chronicle.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);},{signal:controller.signal});
 scope.addEventListener('keydown',e=>{if(e.key==='Escape'){closeSheet();}if(sheet&&e.key==='Tab'){const focusable=[...sheet.querySelectorAll('button:not([disabled]),input:not([disabled]),select:not([disabled]),a[href]')];if(!focusable.length)return;const first=focusable[0],last=focusable.at(-1);if(e.shiftKey&&(document.activeElement===first||document.activeElement===sheet)){e.preventDefault();last.focus();}else if(!e.shiftKey&&(document.activeElement===last||document.activeElement===sheet)){e.preventDefault();first.focus();}}},{signal:controller.signal});
 {owned(api.keeper(q('.ae-keeper-host'),['camp','epilogue'].includes(view.phase)?'gold':combat?'danger':view.setting));owned(api.mic(q('[data-mic]')));}
 if(q('.ae-dice-mount'))owned(api.dice(q('.ae-dice-mount'),pendingDisplay?null:resultDice,()=>pendingDisplay&&send('roll'),{purpose:pendingDisplay?.purpose}));
 enable(root);return()=>{controller.abort();for(const dispose of cleanups)dispose();};
}
