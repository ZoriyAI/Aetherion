import {openLiveCatalogObserver,type PersonalObserverAlias} from './catalog-v2/observer-live.ts'
import {openCatalogObserver,sceneObjectNames,sceneInstanceView} from './catalog-v2/observer.ts'
import {openCampaignCatalogPins,type CampaignCatalogPins} from './catalog-v2/campaign-pins.ts'
import {localizeSrdFoes} from './party-encounter.ts'
import {ensureHeroPurse} from './economy-purse.ts'
import {matchesTacticalTurn,sealGrid,verifyGrid} from './tactical-lock.ts'
import {hydratePartyGrid} from './party-grid.ts'
import type Database from 'better-sqlite3'
import {bindSrdSnapshot} from './srd-catalog/runtime.ts'
import {createHash,randomBytes,randomUUID} from 'node:crypto'
import type {Config} from './contract.ts'
import {buildWorldRoster,validateWorldRoster} from './world-roster.ts'
import {partyCombatExpire,partyCombatView} from './party-combat.ts'
import {projectPartyPlayerCombat,playerVisibleText} from './player-visibility.ts'
import {announce,createActor,finishCombatStep,makeScene,nextPlayer,resolveExploration,sceneActions,stepCombat,localizeTableDecisions,type Scene,type HeroRequest} from './table-scene.ts'
import {proposeTableAction,type TableIntentProposal} from './table-intent.ts'
import {tablePanels,privatePanelCommand} from './table-panels.ts'
import {captureTableRitualEvents} from './table-ritual-detail.ts'
import {tableTradeProposal} from './table-market.ts'
import {tableRitualProposal,tableRitualView} from './table-rituals.ts'
import {proposeInfluence,adjudicateInfluenceAction} from './table-influence.ts'
import {projectTableBastion,projectTableWorld,tableWorldOpening} from './table-world.ts'
import {prepareTableWorld} from './table-world-content.ts'

import {prepareDevice,seatProfile,publicDevice,queuePlan,decidePlan,deviceActions,combatProposal,directCombatDeclaration,privateInfo,commitPublicNarration,seatObservations} from './shared-device.ts'
import type {SeatIndex} from '../engine/shared_phone_table_orchestrator_v16.ts'

type Packet={observer_alias?:PersonalObserverAlias,geometry_digest?:string,locale?:Config['locale'],table_mode?:'shared_device'|'multi_device',seat_index?:SeatIndex,reaction_seconds?:number,type:string,campaign_id:string,player_id:string,turn_id:string,state_version:number,seat_token?:string,
 player_count?:number,config?:Config&{startLevel?:number},offline?:boolean,invite_code?:string,hero?:HeroRequest,
 action?:string,text?:string,mode?:string,intent_mode?:'declaration'|'draft',target_player_id?:string,window_id?:string,proposal_id?:string,
 accept?:boolean,decision?:string,action_id?:string}
type Row={id:string,owner:string,state_version:number,player_count_target:number,state:string,invite:string}
type Seat={player_id:string,seat_index:number}
type Whisper={from:string,recipient_id:string,text:string,turn_id:string}
type DecisionReply={state_version:number,panels:ReturnType<typeof tablePanels>,panelActions:ReturnType<typeof deviceActions>}
type Update={privateInfo?:ReturnType<typeof privateInfo>&Partial<DecisionReply>&{sceneInstances?:ReturnType<typeof sceneInstanceView>},audience:'all'|'self'|'pair',result:'ok'|'stale'|'duplicate',seat_token?:string,whisper?:Whisper}
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
const token=()=>randomBytes(32).toString('base64url')
const digest=(t:string)=>createHash('sha256').update(t).digest('hex')
const authority=new Set(['TABLE_OBSERVER_ALIAS','PRIVATE_REVEAL','DECLINE_ALL','SEAT_JOIN','SEAT_READY','SEAT_RESUME','TABLE_START','FLOOR_REQUEST','FLOOR_PASS',
 'TABLE_ACTION','TABLE_SAY','TABLE_PROPOSE','STAKE_CONFIRM','REACTION_DECISION'])
export function isPartyPacket(m:Packet){return authority.has(m.type)||(m.type==='SESSION_CREATE'&&(m.player_count!==1||m.table_mode==='shared_device'))}

