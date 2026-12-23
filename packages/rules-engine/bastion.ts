import type {BastionOrder,BastionState} from './journey.ts';
export interface BastionFacilityDef {
  id: string;
  nameEn: string;
  nameRu: string;
  minLevel: 5 | 9 | 13 | 17;
  prerequisite?: string;
  allowedOrders: BastionOrder[];
  hirelings: number;
  space: 'Cramped' | 'Roomy' | 'Vast';
}

export const DMG2024_SPECIAL_FACILITIES: BastionFacilityDef[] = [
  { id: 'arcane_study', nameEn: 'Arcane Study', nameRu: 'Магический кабинет', minLevel: 5, prerequisite: 'arcane_or_tool_focus', allowedOrders: ['Craft'], hirelings: 1, space: 'Roomy' },
  { id: 'armory', nameEn: 'Armory', nameRu: 'Арсенал', minLevel: 5, allowedOrders: ['Trade'], hirelings: 1, space: 'Roomy' },
  { id: 'barrack', nameEn: 'Barrack', nameRu: 'Казармы', minLevel: 5, allowedOrders: ['Recruit'], hirelings: 1, space: 'Roomy' },
  { id: 'garden', nameEn: 'Garden', nameRu: 'Сад', minLevel: 5, allowedOrders: ['Harvest'], hirelings: 1, space: 'Roomy' },
  { id: 'library', nameEn: 'Library', nameRu: 'Библиотека', minLevel: 5, allowedOrders: ['Research'], hirelings: 1, space: 'Roomy' },
  { id: 'sanctuary', nameEn: 'Sanctuary', nameRu: 'Святилище', minLevel: 5, prerequisite: 'holy_or_druidic_focus', allowedOrders: ['Craft'], hirelings: 1, space: 'Roomy' },
  { id: 'smithy', nameEn: 'Smithy', nameRu: 'Кузница', minLevel: 5, allowedOrders: ['Craft'], hirelings: 2, space: 'Roomy' },
  { id: 'storehouse', nameEn: 'Storehouse', nameRu: 'Хранилище', minLevel: 5, allowedOrders: ['Trade'], hirelings: 1, space: 'Roomy' },
  { id: 'workshop', nameEn: 'Workshop', nameRu: 'Мастерская', minLevel: 5, allowedOrders: ['Craft'], hirelings: 3, space: 'Roomy' },
  { id: 'gaming_hall', nameEn: 'Gaming Hall', nameRu: 'Игорный зал', minLevel: 9, allowedOrders: ['Trade'], hirelings: 4, space: 'Vast' },
  { id: 'greenhouse', nameEn: 'Greenhouse', nameRu: 'Оранжерея', minLevel: 9, allowedOrders: ['Harvest'], hirelings: 1, space: 'Roomy' },
  { id: 'laboratory', nameEn: 'Laboratory', nameRu: 'Лаборатория', minLevel: 9, allowedOrders: ['Craft'], hirelings: 1, space: 'Roomy' },
  { id: 'sacristy', nameEn: 'Sacristy', nameRu: 'Ризница', minLevel: 9, prerequisite: 'holy_or_druidic_focus', allowedOrders: ['Craft'], hirelings: 1, space: 'Roomy' },
  { id: 'scriptorium', nameEn: 'Scriptorium', nameRu: 'Скрипторий', minLevel: 9, allowedOrders: ['Craft'], hirelings: 1, space: 'Roomy' },
  { id: 'stable', nameEn: 'Stable', nameRu: 'Конюшня', minLevel: 9, allowedOrders: ['Trade'], hirelings: 1, space: 'Roomy' },
  { id: 'teleportation_circle', nameEn: 'Teleportation Circle', nameRu: 'Круг телепортации', minLevel: 9, allowedOrders: ['Recruit'], hirelings: 1, space: 'Roomy' },
  { id: 'theater', nameEn: 'Theater', nameRu: 'Театр', minLevel: 9, allowedOrders: ['Empower'], hirelings: 4, space: 'Vast' },
  { id: 'training_area', nameEn: 'Training Area', nameRu: 'Тренировочная площадка', minLevel: 9, allowedOrders: ['Empower'], hirelings: 4, space: 'Vast' },
  { id: 'trophy_room', nameEn: 'Trophy Room', nameRu: 'Трофейный зал', minLevel: 9, allowedOrders: ['Research'], hirelings: 1, space: 'Roomy' },
  { id: 'archive', nameEn: 'Archive', nameRu: 'Архив', minLevel: 13, allowedOrders: ['Research'], hirelings: 1, space: 'Roomy' },
  { id: 'meditation_chamber', nameEn: 'Meditation Chamber', nameRu: 'Зал медитации', minLevel: 13, allowedOrders: ['Empower'], hirelings: 1, space: 'Cramped' },
  { id: 'menagerie', nameEn: 'Menagerie', nameRu: 'Зверинец', minLevel: 13, allowedOrders: ['Recruit'], hirelings: 2, space: 'Vast' },
  { id: 'observatory', nameEn: 'Observatory', nameRu: 'Обсерватория', minLevel: 13, prerequisite: 'spellcasting_focus', allowedOrders: ['Empower'], hirelings: 1, space: 'Roomy' },
  { id: 'pub', nameEn: 'Pub', nameRu: 'Таверна', minLevel: 13, allowedOrders: ['Research'], hirelings: 1, space: 'Roomy' },
  { id: 'reliquary', nameEn: 'Reliquary', nameRu: 'Реликварий', minLevel: 13, prerequisite: 'holy_or_druidic_focus', allowedOrders: ['Harvest'], hirelings: 1, space: 'Cramped' },
  { id: 'demiplane', nameEn: 'Demiplane', nameRu: 'Полуплан', minLevel: 17, prerequisite: 'arcane_or_tool_focus', allowedOrders: ['Empower'], hirelings: 1, space: 'Vast' },
  { id: 'guildhall', nameEn: 'Guildhall', nameRu: 'Дом гильдии', minLevel: 17, prerequisite: 'expertise', allowedOrders: ['Recruit'], hirelings: 1, space: 'Vast' },
  { id: 'sanctum', nameEn: 'Sanctum', nameRu: 'Убежище', minLevel: 17, prerequisite: 'holy_or_druidic_focus', allowedOrders: ['Empower'], hirelings: 4, space: 'Roomy' },
  { id: 'war_room', nameEn: 'War Room', nameRu: 'Командный пункт', minLevel: 17, prerequisite: 'fighting_style_or_unarmored_defense', allowedOrders: ['Recruit'], hirelings: 2, space: 'Vast' }
];


