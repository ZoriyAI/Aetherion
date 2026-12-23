/** Reusable, declared120-fight verification. Never reconstructs an old runner.
 * BALANCE_VERIFY_SOURCE=/actual/git-archive/proof BALANCE_VERIFY_OUTPUT=/fresh.json
 * node /path/to/repo/scripts/verify-balance-120.ts
 * Optional BALANCE_VERIFY_COMPARE_SOURCE points to a second REAL source archive.
 * Original architect log omitted class IDs/seeds/runner; original120 identity is UNPROVEN.
 */
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import type {ClassId} from '../src/classes.ts';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const hash=(v:string|Buffer)=>createHash('sha256').update(v).digest('hex');
export const verificationScope={schemaVersion:'aetherion-reg04-admissions/v1',classes:['barbarian','bard','cleric','fighter','rogue','wizard'] as ClassId[],levels:[1,5],trialSeeds:[2026122301,2026122302,2026122303,2026122304,2026122305,2026122306,2026122307,2026122308,2026122309,2026122310],difficulty:'boss' as const,policy:'live' as const,maxSteps:300,strictDnd2024:true,worldFirst:true};
export function verificationAdmissions(){return verificationScope.classes.flatMap(classId=>verificationScope.levels.flatMap(level=>verificationScope.trialSeeds.map(seed=>{const input={classId,level,seed,difficulty:verificationScope.difficulty,policy:verificationScope.policy,maxSteps:verificationScope.maxSteps,strictDnd2024:true,worldFirst:true};return {id:hash(JSON.stringify(input)),...input};})));}
function sourceHashes(source:string){const files:string[]=[];const visit=(dir:string)=>{for(const entry of readdirSync(resolve(source,dir),{withFileTypes:true})){const path=join(dir,entry.name);if(entry.isDirectory())visit(path);else if(entry.isFile()&&/\.(ts|json)$/.test(path))files.push(path);}};for(const dir of ['src','engine','packages'])visit(dir);files.push('scripts/live-balance.ts','package.json','package-lock.json');return Object.fromEntries(files.sort().map(p=>[p,hash(readFileSync(resolve(source,p)))]));}
export async function runVerificationSource(source:string){
 source=resolve(source);const api=await import(pathToFileURL(resolve(source,'scripts/live-balance.ts')).href) as typeof import('./live-balance.ts');
 const before=sourceHashes(source),admissions=verificationAdmissions();
 const trials=admissions.map(admission=>{
  const adapter=api.createClassBalanceAdapter(admission.classId,admission.level,admission.difficulty,true,true),result=api.runTrial(adapter,admission.seed,'live',admission.maxSteps);
  return {admissionId:admission.id,...result,stabilizedDefeat:result.status==='lost'&&result.reason==='Solo defeat (stabilized unconscious at 0 HP while hostile enemy remains; RAW PHB 2024 p. 29)'};
 });
 const after=sourceHashes(source),counts:Record<string,number>={};for(const trial of trials)counts[trial.status]=(counts[trial.status]??0)+1;
 const stabilizedDefeats=trials.filter(t=>t.stabilizedDefeat).length;
 return {source,sourceHashes:before,sourceHashesAfter:after,sourceUnchanged:JSON.stringify(before)===JSON.stringify(after),total:trials.length,counts,stabilizedDefeatsSubsetOfLost:stabilizedDefeats,trials};
}
export function compareVerificationAdmissions(before:Awaited<ReturnType<typeof runVerificationSource>>,after:Awaited<ReturnType<typeof runVerificationSource>>){
 const differences=after.trials.flatMap((trial,index)=>{const prior=before.trials[index];return !prior||prior.admissionId!==trial.admissionId||JSON.stringify(prior.initialState)!==JSON.stringify(trial.initialState)||prior.traceHash!==trial.traceHash||JSON.stringify(prior.actions)!==JSON.stringify(trial.actions)||prior.initializationDraws!==trial.initializationDraws||prior.totalDraws!==trial.totalDraws?[trial.admissionId]:[];});
 return {sameVersionedAdmissions:before.trials.length===after.trials.length&&differences.length===0,differences,comparisonBoundary:'Real separately loaded sources; compare admission IDs, actual initialized state, full RNG/action trace, draw counts and offered commands. No reconstructed old runner.'};
}
export async function verifyBalance120Main(){
 const admissions=verificationAdmissions(),source=resolve(process.env.BALANCE_VERIFY_SOURCE??root),result=await runVerificationSource(source),comparison=process.env.BALANCE_VERIFY_COMPARE_SOURCE?await runVerificationSource(process.env.BALANCE_VERIFY_COMPARE_SOURCE):undefined;
 const paired=comparison?compareVerificationAdmissions(comparison,result):null;
 const report={schemaVersion:'aetherion-reg04-verification/v1',generatedAt:new Date().toISOString(),scope:verificationScope,admissions,admissionSha256:hash(JSON.stringify(admissions)),harnessSha256:hash(readFileSync(fileURLToPath(import.meta.url))),architectEvidence:{originalCounts:{before:{won:73,lost:25,diversion:22},after:{won:73,lost:47,diversion:0},stabilizedLost:22},originalAdmissionIdentity:'UNPROVEN',missing:['Six original class IDs','Ten original seed values','Original runner and maxSteps'],boundary:'Declared deterministic scope is independent. Original counts are evidence only, never required output or a seed-selection target.'},result,comparison,paired,measurementStatus:result.sourceUnchanged&&Object.keys(result.counts).every(k=>['won','lost','diversion'].includes(k))&&(!comparison||comparison.sourceUnchanged&&paired?.sameVersionedAdmissions)?'PASS':'HOLD'};
 const output=resolve(process.env.BALANCE_VERIFY_OUTPUT??`/tmp/aetherion-reg04-120-${Date.now()}.json`);mkdirSync(dirname(output),{recursive:true});writeFileSync(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify({output,admissionSha256:report.admissionSha256,measurementStatus:report.measurementStatus,counts:result.counts,stabilizedDefeatsSubsetOfLost:result.stabilizedDefeatsSubsetOfLost,paired:report.paired}));if(report.measurementStatus!=='PASS')process.exitCode=1;return report;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)await verifyBalance120Main();
