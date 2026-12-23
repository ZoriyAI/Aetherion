import type {Game,RNG} from './game.ts'
import type {ClassGame} from './class-actions.ts'
import type {Action} from './contract.ts'
import {movementSpeed,conditionEffects,modifier,type Condition} from '../packages/rules-engine/index.ts'
import {breathCapacityRounds,createWorldPhysicsProfile,jumpDistance,resolveFallingInLiquid,resolveJump} from './world-physics.ts'
import {appendPurposeDie,recordEffectRoll} from './roll-purpose.ts'

// Distances belong to the authored Glass Harbor route, never to a free-form
// prompt, a client coordinate, or a save created before the route existed.
export type Crossing={from:string;to:string;spanFeet:number;heightFeet:number;runUpFeet:number;
  routeMinutes:number;kind:'nearby'|'jump'|'fall'|'crossed'|'returned'}
const local=(g:Game,ru:string,en:string)=>g.config.locale==='ru-RU'?ru:en
const profile=()=>createWorldPhysicsProfile({gravityG:1})
export function offerHarborCrossing(g:Game){
 if(!g.config.strictDnd2024||g.config.seed||g.config.setting!=='fantasy'||(g.config.gravityG??1)!==1)return
 if(g.node==='harbor'&&g.graph.some(n=>n.id===g.node&&n.links.includes('archive')))
  g.crossing={kind:'nearby',from:g.node,to:'archive',spanFeet:8,runUpFeet:10,heightFeet:20,routeMinutes:5}
}
export function crossingView(g:Game){
 const x=g.crossing
 if(!x||!['jump','fall'].includes(x.kind)||x.from!==g.node||g.enemy||g.phase!=='explore'||g.hero.hp<1)return
 const jump=(runUpFeet:number)=>jumpDistance(profile(),{strengthScore:g.hero.stats.str,kind:'long',runUpFeet})
 const available=movementSpeed((g as ClassGame).pilot?.sheet.originMechanics?.speedFt??30,g.hero.conditions as Condition[],g.hero.exhaustion)
 return {kind:x.kind,spanFeet:x.spanFeet,runUpFeet:x.runUpFeet,movementFeet:available,standingFeet:jump(0),runningFeet:jump(x.runUpFeet),
  heightFeet:x.heightFeet,liquid:true,breathRounds:breathCapacityRounds(modifier(g.hero.stats.con)),
  canReact:x.kind==='fall'&&conditionEffects(g.hero.conditions as Condition[],g.hero.exhaustion).canReact,
  source:local(g,`К архиву через пролом · ${x.spanFeet} фт. До воды ${x.heightFeet} фт.`,`Archive shortcut · ${x.spanFeet} ft gap, ${x.heightFeet} ft above water.`)}
}
export function crossingActions(g:Game):Action[]{
 const x=g.crossing
 if(!x||g.pending||g.longRest||g.enemy||g.phase!=='explore'||x.from!==g.node||!g.graph.some(n=>n.id===x.from&&n.links.includes(x.to)))return []
 const list:Action[]=[]
 const add=(key:string,ru:string,en:string,kind:Action['kind']='move')=>list.push({id:'crossing:'+key,label:local(g,ru,en),kind})
 if(x.kind==='nearby')add('inspect','Осмотреть короткий путь к архиву','Inspect the shortcut to the archive','poi')
 const v=crossingView(g)
 if(!v)return list
 if(v.kind==='jump'){
  if(!g.hero.conditions.includes('Prone')){
   if(v.standingFeet>=x.spanFeet&&v.movementFeet>=x.spanFeet)add('standing','Прыгнуть с места','Jump from standing')
   if(v.runningFeet>=x.spanFeet&&v.movementFeet>=x.runUpFeet+x.spanFeet)add('running','Прыгнуть с разбега','Take a running jump')
  }
  if(v.movementFeet>0)add('drop','Спуститься прыжком в воду','Drop into the water','danger')
  add('detour','Вернуться на набережную','Return to the quay')
 }else{
  if(v.canReact){
   add('athletics','Войти в воду · Атлетика','Break the fall · Athletics','skill')
   add('acrobatics','Войти в воду · Акробатика','Break the fall · Acrobatics','skill')
  }
  add('decline','Падать без реакции','Fall without reacting','danger')
 }
 return list
}
export function jumpRoute(g:Game,running:boolean){
 const x=g.crossing!,v=crossingView(g)!
 const result=resolveJump(profile(),{kind:'long',runUpFeet:running?x.runUpFeet:0,strengthScore:g.hero.stats.str,
  distanceFeet:x.spanFeet,movementAvailableFeet:v.movementFeet})
 x.kind='crossed'
 return result.movementCostFeet
}
export function liquidLanding(g:Game,rng:RNG,skill?:'athletics'|'acrobatics'){
 const x=g.crossing!
 if(x?.kind!=='fall')throw Error('No fall in progress')
 const reaction=skill?{available:true,chosen:true,skill,checkTotal:g.lastRoll!.total}:undefined
 const fall=(dice:RNG)=>resolveFallingInLiquid(profile(),{heightFeet:x.heightFeet,reaction},dice).damage
 const damage=skill?fall((lo,hi)=>{const value=rng(lo,hi);appendPurposeDie(g.lastRoll!,hi,value,'damage');return value}):
  recordEffectRoll(g,'damage',local(g,'Падение в воду','Fall into water'),rng,fall)
 x.kind='returned'
 return damage
}