export type BastionDie = {sides:number;value:number};
export type BastionRng = (lo:number,hi:number)=>number;
export type BastionEventId='attack'|'refugees'|'all_is_well'|'guest'|'friendly_visitors'|'extraordinary_opportunity'|'magical_discovery'|'criminal_hireling'|'lost_hirelings'|'request_for_aid'|'treasure';
/** Persist the event ordering. Display locale must never change a saved die.
 * New campaigns: corrected architect packet 1449e07, patch 01.
 * Earlier profile: local DMG RUS, PDF 160 / printed 350. */
export type BastionRulesVersion='dmg2024-rus'|'dmg2024';
export const BASTION_EVENTS_2024:readonly [number,BastionEventId][]=[
 [50,'all_is_well'],[55,'attack'],[58,'criminal_hireling'],[63,'extraordinary_opportunity'],[72,'friendly_visitors'],[76,'guest'],[79,'lost_hirelings'],[83,'magical_discovery'],[91,'refugees'],[98,'request_for_aid'],[100,'treasure']];
export const BASTION_EVENTS_RUS2024:readonly [number,BastionEventId][]=[
 [5,'attack'],[13,'refugees'],[63,'all_is_well'],[67,'guest'],[76,'friendly_visitors'],[81,'extraordinary_opportunity'],[85,'magical_discovery'],[88,'criminal_hireling'],[91,'lost_hirelings'],[98,'request_for_aid'],[100,'treasure']];
