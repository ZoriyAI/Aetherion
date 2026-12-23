import {marketLink} from './catalog-v2/market.ts'
import {purseView,ensureHeroPurse} from './economy-purse.ts'
import {advance,type RNG} from './game.ts'
import type {Action} from './contract.ts'
import {enterMarket,marketActions,tradeAction,influence} from './society.ts'
import {CAMPAIGN_MARKET,campaignMarketEquipmentActions,campaignMarketCount,campaignMarketEquip,campaignMarketQuote,campaignMarketTrade,marketCopper,type CampaignMarketState,type CampaignMarketId} from './campaign-market.ts'
import {characterEquipment,HANDHELD_SUPPLIES,type HeldSupplyId,type WeaponId,CHARACTER_WEAPONS} from './character-equipment.ts'
import {weaponName} from './party-mastery.ts'
import {ensureClassCombat} from './class-actions.ts'
import type {Session} from './session.ts'
import type {Scene} from './table-scene.ts'
import type {TableIntentProposal} from './table-intent.ts'
import {hasIntentNegation} from './intent-language.ts'

export type TableStock={potions:number,goods:CampaignMarketState['stock']}
const merchant=(s:Scene)=>s.campaign?.graph.nodes.find(n=>n.id===s.campaign!.current&&n.role==='market')
const text=(s:Scene,ru:string,en:string)=>s.config.locale==='ru-RU'?ru:en
const mood=(g:Session)=>influence(g,1).attitude.toLowerCase() as 'friendly'|'indifferent'|'hostile'
const itemName=(s:Scene,id:CampaignMarketId)=>s.config.locale==='ru-RU'?CAMPAIGN_MARKET[id].ru:CAMPAIGN_MARKET[id].en
const buyId=(id:CampaignMarketId)=>id==='potion'?'market:buy':'market:buy:'+id
function previewActor(s:Scene,id:string){
 const actor=structuredClone(s.actors[id]),node=merchant(s),stock=node&&s.campaign?.markets?.[node.id]
 ensureHeroPurse(actor.hero)
 if(stock&&actor.society?.market){actor.society.stock=stock.potions;actor.society.market.stock={...stock.goods}}
 return actor
}
function purchase(g:Session,id:CampaignMarketId,hand:boolean){
 campaignMarketTrade(g,id,'buy',mood(g))
 if(!hand)return
 if(!HANDHELD_SUPPLIES.includes(id as HeldSupplyId))throw new RangeError('This purchase requires a separate equipment choice')
 const e=characterEquipment(g.pilot!.sheet)
 if(e.heldItem||e.offhand)throw new RangeError('Stow the held item or second weapon first')
 if(e.weapon){
  ensureClassCombat(g).stowedWeapon={weapon:e.weapon,hands:e.hands}
  if(e.material?.form==='quarterstaff'&&e.weapon==='quarterstaff')e.material.access='carried'
  e.weapon=null;e.hands=1
 }
 g.pilot!.sheet.equipment=e
 campaignMarketEquip(g,`hold:${id as HeldSupplyId}`)
}
function admitted(s:Scene,id:string,action:string){
 const g=previewActor(s,id),route=/^market:buy-(pack|hand):([a-z-]+)$/.exec(action)
 try{
  if(route)purchase(g,route[2] as CampaignMarketId,route[1]==='hand')
  else tradeAction(g,action)
  return true
 }catch(error){if(error instanceof RangeError)return false;throw error}
}

