import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {REGISTRY_SHA256, type Domain} from './registry.generated.ts'

const bytes=readFileSync(new URL('../../data/catalog-v2/registry-v2.json',import.meta.url))
if(createHash('sha256').update(bytes).digest('hex')!==REGISTRY_SHA256) throw Error('catalog registry checksum mismatch')
export {REGISTRY_SHA256}
export const registry=JSON.parse(bytes.toString()) as {
 registryVersion:string
 axes:{axis_id:string;allows_multiple:number;is_hierarchical:number}[]
 concepts:{concept_id:string;code:string;axis_id:string;parent:string|null;ru:string;en:string;abbr_ru:string[];abbr_en:string[];syn_ru:string[];syn_en:string[]}[]
 relations_spec:{relation_type:string;acyclic:boolean}[]
}
const normalize=(s:string)=>s.normalize('NFKC').toLowerCase().replaceAll('ё','е').replace(/[^\p{L}\p{N}_-]+/gu,' ').trim()
const lookupDomain: Record<Domain,string>={gear:'equipment',rule_taxonomy:'rule',market_offer:'market',spell:'spell',weapon:'weapon',armor:'armor',monster:'monster',magic_item:'magic_item'}
const scopes=new Map<string,Set<string>>()
for(const c of registry.concepts.filter(c=>c.axis_id==='domain')){
 const domain=lookupDomain[c.code as Domain]
 if(!domain) throw Error('unhandled domain '+c.code)
 // Broad synonyms such as "melee" and "shield" are not unambiguous scope markers.
 for(const word of [c.ru,c.en,...c.abbr_ru,...c.abbr_en]){
  const term=normalize(word)
  const kinds=scopes.get(term)??new Set<string>()
  scopes.set(term,kinds.add(domain))
 }
}
const prefixes=[...scopes.keys()].sort((a,b)=>b.length-a.length)
export function domainPrefix(text:string):{domain:string;target:string}|undefined{
 const query=normalize(text)
 for(const term of prefixes)if(query.startsWith(term+' ')){
  const kinds=scopes.get(term)!
  return kinds.size===1 ? {domain:[...kinds][0],target:query.slice(term.length+1)} : undefined
 }
}