export function rollBastionEvent2024(face:number,version:BastionRulesVersion='dmg2024'){
 integer(face,1,100,'d100');
 if(version!=='dmg2024'&&version!=='dmg2024-rus')throw new RangeError('Unknown Bastion event table');
 const table=version==='dmg2024-rus'?BASTION_EVENTS_RUS2024:BASTION_EVENTS_2024;
 const id=table.find(([hi])=>face<=hi)![1];
 return {roll:face,id,requiresDefenderRoll:id==='attack'};
}
export function maxSpecialFacilitiesForLevel(level:number){integer(level,1,20,'level');return level<5?0:level<9?2:level<13?4:level<17?5:6;}
function integer(value:number,min:number,max:number,name:string){if(!Number.isSafeInteger(value)||value<min||value>max)throw new RangeError('Invalid '+name);return value;}
export function bastionDie(rng:BastionRng,sides:number,rolls:BastionDie[]){const face=integer(rng(1,sides),1,sides,'Bastion die');rolls.push({sides,value:face});return face;}
export interface StrictBastionFacility {id:string;name:string;allowedOrders:readonly BastionOrder[];catalogId:string;hirelings:number;defenders:number;disabledUntilDay?:number;stocked?:boolean;gardenType?:'decorative'|'food'|'medicinal'|'poison';project?:{operation:string;dueDay:number}}
export type BastionTreasureTable='arcana'|'armaments'|'implements'|'relics';
/** An unresolved rules entitlement is not an item, an inventory ID or a payout.
 * DMG RUS PDF 161–162 (printed 351–352): choose the actual discovery, or roll
 * on the selected Chapter 7 table, before any canonical item can be granted. */
export type BastionContentRequirement=
 |{kind:'art';valueGp:25|250|750|2500}
 |{kind:'magic_item';rarity:'common'|'uncommon'|'rare';category?:'potion'|'scroll';table?:BastionTreasureTable};