// The table owns stock. Only the acting player receives executable decisions.
export function tableMarketActions(s:Scene,id:string):Action[]{
 const actor=s.actors[id]
 if(!actor||s.phase!=='explore'||actor.hero.hp<=0||s.floor!==id||s.proposal||s.shared?.plans.length||actor.campaignRituals?.casting)return []
 const node=merchant(s)
 if(!node)return actor.society?.market?campaignMarketEquipmentActions(actor):[]
 if(!actor.society?.shop)return [{id:'market:open',label:text(s,'Посмотреть товары','Browse goods'),kind:'item'},...(actor.society?.market?campaignMarketEquipmentActions(actor):[])]
 const preview=previewActor(s,id)
 if(!s.campaign!.markets?.[node.id]||!preview.society?.market)return []
 const actions=marketActions(preview).filter(a=>a.id!=='market:haggle'&&a.id!=='market:steal'&&admitted(s,id,a.id))
 for(const key of Object.keys(CAMPAIGN_MARKET) as CampaignMarketId[]){
  if(!actions.some(a=>a.id===buyId(key)))continue
  const price=marketCopper(campaignMarketQuote(preview,key,'buy',mood(preview)))/100
  actions.push({id:'market:buy-pack:'+key,label:text(s,`Купить ${itemName(s,key)} → в рюкзак · ${price} зм`,`Buy ${itemName(s,key)} → pack · ${price} GP`),kind:'item'})
  if(HANDHELD_SUPPLIES.includes(key as HeldSupplyId)&&admitted(s,id,'market:buy-hand:'+key))actions.push({id:'market:buy-hand:'+key,label:preview.pilot!.sheet.equipment?.weapon?text(s,`Убрать оружие и взять ${itemName(s,key)} в руку · ${price} зм`,`Stow weapon and buy ${itemName(s,key)} to hand · ${price} GP`):text(s,`Купить ${itemName(s,key)} → в руку · ${price} зм`,`Buy ${itemName(s,key)} → hand · ${price} GP`),kind:'item',detail:text(s,'Щит и другие предметы сохраняются.','Keep the shield and other held objects.')})
 }
 return actions
}

export function actTableMarket(s:Scene,id:string,action:string,rng:RNG):string{
 if(!tableMarketActions(s,id).some(a=>a.id===action))throw new RangeError('Unavailable market action')
 const actor=structuredClone(s.actors[id]),before=actor.minutes,node=merchant(s)
 ensureHeroPurse(actor.hero)
 let updatedStock:TableStock|undefined
 if(action.startsWith('market:equip:'))tradeAction(actor,action)
 else{
  if(!node||!s.campaign)throw new RangeError('No merchant here')
  const stock=s.campaign.markets?.[node.id]
  if(action==='market:open')enterMarket(actor,()=>stock?stock.potions-1:rng(1,4))
  const shop=actor.society!
  if(!shop.market)throw new RangeError('Merchant inventory unavailable')
  if(stock){shop.stock=stock.potions;shop.market.stock={...stock.goods}}
  const route=/^market:buy-(pack|hand):([a-z-]+)$/.exec(action)
  if(route){
   const key=route[2] as CampaignMarketId
   purchase(actor,key,route[1]==='hand')
   actor.gm=text(s,`Куплено: ${itemName(s,key)}.`,`Bought: ${itemName(s,key)}.`)
   actor.chronicle.push(actor.gm)
  }else tradeAction(actor,action)
  updatedStock={potions:shop.stock,goods:{...shop.market.stock}}
 }
 const elapsed=actor.minutes-before
 const others=elapsed>0?Object.entries(s.actors).filter(([p])=>p!==id).map(([p,g])=>{
  const next=structuredClone(g);advance(next,elapsed,0,rng);return [p,next] as const
 }):[]
 for(const [p,g] of others)s.actors[p]=g
 if(updatedStock&&node&&s.campaign){s.campaign.markets??={};s.campaign.markets[node.id]=updatedStock}
 if(elapsed>0&&s.campaign)s.campaign.elapsedMinutes=(s.campaign.elapsedMinutes??0)+elapsed
 s.actors[id]=actor
 return action==='market:open'?text(s,'Торговец показывает товары.','The merchant displays the goods.'):actor.gm
}

