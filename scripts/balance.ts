import { runMatrix, calibrateElite } from '../src/rules-simulation.ts';
import { createHash } from 'node:crypto';
import { ARCHETYPES } from '../src/contract.ts';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
const paths=['src/game.ts','src/rules-content.ts','src/rules-roles.ts','src/rules-simulation.ts','packages/rules-engine/index.ts','scripts/balance.ts'];
const sourceHashes=Object.fromEntries(paths.map(p=>[p,createHash('sha256').update(readFileSync(p)).digest('hex')]));
const runs=Number(process.env.BALANCE_RUNS||1000),seed=Number(process.env.BALANCE_SEED||20261222)>>>0;
const auto=false; // v6 replaces the v4 automatic HP/DPR escalator with one threat budget.
const steps=Number(process.env.BALANCE_ELITE_STEPS||0);
const selected=process.env.BALANCE_PROFILES;const profiles:('fresh'|'day')[]=selected==='fresh'?['fresh']:selected==='day'?['day']:['fresh','day'];
const calibration=auto?calibrateElite(ARCHETYPES,[1,3,5,8],Math.min(runs,100),seed,3):undefined;
const rows=runMatrix(ARCHETYPES,[1,3,5,8],runs,seed,calibration?.eliteSteps??steps,profiles);
const sourceUnchanged=paths.every(p=>sourceHashes[p]===createHash('sha256').update(readFileSync(p)).digest('hex'));
const ciStatus=rows.every(r=>r.withinTarget)&&calibration?.converged!==false?'PASS':'FAIL';
const report={ciStatus,sourceUnchanged,schemaVersion:6,engineRevision:'v6-level-anchored-threat-budget-real-actions',sourceHashes,seed,rng:'xorshift32, deterministic independent cell/run seeds',runsPerCell:runs,profiles,levels:[1,3,5,8],eliteSteps:calibration?.eliteSteps??steps,calibration,
 policy:'Real runtime constructors and act/roll transitions; Standard Array; level4 ASI; level5 martial extra attacks and cantrip upgrades; starting equipment, +1 atlevel3, +2 cloak atlevel5. No allies/weakness/inspiration. Shared player-facing recommendation policy. All solo battles permit up to2 carried potions under the live belt cap; Ward tempHP/+1AC refreshes on permitted rests. Day carries HP, slots, loot and legitimate progression across Low→Moderate→ShortRest→High/Boss; entry levels are recorded. No stat/resource resets between day stages.',
 monsterScaling:'v6 docs13section5 and audit.py level-anchored threat budget only; gear cap1.48, tier2DPR L5+9/L6+2.5, refHP10.5+6.35L, partyDPRscale0.58. High72%main/28%minion; Boss62%main/18%legendary/20%minion (L1 no minion:78%main/22%legendary). Independent attack rolls; no v4 XP×CR double multiplication. Gate/cover/limited Indomitable retained; real polyhedral damage packets approximate each nominal DPR share. Same constructors for live and tests.',
 acceptance:'Agent simulation. Authoritative v6 audit.py win bands Low90–100%,Moderate75–93%,High58–77%,Boss50–70%. Rounds and winnerHP remain measured observations without invented v6 gates. Per-class cells are stricter than the reference Python model aggregates; independent live evidence. No class-dependent opponents, no result replacement, no v4 auto-escalator. Source hashes captured before simulation; sourceUnchanged verifies end readback.',rows};
mkdirSync('evidence',{recursive:true});const path=`evidence/balance-v6-${seed}-${runs}-${Date.now()}.json`;writeFileSync(path,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({path,ciStatus,sourceUnchanged,rows:rows.length,fights:rows.reduce((n,r)=>n+r.attempts,0),withinTarget:rows.filter(r=>r.withinTarget).length,outsideTarget:rows.filter(r=>!r.withinTarget).length,highHardFailures:rows.filter(r=>r.hardFail).length,timeouts:rows.reduce((n,r)=>n+r.timeouts,0),byDifficulty:Object.fromEntries(['low','moderate','high','boss'].map(t=>{const rs=rows.filter(r=>r.difficulty===t&&r.profile==='fresh');return[t,{meanWin:rs.reduce((n,r)=>n+r.winRate,0)/rs.length,meanRounds:rs.reduce((n,r)=>n+r.meanRounds,0)/rs.length,meanWinnerHP:rs.reduce((n,r)=>n+r.meanWinnerHP,0)/rs.length}];}))},null,2));
if(process.env.BALANCE_ENFORCE_CI==='1'&&(!sourceUnchanged||rows.some(r=>!r.withinTarget)||calibration?.converged===false))process.exitCode=1;
