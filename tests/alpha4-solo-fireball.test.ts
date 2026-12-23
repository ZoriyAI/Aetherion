import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdirSync,mkdtempSync} from 'node:fs';
import Database from 'better-sqlite3';
import {createBalanceHero,beginEncounter,legalActions,type RNG} from '../src/game.ts';
import {ensureClassCombat} from '../src/class-actions.ts';
import type {Config} from '../src/contract.ts';
import {adversary} from '../src/encounter-actors.ts';
import {buildWorldRoster} from '../src/world-roster.ts';
import {startSession,sessionAct,sessionView,type Session} from '../src/session.ts';
import {openStore} from '../src/store.ts';
import {hydrateSoloGrid} from '../src/solo-grid.ts';
import {migrateCombatGrids} from '../src/grid-migration.ts';

const low:RNG=min=>min;
const noRoll:RNG=()=>{throw Error('unexpected roll')};
function duel(id:'wizard'|'sorcerer'='wizard',level=7):Session{
 const config:Config={locale:'ru-RU',setting:'fantasy',strictDnd2024:true,heroName:'Ива',archetype:'CASTER',classId:id,speciesId:'dwarf',backgroundId:'soldier',tone:'heroic',worldPrompt:'Лес огней',lines:'',veils:'',scope:'oneshot'};
 const g:Session=beginEncounter(startSession(createBalanceHero('CASTER',level,low,0,{...config,worldRoster:buildWorldRoster(config,'sphere-test')})),'low',low);
 g.enemy!.hp=g.enemy!.maxHp=200;
 ensureClassCombat(g);
 return g;
}
const ids=(g:Session)=>sessionView(g).actions.map(a=>a.id);
const open=(g:Session)=>sessionAct(g,'class:spell:'+g.config.classId+':fireball',undefined,noRoll);
const step=(g:Session,id:string,rng:RNG=noRoll)=>sessionAct(g,id,undefined,rng);
const point=(x:number,slot=3,y=0,z=0)=>'class:aim:fireball:'+x+(y||z?':'+y+':'+z:'')+':'+slot+':standard';
const scene=(g:Session)=>g.enemy!.tacticalScene!;
function withMinion(g:Session){
 g.enemy!.minion={actor:adversary('sentry',7,-2),hp:80,maxHp:80,ac:14,damage:2,stunned:0,bonus:0,name:{ru:'Дрон',en:'Drone'},adjacentToMain:true};
 hydrateSoloGrid(g);
 return g;
}

test('The visible world spell opens only an aim decision. Cancel and change plane do not pay or roll',()=>{
 for(const id of ['wizard','sorcerer'] as const){
  const g=duel(id),before=structuredClone(g),aim=open(g);
  assert.deepEqual(g,before);
  assert.equal(aim.pending,undefined);assert.equal(aim.classCombat!.normalActions,1);
  const snapshot=structuredClone(aim),view=sessionView(aim);
  assert.deepEqual(aim,snapshot);assert.ok(view.actions.length>5);
  assert.ok(view.actions.every(a=>a.id.startsWith('class:aim:')));
  assert.equal(view.actions.find(a=>a.id===point(20))!.aim!.casterHit,true);
  assert.equal(view.actions.find(a=>a.id===point(25))!.aim!.casterHit,false);
  const lateral=step(aim,'class:aim:offset:5:0'),vertical=step(lateral,'class:aim:offset:5:5');
  assert.ok(ids(vertical).includes(point(25,3,5,5)));assert.ok(!ids(vertical).includes(point(25)));
  assert.throws(()=>step(vertical,point(25)),/unavailable/);
  const cancel=step(vertical,'class:aim:cancel');
  assert.deepEqual(cancel.pilot!.sheet.slots,g.pilot!.sheet.slots);assert.deepEqual(cancel.enemy,g.enemy);
  assert.equal(cancel.classCombat?.normalActions,1);assert.equal(cancel.classCombat?.fireballAim,undefined);
  assert.ok(ids(cancel).includes('guard'));
 }
});

