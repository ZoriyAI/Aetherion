/** Genuine four-seat party engine measurement. No opponent/HP/rule calibration.
 * PARTY_RUNS=20 PARTY_LEVELS=1,3,5 PARTY_SEEDS=20261223,31415926
 * PARTY_OUTPUT=/fresh/report.json node scripts/party-benchmark.ts
 * PARTY_REQUIRE_DMG=1 selects and verifies a real SRD encounter before simulation.
 */
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {dirname,resolve,relative} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createClassBalanceAdapter,seededRng,wilson95} from './live-balance.ts';
import {beginPartyCombat,partyCombatStep,partyCombatView,type PartyCombat} from '../src/party-combat.ts';
import {buildSrdEncounter,verifySrdEncounter} from '../src/party-encounter.ts';
import {createSrdPartyFoe,SRD_PARTY_FOES} from '../src/srd-party-foes.ts';
import type {Session} from '../src/session.ts';
import type {RNG} from '../src/game.ts';
import type {ClassId} from '../src/classes.ts';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const hash=(v:string|Buffer)=>createHash('sha256').update(v).digest('hex');
export const partyCompositions={classic:['fighter','cleric','wizard','rogue'],inspiration:['fighter','cleric','wizard','bard']} satisfies Record<string,ClassId[]>;
export type Composition=keyof typeof partyCompositions;
export type PartyStatus='won'|'lost'|'stabilized_party_defeat_0hp'|'timeout'|'no-result'|'error';
type View=ReturnType<typeof partyCombatView>;
export type PartyXpProof=ReturnType<typeof verifySrdEncounter>;
export type PartyTrialOptions={requireDmg?:boolean};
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
 // Move only using the active seat's public positions and offered commands.
 const approaches=actions.filter(a=>a.id.startsWith('approach:'));
 if(approaches.length){
  if(!view.self.actionAvailable&&view.self.attacksRemaining===0)return find('end-turn');
  const tokens=view.tacticalScene.tokens,origin=tokens[view.active!];
  const gap=(action:typeof approaches[number])=>{
   const target=tokens[action.id.slice('approach:'.length)];
   return Math.max(Math.abs(origin.x-target.x),Math.abs(origin.y-target.y),Math.abs(origin.z-target.z));
  };
  return approaches.sort((a,b)=>gap(a)-gap(b))[0].id;
 }
 const self=view.participants.find(p=>p.id===view.active);
 if(self){
  const enemies=view.participants.filter(p=>p.side==='enemy'&&!p.dead).sort((a,b)=>Math.abs(a.position-self.position)-Math.abs(b.position-self.position));
  const target=enemies[0];
  if(target){const direction=Math.sign(target.position-self.position)*5;if(direction){const move=find(`move:${direction}`);if(move)return move;}}
 }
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
export function runPartyTrial(composition:Composition,level:number,seed:number,maxSteps=600,options:PartyTrialOptions={}){
 if(!Number.isSafeInteger(seed)||seed<0||seed>4294967295||!Number.isInteger(maxSteps)||maxSteps<1)throw new RangeError('Invalid seed/action limit');
 const trace=createHash('sha256');let totalDraws=0,initializationDraws=0,steps=0,rounds=0;
 const actions:Record<string,number>={},rng0=seededRng(seed),rng:RNG=(min,max)=>{const value=rng0(min,max);totalDraws++;trace.update(JSON.stringify([min,max,value]));return value;};
 let initialState:unknown,finalState:unknown,encounterPlan:ReturnType<typeof buildSrdEncounter>|undefined,encounterProof:PartyXpProof|undefined,encounterIdentity:string|undefined;
 const encounterMode=options.requireDmg?'srd-dmg':'authored-gate';
 const finish=(status:PartyStatus,reason?:string)=>({status,composition,level,seed,steps,rounds,initializationDraws,totalDraws,actions,initialState,finalState,encounterMode,encounterPlan,encounterProof,encounterIdentity,traceHash:trace.digest('hex'),...(reason?{reason}:{})});
 try{
  const actors=createBenchmarkParty(composition,level,rng);
  if(options.requireDmg)encounterPlan=buildSrdEncounter(actors,'moderate');
  const combat=beginPartyCombat(actors,rng,encounterPlan?{srdEncounter:encounterPlan}:{});
  if(options.requireDmg){encounterProof=structuredClone(verifySrdEncounter(combat,actors));encounterIdentity=hash(JSON.stringify(encounterProof));}

  initializationDraws=totalDraws;
  initialState=structuredClone({players:combat.players,initiative:combat.state.initiative,actors:combat.state.actors,profiles:combat.profiles,monsters:combat.monsters,locale:combat.locale});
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
 const levels=Object.keys(reference.perCharacterXp);
 if(!reference.thresholdSource.startsWith('https://www.dndbeyond.com/')||levels.length!==8||levels.some(level=>String(Number(level))!==level||!Number.isInteger(Number(level))||Number(level)<1||Number(level)>8))throw new RangeError('Invalid official XP reference scope');
 for(const budget of Object.values(reference.perCharacterXp))if(!budget||Object.keys(budget).sort().join(',')!=='high,low,moderate'||![budget.low,budget.moderate,budget.high].every(n=>Number.isSafeInteger(n)&&n>0)||budget.low>budget.moderate||budget.moderate>budget.high)throw new RangeError('Invalid official XP budget reference');
 const partyBudgets=Object.fromEntries(Object.entries(reference.perCharacterXp).map(([level,budget])=>[level,{low:4*budget.low,moderate:4*budget.moderate,high:4*budget.high}]));
 return {...reference,thresholdsStatus:'VERIFIED',partySize:4,partyBudgets};
}
export function partySourceHashes(){
 const paths=new Set<string>();const visit=(path:string)=>{if(paths.has(path))return;paths.add(path);
  for(const m of readFileSync(resolve(root,path),'utf8').matchAll(/(?:from\s*|import\s*\(\s*)['"](\.[^'"]+)['"]/g)){const p=resolve(root,dirname(path),m[1]);if(p.endsWith('.ts'))visit(relative(root,p));}
 };visit('scripts/party-benchmark.ts');paths.add('scripts/party-benchmark-dmg.json');paths.add('docs/srd-review/entities.monster.jsonl');paths.add('package.json');paths.add('package-lock.json');
 return Object.fromEntries([...paths].sort().map(path=>[path,hash(readFileSync(resolve(root,path)))]));
}
export function partyMeasurement(rows:{status:PartyStatus}[],sourceUnchanged:boolean){
 const statuses:PartyStatus[]=['won','lost','stabilized_party_defeat_0hp','timeout','no-result','error'];
 const outcomes=Object.fromEntries(statuses.map(status=>[status,rows.filter(r=>r?.status===status).length])) as Record<PartyStatus,number>;
 const recognized=Object.values(outcomes).reduce((sum,n)=>sum+n,0);
 return {measurementStatus:rows.length>0&&recognized===rows.length&&sourceUnchanged&&outcomes.timeout+outcomes['no-result']+outcomes.error===0?'PASS':'HOLD',requested:rows.length,outcomes,winRate:rows.length?outcomes.won/rows.length:null,wilson95:wilson95(outcomes.won,rows.length),balanceAcceptance:'UNPROVEN',dmgXpBudget:{status:'UNAVAILABLE',totalMonsterXp:null,perHeroThreshold:null,partyBudget:null,difficulty:null,verifiedBudgetReference:partyDmgReference(),missingInputs:['Verified XP/CR and source identity for shipped npc-guard and npc-mage','Generic party encounter admission tied to those monster statblocks']}};
}
type XpTrial={status:PartyStatus;composition:Composition;level:number;seed:number;encounterMode?:string;encounterProof?:PartyXpProof;encounterIdentity?:string;encounterPlan?:ReturnType<typeof buildSrdEncounter>;initialState?:unknown};
/** The evidence concerns the admitted XP budget only, never a desired win rate. */
export function partyXpMeasurement(rows:XpTrial[],sourceUnchanged:boolean,expectedTrialKeys?:string[]){
 const failures:string[]=[],keys=rows.map(row=>JSON.stringify([row.composition,row.level,row.seed]));
 if(!rows.length)failures.push('Empty trial scope');
 if(!sourceUnchanged)failures.push('Source drift');
 if(new Set(keys).size!==keys.length)failures.push('Repeated trial identity');
 if(expectedTrialKeys&&(new Set(expectedTrialKeys).size!==expectedTrialKeys.length||JSON.stringify([...keys].sort())!==JSON.stringify([...expectedTrialKeys].sort())))failures.push('Trial scope differs from requested sample');
 const reference=partyDmgReference();
 const proofs=rows.map((row,index)=>{
  const proof=row.encounterProof,key=keys[index],failureCount=failures.length;
  const fail=(reason:string)=>failures.push(`${key}: ${reason}`);
  if(!Number.isSafeInteger(row.seed)||row.seed<0||row.seed>4294967295||!Number.isSafeInteger(row.level)||row.level<1||row.level>8||!Object.hasOwn(partyCompositions,row.composition))fail('Invalid trial identity');
  if(!['won','lost','stabilized_party_defeat_0hp'].includes(row.status))fail('Uncompleted or unknown trial outcome');
  if(row.encounterMode!=='srd-dmg'||!proof){fail('Missing verified SRD encounter');return null;}
  if(!isDeepStrictEqual(row.encounterPlan,proof))fail('Encounter plan and proof differ');
  try{
   const actors=createBenchmarkParty(row.composition,row.level,seededRng(row.seed));
   if(!isDeepStrictEqual(buildSrdEncounter(actors,'moderate'),proof))fail('Encounter differs from the requested server selection');
  }catch{fail('Invalid trial party identity');}
  const initial=row.initialState as {players?:unknown;actors?:Record<string,{id?:string;side?:string}>;profiles?:Record<string,{name?:string}>;monsters?:Record<string,{block?:{id?:string;source?:string;name?:string}}> ;locale?:string}|undefined;
  if(!initial?.actors||!initial.profiles||!initial.monsters||!Array.isArray(initial.players))fail('Missing actual combat identity evidence');
  const expectedPlayers=Object.hasOwn(partyCompositions,row.composition)?partyCompositions[row.composition].map((_,i)=>`seat-${i+1}`):[];
  if(!isDeepStrictEqual(initial?.players,expectedPlayers))fail('Actual player identities differ from the benchmark party');
  const budget=reference.perCharacterXp[String(row.level)];
  if(!budget||!Object.hasOwn(budget,proof.difficulty)||!Number.isSafeInteger(proof.budget)||proof.budget!==4*budget[proof.difficulty])fail('Invalid party budget');
  if(!Array.isArray(proof.foes)||!proof.foes.length){fail('Empty enemy roster');return null;}
  const ids=new Set<string>();let total=0;
  for(const foe of proof.foes){
   if(!foe||typeof foe.id!=='string'||!foe.id||ids.has(foe.id)||typeof foe.key!=='string'||!foe.key||typeof foe.source!=='string'||!foe.source||typeof foe.cr!=='string'||!/^(?:0|1\/[248]|[1-9]|[12]\d|30)$/.test(foe.cr)||!Number.isSafeInteger(foe.xp)||foe.xp<0){fail('Invalid or repeated enemy identity');continue;}
   ids.add(foe.id);total+=foe.xp;
   if(!Object.hasOwn(SRD_PARTY_FOES,foe.key)){fail('Unknown canonical SRD monster');continue;}
   const canonical=SRD_PARTY_FOES[foe.key];
   if(foe.xp!==canonical.xp||foe.cr!==canonical.cr||foe.source!==canonical.source||!isDeepStrictEqual(foe.provenance,canonical.provenance))fail('Canonical SRD XP, CR, source or provenance substituted');
   if(!isDeepStrictEqual(initial?.monsters?.[foe.id]?.block,createSrdPartyFoe(foe.key,foe.id).block))fail('Executable monster statblock drift');
   const group=proof.foes.filter(f=>f.key===foe.key),name=initial?.locale==='en-US'?canonical.nameEn:canonical.nameRu;
   const expectedName=group.length>1?name+' '+(1+group.indexOf(foe)):name;
   if(initial?.actors?.[foe.id]?.id!==foe.id||initial.actors[foe.id].side!=='enemy'||initial.profiles?.[foe.id]?.name!==expectedName||initial.monsters?.[foe.id]?.block?.id!==foe.id||initial.monsters[foe.id].block?.source!==canonical.source||initial.monsters[foe.id].block?.name!==canonical.nameEn)fail('Actual enemy actor identity or name differs from the roster');
  }
  if(initial?.actors&&!isDeepStrictEqual(Object.keys(initial.actors).sort(),[...expectedPlayers,...ids].sort()))fail('Actual combat actor set differs from the roster');
  if(initial?.actors&&!isDeepStrictEqual(Object.values(initial.actors).filter(a=>a.side==='enemy').map(a=>a.id).sort(),[...ids].sort()))fail('Actual enemy set differs from the roster');
  if(!Number.isSafeInteger(proof.totalXp)||proof.totalXp<=0||total!==proof.totalXp||proof.totalXp>proof.budget)fail('Invalid monster XP total or exceeded budget');
  const identity=hash(JSON.stringify(proof));if(identity!==row.encounterIdentity)fail('Encounter proof identity mismatch');
  return failures.length===failureCount?{trialKey:key,encounterIdentity:identity,...proof}:null;
 });
 return {status:failures.length?'UNAVAILABLE':'VERIFIED',acceptanceSubject:'SRD encounter admission and official XP budget for the complete requested sample',sampleIdentity:hash(JSON.stringify(keys.map((key,i)=>[key,rows[i].encounterIdentity??null]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))))),verifiedTrials:proofs.filter(Boolean).length,requested:rows.length,failures,proofs,balanceAcceptance:'UNPROVEN',limitation:'Observed win rate measures this simulated policy against these encounters; it is not proof of game balance.'};
}
const integer=(s:string,min:number,max:number)=>{const n=Number(s);if(!s.trim()||!Number.isSafeInteger(n)||n<min||n>max)throw new RangeError(`Expected ${min}..${max}`);return n;};
export function partyBenchmarkMain(){
 const runs=integer(process.env.PARTY_RUNS??'20',1,10000),levels=(process.env.PARTY_LEVELS??'1,3,5').split(',').map(v=>integer(v,1,8)),seeds=(process.env.PARTY_SEEDS??'20261223,31415926').split(',').map(v=>integer(v,0,4294967295));
 const compositions=(process.env.PARTY_COMPOSITIONS??'classic,inspiration').split(',') as Composition[],maxSteps=integer(process.env.PARTY_MAX_STEPS??'600',1,10000);
 for(const list of [levels,seeds,compositions])if(!list.length||new Set<string|number>(list).size!==list.length)throw new RangeError('Empty/repeated benchmark scope');
 if(compositions.some(c=>!Object.hasOwn(partyCompositions,c)))throw new RangeError('Unknown composition');
 const requireDmg=process.env.PARTY_REQUIRE_DMG==='1',sourceHashes=partySourceHashes(),trials:ReturnType<typeof runPartyTrial>[]=[],expectedTrialKeys:string[]=[];
 for(const composition of compositions)for(const level of levels)for(const seed of seeds)for(let index=0;index<runs;index++){const trialSeed=partyTrialSeed(seed,composition,level,index);expectedTrialKeys.push(JSON.stringify([composition,level,trialSeed]));trials.push(runPartyTrial(composition,level,trialSeed,maxSteps,{requireDmg}));}
 const sourceHashesAfter=partySourceHashes(),sourceUnchanged=JSON.stringify(sourceHashes)===JSON.stringify(sourceHashesAfter);
 const xpMeasurement=requireDmg?partyXpMeasurement(trials,sourceUnchanged,expectedTrialKeys):undefined;
 const report={schemaVersion:'aetherion-party-benchmark/v1',generatedAt:new Date().toISOString(),engine:'actual src/party-combat.ts beginPartyCombat + partyCombatStep',encounter:requireDmg?'verified SRD encounter selected for each party at moderate official XP budget':'unmodified shipped gate guard + gate mage; same engine inputs for every composition/level',policy:'party-public-view-v3: explicit offered reactions, rescue downed allies, Inspiration, attack spells, weapon attacks, gestures, offered movement toward the nearest enemy, end turn; no human decisions automated',configuration:{runs,levels,seeds,compositions,partyCompositions,maxSteps,strictDnd2024:true,requireDmg},sourceHashes,sourceHashesAfter,sourceUnchanged,...partyMeasurement(trials,sourceUnchanged),...(xpMeasurement?{dmgXpBudget:xpMeasurement}:{}),cells:compositions.flatMap(composition=>levels.map(level=>({composition,level,...partyMeasurement(trials.filter(t=>t.composition===composition&&t.level===level),sourceUnchanged),...(requireDmg?{dmgXpBudget:partyXpMeasurement(trials.filter(t=>t.composition===composition&&t.level===level),sourceUnchanged)}:{})}))),trials};
 const sampleIdentity=hash(JSON.stringify({configuration:report.configuration,sourceHashes,expectedTrialKeys,trials:trials.map(t=>({composition:t.composition,level:t.level,seed:t.seed,status:t.status,traceHash:t.traceHash,encounterIdentity:t.encounterIdentity??null}))}));
 const fullReport={...report,sampleIdentity};
 const output=resolve(process.env.PARTY_OUTPUT??resolve(root,'.local',`party-benchmark-${Date.now()}.json`));mkdirSync(dirname(output),{recursive:true});writeFileSync(output,JSON.stringify(fullReport,null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify({output,measurementStatus:report.measurementStatus,balanceAcceptance:report.balanceAcceptance,...(xpMeasurement?{xpBudgetStatus:xpMeasurement.status,sampleIdentity}:{}),outcomes:report.outcomes}));
 if(report.measurementStatus!=='PASS'||requireDmg&&xpMeasurement?.status!=='VERIFIED')process.exitCode=1;
 return fullReport;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)partyBenchmarkMain();
