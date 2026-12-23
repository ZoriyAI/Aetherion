import {createClassBalanceAdapter,runTrial} from './live-balance.ts'
import fs from 'node:fs'
// Frozen independent alpha.6 audit cohort. Outcomes are measurements, never win targets.
if (!process.argv[2]) throw new Error('Supply a new path for the trial record')
const cfg={"levels": [1, 3, 5, 8], "seeds": [2026990201, 2026990202, 2026990203, 2026990204, 2026990205], "classes": ["barbarian", "bard", "cleric", "druid", "fighter", "monk", "paladin", "ranger", "rogue", "sorcerer", "warlock", "wizard"]}
const byClass={},records=[]
for(const id of cfg.classes){
 let n=0
 for(const level of cfg.levels){
  const a=createClassBalanceAdapter(id,level,'boss',true,true)
  for(const seed of cfg.seeds){
    const result=runTrial(a,seed,'live',600)
    records.push({id,level,...result})
    if(result.status==='won') n++
  }
 }
 console.log(id,n);byClass[id]=n
}
console.log({byClass,wins:records.filter(r=>r.status==='won').length,stabilized:records.filter(r=>r.stabilizedDefeat).length,unknown:records.filter(r=>!['won','lost'].includes(r.status)).length})
fs.writeFileSync(process.argv[2],JSON.stringify(records,null,2),{flag:'wx'})
if(records.length!==240||records.some(r=>!['won','lost'].includes(r.status)))process.exitCode=1
