import {openLiveCatalogObserver,type PersonalObserverAlias} from './catalog-v2/observer-live.ts'
import {openCatalogObserver,sceneObjectNames,sceneInstanceView} from './catalog-v2/observer.ts'
import {openCampaignCatalogPins,type CatalogIdentityProvider} from './catalog-v2/campaign-pins.ts'
import {bindSrdSnapshot} from './srd-catalog/runtime.ts'
import {declareTimedRest} from './rest-declaration.ts'
import {matchesTacticalTurn,sealGrid} from './tactical-lock.ts'
import {hydrateSoloGrid} from './solo-grid.ts'
import {declareSoloWeapon} from './solo-weapon-declaration.ts'
import {spokenFireball} from './solo-declaration.ts'
import {migrateCombatGrids} from './grid-migration.ts'
import {openPartyTable} from './table-store.ts'
import {openJournal,hydrateState} from './persistence.ts'
import Database from 'better-sqlite3'
import {drizzle} from 'drizzle-orm/better-sqlite3'
import {eq,and} from 'drizzle-orm'
import {sqliteTable,text,integer} from 'drizzle-orm/sqlite-core'
import {validatePointBuy,validateStandardArray} from '../packages/rules-engine/dice.ts'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { randomUUID } from 'node:crypto'
import {levelHitPointsRequired,type Game} from './game.ts'
import {CLASS_CATALOG,SPECIES,BACKGROUNDS,classToArchetype} from './classes.ts'
import {startSession as initPilot,sessionAct as act,sessionView as view} from './session.ts'
import { updateSessionZeroDraft } from './interview.ts'
import { buildWorldRoster, validateWorldRoster } from './world-roster.ts'
import {resolveWorldSelection,resolveWorldCommand} from './world-intent.ts'
import { projectWorldText } from './world-display.ts'
import { buildWorld, prepareWorldSeed } from './architect.ts'
import { routeSpeech, adjudicateDeclaration, narrate, compressChronicle,type DeclarationReceipt } from './director.ts'
import type { Config, View } from './contract.ts'
import { ARCHETYPES, validSetting } from './contract.ts'

const campaigns=sqliteTable('campaigns',{id:text('id').primaryKey(),owner:text('owner').notNull(),state_version:integer('state_version').notNull(),state:text('state').notNull()})
const turns=sqliteTable('processed_turns',{campaign:text('campaign_id').notNull(),turn:text('turn_id').notNull(),player:text('player_id').notNull()})
type Request = { observer_alias?:PersonalObserverAlias, geometry_digest?:string, type:string, campaign_id:string, player_id:string, turn_id:string, state_version:number, action:string, text?:string, config?:Config,offline?:boolean,locale?:Config['locale'],player_count?:number,table_mode?:'shared_device'|'multi_device' }
type RecordRow = {id:string,owner:string,state:string,state_version:number}
type AdjudicatedGame=Game&{declarationAdjudication?:DeclarationReceipt}
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
export class Fault extends Error {}
const check = (ok:unknown,reason='invalid') => {if (!ok) throw new Fault(reason)}
function clean(value:unknown,max:number){
  check(typeof value==='string'&&value.length<=max)
  return (value as string).trim()
}
function parseConfig(c:Config|undefined,draft=false):Config {
  if (!c) throw new Fault('invalid')
  if(draft&&c.worldFirst===true)c={...c,archetype:c.archetype??'SPECIALIST',heroName:c.heroName??'',setting:c.setting??'fantasy'}
  check(ARCHETYPES.includes(c.archetype) && ['ru-RU','en-US'].includes(c.locale) &&
    ['oneshot','campaign','sandbox'].includes(c.scope||'campaign') && validSetting(c.setting))
  check(c.strictDnd2024===undefined||typeof c.strictDnd2024==='boolean')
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
  return {abilityMode:c.abilityMode,baseScores:scores,classId:c.classId,speciesId:c.speciesId,backgroundId:c.backgroundId,gravityG:c.gravityG,playerConcept:clean(c.playerConcept||'',500),gender:clean(c.gender||'',32),magicTech:clean(c.magicTech||'',300),
    laws:Array.isArray(c.laws)?c.laws.slice(0,8).map(x=>clean(x,250)):[],scope:c.scope??'campaign',heroName,archetype:c.classId?classToArchetype(c.classId):c.archetype,setting:c.setting.trim(),locale:c.locale,strictDnd2024:c.strictDnd2024!==false,
    tone:clean(c.tone,64),worldPrompt:clean(c.worldPrompt,1200),lines:clean(c.lines||'',500),veils:clean(c.veils||'',500)}
}

