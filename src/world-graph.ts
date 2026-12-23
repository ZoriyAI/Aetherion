import {z} from 'zod'
import type {Config,WorldGraph,WorldSeed} from './contract.ts'
import {affirmativeIntentText} from './intent-language.ts'

export type AuthoredFootRoute={normalMinutes:number;mode:'foot';provenance:{kind:'server-authored';policy:'local-foot-links-v1'}}
/** New-world content authoring, never a migration or a measurement of an old map.
 * The local planner places its ordinary sites half an hour apart on foot.
 * Interplanetary travel and nonstandard gravity require their own authored data. */
export function authorLocalFootRoutes(config:Config,graph:WorldGraph):Record<string,AuthoredFootRoute>{
 const intent=(`${config.setting} ${affirmativeIntentText(config.worldPrompt)}`).toLowerCase()
 if(config.gravityG!==undefined&&config.gravityG!==1||/косм|орбит|межпланет|spaceship|\bspace\b|orbital|interplanetary|sci-fi|\bscifi\b/u.test(intent))return {}
 return Object.fromEntries(graph.nodes.flatMap(node=>node.links.map(target=>[node.id+':'+target,{normalMinutes:30,mode:'foot',provenance:{kind:'server-authored',policy:'local-foot-links-v1'}}])))
}

/** Stable mechanical landmarks are save-compatible; topology and branch content are world data. */
export const WORLD_ROLES=['harbor','archive','market','forge','observatory','sanctuary','spire'] as const
const localized=z.strictObject({ru:z.string().trim().min(1).max(600),en:z.string().trim().min(1).max(600)})
const identity=z.string().regex(/^[a-z][a-z0-9-]{0,79}$/)
// Strict data boundary for generated cover. No executable actions, token
// overrides, arbitrary defense bonuses or client-selected exclusions.
const coord=z.number().int().min(-500).max(500).multipleOf(5)
const extent=z.number().int().min(5).max(100).multipleOf(5)
const terrainSchema=z.strictObject({
 distanceMetric:z.enum(['grid_5ft','euclidean']).optional(),
 obstacles:z.array(z.strictObject({
  id:identity.refine(key=>key!=='constructor'&&key!=='prototype'),
  kind:z.enum(['pillar','wall','low_wall','arrow_slit','barricade']),
  x:coord,y:coord,z:coord.optional(),widthFt:extent,heightFt:extent,verticalHeightFt:extent.optional(),
  cover:z.enum(['half','three_quarters','total'])
 })).max(64).refine(rows=>new Set(rows.map(o=>o.id)).size===rows.length)
})
const graphShape=z.strictObject({start:identity,nodes:z.array(z.strictObject({
 terrain:terrainSchema.optional(),lighting:z.enum(['bright','dim','darkness']).optional(),id:identity,role:z.enum([...WORLD_ROLES,'branch']),links:z.array(identity).min(1).max(48),
 name:localized,desc:localized,secret:localized,poi:localized
})).min(WORLD_ROLES.length).max(48)})

/** Never accept engine state, statistics, actions, dangling paths or one-way softlocks from a model. */
export function validateWorldGraph(input:unknown):WorldGraph {
 const graph=graphShape.parse(input)
 const ids=new Set(graph.nodes.map(n=>n.id))
 if(ids.size!==graph.nodes.length||graph.start!=='harbor')throw new Error('Invalid world graph identities')
 for(const role of WORLD_ROLES)if(graph.nodes.filter(n=>n.role===role&&n.id===role).length!==1||graph.nodes.filter(n=>n.role===role).length!==1)throw new Error('Missing or duplicate world landmark')
 if(graph.nodes.some(n=>n.role==='branch'&&WORLD_ROLES.includes(n.id as typeof WORLD_ROLES[number])||n.links.includes(n.id)||new Set(n.links).size!==n.links.length||n.links.some(id=>!ids.has(id))))throw new Error('Invalid world graph links')
 if(graph.nodes.find(n=>n.id===graph.start)!.links.filter(id=>id!=='spire').length<3)throw new Error('World opening requires three independent leads')
 for(const start of ids){
  const reached=new Set([start])
  for(const id of reached)for(const next of graph.nodes.find(n=>n.id===id)!.links)reached.add(next)
  if(reached.size!==ids.size)throw new Error('Disconnected world graph')
 }
 return structuredClone(graph)
}

