import {openJournal,hydrateState} from './persistence.ts'
import Database from 'better-sqlite3'
import {drizzle} from 'drizzle-orm/better-sqlite3'
import {eq,and} from 'drizzle-orm'
import {sqliteTable,text,integer} from 'drizzle-orm/sqlite-core'
import {validatePointBuy,validateStandardArray} from '../packages/rules-engine/dice.ts'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { Game } from './game.ts'
import {CLASS_CATALOG,SPECIES,BACKGROUNDS,classToArchetype} from './classes.ts'
import {startSession as initPilot,sessionAct as act,sessionView as view} from './session.ts'
import { updateSessionZeroDraft } from './interview.ts'
import { buildWorld } from './architect.ts'
import { routeSpeech, narrate, compressChronicle } from './director.ts'
import type { Config, View } from './contract.ts'
import { ARCHETYPES } from './contract.ts'

const campaigns=sqliteTable('campaigns',{id:text('id').primaryKey(),owner:text('owner').notNull(),state_version:integer('state_version').notNull(),state:text('state').notNull()})
const turns=sqliteTable('processed_turns',{campaign:text('campaign_id').notNull(),turn:text('turn_id').notNull(),player:text('player_id').notNull()})
type Request = { type:string, campaign_id:string, player_id:string, turn_id:string, state_version:number, action:string, text?:string, config?:Config,offline?:boolean,locale?:string,player_count?:number }
type RecordRow = {id:string,owner:string,state:string,state_version:number}
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
export class Fault extends Error {}
const check = (ok:unknown,reason='invalid') => {if (!ok) throw new Fault(reason)}
function clean(value:unknown,max:number){
  check(typeof value==='string'&&value.length<=max)
  return (value as string).trim()
}
function parseConfig(c:Config|undefined,draft=false):Config {
  if (!c) throw new Fault('invalid')
  check(ARCHETYPES.includes(c.archetype) && ['ru-RU','en-US'].includes(c.locale) &&
    ['oneshot','campaign','sandbox'].includes(c.scope||'campaign') && ['fantasy','cyberpunk'].includes(c.setting))
  const heroName=clean(c.heroName,60)
  check(draft||heroName.length)
  if(c.classId!==undefined)check(CLASS_CATALOG.some(x=>x.id===c.classId))
  if(c.speciesId!==undefined)check(SPECIES.some(x=>x.id===c.speciesId))
  if(c.backgroundId!==undefined)check(BACKGROUNDS.some(x=>x.id===c.backgroundId))
  if(c.gravityG!==undefined)check([0,0.5,1,1.8].includes(c.gravityG))
  if(c.abilityMode!==undefined)check(['standard','pointBuy','roll'].includes(c.abilityMode)&&!!c.classId)
  let scores:Config['baseScores']
  try{
   if(c.abilityMode==='pointBuy'){if(!c.baseScores)throw new Fault('invalid');scores=validatePointBuy(c.baseScores)}
   else if(c.abilityMode==='standard'&&c.baseScores)scores=validateStandardArray(c.baseScores)
   else check(c.baseScores===undefined)
  }catch{throw new Fault('invalid')}
  return {abilityMode:c.abilityMode,baseScores:scores,classId:c.classId,speciesId:c.speciesId,backgroundId:c.backgroundId,gravityG:c.gravityG,playerConcept:clean(c.playerConcept||'',180),gender:clean(c.gender||'',32),magicTech:clean(c.magicTech||'',64),
    laws:Array.isArray(c.laws)?c.laws.slice(0,6).map(x=>clean(x,250)):[],scope:c.scope??'campaign',heroName,archetype:c.classId?classToArchetype(c.classId):c.archetype,setting:c.setting,locale:c.locale,
    tone:clean(c.tone,64),worldPrompt:clean(c.worldPrompt,1200),lines:clean(c.lines||'',500),veils:clean(c.veils||'',500)}
}