test('Fireball admission checks real slots, components, class preparation, silence and action type',()=>{
 assert.ok(!ids(duel('wizard',4)).includes('class:spell:wizard:fireball'));
 for(const change of [
  (g:Session)=>g.flags.push('silence'),(g:Session)=>g.flags.push('antimagic'),
  (g:Session)=>{g.pilot!.sheet.active.rage=true;},(g:Session)=>{g.pilot!.sheet.equipment!.material=null;},
  (g:Session)=>{g.pilot!.sheet.slotUsedThisTurn=true;},(g:Session)=>{g.classCombat!.loadout.wizard=['shield'];},
  (g:Session)=>{g.classCombat!.normalActions=0;g.classCombat!.surgeActions=1;},
 ]){
  const g=duel();change(g);
  assert.ok(!ids(g).includes('class:spell:wizard:fireball'));
  assert.throws(()=>open(g),/unavailable/);
 }
 const g=step(duel(),'class:equipment:stow-focus');assert.ok(!ids(g).includes('class:spell:wizard:fireball'));
 const aim=open(duel());
 for(const id of ['attack','pilot:plan:rogue',point(24),point(25,9),'class:aim:offset:95:15','class:aim:fireball:25:3:pact',point(25)+':main'])
  assert.throws(()=>step(aim,id),/unavailable/);
 aim.pilot!.sheet.slots.standard[2]=0;
 assert.throws(()=>step(aim,point(25)),/unavailable/);
 assert.ok(ids(aim).includes('class:aim:cancel'));
});

test('Each creature makes its own DEX save against one shared upcast roll. Block replay and secret dice in the public view',()=>{
 const g=withMinion(duel());g.combatTarget='minion';
 g.enemy!.actor=adversary('warden',7,2);
 g.enemy!.minion!.actor!.defenses={resistances:['fire'],vulnerabilities:['fire']};
 const dice:number[]=[];
 const roll:RNG=(_,sides)=>{dice.push(sides);if(sides===20)return dice.length===1?20:1;return 3;};
 const paid=step(open(g),point(25,4),roll),b=paid.classCombat!.pending!.fireballBurst!;
 assert.deepEqual(dice,[20,20,...Array(9).fill(6)]);
 assert.deepEqual(b.saves.map(s=>[s.target,s.face,s.success,s.damage]),[['main',20,true,13],['minion',1,false,26]]);
 assert.equal(paid.pilot!.sheet.slots.standard[3],0);assert.equal(paid.classCombat!.normalActions,0);
 assert.equal(paid.enemy!.hp,200);assert.equal(paid.enemy!.minion!.hp,80);assert.equal(paid.pending!.face,20);
 assert.deepEqual(ids(paid),['roll']);assert.throws(()=>step(paid,point(25,4)),/unavailable/);
 assert.doesNotMatch(JSON.stringify(sessionView(paid)),/fireballBurst|automaticFailure|rawFaces/);
 const resolved=step(JSON.parse(JSON.stringify(paid)),'roll',low);
 assert.equal(resolved.enemy!.hp,187);assert.equal(resolved.enemy!.minion!.hp,54);
 assert.equal(resolved.combatTarget,'minion');assert.equal(resolved.lastRoll!.success,false);
 assert.match(resolved.chronicle.join(' '),/9к6 = 27/);
});

test('Off-axis aim separates adjacent enemies, a blocked center cannot be purchased and cover modifies the correct save',()=>{
 const g=withMinion(duel());
 const v=scene(g);assert.equal(v.tokens.minion.y,5);
 v.obstacles.push({id:'alcove',kind:'low_wall',x:30,y:0,widthFt:5,heightFt:5,cover:'three_quarters',blocksLineOfEffect:false});
 let aim=open(g);
 const bonus=g.enemy!.dexMod??0;
 assert.equal(step(aim,point(35),low).classCombat!.pending!.fireballBurst!.saves[0].bonus,bonus+5);
 for(const y of [-5,-10,-15,-20])aim=step(aim,'class:aim:offset:'+y+':0');
 assert.deepEqual(legalActions(aim).find(a=>a.id===point(25,3,-20))!.aim!.targets,['main']);
 v.obstacles.push({id:'wall',kind:'wall',x:10,y:0,widthFt:5,heightFt:5,cover:'total',blocksLineOfEffect:true});
 const blocked=open(g);assert.ok(!ids(blocked).includes(point(25)));
 assert.throws(()=>step(blocked,point(25)),/unavailable/);
 assert.equal(g.pilot!.sheet.slots.standard[2],3);
});

test('Saves shared with the caster apply fire resistance, temporary HP and death, never a free enemy turn after a fatal blast',()=>{
 const g=duel();g.tempHP=3;g.pilot!.sheet.originMechanics!.resistances.push('fire');
 g.hideSearchDC=17;g.hero.conditions.push('Invisible');
 const aim=open(g);assert.equal(aim.hideSearchDC,17);
 const paid=step(aim,point(20),low);assert.equal(paid.hideSearchDC,undefined);
 assert.equal(paid.classCombat!.pending!.fireballBurst!.saves.length,2);
 const r=step(paid,'roll',low);assert.equal(r.tempHP,0);assert.equal(r.hero.hp,g.hero.hp-1);
 const wounded=duel();wounded.hero.hp=1;
 const fatal=step(step(open(wounded),point(20),low),'roll');
 assert.equal(fatal.phase,'death');assert.equal(fatal.enemy!.round,1);assert.equal(fatal.hero.hp,0);
});

