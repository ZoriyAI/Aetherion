import {heroGold} from './economy-purse.ts'
import {CAMPAIGN_MARKET,marketDefinition,campaignMarketQuote,campaignMarketTrade,campaignMarketEquip,campaignMarketState,campaignMarketCount,campaignMarketEquipmentActions,canSellMarketItem,type EquipmentChange,type CampaignMarketState,type CampaignMarketId} from './campaign-market.ts'
import {resolveBarter,merchantCheckMode,type MerchantAttitude} from '../packages/rules-engine/world10.ts'
import {evaluateSpeciesMoralReaction} from '../engine/diegetic_world_metamorphosis_v15.ts'
import type {Game} from './game.ts'
import type {Action} from './contract.ts'
import {evaluateSocialDeed2024, getAlignmentCode2024, resolveInfluenceWithTags2024,
 type FactionProfile,type DeedInput,type SocialWorldState,type ReputationTag} from '../engine/social_alignment_factions_v12.ts'
import {applyKarmaDelta2024,attemptInfluenceHaggle2024,attemptLongRest2024,computeMerchantBuyPrice2024,
 computeMerchantSellPrice2024,resolveMerchantTheft2024,resolveAllyDeployment2024,type KarmaState,type PriceInput} from '../engine/world_economy_and_allies_v11.ts'

