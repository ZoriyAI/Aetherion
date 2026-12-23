import {marketLink} from './catalog-v2/market.ts'
import {srdCatalog,bilingualSrd} from './srd-catalog/runtime.ts'
import {goldToCopper,readHeroPurse,purseCoinCount,spendHeroCopper,creditHeroCopper,spendPurse,heroGold} from './economy-purse.ts';
import {elapseWorldMinutes,type Game} from './game.ts';
import type {ClassGame} from './class-actions.ts';
import type {Action} from './contract.ts';
import {CHARACTER_WEAPONS,characterEquipment,characterArmorClass,validateEquipment,HANDHELD_SUPPLIES,type HeldSupplyId,type CharacterEquipment} from './character-equipment.ts';
import {merchantQuoteGp,trade,type MerchantAttitude} from '../packages/rules-engine/world10.ts';
import {encumbrance2024} from '../packages/rules-engine/journey.ts';

/** SRD5.2 pp91–95,99–100 equipment prices/weights; labels are our summaries. */
export const CAMPAIGN_MARKET={
 potion:{ru:'Зелье лечения',en:'Potion of Healing',cp:5000,lb:.5},
 dagger:{ru:'Кинжал',en:'Dagger',cp:200,lb:1,weapon:'dagger'},
 greatclub:{ru:'Большая дубина',en:'Greatclub',cp:20,lb:10,weapon:'greatclub'},
 sickle:{ru:'Серп',en:'Sickle',cp:100,lb:2,weapon:'sickle'},
 shortsword:{ru:'Короткий меч',en:'Shortsword',cp:1000,lb:2,weapon:'shortsword'},
 longsword:{ru:'Длинный меч',en:'Longsword',cp:1500,lb:3,weapon:'longsword'},
 leather:{ru:'Кожаный доспех',en:'Leather Armor',cp:1000,lb:10,armor:'leather'},
 'chain-mail':{ru:'Кольчуга',en:'Chain Mail',cp:7500,lb:55,armor:'chain-mail'},
 shield:{ru:'Щит',en:'Shield',cp:1000,lb:6},
 lamp:{ru:'Масляная лампа',en:'Lamp',cp:50,lb:1},
 torch:{ru:'Факел',en:'Torch',cp:1,lb:1},
 tinderbox:{ru:'Трутница',en:'Tinderbox',cp:50,lb:1},
 oil:{ru:'Масло, фляга',en:'Oil, Flask',cp:10,lb:1},
 'thieves-tools':{ru:'Воровские инструменты',en:'Thieves’ Tools',cp:2500,lb:1},
 // Identify requires a pearl of this value, even if the merchant accepts less.
 // No listed carried weight for this gem. Preserve that distinction in the load report.
 pearl:{ru:'Жемчужина ценностью 100 зм',en:'Pearl worth 100 GP',cp:10000,lb:null},
} as const;
export type CampaignMarketId=keyof typeof CAMPAIGN_MARKET;
// Stock belongs to the merchant. Base cost and mass come from the exact matched
// record. Incomplete provider fields retain the book values above, never zero.
import {nativeFields} from './srd-mechanics.ts'
export function marketDefinition(id:CampaignMarketId){
 const local=CAMPAIGN_MARKET[id]
 const target=marketLink(id)
 if(!target)return local
 const {slug}=target
 const match=srdCatalog()?.getItemBySlug(slug)
 if(!match||match.data.kind==='magic_item'||match.data.kind!==target.domain)return local
 const native=nativeFields(match.data.kind,slug)
 if(native===null)return local
 const costCp=native?.market?.cp??match.data.costCp,weightLb=native?.market?.lb??match.data.weightLb
 if(costCp!==null&&(!Number.isSafeInteger(costCp)||costCp<=0))throw new RangeError('Invalid SRD market price')
 return {...local,cp:costCp??local.cp,lb:weightLb??local.lb,ru:bilingualSrd()?.getByKey(match.kind+':'+slug)?.nameRu||local.ru,en:match.nameEn}
}
export type CampaignMarketState={held:Partial<Record<CampaignMarketId,number>>;stock:Partial<Record<CampaignMarketId,number>>;baseline?:CharacterEquipment};
const armorLb:Record<string,number>={padded:8,leather:10,'studded-leather':13,hide:12,'chain-shirt':20,'scale-mail':45,breastplate:20,'half-plate':40,'ring-mail':40,'chain-mail':55,splint:60,plate:65};
const weaponLb:Record<string,number>={greataxe:7,greatsword:6,longsword:3,longbow:2,shortbow:2,rapier:2,shortsword:2,quarterstaff:4,spear:3,dagger:1,mace:4,sickle:2,greatclub:10};
const focusLb:Record<string,number>={crystal:1,orb:3,quarterstaff:4,amulet:1,mistletoe:0,lute:2,pouch:2};
const integer=(n:number,label:string)=>{if(!Number.isSafeInteger(n)||n<0)throw new RangeError(label);return n;};
export const marketCopper=goldToCopper;
// A weapon stowed during combat is still carried. Record it once when the
// first merchant establishes the boundary between starting and bought gear.
function startingGear(g:Game){
 const sheet=(g as ClassGame).pilot?.sheet
 if(!sheet)return
 const e=characterEquipment(sheet),saved=g.classCombat
 if(!e.weapon&&saved?.stowedWeapon)Object.assign(e,saved.stowedWeapon)
 if(!e.offhand&&saved?.stowedOffhand)e.offhand=saved.stowedOffhand
 return e
}
export function campaignMarketState(g:Game):CampaignMarketState{
 if(!g.society)throw new Error('Market society is not initialized');
 return g.society.market??={held:{},stock:Object.fromEntries(Object.keys(CAMPAIGN_MARKET).filter(id=>id!=='potion').map(id=>[id,g.society!.stock])),...((g as ClassGame).pilot?{baseline:startingGear(g)}:{})};
}
export function campaignMarketCount(g:Game,id:CampaignMarketId){if(!Object.hasOwn(CAMPAIGN_MARKET,id))throw new RangeError('Unknown market identity');return integer(id==='potion'?g.inventory.potion??0:g.society?.market?.held[id]??0,'Invalid held quantity');}
export function campaignMarketConsume(g:Game,id:CampaignMarketId,quantity=1){
 if(!['potion','torch','oil'].includes(id))throw new RangeError('Item is not consumable');
 integer(quantity,'Invalid consumption');if(quantity<1||campaignMarketCount(g,id)<quantity)throw new RangeError('Insufficient held goods');
 if(id==='potion')g.inventory.potion-=quantity;else campaignMarketState(g).held[id]=campaignMarketCount(g,id)-quantity;
 // Consuming a held copy frees that hand even when more copies remain packed.
 const e=(g as ClassGame).pilot?.sheet.equipment;if(e?.heldItem?.id===id)e.heldItem=null;
}
export function campaignMarketCarrying(g:Game){
 const state=g.society?.market,baseline=state?.baseline??startingGear(g),unknownIds:string[]=['untracked-starting-pack'];
 let gearWeightLb=campaignMarketCount(g,'potion')*(marketDefinition('potion').lb??.5);
 if(baseline){if(baseline.armor)gearWeightLb+=armorLb[baseline.armor];if(baseline.weapon)gearWeightLb+=weaponLb[baseline.weapon];if(baseline.offhand)gearWeightLb+=weaponLb[baseline.offhand];if(baseline.shield)gearWeightLb+=6;if(baseline.material&&!(baseline.material.form==='quarterstaff'&&baseline.weapon==='quarterstaff'))gearWeightLb+=focusLb[baseline.material.form];}
 else if(g.inventory.starterArmor||g.inventory.starterWeapon)unknownIds.push('starting-equipment');
 for(const [id,quantity]of Object.entries(state?.held??{})){if(!Object.hasOwn(CAMPAIGN_MARKET,id))throw new RangeError('Unknown held market identity');const weight=marketDefinition(id as CampaignMarketId).lb,count=integer(quantity!,'Invalid held quantity');if(weight===null){if(count)unknownIds.push(id);}else gearWeightLb+=weight*count;}
 for(const [id,quantity]of Object.entries(g.inventory))if(quantity>0&&!['potion','starterArmor','starterWeapon'].includes(id))unknownIds.push(id);
 const totalCoins=purseCoinCount(readHeroPurse(g.hero));
 return {gearWeightLb,totalCoins,unknownIds,complete:unknownIds.length===0&&totalCoins!==null};
}
export function campaignMarketQuote(g:Game,id:CampaignMarketId,direction:'buy'|'sell',attitude:MerchantAttitude){
 const cp=marketDefinition(id).cp;
 const quoted=merchantQuoteGp({baseGp:cp/100,direction,attitude,blackMarket:false,barterSucceeded:g.society?.discount??false,composition:'additive'});
 // Retain the established campaign v11 floor/ceiling while settling in whole copper.
 return direction==='buy'?Math.max(Math.ceil(cp*.8),Math.ceil(quoted*100-1e-8))/100:Math.min(Math.floor(cp*.65),Math.floor(quoted*100+1e-8))/100;
}
export function campaignMarketTrade(g:Game,id:CampaignMarketId,direction:'buy'|'sell',attitude:MerchantAttitude){
 if(!g.society?.shop||g.enemy||g.pending||g.hero.hp<=0)throw new RangeError('Trade is unavailable');
 const state=campaignMarketState(g),owned=campaignMarketCount(g,id),price=campaignMarketQuote(g,id,direction,attitude),stock=id==='potion'?g.society!.stock:state.stock[id]??0;
 const weight=marketDefinition(id).lb;
 const carriedGear=g.journey?.carry?Math.max(g.journey.carry.gearWeightLb,campaignMarketCarrying(g).gearWeightLb):null;
 const goldCp=marketCopper(heroGold(g.hero)),unitCp=marketCopper(price);
 const result=trade({direction,quantity:1,unitPriceGp:unitCp,goldGp:goldCp,stockQuantity:stock,ownedQuantity:owned});
 if(direction==='buy'){
  const load=campaignMarketCarrying(g);
  // Include actual change mass and the larger evidenced carried-gear manifest.
  const afterPurse=spendPurse(readHeroPurse(g.hero),unitCp);
  if(!encumbrance2024(g.hero.stats.str,Math.max(load.gearWeightLb,g.journey?.carry?.gearWeightLb??0)+(weight??0),purseCoinCount(afterPurse)).pickupAllowed)throw new RangeError('Purchase exceeds carrying capacity');
 }
 if(direction==='sell'&&!canSellMarketItem(g,id))throw new RangeError('Stow equipped goods before selling');
 if(direction==='buy')spendHeroCopper(g.hero,unitCp);else creditHeroCopper(g.hero,unitCp);
 if(g.journey?.carry&&carriedGear!==null&&weight!==null)g.journey.carry.gearWeightLb=carriedGear+weight*(direction==='buy'?1:-1);
 if(id==='potion'){g.society!.stock=result.stockQuantity;g.inventory.potion=result.ownedQuantity;}
 else{state.stock[id]=result.stockQuantity;state.held[id]=result.ownedQuantity;}
 if(direction==='sell'&&g.classCombat){
  // Do not allow a retained draw action to recreate the sold copy.
  let free=availableCopies(g,id)-activeCopies((g as ClassGame).pilot?.sheet.equipment,id)
  if(g.classCombat.stowedWeapon?.weapon===id&&free--<=0)g.classCombat.stowedWeapon=undefined
  if(g.classCombat.stowedOffhand===id&&free<=0)g.classCombat.stowedOffhand=undefined
 }
 return {price,owned:result.ownedQuantity};
}
const secondary=['dagger','sickle','shortsword'] as const
type Secondary=typeof secondary[number]
export type EquipmentChange=CampaignMarketId|'stow'|'stow-offhand'|'doff-armor'|'stow-held-item'|'draw-stowed-weapon'|`hold:${HeldSupplyId}`|`offhand:${Secondary}`
function activeCopies(e:CharacterEquipment|undefined,id:CampaignMarketId){
 return e?Number(id==='shield'&&e.shield)+Number(e.armor===id)+Number(e.weapon===id)+Number(e.offhand===id)+Number(e.heldItem?.id===id):0
}
function marketItemEquipped(g:Game,id:CampaignMarketId){return activeCopies((g as ClassGame).pilot?.sheet.equipment,id)>0}
function availableCopies(g:Game,id:CampaignMarketId){
 return campaignMarketCount(g,id)+activeCopies(g.society?.market?.baseline,id)
}
export function canSellMarketItem(g:Game,id:CampaignMarketId){
 return campaignMarketCount(g,id)>0&&availableCopies(g,id)>activeCopies((g as ClassGame).pilot?.sheet.equipment,id)
}
function checkWeaponTraining(sheet:import('./classes.ts').ClassCharacter,id:CampaignMarketId){
 if(id!=='longsword'&&id!=='shortsword')return
 const trained=sheet.classes.some(c=>['barbarian','fighter','paladin','ranger'].includes(c.classId)||(id==='shortsword'&&['rogue','monk'].includes(c.classId)))
 if(!trained)throw new RangeError('Weapon training is not established')
}
export function campaignMarketEquip(g:Game,id:EquipmentChange){
 if(g.enemy||g.pending||g.hero.hp<=0)throw new RangeError('Equipment change is unavailable');
 const sheet=(g as ClassGame).pilot?.sheet;if(!sheet)throw new RangeError('Equipment requires a character sheet');
 const e=characterEquipment(sheet);let minutes=0;
 if(id==='doff-armor'){minutes=e.armor==='chain-mail'?5:e.armor?1:0;e.armor=null;}
 else if(id==='stow'){e.weapon=null;e.hands=1;e.shield=false;if(e.offhand)e.offhand=null;}
 else if(id==='draw-stowed-weapon'){
  const stored=g.classCombat?.stowedWeapon;if(e.weapon||!stored)throw new RangeError('No stowed weapon');
  const owned=activeCopies(g.society?.market?.baseline,stored.weapon as CampaignMarketId)+(Object.hasOwn(CAMPAIGN_MARKET,stored.weapon)?campaignMarketCount(g,stored.weapon as CampaignMarketId):0);
  if(owned<1)throw new RangeError('Stowed weapon is not owned');
  e.weapon=stored.weapon;e.hands=stored.hands;
  if(e.material?.form==='quarterstaff'&&e.weapon==='quarterstaff')e.material.access='held';
 }
 else if(id==='stow-held-item'){if(!e.heldItem)throw new RangeError('No held item');e.heldItem=null;}
 else if(isHoldChange(id)){
  const item=id.slice(5) as HeldSupplyId;
  if(!HANDHELD_SUPPLIES.includes(item)||campaignMarketCount(g,item)<1)throw new RangeError('Held supply is not owned');
  if(e.heldItem)throw new RangeError('Stow the held item first');
  // A supply never silently displaces an offhand weapon, shield or focus.
  e.heldItem={id:item,hand:!e.weapon?'right':'left'};
 }
 else if(id==='stow-offhand'){if(!e.offhand)throw new RangeError('No offhand weapon');e.offhand=null;}
 else if(isSecondaryChange(id)){
  const second=id.slice(8) as Secondary
  checkWeaponTraining(sheet,second)
  if(availableCopies(g,second)<=Number(e.weapon===second))throw new RangeError('A distinct second weapon is required')
  e.offhand=second
 }
 else{
  if(availableCopies(g,id)<=Number(e.offhand===id))throw new RangeError('Equipment is not held');
  const item=CAMPAIGN_MARKET[id];
  if('weapon'in item){checkWeaponTraining(sheet,id);e.weapon=item.weapon;e.hands=CHARACTER_WEAPONS[item.weapon].grip==='two'?2:1;}
  else if('armor'in item){if(!sheet.armorProficiencies.includes(id==='chain-mail'?'heavy':'light'))throw new RangeError('Armor training required');if(e.armor)throw new RangeError('Doff current armor first');e.armor=item.armor;minutes=id==='chain-mail'?10:1;}
  else if(id==='shield'){if(!sheet.armorProficiencies.includes('shield'))throw new RangeError('Shield training required');e.shield=true;minutes=.1;}
  else throw new RangeError('Item is not wearable equipment');
 }
 validateEquipment(e);
 if(g.classCombat){
  if(e.weapon)g.classCombat.stowedWeapon=undefined
  if(e.offhand)g.classCombat.stowedOffhand=undefined
  if(g.classCombat.stowedOffhand&&availableCopies(g,g.classCombat.stowedOffhand)<=activeCopies(e,g.classCombat.stowedOffhand))g.classCombat.stowedOffhand=undefined
 }
 sheet.equipment=e;g.hero.ac=characterArmorClass(sheet);if(minutes)elapseWorldMinutes(g,minutes);
}
export function campaignMarketInventoryView(g:Game){const ru=g.config.locale==='ru-RU';return Object.entries(g.society?.market?.held??{}).filter(([,q])=>q!>0).map(([key,q])=>{const id=key as CampaignMarketId,item=marketDefinition(id);return{id:'market:'+id,name:(ru?item.ru:item.en)+(q!>1?' ×'+q:''),detail:item.lb===null?(ru?'Вес не указан':'Weight unspecified'):`${item.lb} ${ru?'фнт':'lb'}`,equipped:marketItemEquipped(g,id),actionId:campaignMarketEquipmentActions(g).find(action=>action.id==='market:equip:'+id)?.id};});}
export function campaignMarketEquipmentActions(g:Game):Action[]{
 if(g.enemy||g.pending||g.hero.hp<=0)return[];
 const ru=g.config.locale==='ru-RU',actions:Action[]=[];
 if((g as ClassGame).pilot)for(const id of Object.keys(CAMPAIGN_MARKET)as CampaignMarketId[]){const item=CAMPAIGN_MARKET[id];if(availableCopies(g,id)&&('weapon'in item||'armor'in item||id==='shield')&&!marketItemEquipped(g,id)&&canEquipMarketItem(g,id))actions.push({id:'market:equip:'+id,label:(ru?'Надеть: ':'Equip: ')+(ru?item.ru:item.en),kind:'item'});}
 const equipment=(g as ClassGame).pilot?.sheet.equipment
 if(!equipment?.weapon&&g.classCombat?.stowedWeapon&&canEquipMarketItem(g,'draw-stowed-weapon'))actions.push({id:'market:equip:draw-stowed-weapon',label:ru?'Достать своё оружие':'Draw your stowed weapon',kind:'item'})
 if(equipment?.heldItem)actions.push({id:'market:equip:stow-held-item',label:ru?'Убрать предмет в рюкзак':'Stow held item in pack',kind:'item'})
 if(!equipment?.heldItem)for(const id of HANDHELD_SUPPLIES)if(campaignMarketCount(g,id)>0&&canEquipMarketItem(g,`hold:${id}`))actions.push({id:'market:equip:hold:'+id,label:(ru?'Взять в руку: ':'Hold: ')+(ru?CAMPAIGN_MARKET[id].ru:CAMPAIGN_MARKET[id].en),kind:'item'})
 if(equipment?.offhand)actions.push({id:'market:equip:stow-offhand',label:ru?'Убрать второе оружие':'Stow second weapon',kind:'item'})
 if(equipment?.weapon&&CHARACTER_WEAPONS[equipment.weapon].light&&!equipment.shield){
  for(const id of secondary){
   if(id===equipment.offhand||availableCopies(g,id)<=Number(equipment.weapon===id)||!canEquipMarketItem(g,`offhand:${id}`))continue
   const item=CAMPAIGN_MARKET[id]
   actions.push({id:'market:equip:offhand:'+id,label:ru?'Во вторую руку · '+item.ru:'Second hand · '+item.en,kind:'item'})
  }
 }
 if((g as ClassGame).pilot?.sheet.equipment?.armor)actions.push({id:'market:equip:doff-armor',label:ru?'Снять доспех':'Doff armor',kind:'item'});
 if((g as ClassGame).pilot?.sheet.equipment?.weapon||(g as ClassGame).pilot?.sheet.equipment?.shield)actions.push({id:'market:equip:stow',label:ru?'Убрать оружие и щит':'Stow weapon and shield',kind:'item'});
 return actions;
}

function isHoldChange(id:EquipmentChange):id is `hold:${HeldSupplyId}`{return id.startsWith('hold:')}
function isSecondaryChange(id:EquipmentChange):id is `offhand:${Secondary}`{return secondary.some(key=>id==='offhand:'+key)}
function canEquipMarketItem(g:Game,id:EquipmentChange){const copy=structuredClone(g);try{campaignMarketEquip(copy,id);return true;}catch(error){if(error instanceof RangeError)return false;throw error;}}