/** Pure allowlisted projection. Supply viewerId only after authenticating the private seat. */
export function tableMarketView(s:Scene,viewerId?:string){
 const node=merchant(s),stock=node&&s.campaign?.markets?.[node.id]
 if(!node||!stock||s.phase!=='explore')return undefined
 const quoting=s.actors[s.floor]
 const publicView={state:'merchant' as const,nodeId:node.id,title:s.config.locale==='ru-RU'?node.name.ru:node.name.en,
  stock:(Object.keys(CAMPAIGN_MARKET) as CampaignMarketId[]).map(id=>({id,name:itemName(s,id),quantity:id==='potion'?stock.potions:stock.goods[id]??null,
   buyPriceCp:quoting?marketCopper(campaignMarketQuote(quoting,id,'buy',mood(quoting))):null}))}
 const actor=viewerId?s.actors[viewerId]:undefined
 if(!actor)return publicView
 const e=characterEquipment(actor.pilot!.sheet),hands:{right:{id:string,name:string}|null,left:{id:string,name:string}|null}={right:null,left:null}
 const named=(id:string)=>({id,name:Object.hasOwn(CAMPAIGN_MARKET,id)?itemName(s,id as CampaignMarketId):Object.hasOwn(CHARACTER_WEAPONS,id)?weaponName(actor,id as WeaponId):id})
 if(e.weapon){hands.right=named(e.weapon);if(e.hands===2)hands.left=named(e.weapon)}
 if(e.shield)hands.left=named('shield')
 if(e.offhand)hands.left=named(e.offhand)
 if(e.heldItem){if(campaignMarketCount(actor,e.heldItem.id)<1)throw new RangeError('Held supply is not owned');hands[e.heldItem.hand]=named(e.heldItem.id)}
 if(e.material?.access==='held'&&!(e.material.form==='quarterstaff'&&e.weapon==='quarterstaff'))hands[hands.right?'left':'right']={id:e.material.kind,name:s.config.worldRoster?.lexicon.find(x=>x.canonicalId==='item:'+e.material!.kind.replaceAll('-','_'))?.diegeticName??text(s,'Фокус или мешочек компонентов','Focus or component pouch')}
 const inventory=(Object.keys(CAMPAIGN_MARKET) as CampaignMarketId[]).flatMap(id=>{
  const quantity=campaignMarketCount(actor,id)
  return quantity?[{id,name:itemName(s,id),quantity,inHand:e.heldItem?.id===id}]:[]
 })
 return {...publicView,private:{playerId:viewerId!,active:s.floor===viewerId,purse:purseView(actor.hero),hands,inventory,
  offers:publicView.stock.map(item=>({...item,buyPriceCp:marketCopper(campaignMarketQuote(actor,item.id,'buy',mood(actor)))})),
  actions:tableMarketActions(s,viewerId!).map(a=>({...a}))}}
}

const tradeName=(value:string)=>value.normalize('NFKC').toLowerCase().replaceAll('ё','е').replace(/[’']/gu,'').replace(/[,\s]+/gu,' ').trim()
function namedOffer(label:string,actions:Action[],prefix:string){
 const matches=new Set<CampaignMarketId>()
 for(const a of actions){
  const id=a.id===prefix?'potion':a.id.startsWith(prefix+':')?a.id.slice(prefix.length+1):''
  if(!id||!Object.hasOwn(CAMPAIGN_MARKET,id))continue
  const key=id as CampaignMarketId,base=CAMPAIGN_MARKET[key],link=marketLink(key)
  const names=[base.ru,base.en,link?.ru,link?.en,key==='potion'?'potion':undefined]
  // Regular accusative forms of feminine nouns and adjectives.
  names.push(base.ru.replace(/ая(?= |$)/gu,'ую').replace(/а(?= |$)/gu,'у'))
  if(names.some(n=>n&&tradeName(n)===tradeName(label)))matches.add(key)
 }
 return matches.size===1?[...matches][0]:undefined
}
export function tableTradeProposal(s:Scene,id:string,line:string):TableIntentProposal|undefined{
 const value=line.toLowerCase().replace(/ё/g,'е').trim().replace(/[.!]+$/u,'')
 const actions=tableMarketActions(s,id)
 const match=/^(?:я |i )?(покупаю|купить|продаю|продать|buy|sell) (?:a |the )?(.+?)(?: (в рюкзак|в руку|to (?:my )?pack|to (?:my )?hand))?$/u.exec(value)
 const open=/^(?:покажи товары|посмотреть товары|открываю лавку|browse goods|show (?:me )?the goods|open (?:the )?shop)$/u.test(value)
 if(!match&&!open&&!/(?:покупаю|продаю|купить|продать|лавку|\bbuy\b|\bsell\b|\bopen (?:the )?shop\b)/u.test(value))return
 const verb=match&&/^(покупаю|купить|buy)$/u.test(match[1])?'buy':'sell'
 const destination=match?.[3]
 const prefix=destination&&verb==='buy'?'market:buy-'+(/руку|hand/u.test(destination)?'hand':'pack'):'market:'+verb
 const item=match&&namedOffer(match[2],actions,prefix)
 const key=open?'market:open':item?destination&&verb==='buy'?'market:buy-'+(/руку|hand/u.test(destination)?'hand':'pack')+':'+item:'market:'+verb+(item==='potion'?'':':'+item):null
 const selected=destination&&verb!=='buy'?undefined:actions.find(a=>a.id===key)
 if(!selected||hasIntentNegation(line)||/[?？]/u.test(line))return {clarification:text(s,'Назовите одно доступное действие и товар.','Name one available transaction and item.')}
 return {action:selected.id,stake:selected.label}
}
