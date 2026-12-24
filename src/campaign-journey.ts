import {bastionActions,actBastion,settleCampaignBastion} from './campaign-bastion.ts';
import {readHeroPurse,purseCoinCount,spendHeroCopper,goldToCopper,heroGold} from './economy-purse.ts';
import {exhaustion2024,gainExhaustion2024,travelPace2024,consumeSupplies2024,encumbrance2024,lifestyleExpense2024,foundBastion2024,bastionTurn2024,type Lifestyle,type BastionState,type BastionFacility,type BastionOrderRequest} from '../packages/rules-engine/journey.ts';
import type {Game,RNG} from './game.ts';
import type {ClassCharacter} from './classes.ts';
import type {Action} from './contract.ts';
export type JourneyPace='Fast'|'Normal'|'Slow';
export type CampaignJourneyState={
 pace:JourneyPace;accountedMinute:number;
 routes?:Record<string,{miles:number;difficultTerrain?:boolean}>;
 carry?:{gearWeightLb:number;totalCoins:number};
 supplies?:{foodLb:number;waterGallons:number;size:'Tiny'|'Small'|'Medium'|'Large'|'Huge'|'Gargantuan';daysWithoutFood:number;hungerBlocksRecovery?:boolean;thirstBlocksRecovery?:boolean};
 downtime?:{lifestyles:Lifestyle[];aristocraticDailyCp?:number};
 lifestyle?:{kind:Lifestyle;paidUntilMinute:number};
 bastionOffer?:{enabled:true;id:string;facilities:BastionFacility[];homeNode?:string;present?:boolean;canSendOrders?:boolean;selectedCatalogIds?:string[];capabilities?:string[];turn?:{eventId:string;orders:BastionOrderRequest[]}};
 bastion?:BastionState|import('../packages/rules-engine/bastion.ts').StrictBastionState;
 lastTravel?:{pace:JourneyPace;from:string;to:string;minutes:number;distanceMiles:number|null};
 events?:{day:number;foodConsumedLb:number;waterConsumedGallons:number;exhaustionGained:number;foodSave?:{face:number;bonus:number;total:number}}[];
};
type JourneyGame=Game&{journey?:CampaignJourneyState;pilot?:{sheet:ClassCharacter}};
const local=(g:Game,ru:string,en:string)=>g.config.locale==='ru-RU'?ru:en;
const checked=(n:number,name:string)=>{if(!Number.isFinite(n)||n<0)throw new RangeError('Invalid '+name);return n;};
const ensure=(g:JourneyGame)=>g.journey??={pace:'Normal',accountedMinute:g.minutes};
export function journeyCheckAdvantage(g:JourneyGame,skill:string):-1|0|1{
 const pace=g.journey?.pace??'Normal',name=skill.replace(/_/g,'').toLowerCase();
 if(name==='stealth')return pace==='Slow'?0:-1;
 if(name==='perception'||name==='survival')return pace==='Fast'?-1:pace==='Slow'?1:0;
 return 0;
}
export function journeyEncumbrance(g:JourneyGame){return g.journey?.carry?encumbrance2024(g.hero.stats.str,g.journey.carry.gearWeightLb,purseCoinCount(readHeroPurse(g.hero))):null;}
export function assertJourneyPickup(g:JourneyGame,additionalWeightLb:number,additionalCoins=0){
 checked(additionalWeightLb,'additional weight');checked(additionalCoins,'additional coins');
 const carry=g.journey?.carry;if(!carry)throw new Error('Complete carried-weight manifest is required');
 const next=encumbrance2024(g.hero.stats.str,carry.gearWeightLb+additionalWeightLb,purseCoinCount(readHeroPurse(g.hero))+additionalCoins);
 if(!next.pickupAllowed)throw new Error('Carrying capacity exceeded');return next;
}
export function journeyTravelMinutes(g:JourneyGame,target:string,normalMinutes=30):number{
 const pace=g.journey?.pace??'Normal',spec=travelPace2024(pace),route=g.journey?.routes?.[g.node+':'+target];
 if(journeyEncumbrance(g)?.encumbered)throw new Error('Carrying capacity exceeded; resolve the carried load before travel');
 const minutes=route?checked(route.miles,'route distance')/spec.mph*60*(route.difficultTerrain?2:1):checked(normalMinutes,'authored normal travel time')*travelPace2024('Normal').mph/spec.mph;
 return checked(minutes,'travel time');
}
export function journeyCanRecoverExhaustion(g:JourneyGame){return !g.journey?.supplies?.hungerBlocksRecovery&&!g.journey?.supplies?.thirstBlocksRecovery;}
/** End-of-day settlement is idempotent across rest, travel, reload and repeated calls.
 * Only explicit measured provisions are debited. Unknown stock is never zero. */
