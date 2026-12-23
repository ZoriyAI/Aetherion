/** Bounded subprocess cohorts against the real live adapter. No source/balance mutations. */
import {spawn} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const output=resolve(process.env.STRICT_BALANCE_OUTPUT??join(root,'.local/alpha4',`strict-balance-${new Date().toISOString().replace(/[:.]/g,'-')}`));
const concurrency=Number(process.env.STRICT_BALANCE_WORKERS??8);if(!Number.isInteger(concurrency)||concurrency<1||concurrency>12)throw Error('STRICT_BALANCE_WORKERS must be1..12');
const seeds=[31415926,77777777];
const classes=['barbarian','bard','cleric','druid','fighter','monk','paladin','ranger','rogue','sorcerer','warlock','wizard'];
const tasks=classes.flatMap(id=>['live','reference-legal'].map(policy=>({id,policy})));
mkdirSync(output,{recursive:true});
const sha=buffer=>createHash('sha256').update(buffer).digest('hex');
const inputs=()=>{
 const found=new Set();
 const visit=path=>{if(found.has(path))return;found.add(path);const source=readFileSync(join(root,path),'utf8');
  for(const match of source.matchAll(/(?:from\s*|import\s*\(\s*)['"](\.[^'"]+)['"]/g)){
   const dependency=resolve(root,dirname(path),match[1]);if(dependency.endsWith('.ts'))visit(dependency.slice(root.length+1));
  }
 };
 visit('scripts/live-balance.ts');
 return Object.fromEntries([...found].sort().map(p=>[p,sha(readFileSync(join(root,p)))]));
};
const before=inputs();writeFileSync(join(output,'runtime-inputs-before.json'),JSON.stringify(before,null,2)+'\n',{flag:'wx'});
let cursor=0;const reports=[];
async function worker(){while(cursor<tasks.length){const task=tasks[cursor++],name=`${task.id}-${task.policy}`,path=join(output,name+'.json');
 const env={...process.env,BALANCE_COHORTS:'class-v15',BALANCE_STRICT:'1',BALANCE_CLASSES:task.id,BALANCE_LEVELS:'1,2,3,4,5,6,7,8',BALANCE_DIFFICULTIES:'boss',BALANCE_POLICY:task.policy,BALANCE_SEEDS:seeds.join(','),BALANCE_RUNS:'50',BALANCE_MAX_STEPS:'300',BALANCE_ENFORCE_CI:'0',BALANCE_OUTPUT:path};
 const start=Date.now();const result=await new Promise((res,rej)=>{const child=spawn(process.execPath,['scripts/live-balance.ts'],{cwd:root,env,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';child.stdout.on('data',d=>stdout+=d);child.stderr.on('data',d=>stderr+=d);child.on('error',rej);child.on('exit',code=>res({code,stdout,stderr}));});
 writeFileSync(join(output,name+'.log'),result.stdout+result.stderr,{flag:'wx'});if(result.code!==0)throw Error(`${name}:exit${result.code}`);
 const report=JSON.parse(readFileSync(path,'utf8'));reports.push({name,path,elapsedMs:Date.now()-start,report});process.stdout.write(`${name} ${reports.length}/${tasks.length}\n`);
}}
await Promise.all(Array.from({length:concurrency},worker));
const after=inputs(),runtimeSourceUnchanged=JSON.stringify(before)===JSON.stringify(after);
writeFileSync(join(output,'runtime-inputs-after.json'),JSON.stringify(after,null,2)+'\n',{flag:'wx'});
const rows=reports.flatMap(({report})=>report.rows.map(row=>({...row,policy:report.configuration.policy,strictDnd2024:report.configuration.strictDnd2024})));
const stabilizedDefeats=rows.reduce((n,r)=>n+(r.stabilizedDefeats??0),0);
const outcomes={};for(const row of rows)for(const [key,n]of Object.entries(row.outcomes))outcomes[key]=(outcomes[key]??0)+n;
const summary={schemaVersion:1,generatedAt:new Date().toISOString(),command:'STRICT_BALANCE_WORKERS=8 node scripts/strict-balance.mjs',output,concurrency,runtimeSourceUnchanged,telemetryContract:'owner-reg04-lost-stabilized-subset/v1',stabilizedDefeats,totalRequested:rows.reduce((n,r)=>n+r.requested,0),outcomes,fullSourceUnchangedByCohort:reports.map(({name,report})=>({name,sourceUnchanged:report.sourceUnchanged})),measurementScope:'historical-solo-diagnostics',partyBalanceAcceptance:'UNPROVEN',policyClassifications:{live:'current-live-strategy','reference-legal':'historical-passive-comparator'},configuration:{classes,levels:[1,2,3,4,5,6,7,8],policies:['live','reference-legal'],seeds,runs:50,difficulty:'boss',strictDnd2024:true,maxSteps:300},rows};
writeFileSync(join(output,'summary.json'),JSON.stringify(summary,null,2)+'\n',{flag:'wx'});
const columns=['identity','level','policy','seed','requested','winRate','wilsonLow','wilsonHigh','won','lost','diversion','timeout','no-result','error','unavailable'];
writeFileSync(join(output,'cells.csv'),[[...columns,'stabilizedDefeatsSubsetOfLost'].join(','),...rows.map(r=>[r.identity,r.level,r.policy,r.seed,r.requested,r.winRate,r.wilson95?.[0],r.wilson95?.[1],...columns.slice(8).map(k=>r.outcomes[k]),r.stabilizedDefeats??0].join(','))].join('\n')+'\n',{flag:'wx'});
console.log(JSON.stringify({output,runtimeSourceUnchanged,totalRequested:summary.totalRequested,outcomes}));if(!runtimeSourceUnchanged)process.exitCode=1;