test('Fireball ignites only unattended flammables with a clear line from the origin and persists ignition after payment',()=>{
 const g=duel(),v=scene(g);
 v.obstacles.push({id:'wall',kind:'wall',x:25,y:10,widthFt:5,heightFt:5,cover:'total',blocksLineOfEffect:true});
 const object={x:25,y:5,ignited:false,wornOrCarried:false,labelRu:'Ткань',labelEn:'Cloth'};
 v.flammables.push({...object,id:'curtain'},{...object,id:'belt',wornOrCarried:true},{...object,id:'hidden',y:15});
 const paid=step(open(g),point(25),low);
 assert.deepEqual(paid.classCombat!.pending!.fireballBurst!.ignitions,['curtain']);
 assert.ok(scene(paid).flammables.every(o=>!o.ignited));
 const r=step(paid,'roll',low);assert.deepEqual(scene(r).flammables.map(o=>o.ignited),[true,false,false]);
});

test('SQLite migrates a legacy aim without changing its turn, restores the exact pending sphere, and rejects double payment',async()=>{
 mkdirSync('.local/alpha4',{recursive:true});const file=mkdtempSync('.local/alpha4/grid-replay-')+'/game.sqlite';
 openStore(file).close();
 const initial=open(withMinion(duel()));
 const state=JSON.stringify(initial,(k,v)=>k==='tacticalScene'||k==='gridZoneSnapshot'?undefined:v);
 const cid=randomUUID(),pid=randomUUID();
 const openDb=()=>{const db=new Database(file);db.pragma('journal_mode=PERSIST');db.pragma('temp_store=MEMORY');return db;};
 const db=openDb();
 db.prepare('INSERT INTO campaigns(id,owner,state_version,state) VALUES(?,?,?,?)').run(cid,pid,4,state);
 assert.equal(migrateCombatGrids(db),1);assert.equal(migrateCombatGrids(db),0);
 const stored=()=>db.prepare('SELECT state,state_version FROM campaigns WHERE id=?').get(cid) as {state:string;state_version:number};
 assert.equal(stored().state_version,4);
 const check=JSON.parse(stored().state);assert.equal(check.enemy.tacticalScene.tokens.minion.y,5);
 assert.deepEqual(check.pilot.sheet.slots,initial.pilot!.sheet.slots);
 assert.equal((db.prepare('SELECT geometry_version FROM tactical_scenes WHERE campaign_id=?').get(cid) as {geometry_version:number}).geometry_version,2);
 const msg=(type:string,state_version:number,action='')=>({type,campaign_id:cid,player_id:pid,turn_id:randomUUID(),state_version,action});
 let store=openStore(file);
 try{
  const res=await store.handle(msg('RESUME',4));assert.ok(res.view.actions.some((a:{id:string})=>a.id===point(25,4)));
  assert.match(res.geometry_digest!,/^[a-f0-9]{64}$/);
  assert.equal(res.geometry_digest,check.enemy.tacticalScene.tacticalLock.geometry_digest);
  const invalid={...msg('TURN',4,point(25,4)),geometry_digest:'0'.repeat(64)};
  assert.equal((await store.handle(invalid)).result,'stale');assert.equal(stored().state_version,4);
  const cast={...msg('TURN',4,point(25,4)),geometry_digest:res.geometry_digest};assert.equal((await store.handle(cast)).state_version,5);
  const paid=stored().state;store.close();store=openStore(file);
  assert.deepEqual((await store.handle(msg('RESUME',5))).view.actions.map((a:{id:string})=>a.id),['roll']);
  assert.equal((await store.handle(cast)).result,'duplicate');assert.equal((await store.handle(msg('TURN',4,point(25,4)))).result,'stale');
  assert.equal(stored().state,paid);
  const seal=JSON.parse(paid);assert.ok(seal.classCombat.pending.fireballBurst);assert.equal(seal.pilot.sheet.slots.standard[3],0);
  const roll=msg('TURN',5,'roll');await store.handle(roll);
  assert.equal((await store.handle(roll)).result,'duplicate');
  const end=JSON.parse(stored().state);
  assert.equal(end.enemy.hp,200-seal.classCombat.pending.fireballBurst.saves[0].damage);
  assert.equal(end.pilot.sheet.slots.standard[3],0);assert.equal(end.enemy.round,2);
 }finally{store.close();db.close();}
});

