import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import type {Config} from '../src/contract.ts'
import {offlineWorld,forge} from '../src/director.ts'
import {createGame,act,applyWorldSeed,view} from '../src/game.ts'
import {buildWorld} from '../src/architect.ts'
import {validateWorldGraph} from '../src/world-graph.ts'

const config:Config={locale:'en-US',setting:'fantasy',heroName:'Navigator',archetype:'CASTER',tone:'mystery',worldPrompt:'An orbital station containing lost memories',lines:'',veils:''}

test('local architect varies topology and branch count with world premise while retaining quest landmarks',async()=>{
 const first=await buildWorld(config,()=>{},true)
 const second=await buildWorld({...config,worldPrompt:'A desert of singing glass'},()=>{},true)
 assert.notDeepEqual(first.graph.map(n=>[n.id,n.links]),second.graph.map(n=>[n.id,n.links]))
 for(const game of [first,second]){
  assert.ok(game.graph.length>7)
  assert.equal(game.graph.filter(n=>n.role==='harbor').length,1)
  assert.ok(game.graph.find(n=>n.id==='harbor')!.links.length>=3)
  validateWorldGraph({start:game.node,nodes:game.graph})
 }
 assert.deepEqual(first.hero,second.hero)
})

test('graph validation rejects state injection, duplicate identities, dangling paths and one-way traps',()=>{
 const graph=offlineWorld(config).graph!
 for(const mutate of [
  (g:typeof graph)=>{Object.assign(g,{hp:999})},
  (g:typeof graph)=>{Object.assign(g.nodes[0],{actions:['win']})},
  (g:typeof graph)=>{g.nodes[1].id=g.nodes[0].id},
  (g:typeof graph)=>{g.nodes[1].links.push('missing')},
  (g:typeof graph)=>{g.nodes.find(n=>n.id==='spire')!.links=['spire']},
  (g:typeof graph)=>{g.nodes.find(n=>n.id==='harbor')!.links=['archive']}
 ]){const copy=structuredClone(graph);mutate(copy);assert.throws(()=>validateWorldGraph(copy))}
})

test('new branch is playable, returns to its parent, and exploration consequences survive JSON recovery',()=>{
 let game=createGame({...config,seed:offlineWorld(config)})
 const branch=game.graph.find(n=>n.role==='branch')!
 const parent=game.graph.find(n=>n.links.includes(branch.id))!
 const queue=[['harbor']] as string[][],seen=new Set<string>();let path:string[]=[]
 while(queue.length){const next=queue.shift()!,id=next.at(-1)!;if(id===parent.id){path=next;break}if(seen.has(id))continue;seen.add(id);for(const link of game.graph.find(n=>n.id===id)!.links)if(link!=='spire')queue.push([...next,link])}
 assert.ok(path.length)
 for(const id of path.slice(1))game=act(game,'travel:'+id,undefined,(_min,max)=>max)
 game=act(game,'travel:'+branch.id,undefined,(_min,max)=>max)
 const hp=game.hero.hp
 game=act(game,'search',undefined,(_min,max)=>max)
 game=act(game,'roll',undefined,(_min,max)=>max)
 assert.equal(game.hero.hp,hp)
 assert.ok(game.milestones.includes('explored:'+branch.id))
 assert.ok(game.clues.includes(branch.secret.en))
 const restored=JSON.parse(JSON.stringify(game)) as typeof game
 assert.equal(view(restored).location,branch.name.en)
 assert.ok(view(restored).actions.some(a=>a.id==='travel:'+parent.id))
 assert.equal(act(restored,'travel:'+parent.id,undefined,(_min,max)=>max).node,parent.id)
})

test('applying new graph preserves old save branches, decisions and mechanical state',()=>{
 let old=createGame(config)
 old=act(old,'explore:north',undefined,(_min,max)=>max)
 const before=JSON.parse(JSON.stringify(old)) as typeof old
 const updated=applyWorldSeed(before,offlineWorld({...config,worldPrompt:'A desert of glass'}))
 assert.equal(updated.node,old.node)
 assert.deepEqual(updated.hero,old.hero)
 assert.deepEqual(updated.inventory,old.inventory)
 assert.deepEqual(updated.flags,old.flags)
 assert.deepEqual(updated.visited,old.visited)
 assert.ok(updated.graph.find(n=>n.id===old.node)!.links.includes('harbor'))
 assert.ok(updated.graph.find(n=>n.id==='harbor')!.links.includes(old.node))
 assert.equal(view(updated).location,view(old).location)
})

test('local model authored graph is validated and cannot introduce mechanical actions or stats',async()=>{
 const seed=offlineWorld(config)
 const rows=Object.values(seed.nodes).map(n=>[n.name.ru,n.name.en,n.desc.ru.replace(/Замысел мира:.*/,''),n.desc.en.replace(/World premise:.*/,''),n.secret.ru,n.secret.en,n.poi.ru,n.poi.en])
 const graph={start:'harbor',nodes:seed.graph!.nodes.map(n=>({id:n.id,role:n.role,links:n.links,content:n.role==='branch'?[n.name.ru,n.name.en,n.desc.ru,n.desc.en,n.secret.ru,n.secret.en,n.poi.ru,n.poi.en]:null}))}
 let reply:unknown={nodes:rows,npc:['Проводник','Guide'],boss:['Соперник','Rival'],front:['Потеря памяти','Memory loss','Захватить станцию','Seize the station'],graph}
 const server=createServer(async(req,res)=>{for await(const chunk of req)void chunk;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(reply)}}]}))})
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve))
 const address=server.address();assert.ok(address&&typeof address!=='string')
 const original={url:process.env.AETHERION_LLM_URL,model:process.env.AETHERION_LLM_MODEL}
 process.env.AETHERION_LLM_URL=`http://127.0.0.1:${address.port}/v1`;process.env.AETHERION_LLM_MODEL='test'
 try {
  const accepted=await forge(config)
  assert.equal(accepted.seed.boss.name.en,'Rival')
  assert.deepEqual(accepted.seed.graph!.nodes.map(n=>n.links),seed.graph!.nodes.map(n=>n.links))
  Object.assign(graph.nodes[0],{hp:999,actions:['win']})
  const rejected=await forge(config)
  assert.deepEqual(rejected.seed,offlineWorld(config))
  assert.equal(createGame(rejected).hero.hp,createGame(config).hero.hp)
 } finally {
  if(original.url===undefined)delete process.env.AETHERION_LLM_URL;else process.env.AETHERION_LLM_URL=original.url
  if(original.model===undefined)delete process.env.AETHERION_LLM_MODEL;else process.env.AETHERION_LLM_MODEL=original.model
  await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()))
 }
})

test('offline theme selection does not treat explicitly prohibited space motifs as requests',()=>{
 const seed=offlineWorld({...config,worldPrompt:'Город на гигантской черепахе. Никаких космических ритуалов.'});
 assert.doesNotMatch(seed.nodes.harbor.name.en,/Docking/);assert.doesNotMatch(seed.front.title.en,/Orbital/);
})