// The three factions and coordinates from the kit's v12 scenario.
const factions: FactionProfile[]=[
 {id:'order_light',alignment:{moral:80,law:70},alliedFactionIds:['merchants'],rivalFactionIds:['shadow_guild']},
 {id:'merchants',alignment:{moral:10,law:50},alliedFactionIds:['order_light'],rivalFactionIds:[]},
 {id:'shadow_guild',alignment:{moral:-70,law:-50},alliedFactionIds:[],rivalFactionIds:['order_light']}
]
const names=[['Орден Света','Order of Light'],['Купечество','Merchants'],['Гильдия теней','Shadow Guild']]
const tags:Record<ReputationTag,string[]>={
 MERCIFUL:['Милосердие','Merciful'],OATHKEEPER:['Верность слову','Oathkeeper'],REBEL:['Мятежник','Rebel'],
 PRAGMATIST:['Прагматик','Pragmatist'],RUTHLESS:['Безжалостность','Ruthless'],SHADOW_BROKER:['Тайный посредник','Shadow broker'],
 HERETIC:['Еретик','Heretic'],OATHBREAKER:['Клятвопреступник','Oathbreaker']
}
const effects={
 COMBAT_REINFORCEMENT:['Подкрепление','Reinforcement'],TACTICAL_SABOTAGE_OR_INTEL:['Разведданные','Intelligence'],
 FACTION_ACCESS_AND_MARKET:['Доступ к торговле','Market access'],SOCIAL_LEVERAGE_TAG:['Слово поручителя','Social leverage'],
 NEMESIS_OR_BOUNTY_ESCALATION:['Преследование','Pursuit']
}
export interface Society {
 market?:CampaignMarketState
 culture?:{name:string,path:'follow'|'defy',bias:Record<string,number>,proved:boolean}
 patron?: 'order_light'|'merchants'|'shadow_guild'
 benefitUsed?:boolean
 social:SocialWorldState
 karma:KarmaState
 bounty:number
 lastHaggle:number|null
 haggled:boolean
 discount:boolean
 shop:boolean
 stock:number
 stocked?:boolean
}
function initial():Society{
 return {social:{playerAlignment:{moral:0,law:0},factionStandings:{},reputationTags:[],resolvedDeedIds:[],pendingConsequences:[]},
  karma:{moralKarma:0,charityKarmaSinceRest:0,resolvedEncounters:[],infamyTags:[]},bounty:0,lastHaggle:null,
  haggled:false,discount:false,shop:false,stock:0}
}
const people=(g:Game)=>g.config.worldRoster?.species.find(c=>c.canonicalId==='species:'+g.config.speciesId)
export function initializeCulture(g:Game){
 const card=people(g),path=g.config.culturePath
 if(!card||!path)return
 const s=g.society??=initial()
 if(s.culture)return
 const bias=Object.fromEntries(factions.map(f=>[f.id,evaluateSpeciesMoralReaction(card,0,f.alignment.moral,path==='follow').initialAttitudeDelta]))
 s.culture={name:card.diegeticName,path,bias,proved:false}
 // A first impression changes encounters, never the character's own alignment.
 for(const npc of g.npcs){
  const side=npc.node==='market'?'merchants':npc.node==='forge'?'shadow_guild':'order_light'
  npc.attitude=Math.min(100,Math.max(-100,npc.attitude+bias[side]))
 }
}
export function enterMarket(g:Game,roll:()=>number){
 const s=g.society??=initial()
 if(!s.stocked){
  s.stock=roll()+1
  s.stocked=true
 }
 campaignMarketState(g)
 s.shop=s.haggled=s.discount=false
}
export function deed(g:Game,input:DeedInput){
 const s=g.society??=initial()
 if(!factions.some(f=>f.id===input.targetFactionId))throw Error('Unknown faction')
 if(s.social.resolvedDeedIds.includes(input.deedId))return
 const before=s.social
 s.social=evaluateSocialDeed2024(before,input,factions)
 s.karma.moralKarma=s.social.playerAlignment.moral
 const card=people(g)
 if(card&&s.culture){
  const c=s.culture
  if(input.category==='UPHOLD_LAW_OR_OATH'||input.category==='RESCUE_OR_MERCY')c.proved=true
  // Scale only this witnessed change, not a cumulative balance or an unseen rival.
  for(const f of factions){
   const old=before.factionStandings[f.id]??0
   const delta=(s.social.factionStandings[f.id]??0)-old
   if(!delta)continue
   const reaction=evaluateSpeciesMoralReaction(card,s.karma.moralKarma,f.alignment.moral,c.path==='follow')
   let factor=delta>0?reaction.reputationGainMultiplier:reaction.reputationLossMultiplier
   if(reaction.contrastMode==='noble_rebel_contrast'&&!c.proved)factor=1
   if(reaction.contrastMode==='betrayal_shock'&&input.category!=='CRUELTY_OR_BETRAYAL')factor=1
   s.social.factionStandings[f.id]=Math.max(-100,Math.min(100,old+Math.sign(delta)*Math.round(Math.abs(delta)*factor)))
  }
  if(input.isPublic){
   const target=factions.find(f=>f.id===input.targetFactionId)!
   if(s.social.factionStandings[target.id]>=50)for(const id of target.rivalFactionIds)
     s.social.factionStandings[id]=Math.min(s.social.factionStandings[id]??0,20)
  }
 }
}
export function influence(g:Game,index=0){
 const s=g.society??initial(),p=s.social,f=factions[index]
 const standing=(p.factionStandings[f.id]??0)+(s.culture?.bias[f.id]??0)
 const r=resolveInfluenceWithTags2024(p.playerAlignment,p.reputationTags,f.alignment,12,standing,'Persuasion')
 // Alignment describes shared values, not a relationship earned through deeds.
 // The economy's standing bands remain independent from alignment resonance.
 const attitude=(s.bounty&&index!==2)||standing<=-30?'Hostile':standing>=30?'Friendly':'Indifferent'
 const favourable = (p.reputationTags.includes('MERCIFUL') && f.alignment.moral >= 30)
  || (p.reputationTags.includes('OATHKEEPER') && f.alignment.law >= 30)
 const hasAdv=attitude==='Friendly'||favourable
 const hasDisadv=attitude==='Hostile'||p.reputationTags.includes('OATHBREAKER')
  ||(p.reputationTags.includes('RUTHLESS')&&f.alignment.moral>=30)
 const advantageState=hasAdv===hasDisadv?'Normal':hasAdv?'Advantage':'Disadvantage'
 return {...r,attitude,advantageState} as typeof r
}
export function societyView(g:Game){
 const s=g.society??initial(),p=s.social,i=g.config.locale==='ru-RU'?0:1
 const attitudes={Friendly:['Дружелюбие','Friendly'],Indifferent:['Нейтралитет','Indifferent'],Hostile:['Вражда','Hostile']}
 const groups=factions.map((f,n)=>({id:f.id,name:names[n][i],standing:p.factionStandings[f.id]??0,attitude:attitudes[influence(g,n).attitude][i]}))
 return {...(s.culture?{culture:structuredClone(s.culture)}:{}),code:getAlignmentCode2024(p.playerAlignment),...p.playerAlignment,factions:groups,tags:p.reputationTags.map(k=>tags[k][i]),
  bounty:s.bounty,infamy:s.karma.infamyTags.map(k=>k==='INFAMY_THIEF'?['Пойман на краже','Caught stealing'][i]:k),
  effects:[...new Set(p.pendingConsequences.map(c=>effects[c.type][i]+' · '+names[factions.findIndex(f=>f.id===c.factionId)][i]))]}
}
export function activeAllies(g:Game){
 const ids=g.society?.social.pendingConsequences.filter(c=>c.type==='COMBAT_REINFORCEMENT').map(c=>c.factionId)??[]
 const patron=g.society?.patron
 const allies=[...(patron&&patron!=='merchants'?[patron]:[]),...ids,...g.npcs.filter(n=>n.helped).map(n=>'npc:'+n.id),...(g.equipped.includes('charm')?['order_light']:[])]
 return resolveAllyDeployment2024([...new Set(allies)].filter(id=>!g.supportAllies?.some(a=>a.id===id&&a.dead)))
}
// One commitment per front. A save made during a retreat cannot award supplies twice.
export function supportAtBoss(g:Game){
 const s=g.society
 if(!s?.patron||s.benefitUsed||!g.enemy)return
 s.benefitUsed=true
 const ru=g.config.locale==='ru-RU'
 if(s.patron==='merchants'){
  g.enemy.hp=Math.max(1,Math.floor(g.enemy.hp*0.88))
  g.inventory.potion++
  g.chronicle.push(ru?'Купцы вскрыли слабое место защиты. У противника на 12% меньше здоровья.':'Merchant intelligence reduces starting enemy HP by 12%.')
 }else{
  const light=s.patron==='order_light'
  if(light)g.inventory.potion++
  const ward=light?14:10
  g.tempHP=Math.max(g.tempHP,ward)
  g.chronicle.push(ru?`Союзник прикрывает вас. Временные ХП — ${g.tempHP}.`:`Your ally shields you. Temporary HP: ${g.tempHP}.`)
 }
}
// The kit rounds to whole GP. Apply its hard limits at settlement in copper.
export function settlePrices(p:PriceInput){
 if(!Number.isSafeInteger(p.basePriceGp)||p.basePriceGp<1||p.basePriceGp>Number.MAX_SAFE_INTEGER/130)throw Error('Invalid base price')
 return {buy:Math.max(p.basePriceGp*80,computeMerchantBuyPrice2024(p)*100)/100,
  sell:Math.min(p.basePriceGp*(p.isCrafted?50:65),computeMerchantSellPrice2024(p)*100)/100}
}
export function restPolicy(g:Game){
 return attemptLongRest2024({lastLongRestHour:g.lastLongRest<0?null:0,currentHour:(g.minutes-g.lastLongRest)/60,threatClock:g.clock})
}
export function haggle(g:Game,rollTotal:number){
 const s=g.society??initial()
 return attemptInfluenceHaggle2024({currentHour:(g.minutes-(s.lastHaggle??0))/60,lastHaggleHour:s.lastHaggle===null?null:0,
  haggledThisVisit:s.haggled,npcIntScore:12,attitude:influence(g,1).attitude,rollTotal})
}
const merchantMood=(g:Game)=>influence(g,1).attitude.toLowerCase() as MerchantAttitude
function quote(g:Game){return{buy:campaignMarketQuote(g,'potion','buy',merchantMood(g)),sell:campaignMarketQuote(g,'potion','sell',merchantMood(g))}}
export function marketActions(g:Game):Action[]{
 const s=g.society??initial(),i=g.config.locale==='ru-RU'?0:1
 const a:Action[]=[],add=(id:string,ru:string,en:string,kind:Action['kind'],detail?:string)=>a.push({id:'market:'+id,label:[ru,en][i],kind,detail})
 const {buy,sell}=quote(g),offer=haggle(g,0)
 if(!s.shop){
  add('open','Лавка у причала','Quayside shop','item',`${heroGold(g.hero)} / ${buy} ${['зм','GP'][i]}`)
  return a
 }
 if(s.stock&&heroGold(g.hero)>=buy)add('buy',`Купить зелье · ${buy} зм`,`Buy potion · ${buy} GP`,'item')
 if(g.inventory.potion>0)add('sell',`Продать зелье · ${sell} зм`,`Sell potion · ${sell} GP`,'item')
 for(const key of Object.keys(CAMPAIGN_MARKET)){
  const item=marketDefinition(key as CampaignMarketId)
  const id=key as CampaignMarketId;if(id==='potion')continue
  const price=campaignMarketQuote(g,id,'buy',merchantMood(g)),sale=campaignMarketQuote(g,id,'sell',merchantMood(g))
  if((s.market?.stock[id]??0)>0&&heroGold(g.hero)>=price)add('buy:'+id,`Купить ${item.ru} · ${price} зм`,`Buy ${item.en} · ${price} GP`,'item',item.lb===null?['Вес не указан','Weight unspecified'][i]:`${item.lb} ${['фнт','lb'][i]}`)
  if(canSellMarketItem(g,id))add('sell:'+id,`Продать ${item.ru} · ${sale} зм`,`Sell ${item.en} · ${sale} GP`,'item')
 }
 a.push(...campaignMarketEquipmentActions(g))
 if(offer.allowed)add('haggle','Торговаться','Haggle','social',['Убеждение · СЛ 15','Persuasion · DC 15'][i])
 if(s.stock&&!s.social.resolvedDeedIds.includes('market:theft'))add('steal','Украсть зелье','Steal potion','danger',['Ловкость рук · СЛ 12 · штраф 100 зм','Sleight of Hand · DC 12 · 100 GP bounty'][i])
 add('back','Вернуться на рынок','Return to the market','move')
 return a
}
export function tradeAction(g:Game,id:string,total=0){
 const s=g.society??=initial(),i=g.config.locale==='ru-RU'?0:1
 const say=(ru:string,en:string)=>{g.gm=[ru,en][i];g.chronicle.push(g.gm)}
 const {buy,sell}=quote(g)
 if(id==='market:back'){s.shop=false;return say('Вы возвращаетесь на площадь.','You return to the square.')}
 if(id==='market:open'){
  s.shop=true
  return say(`На прилавке зелий лечения — ${s.stock}. Цена — ${buy} зм. В кошеле ${heroGold(g.hero)} зм.`,`Healing potions in stock: ${s.stock}. Price: ${buy} GP. Your purse holds ${heroGold(g.hero)} GP.`)
 }
 if(id==='market:haggle'){
  const result=haggle(g,total)
  if(!result.allowed)throw Error(result.reason)
  const mode=merchantCheckMode(merchantMood(g)),faces=g.lastRoll?.rawFaces??(g.lastRoll?[g.lastRoll.face]:undefined)
  if(!faces)throw new Error('Barter requires a committed server check')
  const chosen=mode==='disadvantage'?Math.min(...faces):Math.max(...faces)
  const barter=resolveBarter({attitude:merchantMood(g),intelligence:12,nowMinutes:g.minutes,blockedUntilMinutes:s.lastHaggle===null?null:s.lastHaggle+1440,skill:'persuasion',check:{faces,mode,modifier:total-chosen}})
  s.lastHaggle=g.minutes;s.haggled=true;s.discount=barter.status==='success'
  return result.success?say('Торговец уступает в цене до конца визита.','The merchant offers better terms for this visit.'):
   say('Торговец отказывается. Вернитесь в другой раз, не раньше чем через сутки.','The merchant refuses. Return on another visit in at least 24 hours.')
 }
 if(id==='market:steal'){
  const r=resolveMerchantTheft2024(total,12,50)
  if(r.caught){
   s.karma=applyKarmaDelta2024(s.karma,{source:'merchant_theft',encounterId:'market:theft',rawDelta:r.moralKarmaDelta})
   s.social.playerAlignment.moral=s.karma.moralKarma
   s.social.resolvedDeedIds.push('market:theft')
   s.bounty+=r.bountyGp;s.discount=false
   s.social.pendingConsequences.push({type:'NEMESIS_OR_BOUNTY_ESCALATION',sourceDeedId:'market:theft',factionId:'merchants'})
   return say('За запястье хватает стражник. За вашу поимку обещано 100 зм. Торговцы запомнят кражу.','A guard grabs your wrist. There is a 100 GP bounty on your head. The merchants will remember.')
  }
  deed(g,{deedId:'market:theft',category:'CRIME_OR_EXTORTION',targetFactionId:'shadow_guild',magnitude:2,isPublic:false})
  s.stock--;g.inventory.potion++
  return say('Зелье спрятано. Гильдия теней получила знак, стража ничего не заметила.','You pocket the potion. The Shadow Guild gets your signal. The guards saw nothing.')
 }
 if(id.startsWith('market:equip:')){campaignMarketEquip(g,id.slice(13) as EquipmentChange);return say('Снаряжение изменено.','Equipment changed.')}
 const match=/^market:(buy|sell)(?::([a-z-]+))?$/.exec(id)
 if(match){
  if(!s.shop)throw Error('Shop is closed')
  const key=(match[2]??'potion')as CampaignMarketId
  if(!Object.hasOwn(CAMPAIGN_MARKET,key))throw Error('Unknown shop item')
  const r=campaignMarketTrade(g,key,match[1]as'buy'|'sell',merchantMood(g)),item=marketDefinition(key)
  return say(`${match[1]==='buy'?'Куплено':'Продано'}: ${item.ru} · ${r.price} зм.`,`${match[1]==='buy'?'Bought':'Sold'}: ${item.en} · ${r.price} GP.`)
 }
 throw Error('Market action unavailable')
}
