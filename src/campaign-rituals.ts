import {interruptCampaignLongRest} from './campaign-rest.ts'
import type {Session} from './session.ts';
import type {Game,RNG} from './game.ts';
import {randomInt} from 'node:crypto';
import {castArtifactScroll} from './artifacts.ts';
import {modifier} from '../packages/rules-engine/index.ts';
import {advance} from './game.ts';
import type {Action} from './contract.ts';
import type {ClassId} from './classes.ts';
import type {Condition} from '../packages/rules-engine/index.ts';
import {conditionEffects} from '../packages/rules-engine/index.ts';
import {characterEquipment,CHARACTER_ARMOR} from './character-equipment.ts';
import {spellComponentsInHand,freeSpellHands,RITUAL_SPELLS,RITUAL_EXTRA_MINUTES,canCastAsRitual,selectedPartySpells,type PartyMagicSession,type RitualId} from './party-spells.ts';
import {loseClassConcentration} from './class-actions.ts';
import {campaignMarketCount} from './campaign-market.ts';
export const CAMPAIGN_RITUALS=RITUAL_SPELLS;
export type {RitualId} from './party-spells.ts';
export type CampaignRitualState={locationId?:string;wizardBook?:string[];startingBookChoices?:number;pearl?:{valueGp:number;owned:boolean};casting?:{spellId:RitualId;classId:ClassId;target?:string;startedAt:number;requiredMinutes:number;scrollItemId?:string};effects?:{spellId:RitualId;expiresAt:number}[];identified?:Record<string,{properties:unknown;requiresAttunement:boolean;charges:number|null}>;observations?:{id:string;distanceFt:number;visible:boolean;blocked:boolean;magical:boolean;school?:string}[];texts?:{id:string;literal:string;touching:boolean;secret:boolean;pages:number}[];readings?:Record<string,string>;presence?:boolean|null;surveyComplete?:boolean;findings?:{id:string;school:string|null}[]};
const text=(g:Game,ru:string,en:string)=>g.config.locale==='ru-RU'?ru:en;
const safe=(g:Session)=>!!g.pilot&&g.phase==='explore'&&!g.enemy&&!g.pending&&g.hero.hp>0&&!g.flags.some(f=>['antimagic','emp_antimagic','silence'].includes(f))&&!g.pilot.sheet.active.rage&&conditionEffects([...g.hero.conditions,...g.pilot.sheet.conditions] as Condition[],g.hero.exhaustion).canAct&&armorAllows(g);
function armorAllows(g:Session){const e=characterEquipment(g.pilot!.sheet),trained=g.pilot!.sheet.armorProficiencies;return (!e.armor||trained.includes(CHARACTER_ARMOR[e.armor].training))&&(!e.shield||trained.includes('shield'));}
export function campaignRitualConcentration(g:Game):boolean{const s=(g as Session).campaignRituals;return Boolean(s?.casting||s?.effects?.some(e=>e.spellId==='detect-magic'&&e.expiresAt>g.minutes));}
export function clearCampaignRitualConcentration(g:Game):void{const s=(g as Session).campaignRituals;if(s){s.casting=undefined;s.effects=s.effects?.filter(e=>e.spellId!=='detect-magic');}}
export type CampaignRitualHands={weaponStowed?:boolean;occupiedHands?:number};
function components(g:Session,id:RitualId,classId:ClassId,hands:CampaignRitualHands={}){
 const definition=CAMPAIGN_RITUALS[id];
 if(id==='identify'){
  if(campaignMarketCount(g,'pearl')<1&&(!g.campaignRituals?.pearl?.owned||g.campaignRituals.pearl.valueGp<100))return false;
  return freeSpellHands(g,hands.weaponStowed,hands.occupiedHands)>0;
 }
 return spellComponentsInHand(g,definition,['fighter','rogue'].includes(classId)?'wizard':classId,hands.weaponStowed,hands.occupiedHands);
}
function knows(g:Session,id:RitualId,classId:ClassId){
 const list=CAMPAIGN_RITUALS[id].classes as readonly string[];
 const casting=g.pilot!.sheet.spellcasting.find(c=>c.classId===classId&&c.maxSpellLevel>=1);
 const listClass=['fighter','rogue'].includes(classId)?'wizard':classId;
 if(!list.includes(listClass)||!casting||!canCastAsRitual(id,g.phase==='combat'))return false;
 const explicit=(g as PartyMagicSession).partySpellLoadout?.[classId];
 if(explicit)selectedPartySpells(g.pilot!.sheet,classId,casting.maxSpellLevel,explicit);
 return (explicit??g.classCombat?.loadout[classId]??[]).includes(id)||classId==='wizard'&&!!g.campaignRituals?.wizardBook?.includes(id)&&!g.hero.conditions.includes('Blinded')&&!g.pilot!.sheet.conditions.includes('Blinded');
}
export function campaignRitualCanContinue(g:Session,hands:CampaignRitualHands={}):boolean{
 const cast=g.campaignRituals?.casting;
 return !!cast&&safe(g)&&(!!cast.scrollItemId||components(g,cast.spellId,cast.classId,hands)&&knows(g,cast.spellId,cast.classId));
}
export function campaignRitualActions(g:Session,hands:CampaignRitualHands={}):Action[]{
 const s=g.campaignRituals;
 if(!safe(g))return s?.casting?[{id:'ritual:cancel',label:text(g,'Прервать ритуал','Interrupt ritual')}]:[];
 if(s?.casting)return [{id:'ritual:complete',label:text(g,'Завершить сотворение заклинания','Finish casting the spell'),detail:text(g,'Продолжать концентрацию всё время сотворения','Maintain Concentration throughout casting')},{id:'ritual:cancel',label:text(g,'Прервать ритуал','Interrupt ritual')}];
 const a:Action[]=[];
 if(g.pilot!.sheet.equipment?.offhand)a.push({id:'ritual:stow-offhand',label:text(g,'Убрать второе оружие, освободить руку','Stow offhand weapon, free a hand')});
 if(g.pilot!.sheet.equipment?.material?.access==='held')a.push({id:'ritual:stow-focus',label:text(g,'Убрать фокус, освободить руку','Stow focus, free a hand')});
 if(s?.startingBookChoices&&g.pilot!.sheet.classes.some(c=>c.classId==='wizard'))for(const [id,d] of Object.entries(CAMPAIGN_RITUALS))if(!s.wizardBook?.includes(id))a.push({id:'ritual:book:'+id,label:text(g,'Вписать в начальную книгу: '+d.ru,'Starting spellbook choice: '+d.en),kind:'skill'});
 for(const c of g.pilot!.sheet.spellcasting)for(const [id,d] of Object.entries(CAMPAIGN_RITUALS))if(knows(g,id as RitualId,c.classId)&&components(g,id as RitualId,c.classId,hands)){
  if(id==='identify'){for(const item of g.pilot!.gear.items.filter(i=>!i.destroyed&&!i.consumed))a.push({id:`ritual:cast:${c.classId}:${id}:${item.id}`,label:text(g,d.ru,d.en)+' · '+item.name,detail:text(g,'11 мин · без ячейки','11 min · no slot'),kind:'skill'});}
  else a.push({id:`ritual:cast:${c.classId}:${id}`,label:text(g,d.ru,d.en),detail:text(g,'10,1 мин · без ячейки','10.1 min · no slot'),kind:'skill'});
 }
 if(s?.effects?.some(e=>e.spellId==='detect-magic'&&e.expiresAt>g.minutes))a.push({id:'ritual:auras',label:text(g,'Изучить магические ауры','Examine magical auras')});
 if(s?.effects?.some(e=>e.spellId==='comprehend-languages'&&e.expiresAt>g.minutes))for(const page of s.texts??[])if(page.touching&&!page.secret&&Number.isSafeInteger(page.pages)&&page.pages>0)a.push({id:'ritual:read:'+page.id,label:text(g,'Прочитать: ','Read: ')+page.id});
 return a;
}
export function applyCampaignUtilitySpell(g:Session,id:RitualId,target?:string):void{
 const s=g.campaignRituals??={};
 if(id==='identify'){
  const item=g.pilot!.gear.items.find(i=>i.id===target&&!i.consumed&&!i.destroyed);if(!item)throw new Error('Identify requires a continuously touched owned target');
  const {curse,sentience,...properties}=item;(s.identified??={})[item.id]={properties,requiresAttunement:item.requiresAttunement,charges:item.charges??null};
 }else {
  (s.effects??=[]).push({spellId:id,expiresAt:g.minutes+CAMPAIGN_RITUALS[id].duration});
  if(id==='detect-magic')s.presence=(s.observations??[]).some(o=>o.magical&&o.distanceFt>=0&&o.distanceFt<=30&&!o.blocked)||g.pilot!.gear.items.some(i=>!i.destroyed&&!i.consumed)?true:s.surveyComplete?false:null;
 }
}
export function campaignRitualAct(source:Session,id:string,rng:RNG=(lo,hi)=>randomInt(lo,hi+1),hands:CampaignRitualHands={}):Session|undefined{
 if(!id.startsWith('ritual:'))return;
 if(!campaignRitualActions(source,hands).some(a=>a.id===id))throw new Error('Ritual unavailable: preparation, components, concentration or scene');
 const g=structuredClone(source);g.version++;g.lastRoll=undefined;const s=g.campaignRituals??={};
 if(id==='ritual:stow-offhand'){g.pilot!.sheet.equipment!.offhand=null;g.gm=text(g,'Второе оружие убрано. Рука свободна; оружие остаётся у вас.','Offhand weapon stowed. One hand is free; you still own the weapon.');return g;}
 if(id==='ritual:stow-focus'){g.pilot!.sheet.equipment!.material!.access='carried';g.gm=text(g,'Фокус убран, рука свободна для жестов.','Focus stowed; one hand is free for Somatic components.');return g;}
 if(id.startsWith('ritual:book:')){const key=id.slice(12) as RitualId;(s.wizardBook??=[]).push(key);s.startingBookChoices!--;g.gm=text(g,'Выбрано заклинание начальной книги: '+CAMPAIGN_RITUALS[key].ru+'.','Starting spellbook choice: '+CAMPAIGN_RITUALS[key].en+'.');return g;}
 if(id==='ritual:cancel'){s.casting=undefined;g.gm=text(g,'Сотворение прервано. Ячейка не потрачена.','Casting interrupted. No spell slot was expended.');return g;}
 if(id==='ritual:complete'){
  const cast=s.casting!;if(!cast.scrollItemId&&(!components(g,cast.spellId,cast.classId,hands)||!knows(g,cast.spellId,cast.classId)))throw new Error('Ritual requirements changed');
  advance(g,Math.max(0,cast.startedAt+cast.requiredMinutes-g.minutes),0,rng);
  if(!s.casting||!safe(g)){s.casting=undefined;g.gm=text(g,'Сотворение прервано. Заклинание не подействовало; ячейка сохранена.','Casting was interrupted. The spell has no effect; no slot was expended.');g.chronicle.push(g.gm);return g;}
  s.casting=undefined;
  if(cast.scrollItemId){const c=g.pilot!.sheet.spellcasting.find(c=>c.classId===cast.classId)!;const result=castArtifactScroll(g.pilot!.gear,cast.scrollItemId,{maxSpellLevel:c.maxSpellLevel,spellAbilityModifier:modifier(g.pilot!.sheet.abilities[c.ability])},rng);g.pilot!.gear=result.state;if(!result.success){g.gm=text(g,'Свиток потрачен без эффекта.','The scroll is spent without effect.');return g;}}
  applyCampaignUtilitySpell(g,cast.spellId,cast.target);g.gm=text(g,'Ритуал завершён без траты ячейки.','The ritual is complete without expending a spell slot.');g.chronicle.push(g.gm);return g;
 }
 if(id==='ritual:auras'){
  s.findings=[...(s.observations??[]),...g.pilot!.gear.items.filter(i=>!i.destroyed&&!i.consumed).map(i=>({id:i.id,distanceFt:0,visible:true,blocked:false,magical:true,school:undefined}))].filter(o=>o.magical&&o.distanceFt<=30&&o.distanceFt>=0&&!o.blocked&&o.visible).map(o=>({id:o.id,school:o.school??null}));advance(g,0.1,0,rng);g.gm=text(g,'Видимые магические ауры: ','Visible magical auras: ')+s.findings.map(o=>o.id+(o.school?' ('+o.school+')':'')).join(', ');return g;
 }
 if(id.startsWith('ritual:read:')){const page=s.texts!.find(p=>p.id===id.slice(12))!;const effect=s.effects!.find(e=>e.spellId==='comprehend-languages'&&e.expiresAt>g.minutes)!;if(g.minutes+page.pages>effect.expiresAt)throw new Error('Reading exceeds spell duration');advance(g,page.pages,0,rng);(s.readings??={})[page.id]=page.literal;g.gm=page.literal;return g;}
 const [, ,classId,spellId,...target]=id.split(':');
 interruptCampaignLongRest(g,'leveled-spell');
 clearCampaignRitualConcentration(g);loseClassConcentration(g);g.role.concentration=null;g.role.concentrationRounds=0;g.buffs.summon=0;
 s.casting={spellId:spellId as RitualId,classId:classId as ClassId,target:target.length?target.join(':'):undefined,startedAt:g.minutes,requiredMinutes:RITUAL_EXTRA_MINUTES+CAMPAIGN_RITUALS[spellId as RitualId].minutes};
 g.gm=text(g,'Начинается ритуал. Поддерживайте концентрацию до завершения.','The ritual begins. Maintain Concentration until completion.');return g;
}