export function settleJourneyTime(g:JourneyGame,fromMinutes:number,toMinutes:number,rng:RNG):void{
 checked(fromMinutes,'start time');checked(toMinutes,'end time');if(toMinutes<fromMinutes)throw new Error('Journey clock cannot move backwards');
 if(!g.config.strictDnd2024)return;
 const prior=g.journey;if(!prior)return;checked(prior.accountedMinute,'accounted time');
 const state=structuredClone(prior),start=Math.max(fromMinutes,state.accountedMinute),end=Math.floor(toMinutes/1440);
 if(toMinutes<state.accountedMinute)return;
 let exhaustion=g.hero.exhaustion;const notices:string[]=[];let lastFoodSave:{face:number;bonus:number;total:number}|undefined;
 for(let day=Math.floor(start/1440)+1;day<=end;day++){
  const stock=state.supplies;if(!stock)continue;
  if(!Number.isSafeInteger(stock.daysWithoutFood)||stock.daysWithoutFood<0)throw new Error('Invalid foodless-day history');
  const norm={Tiny:.25,Small:1,Medium:1,Large:4,Huge:16,Gargantuan:64}[stock.size];
  if(!norm)throw new Error('Explicit creature size is required for provisions');
  // Scaling the canonical one-pound/one-gallon reducer preserves all size tables.
  const covered=state.lifestyle&&state.lifestyle.paidUntilMinute>=day*1440;
  const spent=covered?{foodConsumedLb:1,waterConsumedGallons:1,foodRemainingLb:stock.foodLb/norm,waterRemainingGallons:stock.waterGallons/norm}:consumeSupplies2024({foodLb:stock.foodLb/norm,waterGallons:stock.waterGallons/norm,creatures:1,days:1});
  if(!covered){stock.foodLb=spent.foodRemainingLb*norm;stock.waterGallons=spent.waterRemainingGallons*norm;}
  const food=spent.foodConsumedLb*norm,water=spent.waterConsumedGallons*norm;
  stock.daysWithoutFood=food===0?stock.daysWithoutFood+1:0;
  if(food>=norm)stock.hungerBlocksRecovery=false;if(water>=norm)stock.thirstBlocksRecovery=false;
  let gained=0,save:{face:number;bonus:number;total:number}|undefined;
  if(food<norm/2){
   if(stock.daysWithoutFood>=5)gained++;
   else {const face=rng(1,20);if(!Number.isInteger(face)||face<1||face>20)throw new Error('Invalid malnutrition saving throw');
    const con=g.hero.stats.con,bonus=Math.floor((con-10)/2)+(g.pilot?.sheet.savingThrows.includes('con')?g.pilot.sheet.proficiencyBonus:0)+exhaustion2024(exhaustion,0).d20Modifier;
    save={face,bonus,total:face+bonus};if(save.total<10)gained++;
   }
   if(gained)stock.hungerBlocksRecovery=true;
  }
  if(water<norm/2){gained++;stock.thirstBlocksRecovery=true;}
  exhaustion=gainExhaustion2024(exhaustion,gained,0).level;
  (state.events??=[]).push({day,foodConsumedLb:food,waterConsumedGallons:water,exhaustionGained:gained,...(save?{foodSave:save}:{})});
  if(save)lastFoodSave=save;
  notices.push(local(g,`День ${day}: съедено ${food} фнт, выпито ${water} галл.; истощение +${gained}.${save?` Спасбросок Телосложения: d20 (${save.face}) ${save.bonus>=0?'+':''}${save.bonus} = ${save.total}, СЛ10.`:''}`,`Day ${day}: consumed ${food} lb food and ${water} gallons water; Exhaustion +${gained}.${save?` Constitution save: d20 (${save.face}) ${save.bonus>=0?'+':''}${save.bonus} = ${save.total}, DC10.`:''}`));
  if(exhaustion>=6)break;
 }
 state.accountedMinute=toMinutes;g.journey=state;g.hero.exhaustion=exhaustion;g.chronicle.push(...notices);
 settleCampaignBastion(g,rng);
 if(lastFoodSave){const save=lastFoodSave;g.lastRoll={kind:'malnutrition-save',label:local(g,'Недоедание · спасбросок Телосложения','Malnutrition · Constitution save'),test:'save',saveSucceeded:save.total>=10,face:save.face,rawFaces:[save.face],bonus:save.bonus,total:save.total,dc:10,success:save.total>=10,dice:[{sides:20,value:save.face}]};}
 if(exhaustion>=6){g.hero.hp=0;g.phase='epilogue';g.outcome=local(g,'Истощение достигло шести уровней. Герой погиб.','Exhaustion reached six levels. The hero died.');}
}
export function journeyActions(g:JourneyGame):Action[]{
 if(!g.config.strictDnd2024||g.pending||g.enemy||g.hero.hp<=0||g.phase==='epilogue')return [];
 const actions:Action[]=[];const add=(id:string,ru:string,en:string,detailRu:string,detailEn:string)=>actions.push({id,label:local(g,ru,en),detail:local(g,detailRu,detailEn),kind:'move'});
 for(const pace of ['Fast','Normal','Slow'] as const)if(pace!==(g.journey?.pace??'Normal')){
  const spec=travelPace2024(pace),names={Fast:['Быстрый','Fast'],Normal:['Нормальный','Normal'],Slow:['Медленный','Slow']}[pace];
  add('journey:pace:'+pace,'Темп пути: '+names[0],'Travel pace: '+names[1],`${spec.mph} миль/ч; ${pace==='Fast'?'помеха Внимательности, Выживанию и Скрытности':pace==='Normal'?'помеха Скрытности':'преимущество Внимательности и Выживанию'}.`,`${spec.mph} miles/hour; ${pace==='Fast'?'disadvantage on Perception, Survival and Stealth':pace==='Normal'?'disadvantage on Stealth':'advantage on Perception and Survival'}.`);
 }
 for(const style of (g.journey?.lifestyle&&g.journey.lifestyle.paidUntilMinute>g.minutes?[]:g.journey?.downtime?.lifestyles??[])){const cost=lifestyleExpense2024(style,1,style==='Aristocratic'?g.journey!.downtime!.aristocraticDailyCp:undefined);if(heroGold(g.hero)*100>=cost.totalCp)add('journey:lifestyle:'+style,'Образ жизни на сутки: '+style,'One day lifestyle: '+style,`${cost.totalGp} зм; пища и проживание на 24 часа.`,`${cost.totalGp} GP; food and lodging for24 hours.`);}
 actions.push(...bastionActions(g));
 return actions;
}
export function actJourney(g:JourneyGame,id:string,_rng:RNG):boolean{
 if(!id.startsWith('journey:'))return false;
 if(id.startsWith('journey:bastion:'))return actBastion(g,id,_rng);
 const offered=journeyActions(g).find(a=>a.id===id);if(!offered)throw new Error('Journey action unavailable');
 const state=ensure(g),[,kind,value]=id.split(':');
 if(kind==='pace')state.pace=value as JourneyPace;
 else if(kind==='lifestyle'){
  const cost=lifestyleExpense2024(value as Lifestyle,1,value==='Aristocratic'?state.downtime!.aristocraticDailyCp:undefined);
  if(state.lifestyle&&state.lifestyle.paidUntilMinute>g.minutes)throw new Error('A paid lifestyle day is already active');
  spendHeroCopper(g.hero,cost.totalCp);state.lifestyle={kind:value as Lifestyle,paidUntilMinute:g.minutes+1440};
 }
 g.gm=offered.label;
 g.chronicle.push(g.gm);return true;
}
