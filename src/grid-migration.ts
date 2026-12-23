import {sealGrid,verifyGrid} from './tactical-lock.ts';
import type Database from 'better-sqlite3';
import type {Game} from './game.ts';
import type {Scene} from './table-scene.ts';
import {hydratePartyGrid,PartyGridMigrationError} from './party-grid.ts';
import {hydrateSoloGrid} from './solo-grid.ts';

type SavedCombat={id:string;state:string;state_version:number;party:number;valid:number};
type MigrationWarning={invalidJson:number;invalidCombat:number;diagnostics?:{campaignId:string;code:string;actorId:string}[]};

/** The campaigns row owns both the geometry and the interruptible turn. Version
 * zero is a Session Zero draft. Never advance a turn or replay a roll on open.
 * Invalid legacy saves stay byte-for-byte intact and cannot block other tables.
 * SQL errors and unexpected write conflicts still roll back the transaction. */
export function migrateCombatGrids(db:Database.Database,
 warn:(summary:MigrationWarning)=>void=summary=>console.warn('Tactical migration skipped invalid saves',summary),
 mayMigrate:(campaignId:string)=>boolean=()=>true){
 const backfill=db.transaction(()=>{
  const rows=db.prepare(`SELECT c.id,c.state,c.state_version,r.campaign_id IS NOT NULL AS party,json_valid(c.state) AS valid
   FROM campaigns c LEFT JOIN party_rooms r ON r.campaign_id=c.id
   WHERE c.state_version>0 AND CASE
    WHEN NOT json_valid(c.state) THEN 1
    WHEN r.campaign_id IS NULL THEN json_type(c.state,'$.enemy')='object' AND (
     json_type(c.state,'$.enemy.tacticalScene') IS NULL OR
     (json_type(c.state,'$.enemy.tacticalScene.tokens.ally')='object' AND json_extract(c.state,'$.enemy.tacticalScene.tokens.ally.alive')=1 AND json_type(c.state,'$.enemy.supportId') IS NULL) OR
     (json_extract(c.state,'$.hero.hp')=0 AND json_extract(c.state,'$.enemy.tacticalScene.tokens.hero.alive')=0
       AND json_extract(c.state,'$.phase')!='epilogue' AND json_extract(c.state,'$.death.failure')<3)
    )
    ELSE json_type(c.state,'$.combat.positions')='object' AND json_type(c.state,'$.combat.tacticalScene') IS NULL
   END`).all() as SavedCombat[];
  const save=db.prepare('UPDATE campaigns SET state=json_set(state,?,json(?),?,json(?)) WHERE id=? AND state_version=? AND state=?');
  const saveSupport=db.prepare("UPDATE campaigns SET state=json_set(state,'$.enemy.tacticalScene',json(?),'$.enemy.gridZoneSnapshot',?,'$.enemy.supportId',?,'$.supportAllies',json(?)) WHERE id=? AND state_version=? AND state=?");
  const saveParty=db.prepare("UPDATE campaigns SET state=json_set(state,'$.combat.tacticalScene',json(?),'$.combat.gridPositionSnapshot',json(?),'$.combat.positions',json(?)) WHERE id=? AND state_version=? AND state=?");
  const issues:MigrationWarning={invalidJson:0,invalidCombat:0};
  let migrated=0;
  for(const row of rows){
   // Keep incompatible catalog versions intact without blocking independent saves.
   if(!mayMigrate(row.id))continue;
   if(!row.valid){issues.invalidJson++;continue;}
   const state=JSON.parse(row.state);
   let scene;
   try{
    // A pre-v3 support token or unconscious hero may already be on a sealed
    // board. Validate the original lock before upgrading its semantics.
    if(!row.party)verifyGrid(row.id,state.enemy?.tacticalScene);
    scene=row.party?hydratePartyGrid((state as Scene).combat!):hydrateSoloGrid(state as Game);
   }catch(error){
    if(!(error instanceof TypeError || error instanceof RangeError))throw error;
    if(error instanceof PartyGridMigrationError)(issues.diagnostics??=[]).push({campaignId:row.id,code:error.code,actorId:error.actorId});
    issues.invalidCombat++;continue;
   }
   sealGrid(row.id,scene);
   const match=[row.id,row.state_version,row.state];
   const result=row.party
    ?saveParty.run(JSON.stringify(scene),JSON.stringify(state.combat.gridPositionSnapshot),JSON.stringify(state.combat.positions),...match)
    :state.enemy.supportId
    ?saveSupport.run(JSON.stringify(scene),state.enemy.gridZoneSnapshot,state.enemy.supportId,JSON.stringify(state.supportAllies),...match)
    :save.run('$.enemy.tacticalScene',JSON.stringify(scene),'$.enemy.gridZoneSnapshot',JSON.stringify(state.enemy.gridZoneSnapshot),...match);
   if(result.changes!==1)throw new Error('Tactical migration lost its source version');
   migrated++;
  }
  // A projection avoids two independently writable copies of the same turn.
  db.exec(`CREATE VIEW IF NOT EXISTS tactical_scenes AS
   SELECT id AS campaign_id, state_version,
    json_extract(grid,'$.geometryVersion') AS geometry_version,json_extract(grid,'$.mode') AS mode,
    json_extract(grid,'$.gridStepFt') AS grid_step_ft,json_extract(grid,'$.migratedFrom') AS migrated_from,
    json_extract(grid,'$.tacticalLock.geometry_digest') AS geometry_digest,
    json_extract(grid,'$.tokens') AS tokens_json,json_extract(grid,'$.obstacles') AS obstacles_json,
    json_extract(grid,'$.flammables') AS flammables_json
   FROM (SELECT id,state_version,CASE WHEN json_valid(state) THEN
    CASE WHEN json_type(state,'$.enemy.tacticalScene')='object' THEN json_extract(state,'$.enemy.tacticalScene')
         WHEN json_type(state,'$.combat.tacticalScene')='object' THEN json_extract(state,'$.combat.tacticalScene') END
    END AS grid FROM campaigns) WHERE grid IS NOT NULL`);
  return {issues,migrated};
 });
 const {issues,migrated}=backfill.immediate();
 if(issues.invalidJson||issues.invalidCombat)warn(issues);
 return migrated;
}