export function openStore(file:string) {
  if (file!==':memory:') mkdirSync(dirname(file),{recursive:true,mode:0o700})
  const db = new Database(file)
  db.exec(`PRAGMA journal_mode=PERSIST; PRAGMA temp_store=MEMORY; PRAGMA busy_timeout=5000;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS campaigns(
      id TEXT PRIMARY KEY,owner TEXT NOT NULL,player_count_target INTEGER NOT NULL DEFAULT 1 CHECK(player_count_target BETWEEN 1 AND 4),
      state_version INTEGER NOT NULL,state TEXT NOT NULL,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS turn_logs(
      campaign_id TEXT REFERENCES campaigns(id),turn_id TEXT,action TEXT,state_version INTEGER,
      total_latency_ms INTEGER,created_at TEXT DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(campaign_id,turn_id));
    CREATE TABLE IF NOT EXISTS chronicle_entries(
      id TEXT PRIMARY KEY,campaign_id TEXT REFERENCES campaigns(id),chapter_or_phase TEXT,summary TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE INDEX IF NOT EXISTS chronicles_by_game ON chronicle_entries(campaign_id);`)
  const journal=openJournal(db)
  const storage=drizzle(db)
  const getRow=(id:string)=>storage.select().from(campaigns).where(eq(campaigns.id,id)).get()
  // turn_logs also contains turns recorded by previous versions.
  const history=db.prepare('SELECT 1 FROM turn_logs WHERE campaign_id=? AND turn_id=?')
  const duplicate=(id:string,turn:string)=>storage.select({turn:turns.turn}).from(turns)
    .where(and(eq(turns.campaign,id),eq(turns.turn,turn))).get()||history.get(id,turn)
  const load=(msg:Request)=>{
    const row=getRow(msg.campaign_id) as RecordRow|undefined
    if (row && row.owner!==msg.player_id) throw new Fault('missing')
    return row
  }
  function sync(row:RecordRow,msg:Request,result='ok'){
    const safe=view(hydrateState(row.state))
    delete safe.seed
    return {type:'STATE_SYNC',campaign_id:row.id,state_version:row.state_version,turn_id:msg.turn_id,result,view:safe}
  }
  async function draft(msg:Request) {
    check(msg&&uuid.test(msg.campaign_id)&&uuid.test(msg.player_id)&&uuid.test(msg.turn_id))
    let row=load(msg)
    if(msg.type==='SESSION_CREATE'&&!row){
      check(msg.player_count===1)
      const d={phase:'session_zero',config:parseConfig(msg.config,true),question:'',confirm:false}
      db.prepare('INSERT INTO campaigns(id,owner,state_version,state) VALUES (?,?,?,?)').run(msg.campaign_id,msg.player_id,0,JSON.stringify(d))
      row=load(msg)
    }
    if(!row||row.state_version!==0)throw new Fault('missing')
    let result=JSON.parse(row.state)
    if(msg.type==='DRAFT_ANSWER'&&result.turn_id!==msg.turn_id){
      const cfg=parseConfig(msg.config,true)
      const answer=await updateSessionZeroDraft(cfg,clean(msg.text,1500))
      result={phase:'session_zero',...answer,turn_id:msg.turn_id}
      check(db.prepare('UPDATE campaigns SET state=? WHERE id=? AND state=? AND state_version=0').run(JSON.stringify(result),row.id,row.state).changes===1,'stale')
    }
    return {...JSON.parse(JSON.stringify(result)),type:'DRAFT_UPDATED',turn_id:msg.turn_id,campaign_id:msg.campaign_id}
  }
  async function handle(msg:Request,progress:(pct:number)=>void=()=>{}) {
    const start=performance.now()
    check(msg&&uuid.test(msg.campaign_id)&&uuid.test(msg.player_id)&&uuid.test(msg.turn_id))
    const row=load(msg)
    if(row && duplicate(row.id,msg.turn_id)) return sync(row,msg,'duplicate')
    if(msg.type==='RESUME'){
      check(row?.state_version,'missing')
      if(!row)throw new Fault('missing')
      return sync(row,msg)
    }
    let g:Game,previous='',action:string
    if(msg.type==='CREATE'||msg.type==='FORGE'){
      check(msg.type==='CREATE'?!row:row?.state_version===0,'exists')
      const cfg=parseConfig(msg.config)
      g=initPilot(await buildWorld(cfg,progress,msg.offline===true))
      action='create'
    }else{
      if(!row) throw new Fault('missing')
      check(msg.type==='TURN'&&row.state_version>0)
      if(msg.state_version!==row.state_version)return sync(row,msg,'stale')
      const before:Game=hydrateState(row.state)
      previous=before.chronicle.at(-1)||''
      action=clean(msg.action,100)
      const decision=action==='say'?await routeSpeech(view(before),clean(msg.text,500)):{id:action,text:undefined}
      action=decision.id
      try {g=act(before,action,decision.text)} catch {throw new Fault('unavailable')}
    }
    // Slow generation never holds a SQLite lock. Check both identifiers again inside the write transaction.
    db.exec('BEGIN IMMEDIATE')
    try {
      const current=load(msg)
      if(current && (duplicate(current.id,msg.turn_id)||current.state_version!==row?.state_version)){
        db.exec('ROLLBACK')
        return sync(current,msg,duplicate(current.id,msg.turn_id)?'duplicate':'stale')
      }
      const version=(row?.state_version??0)+1
      journal.flush(msg.campaign_id,g)
      const state=JSON.stringify(g)
      if(!row) db.prepare('INSERT INTO campaigns(id,owner,state_version,state) VALUES (?,?,?,?)').run(msg.campaign_id,msg.player_id,version,state)
      else check(db.prepare('UPDATE campaigns SET state=?,state_version=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND state_version=?').run(state,version,row.id,row.state_version).changes===1,'stale')
      const last=g.chronicle.at(-1)
      if(last && last!==previous) db.prepare('INSERT INTO chronicle_entries(id,campaign_id,chapter_or_phase,summary) VALUES(?,?,?,?)').run(randomUUID(),msg.campaign_id,g.chapter||g.phase,last)
      db.prepare('INSERT INTO turn_logs(campaign_id,turn_id,action,state_version,total_latency_ms) VALUES (?,?,?,?,?)').run(msg.campaign_id,msg.turn_id,action,version,Math.round(performance.now()-start))
      const answer=sync(load(msg)!,msg)
      journal.snapshot(msg.campaign_id,msg.player_id,msg.turn_id,g,answer)
      db.exec('COMMIT')
      return answer
    }catch(error){db.exec('ROLLBACK');throw error}
  }
  // Internal Architect entry point. Never accept a world patch from the player socket.
  function worldPatch(campaign:string,proposal:unknown){
   db.exec('BEGIN IMMEDIATE')
   try{
    const row=getRow(campaign) as RecordRow|undefined
    if(!row?.state_version)throw new Fault('missing')
    const g=hydrateState(row.state)
    const queued=journal.queue(campaign,proposal)
    const applied=queued&&journal.flush(campaign,g)>0
    if(applied)db.prepare('UPDATE campaigns SET state=?,state_version=state_version+1,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(JSON.stringify(g),campaign)
    db.exec('COMMIT')
    return {queued:queued&&!applied&&!!(g.pending||g.phase==="combat"||g.phase==="death"),applied,version:row.state_version+Number(applied)}
   }catch(error){db.exec('ROLLBACK');throw error}
  }
  return {handle,draft,worldPatch,close:()=>db.close()}
}
export async function sceneVoice(v:View){
  const facts = v.phase==='epilogue'?await compressChronicle(v):v.chronicle
  return narrate({...v,chronicle:facts})
}