export interface BastionDeferredContent {
 requestId:string;event:'treasure'|'magical_discovery';day:number;status:'awaiting_canonical_item';
 requirement:BastionContentRequirement;treasureRoll?:number;
}
export interface StrictBastionState extends BastionState {
 facilities:StrictBastionFacility[];
 rulesVersion:BastionRulesVersion;name:string;turnDay?:number;issued:string[];extraDefenders:number;fullyWalled:boolean;
 refugeeHousingAvailable?:boolean;
 guest?:{kind:number;dueDay?:number;rewardCp?:number};
 pendingEvent?:{id:BastionEventId;amount?:number;facilityId?:string;treasureRoll?:number};
 researchTopics?:number[];
 deferredContent?:BastionDeferredContent[];
 rewards:{id:string;quantity:number;day:number;collected?:boolean}[];
 history:{day:number;kind:string;rolls:BastionDie[];moneyCp:number;detail?:string}[];
}
export function isStrictBastion(state:BastionState):state is StrictBastionState{return 'rulesVersion' in state&&(state.rulesVersion==='dmg2024-rus'||state.rulesVersion==='dmg2024');}
export function createStrictBastion(input:{id:string;name?:string;level:number;day:number;catalogIds:readonly string[];capabilities?:readonly string[]}):StrictBastionState{
 if(!input.id.trim())throw new RangeError('Bastion ID required');integer(input.day,0,Number.MAX_SAFE_INTEGER,'day');const limit=maxSpecialFacilitiesForLevel(input.level);
 if(!limit)throw new RangeError('Bastion requires character level5');
 if(input.catalogIds.length!==limit)throw new RangeError('Founding requires the special-facility total for the character level');
 const counts=new Map<string,number>();
 const facilities=input.catalogIds.map((selected,i)=>{const [catalogId,gardenType]=selected.split('~');
  if(catalogId==='garden'&&!['decorative','food','medicinal','poison'].includes(gardenType))throw new RangeError('Garden type selection required');const def=DMG2024_SPECIAL_FACILITIES.find(f=>f.id===catalogId);if(!def||def.minLevel>input.level)throw new RangeError('Facility level unavailable');
  if(def.prerequisite&&!input.capabilities?.includes(def.prerequisite))throw new RangeError('Facility prerequisite is not met');
  if(counts.has(catalogId)&&!['barrack','garden','stable','training_area'].includes(catalogId))throw new RangeError('Duplicate special facility');counts.set(catalogId,1);
  return {id:catalogId+'-'+(i+1),catalogId,...(catalogId==='garden'?{gardenType:gardenType as 'food'}:{}),name:def.nameEn,allowedOrders:[...def.allowedOrders],hirelings:def.hirelings,defenders:0};
 });
 return {id:input.id,name:input.name??input.id,foundedDay:input.day,lastTurnDay:input.day,facilities,rulesVersion:'dmg2024',issued:[],extraDefenders:0,fullyWalled:false,rewards:[],history:[]};
}
export const bastionDefenders=(s:StrictBastionState)=>s.extraDefenders+s.facilities.reduce((n,f)=>n+f.defenders,0);
function loseDefenders(s:StrictBastionState,count:number){let left=Math.min(count,bastionDefenders(s)),lost=left;const extras=Math.min(left,s.extraDefenders);s.extraDefenders-=extras;left-=extras;for(const f of s.facilities){const n=Math.min(left,f.defenders);f.defenders-=n;left-=n;}return lost;}
function chooseFacility(s:StrictBastionState,rng:BastionRng,rolls:BastionDie[]){if(!s.facilities.length)throw new Error('Bastion has no special facilities');return s.facilities[bastionDie(rng,s.facilities.length,rolls)-1];}
export function settleBastionProjects(s:StrictBastionState,day:number,rng:BastionRng){
 integer(day,s.lastTurnDay,Number.MAX_SAFE_INTEGER,'day');let creditCp=0;const rolls:BastionDie[]=[];
 for(const f of s.facilities){
  if(f.disabledUntilDay!==undefined&&day>=f.disabledUntilDay){f.hirelings=DMG2024_SPECIAL_FACILITIES.find(d=>d.id===f.catalogId)!.hirelings;delete f.disabledUntilDay;}
  if(!f.project||f.project.dueDay>day)continue;
  const {operation,dueDay}=f.project;let projectCreditCp=0;const projectRollStart=rolls.length;
  if(operation==='recruit')f.defenders+=Math.min(4,12-f.defenders);
  else if(operation==='stock')f.stocked=true;
  else if(operation==='gaming'){
   const face=bastionDie(rng,100,rolls),count=face<=50?1:face<=85?2:face<=95?4:10;
   for(let i=0;i<count;i++)projectCreditCp+=bastionDie(rng,6,rolls)*1000;creditCp+=projectCreditCp;
  }
  else {
   const output=bastionProjectOutput(operation);if(!output)throw new Error('Unknown Bastion project');
   s.rewards.push({...output,day:dueDay});
  }
  s.history.push({day:dueDay,kind:'completed:'+operation,rolls:rolls.slice(projectRollStart),moneyCp:projectCreditCp});delete f.project;
 }
 if(s.guest?.dueDay!==undefined&&s.guest.dueDay<=day){const guest=s.guest,payment=guest.rewardCp??0;creditCp+=payment;if(guest.kind===1)s.rewards.push({id:'letter_of_introduction',quantity:1,day:guest.dueDay!});s.history.push({day:guest.dueDay!,kind:'completed:guest',rolls:[],moneyCp:payment});delete s.guest;}
 return creditCp;
}
export function canIssueBastionOrder(s:StrictBastionState,day:number){return !s.pendingEvent&&(day-s.lastTurnDay>=7||s.turnDay===day);}
export function availableBastionOperations(s:StrictBastionState,day:number){
 if(!canIssueBastionOrder(s,day))return [];
 return s.facilities.flatMap(f=>{
  if(s.turnDay===day&&s.issued.includes(f.id)||f.disabledUntilDay!==undefined||f.project||f.hirelings===0)return [];
  const operations=f.catalogId==='barrack'&&f.defenders<12?['recruit']:f.catalogId==='armory'?['stock']:f.catalogId==='gaming_hall'?['gaming']:f.catalogId==='library'?(s.researchTopics??[]).filter(i=>!s.rewards.some(r=>r.id==='research_'+i)).map(i=>'research_'+i):f.catalogId==='arcane_study'?['arcane_focus','blank_book']:f.catalogId==='sanctuary'?['holy_symbol','druidic_staff']:f.catalogId==='garden'?f.gardenType==='food'?['ration_days']:f.gardenType==='medicinal'?['healer_kit_herbs','healing_potion_herbs']:f.gardenType==='poison'?['antitoxin_herbs','basic_poison_herbs']:['bouquets','perfume','candles']:[];
  return operations.map(operation=>{const costCp=operation==='stock'?(10000*(1+bastionDefenders(s)))/(s.facilities.some(f=>f.catalogId==='smithy')?2:1):operation==='blank_book'?1000:0;
   return {facilityId:f.id,operation,costCp,dueDay:day+7};});
 });
}
export function issueBastionOrder(s:StrictBastionState,day:number,facilityId:string,operation:string,availableCp:number){
 const quote=availableBastionOperations(s,day).find(q=>q.facilityId===facilityId&&q.operation===operation);if(!quote)throw new RangeError('Bastion order unavailable');
 integer(availableCp,0,Number.MAX_SAFE_INTEGER,'funds');if(availableCp<quote.costCp)throw new RangeError('Insufficient funds');
 if(s.turnDay!==day){s.turnDay=day;s.issued=[];}s.issued.push(facilityId);s.lastTurnDay=day;
 s.facilities.find(f=>f.id===facilityId)!.project={operation,dueDay:quote.dueDay};s.history.push({day,kind:operation,rolls:[],moneyCp:-quote.costCp});return quote.costCp;
}
function resolveEvent(s:StrictBastionState,day:number,id:BastionEventId,rng:BastionRng,rolls:BastionDie[]){
 let moneyCp=0;
 if(id==='attack'){
  if(s.guest?.kind===4){delete s.guest;return {moneyCp,detail:'monster_guest_defended'};}
  const armory=s.facilities.find(f=>f.catalogId==='armory'&&f.stocked),sides=armory?8:6;
  let casualties=0;for(let i=0;i<(s.fullyWalled?4:6);i++)if(bastionDie(rng,sides,rolls)===1)casualties++;
  loseDefenders(s,casualties);if(armory)armory.stocked=false;
  if(bastionDefenders(s)===0)chooseFacility(s,rng,rolls).disabledUntilDay=day+14;
 }else if(id==='all_is_well')bastionDie(rng,8,rolls);
 else if(id==='lost_hirelings'){const f=chooseFacility(s,rng,rolls);f.hirelings=0;f.disabledUntilDay=day+14;}
 else if(id==='guest'){
  const kind=bastionDie(rng,4,rolls);s.guest={kind,...(kind<=2?{dueDay:day+7}:{}),...(kind===2?{rewardCp:bastionDie(rng,6,rolls)*10000}:{})};
  if(kind===3){s.extraDefenders++;delete s.guest;}
 }else if(id==='friendly_visitors')s.pendingEvent={id,amount:bastionDie(rng,6,rolls)*10000};
 else if(id==='criminal_hireling'){const f=chooseFacility(s,rng,rolls);s.pendingEvent={id,amount:bastionDie(rng,6,rolls)*10000,facilityId:f.id};}
 else if(id==='refugees')s.pendingEvent={id,amount:bastionDie(rng,4,rolls)+bastionDie(rng,4,rolls)};
 else if(id==='treasure')s.pendingEvent={id,treasureRoll:bastionDie(rng,100,rolls)};
 else s.pendingEvent={id};
 return {moneyCp};
}
export function maintainBastion(s:StrictBastionState,day:number,rng:BastionRng){
 if(s.pendingEvent||day-s.lastTurnDay<7)throw new RangeError('Maintain requires7 elapsed days and a resolved previous event');
 const rolls:BastionDie[]=[];const event=rollBastionEvent2024(bastionDie(rng,100,rolls),s.rulesVersion);s.lastTurnDay=day;s.turnDay=day;s.issued=s.facilities.map(f=>f.id);
 const result=resolveEvent(s,day,event.id,rng,rolls);s.history.push({day,kind:event.id,rolls,moneyCp:result.moneyCp,...('detail' in result?{detail:result.detail}:{})});return result.moneyCp;
}
export function bastionTreasureRequirement(face:number):BastionContentRequirement{
 integer(face,1,100,'treasure roll');
 if(face<=75)return {kind:'art',valueGp:face<=40?25:face<=63?250:face<=73?750:2500};
 return {kind:'magic_item',rarity:face<=90?'common':face<=98?'uncommon':'rare'};
}
function deferBastionContent(s:StrictBastionState,day:number,event:'treasure'|'magical_discovery',requirement:BastionContentRequirement,treasureRoll?:number){
 const request:BastionDeferredContent={requestId:`${s.id}:content:${day}:${s.history.length}`,event,day,status:'awaiting_canonical_item',requirement,...(treasureRoll===undefined?{}:{treasureRoll})};
 if(s.deferredContent?.some(saved=>saved.requestId===request.requestId))throw new RangeError('Bastion content request already recorded');
 (s.deferredContent??=[]).push(request);
}
export function resolveBastionChoice(s:StrictBastionState,day:number,choice:string,availableCp:number,rng:BastionRng){
 const e=s.pendingEvent;if(!e)throw new RangeError('No pending Bastion event');const rolls:BastionDie[]=[];let moneyCp=0;
 integer(day,s.lastTurnDay,Number.MAX_SAFE_INTEGER,'day');integer(availableCp,0,Number.MAX_SAFE_INTEGER,'funds');
 if(e.id==='friendly_visitors'&&(choice==='accept'||choice==='decline'))moneyCp=choice==='accept'?e.amount!:0;
 else if(e.id==='criminal_hireling'&&(choice==='pay'||choice==='arrest')){
  if(choice==='pay'){if(availableCp<e.amount!)throw new RangeError('Insufficient funds');moneyCp=-e.amount!;}
  else{const f=s.facilities.find(f=>f.id===e.facilityId)!;f.hirelings=Math.max(0,f.hirelings-1);if(!f.hirelings)f.disabledUntilDay=day+14;}
 }else if(e.id==='extraordinary_opportunity'&&(choice==='pay'||choice==='decline')){
  if(choice==='pay'){if(availableCp<50000)throw new RangeError('Insufficient funds');moneyCp=-50000;delete s.pendingEvent;let id:BastionEventId;let attempts=0;do{if(++attempts>1000)throw new Error('Bastion event reroll did not terminate');id=rollBastionEvent2024(bastionDie(rng,100,rolls),s.rulesVersion).id;}while(id==='extraordinary_opportunity');resolveEvent(s,day,id,rng,rolls);}
 }else if(e.id==='request_for_aid'&&(choice==='decline'||choice.startsWith('send-'))){
  if(choice!=='decline'){const n=Number(choice.slice(5));integer(n,1,bastionDefenders(s),'sent defenders');let sum=0;const armory=s.facilities.find(f=>f.catalogId==='armory'&&f.stocked);for(let i=0;i<n;i++)sum+=bastionDie(rng,armory?8:6,rolls);moneyCp=bastionDie(rng,6,rolls)*10000;if(sum<10){moneyCp/=2;loseDefenders(s,1);}if(armory)armory.stocked=false;}
 }else if(e.id==='refugees'&&(choice==='shelter'||choice==='decline')){if(choice==='shelter'){moneyCp=bastionDie(rng,6,rolls)*10000;s.rewards.push({id:s.refugeeHousingAvailable?'refugees_sheltered':'refugees_camped_outside',quantity:e.amount!,day});}}
 else if(e.id==='treasure'&&(choice==='claim'||['table-arcana','table-armaments','table-implements','table-relics'].includes(choice))){
  const roll=integer(e.treasureRoll??0,1,100,'treasure roll'),requirement=bastionTreasureRequirement(roll);
  if(choice!=='claim'){
   if(requirement.kind!=='magic_item')throw new RangeError('Art treasure requires its Chapter 7 art table');
   requirement.table=choice.slice(6) as BastionTreasureTable;
  }
  deferBastionContent(s,day,'treasure',requirement,roll);
 }
 else if(e.id==='magical_discovery'&&(choice==='potion'||choice==='scroll')){deferBastionContent(s,day,'magical_discovery',{kind:'magic_item',rarity:'uncommon',category:choice});}
 else throw new RangeError('Bastion event needs a validated DM content choice');
 if(s.pendingEvent===e)delete s.pendingEvent;s.history.push({day,kind:'decision:'+e.id+':'+choice,rolls,moneyCp});return moneyCp;
}

/** Outputs remain at the Bastion until the owner collects them. Herbs are raw
 * crafting materials; this never upgrades them into finished magical potions. */
export function bastionProjectOutput(operation:string):{id:string;quantity:number}|undefined{
 if(/^research_[0-9]+$/.test(operation))return {id:operation,quantity:1};
 const quantities:Record<string,number>={arcane_focus:1,blank_book:1,holy_symbol:1,druidic_staff:1,ration_days:100,healer_kit_herbs:10,healing_potion_herbs:1,antitoxin_herbs:2,basic_poison_herbs:1,bouquets:10,perfume:10,candles:10};
 return Object.hasOwn(quantities,operation)?{id:operation,quantity:quantities[operation]}:undefined;
}
