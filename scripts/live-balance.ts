/** Actual src/game.ts benchmark. No autonomous Python model or result substitution.
 * Run: node scripts/live-balance.ts
 * BALANCE_RUNS=200 BALANCE_SEEDS=20261222,20261223 BALANCE_LEVELS=1,5
 * BALANCE_COHORTS=audit,pilot BALANCE_DIFFICULTIES=boss BALANCE_POLICY=reference
 * BALANCE_OUTPUT=/explicit/report.json BALANCE_ENFORCE_CI=1
 * Strict: BALANCE_STRICT=1 BALANCE_COHORTS=class-v15 BALANCE_POLICY=live node scripts/live-balance.ts
 * V15: BALANCE_COHORTS=class-v15 BALANCE_POLICY=live node scripts/live-balance.ts
 * class-v15 defaults: 12 classes, L1–L8, moderate + boss, 300 actions, all outcomes.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, resolve, relative, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import * as engine from '../src/game.ts';
import { startSession, sessionAct, sessionView } from '../src/session.ts';
import { CLASS_CATALOG } from '../src/classes.ts';
import {buildWorldRoster} from '../src/world-roster.ts';
import {pilotActions,type PilotState} from '../src/progression.ts';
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
export type Status='won'|'lost'|'timeout'|'no-result'|'diversion'|'error'|'unavailable';
export const STABILIZED_SOLO_DEFEAT_REASON='Solo defeat (stabilized unconscious at 0 HP while hostile enemy remains; RAW PHB 2024 p. 29)';
export type LegacyOutcomeCounts=Record<Status,number>&{stabilized_defeat_0hp?:number};
export function normalizeSoloOutcomes(outcomes:LegacyOutcomeCounts):Record<Status,number>{
 const {stabilized_defeat_0hp=0,...canonical}=outcomes;
 if(!Number.isSafeInteger(stabilized_defeat_0hp)||stabilized_defeat_0hp<0)throw new RangeError('Invalid historical stabilization count');
 return {...canonical,lost:canonical.lost+stabilized_defeat_0hp};
}
type Trial={stabilizedDefeat:boolean,status:Status,seed:number,steps:number,rounds:number,initializationDraws:number,totalDraws:number,traceHash:string,actions:Record<string,number>,potionsAtZero:number,deathEntries:number,roundOneDowns:number,legalDeathFallbacks:number,legalSmiteDeclines:number,legalTurnEnds:number,initialState?:unknown,reason?:string};
type Adapter={create:(rng:RNG)=>Game,actions:(g:Game)=>Action[],act:(g:Game,id:string,rng:RNG)=>Game};
export function outcomeSummary(outcomes:LegacyOutcomeCounts,requested:number){
 if(!Number.isSafeInteger(requested)||requested<1||Object.values(outcomes).some(n=>!Number.isSafeInteger(n)||n<0)||Object.values(outcomes).reduce((sum,n)=>sum+n,0)!==requested)throw new RangeError('Outcome counts must partition every requested trial');
 const attempted=requested-outcomes.unavailable,completed=outcomes.won+outcomes.lost+outcomes.diversion+(outcomes.stabilized_defeat_0hp??0);
 const unresolved=outcomes.timeout+outcomes['no-result']+outcomes.error;
 return {attempted,completed,unresolved,winRate:attempted?outcomes.won/attempted:null,wilson95:wilson95(outcomes.won,attempted),completedWinRate:completed?outcomes.won/completed:null,verificationComplete:attempted===requested&&unresolved===0};
}
/** Build the actual session character before initiative. No per-class opponent adjustments. */
export function createClassBalanceAdapter(classId:ClassId,level:number,difficulty:'low'|'moderate'|'high'|'boss',worldFirst=true,strictDnd2024=false,initializeEncounter=true):Adapter{
 const definition=CLASS_CATALOG.find(c=>c.id===classId);if(!definition)throw new RangeError('Unknown balance class');
 if(!Number.isInteger(level)||level<1||level>8)throw new RangeError('Balance class level must be 1..8');
 const config={locale:'en-US' as const,setting:'fantasy' as const,heroName:'Balance adventurer',archetype:definition.archetype,classId,abilityMode:'standard' as const,tone:'heroic',worldPrompt:'A connected world of local communities, materials and traditions.',lines:'',veils:''};
 const worldRoster=worldFirst?buildWorldRoster(config,'balance-v15-world'):undefined;
 return {
  create:rng=>{
   let g=startSession(engine.createBalanceHero(definition.archetype,level,rng,0,{classId,strictDnd2024,abilityMode:'standard',...(worldRoster?{worldRoster}:{}),...(worldFirst?{speciesId:'human',culturePath:'follow'}:{})}));
   for(let choice=0;choice<32;choice++){
    const actions=pilotActions(g),abilities=(g as Game&{pilot:PilotState}).pilot.sheet.abilities;
    const primaryASI=actions.find(a=>a.id.startsWith('pilot:asi:')&&a.id.endsWith(':'+definition.key));
    const secondaryASI=worldFirst?actions.filter(a=>a.id.startsWith('pilot:asi:')).sort((a,b)=>(abilities[b.id.split(':').at(-1) as keyof typeof abilities]??0)-(abilities[a.id.split(':').at(-1) as keyof typeof abilities]??0))[0]:undefined;
    const setup=actions.find(a=>a.id.startsWith('pilot:subclass:'))??primaryASI??secondaryASI??(worldFirst?actions.find(a=>/^pilot:(?:origin-skill|origin-feat|origin-tool|proficiency|expertise):/.test(a.id)):undefined);
    if(!setup)break;
    g=sessionAct(g,setup.id,undefined,rng);
   }
   if(strictDnd2024&&(g.config.strictDnd2024!==true||g.tempHP!==0))throw new Error('Strict cohort requires strict config and no Solo Ward at initialization');
   if(!initializeEncounter)return g;
   // Benchmark scene selection belongs to this fixture, never to the combat reducer.
   g.node=difficulty==='boss'?'spire':'forge';
   return engine.beginEncounter(g,difficulty,rng);
  },
  actions:g=>[...engine.legalActions(g),...pilotActions(g)],
  act:(g,id,rng)=>sessionAct(g,id,undefined,rng)
 };
}
/** The simulated player (never the server) must finish their area declaration.
 * Only choose among offered effects. Do not optimize a die or inject victims. */
