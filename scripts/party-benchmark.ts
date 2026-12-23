/** Genuine four-seat party engine measurement. No opponent/HP/rule calibration.
 * PARTY_RUNS=20 PARTY_LEVELS=1,3,5 PARTY_SEEDS=20261223,31415926
 * PARTY_OUTPUT=/fresh/report.json node scripts/party-benchmark.ts
 * PARTY_REQUIRE_DMG=1 fails closed until verified encounter XP inputs exist.
 */
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {dirname,resolve,relative} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createClassBalanceAdapter,seededRng,wilson95} from './live-balance.ts';
import {beginPartyCombat,partyCombatStep,partyCombatView,type PartyCombat} from '../src/party-combat.ts';
import type {Session} from '../src/session.ts';
import type {RNG} from '../src/game.ts';
import type {ClassId} from '../src/classes.ts';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const hash=(v:string|Buffer)=>createHash('sha256').update(v).digest('hex');
export const partyCompositions={classic:['fighter','cleric','wizard','rogue'],inspiration:['fighter','cleric','wizard','bard']} satisfies Record<string,ClassId[]>;
export type Composition=keyof typeof partyCompositions;
export type PartyStatus='won'|'lost'|'stabilized_party_defeat_0hp'|'timeout'|'no-result'|'error';
type View=ReturnType<typeof partyCombatView>;
/** Strategy sees only a real seat's public view. Every command is offered and explicit. */
export function partyBotAction(view:View):string|undefined{
 const actions=view.actions,find=(id:string)=>actions.find(a=>a.id===id)?.id;
 if(view.window){
  // Resource use is the simulated actor's stated policy, never a server timeout.
  return actions.find(a=>a.id!=='decline'&&!a.id.startsWith('release-grapple:'))?.id??find('decline');
 }
 const downed=view.participants.find(p=>p.side==='party'&&!p.dead&&'hp' in p&&p.hp===0);
 if(downed){const heal=find(`cast:healing-word:${downed.id}`)??find(`cast:cure-wounds:${downed.id}`);if(heal)return heal;}
 if(find('stand'))return 'stand';
 const inspire=actions.find(a=>a.id.startsWith('inspire:'));if(inspire)return inspire.id;
 const spells=['guiding-bolt','magic-missile','fire-bolt','sacred-flame','vicious-mockery','eldritch-blast','ray-of-frost'];
 for(const spell of spells){const cast=actions.find(a=>a.id.startsWith(`cast:${spell}:`));if(cast)return cast.id;}
 const strike=actions.find(a=>a.id.startsWith('attack:'))??actions.find(a=>a.id.startsWith('throw:'));if(strike)return strike.id;
 if(view.self.weaponStowed&&view.self.preparedSpells.length===0&&find('draw-weapon'))return 'draw-weapon';
 // Cleric gestures can require the existing explicit hand-management command.
 if(view.self.preparedSpells.length&&find('stow-weapon'))return 'stow-weapon';
 return find('end-turn');
}
export function partyTrialSeed(seed:number,composition:Composition,level:number,index:number){return createHash('sha256').update(JSON.stringify(['party-benchmark-v1',seed,composition,level,index])).digest().readUInt32BE(0);}
export function createBenchmarkParty(composition:Composition,level:number,rng:RNG){
 if(!Object.hasOwn(partyCompositions,composition))throw new RangeError('Unknown party composition');
 const actors:Record<string,Session>={};
 for(const [seat,classId] of partyCompositions[composition].entries()){
  // Earned choices before any encounter; do not initialize a solo battle first.
  actors[`seat-${seat+1}`]=createClassBalanceAdapter(classId,level,'moderate',true,true,false).create(rng) as Session;
 }
 return actors;
}
export function partyTerminal(combat:PartyCombat):PartyStatus|undefined{
 if(combat.outcome)return combat.outcome;
 const party=combat.players.map(id=>combat.state.actors[id]);
 if(party.every(a=>a.dead))return 'lost';
 // Unlike solo, one stable ally must never terminate a party with a conscious rescuer.
 if(party.every(a=>a.dead||a.hp===0&&a.stable))return 'stabilized_party_defeat_0hp';
}
export function runPartyTrial(composition:Composition,level:number,seed:number,maxSteps=600){
 if(!Number.isSafeInteger(seed)||seed<0||seed>4294967295||!Number.isInteger(maxSteps)||maxSteps<1)throw new RangeError('Invalid seed/action limit');
 const trace=createHash('sha256');let totalDraws=0,initializationDraws=0,steps=0,rounds=0;
 const actions:Record<string,number>={},rng0=seededRng(seed),rng:RNG=(min,max)=>{const value=rng0(min,max);totalDraws++;trace.update(JSON.stringify([min,max,value]));return value;};
 let initialState:unknown,finalState:unknown;
 const finish=(status:PartyStatus,reason?:string)=>({status,composition,level,seed,steps,rounds,initializationDraws,totalDraws,actions,initialState,finalState,traceHash:trace.digest('hex'),...(reason?{reason}:{})});
 try{
  const actors=createBenchmarkParty(composition,level,rng),combat=beginPartyCombat(actors,rng);
  initializationDraws=totalDraws;
  initialState=structuredClone({players:combat.players,initiative:combat.state.initiative,actors:combat.state.actors,profiles:combat.profiles});
  if(!initializationDraws)return finish('error','No injected initialization dice');
  for(;steps<maxSteps;steps++){
   rounds=combat.state.round;
   const terminal=partyTerminal(combat);if(terminal){finalState=structuredClone(combat.state.actors);return finish(terminal);}
   const views=combat.players.map(id=>({id,view:partyCombatView(combat,actors,id)}));
   const actor=combat.window?views.find(v=>v.view.actions.some(a=>!a.id.startsWith('release-grapple:'))):views.find(v=>v.view.active===v.id);
   if(!actor)return finish('no-result','No simulated seat has an admitted command');
   const choice=partyBotAction(actor.view);
   if(!choice||!actor.view.actions.some(a=>a.id===choice))return finish('no-result','Policy returned no offered command');
   const key=`${actor.id}:${choice}`;actions[key]=(actions[key]??0)+1;
   trace.update(JSON.stringify([combat.state.turn,actor.id,choice,actor.view.self.hp]));
   partyCombatStep(combat,actors,actor.id,choice,rng);
  }
  rounds=combat.state.round;finalState=structuredClone(combat.state.actors);
  return finish(partyTerminal(combat)??'timeout','Action limit reached');
 }catch(error){return finish('error',error instanceof Error?error.message:String(error));}
}
export function partyDmgReference(){
 const reference=JSON.parse(readFileSync(new URL('./party-benchmark-dmg.json',import.meta.url),'utf8')) as {thresholdSource:string;perCharacterXp:Record<string,{low:number;moderate:number;high:number}>;officialComparisonOnly:unknown;runtimeIdentityBoundary:string};
 const partyBudgets=Object.fromEntries(Object.entries(reference.perCharacterXp).map(([level,budget])=>[level,{low:4*budget.low,moderate:4*budget.moderate,high:4*budget.high}]));
 return {...reference,thresholdsStatus:'VERIFIED',partySize:4,partyBudgets};
}
export function partySourceHashes(){
 const paths=new Set<string>();const visit=(path:string)=>{if(paths.has(path))return;paths.add(path);
  for(const m of readFileSync(resolve(root,path),'utf8').matchAll(/(?:from\s*|import\s*\(\s*)['"](\.[^'"]+)['"]/g)){const p=resolve(root,dirname(path),m[1]);if(p.endsWith('.ts'))visit(relative(root,p));}
 };visit('scripts/party-benchmark.ts');paths.add('scripts/party-benchmark-dmg.json');paths.add('package.json');paths.add('package-lock.json');
 return Object.fromEntries([...paths].sort().map(path=>[path,hash(readFileSync(resolve(root,path)))]));
}
export function partyMeasurement(rows:{status:PartyStatus}[],sourceUnchanged:boolean){
 const statuses:PartyStatus[]=['won','lost','stabilized_party_defeat_0hp','timeout','no-result','error'];
 const outcomes=Object.fromEntries(statuses.map(status=>[status,rows.filter(r=>r.status===status).length])) as Record<PartyStatus,number>;
 return {measurementStatus:rows.length>0&&sourceUnchanged&&outcomes.timeout+outcomes['no-result']+outcomes.error===0?'PASS':'HOLD',requested:rows.length,outcomes,winRate:rows.length?outcomes.won/rows.length:null,wilson95:wilson95(outcomes.won,rows.length),balanceAcceptance:'UNPROVEN',dmgXpBudget:{status:'UNAVAILABLE',totalMonsterXp:null,perHeroThreshold:null,partyBudget:null,difficulty:null,verifiedBudgetReference:partyDmgReference(),missingInputs:['Verified XP/CR and source identity for shipped npc-guard and npc-mage','Generic party encounter admission tied to those monster statblocks']}};
}
const integer=(s:string,min:number,max:number)=>{const n=Number(s);if(!Number.isSafeInteger(n)||n<min||n>max)throw new RangeError(`Expected ${min}..${max}`);return n;};
export function partyBenchmarkMain(){
 const runs=integer(process.env.PARTY_RUNS??'20',1,10000),levels=(process.env.PARTY_LEVELS??'1,3,5').split(',').map(v=>integer(v,1,8)),seeds=(process.env.PARTY_SEEDS??'20261223,31415926').split(',').map(v=>integer(v,0,4294967295));
 const compositions=(process.env.PARTY_COMPOSITIONS??'classic,inspiration').split(',') as Composition[],maxSteps=integer(process.env.PARTY_MAX_STEPS??'600',1,10000);
 for(const list of [levels,seeds,compositions])if(!list.length||new Set<string|number>(list).size!==list.length)throw new RangeError('Empty/repeated benchmark scope');
 if(compositions.some(c=>!Object.hasOwn(partyCompositions,c)))throw new RangeError('Unknown composition');
 const sourceHashes=partySourceHashes(),trials:ReturnType<typeof runPartyTrial>[]=[];
 for(const composition of compositions)for(const level of levels)for(const seed of seeds)for(let index=0;index<runs;index++)trials.push(runPartyTrial(composition,level,partyTrialSeed(seed,composition,level,index),maxSteps));
 const sourceHashesAfter=partySourceHashes(),sourceUnchanged=JSON.stringify(sourceHashes)===JSON.stringify(sourceHashesAfter);
 const report={schemaVersion:'aetherion-party-benchmark/v1',generatedAt:new Date().toISOString(),engine:'actual src/party-combat.ts beginPartyCombat + partyCombatStep',encounter:'unmodified shipped gate guard + gate mage; same engine inputs for every composition/level',policy:'party-public-view-v1: explicit offered reactions, rescue downed allies, Inspiration, attack spells, weapon attacks, gestures, end turn; no human decisions automated',configuration:{runs,levels,seeds,compositions,partyCompositions,maxSteps,strictDnd2024:true},sourceHashes,sourceHashesAfter,sourceUnchanged,...partyMeasurement(trials,sourceUnchanged),cells:compositions.flatMap(composition=>levels.map(level=>({composition,level,...partyMeasurement(trials.filter(t=>t.composition===composition&&t.level===level),sourceUnchanged)}))),trials};
 const output=resolve(process.env.PARTY_OUTPUT??resolve(root,'.local',`party-benchmark-${Date.now()}.json`));mkdirSync(dirname(output),{recursive:true});writeFileSync(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify({output,measurementStatus:report.measurementStatus,balanceAcceptance:report.balanceAcceptance,outcomes:report.outcomes}));
 if(report.measurementStatus!=='PASS'||process.env.PARTY_REQUIRE_DMG==='1')process.exitCode=1;
 return report;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)partyBenchmarkMain();
