import {ensureHeroPurse} from './economy-purse.ts'
import {verifyGrid} from './tactical-lock.ts'
import {hydrateSoloGrid} from './solo-grid.ts'
import type Database from 'better-sqlite3'
import type {Game} from './game.ts'
import {roleState} from './rules-roles.ts'
import {z} from 'zod'

export function openJournal(db:Database.Database){
 db.exec(`
 CREATE TABLE IF NOT EXISTS processed_turns(
  id INTEGER PRIMARY KEY,campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  player_id TEXT NOT NULL,turn_id TEXT NOT NULL,response_snapshot_json TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,UNIQUE(campaign_id,turn_id));
 CREATE TABLE IF NOT EXISTS pending_rolls(
  id TEXT PRIMARY KEY,campaign_id TEXT NOT NULL REFERENCES campaigns(id),player_id TEXT NOT NULL,
  roll_spec_json TEXT NOT NULL,server_results_json TEXT NOT NULL,resolved_total INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'waiting',created_at TEXT DEFAULT CURRENT_TIMESTAMP);
 CREATE UNIQUE INDEX IF NOT EXISTS one_open_roll ON pending_rolls(campaign_id) WHERE status='waiting';
 CREATE TABLE IF NOT EXISTS active_combats(
  campaign_id TEXT PRIMARY KEY REFERENCES campaigns(id),round_number INTEGER NOT NULL,
  encounters_since_long_rest INTEGER NOT NULL,short_rests_since_long_rest INTEGER NOT NULL,
  initiative_order_json TEXT NOT NULL,enemies_state_json TEXT NOT NULL,arena_hazards_json TEXT NOT NULL,
  status TEXT NOT NULL,updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE IF NOT EXISTS deferred_patches(
  id TEXT PRIMARY KEY,campaign_id TEXT NOT NULL REFERENCES campaigns(id),patch_json TEXT NOT NULL,
  status TEXT DEFAULT 'queued',created_at TEXT DEFAULT CURRENT_TIMESTAMP);
 CREATE INDEX IF NOT EXISTS patches_by_campaign ON deferred_patches(campaign_id,status);
 `)
 const columns=new Set(db.prepare<[],{name:string}>('PRAGMA table_info(turn_logs)').all().map(r=>r.name))
 for(const name of ['stt_ms','llm_ttft_ms','tts_ttfb_ms','tokens_in','tokens_out','estimated_cost_usd']){
  if(!columns.has(name))db.exec('ALTER TABLE turn_logs ADD COLUMN '+name+(name==='estimated_cost_usd'?' REAL':' INTEGER'))
 }
 function snapshot(campaign:string,player:string,turn:string,game:Game,response:unknown){
  // Only the owner-filtered, public reply can ever be replayed to a client.
  db.prepare('INSERT INTO processed_turns(campaign_id,player_id,turn_id,response_snapshot_json) VALUES (?,?,?,?)').run(campaign,player,turn,JSON.stringify(response))
  const p=game.pending
  db.prepare("UPDATE pending_rolls SET status=? WHERE campaign_id=? AND status='waiting'").run(p?'expired':'resolved',campaign)
  if(p){
   const {label,kind,dc,bonus,advantage}=p
   db.prepare('INSERT INTO pending_rolls(id,campaign_id,player_id,roll_spec_json,server_results_json,resolved_total) VALUES (?,?,?,?,?,?)')
   .run(campaign+'.'+turn,campaign,player,JSON.stringify({label,kind,dc,bonus,advantage}),JSON.stringify(p.rawFaces??[p.face]),p.face+bonus)
  }
  if(!game.enemy||game.phase==='epilogue'){
   db.prepare("UPDATE active_combats SET status='finished',updated_at=CURRENT_TIMESTAMP WHERE campaign_id=? AND status='active'").run(campaign)
   return
  }
  db.prepare(`INSERT INTO active_combats(campaign_id,round_number,encounters_since_long_rest,short_rests_since_long_rest,
    initiative_order_json,enemies_state_json,arena_hazards_json,status) VALUES (?,?,?,?,?,?,?,'active')
   ON CONFLICT(campaign_id) DO UPDATE SET round_number=excluded.round_number,encounters_since_long_rest=excluded.encounters_since_long_rest,
   short_rests_since_long_rest=excluded.short_rests_since_long_rest,initiative_order_json=excluded.initiative_order_json,
   enemies_state_json=excluded.enemies_state_json,arena_hazards_json=excluded.arena_hazards_json,status='active',updated_at=CURRENT_TIMESTAMP`)
   .run(campaign,game.enemy.round,game.encountersSinceLongRest,game.shortRests,JSON.stringify(game.initiative??{}),JSON.stringify(game.enemy),JSON.stringify({active:game.enemy.arena}))
 }
 // Only narrative patches are accepted. Rules, boss emergencies and rolls stay synchronous in act().
 const allowed=z.strictObject({id:z.uuid(),node:z.string().min(1).max(100),description:z.strictObject({ru:z.string().trim().min(1).max(500),en:z.string().trim().min(1).max(500)})})
 function queue(campaign:string,proposal:unknown){
  const patch=allowed.parse(proposal)
  return db.prepare("INSERT INTO deferred_patches (id,campaign_id,patch_json) VALUES(?,?,?) ON CONFLICT(id) DO NOTHING").run(patch.id,campaign,JSON.stringify(patch)).changes===1
 }
 function flush(campaign:string,game:Game){
  if(game.phase==='combat'||game.phase==='death'||game.pending)return 0
  const rows=db.prepare<[string],{id:string;patch_json:string}>("SELECT id,patch_json FROM deferred_patches WHERE campaign_id=? AND status='queued' ORDER BY rowid").all(campaign)
  let applied=0
  for(const row of rows){
   const patch=allowed.parse(JSON.parse(String(row.patch_json)))
   const target=game.graph.find(n=>n.id===patch.node)
   if(target){target.desc=patch.description;applied++}
   db.prepare('UPDATE deferred_patches SET status=? WHERE id=?').run(target?'applied':'rejected',row.id)
  }
  return applied
 }
 return {snapshot,queue,flush}
}

import {bindSrdSnapshot} from './srd-catalog/runtime.ts'
export function hydrateState(json:string,campaignId?:string):Game{
 const g:Game=JSON.parse(json)
 bindSrdSnapshot(g)
 ensureHeroPurse(g.hero)
 if(campaignId)verifyGrid(campaignId,g.enemy?.tacticalScene)
 // Defaults for locally retained early development saves. Never reset a spent resource or reroll.
 if(!g.role){g.role=roleState(g.hero.level);if(g.config.archetype==='SUPPORT')g.role.slots=[Math.min(g.hero.resource,g.role.slots[0]),0,0]}
 g.modifiers??={};g.tempHP??=0;g.potionsUsed??=0;g.shortRests??=0
 g.encountersSinceLongRest??=g.enemy?1:0;g.combatTarget??='main';g.combatCalibration??=0
 if(g.enemy)hydrateSoloGrid(g)
 return g
}
