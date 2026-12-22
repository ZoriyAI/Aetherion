# Live v15 class combat measurement

Actual server/session combat: 12 classes × L1–L8 × boss × 200 attempts × 1 seed(s) = 19,200 trials; 300-command limit. No class/opponent calibration or forced trial outcomes.

- Measurement: PASS; identical source snapshots across workers and unchanged during all shards: true.
- Point estimates: 31/96 within the existing boss target; balance OUTSIDE_TARGET.
- Wilson 95%: 28 cells wholly below target, 26 wholly above, 42 overlap; 0 unavailable. These are individual, unadjusted intervals, not simultaneous 95% coverage of all cells.
- Outcomes: won=11336, lost=3848, timeout=0, no-result=0, diversion=4016, error=0, unavailable=0. Every attempted trial remains in the win denominator.
- Non-victories: 7864, including 4016 stabilizations/retreats. Incomplete outcomes: 0; excluded unavailable attempts: 0.
- Class commands: 71538; downed entries: 9519; round-one downs: 470 in 467 trials. A down is not proof of instant death.
- Diagnostic aggregate win fraction: 59.0% across different classes and levels.
- Snapshot SHA-256: `b36cf513b080f9b105a4f5305788ed2a96f05aabe1c168a7d56c69ba280945a4`; changed since measurement: none.
- Fresh world roster/human/default background; first legal offered origin, training and subclass selections; earned +2 primary ASI, then highest eligible secondary. Real sessionAct choices before initiative.
- Interpretation: this measures the available class loadouts and shipped live recommendation policy. It does not establish optimal strategy or implementation of every PHB option. The actionMix section retains exact observed bard and monk command counts; action availability and loadout limitations require separate source inspection.

| Class | L1 | L2 | L3 | L4 | L5 | L6 | L7 | L8 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| barbarian | 68.5% | 67.0% | 69.5% | 74.5% | 97.5% | 93.0% | 92.0% | 96.5% |
| bard | 4.0% | 3.0% | 4.0% | 3.0% | 23.5% | 18.0% | 22.0% | 26.5% |
| cleric | 46.5% | 35.5% | 59.5% | 53.5% | 75.0% | 63.5% | 69.0% | 73.5% |
| druid | 26.5% | 22.5% | 27.5% | 22.5% | 52.5% | 36.0% | 42.5% | 44.0% |
| fighter | 77.0% | 83.5% | 80.0% | 80.0% | 95.0% | 94.0% | 93.5% | 93.0% |
| monk | 80.0% | 71.5% | 91.5% | 98.5% | 99.5% | 100.0% | 100.0% | 100.0% |
| paladin | 53.5% | 53.0% | 52.0% | 60.5% | 82.0% | 81.0% | 82.0% | 79.0% |
| ranger | 51.5% | 31.0% | 45.0% | 33.0% | 68.5% | 74.0% | 73.5% | 72.5% |
| rogue | 65.0% | 30.5% | 24.0% | 27.5% | 34.5% | 29.0% | 26.0% | 22.0% |
| sorcerer | 84.5% | 73.5% | 86.0% | 83.5% | 64.0% | 73.0% | 68.5% | 65.5% |
| warlock | 48.5% | 20.5% | 18.5% | 7.0% | 54.0% | 45.0% | 38.0% | 38.0% |
| wizard | 83.5% | 67.0% | 94.0% | 76.0% | 70.5% | 72.5% | 71.5% | 65.0% |

Detailed intervals and command counts: `docs/balance-v15-live.json`. Summaries omit generated character fixture dumps; existing player saves are never read.

Rebuild this summary:

```sh
node scripts/aggregate-live-balance.ts 'docs/balance-v15-live' 'artifacts/live-release-a2-200-1.json' 'artifacts/live-release-a2-200-2.json' 'artifacts/live-release-a2-200-3.json' 'artifacts/live-release-a2-200-4.json' 'artifacts/live-release-a2-200-5.json' 'artifacts/live-release-a2-200-6.json' 'artifacts/live-release-a2-200-7.json' 'artifacts/live-release-a2-200-8.json' 'artifacts/live-release-a2-200-9.json' 'artifacts/live-release-a2-200-10.json' 'artifacts/live-release-a2-200-11.json' 'artifacts/live-release-a2-200-12.json' 'artifacts/live-release-a2-200-13.json' 'artifacts/live-release-a2-200-14.json' 'artifacts/live-release-a2-200-15.json' 'artifacts/live-release-a2-200-16.json'
```

Rerun primary shards (launch independently for parallel execution):

