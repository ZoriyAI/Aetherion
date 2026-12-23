import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import Database from 'better-sqlite3';
import {createGame,type RNG} from '../src/game.ts';
import {startSession,type Session} from '../src/session.ts';
import {buildCharacter,classToArchetype} from '../src/classes.ts';
import {beginPartyCombat,partyCombatStep,partyCombatView,type PartyCombat} from '../src/party-combat.ts';
import {hydratePartyGrid,partyGridMove,partyGridPosition,PartyGridMigrationError} from '../src/party-grid.ts';
import {evaluateTacticalMove,type TacticalObstacle} from '../packages/rules-engine/tactical-grid.ts';
import {migrateCombatGrids} from '../src/grid-migration.ts';

const low:RNG=min=>min;
function fixture(){
 const actors:Record<string,Session>={};
 for(const id of ['one','two','three','four']){
  const actor=startSession(createGame({heroName:id,setting:'fantasy',tone:'heroic',worldPrompt:'A city',lines:'',veils:'',locale:'en-US',archetype:classToArchetype('fighter'),classId:'fighter'},low));
  actor.pilot!.sheet=buildCharacter({classId:'fighter',level:5});actor.hero.level=5;actor.hero.hp=actor.hero.maxHp=actor.pilot!.sheet.maxHp;
  actors[id]=actor;
 }
 actors.one.pilot!.sheet.abilities.dex=30;
 const c=beginPartyCombat(actors,low);return {c,actors};
}
function place(c:PartyCombat,id:string,x:number,y:number,z=0){Object.assign(hydratePartyGrid(c).tokens[id],{x,y,z});c.positions[id]=x;hydratePartyGrid(c);}
const wall:TacticalObstacle={id:'wall',kind:'wall',x:10,y:0,widthFt:5,heightFt:5,z:0,verticalHeightFt:10,cover:'total',blocksLineOfEffect:true};

test('DEF-07 endpoint occupancy uses living XYZ footprints and rejects before any coordinate write',()=>{
 const {c}=fixture();place(c,'one',-20,0);place(c,'two',0,0);place(c,'three',0,10);place(c,'four',0,-10);
 const before=structuredClone(c);assert.deepEqual(partyGridMove(c,'one',0),{allowed:false,reason:'occupied',blockerId:'two'});
 assert.throws(()=>partyGridPosition(c,'one',0),/occupied: two/);assert.deepEqual(c,before);
 assert.equal(partyGridMove(c,'one',-5).allowed,true);partyGridPosition(c,'one',-5);
 assert.equal(c.positions.one,-5);assert.equal(c.tacticalScene!.tokens.one.x,-5);assert.equal(c.gridPositionSnapshot!.one,-5);
 c.tacticalScene!.tokens.two.sizeFt=10;assert.equal(partyGridMove(c,'one',-5).allowed,false);
 c.state.actors.two.dead=true;assert.equal(partyGridMove(c,'one',-5).allowed,true);
 c.state.actors.two.dead=false;place(c,'two',0,0,10);assert.equal(partyGridMove(c,'one',0).allowed,true);
});

test('DEF-07 sweep blocks solid walls even across free endpoints, admits adjacency, another lane and above-top movement',()=>{
 const {c}=fixture();place(c,'one',0,0);place(c,'two',-20,10);place(c,'npc-guard',30,20);c.tacticalScene!.obstacles=[wall];
 assert.deepEqual(partyGridMove(c,'one',20),{allowed:false,reason:'solid_obstacle',blockerId:'wall'});
 assert.equal(partyGridMove(c,'one',5).allowed,true);assert.equal(partyGridMove(c,'one',10).allowed,false);
 place(c,'one',0,5);assert.equal(partyGridMove(c,'one',20).allowed,true);
 place(c,'one',0,0,10);assert.equal(partyGridMove(c,'one',20).allowed,true);
 place(c,'one',0,0,-5);assert.equal(partyGridMove(c,'one',20).allowed,true);
 place(c,'one',0,0);c.tacticalScene!.bounds={min:{x:-100,y:-100,z:0},max:{x:100,y:100,z:10}};
 assert.deepEqual(partyGridMove(c,'one',105),{allowed:false,reason:'outside_bounds'});
 assert.deepEqual(partyGridMove(c,'one',1),{allowed:false,reason:'invalid_destination'});
 assert.equal(evaluateTacticalMove(c.tacticalScene!,'one',{x:5,y:0,z:0}).allowed,true);
});

test('DEF-07 real action menu hides occupied/wall moves and admission spends no ledger, reactions or RNG on rejection',()=>{
 const {c,actors}=fixture();place(c,'one',0,0);place(c,'two',-5,0);place(c,'npc-guard',15,20);
 c.tacticalScene!.obstacles=[{...wall,x:5}];
 assert.equal(partyCombatView(c,actors,'one').active,'one');
 const before=structuredClone({c,actors});
 assert.deepEqual(partyCombatView(c,actors,'one').actions.filter(a=>a.id.startsWith('move:')),[]);
 for(const move of ['move:-5','move:5']){
  assert.throws(()=>partyCombatStep(c,actors,'one',move,()=>{throw Error('Rejected move cannot roll')}));
  assert.deepEqual({c,actors},before);
 }
 place(c,'two',-5,5);c.tacticalScene!.obstacles=[];
 assert.ok(partyCombatView(c,actors,'one').actions.some(a=>a.id==='move:-5'));
 partyCombatStep(c,actors,'one','move:-5',low);assert.equal(c.positions.one,-5);assert.equal(c.state.ledger.movementSpent,5);
});

