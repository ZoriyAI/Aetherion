import {elapseWorldMinutes,type Game} from './game.ts';
import type {ClassGame} from './class-actions.ts';
import type {Action} from './contract.ts';
import {characterEquipment,characterArmorClass,validateEquipment,type CharacterEquipment} from './character-equipment.ts';
import {merchantQuoteGp,trade,type MerchantAttitude} from '../packages/rules-engine/world10.ts';
import {encumbrance2024} from '../packages/rules-engine/journey.ts';

/** SRD5.2 pp91–95,99–100 equipment prices/weights; labels are our summaries. */
export const CAMPAIGN_MARKET={
 potion:{ru:'Зелье лечения',en:'Potion of Healing',cp:5000,lb:.5},
 dagger:{ru:'Кинжал',en:'Dagger',cp:200,lb:1,weapon:'dagger'},
 longsword:{ru:'Длинный меч',en:'Longsword',cp:1500,lb:3,weapon:'longsword'},
 leather:{ru:'Кожаный доспех',en:'Leather Armor',cp:1000,lb:10,armor:'leather'},
 'chain-mail':{ru:'Кольчуга',en:'Chain Mail',cp:7500,lb:55,armor:'chain-mail'},
 shield:{ru:'Щит',en:'Shield',cp:1000,lb:6},
 torch:{ru:'Факел',en:'Torch',cp:1,lb:1},
 tinderbox:{ru:'Трутница',en:'Tinderbox',cp:50,lb:1},
 oil:{ru:'Масло, фляга',en:'Oil, Flask',cp:10,lb:1},
} as const;
export type CampaignMarketId=keyof typeof CAMPAIGN_MARKET;
export type CampaignMarketState={held:Partial<Record<CampaignMarketId,number>>;stock:Partial<Record<CampaignMarketId,number>>;baseline?:CharacterEquipment};
const armorLb:Record<string,number>={padded:8,leather:10,'studded-leather':13,hide:12,'chain-shirt':20,'scale-mail':45,breastplate:20,'half-plate':40,'ring-mail':40,'chain-mail':55,splint:60,plate:65};
const weaponLb:Record<string,number>={greataxe:7,greatsword:6,longsword:3,longbow:2,shortbow:2,rapier:2,shortsword:2,quarterstaff:4,spear:3,dagger:1,mace:4,sickle:2};
const focusLb:Record<string,number>={crystal:1,orb:3,quarterstaff:4,amulet:1,mistletoe:0,lute:2,pouch:2};
const integer=(n:number,label:string)=>{if(!Number.isSafeInteger(n)||n<0)throw new RangeError(label);return n;};
export function marketCopper(gp:number){const cp=Math.round(gp*100);if(!Number.isFinite(gp)||gp<0||!Number.isSafeInteger(cp)||Math.abs(cp/100-gp)>1e-8)throw new RangeError('Gold must have exact copper precision');return cp;}
export function campaignMarketState(g:Game):CampaignMarketState{
 if(!g.society)throw new Error('Market society is not initialized');
 return g.society.market??={held:{},stock:Object.fromEntries(Object.keys(CAMPAIGN_MARKET).filter(id=>id!=='potion').map(id=>[id,g.society!.stock])),...((g as ClassGame).pilot?{baseline:characterEquipment((g as ClassGame).pilot!.sheet)}:{})};
}
export function campaignMarketCount(g:Game,id:CampaignMarketId){if(!Object.hasOwn(CAMPAIGN_MARKET,id))throw new RangeError('Unknown market identity');return integer(id==='potion'?g.inventory.potion??0:g.society?.market?.held[id]??0,'Invalid held quantity');}
export function campaignMarketConsume(g:Game,id:CampaignMarketId,quantity=1){
 if(!['potion','torch','oil'].includes(id))throw new RangeError('Item is not consumable');
 integer(quantity,'Invalid consumption');if(quantity<1||campaignMarketCount(g,id)<quantity)throw new RangeError('Insufficient held goods');
 if(id==='potion')g.inventory.potion-=quantity;else campaignMarketState(g).held[id]=campaignMarketCount(g,id)-quantity;
}
export function campaignMarketCarrying(g:Game){
 const state=g.society?.market,baseline=state?.baseline??((g as ClassGame).pilot?characterEquipment((g as ClassGame).pilot!.sheet):null),unknownIds:string[]=['untracked-starting-pack'];
 let gearWeightLb=campaignMarketCount(g,'potion')*.5;
 if(baseline){if(baseline.armor)gearWeightLb+=armorLb[baseline.armor];if(baseline.weapon)gearWeightLb+=weaponLb[baseline.weapon];if(baseline.shield)gearWeightLb+=6;if(baseline.material&&!(baseline.material.form==='quarterstaff'&&baseline.weapon==='quarterstaff'))gearWeightLb+=focusLb[baseline.material.form];}
 else if(g.inventory.starterArmor||g.inventory.starterWeapon)unknownIds.push('starting-equipment');
 for(const [id,quantity]of Object.entries(state?.held??{})){if(!Object.hasOwn(CAMPAIGN_MARKET,id))throw new RangeError('Unknown held market identity');gearWeightLb+=CAMPAIGN_MARKET[id as CampaignMarketId].lb*integer(quantity!,'Invalid held quantity');}
 for(const [id,quantity]of Object.entries(g.inventory))if(quantity>0&&!['potion','starterArmor','starterWeapon'].includes(id))unknownIds.push(id);
 const totalCoins=(g as Game&{journey?:{carry?:{totalCoins:number}}}).journey?.carry?.totalCoins??null;
 return {gearWeightLb,totalCoins,unknownIds,complete:unknownIds.length===0&&totalCoins!==null};
}
export function campaignMarketQuote(g:Game,id:CampaignMarketId,direction:'buy'|'sell',attitude:MerchantAttitude){
 const cp=CAMPAIGN_MARKET[id].cp;
 const quoted=merchantQuoteGp({baseGp:cp/100,direction,attitude,blackMarket:false,barterSucceeded:g.society?.discount??false,composition:'additive'});
 // Retain the established campaign v11 floor/ceiling while settling in whole copper.
 return direction==='buy'?Math.max(Math.ceil(cp*.8),Math.ceil(quoted*100-1e-8))/100:Math.min(Math.floor(cp*.65),Math.floor(quoted*100+1e-8))/100;
}
export function campaignMarketTrade(g:Game,id:CampaignMarketId,direction:'buy'|'sell',attitude:MerchantAttitude){
 if(!g.society?.shop||g.enemy||g.pending||g.hero.hp<=0)throw new RangeError('Trade is unavailable');
 const state=campaignMarketState(g),owned=campaignMarketCount(g,id),price=campaignMarketQuote(g,id,direction,attitude),stock=id==='potion'?g.society!.stock:state.stock[id]??0;
 const goldCp=marketCopper(g.hero.gold),unitCp=marketCopper(price);
 const result=trade({direction,quantity:1,unitPriceGp:unitCp,goldGp:goldCp,stockQuantity:stock,ownedQuantity:owned});
 if(direction==='buy'){
  const load=campaignMarketCarrying(g);
  // Reject known overload; absent denominations remain explicitly unknown in the projection.
  if(!encumbrance2024(g.hero.stats.str,load.gearWeightLb+CAMPAIGN_MARKET[id].lb,load.totalCoins??0).pickupAllowed)throw new RangeError('Purchase exceeds carrying capacity');
 }
 if(direction==='sell'&&id!=='potion'&&marketItemEquipped(g,id))throw new RangeError('Stow equipped goods before selling');
 g.hero.gold=result.goldGp/100;
 if(id==='potion'){g.society!.stock=result.stockQuantity;g.inventory.potion=result.ownedQuantity;}
 else{state.stock[id]=result.stockQuantity;state.held[id]=result.ownedQuantity;}
 return {price,owned:result.ownedQuantity};
}
function marketItemEquipped(g:Game,id:CampaignMarketId){const e=(g as ClassGame).pilot?.sheet.equipment;if(!e)return false;return id==='shield'?e.shield:e.weapon===id||e.armor===id;}
export function campaignMarketEquip(g:Game,id:CampaignMarketId|'stow'|'doff-armor'){
 if(g.enemy||g.pending||g.hero.hp<=0)throw new RangeError('Equipment change is unavailable');
 const sheet=(g as ClassGame).pilot?.sheet;if(!sheet)throw new RangeError('Equipment requires a character sheet');
 const e=characterEquipment(sheet);let minutes=0;
 if(id==='doff-armor'){minutes=e.armor==='chain-mail'?5:e.armor?1:0;e.armor=null;}
 else if(id==='stow'){e.weapon=null;e.hands=1;e.shield=false;}
 else{
  if(!campaignMarketCount(g,id))throw new RangeError('Equipment is not held');
  const item=CAMPAIGN_MARKET[id];
  if('weapon'in item){if(item.weapon==='longsword'&&!sheet.classes.some(c=>['barbarian','fighter','paladin','ranger'].includes(c.classId)))throw new RangeError('Longsword training is not established');e.weapon=item.weapon;e.hands=1;}
  else if('armor'in item){if(!sheet.armorProficiencies.includes(id==='chain-mail'?'heavy':'light'))throw new RangeError('Armor training required');if(e.armor)throw new RangeError('Doff current armor first');e.armor=item.armor;minutes=id==='chain-mail'?10:1;}
  else if(id==='shield'){if(!sheet.armorProficiencies.includes('shield'))throw new RangeError('Shield training required');e.shield=true;minutes=.1;}
  else throw new RangeError('Item is not wearable equipment');
 }
 validateEquipment(e);sheet.equipment=e;g.hero.ac=characterArmorClass(sheet);if(minutes)elapseWorldMinutes(g,minutes);
}
export function campaignMarketInventoryView(g:Game){const ru=g.config.locale==='ru-RU';return Object.entries(g.society?.market?.held??{}).filter(([,q])=>q!>0).map(([key,q])=>{const id=key as CampaignMarketId,item=CAMPAIGN_MARKET[id];return{id:'market:'+id,name:(ru?item.ru:item.en)+(q!>1?' ×'+q:''),detail:`${item.lb} ${ru?'фнт':'lb'}`,equipped:marketItemEquipped(g,id),actionId:campaignMarketEquipmentActions(g).find(action=>action.id==='market:equip:'+id)?.id};});}
export function campaignMarketEquipmentActions(g:Game):Action[]{
 if(g.enemy||g.pending||g.hero.hp<=0)return[];
 const ru=g.config.locale==='ru-RU',actions:Action[]=[];
 if((g as ClassGame).pilot)for(const id of Object.keys(CAMPAIGN_MARKET)as CampaignMarketId[]){const item=CAMPAIGN_MARKET[id];if(campaignMarketCount(g,id)&&('weapon'in item||'armor'in item||id==='shield')&&!marketItemEquipped(g,id)&&canEquipMarketItem(g,id))actions.push({id:'market:equip:'+id,label:(ru?'Надеть: ':'Equip: ')+(ru?item.ru:item.en),kind:'item'});}
 if((g as ClassGame).pilot?.sheet.equipment?.armor)actions.push({id:'market:equip:doff-armor',label:ru?'Снять доспех':'Doff armor',kind:'item'});
 if((g as ClassGame).pilot?.sheet.equipment?.weapon||(g as ClassGame).pilot?.sheet.equipment?.shield)actions.push({id:'market:equip:stow',label:ru?'Убрать оружие и щит':'Stow weapon and shield',kind:'item'});
 return actions;
}

function canEquipMarketItem(g:Game,id:CampaignMarketId){const copy=structuredClone(g);try{campaignMarketEquip(copy,id);return true;}catch(error){if(error instanceof RangeError)return false;throw error;}}
