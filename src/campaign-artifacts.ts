import {interruptCampaignLongRest,noteRestExertion} from './campaign-rest.ts';
import {spendHeroCopper,goldToCopper,heroGold} from './economy-purse.ts';
import type {Session} from './session.ts';
import type {Action} from './contract.ts';
import type {RNG} from './game.ts';
import {elapseWorldMinutes} from './game.ts';
import {castArtifactScroll,craftArtifact,resolveSentientConflict,CRAFTING_COSTS,type Artifact} from './artifacts.ts';
import {CAMPAIGN_RITUALS,applyCampaignUtilitySpell,type RitualId,clearCampaignRitualConcentration} from './campaign-rituals.ts';
import {loseClassConcentration} from './class-actions.ts';
import type {Condition} from '../packages/rules-engine/index.ts';
import {conditionEffects,modifier} from '../packages/rules-engine/index.ts';
export type CampaignArtifactState={recipes?:{item:Artifact;tool:string;toolOwned:boolean;materialsOwned:boolean;spellIds:string[]}[];downtimeDays?:number;conflict?:{itemId:string;demand:string;refusal:'suppress-properties';suppressedUntil:number};suppressed?:Record<string,number>;lastConflict?:{itemId:string;success:boolean;dc:number|null;face:number|null;total:number|null}};
const safe=(g:Session)=>Boolean(g.pilot&&g.phase==='explore'&&!g.enemy&&!g.pending&&!g.campaignRituals?.casting&&g.hero.hp>0&&conditionEffects(g.hero.conditions as Condition[],g.hero.exhaustion).canAct);
const t=(g:Session,ru:string,en:string)=>g.config.locale==='ru-RU'?ru:en;
export function campaignArtifactActions(g:Session):Action[]{
 if(!safe(g))return [];
 const a:Action[]=[],s=g.campaignArtifacts;
 if(s?.conflict)return [{id:'campaign-item:conflict:accept',label:t(g,'Принять требование предмета','Accept the item’s demand'),detail:s.conflict.demand},{id:'campaign-item:conflict:resist',label:t(g,'Противостоять воле предмета','Resist the item’s will'),detail:s.conflict.demand}];
 if(!g.flags.some(f=>['antimagic','emp_antimagic','silence'].includes(f))&&!g.pilot!.sheet.active.rage)for(const item of g.pilot!.gear.items){
  const spell=item.scroll&&CAMPAIGN_RITUALS[item.scroll.spellId as RitualId];if(!spell||(s?.suppressed?.[item.id]??0)>g.minutes||item.consumed||item.destroyed||item.scroll!.spellLevel!==1)continue;
  for(const c of g.pilot!.sheet.spellcasting)if((spell.classes as readonly string[]).includes(c.classId)){
   if(item.scroll!.spellId==='identify')for(const target of g.pilot!.gear.items.filter(i=>i.id!==item.id&&!i.destroyed&&!i.consumed))a.push({id:`campaign-item:scroll:${item.id}:${c.classId}:${target.id}`,label:t(g,'Прочитать свиток: ','Read scroll: ')+item.name+' · '+target.name});
   else a.push({id:`campaign-item:scroll:${item.id}:${c.classId}`,label:t(g,'Прочитать свиток: ','Read scroll: ')+item.name});
  }
 }
 for(const recipe of s?.recipes??[]){
  const cost=CRAFTING_COSTS[recipe.item.rarity as keyof typeof CRAFTING_COSTS];
  const prepared=Object.values(g.classCombat?.loadout??{}).flat();
  if(cost&&recipe.toolOwned&&recipe.materialsOwned&&g.pilot!.sheet.toolProficiencies.includes(recipe.tool)&&g.pilot!.sheet.skillProficiencies.includes('arcana')&&recipe.spellIds.every(id=>prepared.includes(id))&&heroGold(g.hero)>=cost.gold&&(s?.downtimeDays??0)>=cost.days&&!g.pilot!.gear.items.some(i=>i.id===recipe.item.id))a.push({id:'campaign-item:craft:'+recipe.item.id,label:t(g,'Изготовить: ','Craft: ')+recipe.item.name,detail:`${cost.gold} GP · ${cost.days} days`});
 }
 return a;
}
export function campaignArtifactAct(source:Session,id:string,rng:RNG):Session|undefined{
 if(!id.startsWith('campaign-item:'))return;
 if(!campaignArtifactActions(source).some(a=>a.id===id))throw new Error('Campaign item action unavailable');
 const g=structuredClone(source);g.version++;g.lastRoll=undefined;const s=g.campaignArtifacts??={};
 if(id.startsWith('campaign-item:craft:')){
  const recipe=s.recipes!.find(r=>r.item.id===id.slice(20))!,cost=CRAFTING_COSTS[recipe.item.rarity as keyof typeof CRAFTING_COSTS];
  const result=craftArtifact(g.pilot!.gear,recipe.item,{gold:heroGold(g.hero),days:s.downtimeDays!,toolProficient:true});
  noteRestExertion(g,cost.days*1440);g.pilot!.gear=result.state;spendHeroCopper(g.hero,goldToCopper(cost.gold));s.downtimeDays=result.days;recipe.materialsOwned=false;elapseWorldMinutes(g,cost.days*1440);g.gm=t(g,'Изготовление завершено.','Crafting complete.');return g;
 }
 if(s.conflict){
  const conflict=s.conflict,item=g.pilot!.gear.items.find(i=>i.id===conflict.itemId&&!i.consumed&&!i.destroyed);if(!item?.sentience)throw new Error('Missing sentient conflict item');
  if(id.endsWith(':resist')){
   const sheet=g.pilot!.sheet,bonus=modifier(sheet.abilities.cha)+(sheet.savingThrows.includes('cha')?sheet.proficiencyBonus:0)-2*g.hero.exhaustion+Object.values(g.modifiers).reduce((n,m)=>n+(m.saveBonus??0),0);
   const result=resolveSentientConflict(item,bonus,true,rng);s.lastConflict={itemId:item.id,success:result.success,dc:result.dc,face:result.roll,total:result.total};
   if(!result.success)(s.suppressed??={})[item.id]=conflict.suppressedUntil;
   g.lastRoll={label:item.name,dc:result.dc!,bonus,face:result.roll!,rawFaces:[result.roll!],total:result.total!,success:result.success,test:'save',saveSucceeded:result.success};
  }
  s.conflict=undefined;return g;
 }
 const entry=campaignArtifactActions(source).find(a=>a.id===id)!;
 const item=g.pilot!.gear.items.find(i=>id.startsWith(`campaign-item:scroll:${i.id}:`))!;
 const tail=id.slice(`campaign-item:scroll:${item.id}:`.length),[classId,...targetParts]=tail.split(':'),c=g.pilot!.sheet.spellcasting.find(c=>c.classId===classId)!;
 const spellId=item.scroll!.spellId as RitualId,minutes=CAMPAIGN_RITUALS[spellId].minutes;
 interruptCampaignLongRest(g,'leveled-spell');
 if(minutes>=1){clearCampaignRitualConcentration(g);loseClassConcentration(g);g.role.concentration=null;g.role.concentrationRounds=0;(g.campaignRituals??={}).casting={spellId,classId:c.classId,target:targetParts.length?targetParts.join(':'):undefined,startedAt:g.minutes,requiredMinutes:minutes,scrollItemId:item.id};g.gm=t(g,'Начинается чтение свитка. Поддерживайте концентрацию.','You begin reading the scroll. Maintain Concentration.');return g;}
 const result=castArtifactScroll(g.pilot!.gear,item.id,{maxSpellLevel:c.maxSpellLevel,spellAbilityModifier:modifier(g.pilot!.sheet.abilities[c.ability])},rng);
 if(minutes>=1||spellId==='detect-magic'){clearCampaignRitualConcentration(g);loseClassConcentration(g);g.role.concentration=null;g.role.concentrationRounds=0;}
 elapseWorldMinutes(g,minutes);g.pilot!.gear=result.state;
 if(result.success)applyCampaignUtilitySpell(g,spellId,targetParts.length?targetParts.join(':'):undefined);
 if(result.roll!==null)g.lastRoll={label:entry.label,dc:result.dc!,bonus:modifier(g.pilot!.sheet.abilities[c.ability]),face:result.roll,rawFaces:[result.roll],total:result.total!,success:result.success};
 g.gm=t(g,result.success?'Заклинание свитка сработало.':'Свиток потрачен без эффекта.',result.success?'The scroll spell takes effect.':'The scroll is spent without effect.');return g;
}
