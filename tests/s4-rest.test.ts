import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtempSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import Database from 'better-sqlite3'
import {createGame,act,view,beginEncounter,elapseWorldMinutes} from '../src/game.ts'
import {startSession,sessionAct,type Session} from '../src/session.ts'
import {timedRestMinutes,declareTimedRest} from '../src/rest-declaration.ts'
import {interruptCampaignLongRest} from '../src/campaign-rest.ts'
import {bladeTrap} from '../src/solo-traps.ts'
import {buildWorldRoster} from '../src/world-roster.ts'
import {openStore} from '../src/store.ts'
const low=(lo:number)=>lo,high=(_lo:number,hi:number)=>hi
const cfg={heroName:'Rest QA',locale:'en-US' as const,setting:'fantasy',tone:'heroic',worldPrompt:'Frontier town',lines:'',veils:'',archetype:'CASTER' as const,classId:'warlock' as const,speciesId:'human' as const,backgroundId:'sage' as const,strictDnd2024:true}
function hero(){const g=startSession(createGame(cfg,low));g.hero.hp=1;g.hero.hitDice=0;g.hero.exhaustion=2;g.pilot!.sheet.slots.pact.remaining=0;return g}
function timed(g:Session,line='I rest for two hours until my watch'){const result=declareTimedRest(g,line,low);assert.ok(result&&!('error'in result));return result as Session}
for(const [line,minutes] of [['I rest for two hours until my watch',120],['Отдыхаю два часа до своей вахты',120],['Я начинаю долгий отдых на 30 минут',30],['I begin a long rest for 90 minutes',90]] as const)test(`D21 exact declaration ${line}`,()=>{
 assert.equal(timedRestMinutes(line),minutes);const g=hero(),before=g.minutes,r=timed(g,line)
 assert.equal(r.minutes,before+minutes);assert.equal(r.longRest!.restedMinutes,minutes);assert.equal(r.lastLongRestEndedAt,undefined)
 assert.equal(r.hero.hp,1);assert.equal(r.hero.hitDice,0);assert.equal(r.hero.exhaustion,2)
 assert.equal(r.pilot!.sheet.slots.pact.remaining,minutes>=60?r.pilot!.sheet.slots.pact.max:0)
 assert.equal(g.minutes,before);assert.ok(view(r).actions.some(a=>a.id==='rest:continue'))
})
test('D21 negative/question/ambiguous or invalid timed declarations never invent an interruption or mutate a game',()=>{
 const g=hero(),before=JSON.stringify(g)
 for(const line of ['I do not rest for two hours','I rest for two hours?','I rest for0 hours','I rest for 0 hours','I rest for1000 hours','I rest for 1000 hours','Maybe I should rest for two hours','Rest'])assert.equal(declareTimedRest(g,line,low),undefined)
 assert.equal(JSON.stringify(g),before)
})
test('D21 timed rest survives JSON, completion grants full 2024 benefits once at actual completion, and next admission waits16h',()=>{
 let g=timed(hero()),start=g.longRest!.startedAtMinute
 g=JSON.parse(JSON.stringify(g));g=sessionAct(g,'rest:continue',undefined,low)
 assert.equal(g.minutes,start+480);assert.equal(g.lastLongRestEndedAt,g.minutes);assert.equal(g.longRest,undefined)
 assert.equal(g.hero.hp,g.hero.maxHp);assert.equal(g.hero.hitDice,g.hero.level);assert.equal(g.hero.exhaustion,1)
 assert.throws(()=>sessionAct(g,'rest:continue',undefined,low),/unavailable/i)
 elapseWorldMinutes(g,959);assert.ok(!view(g).actions.some(a=>a.id==='long-rest'));elapseWorldMinutes(g,1);assert.ok(view(g).actions.some(a=>a.id==='long-rest'))
})
test('D21 actual two30min journeys interrupt after1h exertion, preserve earned short rest and require the extra hour on resumption',()=>{
 let g=timed(hero());const start=g.longRest!.startedAtMinute
 const path=['market','harbor'];for(const to of path)g=sessionAct(g,'travel:'+to,undefined,low)
 assert.equal(g.longRest!.status,'interrupted');assert.deepEqual(g.longRest!.interruptions,[{kind:'exertion',atMinute:start+180}]);assert.equal(g.longRest!.requiredMinutes,540)
 assert.equal(g.hero.hp,1);assert.equal(g.hero.hitDice,0);assert.equal(g.hero.exhaustion,2)
 g=sessionAct(g,'rest:continue',undefined,low);assert.equal(g.minutes,start+600);assert.equal(g.hero.hp,g.hero.maxHp);assert.equal(g.lastLongRestEndedAt,start+600)
})
test('D21 actual initiative interrupts the pending rest once and does not grant long-rest HP or dice before battle',()=>{
 const rested=timed(hero()),start=rested.longRest!.startedAtMinute
 let rolled=false;const fighting=beginEncounter(rested,'low',(lo,hi)=>{if(hi===20&&!rolled){rolled=true;return 20}return lo}) as Session
 assert.equal(fighting.longRest!.status,'interrupted');assert.deepEqual(fighting.longRest!.interruptions,[{kind:'initiative',atMinute:start+120}])
 assert.equal(fighting.hero.hp,1);assert.equal(fighting.hero.hitDice,0);assert.equal(fighting.hero.exhaustion,2)
 assert.equal(fighting.lastLongRestEndedAt,undefined);assert.ok(!view(fighting).actions.some(a=>a.id==='rest:continue'))
})
test('D21 actual leveled ritual interrupts; resumed rest requires another hour per later interruption',()=>{
 let g=startSession(createGame({...cfg,classId:'wizard'},low));g.hero.hp=1;g=sessionAct(g,'ritual:book:detect-magic',undefined,low)
 g=sessionAct(g,'ritual:stow-focus',undefined,low);g=timed(g);g=sessionAct(g,'travel:market',undefined,low)
 g=sessionAct(g,'ritual:cast:wizard:detect-magic',undefined,low)
 assert.equal(g.longRest!.interruptions[0].kind,'leveled-spell');assert.equal(g.longRest!.requiredMinutes,540);assert.equal(g.hero.hp,1)
 g=sessionAct(g,'ritual:cancel',undefined,low);g=timed(g,'I rest for one hour')
 assert.equal(g.longRest!.status,'resting');assert.equal(g.longRest!.restedMinutes,180)
 assert.equal(interruptCampaignLongRest(g,'damage'),true);assert.equal(interruptCampaignLongRest(g,'damage'),false)
 assert.equal(g.longRest!.requiredMinutes,600);assert.equal(g.longRest!.interruptions.length,2)
})
test('D21 abandonment grants no long-rest recovery and retains already earned short-rest resources',()=>{
 let g=timed(hero());const slots=g.pilot!.sheet.slots.pact.remaining
 g=sessionAct(g,'rest:abandon',undefined,low);assert.equal(g.longRest,undefined);assert.equal(g.hero.hp,1);assert.equal(g.hero.exhaustion,2);assert.equal(g.hero.hitDice,0)
 assert.equal(g.pilot!.sheet.slots.pact.remaining,slots);assert.equal(g.lastLongRestEndedAt,undefined)
})
test('D21 public CREATE/say TURN saves a real timed rest, restart resumes it once, duplicate completion grants nothing again',async()=>{
 const file=join(mkdtempSync(join(tmpdir(),'aetherion-s4-rest-')),'proof.sqlite');let store=openStore(file),version=0
 const campaign_id=randomUUID(),player_id=randomUUID();const request=(action:string,text?:string)=>({type:'TURN',action,text,campaign_id,player_id,turn_id:randomUUID(),state_version:version})
 const read=()=>{const db=new Database(file,{readonly:true});try{return JSON.parse((db.prepare('SELECT state FROM campaigns WHERE id=?').get(campaign_id) as {state:string}).state) as Session}finally{db.close()}}
 try{
  const created=await store.handle({...request(''),type:'CREATE',config:cfg,offline:true});version=created.state_version
  const rested=await store.handle(request('say','I rest for two hours until my watch'));version=rested.state_version
  assert.equal(read().longRest!.restedMinutes,120);assert.equal(read().lastLongRestEndedAt,undefined)
  store.close();store=openStore(file);const before=read(),completion=request('rest:continue')
  const completed=await store.handle(completion);version=completed.state_version;const after=read()
  assert.equal(after.minutes-before.minutes,360);assert.equal(after.longRest,undefined);assert.equal(after.lastLongRestEndedAt,after.minutes)
  assert.equal((await store.handle(completion)).result,'duplicate');assert.deepEqual(read(),after)
 }finally{store.close()}
})