export function openPartyTable(db:Database.Database,worldOnly:(config:Config|undefined)=>Config,fail:(reason:string)=>never,catalogPins:CampaignCatalogPins=openCampaignCatalogPins(db)){
 db.exec(`
  CREATE TABLE IF NOT EXISTS party_rooms(campaign_id TEXT PRIMARY KEY REFERENCES campaigns(id),invite TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS campaign_seats(campaign_id TEXT NOT NULL REFERENCES party_rooms(campaign_id),
    player_id TEXT NOT NULL, seat_index INTEGER NOT NULL CHECK(seat_index BETWEEN 1 AND 4),
    credential TEXT NOT NULL, ready INTEGER NOT NULL DEFAULT 0, actor_id TEXT,
    PRIMARY KEY(campaign_id,player_id),UNIQUE(campaign_id,seat_index));
  CREATE TABLE IF NOT EXISTS table_receipts(campaign_id TEXT NOT NULL,player_id TEXT NOT NULL,turn_id TEXT NOT NULL,
    kind TEXT NOT NULL,version INTEGER NOT NULL, PRIMARY KEY(campaign_id,player_id,turn_id),
    FOREIGN KEY (campaign_id,player_id) REFERENCES campaign_seats(campaign_id,player_id));
  CREATE TABLE IF NOT EXISTS table_messages(seq INTEGER PRIMARY KEY, campaign_id TEXT NOT NULL, player_id TEXT NOT NULL,
    turn_id TEXT NOT NULL,mode TEXT NOT NULL,recipient_id TEXT,body TEXT NOT NULL,
    FOREIGN KEY (campaign_id,player_id) REFERENCES campaign_seats(campaign_id,player_id));
  CREATE TABLE IF NOT EXISTS reaction_windows(
    window_id TEXT PRIMARY KEY, campaign_id TEXT NOT NULL REFERENCES party_rooms(campaign_id),
    state_version INTEGER NOT NULL,trigger_type TEXT NOT NULL,eligible_seats TEXT NOT NULL,
    responses_json TEXT NOT NULL DEFAULT '{}',status TEXT NOT NULL,expires_at_ms INTEGER);
  CREATE TABLE IF NOT EXISTS private_whispers(
    id TEXT PRIMARY KEY,campaign_id TEXT NOT NULL REFERENCES party_rooms(campaign_id),
    recipient_id TEXT NOT NULL,state_version INTEGER NOT NULL,text TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,sender_id TEXT NOT NULL,turn_id TEXT NOT NULL,
    UNIQUE(campaign_id,sender_id,turn_id));
  CREATE INDEX IF NOT EXISTS whispers_participants ON private_whispers(campaign_id,recipient_id,sender_id);
  CREATE INDEX IF NOT EXISTS table_chat_order ON table_messages(campaign_id,seq);
 `)
 const find=db.prepare('SELECT c.*,r.invite FROM campaigns c JOIN party_rooms r ON c.id=r.campaign_id WHERE c.id=?')
 const seatRows=db.prepare('SELECT seat_index,player_id FROM campaign_seats WHERE campaign_id=? ORDER BY seat_index')
 const present=db.prepare('SELECT 1 FROM party_rooms WHERE campaign_id=?')
 const has=(id:string)=>Boolean(present.get(id))
 const room=(id:string)=>(find.get(id) as Row|undefined)??fail('missing')
 const seats=(id:string)=>seatRows.all(id) as Seat[]
 const receipts=db.prepare('SELECT kind FROM table_receipts WHERE campaign_id=? AND player_id=? AND turn_id=?')
 const duplicate=(m:Packet)=>Boolean(receipts.get(m.campaign_id,m.player_id,m.turn_id))
 function record(m:Packet,version:number){
  db.prepare('INSERT INTO table_receipts VALUES (?,?,?,?,?)').run(m.campaign_id,m.player_id,m.turn_id,m.type,version)
 }
 function validate(m:Packet){
  if(![m.campaign_id,m.player_id,m.turn_id].every(x=>typeof x==='string'&&uuid.test(x)))fail('invalid')
  if(m.locale!==undefined&&m.locale!=='ru-RU'&&m.locale!=='en-US')fail('invalid_locale')
  if(m.intent_mode!==undefined&&m.intent_mode!=='declaration'&&m.intent_mode!=='draft')fail('invalid')
 }
 function localizeScene(s:Scene,locale:Config['locale']){
  s.rostersByLocale??={[s.config.locale]:s.config.worldRoster!}
  const roster=s.rostersByLocale[locale]??buildWorldRoster({...s.config,locale},s.config.worldId??s.config.worldRoster!.ontology.worldId)
  s.rostersByLocale[locale]=roster
  s.config={...s.config,locale,worldRoster:roster}
  for(const actor of Object.values(s.actors))actor.config={...actor.config,locale,worldRoster:roster}
  if(s.combat){
   s.combat.locale=locale
   localizeSrdFoes(s.combat)
   // These are engine role labels, not personal names. Unrecognized authored names stay exact.
   const roles:[string,string,string][]=[['npc-guard','Дозорный','Gate guard'],['npc-guard','Охранник','Security guard'],
    ['npc-mage','Маг у ворот','Gate mage'],['npc-mage','Специалист охраны','Security specialist']]
   for(const [id,ru,en]of roles){const profile=s.combat.profiles[id];if(profile&&(profile.name===ru||profile.name===en))profile.name=locale==='ru-RU'?ru:en}
  }
 }
 function preferLocale(row:Row,s:Scene,player:string,requested?:Config['locale']){
  const locale=requested??s.locales?.[player]
  if(!locale||s.locales?.[player]===locale&&s.config.locale===locale)return
  localizeScene(s,locale);s.locales??={};s.locales[player]=locale
  // Culture is recipient preference, not a mechanical turn; do not invalidate pending stakes.
  if(!db.prepare('UPDATE campaigns SET state=? WHERE id=? AND state_version=?').run(JSON.stringify(s),row.id,row.state_version).changes)fail('stale')
 }
 function authorize(m:Packet){
  if(typeof m.seat_token!=='string'||!db.prepare('SELECT 1 FROM campaign_seats WHERE campaign_id=? AND player_id=? AND credential=?')
    .get(m.campaign_id,m.player_id,digest(m.seat_token)))fail('seat_denied')
 }
 function addSeat(m:Packet,index:number){
  const key=token()
  db.prepare('INSERT INTO campaign_seats(campaign_id,player_id,seat_index,credential) VALUES(?,?,?,?)')
    .run(m.campaign_id,m.player_id,index,digest(key))
  record(m,0)
  return key
 }
 function save(row:Row,state:Scene,expired=false,response?:{player:string,action:string},publicEmission=false,declaration?:{actorId:string,action?:string}){
  catalogPins.verify(row.id)
  const previous=JSON.parse(row.state) as Scene,prev=previous.combat?.window
  const transitions=captureTableRitualEvents(previous,state,declaration)
  if(transitions.length)state.s4RitualEvents=[...(state.s4RitualEvents??[]),...transitions]
  commitPublicNarration(state,row.state_version,publicEmission||state.gm!==previous.gm)
  if(state.combat)sealGrid(row.id,hydratePartyGrid(state.combat))
  const next=state.combat?.window
  // Turn-engine window IDs are local to a battle, not global SQLite identities.
  const key=(windowId:string,scene:Scene)=>row.id+'/'+(scene.campaign?'battle-'+scene.campaign.battles+'/':'')+windowId
  const prevKey=prev?key(prev.id,previous):undefined,nextKey=next?key(next.id,state):undefined
  if(prev){
   if(response)db.prepare("UPDATE reaction_windows SET responses_json=json_set(responses_json,?,?) WHERE window_id=?")
     .run('$.'+response.player,response.action,prevKey)
   if(prevKey!==nextKey)db.prepare("UPDATE reaction_windows SET status=?,state_version=? WHERE window_id=?")
     .run(expired?'expired':'resolved',row.state_version+1,prevKey)
  }
  if(next&&prevKey!==nextKey)db.prepare(`INSERT INTO reaction_windows
    (window_id,campaign_id,state_version,trigger_type,eligible_seats,status,expires_at_ms) VALUES(?,?,?,?,?,'open',?)`)
   .run(nextKey,row.id,row.state_version+1,next.trigger,JSON.stringify(next.eligible),state.deadline?.at??null)
  const changed=db.prepare('UPDATE campaigns SET state=?,state_version=state_version+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND state_version=?')
   .run(JSON.stringify(state),row.id,row.state_version)
  if(!changed.changes)fail('stale')
  liveObserver.table(row.id,state)
  row.state_version++
 }
 async function create(m:Packet){
  validate(m)
  const count=m.player_count,level=m.config?.startLevel??1,shared=m.table_mode==='shared_device'
  if((m.table_mode!==undefined&&!['multi_device','shared_device'].includes(m.table_mode))||
     (m.reaction_seconds!==undefined&&![0,15,30,60,120].includes(m.reaction_seconds)))fail('invalid')
  if(typeof count!=='number'||!Number.isInteger(count)||count<(shared?1:2)||count>4||!Number.isInteger(level)||level<1||level>8)fail('invalid')
  const creationIdentity=catalogPins.capture()
  const config=worldOnly(m.config&&m.locale?{...m.config,locale:m.locale}:m.config)
  if(m.config?.strictDnd2024===undefined)config.strictDnd2024=true
  if(!config.worldPrompt)fail('invalid_world')
  config.worldId=randomUUID()
  config.worldRoster=buildWorldRoster(config,config.worldId)
  validateWorldRoster(config.worldRoster)
  config.seed=await prepareTableWorld(config,m.offline===true)
  const scene=makeScene(config,level,m.offline===true)
  bindSrdSnapshot(scene)
  scene.locales={[m.player_id]:config.locale}
  scene.reactionSeconds=m.reaction_seconds??0
  if(shared)prepareDevice(scene,count)
  const invite=randomBytes(16).toString('base64url')
  const run=db.transaction(()=>{
   if(db.prepare('SELECT 1 FROM campaigns WHERE id=?').get(m.campaign_id))fail('exists')
   db.prepare('INSERT INTO campaigns(id,owner,player_count_target,state_version,state) VALUES(?,?,?,0,?)')
    .run(m.campaign_id,m.player_id,count,JSON.stringify(scene))
   catalogPins.pinNew(m.campaign_id,creationIdentity)
   liveObserver.table(m.campaign_id,scene)
   db.prepare('INSERT INTO party_rooms VALUES(?,?)').run(m.campaign_id,invite)
   const key=addSeat(m,1)
   if(shared)for(let i=2;i<=count;i++)addSeat({...m,player_id:randomUUID(),turn_id:randomUUID()},i)
   return key
  })
  const {seed:_seed,...publicConfig}=config
  return {type:'DRAFT_UPDATED',campaign_id:m.campaign_id,player_id:m.player_id,turn_id:m.turn_id,phase:'session_zero',
   state_version:0,locale:config.locale,content_locale:config.locale,config:publicConfig,...(shared?{}:{invite_code:invite}),seat_token:run.immediate(),player_count:count}
 }
 function readScene(row:Row):Scene{
  catalogPins.verify(row.id)
  const saved=JSON.parse(row.state) as Scene
  bindSrdSnapshot(saved)
  for(const actor of Object.values(saved.actors))ensureHeroPurse(actor.hero)
  verifyGrid(row.id,saved.combat?.tacticalScene)
  liveObserver.table(row.id,saved)
  return saved
 }
 const observer=openCatalogObserver(db,id=>catalogPins.verify(id))
 const liveObserver=openLiveCatalogObserver(db,observer,catalogPins)
 function project(id:string,player:string){
  const row=room(id),members=seats(id)
  if(!members.some(p=>p.player_id===player))fail('seat_denied')
  const source=readScene(row)
  if(source.shared&&row.owner!==player)fail('seat_denied')
  const contentLocale=source.config.locale,locale=source.locales?.[player]??contentLocale
  localizeScene(source,locale)
  const scene=liveObserver.playerTable(row.id,source,source.shared?null:player)
  localizeTableDecisions(scene)
  const a=scene.actors[player],roster=scene.config.worldRoster!
  const list=(items:{canonicalId:string,diegeticName:string,playerDescription?:string}[])=>items.map(x=>({id:x.canonicalId.split(':')[1],name:x.diegeticName,description:x.playerDescription}))
  const rawCombat=scene.combat?partyCombatView(scene.combat,scene.actors,scene.shared&&scene.floor?scene.floor:player):undefined
  const combat=rawCombat&&scene.config.strictDnd2024?projectPartyPlayerCombat(rawCombat,scene.shared?null:player,locale):rawCombat
  const panels=tablePanels(scene,scene.shared?null:player)
  const hiddenDecision=!!(scene.shared&&panels.decision)
  const win=hiddenDecision?undefined:combat?.window
  const shared=scene.shared?publicDevice(scene,members.map(x=>x.player_id),row.state_version):undefined
  const privateTypes=new Set(['grapple_defense','weapon_mastery'])
  const privateFocus=!!(scene.shared&&(panels.market||panels.rituals?.active.length||panels.decision||shared?.actions.some(a=>privatePanelCommand(a.id))))
  const publicActions=shared?.actions.filter(a=>!privatePanelCommand(a.id))
  const handoff=shared?.reactions.find(w=>privateTypes.has(w.trigger))?.seat
  const privateSeat=handoff??members.find(x=>x.player_id===scene.floor)?.seat_index
  const safeCombat=scene.shared&&combat?{...combat,self:undefined,actions:combat.actions.filter(a=>!privatePanelCommand(a.id)&&!hiddenDecision),
   ...(hiddenDecision&&combat.window?{window:{...combat.window,options:[]}}:{})}:combat
  const publicMessages=db.prepare('SELECT player_id AS "from",mode,body AS text,turn_id FROM table_messages WHERE campaign_id=? AND recipient_id IS NULL ORDER BY seq DESC LIMIT 60')
  const privateMessages=db.prepare(`SELECT sender_id AS "from",recipient_id,text,turn_id FROM private_whispers WHERE campaign_id=? AND (sender_id=? OR recipient_id=?) ORDER BY rowid DESC LIMIT 60`)
  const objects=scene.campaign?sceneObjectNames(observer,id,scene.campaign.current,scene.shared?null:player,locale):[]
  return {type:'ROOM_SYNC',...(objects.length?{sceneObjects:objects,sceneInstances:sceneInstanceView(observer,id,scene.campaign!.current,scene.shared?null:player,locale)}:{}),campaign_id:id,player_id:player,host_id:row.owner,state_version:row.state_version,
   locale,content_locale:contentLocale,player_count:row.player_count_target,phase:scene.phase,strictDnd2024:scene.config.strictDnd2024===true,startLevel:scene.level,
   ...(row.owner===player&&!scene.shared?{invite_code:row.invite}:{}),last_public_roll:scene.lastPublicRoll,reaction_seconds:scene.reactionSeconds,
   world:{title:roster.ontology.worldName,prompt:scene.config.worldPrompt,setting:scene.config.setting,classes:list(roster.classes),species:list(roster.species),backgrounds:list(roster.backgrounds)},
   campaign:projectTableWorld(scene),bastion:projectTableBastion(scene,scene.shared?undefined:player),
   seats:members.map(seat=>{
    const hero=scene.actors[seat.player_id]
    const profile=scene.shared?.table.seats[seat.seat_index-1]
    const badges=scene.combat?.state.actors[seat.player_id]
    const activeHero=combat?.participants.find(p=>p.id===seat.player_id)
    const extra=profile?{player_name:profile.playerRealName,color:profile.color,ac:hero?.hero.ac,species_id:hero?.config.speciesId,
     background_id:hero?.config.backgroundId,reactionAvailable:badges?.reactionAvailable??true,
     secret_count:seatObservations(scene,seat.player_id).length}:{}
    return {...seat,...extra,ready:Boolean(hero),...(hero?{hero_name:hero.config.heroName,class_id:hero.config.classId,hp:hero.hero.hp,max_hp:hero.hero.maxHp,ac:activeHero?.ac??hero.hero.ac,
     ...(scene.shared?{temp_hp:hero.tempHP}:{})}:{})}
   }),
   self_actor:a&&!scene.shared?{name:a.config.heroName,classId:a.config.classId,speciesId:a.config.speciesId,backgroundId:a.config.backgroundId,
    hp:a.hero.hp,maxHp:a.hero.maxHp,level:a.hero.level,ac:combat?.participants.find(p=>p.id===player)?.ac??a.hero.ac,tempHP:a.tempHP,
    slots:a.pilot?.sheet.slots.standard,spell_slots:a.pilot?{standard:a.pilot.sheet.slots.standard,pact:a.pilot.sheet.slots.pact}:undefined,
    ...(!scene.shared?{campaignMagic:tableRitualView(scene,player)}:{}),
    resources:a.pilot?.sheet.resources,skills:a.hero.skillProficiencies,stats:a.hero.stats}:undefined,
   actions:combat?(win?[]:combat.actions):sceneActions(scene,player),turn_floor:scene.floor||null,requests:scene.requests,
   gm:scene.config.strictDnd2024?playerVisibleText(scene.gm,locale):scene.gm,
   log:[...scene.log,...combat?.log??[]].slice(-80).map(line=>scene.config.strictDnd2024?playerVisibleText(line,locale):line),combat:safeCombat,panels,
   observations:scene.shared?[]:seatObservations(scene,player),
   proposal:scene.proposal?.actor===player?scene.proposal:undefined,
   window:win?.options.length?{...win,expires_at_ms:scene.deadline?.at}:undefined,
   messages:publicMessages.all(id).reverse(),whispers:scene.shared?[]:privateMessages.all(id,player,player).reverse(),
   ...(shared?{...shared,actions:publicActions!,reactions:shared.reactions.filter(w=>!privateTypes.has(w.trigger)),
    ...(privateFocus&&privateSeat?{panel_seat:privateSeat}:{})}:{})}
 }
 function line(m:Packet){
  if(typeof m.text!=='string'||!m.text.trim()||m.text.length>500) return fail('invalid_text')
  return m.text.trim()
 }
 function deadline(id:string):Scene['deadline']{
  return readScene(room(id)).deadline
 }
 function elapse(row:Row,s:Scene,windowId:string,now:number){
  if(s.phase!=='combat'||!s.combat||s.deadline?.id!==windowId||s.deadline.at>now)return false
  if(!partyCombatExpire(s.combat,s.actors,windowId))return false
  const publicLog=s.log
  finishCombatStep(s)
  save(row,s,true,undefined,s.log!==publicLog)
  return true
 }
 const expire=db.transaction((id:string,windowId:string,now:number)=>{
  const row=room(id)
  return elapse(row,readScene(row),windowId,now)
 })
 function update(m:Packet,proposal?:TableIntentProposal):Update{
  const row=room(m.campaign_id),s=readScene(row),members=seats(row.id),ids=members.map(x=>x.player_id)
  const p=s.shared?ids[(m.seat_index??1)-1]:m.player_id
  // announce replaces this array even when capped history and text are identical.
  const publicLog=s.log
  if(m.type==='SEAT_JOIN'){
   if(s.shared)fail('invite_denied')
   if(m.invite_code!==row.invite||ids.includes(p))fail('invite_denied')
   if(s.phase!=='lobby'||members.length>=row.player_count_target)fail('full')
   const key=addSeat(m,ids.length+1);preferLocale(row,s,p,m.locale??s.config.locale)
   return {result:'ok',audience:'all',seat_token:key}
  }
  authorize(m)
  if(s.shared&&(m.player_id!==row.owner||(m.type!=='SEAT_RESUME'&&(!Number.isInteger(m.seat_index)||!p))))fail('seat_denied')
  preferLocale(row,s,m.player_id,m.locale)
  if(duplicate(m))return {result:'duplicate',audience:'self'}
  if(m.type==='SEAT_RESUME')return {result:'ok',audience:'self'}
  if(s.deadline&&elapse(row,s,s.deadline.id,Date.now()))return {result:'stale',audience:'all'}
  if(m.type==='PRIVATE_REVEAL'){
   if(!s.shared||!s.actors[p])return fail('seat_denied')
   if(m.state_version!==row.state_version)return {result:'stale',audience:'self'}
   localizeScene(s,m.locale??s.config.locale)
   const privateScene=liveObserver.playerTable(row.id,s,p)
   const info={...privateInfo(privateScene,p,m.seat_index!),...(s.campaign?{sceneInstances:sceneInstanceView(observer,row.id,s.campaign.current,p,s.config.locale)}:{})}
   if(m.mode!=='decision')return {result:'ok',audience:'self',privateInfo:info}
   const panelBody={...info,observations:[],state_version:row.state_version,panels:tablePanels(privateScene,p),
    panelActions:s.floor===p?deviceActions(privateScene,p).filter(a=>privatePanelCommand(a.id)):[]}
   return {result:'ok',audience:'self',privateInfo:panelBody}
  }
  if(m.type==='TABLE_OBSERVER_ALIAS'){
   if(!s.actors[p]||!s.campaign)return fail('missing')
   if(m.state_version!==row.state_version)return {result:'stale',audience:'self'}
   liveObserver.personalAlias(row.id,s.campaign.current,p,m.observer_alias)
   save(row,s)
   record(m,row.state_version)
   return {result:'ok',audience:'self'}
  }
  if(m.type==='TABLE_SAY'){
   if(s.shared)fail('invalid_mode')
   const text=line(m),mode=m.mode
   if(!mode||!['ic','ooc','whisper'].includes(mode))fail('invalid_mode')
   const recipient=mode==='whisper'?m.target_player_id:null
   if(mode==='whisper'&&(!recipient||!ids.includes(recipient)))fail('recipient')
   if(recipient)db.prepare('INSERT INTO private_whispers(id,campaign_id,recipient_id,state_version,text,sender_id,turn_id) VALUES(?,?,?,?,?,?,?)')
    .run(randomUUID(),row.id,recipient,row.state_version,text,p,m.turn_id)
   else db.prepare('INSERT INTO table_messages(campaign_id,player_id,turn_id,mode,recipient_id,body) VALUES(?,?,?,?,?,?)')
    .run(row.id,p,m.turn_id,mode,null,text)
   record(m,row.state_version)
   return recipient?{result:'ok',audience:'pair',whisper:{from:p,recipient_id:recipient,text,turn_id:m.turn_id}}:{result:'ok',audience:'all'}
  }
  // A clear standalone declaration resolves the currently offered action.
  // Necessary confirmations always pay for the stored plan, never a replacement
  // action supplied by the client alongside its confirmation.
  const button=s.shared&&m.type==='TABLE_ACTION'?deviceActions(s,p).find(a=>a.id===m.action):undefined
  const declared=m.type==='TABLE_PROPOSE'?proposal:button?{action:button.id,stake:[button.label,button.detail].filter(Boolean).join(' · ')}:undefined
  const direct=m.intent_mode!=='draft'&&declared&&directCombatDeclaration(s,p,declared)?declared.action:undefined
  // Only server-admitted, explicit choices of the active seat can bypass a draft.
  const selected=declared&&'action' in declared&&/^(?:ritual|mastery|market|influence):/.test(declared.action)&&s.phase==='explore'?declared.action:undefined
  const socialRuling=selected?.startsWith('influence:')?adjudicateInfluenceAction(s,p,selected):undefined
  const directChoice=selected&&m.intent_mode!=='draft'&&s.config.strictDnd2024===true
   &&!s.proposal&&!s.shared?.plans.length&&s.floor===p&&(sceneActions(s,p).some(a=>a.id===selected)||socialRuling)?selected:undefined
  const commitment=m.type==='STAKE_CONFIRM'&&m.accept===true
   ?s.shared?s.shared.plans.find(plan=>plan.seat===m.seat_index&&plan.id===m.proposal_id)?.action:s.proposal?.action
   :direct?direct
   :m.type==='TABLE_ACTION'&&!s.shared?m.action:undefined
  if(row.state_version!==m.state_version||!matchesTacticalTurn(s.combat?.tacticalScene,m.geometry_digest,commitment))return {result:'stale',audience:'self'}
  if(selected&&s.floor!==p)return fail('not_your_turn')
  if(directChoice)resolveExploration(s,ids,p,directChoice)
  else switch(m.type){
   case 'SEAT_READY':{
    if(s.phase!=='lobby'||!m.hero) return fail('not_lobby')
    try{s.actors[p]=createActor(s,m.hero);if(s.shared)seatProfile(s,p,m.seat_index!,m.hero)}catch{return fail('character_choice')}
    db.prepare('UPDATE campaign_seats SET ready=1,actor_id=? WHERE campaign_id=? AND player_id=?').run(p,row.id,p)
    break
   }
   case 'TABLE_START':
    if(p!==row.owner||s.phase!=='lobby'||ids.length!==row.player_count_target||!ids.every(id=>s.actors[id]))fail('not_ready')
    s.phase='explore';s.floor=ids[0]
    if(s.shared)for(const member of s.shared.table.seats)member.lastSpokeAtMs=Date.now()
    announce(s,tableWorldOpening(s))
    break
   case 'FLOOR_REQUEST':
    if(s.phase!=='explore'||s.floor===p||s.requests.includes(p))fail('unavailable')
    s.requests.push(p);break
   case 'FLOOR_PASS':
    if(s.phase!=='explore'||s.floor!==p||s.proposal)fail('not_your_turn')
    nextPlayer(s,ids,m.target_player_id);break
   case 'TABLE_PROPOSE':
    if(s.config.strictDnd2024===true&&s.phase==='combat'&&proposal){
     if(s.floor!==p||s.combat?.window)return fail('not_your_turn')
     if(s.proposal||s.shared?.plans.length)return fail('proposal')
     if('clarification' in proposal)announce(s,proposal.clarification)
     else if(direct)stepCombat(s,p,direct)
     else if(s.shared)queuePlan(s,p,m.seat_index!,line(m),proposal,fail)
     else s.proposal={actor:p,id:randomUUID(),text:line(m),...proposal}
     break
    }
    if(s.shared&&proposal){queuePlan(s,p,m.seat_index!,line(m),proposal,fail);break}
    if(s.phase!=='explore'||s.floor!==p||s.proposal||!proposal)return fail('not_your_turn')
    if('clarification' in proposal)announce(s,proposal.clarification)
    else s.proposal={actor:p,id:randomUUID(),text:line(m),...proposal}
    break
   case 'STAKE_CONFIRM':{
    if(s.shared){decidePlan(s,ids,m.seat_index!,m.proposal_id,m.accept,fail);break}
    const pending=s.proposal
    if(!pending||pending.id!==m.proposal_id||pending.actor!==p||s.floor!==p||typeof m.accept!=='boolean')return fail('proposal')
    s.proposal=undefined
    if(m.accept){
     if(s.phase==='combat'&&!s.combat?.window)stepCombat(s,p,pending.action)
     else if(s.phase==='explore')resolveExploration(s,ids,p,pending.action)
     else return fail('unavailable')
    }
    break
   }
   case 'TABLE_ACTION':
    if(direct){stepCombat(s,p,direct);break}
    if(s.shared&&m.action!=='pass'){
     const action=deviceActions(s,p).find(a=>a.id===m.action)
     if(!action)return fail(s.floor!==p?'not_your_turn':'unavailable')
     queuePlan(s,p,m.seat_index!,action.label,{action:action.id,stake:[action.label,action.detail].filter(Boolean).join(' · ')},fail)
     break
    }
    if(!m.action||s.proposal||s.floor!==p)return fail('not_your_turn')
    if(s.phase==='explore')resolveExploration(s,ids,p,m.action)
    else if(s.phase==='combat'&&!s.combat?.window)stepCombat(s,p,m.action)
    else fail('unavailable')
    break
   case 'DECLINE_ALL':{
    const w=s.combat?.window
    if(!s.shared||p!==row.owner||!w||w.id!==m.window_id)return fail('window_closed')
    for(const id of w.eligible)if(s.combat?.window?.id===w.id&&partyCombatView(s.combat,s.actors,id).actions.some(a=>a.id==='decline'))stepCombat(s,id,'decline')
    break
   }
   case 'REACTION_DECISION':{
    const w=s.combat?.window
    if(s.phase!=='combat'||!w||m.window_id!==w.id||!w.eligible.includes(p))return fail('window_closed')
    const action=m.decision==='decline'?'decline':m.decision==='use'?m.action_id:undefined
    if(!action||(m.decision==='use'&&action==='decline'))return fail('invalid_reaction')
    stepCombat(s,p,action);break
   }
   default:fail('invalid')
  }
  if(s.shared)s.shared.table.seats[m.seat_index!-1].lastSpokeAtMs=Date.now()
  save(row,s,false,m.type==='REACTION_DECISION'?{player:p,action:m.decision==='use'?m.action_id!:'decline'}:
    m.type==='DECLINE_ALL'?{player:'all',action:'decline'}:undefined,s.log!==publicLog||m.type==='SEAT_READY',{actorId:p,action:directChoice??commitment??m.action})
  record(m,row.state_version)
  return {result:'ok',audience:'all'}
 }
 const transact=db.transaction(update)
 async function handle(m:Packet){
  validate(m)
  let proposal:TableIntentProposal|undefined
  if(m.type==='TABLE_PROPOSE'){
   authorize(m)
   const row=room(m.campaign_id),s=readScene(row)
   localizeScene(s,m.locale??s.locales?.[m.player_id]??s.config.locale)
   if(!duplicate(m)&&row.state_version===m.state_version){
    const actor=s.shared?seats(row.id).find(x=>x.seat_index===m.seat_index)?.player_id:m.player_id
    if(!actor||s.proposal||(!s.shared&&s.floor!==actor))return fail('not_your_turn')
    if((s.shared||s.config.strictDnd2024===true)&&s.phase==='combat'&&s.floor===actor&&!s.combat?.window)proposal=combatProposal(s,actor,line(m))
    else if(s.phase==='explore')proposal=tableTradeProposal(s,actor,line(m))??tableRitualProposal(s,actor,line(m))??proposeInfluence(s,actor,line(m))??await proposeTableAction({text:line(m),scene:s.gm,locale:s.config.locale,offline:s.offline,
     actions:s.shared?deviceActions(s,actor):sceneActions(s,actor)})
    else return fail('not_your_turn')
   }
  }
  // Revalidate ownership, idempotency, state version and pending decision after any slow inference.
  return transact.immediate(m,proposal)
 }
 return {create,has,handle,project,deadline,expire:(id:string,windowId:string,now=Date.now())=>expire.immediate(id,windowId,now)}
}
