import type {Session} from './session.ts';
import type {Game,RNG} from './game.ts';
import {randomInt} from 'node:crypto';
import {castArtifactScroll} from './artifacts.ts';
import {modifier} from '../packages/rules-engine/index.ts';
import {elapseWorldMinutes} from './game.ts';
import type {Action} from './contract.ts';
import type {ClassId} from './classes.ts';
import type {Condition} from '../packages/rules-engine/index.ts';
import {conditionEffects} from '../packages/rules-engine/index.ts';
import {characterEquipment} from './character-equipment.ts';
import {spellComponentsInHand,type PartySpell} from './party-spells.ts';
import {loseClassConcentration} from './class-actions.ts';
export const CAMPAIGN_RITUALS={
 'detect-magic':{ru:'Обнаружение магии',en:'Detect Magic',minutes:0.1,duration:10,components:['V','S'],classes:['bard','cleric','druid','paladin','ranger','sorcerer','warlock','wizard']},
 identify:{ru:'Опознание',en:'Identify',minutes:1,duration:0,components:['V','S','M'],classes:['bard','wizard']},
 'comprehend-languages':{ru:'Понимание языков',en:'Comprehend Languages',minutes:0.1,duration:60,components:['V','S','M'],classes:['bard','sorcerer','warlock','wizard']},
} as const;
export type RitualId=keyof typeof CAMPAIGN_RITUALS;
export type CampaignRitualState={wizardBook?:string[];startingBookChoices?:number;pearl?:{valueGp:number;owned:boolean};casting?:{spellId:RitualId;classId:ClassId;target?:string;startedAt:number;requiredMinutes:number;scrollItemId?:string};effects?:{spellId:RitualId;expiresAt:number}[];identified?:Record<string,{properties:unknown;requiresAttunement:boolean;charges:number|null}>;observations?:{id:string;distanceFt:number;visible:boolean;blocked:boolean;magical:boolean;school?:string}[];texts?:{id:string;literal:string;touching:boolean;secret:boolean;pages:number}[];readings?:Record<string,string>;presence?:boolean|null;surveyComplete?:boolean;findings?:{id:string;school:string|null}[]};
const text=(g:Game,ru:string,en:string)=>g.config.locale==='ru-RU'?ru:en;
const safe=(g:Session)=>!!g.pilot&&g.phase==='explore'&&!g.enemy&&!g.pending&&g.hero.hp>0&&!g.flags.some(f=>['antimagic','emp_antimagic','silence'].includes(f))&&!g.pilot.sheet.active.rage&&conditionEffects([...g.hero.conditions,...g.pilot.sheet.conditions] as Condition[],g.hero.exhaustion).canAct;
export function campaignRitualConcentration(g:Game):boolean{const s=(g as Session).campaignRituals;return Boolean(s?.casting||s?.effects?.some(e=>e.spellId==='detect-magic'&&e.expiresAt>g.minutes));}
export function clearCampaignRitualConcentration(g:Game):void{const s=(g as Session).campaignRituals;if(s){s.casting=undefined;s.effects=s.effects?.filter(e=>e.spellId!=='detect-magic');}}
function components(g:Session,id:RitualId,classId:ClassId){
 const definition=CAMPAIGN_RITUALS[id];
 if(id==='identify'){
  if(!g.campaignRituals?.pearl?.owned||g.campaignRituals.pearl.valueGp<100)return false;
  const eq=characterEquipment(g.pilot!.sheet);return 2-Number(eq.shield)-Number(eq.weapon!==null)-Number(eq.material?.access==='held'&&eq.material.form!=='quarterstaff')>0;
 }
 return spellComponentsInHand(g,{id,components:[...definition.components]} as PartySpell,classId);
}
function knows(g:Session,id:RitualId,classId:ClassId){
 const list=CAMPAIGN_RITUALS[id].classes as readonly string[];
 return list.includes(classId)&&!!g.pilot!.sheet.spellcasting.find(c=>c.classId===classId&&c.maxSpellLevel>=1)&&((g.classCombat?.loadout[classId]??[]).includes(id)||(g as Session&{partySpellLoadout?:Partial<Record<ClassId,string[]>>}).partySpellLoadout?.[classId]?.includes(id)||classId==='wizard'&&g.campaignRituals?.wizardBook?.includes(id));
}
export function campaignRitualActions(g:Session):Action[]{
 const s=g.campaignRituals;
 if(!safe(g))return s?.casting?[{id:'ritual:cancel',label:text(g,'Прервать ритуал','Interrupt ritual')}]:[];
 if(s?.casting)return [{id:'ritual:complete',label:text(g,'Завершить сотворение заклинания','Finish casting the spell'),detail:text(g,'Продолжать концентрацию всё время сотворения','Maintain Concentration throughout casting')},{id:'ritual:cancel',label:text(g,'Прервать ритуал','Interrupt ritual')}];
 const a:Action[]=[];
 if(g.pilot!.sheet.equipment?.material?.access==='held')a.push({id:'ritual:stow-focus',label:text(g,'Убрать фокус, освободить руку','Stow focus, free a hand')});
 if(s?.startingBookChoices&&g.pilot!.sheet.classes.some(c=>c.classId==='wizard'))for(const [id,d] of Object.entries(CAMPAIGN_RITUALS))if(!s.wizardBook?.includes(id))a.push({id:'ritual:book:'+id,label:text(g,'Вписать в начальную книгу: '+d.ru,'Starting spellbook choice: '+d.en),kind:'skill'});
 for(const c of g.pilot!.sheet.spellcasting)for(const [id,d] of Object.entries(CAMPAIGN_RITUALS))if(knows(g,id as RitualId,c.classId)&&components(g,id as RitualId,c.classId)){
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
export function campaignRitualAct(source:Session,id:string,rng:RNG=(lo,hi)=>randomInt(lo,hi+1)):Session|undefined{
 if(!id.startsWith('ritual:'))return;
 if(!campaignRitualActions(source).some(a=>a.id===id))throw new Error('Ritual unavailable: preparation, components, concentration or scene');
 const g=structuredClone(source);g.version++;g.lastRoll=undefined;const s=g.campaignRituals??={};
 if(id==='ritual:stow-focus'){g.pilot!.sheet.equipment!.material!.access='carried';return g;}
 if(id.startsWith('ritual:book:')){(s.wizardBook??=[]).push(id.slice(12));s.startingBookChoices!--;return g;}
 if(id==='ritual:cancel'){s.casting=undefined;return g;}
 if(id==='ritual:complete'){
  const cast=s.casting!;if(!cast.scrollItemId&&(!components(g,cast.spellId,cast.classId)||!knows(g,cast.spellId,cast.classId)))throw new Error('Ritual requirements changed');
  elapseWorldMinutes(g,cast.requiredMinutes);s.casting=undefined;
  if(g.phase!=='explore'||g.hero.hp<=0||g.enemy)throw new Error('Ritual interrupted by the world');
  if(cast.scrollItemId){const c=g.pilot!.sheet.spellcasting.find(c=>c.classId===cast.classId)!;const result=castArtifactScroll(g.pilot!.gear,cast.scrollItemId,{maxSpellLevel:c.maxSpellLevel,spellAbilityModifier:modifier(g.pilot!.sheet.abilities[c.ability])},rng);g.pilot!.gear=result.state;if(!result.success){g.gm=text(g,'Свиток потрачен без эффекта.','The scroll is spent without effect.');return g;}}
  applyCampaignUtilitySpell(g,cast.spellId,cast.target);g.gm=text(g,'Ритуал завершён без траты ячейки.','The ritual is complete without expending a spell slot.');g.chronicle.push(g.gm);return g;
 }
 if(id==='ritual:auras'){
  s.findings=[...(s.observations??[]),...g.pilot!.gear.items.filter(i=>!i.destroyed&&!i.consumed).map(i=>({id:i.id,distanceFt:0,visible:true,blocked:false,magical:true,school:undefined}))].filter(o=>o.magical&&o.distanceFt<=30&&o.distanceFt>=0&&!o.blocked&&o.visible).map(o=>({id:o.id,school:o.school??null}));elapseWorldMinutes(g,0.1);g.gm=text(g,'Видимые магические ауры: ','Visible magical auras: ')+s.findings.map(o=>o.id+(o.school?' ('+o.school+')':'')).join(', ');return g;
 }
 if(id.startsWith('ritual:read:')){const page=s.texts!.find(p=>p.id===id.slice(12))!;const effect=s.effects!.find(e=>e.spellId==='comprehend-languages'&&e.expiresAt>g.minutes)!;if(g.minutes+page.pages>effect.expiresAt)throw new Error('Reading exceeds spell duration');elapseWorldMinutes(g,page.pages);(s.readings??={})[page.id]=page.literal;g.gm=page.literal;return g;}
 const [, ,classId,spellId,...target]=id.split(':');
 clearCampaignRitualConcentration(g);loseClassConcentration(g);g.role.concentration=null;g.role.concentrationRounds=0;g.buffs.summon=0;
 s.casting={spellId:spellId as RitualId,classId:classId as ClassId,target:target.length?target.join(':'):undefined,startedAt:g.minutes,requiredMinutes:10+CAMPAIGN_RITUALS[spellId as RitualId].minutes};
 g.gm=text(g,'Начинается ритуал. Поддерживайте концентрацию до завершения.','The ritual begins. Maintain Concentration until completion.');return g;
}
