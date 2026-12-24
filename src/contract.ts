import type {purseView} from './economy-purse.ts'
export function validSetting(value:unknown):value is string{
 return typeof value==='string'&&/^[\p{L}\p{N}][\p{L}\p{N} ._'’/–-]{0,63}$/u.test(value.trim())
}
export const ARCHETYPES = ['VANGUARD','STRIKER','MARKSMAN','CASTER','SUPPORT','SPECIALIST'] as const
export type Config = {strictDnd2024?:boolean} & import('./world-contract.ts').WorldChoices & {abilityMode?:'standard'|'pointBuy'|'roll',baseScores?:import('../packages/rules-engine/dice.ts').AbilityScores,classId?:import('./classes.ts').ClassId,speciesId?:string,backgroundId?:string,gravityG?:0|0.5|1|1.8,playerConcept?:string,gender?:string,laws?:string[],magicTech?:string,seed?:WorldSeed,scope?:'oneshot'|'campaign'|'sandbox',locale:'ru-RU'|'en-US',setting:string,heroName:string,archetype:typeof ARCHETYPES[number],tone:string,worldPrompt:string,lines:string,veils:string}
export type Action = {id:string,spellId?:string,weaponId?:string,economy?:'action'|'bonus'|'reaction'|'free',destinationId?:string,destinationName?:string,label:string,detail?:string,suggested?:boolean,recommendation?:{reason:string},aim?:import('./solo-fireball.ts').FireballAim,kind?:'primary'|'danger'|'skill'|'social'|'move'|'rest'|'item'|'poi'}
export type RollPurpose='test'|'damage'|'healing'|'hit-points'|'concentration'|'inspiration'|'percentile';
export type View = Config & {
  sceneObjects?:string[],sceneInstances?:import('./catalog-v2/observer.ts').SceneInstanceView,
  crossing?:ReturnType<typeof import('./campaign-crossing.ts').crossingView>,
  bastion?:ReturnType<typeof import('./campaign-bastion.ts').bastionView>,
  rest?:ReturnType<typeof import('./campaign-rest.ts').longRestView>,
  turnResolution?:import('./personal-arcs.ts').ArcResolution & {action:string},
  society?: ReturnType<typeof import('./society.ts').societyView>,
  phase:'explore'|'combat'|'death'|'camp'|'loot'|'epilogue',chapter:string,gm:string,objective:string,location:string,light:string,time:string,
  hero:{bloodied?:boolean,level:number,tempHP?:number,hp:number,maxHp:number,ac:number,resource:number,maxResource:number,resourceName:string,stats:Record<string,number>,exhaustion:number,inspiration:boolean,conditions:string[],gold:number,purse?:ReturnType<typeof purseView>,supplies:number},
  clock:{id?:string,name:string,value:number,max:number},reputation:number,clues:string[],
  actions:Action[],inventory:{id:string,name:string,detail:string,equipped:boolean,actionId?:string}[],nodes:{id:string,name:string,visited:boolean,current:boolean,links:string[],actionId?:string}[],
  npc?:{name:string,attitude:string},enemy?:{bloodied?:boolean,minion?:{name:string,hp:number,maxHp:number,ac:number},name:string,hp:number,maxHp:number,phase:number,zone:string,round:number,intent?:string},
  death?:{success:number,failure:number,stable?:boolean,recoveryDueAtMinute?:number},pendingRoll?:{purpose?:RollPurpose,label:string,dc:number,bonus:number,test?:'attack'|'save'},lastRoll?:{kind?:string,purpose?:RollPurpose,dicePurposes?:(RollPurpose|null)[],diceOnly?:boolean,hitDie?:number,dice?:{sides:number;value:number}[],test?:'attack'|'save',saveSucceeded?:boolean,rawFaces?:number[],label:string,dc:number,bonus:number,face:number,total:number,success:boolean},
  pois?:{id:string,title:string,hint:string,state:string,actionId?:string}[], npcs?:{id:string,name:string,attitude:string,goal:string,actionId?:string}[], fronts?:{id:string,name:string,value:number,max:number,resolved:boolean}[],
  chronicle:string[],outcome?:string,rules?:Economy
}
type Text={ru:string,en:string}
export type WorldNodeRole = 'harbor'|'archive'|'market'|'forge'|'observatory'|'sanctuary'|'spire'|'branch'
export type WorldGraphNode = {terrain?:import('../packages/rules-engine/tactical-grid.ts').EncounterTerrain,lighting?:'bright'|'dim'|'darkness',id:string,role:WorldNodeRole,links:string[],name:Text,desc:Text,secret:Text,poi:Text}
export type WorldGraph = {start:string,nodes:WorldGraphNode[]}
export type WorldSeed = {
  /** Server-authored encounter mechanics, independent of translated names. */
  encounters?:Partial<Record<'main'|'minion'|'boss',import('./encounter-actors.ts').CreatureIdentity>>,
  graph?:WorldGraph,
  nodes:Record<'harbor'|'archive'|'market'|'forge'|'observatory'|'sanctuary'|'spire',{name:Text,desc:Text,secret:Text,poi:Text}>,
  npcs?:{id:string,node:string,name:Text,goal:Text,secret:Text}[],secrets?:Text[],
  npc:{name:Text},boss:{name:Text},front:{title:Text,goal:Text}
}
export type Economy = {saveBonuses?:Record<string,number>,expertiseSkills?:string[],actionAvailable:boolean,bonusAvailable:boolean,reactionAvailable:boolean,movementAvailable:boolean,concentration:boolean,hitDice:number,proficiency:number,passivePerception:number,initiative?:{hero:number,enemy:number},skills:string[],saves:string[]}