```sh
BALANCE_RUNS=200 BALANCE_SEEDS='20261222' BALANCE_COHORTS=class-v15 BALANCE_POLICY=live BALANCE_DIFFICULTIES=boss BALANCE_LEVELS='1,2' BALANCE_CLASSES='barbarian,bard,cleric' BALANCE_OUTPUT='artifacts/live-v15-recheck-200-1.json' node scripts/live-balance.ts
BALANCE_RUNS=200 BALANCE_SEEDS='20261222' BALANCE_COHORTS=class-v15 BALANCE_POLICY=live BALANCE_DIFFICULTIES=boss BALANCE_LEVELS='3,4' BALANCE_CLASSES='barbarian,bard,cleric' BALANCE_OUTPUT='artifacts/live-v15-recheck-200-2.json' node scripts/live-balance.ts
BALANCE_RUNS=200 BALANCE_SEEDS='20261222' BALANCE_COHORTS=class-v15 BALANCE_POLICY=live BALANCE_DIFFICULTIES=boss BALANCE_LEVELS='5,6' BALANCE_CLASSES='barbarian,bard,cleric' BALANCE_OUTPUT='artifacts/live-v15-recheck-200-3.json' node scripts/live-balance.ts
BALANCE_RUNS=200 BALANCE_SEEDS='20261222' BALANCE_COHORTS=class-v15 BALANCE_POLICY=live BALANCE_DIFFICULTIES=boss BALANCE_LEVELS='7,8' BALANCE_CLASSES='barbarian,bard,cleric' BALANCE_OUTPUT='artifacts/live-v15-recheck-200-4.json' node scripts/live-balance.ts
BALANCE_RUNS=200 BALANCE_SEEDS='20261222' BALANCE_COHORTS=class-v15 BALANCE_POLICY=live BALANCE_DIFFICULTIES=boss BALANCE_LEVELS='1,2' BALANCE_CLASSES='druid,fighter,monk' BALANCE_OUTPUT='artifacts/live-v15-recheck-200-5.json' node scripts/live-balance.ts
BALANCE_RUNS=200 BALANCE_SEEDS='20261222' BALANCE_COHORTS=class-v15 BALANCE_POLICY=live BALANCE_DIFFICULTIES=boss BALANCE_LEVELS='3,4' BALANCE_CLASSES='druid,fighter,monk' BALANCE_OUTPUT='artifacts/live-v15-recheck-200-6.json' node scripts/live-balance.ts
BALANCE_RUNS=200 BALANCE_SEEDS='20261222' BALANCE_COHORTS=class-v15 BALANCE_POLICY=live BALANCE_DIFFICULTIES=boss BALANCE_LEVELS='5,6' BALANCE_CLASSES='druid,fighter,monk' BALANCE_OUTPUT='artifacts/live-v15-recheck-200-7.json' node scripts/live-balance.ts
BALANCE_RUNS=200 BALANCE_SEEDS='20261222' BALANCE_COHORTS=class-v15 BALANCE_POLICY=live BALANCE_DIFFICULTIES=boss BALANCE_LEVELS='7,8' BALANCE_CLASSES='druid,fighter,monk' BALANCE_OUTPUT='artifacts/live-v15-recheck-200-8.json' node scripts/live-balance.ts
BALANCE_RUNS=200 BALANCE_SEEDS='20261222' BALANCE_COHORTS=class-v15 BALANCE_POLICY=live BALANCE_DIFFICULTIES=boss BALANCE_LEVELS='1,2' BALANCE_CLASSES='paladin,ranger,rogue' BALANCE_OUTPUT='artifacts/live-v15-recheck-200-9.json' node scripts/live-balance.ts
BALANCE_RUNS=200 BALANCE_SEEDS='20261222' BALANCE_COHORTS=class-v15 BALANCE_POLICY=live BALANCE_DIFFICULTIES=boss BALANCE_LEVELS='3,4' BALANCE_CLASSES='paladin,ranger,rogue' BALANCE_OUTPUT='artifacts/live-v15-recheck-200-10.json' node scripts/live-balance.ts
BALANCE_RUNS=200 BALANCE_SEEDS='20261222' BALANCE_COHORTS=class-v15 BALANCE_POLICY=live BALANCE_DIFFICULTIES=boss BALANCE_LEVELS='5,6' BALANCE_CLASSES='paladin,ranger,rogue' BALANCE_OUTPUT='artifacts/live-v15-recheck-200-11.json' node scripts/live-balance.ts
BALANCE_RUNS=200 BALANCE_SEEDS='20261222' BALANCE_COHORTS=class-v15 BALANCE_POLICY=live BALANCE_DIFFICULTIES=boss BALANCE_LEVELS='7,8' BALANCE_CLASSES='paladin,ranger,rogue' BALANCE_OUTPUT='artifacts/live-v15-recheck-200-12.json' node scripts/live-balance.ts
BALANCE_RUNS=200 BALANCE_SEEDS='20261222' BALANCE_COHORTS=class-v15 BALANCE_POLICY=live BALANCE_DIFFICULTIES=boss BALANCE_LEVELS='1,2' BALANCE_CLASSES='sorcerer,warlock,wizard' BALANCE_OUTPUT='artifacts/live-v15-recheck-200-13.json' node scripts/live-balance.ts
BALANCE_RUNS=200 BALANCE_SEEDS='20261222' BALANCE_COHORTS=class-v15 BALANCE_POLICY=live BALANCE_DIFFICULTIES=boss BALANCE_LEVELS='3,4' BALANCE_CLASSES='sorcerer,warlock,wizard' BALANCE_OUTPUT='artifacts/live-v15-recheck-200-14.json' node scripts/live-balance.ts
BALANCE_RUNS=200 BALANCE_SEEDS='20261222' BALANCE_COHORTS=class-v15 BALANCE_POLICY=live BALANCE_DIFFICULTIES=boss BALANCE_LEVELS='5,6' BALANCE_CLASSES='sorcerer,warlock,wizard' BALANCE_OUTPUT='artifacts/live-v15-recheck-200-15.json' node scripts/live-balance.ts
BALANCE_RUNS=200 BALANCE_SEEDS='20261222' BALANCE_COHORTS=class-v15 BALANCE_POLICY=live BALANCE_DIFFICULTIES=boss BALANCE_LEVELS='7,8' BALANCE_CLASSES='sorcerer,warlock,wizard' BALANCE_OUTPUT='artifacts/live-v15-recheck-200-16.json' node scripts/live-balance.ts
```

Outputs use exclusive creation; choose fresh output names when reproducing. Primary shard files remain unchanged.