test('D21 actual blade damage interrupts partial rest, with no Short Rest benefits before the first hour and no automatic healing',()=>{
 for(const duration of [30,120]){
  let g=hero();g.hero.hp=g.hero.maxHp;
  const cache=g.pois.find(p=>p.id==='harbor:cache')!;cache.state='noticed';cache.bladeTrap={...bladeTrap(cache,1)!,detected:false};
  g=timed(g,`I rest for ${duration} minutes`);const before=g.hero.hp;
  g=act(g,'poi:harbor:cache',undefined,low) as Session;g=act(g,'roll',undefined,high) as Session;
  assert.ok(g.hero.hp<before);assert.equal(g.longRest!.status,'interrupted');assert.equal(g.longRest!.interruptions[0].kind,'damage');
  assert.equal(g.longRest!.requiredMinutes,540);assert.equal(g.lastLongRestEndedAt,undefined);assert.equal(g.hero.exhaustion,2);
  assert.equal(g.pilot!.sheet.slots.pact.remaining,duration>=60?g.pilot!.sheet.slots.pact.max:0);
 }
})
test('D21 actual Minor Illusion cantrip preserves the ongoing rest without adding an interruption hour',()=>{
 const c={...cfg,classId:'wizard' as const,worldPrompt:'Recover my sister’s memory from a living bridge.'};const config={...c,worldRoster:buildWorldRoster(c,'rest-cantrip')};
 let g=startSession(createGame(config,low));g=sessionAct(g,'travel:forge',undefined,low);g=timed(g);g=sessionAct(g,'travel:observatory',undefined,low);
 const before=g.longRest!.requiredMinutes;g=sessionAct(g,'cast:minor-illusion',undefined,low);
 assert.equal(g.longRest!.requiredMinutes,before);assert.deepEqual(g.longRest!.interruptions,[]);assert.equal(g.longRest!.status,'resting');
})

test('D21 a real additional Short Rest counts toward the ongoing downtime and completes its eighth hour without another confirmation',()=>{
 let g=timed(hero(),'I rest for seven hours');const start=g.longRest!.startedAtMinute;
 g=sessionAct(g,'short-rest',undefined,low);assert.equal(g.minutes,start+480);assert.equal(g.longRest,undefined);assert.equal(g.hero.hp,g.hero.maxHp);assert.equal(g.lastLongRestEndedAt,g.minutes);
})