test('An invalid legacy record cannot block other saves or mutate a draft, active roll or existing scene',()=>{
 const db=new Database(':memory:');
 try{
  db.exec('CREATE TABLE campaigns(id TEXT PRIMARY KEY,state_version INTEGER,state TEXT); CREATE TABLE party_rooms(campaign_id TEXT PRIMARY KEY)');
  const write=db.prepare('INSERT INTO campaigns VALUES (?,?,?)');
  const read=(id:string)=>(db.prepare('SELECT state FROM campaigns WHERE id=?').get(id) as {state:string}).state;
  const pending=step(open(withMinion(duel())),point(25,4),low);
  const old=JSON.stringify(pending,(k,v)=>k==='tacticalScene'||k==='gridZoneSnapshot'?undefined:v);
  const broken=JSON.stringify({...pending,enemy:{zone:9}});
  write.run('json',1,'{');write.run('unknown',2,broken);write.run('draft',0,old);
  write.run('existing',5,JSON.stringify(pending));write.run('legacy',7,old);
  const issues:unknown[]=[];
  assert.equal(migrateCombatGrids(db,w=>issues.push(w)),1);
  assert.deepEqual(issues,[{invalidJson:1,invalidCombat:1}]);
  assert.equal(read('json'),'{');assert.equal(read('unknown'),broken);assert.equal(read('draft'),old);
  assert.equal(read('existing'),JSON.stringify(pending));
  const upgraded=JSON.parse(read('legacy'));
  assert.deepEqual(upgraded.pending,pending.pending);
  assert.deepEqual(upgraded.classCombat.pending,pending.classCombat!.pending);
  assert.deepEqual(upgraded.pilot.sheet.slots,pending.pilot!.sheet.slots);
  assert.deepEqual(db.prepare('SELECT campaign_id FROM tactical_scenes ORDER BY 1').pluck().all(),['existing','legacy']);
  assert.equal(migrateCombatGrids(db,w=>issues.push(w)),0);
 }finally{db.close();}
});

test('All six legacy Fireball centers use one server placement, including radius boundaries at 0 and 40',()=>{
 const g=withMinion(duel());g.enemy!.zone=1;
 const before=JSON.stringify(g,(k,v)=>k==='tacticalScene'||k==='gridZoneSnapshot'?undefined:v);
 const restored=JSON.parse(before) as Session;
 const locked=hydrateSoloGrid(restored);
 assert.deepEqual([locked.tokens.main.x,locked.tokens.minion.x,locked.tokens.minion.y],[20,20,5]);
 const aim=open(restored),choices=sessionView(aim).actions;
 for(const center of [0,5,20,25,35,40]){
  const a=choices.find(a=>a.id===point(center))!;
  assert.deepEqual(a.aim!.targets,center<=20?['main','minion','self']:['main','minion']);
  const paid=step(aim,a.id,low);
  assert.deepEqual(paid.classCombat!.pending!.fireballBurst!.saves.map(s=>s.target),a.aim!.targets);
  assert.deepEqual(scene(paid).tokens,locked.tokens);
 }
});

test('A legacy ally with no HP/saves occupies a known cell. Permit only casts outside that ally until a sheet is present',()=>{
 const g=withMinion(duel());g.npcs[0].helped=true;hydrateSoloGrid(g);
 const aim=open(g),choices=legalActions(aim);
 assert.deepEqual(choices.find(a=>a.id===point(25))?.aim?.ally,{x:0,y:5,z:0});
 assert.ok(!ids(aim).includes(point(20)));
 assert.throws(()=>step(aim,point(20)),/unavailable/);
 assert.deepEqual(step(aim,point(25),low).classCombat!.pending!.fireballBurst!.saves.map(s=>s.target),['main','minion']);
});

test('A tactical seal survives translation, changes on movement or ignition and rejects cross-campaign reuse',async()=>{
 const {sealGrid,verifyGrid,geometryDigest}=await import('../src/tactical-lock.ts');
 const board=scene(withMinion(duel()));
 board.flammables.push({id:'tinder',x:10,y:5,labelRu:'Хворост',labelEn:'Kindling',ignited:false,wornOrCarried:false});
 sealGrid('table1',board);const expected=board.tacticalLock!.geometry_digest;
 const copy=JSON.parse(JSON.stringify(board)) as typeof board;
 copy.tokens.main.name='Translated';copy.flammables[0].labelEn='Dry twigs';
 assert.equal(geometryDigest('table1',copy),expected);verifyGrid('table1',copy);
 assert.throws(()=>verifyGrid('table2',copy),/saved turn/);
 copy.tokens.minion.y=-5;assert.throws(()=>verifyGrid('table1',copy),/saved turn/);
 copy.tokens.minion.y=5;copy.flammables[0].ignited=true;
 assert.throws(()=>verifyGrid('table1',copy),/saved turn/);
});
