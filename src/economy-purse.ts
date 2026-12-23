/** PHB 2024 coin denominations. All settlement arithmetic is exact integer copper.
 * Legacy scalar saves lack composition: migrate ONCE by descending pp/gp/ep/sp/cp
 * exact change, recording that policy. Existing purse composition is never normalized on load.
 */
export type Purse2024={cp:number;sp:number;ep:number;gp:number;pp:number}
export type PurseMigration={source:'legacy-gold';policy:'descending-exact-change-v1';totalCp:number}
export type PurseHero={gold:number;purse?:Purse2024;purseMigration?:PurseMigration}
const denominations=['pp','gp','ep','sp','cp'] as const
const values:Record<keyof Purse2024,number>={cp:1,sp:10,ep:50,gp:100,pp:1000}
const empty=():Purse2024=>({cp:0,sp:0,ep:0,gp:0,pp:0})
const quantity=(n:number,label:string)=>{if(!Number.isSafeInteger(n)||n<0)throw new RangeError(label+' must be a nonnegative safe integer');return n}
export function goldToCopper(gp:number){
 const cp=Math.round(gp*100)
 if(!Number.isFinite(gp)||gp<0||!Number.isSafeInteger(cp)||Math.abs(cp/100-gp)>1e-8)throw new RangeError('Gold must have exact copper precision')
 return cp
}
export function validatePurse(p:Purse2024):void{
 if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).some(k=>!Object.hasOwn(values,k)))throw new RangeError('Invalid purse')
 for(const d of denominations)quantity(p[d],'Coin count')
 const total=denominations.reduce((sum,d)=>sum+BigInt(p[d])*BigInt(values[d]),0n)
 if(total>BigInt(Number.MAX_SAFE_INTEGER))throw new RangeError('Purse copper total exceeds exact arithmetic')
}
export function purseToCopper(p:Purse2024){validatePurse(p);return denominations.reduce((n,d)=>n+p[d]*values[d],0)}
export function purseCoinCount(p:Purse2024){validatePurse(p);return denominations.reduce((n,d)=>n+p[d],0)}
export function purseWeightLb(p:Purse2024){return purseCoinCount(p)/50}
export function copperToPurse(cp:number):Purse2024{
 let remaining=quantity(cp,'Copper amount');const result=empty()
 for(const d of denominations){result[d]=Math.floor(remaining/values[d]);remaining-=result[d]*values[d]}
 return result
}
export function creditPurse(p:Purse2024,coins:Purse2024):Purse2024{
 validatePurse(p);validatePurse(coins)
 const result=Object.fromEntries(denominations.map(d=>[d,p[d]+coins[d]])) as Purse2024
 validatePurse(result);return result
}
/** Spend existing large coins without exchanging them needlessly. If exact coins run
 * out, break the smallest available larger coin and receive exact canonical change.
 * This is deterministic merchant change policy, not a claim about historical composition.
 */
export function spendPurse(p:Purse2024,costCp:number):Purse2024{
 validatePurse(p);let remaining=quantity(costCp,'Cost')
 if(purseToCopper(p)<remaining)throw new RangeError('Insufficient money')
 let result={...p}
 for(const d of denominations){const spent=Math.min(result[d],Math.floor(remaining/values[d]));result[d]-=spent;remaining-=spent*values[d]}
 if(remaining){
  const coin=[...denominations].reverse().find(d=>result[d]>0&&values[d]>remaining)
  if(!coin)throw new RangeError('Exact change unavailable')
  result[coin]--;result=creditPurse(result,copperToPurse(values[coin]-remaining))
 }
 validatePurse(result);return result
}
const installed=new WeakSet<object>()
/** Reattach the computed compatibility projection after JSON or structuredClone.
 * A saved purse is authoritative even when an old saved gold projection disagrees.
 */
export function ensureHeroPurse<T extends PurseHero>(hero:T):T&{purse:Purse2024}{
 if(installed.has(hero)){validatePurse(hero.purse!);return hero as T&{purse:Purse2024}}
 if(hero.purse){validatePurse(hero.purse)}
 else{
  const totalCp=goldToCopper(hero.gold);hero.purse=copperToPurse(totalCp)
  hero.purseMigration={source:'legacy-gold',policy:'descending-exact-change-v1',totalCp}
 }
 Object.defineProperty(hero,'gold',{enumerable:true,configurable:true,
  get(){return purseToCopper(hero.purse!)/100},
  // Backward-compatible direct assignments are exact deltas, never a second balance.
  // Production economic events use the explicit APIs below.
  set(value:number){const next=goldToCopper(value),current=purseToCopper(hero.purse!);hero.purse=next<current?spendPurse(hero.purse!,current-next):creditPurse(hero.purse!,copperToPurse(next-current))}
 })
 installed.add(hero);return hero as T&{purse:Purse2024}
}
export function readHeroPurse(hero:PurseHero):Purse2024{
 if(hero.purse){validatePurse(hero.purse);return {...hero.purse}}
 return copperToPurse(goldToCopper(hero.gold))
}
export function setHeroPurse(hero:PurseHero,purse:Purse2024){validatePurse(purse);ensureHeroPurse(hero);hero.purse={...purse}}
export function spendHeroCopper(hero:PurseHero,costCp:number){const current=readHeroPurse(hero),next=spendPurse(current,costCp);ensureHeroPurse(hero);hero.purse=next}
export function creditHeroCoins(hero:PurseHero,coins:Purse2024){const current=readHeroPurse(hero),next=creditPurse(current,coins);ensureHeroPurse(hero);hero.purse=next}
export function creditHeroCopper(hero:PurseHero,amountCp:number){creditHeroCoins(hero,copperToPurse(amountCp))}
export function heroGold(hero:PurseHero){return purseToCopper(readHeroPurse(hero))/100}
export function purseView(hero:PurseHero){
 const denominations=readHeroPurse(hero)
 return {totalCp:purseToCopper(denominations),denominations,coinCount:purseCoinCount(denominations),weightLb:purseWeightLb(denominations),
  migration:hero.purseMigration?{...hero.purseMigration}:hero.purse?null:{source:'legacy-gold' as const,policy:'descending-exact-change-v1' as const,totalCp:goldToCopper(hero.gold)}}
}
