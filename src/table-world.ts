import {randomInt} from 'node:crypto'
import {journeyActions,journeyTravelMinutes,settleJourneyTime} from './campaign-journey.ts'
import type {RNG} from './game.ts'
import type {Action,Config,WorldGraph,WorldGraphNode,WorldSeed} from './contract.ts'
import type {Scene} from './table-scene.ts'
import {affirmativeIntentText} from './intent-language.ts'
import {localWorldGraph,validateWorldGraph} from './world-graph.ts'
import {localTableWorld} from './table-world-content.ts'

export type TableWorld={
 schemaVersion:1,graph:WorldGraph,current:string,visited:string[],completed:string[],
 evidence:string[],allies:string[],consequences:string[],front:WorldSeed['front']&{clock:number,max:number},
 approaches:Record<string,string>,gateOpening:boolean,ending?:string,battles:number,
 routeMinutes?:Record<string,number>,elapsedMinutes?:number,lastTravel?:{from:string,to:string,minutes:number|null}
}
const text=(s:Scene,ru:string,en:string)=>s.config.locale==='ru-RU'?ru:en
const localized=(s:Scene,t:{ru:string,en:string})=>s.config.locale==='ru-RU'?t.ru:t.en
export function makeTableWorld(config:Config):TableWorld {
 const seed=config.seed??localTableWorld(config)
 const graph=seed.graph?validateWorldGraph(seed.graph):localWorldGraph(config,seed)
 const prompt=affirmativeIntentText(config.worldPrompt).toLowerCase()
 const gateOpening=/шлюз|floodgate|sluice/u.test(prompt)&&!/косм|орбит|spaceship|\bspace\b|orbital/u.test(prompt)
 if(gateOpening){const opening=graph.nodes.find(n=>n.id===graph.start)!
  opening.name={ru:'Шлюз',en:'Floodgate'}
  opening.desc={ru:'За закрытым шлюзом слышны голоса. Вода поднимается, часовой сжимает ключ. Как вы поможете людям за дверью?',en:'Voices carry through the locked gate. Water rises. A sentry grips the key. How do you help the people inside?'}
 }
 return {schemaVersion:1,graph,current:graph.start,visited:[graph.start],completed:[],evidence:[],allies:[],consequences:[],front:{...seed.front,clock:0,max:graph.nodes.length*2},approaches:{},gateOpening,battles:0}
}
export function currentTableNode(s:Scene):WorldGraphNode|undefined{return s.campaign?.graph.nodes.find(n=>n.id===s.campaign!.current)}
export function isGateScene(s:Scene){return !s.campaign||s.campaign.gateOpening&&s.campaign.current===s.campaign.graph.start}
export function tableWorldOpening(s:Scene){
 const node=currentTableNode(s)
 if(!node)return text(s,'За закрытым шлюзом слышны голоса. Вода поднимается, часовой сжимает ключ. Как вы поможете людям за дверью?','Voices carry through the locked gate. Water rises. A sentry grips the key. How do you help the people inside?')
 return `${localized(s,node.name)}. ${localized(s,node.desc)} ${text(s,'Выберите подход или маршрут.','Choose an approach or a route.')}`
}
export function tableWorldActions(s:Scene):Action[]{
 const c=s.campaign,node=currentTableNode(s)
 if(!c||!node)return []
 const actions:Action[]=node.links.map(id=>{const next=c.graph.nodes.find(n=>n.id===id)!
  return {id:'travel:'+id,label:text(s,'Идти: ','Travel: ')+localized(s,next.name),kind:'move',detail:text(s,'Можно вернуться. Нерешённая угроза продолжит действовать.','You can return. An unresolved threat keeps advancing.')}
 })
 if(s.floor&&s.actors[s.floor])actions.push(...journeyActions(s.actors[s.floor]));
 if(node.role==='spire'&&!c.ending){
  if(c.evidence.length>=2)actions.push({id:'resolve:expose',label:text(s,'Обнародовать доказательства','Expose the evidence'),detail:text(s,'Остановить план публично; имена свидетелей станут известны.','Stop the plan publicly; witness identities will become known.')})
  if(c.evidence.length>=1&&c.allies.length>=1)actions.push({id:'resolve:protect',label:text(s,'Защитить свидетелей и сорвать план','Protect witnesses and stop the plan'),detail:text(s,'Союзники эвакуируют свидетелей; доказательства останутся закрытыми.','Allies evacuate the witnesses; evidence remains confidential.')})
 }
 return actions
}
export function tableWorldObjective(s:Scene){
 const node=currentTableNode(s),c=s.campaign
 if(!node||!c)return ''
 if(node.role==='spire')return text(s,`Нужны две независимые улики (${c.evidence.length}/2) или улика и союзник (${c.allies.length}/1). Решите судьбу свидетелей.`,`Bring two independent leads (${c.evidence.length}/2), or one lead and an ally (${c.allies.length}/1). Decide the witnesses' fate.`)
 return c.completed.includes(node.id)?text(s,'Здесь вы уже помогли. Выберите следующий маршрут.','Your work here is done. Choose the next route.')
  :node.role==='market'||node.role==='sanctuary'?text(s,'Добейтесь доверия и решите, готовы ли вы защищать свидетелей.','Earn trust and decide whether to protect the witnesses.')
  :text(s,'Найдите зацепку и подтвердите, как группа воспользуется ею.','Find a lead and confirm how the party will use it.')
}
/** Public map projection never serializes node secrets, private observations, or unrevealed routes. */
export function projectTableWorld(s:Scene){
 const c=s.campaign,node=currentTableNode(s)
 if(!c||!node)return undefined
 return {current:{is_gate:isGateScene(s),id:node.id,title:localized(s,node.name),description:localized(s,node.desc),objective:tableWorldObjective(s),kind:node.role},
  visited:[...c.visited],completed:[...c.completed],locations:c.graph.nodes.map(n=>({id:n.id,title:localized(s,n.name),kind:n.role,visited:c.visited.includes(n.id),completed:c.completed.includes(n.id)})),
  routes:tableWorldActions(s).filter(a=>a.id.startsWith('travel:')).map(a=>({id:a.id,target:a.id.slice(7),title:a.label,detail:a.detail})),
  ...(c.lastTravel?{lastTravel:{...c.lastTravel}}:{}),
  front:{title:localized(s,c.front.title),goal:localized(s,c.front.goal),clock:c.front.clock,max:c.front.max},
  consequences:[...c.consequences],evidence_count:c.evidence.length,ally_count:c.allies.length,...(c.ending?{ending:c.ending}:{})}
}
export function clearLocationState(s:Scene){
 s.solution=undefined;s.privateRoutes={};s.progress=[];s.help=undefined;s.alarm=0;s.proposal=undefined;s.lastPublicRoll=undefined
 s.combat=undefined;s.deadline=undefined;s.requests=[]
 if(s.shared){s.shared.plans=[];s.shared.table.pendingIntents=[]}
}
function consequence(s:Scene,ru:string,en:string){const line=text(s,ru,en);s.campaign!.consequences.push(line);return line}
export function advanceTableThreat(s:Scene){
 const c=s.campaign;if(!c)return
 const before=c.front.clock;c.front.clock=Math.min(c.front.max,c.front.clock+1)
 if(before<c.front.max&&c.front.clock===c.front.max)consequence(s,'Угроза укрепилась: быстрый тихий исход потерян, но собранные улики и союзники ещё могут остановить план.','The threat consolidates: a swift quiet resolution is lost, but evidence and allies can still stop the plan.')
}
export function tableWorldTravel(s:Scene,ids:string[],target:string,rng:RNG=(lo,hi)=>randomInt(lo,hi+1)){
 const c=s.campaign!,node=currentTableNode(s)!
 if(!node.links.includes(target))throw new Error('unavailable')
 const leader=s.actors[s.floor]??s.actors[ids[0]],key=node.id+':'+target;
 // No table route durations exist in legacy maps. Record that gap rather than
 // inventing miles or silently treating an unmeasured journey as a full day.
 const authored=c.routeMinutes?.[key],route=leader?.journey?.routes?.[key];
 const duration=leader&&(authored!==undefined||route)?journeyTravelMinutes({...leader,node:node.id},target,authored??0):null;
 if(duration!==null){
  const staged=ids.map(id=>{
   const actor=structuredClone(s.actors[id]),from=actor.minutes;
   if(actor.journey)actor.journey.pace=leader.journey?.pace??'Normal';
   actor.minutes+=duration;settleJourneyTime(actor,from,actor.minutes,rng);
   if(actor.journey)actor.journey.lastTravel={pace:leader.journey?.pace??'Normal',from:node.id,to:target,minutes:duration,distanceMiles:route?.miles??null};
   return [id,actor] as const;
  });
  for(const [id,actor]of staged)s.actors[id]=actor;
  c.elapsedMinutes=(c.elapsedMinutes??0)+duration;
 }
 c.lastTravel={from:node.id,to:target,minutes:duration};
 if(!c.completed.includes(node.id))advanceTableThreat(s)
 c.current=target;if(!c.visited.includes(target))c.visited.push(target)
 clearLocationState(s)
 s.floor=ids.find(id=>s.actors[id].hero.hp>0)??''
 return tableWorldOpening(s)
}
export function completeTableLocation(s:Scene,approach:string){
 const c=s.campaign!,node=currentTableNode(s)!
 if(c.completed.includes(node.id))return text(s,'Эта сцена уже завершена.','This location is already resolved.')
 c.completed.push(node.id);c.approaches[node.id]=approach
 if(['archive','observatory','branch','harbor','forge'].includes(node.role))c.evidence.push(node.id)
 if(node.role==='market'||node.role==='sanctuary'||approach==='negotiate')c.allies.push(node.id)
 let line:string
 if(isGateScene(s))line=consequence(s,'Шлюз открыт. Люди спасены; они указали дальнейшие пути.','The floodgate opens. The people are safe; they point out the onward routes.')
 else if(approach==='force'||approach==='combat'){
  advanceTableThreat(s);line=consequence(s,`«${localized(s,node.name)}»: путь получен силой. Противник предупреждён.`,`At ${localized(s,node.name)}, force secured passage. The opposition is forewarned.`)
 }else if(c.allies.includes(node.id))line=consequence(s,`«${localized(s,node.name)}»: свидетели доверяют группе; появился союзник.`,`At ${localized(s,node.name)}, witnesses trust the party; an ally joins the cause.`)
 else line=consequence(s,`«${localized(s,node.name)}»: группа сохранила независимое свидетельство.`,`At ${localized(s,node.name)}, the party secured an independent lead.`)
 s.solution=undefined;s.privateRoutes={};s.help=undefined
 return line+' '+tableWorldObjective(s)
}
export function resolveTableWorld(s:Scene,choice:'protect'|'expose'){
 const c=s.campaign!,node=currentTableNode(s)!
 if(node.role!=='spire'||!tableWorldActions(s).some(a=>a.id==='resolve:'+choice))throw new Error('unavailable')
 const pressured=c.front.clock>=c.front.max
 const line=choice==='protect'
  ?text(s,'Союзники выводят свидетелей, группа срывает план. Личности свидетелей сохранены в тайне.','Allies evacuate the witnesses and the party stops the plan. Witness identities stay confidential.')
  :text(s,'Независимые доказательства раскрывают заговор. План сорван, но свидетели больше не могут оставаться в тени.','Independent evidence exposes the conspiracy. The plan is stopped, but the witnesses can no longer remain hidden.')
 c.ending=line+(pressured?text(s,' Противник успел закрепиться; восстановление займёт время.',' The opposition consolidated its hold; recovery will take time.'):'')
 c.consequences.push(c.ending);if(!c.completed.includes(node.id))c.completed.push(node.id)
 s.phase='won';s.floor='';s.requests=[];s.proposal=undefined
 if(s.shared){s.shared.plans=[];s.shared.table.pendingIntents=[]}
 return c.ending
}
