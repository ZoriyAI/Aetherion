import { z } from 'zod'
import {validateWorldGraph} from './world-graph.ts'
import { buildHero, createGame } from './game.ts'
import type { Config, WorldSeed } from './contract.ts'
import { forge } from './director.ts'
import { CLASSES,SHARDS } from './rules-content.ts'

const localized=z.object({ru:z.string().trim().min(1),en:z.string().trim().min(1)})
const map=z.record(z.string(),z.object({name:localized,desc:localized,poi:localized,secret:localized}))
const slots=['harbor','archive','market','forge','observatory','sanctuary','spire']
const manifest=z.object({nodes:map.refine(n=>slots.every(k=>k in n)),npc:z.object({name:localized}),boss:z.object({name:localized}),front:z.object({title:localized,goal:localized})})

export async function prepareWorldSeed(config:Config,offline=false):Promise<WorldSeed>{
 let {seed}=await forge(config,offline?{mode:'offline'}:undefined)
 if(!manifest.safeParse(seed).success)seed=(await forge(config,{mode:'offline'})).seed
 manifest.parse(seed)
 if(seed.graph)validateWorldGraph(seed.graph)
 return seed
}
export async function buildWorld(input:Config,progress:(pct:number)=>void,offline=false,prepared?:WorldSeed) {
 const config=Object.freeze(structuredClone(input))
 const tech=config.setting==='cyberpunk',ru=config.locale==='ru-RU'
 const taxonomy={
   name:config.worldPrompt.split(/[.!?\n]/)[0].slice(0,80)||(tech?'Cyberpunk':'Fantasy'),
   laws:config.laws||[],light:config.setting,currency:tech?(ru?'кредиты':'credits'):(ru?'золото':'gold'),
   fire:tech?(ru?'плазма':'plasma'):(ru?'огонь':'fire'),resource:tech?'RAM':(ru?'Эфир':'Aether')
 }
 progress(25)
 const hero=buildHero(config)
 const blueprint=CLASSES[config.archetype.toLowerCase() as keyof typeof CLASSES]
 if(!blueprint.shards.every(s=>s in SHARDS)||Object.keys(hero.stats).length!==6)throw new Error('Blueprint')
 progress(50)
 const hydrated={...config,seed:prepared??await prepareWorldSeed(config,offline)}
 if(config.worldRoster){
  const world=config.worldRoster.ontology
  Object.assign(taxonomy,{name:world.worldName,currency:world.currencyName,resource:world.powerParadigm,fire:world.damageManifestations.Fire})
 }
 progress(75)
 const game=createGame(hydrated)
 const ids=new Set(game.graph.map(it=>it.id))
 if(!ids.has(game.node)||game.graph.some(n=>n.links.some(k=>!ids.has(k)))||game.hero.hp!==hero.hp)throw new Error('Graph')
 const reached=new Set([game.node])
 for(const id of reached)for(const next of game.graph.find(n=>n.id===id)!.links)reached.add(next)
 if(reached.size!==ids.size)throw new Error('Disconnected map')
 progress(100)
 return Object.assign(game,{taxonomy})
}

