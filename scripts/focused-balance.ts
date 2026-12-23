/** Focused actual-session diagnostics; no acceptance gate or encounter calibration.
 * FOCUSED_RUNS=250 FOCUSED_SEEDS=101,202,303 FOCUSED_OUTPUT=/tmp/fresh.json
 * node scripts/focused-balance.ts
 * Identical trial seeds across policies compare choices, not identical later dice.
 */
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {dirname,resolve,relative} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createClassBalanceAdapter,runTrial,outcomeSummary,type Status} from './live-balance.ts';
import type {Action} from '../src/contract.ts';
import type {ClassId} from '../src/classes.ts';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const hash=(value:string|Buffer)=>createHash('sha256').update(value).digest('hex');
export type Strategy='live'|'reference-legal'|'no-healing'|'area-first';
export const strategies:Strategy[]=['live','reference-legal','no-healing','area-first'];
export const focusCells=[{classId:'bard' as ClassId,level:3,difficulty:'boss' as const},{classId:'cleric' as ClassId,level:1,difficulty:'high' as const}];
const statuses:Status[]=['won','lost','diversion','timeout','no-result','error','unavailable'];
/** Constrain the bot's choices, never the actual engine's legality or resources. */
export function strategyActions(actions:Action[],strategy:Strategy):Action[]{
 if(strategy==='no-healing')return actions.filter(a=>!/(?:^potion$|(?:^|:)(?:healing-word|cure-wounds|second-wind|lay-on-hands)$)/.test(a.id));
 // Selecting a minion suppresses the main-centered Shatter command. Keep its
 // offered legal area decision before changing the selected target.
 if(strategy==='area-first'&&actions.some(a=>a.id.endsWith(':shatter')))return actions.filter(a=>a.id!=='target-minion');
 return actions;
}
export function focusSeed(seed:number,classId:string,level:number,difficulty:string,trial:number){
 // Strategy deliberately omitted: every strategy begins from the same character,
 // initiative, first enemy turn and RNG stream for each corresponding trial.
 return createHash('sha256').update(JSON.stringify(['focused-v1',seed,classId,level,difficulty,trial])).digest().readUInt32BE(0);
}
export function focusedSourceHashes(){
 const paths=new Set<string>();
 const visit=(path:string)=>{
  if(paths.has(path))return;paths.add(path);
  const source=readFileSync(resolve(root,path),'utf8');
  for(const match of source.matchAll(/(?:from\s*|import\s*\(\s*)['"](\.[^'"]+)['"]/g)){
   const dependency=resolve(root,dirname(path),match[1]);
   if(dependency.endsWith('.ts'))visit(relative(root,dependency));
  }
 };
 visit('scripts/focused-balance.ts');
 for(const path of ['package.json','package-lock.json','docs/balance-v14.csv','scripts/matrix-report.py','scripts/v14_master_dnd2024_world_physics_sim.py','scripts/v10-parity.py'])paths.add(path);
 return Object.fromEntries([...paths].sort().map(path=>[path,hash(readFileSync(resolve(root,path)))]));
}
function integer(value:string,min:number,max:number){
 const n=Number(value);if(!Number.isSafeInteger(n)||n<min||n>max)throw new RangeError(`Expected integer ${min}..${max}`);return n;
}
export function focusedMain(){
 const runs=integer(process.env.FOCUSED_RUNS??'250',1,10000);
 const seeds=(process.env.FOCUSED_SEEDS??'101,202,303').split(',').map(s=>integer(s,0,4294967295));
 if(new Set(seeds).size!==seeds.length)throw new RangeError('Seeds must be distinct');
 const maxSteps=integer(process.env.FOCUSED_MAX_STEPS??'300',1,10000);
 const selectedStrategies=(process.env.FOCUSED_STRATEGIES??strategies.join(',')).split(',') as Strategy[];
 if(!selectedStrategies.length||new Set(selectedStrategies).size!==selectedStrategies.length||selectedStrategies.some(strategy=>!strategies.includes(strategy)))throw new RangeError('Unknown or repeated strategy');
 const sourceHashes=focusedSourceHashes();
 const rows=[];
 const baseline=readFileSync(resolve(root,'docs/balance-v14.csv'),'utf8').trim().split('\n').slice(1).map(line=>line.split(','));
 for(const cell of focusCells)for(const seed of seeds)for(const strategy of selectedStrategies){
  const adapter=createClassBalanceAdapter(cell.classId,cell.level,cell.difficulty,true,true);
  const constrained={...adapter,actions:(g:Parameters<typeof adapter.actions>[0])=>strategyActions(adapter.actions(g),strategy)};
  let initialState:unknown;
  const trials=Array.from({length:runs},(_,index)=>{
   const {initialState:fixture,...result}=runTrial(constrained,focusSeed(seed,cell.classId,cell.level,cell.difficulty,index),strategy==='reference-legal'?'reference-legal':'live',maxSteps);
   initialState??=fixture;
   return {index,...result};
  });
  const outcomes=Object.fromEntries(statuses.map(status=>[status,trials.filter(trial=>trial.status===status).length])) as Record<Status,number>;
  const actions:Record<string,number>={};
  for(const trial of trials)for(const [id,count]of Object.entries(trial.actions))actions[id]=(actions[id]??0)+count;
  const original=baseline.find(row=>row[0].toLowerCase()===cell.classId&&Number(row[1])===cell.level&&row[2].toLowerCase()===cell.difficulty);
  if(!original)throw new Error('Focused cell missing from original matrix');
  const stabilizedDefeats=trials.filter(trial=>trial.stabilizedDefeat).length,reasonCounts:Record<string,number>={};for(const trial of trials)if(trial.reason)reasonCounts[trial.reason]=(reasonCounts[trial.reason]??0)+1;
  const row={...cell,seed,strategy,...outcomeSummary(outcomes,runs),outcomes,stabilizedDefeats,reasonCounts,actions,initialState,originalPythonBaseline:{wins:Number(original[3]),trials:Number(original[4]),rate:Number(original[5])/100,target:[Number(original[6])/100,Number(original[7])/100],status:original[8]},trials};
  rows.push(row);
  process.stderr.write(JSON.stringify({...cell,seed,strategy,winRate:row.winRate,outcomes})+'\n');
 }
 const sourceHashesAfter=focusedSourceHashes(),sourceUnchanged=JSON.stringify(sourceHashes)===JSON.stringify(sourceHashesAfter);
 const report={schemaVersion:'aetherion-focused-live-balance/v1',generatedAt:new Date().toISOString(),engine:'actual src/game.ts + sessionAct; strict D&D 2024; first legal origin/subclass choices; Standard Array; no Solo Ward',configuration:{runs,seeds,maxSteps,strategies:selectedStrategies,cells:focusCells},sourceHashes,sourceHashesAfter,sourceUnchanged,measurementStatus:sourceUnchanged&&rows.every(row=>row.verificationComplete)?'PASS':'HOLD',interpretation:'Diagnostic only: Python baseline is a different simulator, strategy and character loadout; its percentages are not live acceptance targets. no-healing removes healing decisions only from bot candidates. area-first defers target-minion while a legal Shatter decision is offered. Both preserve real action execution. Stable at 0 HP with a hostile enemy counts as lost; stabilizedDefeats is a subset of lost, never added twice. Every attempted outcome remains in the denominator; no significance or optimal-play claim.',rows};
 const output=resolve(process.env.FOCUSED_OUTPUT??`/tmp/aetherion-focused-balance-${Date.now()}.json`);
 mkdirSync(dirname(output),{recursive:true});writeFileSync(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify({output,measurementStatus:report.measurementStatus,sourceUnchanged,rows:rows.length}));
 if(report.measurementStatus!=='PASS')process.exitCode=1;
 return report;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)focusedMain();