test('legacy all-X-zero formation preserves a usable movement action for each of four seats during actual turn progression',()=>{
 const {c,actors}=fixture();const legacy=JSON.parse(JSON.stringify(c),(key,value)=>key==='tacticalScene'||key==='gridPositionSnapshot'?undefined:value) as PartyCombat;
 const scene=hydratePartyGrid(legacy);assert.deepEqual(legacy.players.map(id=>[scene.tokens[id].x,scene.tokens[id].y]),[[0,0],[0,5],[0,-5],[0,10]]);
 const checked=new Set<string>();
 for(let step=0;step<30&&checked.size<4;step++){
  if(legacy.window){partyCombatStep(legacy,actors,legacy.window.eligible.find(id=>partyCombatView(legacy,actors,id).actions.length)!,'decline',low);continue;}
  const active=partyCombatView(legacy,actors,'one').active!;assert.ok(active);
  const moves=partyCombatView(legacy,actors,active).actions.filter(a=>a.id.startsWith('move:'));assert.ok(moves.length>0,`Seat ${legacy.players.indexOf(active)+1} has usable movement`);
  const before=legacy.positions[active];partyCombatStep(legacy,actors,active,moves[0].id,low);
  assert.equal(Math.abs(legacy.positions[active]-before),5);assert.equal(legacy.state.ledger.movementSpent,5);checked.add(active);
  partyCombatStep(legacy,actors,active,'end-turn',low);
 }
 assert.deepEqual([...checked].sort(),['four','one','three','two']);
});

test('DEF-09 missing enemy X has a stable code without inventing coordinates or partially hydrating a save',()=>{
 const {c}=fixture();const legacy=JSON.parse(JSON.stringify(c),(key,value)=>key==='tacticalScene'||key==='gridPositionSnapshot'?undefined:value) as PartyCombat;
 const enemy='npc-mage';const {[enemy]:_x,...positions}=legacy.positions;legacy.positions=positions;
 const before=structuredClone(legacy);
 assert.throws(()=>hydratePartyGrid(legacy),(error:unknown)=>error instanceof PartyGridMigrationError&&error.code==='PARTY_GRID_MISSING_ENEMY_POSITION'&&error.actorId===enemy);
 assert.deepEqual(legacy,before);
});

test('DEF-09 retained SQLite migrates a valid four-seat table beside corrupt enemy X, with exact byte/resource preservation and usable moves after reopen',()=>{
 mkdirSync('.local/audit-v3-grid',{recursive:true});const out=mkdtempSync('.local/audit-v3-grid/retained-'),file=out+'/tables.sqlite';
 const {c,actors}=fixture();const old=JSON.stringify({combat:c,actors},(key,value)=>key==='tacticalScene'||key==='gridPositionSnapshot'?undefined:value);
 const corrupt=JSON.parse(old);const {'npc-mage':_x,...positions}=corrupt.combat.positions;corrupt.combat.positions=positions;const broken=JSON.stringify(corrupt);
 const db=new Database(file);db.exec('PRAGMA journal_mode=PERSIST; PRAGMA temp_store=MEMORY; CREATE TABLE campaigns(id TEXT PRIMARY KEY,state_version INTEGER,state TEXT); CREATE TABLE party_rooms(campaign_id TEXT PRIMARY KEY)');
 const write=db.prepare('INSERT INTO campaigns VALUES (?,?,?)');write.run('valid',9,old);write.run('broken',8,broken);
 db.prepare('INSERT INTO party_rooms VALUES (?)').run('valid');db.prepare('INSERT INTO party_rooms VALUES (?)').run('broken');
 const warnings:unknown[]=[];assert.equal(migrateCombatGrids(db,w=>warnings.push(w)),1);
 assert.deepEqual(warnings,[{invalidJson:0,invalidCombat:1,diagnostics:[{campaignId:'broken',code:'PARTY_GRID_MISSING_ENEMY_POSITION',actorId:'npc-mage'}]}]);
 const read=(id:string)=>(db.prepare('SELECT state,state_version FROM campaigns WHERE id=?').get(id) as {state:string;state_version:number});
 assert.equal(read('broken').state,broken);assert.equal(read('broken').state_version,8);
 const migrated=JSON.parse(read('valid').state);assert.equal(read('valid').state_version,9);
 assert.deepEqual(migrated.actors,actors);assert.deepEqual(migrated.combat.state,c.state);assert.deepEqual(migrated.combat.profiles,c.profiles);assert.deepEqual(migrated.combat.queue,c.queue);
 db.close();
 const reopened=new Database(file);const restored=JSON.parse((reopened.prepare('SELECT state FROM campaigns WHERE id=?').get('valid') as {state:string}).state);
 const choices=partyCombatView(restored.combat,restored.actors,'one').actions.filter(a=>a.id.startsWith('move:'));
 assert.ok(choices.length>0,'Migrated four-seat table retains a real movement action');
 partyCombatStep(restored.combat,restored.actors,'one',choices[0].id,low);
 reopened.prepare('UPDATE campaigns SET state=? WHERE id=?').run(JSON.stringify(restored),'valid');
 const saved=JSON.parse((reopened.prepare('SELECT state FROM campaigns WHERE id=?').get('valid') as {state:string}).state);reopened.close();
 assert.deepEqual(saved,restored);assert.equal(saved.combat.state.ledger.movementSpent,5);
 writeFileSync(out+'/report.json',JSON.stringify({status:'pass',boundary:'Isolated four-seat generated legacy fixture; production save untouched',warnings,movement:choices[0].id,movementSpent:saved.combat.state.ledger.movementSpent},null,2));
 console.log(JSON.stringify({proof:'audit-v3-grid-retained',file,status:'pass'}));
});
