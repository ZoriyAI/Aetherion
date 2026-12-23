import {bindSupport} from './solo-support.ts';
import {activeAllies} from './society.ts';
import type {Game} from './game.ts';
import {evaluateTacticalMove,migrateSoloZonesToGrid,validateTacticalScene,type UnifiedTacticalScene} from '../packages/rules-engine/tactical-grid.ts';

export type SoloBoard={supportId?:string;tacticalScene?:UnifiedTacticalScene;gridZoneSnapshot?:number};
const zoneFeet=[5,20,50];

/** Attach to this encounter, never to the character. Legacy formation is a
 * deterministic table placement, not an inferred observation of the old map.
 * Keep authored obstacles, height, ignition and offsets through round changes. */
export function hydrateSoloGrid(g:Game):UnifiedTacticalScene{
 const e=g.enemy!;
 if(!e||zoneFeet[e.zone]===undefined)throw new RangeError('Missing solo combat distance');
 const language=g.config.locale==='ru-RU'?'ru':'en';
 const heroDead=g.death.failure>=3||(g.phase==='epilogue'&&g.hero.hp===0);
 const create=()=>migrateSoloZonesToGrid({
  heroName:g.config.heroName,heroHp:g.hero.hp,heroDead,terrain:g.graph.find(n=>n.id===g.node)?.terrain,
  enemy:{zone:e.zone,hp:e.hp,name:e.name[language],
   // Only pre-graph campaigns use the historical arena layout.
   arena:!g.config.seed?.graph&&g.node==='spire'?'spire':undefined,
   minion:e.minion&&{name:e.minion.name[language],hp:e.minion.hp,adjacentToMain:e.minion.adjacentToMain}}
 });
 const scene=e.tacticalScene??=create();
 const {hero,main}=scene.tokens;
 if(scene.mode!=='solo'||!hero||!main)throw new RangeError('Invalid solo tactical scene');
 const prior=e.gridZoneSnapshot;
 // These older movement actions explicitly change the relative distance.
 // Never recreate the board on load just because a token moved.
 if(prior!==undefined&&prior!==e.zone){
  const delta=zoneFeet[e.zone]-zoneFeet[prior];
  main.x+=delta;
  if(scene.tokens.minion&&e.minion?.adjacentToMain!==false)scene.tokens.minion.x+=delta;
 }
 if(e.minion&&!scene.tokens.minion)scene.tokens.minion=create().tokens.minion;
 if(scene.tokens.minion)scene.tokens.minion.alive=(e.minion?.hp??0)>0;
 // Characters remain living occupants at 0 HP. Ordinary pilot monsters die at 0.
 main.alive=e.hp>0;hero.alive=!heroDead;
 const support=e.supportId??activeAllies(g).activeCombatAllyIds[0];
 const profile=support?bindSupport(g,support):undefined;
 if(support&&!scene.tokens.ally){
  const offsets=[[0,5],[0,-5],[-5,0]];
  const cell=offsets.find(([x,y])=>!Object.values(scene.tokens).some(t=>t.x===hero.x+x&&t.y===hero.y+y&&t.z===hero.z)
   &&!scene.obstacles.some(o=>o.blocksLineOfEffect&&Math.abs(o.x-hero.x-x)<(o.widthFt+5)/2&&Math.abs(o.y-hero.y-y)<(o.heightFt+5)/2));
  if(!cell)throw new RangeError('No legal legacy reinforcement square');
  const name=g.npcs.find(n=>'npc:'+n.id===support)?.name[language]??(language==='ru'?'Союзник':'Ally');
  scene.tokens.ally={id:'ally',name,side:'party',sizeFt:5,alive:true,x:hero.x+cell[0],y:hero.y+cell[1],z:hero.z};
 }
 if(scene.tokens.ally)scene.tokens.ally.alive=!!profile&&!profile.dead;
 e.gridZoneSnapshot=e.zone;
 validateTacticalScene(scene);
 return scene;
}

/** Read-only menu projection, including for an in-memory pre-grid save. */
export function soloGridView(g:Game){
 return hydrateSoloGrid({...g,enemy:structuredClone(g.enemy),classCombat:structuredClone(g.classCombat),supportAllies:structuredClone(g.supportAllies)});
}

/** Straight zone commands describe one path. Never jump through a solid
 * obstacle merely because the abstract destination zone is reachable. */
export function soloRouteAllowed(g:Game,id:string){
 if(!g.enemy||!g.config.strictDnd2024||!['move','dash','disengage'].includes(id))return true;
 const old=g.enemy.zone,next=id==='dash'?0:id==='disengage'?1:old===1?0:1;
 const scene=soloGridView(g),hero=scene.tokens.hero;
 return evaluateTacticalMove(scene,'hero',{x:hero.x+zoneFeet[old]-zoneFeet[next],y:hero.y,z:hero.z}).allowed;
}

/** The legacy plane follows the hero. Rebase fixed positions by the same
 * delta as the main enemy, once, only after movement has actually resolved.
 * Enemy movement alone must never drag a wall or a stationary ally. */
export function shiftSoloScenery(g:Game,delta:number){
 if(!delta||!g.enemy)return;
 const scene=hydrateSoloGrid(g);
 for(const item of [...scene.obstacles,...scene.flammables])item.x+=delta;
 if(scene.bounds){scene.bounds.min.x+=delta;scene.bounds.max.x+=delta;}
 for(const token of Object.values(scene.tokens)){
  if(token.id==='hero'||token.id==='main'||(token.id==='minion'&&g.enemy.minion?.adjacentToMain!==false))continue;
  token.x+=delta;
 }
}
