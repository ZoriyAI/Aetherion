/** Explicit optional campaign rules for the existing Glass Harbor landmarks.
 * The 120ft pursuit boundary, Renown0..10 and camp production are authored
 * campaign options, not claims about universal D&D2024 rules. Strict mode
 * deliberately receives no offer or effects from this optional scenario.
 */
import type {Game,RNG} from './game.ts';
import {advance} from './game.ts';
import type {Action} from './contract.ts';
import {chaseStep,changeRenown,renownBenefits,campLongRestBenefits,type ChaseState,type CampUpgrade} from './world-physics.ts';
import {modifier,movementSpeed,rollD20,savingThrowBonus} from '../packages/rules-engine/index.ts';
import {heroGold,spendHeroCopper} from './economy-purse.ts';
import type {ClassCharacter} from './classes.ts';
export type CampaignFrontierState={schemaVersion:1;source:'optional-glass-harbor-frontier-v1';enabled:boolean;renown:number;jobCompleted:boolean;shelterClaimed:boolean;campUpgrades:CampUpgrade[];lastAppliedRestId:string|null;chase?:ChaseState&{status:'ongoing'|'escaped'|'caught'|'dead'};history:{kind:string;minutes:number;detail:string}[]};
type G=Game&{frontier?:CampaignFrontierState;pilot?:{sheet:ClassCharacter}};
const local=(g:G,ru:string,en:string)=>g.config.locale==='ru-RU'?ru:en;
const present=(g:G)=>['harbor','market','forge','sanctuary'].every(id=>g.graph.some(n=>n.id===id));
const usable=(g:G)=>!g.config.strictDnd2024&&!g.config.seed&&present(g)&&!!g.frontier&&!g.pending&&!g.enemy&&g.hero.hp>0&&g.phase!=='epilogue'&&!g.longRest;
function note(g:G,kind:string,ru:string,en:string){const detail=local(g,ru,en);g.gm=detail;g.chronicle.push(detail);g.frontier!.history.push({kind,minutes:g.minutes,detail});}
export function createCampaignFrontier(g:G):CampaignFrontierState|undefined{
 if(g.config.strictDnd2024||g.config.seed||!present(g))return;
 return {schemaVersion:1,source:'optional-glass-harbor-frontier-v1',enabled:false,renown:0,jobCompleted:false,shelterClaimed:false,campUpgrades:[],lastAppliedRestId:null,history:[]};
}
export function campaignFrontierActions(g:G):Action[]{
 if(!usable(g))return [];const f=g.frontier!,result:Action[]=[];
 const add=(id:string,ru:string,en:string,ruDetail:string,enDetail:string)=>result.push({id:'frontier:'+id,label:local(g,ru,en),detail:local(g,ruDetail,enDetail),kind:'move'});
 if(!f.enabled){add('enable','Подключить необязательные правила погони и лагеря','Enable optional pursuit and camp rules','Авторская опция кампании: погоня до отрыва120фт, известность0–10, припасы убежища и изготовление зелий лагерем. Это не стандарт D&D2024.','Authored campaign option: pursuit ends at120ft separation, Renown0–10, shelter supplies and camp potion production. These are not standard D&D2024 rules.');return result;}
 if(f.chase?.status==='ongoing'){
  add('run','Продолжать погоню','Continue pursuit','Обычное перемещение; преследователь проходит30фт. При отрыве120фт вы ускользаете, при0фт вас настигают.','Normal movement; pursuer moves30ft. At120ft separation you escape; at0ft you are caught.');
  add('dash','Рвануть в погоне','Dash during pursuit','Двойное перемещение. После3+модификатор ТЕЛ Рывков: спасбросок ТЕЛ СЛ10 или Истощение+1. Авторская опция.','Double movement. After3+CON modifier Dashes: DC10 CON save or Exhaustion+1. Authored option.');return result;
 }
 if(!f.jobCompleted&&g.node==='market')add('pursuit','Пойти по следам наместника','Follow the warden’s tracks','Необязательное событие у существующей зацепки рынка: начальный отрыв40фт; побег даёт2 известности, поимка снимает1.','Optional event at the existing market lead: initial separation40ft; escape grants2 Renown, capture loses1.');
 const shelter=renownBenefits(f.renown,[{at:2,benefit:'safe-shelter'}]).length>0;
 if(shelter&&g.node==='sanctuary'&&!f.shelterClaimed)add('shelter','Принять помощь убежища','Accept shelter support','За известность2 убежище один раз выдаёт1 припас.','At Renown2 the shelter provides1 supply once.');
 if(shelter&&g.node==='forge'&&!f.campUpgrades.length&&heroGold(g.hero)>=20)add('alchemy','Оплатить походный алхимический стол ·20зм','Buy a camp alchemy table ·20GP','Авторское улучшение: после каждого полностью завершённого долгого отдыха в убежище автоматически создаёт1 Эликсир зари.','Authored upgrade: automatically produces1 Dawn elixir after each fully completed Long Rest at the sanctuary.');
 return result;
}
export function actCampaignFrontier(g:G,id:string,rng:RNG):boolean{
 if(!id.startsWith('frontier:'))return false;
 if(!campaignFrontierActions(g).some(a=>a.id===id))throw new RangeError('Campaign option unavailable');
 const f=g.frontier!,kind=id.slice(9);
 if(kind==='enable'){f.enabled=true;note(g,'enabled','Вы выбрали авторскую опцию погони, известности и лагеря.','You selected the authored pursuit, Renown and camp option.');}
 else if(kind==='pursuit'){f.chase={distanceFeet:40,dashesUsed:0,exhaustion:g.hero.exhaustion,status:'ongoing'};note(g,'pursuit-start','Следы наместника вывели к погоне. Начальный отрыв40фт.','The warden’s tracks lead to a pursuit. Initial separation40ft.');}
 else if(kind==='shelter'){g.hero.supplies++;f.shelterClaimed=true;note(g,'shelter','Убежище выдало1 припас за помощь.','The sanctuary provides1 supply in recognition of your help.');}
 else if(kind==='alchemy'){spendHeroCopper(g.hero,2000);f.campUpgrades.push({id:'portable-alchemy',facility:'alchemy-table',active:true,bonuses:{potions:1}});note(g,'camp-upgrade','Алхимический стол оплачен:20зм. После долгого отдыха в убежище он создаёт зелье.','Alchemy table purchased for20GP. It produces a potion after a completed Long Rest at the sanctuary.');}
 else {
  const before=f.chase!,con=modifier(g.hero.stats.con),dash=kind==='dash',s=g.pilot?.sheet,base=s?.originMechanics.speedFt??30,speed=movementSpeed(base,g.hero.conditions as Parameters<typeof movementSpeed>[1],g.hero.exhaustion);
  let saveTotal:number|undefined;
  if(dash&&before.dashesUsed>=Math.max(0,3+con)){
   const face=rollD20(rng),bonus=savingThrowBonus(g.hero.stats.con,g.hero.level,Boolean(s?.savingThrows.includes('con')),g.hero.exhaustion);saveTotal=face+bonus;g.lastRoll={label:local(g,'Погоня · спасбросок Телосложения','Pursuit · Constitution saving throw'),test:'save',saveSucceeded:saveTotal>=10,face,rawFaces:[face],bonus,total:saveTotal,dc:10,success:saveTotal>=10,dice:[{sides:20,value:face}]};
  }
  const next=chaseStep({...before,exhaustion:g.hero.exhaustion},{runnerMovementFeet:speed,pursuerMovementFeet:30,dash,constitutionModifier:con,...(saveTotal===undefined?{}:{conSaveTotal:saveTotal})});f.chase=next;g.hero.exhaustion=next.exhaustion;if(s)s.exhaustion=next.exhaustion;advance(g,.1);
  if(next.status!=='ongoing'){f.jobCompleted=true;if(next.status==='escaped')f.renown=changeRenown(f.renown,2);else if(next.status==='caught')f.renown=changeRenown(f.renown,-1);else {g.hero.hp=0;g.phase='epilogue';g.outcome=local(g,'Гибель от истощения в погоне.','Death from Exhaustion during pursuit.');}}
  note(g,'pursuit-step',`Погоня: отрыв${next.distanceFeet}фт; ${next.status}; известность${f.renown}.`,`Pursuit: separation${next.distanceFeet}ft; ${next.status}; Renown${f.renown}.`);
 }
 return true;
}
/** Hook only after actual full rest recovery. The persisted rest start/end
 * identity prevents a repeated callback or reload from producing twice. */
export function completeFrontierLongRest(g:G,_restId?:string){
 const f=g.frontier;if(g.config.strictDnd2024||!f?.enabled||g.node!=='sanctuary'||g.longRest||g.phase!=='camp'||g.lastLongRest<0||g.minutes<g.lastLongRest+480)return;
 const restId=`long:${g.lastLongRest}:${g.lastLongRestEndedAt??g.lastLongRest+480}`;
 const result=campLongRestBenefits(f.campUpgrades,{restId,lastAppliedRestId:f.lastAppliedRestId});if(!result.applied)return;
 f.lastAppliedRestId=result.appliedRestId;const potions=result.bonuses.potions??0;if(!Number.isSafeInteger(potions)||potions<0)throw new RangeError('Invalid authored camp potion output');
 if(potions){g.inventory.potion=(g.inventory.potion??0)+potions;note(g,'camp-rest',`После завершённого отдыха лагерь изготовил${potions} Эликсир зари.`,`After the completed rest the camp produces${potions} Dawn elixir.`);}
}
