import {offerTarget} from './runtime.ts'
import {readFileSync} from 'node:fs'
const fallback=JSON.parse(readFileSync(new URL('../../data/catalog-v2/reviewed-links.json',import.meta.url),'utf8'))

/** Price, quantity and ownership are not attributes of an alias. */
export function marketLink(id:string){
 const target=offerTarget(id)
 const links:Record<string,string[]>=fallback
 const key=target?target.entityId:links['market:'+id]?.[0]
 if(!key)return
 const [domain,slug]=key.split(':')
 if(!slug||!['gear','weapon','armor'].includes(domain))throw Error('invalid_trade_offer_domain')
 return {domain,slug,ru:target?.ru,en:target?.en}
}
