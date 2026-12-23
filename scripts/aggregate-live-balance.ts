/** Rebuild a relative-path summary from retained primary live-balance JSON shards.
 * node scripts/aggregate-live-balance.ts artifacts/live-v15-summary artifacts/live-v15-shard-1.json ...
 * Outputs <base>.json and <base>.md with exclusive creation; never overwrites prior evidence.
 */
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {dirname,resolve,relative,isAbsolute} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {CLASS_CATALOG} from '../src/classes.ts'
import {outcomeSummary,normalizeSoloOutcomes,type Status,type LegacyOutcomeCounts} from './live-balance.ts'

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const statuses:Status[]=['won','lost','timeout','no-result','diversion','error','unavailable']
const hash=(value:string|Buffer)=>createHash('sha256').update(value).digest('hex')
const shellQuote=(value:string)=>"'"+value.replaceAll("'","'\\''")+"'"
type Row={seed:number,cohort:string,identity:string,level:number,difficulty:string,requested:number,attempted:number,outcomes:LegacyOutcomeCounts,stabilizedDefeats?:number,winRate:number|null,wilson95:[number,number]|null,target:[number,number]|null,pointEstimateWithinTarget:boolean,roundOneDowns:number,roundOneDownTrials:number,deathEntries:number,actions:Record<string,number>,initialState?:unknown}
type Shard={sourceHashes:Record<string,string>,sourceHashesAfter?:Record<string,string>,sourceUnchanged:boolean,rows:Row[],configuration:{runs:number,seeds:number[],levels:number[],difficulties:string[],cohorts:string[],classIds:string[],maxSteps:number,policy:string}}
const canonical=(source:Record<string,string>)=>JSON.stringify(Object.fromEntries(Object.entries(source).sort(([a],[b])=>a.localeCompare(b))))
function localPath(path:string){
 if(isAbsolute(path))throw new RangeError('Evidence paths must be relative to the repository')
 const normalized=relative(root,resolve(root,path))
 if(normalized==='..'||normalized.startsWith('../'))throw new RangeError('Evidence path is outside the repository')
 return normalized
}
export function aggregateLiveBalance(shards:Shard[],paths:string[]){
 if(!shards.length||shards.length!==paths.length)throw new RangeError('One relative source path per shard is required')
 const sourceHashes=shards[0].sourceHashes,rows=shards.flatMap(shard=>shard.rows)
 if(!Object.keys(sourceHashes).length)throw new RangeError('Source snapshot hashes are required')
 for(const [path,value]of Object.entries(sourceHashes)){localPath(path);if(!/^[a-f0-9]{64}$/.test(value))throw new RangeError('Invalid source hash')}
 const seen=new Set<string>(),seeds=[...new Set(rows.map(row=>row.seed))],runs=shards[0].configuration.runs
 if(!Number.isSafeInteger(runs)||runs<1)throw new RangeError('Invalid attempts per cell')
 const allSourceSnapshotsMatch=shards.every(shard=>canonical(shard.sourceHashes)===canonical(sourceHashes))
 const sourceUnchanged=allSourceSnapshotsMatch&&shards.every(shard=>shard.sourceUnchanged)
 const sourceChangesDuringRun=shards.map((shard,i)=>({shard:localPath(paths[i]),files:shard.sourceUnchanged?[]:shard.sourceHashesAfter?[...new Set([...Object.keys(shard.sourceHashes),...Object.keys(shard.sourceHashesAfter)])].filter(path=>shard.sourceHashes[path]!==shard.sourceHashesAfter![path]).map(localPath):null}))
 const totals=Object.fromEntries(statuses.map(status=>[status,0])) as Record<Status,number>
 const intervals={below95:0,above95:0,overlaps95:0,unavailable:0}
 const actionMix:{bard:Record<string,number>,monk:Record<string,number>}={bard:{},monk:{}}
 let stabilizedDefeats=0,classActions=0,deathEntries=0,roundOneDowns=0,roundOneDownTrials=0
 for(const row of rows){
  const key=JSON.stringify([row.seed,row.cohort,row.identity,row.level,row.difficulty])
  if(seen.has(key))throw new RangeError('Duplicate class/level/difficulty/seed cell');seen.add(key)
  if(row.cohort!=='class-v15'||row.difficulty!=='boss'||row.requested!==runs||!CLASS_CATALOG.some(c=>c.id===row.identity)||row.level<1||row.level>8||!Number.isSafeInteger(row.level)||!Number.isSafeInteger(row.seed)||row.seed<0||row.seed>4294967295)throw new RangeError('Unexpected matrix cell')
  if(statuses.some(status=>!Number.isSafeInteger(row.outcomes[status])||row.outcomes[status]<0))throw new RangeError('Missing or invalid outcome count')
  const summary=outcomeSummary(row.outcomes,row.requested)
  if(summary.attempted!==row.attempted||summary.winRate!==row.winRate||JSON.stringify(summary.wilson95)!==JSON.stringify(row.wilson95))throw new RangeError('Primary report denominator or interval mismatch')
  if(row.target&&row.pointEstimateWithinTarget!==(row.winRate!==null&&row.winRate>=row.target[0]&&row.winRate<=row.target[1]))throw new RangeError('Primary point-estimate target classification mismatch')
  const normalized=normalizeSoloOutcomes(row.outcomes),stable=row.stabilizedDefeats??row.outcomes.stabilized_defeat_0hp??0;
  if(!Number.isSafeInteger(stable)||stable<0||stable>normalized.lost)throw new RangeError('Stabilized defeats must be a subset of lost');
  stabilizedDefeats+=stable;for(const status of statuses)totals[status]+=normalized[status]
  for(const [id,count]of Object.entries(row.actions))if(id.startsWith('class:'))classActions+=count
  if(row.identity==='bard'||row.identity==='monk')for(const [id,count]of Object.entries(row.actions))actionMix[row.identity][id]=(actionMix[row.identity][id]??0)+count
  deathEntries+=row.deathEntries;roundOneDowns+=row.roundOneDowns;roundOneDownTrials+=row.roundOneDownTrials
  if(!row.wilson95||!row.target)intervals.unavailable++
  else if(row.wilson95[1]<row.target[0])intervals.below95++
  else if(row.wilson95[0]>row.target[1])intervals.above95++
  else intervals.overlaps95++
 }
 if(rows.length!==96*seeds.length||shards.some(shard=>shard.configuration.maxSteps!==300||shard.configuration.policy!=='live'))throw new RangeError('Expected complete 12 × L1–L8 boss matrix and 300-step live policy')
 const requested=rows.reduce((n,row)=>n+row.requested,0),summary=outcomeSummary(totals,requested)
 return {schemaVersion:'aetherion-live-class-balance/v15',configuration:{classes:12,levels:[1,2,3,4,5,6,7,8],difficulty:'boss',runsPerCell:runs,seeds,requested,maxSteps:300,policy:'live',workers:shards.length},sourceUnchanged,allSourceSnapshotsMatch,sourceChangesDuringRun,snapshotSha256:hash(canonical(sourceHashes)),sourceHashes,measurementStatus:sourceUnchanged&&summary.verificationComplete?'PASS':'HOLD',measurementScope:'solo-diagnostic',partyBalanceAcceptance:'UNPROVEN',historicalDiversionBoundary:'Primary rows remain unchanged. Historical standalone stabilized_defeat_0hp counts merge into canonical lost only in aggregate totals; original diversion cannot be reconstructed without trial state. stabilizedDefeats is a subset of lost.',balanceStatus:'DIAGNOSTIC_ONLY',withinTargetCells:rows.filter(row=>row.pointEstimateWithinTarget).length,intervals,actionMix,totals,stabilizedDefeats,...summary,classActions,deathEntries,roundOneDowns,roundOneDownTrials,nonVictories:requested-totals.won,shards:paths.map(localPath),rows:rows.map(({initialState:_generatedFixture,...row})=>row)}
}
export function aggregateMain(base:string,inputPaths:string[]){
 base=localPath(base);inputPaths=inputPaths.map(localPath)
 const shards=inputPaths.map(path=>JSON.parse(readFileSync(resolve(root,path),'utf8')) as Shard)
 const aggregate=aggregateLiveBalance(shards,inputPaths)
 const changedNow=Object.entries(aggregate.sourceHashes).filter(([path,expected])=>hash(readFileSync(resolve(root,path)))!==expected).map(([path])=>path)
 const result={...aggregate,generatedAt:new Date().toISOString(),aggregator:{path:'scripts/aggregate-live-balance.ts',sha256:hash(readFileSync(fileURLToPath(import.meta.url)))},changedNow}
 const percent=(value:number|null)=>value===null?'—':(value*100).toFixed(1)+'%'
 let markdown=`# Live v15 class combat measurement\n\nActual server/session combat: 12 classes × L1–L8 × boss × ${result.configuration.runsPerCell} attempts × ${result.configuration.seeds.length} seed(s) = ${result.configuration.requested.toLocaleString('en-US')} trials; 300-command limit. No class/opponent calibration or forced trial outcomes.\n\n- Measurement: ${result.measurementStatus}; identical source snapshots across workers and unchanged during all shards: ${result.sourceUnchanged}.\n- Point estimates: ${result.withinTargetCells}/${result.rows.length} within the existing boss target; balance ${result.balanceStatus}.\n- Wilson 95%: ${result.intervals.below95} cells wholly below target, ${result.intervals.above95} wholly above, ${result.intervals.overlaps95} overlap; ${result.intervals.unavailable} unavailable. These are individual, unadjusted intervals, not simultaneous 95% coverage of all cells.\n- Outcomes: ${Object.entries(result.totals).map(([status,count])=>status+'='+count).join(', ')}. Every attempted trial remains in the win denominator.\n- Non-victories: ${result.nonVictories}, including ${result.stabilizedDefeats} stabilized defeats already included in lost and ${result.totals.diversion} diversions (historical shards may combine stabilization and retreat). Incomplete outcomes: ${result.unresolved}; excluded unavailable attempts: ${result.totals.unavailable}.\n- Class commands: ${result.classActions}; downed entries: ${result.deathEntries}; round-one downs: ${result.roundOneDowns} in ${result.roundOneDownTrials} trials. A down is not proof of instant death.\n- Diagnostic aggregate win fraction: ${percent(result.winRate)} across different classes and levels.\n- Snapshot SHA-256: \`${result.snapshotSha256}\`; changed since measurement: ${changedNow.join(', ')||'none'}.\n- Fresh world roster/human/default background; first legal offered origin, training and subclass selections; earned +2 primary ASI, then highest eligible secondary. Real sessionAct choices before initiative.\n- Interpretation: this measures the available class loadouts and shipped live recommendation policy. It does not establish optimal strategy or implementation of every PHB option. The actionMix section retains exact observed bard and monk command counts; action availability and loadout limitations require separate source inspection.\n\n| Class | L1 | L2 | L3 | L4 | L5 | L6 | L7 | L8 |\n|---|---:|---:|---:|---:|---:|---:|---:|---:|\n`
 for(const c of CLASS_CATALOG)markdown+='| '+c.id+' | '+[1,2,3,4,5,6,7,8].map(level=>{
  const cells=result.rows.filter(row=>row.identity===c.id&&row.level===level),attempted=cells.reduce((n,row)=>n+row.attempted,0),won=cells.reduce((n,row)=>n+row.outcomes.won,0)
  return percent(attempted?won/attempted:null)
 }).join(' | ')+' |\n'
 markdown+=`\nDetailed intervals and command counts: \`${base}.json\`. Summaries omit generated character fixture dumps; existing player saves are never read.\n\nRebuild this summary:\n\n\`\`\`sh\nnode scripts/aggregate-live-balance.ts ${shellQuote(base)} ${inputPaths.map(shellQuote).join(' ')}\n\`\`\`\n\nRerun primary shards (launch independently for parallel execution):\n\n\`\`\`sh\n`
 for(const [i,shard]of shards.entries()){
  const ids=[...new Set(shard.rows.map(row=>row.identity))],levels=[...new Set(shard.rows.map(row=>row.level))].sort((a,b)=>a-b),seeds=[...new Set(shard.rows.map(row=>row.seed))]
  markdown+=`BALANCE_RUNS=${result.configuration.runsPerCell} BALANCE_SEEDS=${shellQuote(seeds.join(','))} BALANCE_COHORTS=class-v15 BALANCE_POLICY=live BALANCE_DIFFICULTIES=boss BALANCE_LEVELS=${shellQuote(levels.join(','))} BALANCE_CLASSES=${shellQuote(ids.join(','))} BALANCE_OUTPUT='artifacts/live-v15-recheck-${result.configuration.runsPerCell}-${i+1}.json' node scripts/live-balance.ts\n`
 }
 markdown+='```\n\nOutputs use exclusive creation; choose fresh output names when reproducing. Primary shard files remain unchanged.\n'
 writeFileSync(resolve(root,base+'.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'})
 writeFileSync(resolve(root,base+'.md'),markdown,{flag:'wx'})
 console.log(JSON.stringify({summary:base+'.md',measurementStatus:result.measurementStatus,balanceStatus:result.balanceStatus,intervals:result.intervals,totals:result.totals,snapshotSha256:result.snapshotSha256,changedNow}))
 return result
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [base,...paths]=process.argv.slice(2)
 if(!base||!paths.length)throw new RangeError('Usage: node scripts/aggregate-live-balance.ts <relative-output-base> <relative-shard-json> ...')
 aggregateMain(base,paths)
}