/** Deterministic local planning is explicit and does not claim inference or translation. */
export function localWorldGraph(config:Config,seed:WorldSeed):WorldGraph {
 const premise=config.worldPrompt.trim()
 const fingerprint=Array.from([config.setting,config.scope,config.tone,premise,...config.laws||[]].join('|')).reduce((n,c,i)=>(n+c.codePointAt(0)!*(i+1))%1000003,0)
 const nodes=WORLD_ROLES.map(id=>({id,role:id,links:[] as string[],...structuredClone(seed.nodes[id])})) as WorldGraph['nodes']
 const byId=(id:string)=>nodes.find(n=>n.id===id)!
 const connect=(left:string,right:string)=>{for(const [a,b] of [[left,right],[right,left]])if(!byId(a).links.includes(b))byId(a).links.push(b)}
 const middle=[...WORLD_ROLES.slice(1,-1)]
 // The declared premise chooses ordering; no randomness is consumed from combat or replay.
 for(let i=middle.length-1;i>0;i--){const j=(fingerprint+i*17)%(i+1);[middle[i],middle[j]]=[middle[j],middle[i]]}
 const route=['harbor',...middle,'spire']
 for(let i=1;i<route.length;i++)connect(route[i-1],route[i])
 connect('harbor','archive');connect('harbor','market');connect('harbor','forge');connect('sanctuary','spire')
 const fragments=premise.split(/[.!?;\n]+/u).map(s=>s.trim()).filter(Boolean)
 const count=config.scope==='oneshot'?1:2+fingerprint%4
 for(let i=0;i<count;i++){
  const fragment=config.worldFirst?undefined:fragments[i%Math.max(1,fragments.length)]?.slice(0,100)
  const parent=middle[(fingerprint+i)%middle.length]
  const other=middle[(fingerprint+i+1)%middle.length]
  const id=`branch-${fingerprint.toString(36)}-${i+1}`
  const roleName=seed.nodes[parent].name
  nodes.push({id,role:'branch',links:[],name:{ru:`Окрестности: ${roleName.ru} · ${i+1}`,en:`Beyond ${roleName.en} · ${i+1}`},
   desc:{ru:`Ответвление у места «${roleName.ru}» открывает второй путь. ${fragment&&/[а-яё]/i.test(fragment)?`Замысел: «${fragment}». `:''}Исследуйте оставленные свидетельства.`,en:`A branch near ${roleName.en} opens another route. ${fragment&&/[a-z]/i.test(fragment)?`Premise: “${fragment}”. `:''}Examine the evidence left here.`},
   secret:{ru:`Обход соединяет «${roleName.ru}» и «${seed.nodes[other].name.ru}». ${seed.nodes[parent].secret.ru}`,en:`A bypass connects ${roleName.en} with ${seed.nodes[other].name.en}. ${seed.nodes[parent].secret.en}`},
   poi:{ru:'Свидетельства на обходном пути',en:'Evidence along the bypass'}})
  connect(parent,id);connect(id,other)
 }
 return validateWorldGraph({start:'harbor',nodes})
}

export function graphRespectsBoundaries(graph:WorldGraph,config:Config):boolean {
 const normalize=(s:string)=>s.toLocaleLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim()
 const excluded=[config.lines,config.veils].flatMap(s=>s.split(/[,;\n]+/)).map(normalize).filter(s=>s.length>2)
 return graph.nodes.every(n=>[n.name,n.desc,n.secret,n.poi].every(pair=>Object.values(pair).every(value=>!excluded.some(term=>normalize(value).includes(term)))))
}
