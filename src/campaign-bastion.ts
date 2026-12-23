import type {Game,RNG} from './game.ts';
import type {Action} from './contract.ts';
import {heroGold,goldToCopper,spendHeroCopper,creditHeroCopper} from './economy-purse.ts';
import {DMG2024_SPECIAL_FACILITIES,createStrictBastion,isStrictBastion,bastionDefenders,bastionTreasureRequirement,maxSpecialFacilitiesForLevel,availableBastionOperations,issueBastionOrder,maintainBastion,resolveBastionChoice,settleBastionProjects,type StrictBastionState} from '../packages/rules-engine/bastion.ts';
import type {CampaignJourneyState} from './campaign-journey.ts';
type G=Game&{journey?:CampaignJourneyState};
const gardenRu:Record<string,string>={decorative:'декоративный',food:'плодовый',medicinal:'лекарственные травы',poison:'ядовитые растения'};
const local=(g:G,ru:string,en:string)=>g.config.locale==='ru-RU'?ru:en;
const atHome=(g:G)=>g.journey?.bastionOffer?.present===true||Boolean(g.journey?.bastionOffer?.homeNode&&g.journey.bastionOffer.homeNode===g.node);
const day=(g:G)=>Math.floor(g.minutes/1440);
const rules=(g:G)=>g.journey?.bastion&&isStrictBastion(g.journey.bastion)?g.journey.bastion:undefined;
function choices(s:StrictBastionState){
 const e=s.pendingEvent;if(!e)return [];
 if(e.id==='friendly_visitors')return ['accept','decline'];
 if(e.id==='criminal_hireling')return ['pay','arrest'];
 if(e.id==='extraordinary_opportunity')return ['pay','decline'];
 if(e.id==='refugees')return ['shelter','decline'];
 if(e.id==='magical_discovery')return ['potion','scroll'];
 if(e.id==='treasure')return bastionTreasureRequirement(e.treasureRoll??0).kind==='art'?['claim']:['table-arcana','table-armaments','table-implements','table-relics','claim'];
 if(e.id==='request_for_aid')return ['decline',...Array.from({length:bastionDefenders(s)},(_,i)=>'send-'+(i+1))];
 return [];
}
function contentPendingDescription(g:G,locale=g.config.locale){return locale==='ru-RU'?'Конкретный предмет ещё не определён и не выдан. Выбор сохранится отдельно: нужны проверенная запись предмета и, для сокровища, результат таблицы главы 7. До получения сокровище остаётся в Бастионе.':'The specific item has not been determined or granted. Its selection is recorded separately: a verified item identity is required, and treasure also requires a Chapter 7 table result. Treasure remains at the Bastion until collected.';}
export function bastionActions(g:G):Action[]{
 if(!g.config.strictDnd2024||g.pending||g.enemy||g.hero.hp<=0||g.phase==='epilogue')return [];
 const offer=g.journey?.bastionOffer,s=rules(g),actions:Action[]=[];
 const add=(id:string,ru:string,en:string,detailRu:string,detailEn:string)=>actions.push({id:'journey:bastion:'+id,label:local(g,ru,en),detail:local(g,detailRu,detailEn),kind:'move'});
 if(!g.journey?.bastion&&offer?.enabled&&g.hero.level>=5){
  const selected=offer.selectedCatalogIds??[];
  if(selected.length<maxSpecialFacilitiesForLevel(g.hero.level))for(const d of DMG2024_SPECIAL_FACILITIES){
   if(d.minLevel>g.hero.level||d.prerequisite&&!offer.capabilities?.includes(d.prerequisite)||selected.includes(d.id)&&!['barrack','garden','stable','training_area'].includes(d.id))continue;
   for(const variant of d.id==='garden'?['decorative','food','medicinal','poison']:[undefined])add('select:'+d.id+(variant?'~'+variant:''),'Выбрать: '+d.nameRu+(variant?' ('+gardenRu[variant]+')':''),'Choose: '+d.nameEn+(variant?' ('+variant+')':''),`Уровень ${d.minLevel}; наёмники ${d.hirelings}.`,`Level ${d.minLevel}; hirelings ${d.hirelings}.`);
  }
  if(selected.length===maxSpecialFacilitiesForLevel(g.hero.level))add('found','Основать Бастион','Found Bastion','Выбранные сооружения по уровню героя. Защитников пока нет.','Selected facilities for the character level. No defenders recruited yet.');
  if(selected.length)add('reset','Изменить выбор сооружений','Change facility selection','Вернуться к выбору.','Return to selection.');
 }
 if(!s)return actions;
 if(atHome(g))for(const [i,reward] of s.rewards.entries())if(reward.id.startsWith('research_')&&!reward.collected)add('collect:'+i,'Обсудить результаты исследования','Hear the research findings','Наёмник сообщает подлинный факт об этом мире.','The hireling shares an authored fact about this world.');
 for(const q of (atHome(g)||offer?.canSendOrders===true?availableBastionOperations(s,day(g)):[])){if(goldToCopper(heroGold(g.hero))<q.costCp)continue;const f=s.facilities.find(f=>f.id===q.facilityId)!,d=DMG2024_SPECIAL_FACILITIES.find(d=>d.id===f.catalogId)!;
  const labels=({recruit:['Вербовать до четырёх защитников','Recruit up to four defenders'],stock:['Снабдить Арсенал','Stock Armory'],gaming:['Открыть игорный дом','Operate gaming hall'],arcane_focus:['Изготовить магическую фокусировку','Craft an Arcane Focus'],blank_book:['Изготовить пустую книгу','Craft a blank book'],holy_symbol:['Изготовить священный символ','Craft a Holy Symbol'],druidic_staff:['Изготовить фокусировку друида','Craft a Druidic Focus'],ration_days:['Собрать 100 суточных рационов','Harvest 100 days of rations'],healer_kit_herbs:['Собрать травы для 10 комплектов целителя','Harvest herbs for 10 Healer’s Kits'],healing_potion_herbs:['Собрать травы для зелья лечения','Harvest herbs for a Potion of Healing'],antitoxin_herbs:['Собрать сырьё для 2 противоядий','Harvest materials for 2 Antitoxins'],basic_poison_herbs:['Собрать сырьё для простого яда','Harvest materials for Basic Poison'],bouquets:['Собрать 10 букетов','Harvest 10 bouquets'],perfume:['Собрать 10 флаконов духов','Harvest 10 Perfumes'],candles:['Собрать 10 свечей','Harvest 10 Candles']} as Record<string,string[]>)[q.operation]??(q.operation.startsWith('research_')?['Исследовать неизвестную тайну мира','Research an unknown world secret']:undefined)!;
  add('order:'+q.facilityId+':'+q.operation,d.nameRu+': '+labels[0],d.nameEn+': '+labels[1],`${q.costCp/100} зм; завершение в день ${q.dueDay}.`,`${q.costCp/100} GP; completes on day ${q.dueDay}.`);
 }
 if(!s.pendingEvent&&day(g)-s.lastTurnDay>=7)add('maintain','Поддержание Бастиона','Maintain Bastion','Весь Бастион; Мастер бросает d100 события.','Whole Bastion; DM rolls d100 for an event.');
 for(const choice of choices(s)){
  if(choice==='pay'&&goldToCopper(heroGold(g.hero))<(s.pendingEvent!.amount??50000))continue;
  const labels:Record<string,[string,string]>={pay:['Заплатить','Pay'],arrest:['Позволить арест','Allow arrest'],accept:['Принять посетителей','Accept visitors'],decline:['Отказаться','Decline'],shelter:s.refugeeHousingAvailable?['Предоставить убежище','Provide shelter']:['Принять беженцев за стенами','Let the refugees camp outside'],potion:['Выбрать тип открытия: необычное зелье','Choose discovery type: uncommon potion'],scroll:['Выбрать тип открытия: необычный свиток заклинания','Choose discovery type: uncommon Spell Scroll'],claim:['Отложить определение сокровища по главе 7','Defer the Chapter 7 treasure determination'],'table-arcana':['Выбрать таблицу: Тайная магия','Choose table: Arcana'],'table-armaments':['Выбрать таблицу: Вооружение','Choose table: Armaments'],'table-implements':['Выбрать таблицу: Принадлежности','Choose table: Implements'],'table-relics':['Выбрать таблицу: Реликвии','Choose table: Relics']};
  const pair=labels[choice]??['Отправить защитников: '+choice.slice(5),'Send defenders: '+choice.slice(5)];
  const contentEvent=s.pendingEvent!.id==='treasure'||s.pendingEvent!.id==='magical_discovery';
  add('decision:'+choice,pair[0],pair[1],contentEvent?contentPendingDescription(g,'ru-RU'):s.pendingEvent!.amount?`Сумма или количество: ${s.pendingEvent!.amount}.`:'Решение владельца Бастиона.',contentEvent?contentPendingDescription(g,'en-US'):s.pendingEvent!.amount?`Amount or count: ${s.pendingEvent!.amount}.`:'Bastion owner decision.');
 }
 return actions;
}
export function settleCampaignBastion(g:G,rng:RNG){
 const prior=rules(g);if(!prior)return;
 const next=structuredClone(prior),credit=settleBastionProjects(next,day(g),rng);
 if(credit)creditHeroCopper(g.hero,credit);g.journey!.bastion=next;
}
export function actBastion(g:G,id:string,rng:RNG){
 if(!id.startsWith('journey:bastion:'))return false;
 const offered=bastionActions(g).find(a=>a.id===id);if(!offered)throw new RangeError('Bastion action unavailable');
 let contentDeferred=false;g.lastRoll=undefined;
 const [, ,kind,arg,operation]=id.split(':'),offer=g.journey!.bastionOffer;
 if(kind==='select'){(offer!.selectedCatalogIds??=[]).push(arg);}
 else if(kind==='reset')offer!.selectedCatalogIds=[];
 else if(kind==='found'){g.journey!.bastion=createStrictBastion({id:offer!.id,level:g.hero.level,day:day(g),catalogIds:offer!.selectedCatalogIds!,capabilities:offer!.capabilities});(g.journey!.bastion as StrictBastionState).researchTopics=g.secrets.flatMap((secret,i)=>secret.revealed?[]:[i]);}
 else{
  const next=structuredClone(rules(g)!),rulesBefore=next.history.length,funds=goldToCopper(heroGold(g.hero));let delta=0;
  if(kind==='order')delta=-issueBastionOrder(next,day(g),arg,operation,funds);
  else if(kind==='maintain')delta=maintainBastion(next,day(g),rng);
  else if(kind==='collect'){const reward=next.rewards[Number(arg)];if(!reward?.id.startsWith('research_')||reward.collected||!atHome(g))throw new RangeError('Research collection unavailable');const secret=g.secrets[Number(reward.id.slice(9))];if(!secret)throw new Error('Authored research fact unavailable');secret.revealed=true;reward.collected=true;g.chronicle.push(local(g,secret.text.ru,secret.text.en));}
  else if(kind==='decision'){contentDeferred=next.pendingEvent?.id==='treasure'||next.pendingEvent?.id==='magical_discovery';delta=resolveBastionChoice(next,day(g),arg,funds,rng);}
  else throw new RangeError('Unknown Bastion command');
  if(delta<0)spendHeroCopper(g.hero,-delta);else if(delta>0)creditHeroCopper(g.hero,delta);
  g.journey!.bastion=next;
  const event=next.history.length>rulesBefore?next.history.at(-1):undefined,die=event?.rolls.find(r=>[4,6,8,10,12,20,100].includes(r.sides));
  if(die)g.lastRoll={label:offered.label,purpose:die.sides===100?'percentile':'test',diceOnly:true,face:die.value,rawFaces:[die.value],bonus:0,total:die.value,dc:0,success:true,dice:event!.rolls.filter(r=>[4,6,8,10,12,20,100].includes(r.sides))};
 }
 g.gm=offered.label+(contentDeferred?' '+contentPendingDescription(g):'');g.chronicle.push(g.gm);return true;
}
/** Private owner projection; callers must apply the table's actor-visibility boundary. */
export function bastionView(g:G){
 const s=rules(g),offer=g.journey?.bastionOffer;if(!s&&(!offer?.enabled||g.hero.level<5))return undefined;
 return {role:'owner',name:s?.name??offer!.id,level:g.hero.level,maxSpecialFacilities:maxSpecialFacilitiesForLevel(g.hero.level),nextTurnDay:s?s.lastTurnDay+7:null,defenders:s?bastionDefenders(s):0,
  selectedFacilities:(offer?.selectedCatalogIds??[]).map((id,i)=>{
   const [catalogId,variant]=id.split('~'),d=DMG2024_SPECIAL_FACILITIES.find(item=>item.id===catalogId);
   const definition=d&&variant?{...d,nameRu:d.nameRu+' ('+gardenRu[variant]+')',nameEn:d.nameEn+' ('+variant+')'}:d;
   return {id:'selection-'+i,catalogId,definition,variant};
  }),
  selectedCatalogIds:offer?.selectedCatalogIds??[],facilities:s?.facilities.map(f=>({...f,definition:DMG2024_SPECIAL_FACILITIES.find(d=>d.id===f.catalogId),unsupportedOrders:!['barrack','armory','gaming_hall','arcane_study','sanctuary','garden','library'].includes(f.catalogId)}))??[],
  pendingEvent:s?.pendingEvent?{...s.pendingEvent,...(['treasure','magical_discovery'].includes(s.pendingEvent.id)?{description:contentPendingDescription(g)}:{})}:null,lastTurn:s?.history.at(-1)??null,rewards:s?.rewards??[],deferredContent:s?.deferredContent??[],actions:bastionActions(g),
  rulesVersion:s?.rulesVersion??'dmg2024',source:s?.rulesVersion==='dmg2024-rus'?'DMG 2024 RUS PDF 160':'DMG 2024 ch. 8 · 1449e07 revision 2',limitations:['Smithy, Workshop, Storehouse and higher-level facility operations require validated content/materials adapters; no unlisted operation is simulated.','Magical Discovery and Treasure require a validated Chapter7 item choice; no item is fabricated.','Basic facility layout, expansions, level-up facility grants and physical tabletop acceptance remain open.']};
}
