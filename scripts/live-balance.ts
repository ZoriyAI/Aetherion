/** Actual src/game.ts benchmark. No autonomous Python model or result substitution.
 * Run: node scripts/live-balance.ts
 * BALANCE_RUNS=200 BALANCE_SEEDS=20261222,20261223 BALANCE_LEVELS=1,5
 * BALANCE_COHORTS=audit,pilot BALANCE_DIFFICULTIES=boss BALANCE_POLICY=reference
 * BALANCE_OUTPUT=/explicit/report.json BALANCE_ENFORCE_CI=1
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, resolve, relative, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import * as engine from '../src/game.ts';
import { startSession, sessionAct, sessionView } from '../src/session.ts';
import { CLASS_CATALOG } from '../src/classes.ts';
import type { ClassId } from '../src/classes.ts';
import { ARCHETYPES } from '../src/contract.ts';
import type { Action } from '../src/contract.ts';
import type { Game, RNG } from '../src/game.ts';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const hash=(value:string|Buffer)=>createHash('sha256').update(value).digest('hex');
const t=(ru:string,en:string)=>({ru,en});
const L=(g:Game,value:{ru:string,en:string})=>g.config.locale==='ru-RU'?value.ru:value.en;
// Frozen from fa3ec3e src/game.ts recommendBattleAction; its complete original
// source SHA256 is 1a03f4c22ed28685c3ea809bd1641ce50d94b93e3ea6a2632bd051f17a815235.
// Only function name and implicit legalActions default differ. Reasons are retained.
function referenceRecommendation(g:Game,available:Action[]):{id:string,reason:string}|undefined{
 const legal=(id:string)=>available.some(a=>a.id===id);const pick=(id:string,ru:string,en:string)=>legal(id)?{id,reason:L(g,t(ru,en))}:undefined;
 if(g.pending)return pick('roll','Результат уже зафиксирован; раскройте бросок.','The result is committed; reveal the roll.');if(g.phase==='death')return pick(g.inventory.potion>0?'potion':'death-save','Сначала стабилизируйте героя.','Stabilize your hero first.');if(!g.enemy)return;
 const e=g.enemy;const healingNeeded=g.hero.hp<=Math.min(g.hero.maxHp*.5,e.damage);
 if(healingNeeded&&legal('healing-word'))return pick('healing-word','Лечение бонусным действием сохраняет действие для заговора.','Bonus-action healing leaves your action for a cantrip.');
 if(healingNeeded&&legal('second-wind'))return pick('second-wind','Второе дыхание не расходует основное действие.','Second wind preserves your main action.');
 if(healingNeeded&&legal('potion'))return pick('potion','Подлечитесь до следующего удара.','Recover before the next hit.');
 if(e.intent==='nova')return pick('guard','Вспышка телеграфирована: укрытие даёт преимущество на спасбросок.','The nova is telegraphed: cover grants advantage on the save.');
 if(g.config.archetype==='VANGUARD'&&legal('skill'))return pick('skill','Боевой транс защищает от физических ударов; затем атакуйте.','Battle trance protects against physical hits; then attack.');
 if(e.minion&&e.minion.hp>0&&g.combatTarget!=='minion')return pick('target-minion','Сначала устраните миньона, чтобы уменьшить число вражеских атак.','Defeat the minion first to reduce enemy attacks.');
 if(['VANGUARD','STRIKER'].includes(g.config.archetype)&&e.zone>0&&legal('move'))return pick('move','Используйте бесплатное движение, чтобы восстановить дистанцию оружия.','Use your free movement to restore weapon range.');
 if(g.config.archetype==='SUPPORT'){if(g.role.concentration==='spirit-guardians'&&e.zone!==0&&legal('move'))return pick('move','Верните врага в область стражей.','Bring the enemy back into the guardians aura.');if(g.role.concentration==='spiritual-weapon'&&legal('spiritual-strike'))return pick('spiritual-strike','Атакуйте духовным оружием бонусным действием.','Attack with your spiritual weapon as a bonus action.');if(g.hero.level>=5&&e.hp>20&&legal('spirit-guardians')&&g.role.concentration!=='spirit-guardians'){if(e.zone!==0&&legal('move'))return pick('move','Сблизьтесь для области духовных стражей.','Close in for the spirit guardians aura.');return pick('spirit-guardians','Стражи наносят урон на ходе врага, пока вы лечите и укрываетесь.','Guardians deal damage on the enemy turn while you heal and defend.');}if(legal('spiritual-weapon')&&!g.role.concentration&&e.hp>18)return pick('spiritual-weapon','Создайте источник бонусных атак; концентрация уязвима к урону.','Create bonus-action attacks; damage can break concentration.');if(legal('guiding-bolt')&&!g.role.concentration)return pick('guiding-bolt','Направляющий снаряд наносит урон и открывает следующую атаку.','Guiding bolt deals damage and sets up the next attack.');return pick('attack','Заговор не тратит ячейки и усиливается на пятом уровне.','Your cantrip costs no slots and improves at level five.');}
 const useSkill=(g.config.archetype==='CASTER')||(g.config.archetype==='SPECIALIST'&&!g.buffs.summon)||(g.config.archetype==='MARKSMAN'&&!e.mark)||(g.config.archetype==='STRIKER'&&g.hero.level<5&&e.zone!==2);
 return useSkill&&legal('skill')?pick('skill','Используйте классовую возможность в подходящей позиции.','Use your class ability from a suitable position.'):pick('attack','Сохраните ресурсы и продолжайте давление.','Conserve resources and maintain pressure.');
}

export function wilson95(wins:number,n:number):[number,number]|null {
 if(n===0)return null;
 if(!Number.isInteger(wins)||!Number.isInteger(n)||n<0||wins<0||wins>n)throw new RangeError('Invalid binomial counts');
 const z=1.959963984540054,p=wins/n,d=1+z*z/n;
 const center=(p+z*z/(2*n))/d,margin=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/d;
 return [Math.max(0,center-margin),Math.min(1,center+margin)];
}
export function seededRng(seed:number):RNG {
 let state=(seed>>>0)||1;
 return(min,max)=>{state^=state<<13;state^=state>>>17;state^=state<<5;return min+(state>>>0)%(max-min+1);};
}
function trialSeed(seed:number,identity:string,level:number,difficulty:string,trial:number){
 return createHash('sha256').update(JSON.stringify([seed,identity,level,difficulty,trial])).digest().readUInt32BE(0);
}
type Policy='reference'|'reference-legal'|'live';
type Status='won'|'lost'|'timeout'|'no-result'|'diversion'|'error'|'unavailable';
type Trial={status:Status,seed:number,steps:number,rounds:number,initializationDraws:number,totalDraws:number,traceHash:string,actions:Record<string,number>,potionsAtZero:number,deathEntries:number,roundOneDowns:number,legalDeathFallbacks:number,initialState?:unknown,reason?:string};
type Adapter={create:(rng:RNG)=>Game,actions:(g:Game)=>Action[],act:(g:Game,id:string,rng:RNG)=>Game};
export function runTrial(adapter:Adapter,seed:number,policy:Policy,maxSteps:number):Trial {
 const trace=createHash('sha256'),counts:Record<string,number>={};let draws=0,initDraws=0,steps=0,rounds=0,potionsAtZero=0,deathEntries=0,roundOneDowns=0,legalDeathFallbacks=0,initialState:unknown;
 const random=seededRng(seed);const rng:RNG=(min,max)=>{const value=random(min,max);draws++;trace.update(JSON.stringify([min,max,value]));return value;};
 const finish=(status:Status,reason?:string):Trial=>({status,seed,steps,rounds,initializationDraws:initDraws,totalDraws:draws,traceHash:trace.digest('hex'),actions:counts,potionsAtZero,deathEntries,roundOneDowns,legalDeathFallbacks,initialState,...(reason?{reason}:{})});
 try {
  let g=adapter.create(rng);initDraws=draws;
  initialState={hero:{...g.hero},tempHP:g.tempHP,equipped:g.equipped,inventory:g.inventory,enemy:structuredClone(g.enemy),initiative:g.initiative};
  if(!g.enemy)return finish('unavailable','Constructor did not initialize an encounter');
  if(g.hero.hp<=0){deathEntries++;if(g.enemy.round<=1)roundOneDowns++;}
  if(!initDraws)return finish('error','No injected random draws during encounter initialization');
  const victoryFlag=g.enemy.difficulty==='boss'?'boss':'warden';
  for(;steps<maxSteps;steps++){
   if(!g.enemy&&g.hero.hp>0&&g.flags.includes(victoryFlag))return finish('won');
   if(g.phase==='epilogue'&&!g.flags.includes(victoryFlag))return finish('lost','Terminal defeat');
   if(!g.enemy)return finish('diversion','Encounter ended without victory flag (stabilization/retreat)');
   rounds=Math.max(rounds,g.enemy.round);
   const available=adapter.actions(g);
   let choice=policy==='live'?engine.recommendBattleAction(g,available):referenceRecommendation(g,available);
   if(!choice&&policy==='reference-legal'&&g.phase==='death'&&!g.pending&&available.some(a=>a.id==='death-save')){choice={id:'death-save',reason:'Explicit reference-legal correction: unavailable downed potion becomes death save'};legalDeathFallbacks++;}
   if(!choice)return finish('no-result','Recommendation returned no legal action');
   if(!available.some(a=>a.id===choice.id))return finish('error','Recommendation selected an unavailable action: '+choice.id);
   counts[choice.id]=(counts[choice.id]??0)+1;trace.update(JSON.stringify([choice.id,g.hero.hp,g.enemy.hp,g.enemy.round,g.phase]));
   if(choice.id==='potion'&&g.hero.hp<=0)potionsAtZero++;
   const beforeHP=g.hero.hp,beforeRound=g.enemy.round;g=adapter.act(g,choice.id,rng);if(g.hero.hp<=0&&beforeHP>0){deathEntries++;if(beforeRound<=1)roundOneDowns++;}
  }
  // A victory on exactly the action limit is still a completed battle.
  if(!g.enemy&&g.hero.hp>0&&g.flags.includes(victoryFlag))return finish('won');
  if(g.phase==='epilogue'&&!g.flags.includes(victoryFlag))return finish('lost','Terminal defeat at action limit');
  return finish('timeout','Action limit reached');
 }catch(error){return finish('error',error instanceof Error?error.message:String(error));}
}
function stampSources(){
 const files:string[]=[];
 const visit=(directory:string)=>{for(const entry of readdirSync(resolve(root,directory),{withFileTypes:true})){const path=join(directory,entry.name);if(entry.isDirectory())visit(path);else if(entry.isFile()&&/\.(?:ts|json)$/.test(path))files.push(path);}};
 for(const directory of ['src','engine','packages'])visit(directory);
 files.push('package.json','package-lock.json','scripts/live-balance.ts');
 return Object.fromEntries(files.sort().map(path=>[path,hash(readFileSync(resolve(root,path)))]));
}
function csvEnv(name:string,defaults:string[]){return process.env[name]?.split(',').map(x=>x.trim()).filter(Boolean)??defaults;}
function integer(value:string|number,min:number,max:number,name:string){const n=Number(value);if(!Number.isSafeInteger(n)||n<min||n>max)throw new RangeError(name+' outside '+min+'..'+max);return n;}
export async function main(){
 const runs=integer(process.env.BALANCE_RUNS??200,1,10000,'BALANCE_RUNS');
 const seeds=csvEnv('BALANCE_SEEDS',[process.env.BALANCE_SEED??'20261222']).map(x=>integer(x,0,4294967295,'seed'));
 const levels=csvEnv('BALANCE_LEVELS',['1','5']).map(x=>integer(x,1,8,'level'));
 const difficulties=csvEnv('BALANCE_DIFFICULTIES',['boss']);if(difficulties.some(x=>!['low','moderate','high','boss'].includes(x)))throw new Error('Unknown difficulty');
 const cohorts=csvEnv('BALANCE_COHORTS',['audit','pilot']);if(cohorts.some(x=>!['audit','pilot'].includes(x)))throw new Error('Unknown cohort');
 const policy=process.env.BALANCE_POLICY??'reference';if(!['reference','reference-legal','live'].includes(policy))throw new Error('Unknown policy');
 const maxSteps=integer(process.env.BALANCE_MAX_STEPS??300,1,10000,'BALANCE_MAX_STEPS');
 const sourceHashes=stampSources();const rows:unknown[]=[];
 const prepare=(engine as unknown as {createBalanceHero?:(a:Game['config']['archetype'],level:number,rng:RNG,eliteSteps?:number,config?:Partial<Game['config']>)=>Game}).createBalanceHero;
 const subjects=[...(cohorts.includes('audit')?ARCHETYPES.map(archetype=>({cohort:'audit',id:archetype,archetype,classId:undefined as ClassId|undefined})):[]),...(cohorts.includes('pilot')?CLASS_CATALOG.map(c=>({cohort:'pilot',id:c.id,archetype:c.archetype,classId:c.id})):[])];
 for(const seed of seeds)for(const subject of subjects)for(const level of levels)for(const tier of difficulties){
  const difficulty=tier as 'low'|'moderate'|'high'|'boss';
  const outcomes:Record<Status,number>={won:0,lost:0,timeout:0,'no-result':0,diversion:0,error:0,unavailable:0};
  const failures:unknown[]=[],traces=createHash('sha256'),actions:Record<string,number>={};let potionsAtZero=0,deathEntries=0,roundOneDowns=0,roundOneDownTrials=0,legalDeathFallbacks=0,rounds=0,initDraws=0,draws=0,initialState:unknown;
  for(let n=0;n<runs;n++){
   const derivedSeed=trialSeed(seed,subject.cohort+':'+subject.id,level,difficulty,n);
   let result:Trial;
   if(subject.classId&&!prepare)result={status:'unavailable',seed:derivedSeed,steps:0,rounds:0,initializationDraws:0,totalDraws:0,traceHash:'',actions:{},potionsAtZero:0,deathEntries:0,roundOneDowns:0,legalDeathFallbacks:0,reason:'No pre-combat pilot constructor; starting pilot after initiative would change initial conditions'};
   else result=runTrial({
    create:(rng)=>{
     if(!subject.classId)return engine.createBalanceEncounter(subject.archetype,level,difficulty,rng);
     let g=startSession(prepare!(subject.archetype,level,rng,0,{classId:subject.classId,abilityMode:'standard'}));
     const key=CLASS_CATALOG.find(c=>c.id===subject.classId)!.key;
     // Isolated fresh benchmark characters resolve earned choices through the real API.
     for(let choice=0;choice<16;choice++){const view=sessionView(g);const setup=view.actions.find(a=>a.id.startsWith('pilot:subclass:'))??view.actions.find(a=>a.id.startsWith('pilot:asi:')&&a.id.endsWith(':'+key));if(!setup)break;g=sessionAct(g,setup.id,undefined,rng);}
     return engine.beginEncounter(g,difficulty,rng);
    },
    actions:g=>subject.classId?sessionView(g).actions:engine.legalActions(g),
    act:(g,id,rng)=>subject.classId?sessionAct(g,id,undefined,rng):engine.act(g,id,undefined,rng)
   },derivedSeed,policy as Policy,maxSteps);
   outcomes[result.status]++;traces.update(JSON.stringify([n,result]));initialState??=result.initialState;rounds+=result.rounds;potionsAtZero+=result.potionsAtZero;deathEntries+=result.deathEntries;roundOneDowns+=result.roundOneDowns;roundOneDownTrials+=Number(result.roundOneDowns>0);legalDeathFallbacks+=result.legalDeathFallbacks;initDraws+=result.initializationDraws;draws+=result.totalDraws;
   for(const [id,count]of Object.entries(result.actions))actions[id]=(actions[id]??0)+count;
   if(!['won','lost'].includes(result.status)&&failures.length<5)failures.push({trial:n,seed:derivedSeed,status:result.status,reason:result.reason});
  }
  const attempted=runs-outcomes.unavailable,completed=outcomes.won+outcomes.lost+outcomes.diversion,winRate=attempted?outcomes.won/attempted:null;
  const target=difficulty==='boss'?[.45,.73]:difficulty==='moderate'?[.68,.92]:null;
  const unresolved=outcomes.timeout+outcomes['no-result']+outcomes.error;
  const row={seed,cohort:subject.cohort,identity:subject.id,archetype:subject.archetype,level,difficulty,requested:runs,attempted,completed,outcomes,winRate,wilson95:wilson95(outcomes.won,attempted),completedWinRate:completed?outcomes.won/completed:null,target,pointEstimateWithinTarget:winRate!==null&&target!==null&&winRate>=target[0]&&winRate<=target[1],verificationComplete:attempted===runs&&unresolved===0,meanRounds:attempted?rounds/attempted:null,potionsAtZero,deathEntries,roundOneDowns,roundOneDownTrials,legalDeathFallbacks,initializationDraws:initDraws,totalDraws:draws,traceHash:traces.digest('hex'),actions,initialState,failures};
  rows.push(row);process.stderr.write(JSON.stringify({identity:subject.id,level,difficulty,seed,winRate,outcomes})+'\n');
 }
 const hashesAfter=stampSources(),sourceUnchanged=JSON.stringify(sourceHashes)===JSON.stringify(hashesAfter);
 let sourceRevision=process.env.BALANCE_SOURCE_REVISION??null;
 try{if(execFileSync('git',['rev-parse','--show-toplevel'],{cwd:root,encoding:'utf8'}).trim()===root)sourceRevision=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();}catch{/* Archive source identity uses explicit revision and exact hashes. */}
 const typed=rows as {verificationComplete:boolean,pointEstimateWithinTarget:boolean}[];
 const report={schemaVersion:1,engine:'actual src/game.ts + session pilot adapter',sourceRevision,node:process.version,generatedAt:new Date().toISOString(),sourceHashes,sourceHashesAfter:sourceUnchanged?undefined:hashesAfter,sourceUnchanged,configuration:{runs,seeds,levels,difficulties,cohorts,maxSteps,policy},policyBoundary:'reference-legal preserves all frozen attack choices and only replaces an unavailable downed potion request with a legal death-save. Every replacement is counted. Live policy is independent and separately stamped.',reference:{revision:'fa3ec3e',policy:'recommendBattleAction',sourceSha256:'1a03f4c22ed28685c3ea809bd1641ce50d94b93e3ea6a2632bd051f17a815235',limitation:'Audit artifact includes JSON results but not run_game_and_exploits.mjs. Frozen exported recommender is exact; original runner seed/fallback cannot be proven.'},denominators:'winRate = wins / all attempted including failures, timeout, diversion, no-result; unavailable excluded from attempted but fails completeness. Stabilization/retreat diversion is a completed non-victory; timeout/no-result/error remain incomplete. completedWinRate is diagnostic only. Wilson 95% uses attempted. CI requires all requested trials, no unresolved outcomes, point estimates within audit target. CI overlap alone does not pass.',pilotBoundary:'12 real class chassis and sessionAct, Standard Array; first offered subclass and earned +2 primary-ability ASI via sessionAct before initiative; configured role action policy. This measures shipped pilot adapters, not unsupported full PHB class action catalogs. No forced outcome or per-class opponent changes.',status:sourceUnchanged&&typed.every(r=>r.verificationComplete&&r.pointEstimateWithinTarget)?'PASS':'FAIL',rows};
 const output=resolve(process.env.BALANCE_OUTPUT??join(root,'evidence',`live-balance-${seeds.join('-')}-${runs}-${Date.now()}.json`));mkdirSync(dirname(output),{recursive:true});writeFileSync(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify({output,status:report.status,sourceUnchanged,rows:rows.length}));
 if(process.env.BALANCE_ENFORCE_CI==='1'&&report.status!=='PASS')process.exitCode=1;
 return report;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)await main();