// World preparation and hero selection are separate capabilities. Only the server
// can make a catalogue, bind a seed to it, or invalidate a world revision.
function worldOnly(c:Config|undefined):Config {
 if(!c)throw new Fault('invalid_world')
 const {worldPrompt,scope,tone,lines,veils,laws,gravityG,locale,magicTech,setting,strictDnd2024}=c
 const options={worldPrompt,scope,tone,lines,veils,laws,gravityG,locale,magicTech,setting,strictDnd2024,worldFirst:true,archetype:'SPECIALIST' as const,heroName:''}
 return {...parseConfig(options,true),worldFirst:true}
}
function selectHero(saved:Config,submitted:Config|undefined,final:boolean):Config {
 const roster=saved.worldRoster
 if(!roster||!saved.worldId)throw new Fault('world_not_ready')
 if(!submitted||submitted.worldId!==saved.worldId)throw new Fault('stale_world')
 const {classId,speciesId,backgroundId,culturePath,originBonuses,heroName,playerConcept,gender,abilityMode,baseScores}=submitted
 for(const [id,prefix,list] of [[classId,'class',roster.classes],[speciesId,'species',roster.species],[backgroundId,'background',roster.backgrounds]] as const){
  if(final||id!==undefined)check(typeof id==='string'&&list.some(v=>v.canonicalId===prefix+':'+id),'character_choice')
 }
 if(final||culturePath!==undefined)check(culturePath==='defy'||culturePath==='follow','character_choice')
 const bg=roster.backgrounds.find(b=>b.canonicalId==='background:'+backgroundId)
 if(originBonuses!==undefined)check(originBonuses&&typeof originBonuses==='object'&&!Array.isArray(originBonuses),'origin_bonuses')
 const entries=Object.entries(originBonuses??{})
 check(entries.every(([k,n])=>bg?.abilities.some(a=>a===k)&&Number.isInteger(n)&&n>=0&&n<=2),'origin_bonuses')
 const points=entries.reduce((n,[,v])=>n+v,0)
 if(final)check(points===3,'origin_bonuses')
 const input={...saved,classId,speciesId,backgroundId,heroName:heroName??'',playerConcept,gender,abilityMode,baseScores}
 const hero=parseConfig(input,!final)
 return {...hero,worldFirst:true,worldId:saved.worldId,worldRoster:roster,culturePath,originBonuses:Object.fromEntries(entries.filter(([,n])=>n>0))}
}
export function openStore(file:string,identityProvider?:CatalogIdentityProvider) {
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
  const catalogPins=openCampaignCatalogPins(db,identityProvider)
  const observer=openCatalogObserver(db,id=>catalogPins.verify(id))
  const liveObserver=openLiveCatalogObserver(db,observer,catalogPins)
  const journal=openJournal(db)
  const table=openPartyTable(db,worldOnly,(reason:string):never=>{throw new Fault(reason)},catalogPins)
  migrateCombatGrids(db,undefined,catalogPins.isCompatible)
  const storage=drizzle(db)
  const getRow=(id:string)=>storage.select().from(campaigns).where(eq(campaigns.id,id)).get()
  // turn_logs also contains turns recorded by previous versions.
  const history=db.prepare('SELECT 1 FROM turn_logs WHERE campaign_id=? AND turn_id=?')
  const duplicate=(id:string,turn:string)=>storage.select({turn:turns.turn}).from(turns)
    .where(and(eq(turns.campaign,id),eq(turns.turn,turn))).get()||history.get(id,turn)
  const load=(msg:Request)=>{
    const row=getRow(msg.campaign_id) as RecordRow|undefined
    if (row && (row.owner!==msg.player_id||table.has(row.id))) throw new Fault('missing')
    if(row)catalogPins.verify(row.id)
    return row
  }
  function sync(row:RecordRow,msg:Request,result='ok',onView?:(visible:ReturnType<typeof view>,source:Game)=>void){
    catalogPins.verify(row.id)
    const loaded=hydrateState(row.state,row.id)
    const geometry_digest=loaded.enemy?.tacticalScene?.tacticalLock?.geometry_digest
    liveObserver.solo(row.id,loaded,row.owner)
    const safe=view(liveObserver.playerSession(row.id,loaded,row.owner))
    const objects=sceneObjectNames(observer,row.id,loaded.node,row.owner,safe.locale)
    if(objects.length)Object.assign(safe,{sceneObjects:objects,sceneInstances:sceneInstanceView(observer,row.id,loaded.node,row.owner,safe.locale)})
    delete safe.seed
    onView?.(safe,loaded)
    const adjudication=(loaded as AdjudicatedGame).declarationAdjudication
    return {type:'STATE_SYNC',...(geometry_digest?{geometry_digest}:{}),...(adjudication?{adjudication}:{}),campaign_id:row.id,state_version:row.state_version,turn_id:msg.turn_id,result,view:safe}
  }
  async function draft(msg:Request) {
    check(msg&&uuid.test(msg.campaign_id)&&uuid.test(msg.player_id)&&uuid.test(msg.turn_id))
    if(msg.type==='SESSION_CREATE' && (msg.player_count!==1||msg.table_mode==='shared_device'))return table.create(msg)
    let row=load(msg)
    if(msg.type==='SESSION_CREATE'&&!row){
      const d={phase:'session_zero',config:msg.config?.worldFirst===true?worldOnly(msg.config):parseConfig(msg.config,true),question:'',confirm:false}
      const identity=catalogPins.capture()
      db.transaction(()=>{
        db.prepare('INSERT INTO campaigns(id,owner,state_version,state) VALUES (?,?,?,?)').run(msg.campaign_id,msg.player_id,0,JSON.stringify(d))
        catalogPins.pinNew(msg.campaign_id,identity)
      }).immediate()
      row=load(msg)
    }
    if(!row||row.state_version!==0)throw new Fault('missing')
    let result=JSON.parse(row.state)
    const saved:Config=result.config
    if(['PREPARE_WORLD','EDIT_WORLD','DRAFT_ANSWER'].includes(msg.type)&&result.turn_id!==msg.turn_id){
      if(msg.type==='EDIT_WORLD'){
        check(saved.worldFirst&&saved.worldId&&msg.config?.worldId===saved.worldId,'stale_world')
        result={phase:'session_zero',config:worldOnly(saved),question:'',confirm:false}
      }else if(msg.type==='PREPARE_WORLD'){
        check(saved.worldFirst&&!saved.worldId&&!msg.config?.worldId,'stale_world')
        const cfg=worldOnly(msg.config)
        check(cfg.worldPrompt,'invalid_world')
        const worldId=randomUUID()
        try{
          const roster=buildWorldRoster(cfg,worldId)
          validateWorldRoster(roster)
          const preparedSeed=await prepareWorldSeed(cfg,msg.offline===true)
          result={phase:'session_zero',config:{...cfg,worldId,worldRoster:roster},preparedSeed,question:'',confirm:false}
        }catch(e){
          const conflict=e instanceof Error&&/contradic|conflict.*forbidden|forbidden_conflict/i.test(e.message)
          throw new Fault(conflict?'forbidden_conflict':'world_validation_failed')
        }
      }else if(saved.worldId){
        let hero=selectHero(saved,msg.config,false)
        if(msg.text){
          const selected=resolveWorldSelection(clean(msg.text,1500),saved.worldRoster!)
          if(selected.classId&&selected.classId!==hero.classId){hero.baseScores=undefined;hero.abilityMode='standard'}
          if(selected.backgroundId&&selected.backgroundId!==hero.backgroundId)hero.originBonuses={}
          if(selected.speciesId&&selected.speciesId!==hero.speciesId)hero.culturePath=undefined
          hero=selectHero(saved,{...hero,...selected},false)
        }
        result.config=hero
      }else{
        check(!msg.config?.worldId,'stale_world')
        const cfg=saved.worldFirst?worldOnly(msg.config):parseConfig(msg.config,true)
        const answer=await updateSessionZeroDraft(cfg,clean(msg.text??'',1500))
        result={phase:'session_zero',...answer}
        if(saved.worldFirst){
          result.config=worldOnly(answer.config)
          result.confirm=false
          result.question=cfg.locale==='ru-RU'?'Какие законы действуют в этом мире?':'What laws govern this world?'
        }
      }
      catalogPins.verify(row.id)
      result.turn_id=msg.turn_id
      check(db.prepare('UPDATE campaigns SET state=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND state=? AND state_version=0').run(JSON.stringify(result),row.id,row.state).changes===1,'stale')
    }
    const {preparedSeed:privateSeed,...safe}=result
    return {...JSON.parse(JSON.stringify(safe)),type:'DRAFT_UPDATED',turn_id:msg.turn_id,campaign_id:msg.campaign_id}
  }
  async function handle(msg:Request,progress:(pct:number)=>void=()=>{},onView?:(visible:ReturnType<typeof view>,source:Game)=>void) {
    const start=performance.now()
    check(msg&&uuid.test(msg.campaign_id)&&uuid.test(msg.player_id)&&uuid.test(msg.turn_id))
    const row=load(msg)
    const creationIdentity=!row?catalogPins.capture():undefined
    if(row && duplicate(row.id,msg.turn_id)) return sync(row,msg,'duplicate',onView)
    if(msg.type==='RESUME'){
      check(row?.state_version,'missing')
      if(!row)throw new Fault('missing')
      return sync(row,msg,'ok',onView)
    }
    if(msg.type==='OBSERVER_ALIAS'){
      if(!row)throw new Fault('missing')
      return db.transaction(()=>{
        const current=load(msg)!
        if(duplicate(current.id,msg.turn_id))return sync(current,msg,'duplicate',onView)
        if(current.state_version!==msg.state_version)return sync(current,msg,'stale',onView)
        const loaded=hydrateState(current.state,current.id)
        liveObserver.solo(current.id,loaded,current.owner)
        liveObserver.personalAlias(current.id,loaded.node,current.owner,msg.observer_alias)
        check(db.prepare('UPDATE campaigns SET state_version=state_version+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND state_version=?').run(current.id,current.state_version).changes===1,'stale')
        db.prepare('INSERT INTO turn_logs(campaign_id,turn_id,action,state_version,total_latency_ms) VALUES (?,?,?,?,?)').run(current.id,msg.turn_id,'observer:alias',current.state_version+1,Math.round(performance.now()-start))
        return sync(load(msg)!,msg,'ok',onView)
      }).immediate()
    }
    let g:Game,previous='',action:string
    if(msg.type==='CREATE'||msg.type==='FORGE'){
      check(msg.type==='CREATE'?!row:row?.state_version===0,'exists')
      const saved=row?JSON.parse(row.state):undefined
      if(!saved?.config?.worldFirst)check(!msg.config?.worldFirst&&!msg.config?.worldId,'world_not_ready')
      else check(saved.preparedSeed,'world_not_ready')
      const cfg=saved?.config?.worldFirst?selectHero(saved.config,msg.config,true):parseConfig(msg.config)
      try{g=initPilot(await buildWorld(cfg,progress,msg.offline===true,saved?.preparedSeed))}
      catch(e){
        if(!cfg.worldFirst)throw e
        throw new Fault('forge_failed')
      }
      action='create'
    }else{
      if(!row) throw new Fault('missing')
      check(msg.type==='TURN'&&row.state_version>0)
      if(msg.state_version!==row.state_version)return sync(row,msg,'stale',onView)
      const before:Game=hydrateState(row.state,row.id)
      if(!matchesTacticalTurn(before.enemy?.tacticalScene,msg.geometry_digest,msg.action))return sync(row,msg,'stale',onView)
      previous=before.chronicle.at(-1)||''
      action=clean(msg.action,100)
      const line=action==='say'?clean(msg.text,500):''
      const choosingHP=levelHitPointsRequired(before)
      const spell=line&&!choosingHP?spokenFireball(before,line):undefined
      const declaration=spell?.game??(line&&!choosingHP?declareTimedRest(before,line)??declareSoloWeapon(before,line):undefined)
      if(declaration&&'error' in declaration)throw new Fault(declaration.error)
      const visible=line&&!declaration?view(liveObserver.playerSession(row!.id,before,row!.owner)):undefined
      const local=visible&&!choosingHP&&before.config.worldRoster?resolveWorldCommand(line,before.config.worldRoster,visible.actions):undefined
      if(local&&'error' in local)throw new Fault(local.error)
      const adjudication=visible&&!choosingHP?await adjudicateDeclaration(visible,line,before,local?{id:local.id}:undefined):undefined
      const decision=adjudication&&'decision' in adjudication?adjudication.decision:adjudication?{id:'say',text:undefined}:visible?await routeSpeech(visible,line):{id:action,text:undefined}
      action=decision.id
      if(choosingHP&&line&&action==='say')throw new Fault('clarification')
      // Free-form model output or a pasted action id must never spend a slot.
      if(line&&action.startsWith('class:aim:fireball:'))throw new Fault('unavailable')
      if(spell?.castId)action=spell.castId
      if(!matchesTacticalTurn(before.enemy?.tacticalScene,msg.geometry_digest,action))return sync(row,msg,'stale',onView)
      catalogPins.verify(row.id)
      try {
        if(adjudication&&(adjudication.verdict==='REFERENCE'||adjudication.verdict==='CLARIFY'||adjudication.verdict==='AUTO_FAIL')){
          g=structuredClone(before);g.version++;g.gm=adjudication.reason;g.chronicle.push(g.gm)
        }else if(spell?.castId){
          // Selecting a legal result and paying for it are a single spoken turn.
          spell.game.version=before.version
          g=act(spell.game,action)
        }else g=declaration??act(before,action,decision.text)
        ;(g as AdjudicatedGame).declarationAdjudication=adjudication?{verdict:adjudication.verdict,reason:adjudication.reason,...('decision' in adjudication?{action:adjudication.decision.id}:{})}:undefined
      } catch {throw new Fault('unavailable')}
    }
    // Slow generation never holds a SQLite lock. Check both identifiers again inside the write transaction.
    db.exec('BEGIN IMMEDIATE')
    try {
      const current=load(msg)
      if(current?.state_version===0&&current.state!==row?.state)throw new Fault('stale_world')
      if(current && (duplicate(current.id,msg.turn_id)||current.state_version!==row?.state_version)){
        db.exec('ROLLBACK')
        return sync(current,msg,duplicate(current.id,msg.turn_id)?'duplicate':'stale',onView)
      }
      if(!row)catalogPins.verifyCaptured(msg.campaign_id,creationIdentity)
      const version=(row?.state_version??0)+1
      bindSrdSnapshot(g)
      journal.flush(msg.campaign_id,g)
      if(g.enemy)sealGrid(msg.campaign_id,hydrateSoloGrid(g))
      const state=JSON.stringify(g)
      if(!row){
        db.prepare('INSERT INTO campaigns(id,owner,state_version,state) VALUES (?,?,?,?)').run(msg.campaign_id,msg.player_id,version,state)
        catalogPins.pinNew(msg.campaign_id,creationIdentity)
      }
      else check(db.prepare('UPDATE campaigns SET state=?,state_version=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND state_version=?').run(state,version,row.id,row.state_version).changes===1,'stale')
      const last=g.chronicle.at(-1)
      if(last && last!==previous) db.prepare('INSERT INTO chronicle_entries(id,campaign_id,chapter_or_phase,summary) VALUES(?,?,?,?)').run(randomUUID(),msg.campaign_id,g.chapter||g.phase,last)
      db.prepare('INSERT INTO turn_logs(campaign_id,turn_id,action,state_version,total_latency_ms) VALUES (?,?,?,?,?)').run(msg.campaign_id,msg.turn_id,action,version,Math.round(performance.now()-start))
      const answer=sync(load(msg)!,msg,'ok',onView)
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
    if(!row?.state_version||table.has(campaign))throw new Fault('missing')
    catalogPins.verify(row.id)
    const g=hydrateState(row.state,row.id)
    const queued=journal.queue(campaign,proposal)
    const applied=queued&&journal.flush(campaign,g)>0
    if(applied){db.prepare('UPDATE campaigns SET state=?,state_version=state_version+1,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(JSON.stringify(g),campaign);liveObserver.solo(campaign,g,row.owner)}
    db.exec('COMMIT')
    return {queued:queued&&!applied&&!!(g.pending||g.phase==="combat"||g.phase==="death"),applied,version:row.state_version+Number(applied)}
   }catch(error){db.exec('ROLLBACK');throw error}
  }
  function currentVoice(id:string,version:number,scene:string,text:string){
    const row=getRow(id)
    if(!row||row.state_version!==version)return
    catalogPins.verify(row.id)
    const g=hydrateState(row.state,row.id)
    if(g.node!==scene)return
    const roster=g.config.worldRoster
    if(!roster)return text
    const projected=projectWorldText(text,roster)
    if(roster.ontology.tabooLexicon.some(w=>w&&projected.toLowerCase().split(/[^\\p{L}]+/u).some(token=>token.startsWith(w.toLowerCase()))))return
    return projected
  }
  return {table,observer,handle,draft,worldPatch,currentVoice,close:()=>db.close()}
}
export async function sceneVoice(v:View){
  const facts = v.phase==='epilogue'?await compressChronicle(v):v.chronicle
  return narrate({...v,chronicle:facts})
}