export function tableBotFireball(actions:Action[]){
 const safe=actions.filter(a=>a.aim&&a.id.startsWith('class:aim:fireball:')&&
  !a.aim.casterHit&&!a.aim.targets.includes('self')&&!a.aim.targets.includes('ally')&&
  !a.aim.fires&&!a.aim.ignitions?.length&&a.aim.targets.some(t=>t==='main'||t==='minion'))
 safe.sort((a,b)=>b.aim!.targets.length-a.aim!.targets.length||a.aim!.slotLevel-b.aim!.slotLevel)
 return safe[0]??actions.find(a=>a.id==='class:aim:cancel')
}
/** The simulated caster owns the next beam's target decision. The engine's
 * offered commands are authoritative; absent commands remain a no-result. */
export function tableBotSpellRay(actions:Action[]){
 return actions.find(a=>a.id==='class:spell-ray:main')??
  actions.find(a=>a.id==='class:spell-ray:minion')??
  actions.find(a=>a.id==='class:spell-ray:decline')
}
/** Explicit choices made only by the simulated Ready actor, never by a server default. */
export function tableBotReady(actions:Action[]){
 return ['ready-release','ready:after-main','ready:after-minion','ready-ignore','ready:cancel'].map(id=>actions.find(a=>a.id===id)).find(Boolean)
}
export function runTrial(adapter:Adapter,seed:number,policy:Policy,maxSteps:number,telemetry:'reg04'|'legacy-diversion'='reg04'):Trial {
 let skipFireballOnce=false;
 const trace=createHash('sha256'),counts:Record<string,number>={};let draws=0,initDraws=0,steps=0,rounds=0,potionsAtZero=0,deathEntries=0,roundOneDowns=0,legalDeathFallbacks=0,legalSmiteDeclines=0,legalTurnEnds=0,initialState:unknown;
 const random=seededRng(seed);const rng:RNG=(min,max)=>{const value=random(min,max);draws++;trace.update(JSON.stringify([min,max,value]));return value;};
 const finish=(status:Status,reason?:string):Trial=>({stabilizedDefeat:status==='lost'&&reason===STABILIZED_SOLO_DEFEAT_REASON,status,seed,steps,rounds,initializationDraws:initDraws,totalDraws:draws,traceHash:trace.digest('hex'),actions:counts,potionsAtZero,deathEntries,roundOneDowns,legalDeathFallbacks,legalSmiteDeclines,legalTurnEnds,initialState,...(reason?{reason}:{})});
 try {
  let g=adapter.create(rng);initDraws=draws;
  initialState={hero:{...g.hero},tempHP:g.tempHP,equipped:g.equipped,inventory:g.inventory,enemy:structuredClone(g.enemy),initiative:g.initiative,...(g.config.classId?{character:sessionView(g).sheet}:{} )};
  if(!g.enemy)return finish('unavailable','Constructor did not initialize an encounter');
  if(g.hero.hp<=0){deathEntries++;if(g.enemy.round<=1)roundOneDowns++;}
  if(!initDraws)return finish('error','No injected random draws during encounter initialization');
  const victoryFlag=g.enemy.difficulty==='boss'?'boss':'warden';
  for(;steps<maxSteps;steps++){
   if(g.stable&&g.hero.hp===0&&g.enemy&&(g.enemy.hp>0||(g.enemy.minion?.hp??0)>0))return finish(telemetry==='legacy-diversion'?'diversion':'lost',telemetry==='legacy-diversion'?'Stable at 0 HP; encounter not won, further play requires external help or safe GM-approved natural recovery':STABILIZED_SOLO_DEFEAT_REASON);
   if(!g.enemy&&g.hero.hp>0&&g.flags.includes(victoryFlag))return finish('won');
   if(g.phase==='epilogue'&&!g.flags.includes(victoryFlag))return finish('lost','Terminal defeat');
   if(!g.enemy)return finish('diversion','Encounter ended without victory flag (stabilization/retreat)');
   rounds=Math.max(rounds,g.enemy.round);
   const available=adapter.actions(g);
   const advised=skipFireballOnce?available.filter(a=>!a.id.endsWith(':fireball')):available
   skipFireballOnce=false
   let choice=policy==='live'?engine.recommendBattleAction(g,advised):referenceRecommendation(g,available);
   if(policy==='live'&&g.classCombat?.fireballAim){
    const declared=tableBotFireball(available)
    if(declared){
     choice={id:declared.id,reason:'Simulated caster selects a safe offered group of foes or cancels without spending a slot'}
     skipFireballOnce=declared.id==='class:aim:cancel'
    }
   }
   if(policy==='live'&&(g.readyDeclaration||g.soloReadyWindow)){
    const declared=tableBotReady(available)
    if(declared)choice={id:declared.id,reason:'The simulated actor explicitly declares its Ready trigger or chooses its offered Reaction'}
   }
   if(policy==='live'&&g.classCombat?.pending?.attackSequence?.awaitingTarget){
    const declared=tableBotSpellRay(available)
    if(declared)choice={id:declared.id,reason:'Simulated caster chooses an offered target for the next beam or explicitly ends the remaining beams'}
   }
   if(policy==='reference-legal'&&g.shieldWindow){
    choice={id:'reaction:take-hit',reason:'Preserve the reference policy without an automatic Shield or slot cost'};
   }
   if(policy==='reference-legal'&&g.smiteAttackContinuation&&available.some(a=>a.id.startsWith('smite-retarget:'))){
    const retarget=available.find(a=>a.id==='smite-retarget:main'||a.id==='smite-retarget:minion');
    choice={id:retarget?.id??'smite-retarget:decline',reason:'Resolve the remaining weapon attack against a legal target or end it explicitly'};
   }
   if(policy==='reference-legal'&&g.deflectWindow){
    choice={id:g.deflectWindow.stage==='reduce'?'reaction:deflect':'reaction:keep-focus',reason:'Replicate the old first-hit defense without granting free redirection'};
   }
   if(!choice&&policy==='reference-legal'&&g.phase==='death'&&!g.pending&&available.some(a=>a.id==='death-save')){choice={id:'death-save',reason:'Explicit reference-legal correction: unavailable downed potion becomes death save'};legalDeathFallbacks++;}
   if(!choice&&policy==='reference-legal'&&g.classCombat?.smiteWindow&&available.some(a=>a.id==='class:end-turn')){choice={id:'class:end-turn',reason:'Explicit reference-legal compatibility: decline optional Smite, preserving the weapon-only strategy'};legalSmiteDeclines++;}
   if(!choice&&policy==='reference-legal'&&!g.pending&&g.phase==='combat'&&g.enemy.zone>0&&!available.some(a=>a.id==='attack')){
    const closer=available.find(a=>a.id==='move')??available.find(a=>a.id==='dash')
    if(closer)choice={id:closer.id,reason:'Close into legal melee range before the frozen weapon attack'}
   }
   if(!choice&&policy==='reference-legal'&&!g.pending&&available.some(a=>a.id==='class:end-turn')){
    choice={id:'class:end-turn',reason:'Explicit reference-legal compatibility: voluntarily end the retained strict turn without another attack or bonus expenditure'};legalTurnEnds++;
   }
   if(!choice)return finish('no-result','Recommendation returned no legal action');
   if(!available.some(a=>a.id===choice.id))return finish('error','Recommendation selected an unavailable action: '+choice.id);
   counts[choice.id]=(counts[choice.id]??0)+1;trace.update(JSON.stringify([choice.id,g.hero.hp,g.enemy.hp,g.enemy.round,g.phase]));
   if(choice.id==='potion'&&g.hero.hp<=0)potionsAtZero++;
   const beforeHP=g.hero.hp,beforeRound=g.enemy.round;g=adapter.act(g,choice.id,rng);if(g.hero.hp<=0&&beforeHP>0){deathEntries++;if(beforeRound<=1)roundOneDowns++;}
  }
  // A terminal outcome on exactly the action limit retains its classification.
  if(g.stable&&g.hero.hp===0&&g.enemy&&(g.enemy.hp>0||(g.enemy.minion?.hp??0)>0))return finish(telemetry==='legacy-diversion'?'diversion':'lost',telemetry==='legacy-diversion'?'Stable at 0 HP; encounter not won, further play requires external help or safe GM-approved natural recovery':STABILIZED_SOLO_DEFEAT_REASON);
  if(!g.enemy&&g.hero.hp>0&&g.flags.includes(victoryFlag))return finish('won');
  if(g.phase==='epilogue'&&!g.flags.includes(victoryFlag))return finish('lost','Terminal defeat at action limit');
  if(!g.enemy)return finish('diversion','Encounter ended without victory flag at the action limit');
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
 const cohorts=csvEnv('BALANCE_COHORTS',['audit','pilot']);if(cohorts.some(x=>!['audit','pilot','class-v15'].includes(x)))throw new Error('Unknown cohort');
 const classIds=csvEnv('BALANCE_CLASSES',CLASS_CATALOG.map(c=>c.id));if(classIds.some(id=>!CLASS_CATALOG.some(c=>c.id===id))||!classIds.length)throw new RangeError('Unknown or empty BALANCE_CLASSES');
 const classMeasurement=cohorts.includes('class-v15');
 const levels=csvEnv('BALANCE_LEVELS',classMeasurement?['1','2','3','4','5','6','7','8']:['1','5']).map(x=>integer(x,1,8,'level'));
 const difficulties=csvEnv('BALANCE_DIFFICULTIES',classMeasurement?['moderate','boss']:['boss']);if(difficulties.some(x=>!['low','moderate','high','boss'].includes(x)))throw new Error('Unknown difficulty');
 const policy=process.env.BALANCE_POLICY??(classMeasurement?'live':'reference');if(!['reference','reference-legal','live'].includes(policy))throw new Error('Unknown policy');
 const maxSteps=integer(process.env.BALANCE_MAX_STEPS??300,1,10000,'BALANCE_MAX_STEPS');
 const strictDnd2024=process.env.BALANCE_STRICT==='1';
 const sourceHashes=stampSources();const rows:unknown[]=[];
 const prepare=(engine as unknown as {createBalanceHero?:(a:Game['config']['archetype'],level:number,rng:RNG,eliteSteps?:number,config?:Partial<Game['config']>)=>Game}).createBalanceHero;
 const subjects=[...(cohorts.includes('audit')?ARCHETYPES.map(archetype=>({cohort:'audit',id:archetype,archetype,classId:undefined as ClassId|undefined})):[]),...['pilot','class-v15'].flatMap(cohort=>cohorts.includes(cohort)?CLASS_CATALOG.filter(c=>classIds.includes(c.id)).map(c=>({cohort,id:c.id,archetype:c.archetype,classId:c.id})):[])];
 for(const seed of seeds)for(const subject of subjects)for(const level of levels)for(const tier of difficulties){
  const difficulty=tier as 'low'|'moderate'|'high'|'boss';
  const outcomes:Record<Status,number>={won:0,lost:0,timeout:0,'no-result':0,diversion:0,error:0,unavailable:0};
  const failures:unknown[]=[],traces=createHash('sha256'),actions:Record<string,number>={};let stabilizedDefeats=0;const reasonCounts:Record<string,number>={};let potionsAtZero=0,deathEntries=0,roundOneDowns=0,roundOneDownTrials=0,legalDeathFallbacks=0,legalSmiteDeclines=0,legalTurnEnds=0,rounds=0,initDraws=0,draws=0,initialState:unknown;
  const adapter=subject.classId&&prepare?createClassBalanceAdapter(subject.classId,level,difficulty,subject.cohort==='class-v15',strictDnd2024):{create:(rng:RNG)=>engine.createBalanceEncounter(subject.archetype,level,difficulty,rng),actions:(g:Game)=>engine.legalActions(g),act:(g:Game,id:string,rng:RNG)=>engine.act(g,id,undefined,rng)};
  for(let n=0;n<runs;n++){
   const derivedSeed=trialSeed(seed,subject.cohort+':'+subject.id,level,difficulty,n);
   let result:Trial;
   if(subject.classId&&!prepare)result={stabilizedDefeat:false,status:'unavailable',seed:derivedSeed,steps:0,rounds:0,initializationDraws:0,totalDraws:0,traceHash:'',actions:{},potionsAtZero:0,deathEntries:0,roundOneDowns:0,legalDeathFallbacks:0,legalSmiteDeclines:0,legalTurnEnds:0,reason:'No pre-combat pilot constructor; starting pilot after initiative would change initial conditions'};
   else result=runTrial(adapter,derivedSeed,policy as Policy,maxSteps);
   outcomes[result.status]++;stabilizedDefeats+=Number(result.stabilizedDefeat);if(result.reason)reasonCounts[result.reason]=(reasonCounts[result.reason]??0)+1;traces.update(JSON.stringify([n,result]));initialState??=result.initialState;rounds+=result.rounds;potionsAtZero+=result.potionsAtZero;deathEntries+=result.deathEntries;roundOneDowns+=result.roundOneDowns;roundOneDownTrials+=Number(result.roundOneDowns>0);legalDeathFallbacks+=result.legalDeathFallbacks;legalSmiteDeclines+=result.legalSmiteDeclines;legalTurnEnds+=result.legalTurnEnds;initDraws+=result.initializationDraws;draws+=result.totalDraws;
   for(const [id,count]of Object.entries(result.actions))actions[id]=(actions[id]??0)+count;
   if(!['won','lost'].includes(result.status)&&failures.length<5)failures.push({trial:n,seed:derivedSeed,status:result.status,reason:result.reason});
  }
  const summary=outcomeSummary(outcomes,runs),{attempted,winRate}=summary;
  const target=difficulty==='boss'?[.45,.73]:difficulty==='moderate'?[.68,.92]:null;
  const row={seed,cohort:subject.cohort,identity:subject.id,archetype:subject.archetype,level,difficulty,requested:runs,...summary,outcomes,stabilizedDefeats,reasonCounts,target,pointEstimateWithinTarget:winRate!==null&&target!==null&&winRate>=target[0]&&winRate<=target[1],meanRounds:attempted?rounds/attempted:null,potionsAtZero,deathEntries,roundOneDowns,roundOneDownTrials,legalDeathFallbacks,legalSmiteDeclines,legalTurnEnds,initializationDraws:initDraws,totalDraws:draws,traceHash:traces.digest('hex'),actions,initialState,failures};
  rows.push(row);process.stderr.write(JSON.stringify({identity:subject.id,level,difficulty,seed,winRate,outcomes})+'\n');
 }
 const hashesAfter=stampSources(),sourceUnchanged=JSON.stringify(sourceHashes)===JSON.stringify(hashesAfter);
 let sourceRevision=process.env.BALANCE_SOURCE_REVISION??null;
 try{if(execFileSync('git',['rev-parse','--show-toplevel'],{cwd:root,encoding:'utf8'}).trim()===root)sourceRevision=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();}catch{/* Archive source identity uses explicit revision and exact hashes. */}
 const typed=rows as {verificationComplete:boolean,pointEstimateWithinTarget:boolean}[];
 const measurementStatus=sourceUnchanged&&typed.every(r=>r.verificationComplete)?'PASS':'HOLD';
 const balanceStatus='DIAGNOSTIC_ONLY';
 const report={schemaVersion:2,telemetryContract:'owner-reg04-lost-stabilized-subset/v1',measurementStatus,balanceStatus,engine:'actual src/game.ts + session pilot adapter',sourceRevision,node:process.version,generatedAt:new Date().toISOString(),sourceHashes,sourceHashesAfter:sourceUnchanged?undefined:hashesAfter,sourceUnchanged,configuration:{runs,seeds,levels,difficulties,cohorts,classIds,maxSteps,policy,strictDnd2024},policyBoundary:'The live bot finishes its own Fireball declaration: most enemies without friendly fire or ignitions, then lowest slot. It cancels and considers another action otherwise. The live simulated caster also selects an offered main/minion target after a sequential spell target falls, or explicitly declines the remaining beams if no target is offered. The simulated Ready actor explicitly declares its trigger and releases or ignores its own offered Reaction. A missing offered command remains no-result. No human decision is automated. reference-legal preserves all frozen attack choices. It replaces an unavailable downed potion request with a legal death-save and explicitly declines an optional Divine Smite hit window via class:end-turn, retaining the weapon-only strategy. Move or Dash closes out-of-range melee attacks. When no frozen choice remains, it explicitly ends the retained strict turn without another attack or bonus expenditure; legalTurnEnds counts these compatibility decisions separately from Smite declines. Monks choose Deflect on the first eligible hit and keep Focus. Action counts include both reaction decisions. Live policy is independent and separately stamped.',measurementScope:'solo-diagnostic',partyBalanceAcceptance:'UNPROVEN',policyClassification:policy==='live'?'current-live-strategy':'historical-passive-comparator',reference:{revision:'fa3ec3e',policy:'recommendBattleAction',sourceSha256:'1a03f4c22ed28685c3ea809bd1641ce50d94b93e3ea6a2632bd051f17a815235',limitation:'Audit artifact includes JSON results but not run_game_and_exploits.mjs. Frozen exported recommender is exact; original runner seed/fallback cannot be proven.'},denominators:'winRate = wins / all attempted including failures, timeout, diversion, no-result; unavailable excluded from attempted but fails completeness. Stabilization at 0 HP with a hostile enemy is lost with exact REG-04 reason; stabilizedDefeats is a subset of lost and never an additional outcome; timeout/no-result/error remain incomplete. completedWinRate is diagnostic only. Wilson 95% uses attempted. Measurement completeness requires all requested trials and no unresolved outcomes. Historical solo percentage targets are diagnostic, never a D&D party balance gate.',pilotBoundary:'12 real class chassis and sessionAct, Standard Array; first offered subclass and earned +2 primary-ability ASI via sessionAct before initiative (class-v15 uses the highest eligible secondary score when primary +2 is unavailable); class-v15 also resolves first offered species/Origin Feat/training choices through sessionAct; configured action policy. The class-v15 cohort invokes the currently integrated class-specific action API; source hashes and command counts identify exactly which mechanics ran. This does not assert implementation of every PHB option. No forced outcome or per-class opponent changes.',status:sourceUnchanged&&typed.every(r=>r.verificationComplete)?'PASS':'FAIL',rows};
 const output=resolve(process.env.BALANCE_OUTPUT??join(root,'evidence',`live-balance-${seeds.join('-')}-${runs}-${Date.now()}.json`));mkdirSync(dirname(output),{recursive:true});writeFileSync(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify({output,status:report.status,sourceUnchanged,rows:rows.length}));
 if(process.env.BALANCE_ENFORCE_CI==='1'&&report.status!=='PASS')process.exitCode=1;
 return report;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)await main();
