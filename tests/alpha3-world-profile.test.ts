import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import test from 'node:test'
import {openStore} from '../src/store.ts'
import type {Config} from '../src/contract.ts'

for(const strictDnd2024 of [true,false])test('prepared noir world owns the rules profile at character selection: '+strictDnd2024,async()=>{
 const store=openStore(':memory:')
 const campaign_id=randomUUID(),player_id=randomUUID()
 const world:Config={strictDnd2024,worldFirst:true,setting:'noir',locale:'ru-RU',tone:'dark',
  scope:'oneshot',worldPrompt:'Старый порт под дождём. Из гавани исчез смотритель маяка.',
  lines:'',veils:'',heroName:'',archetype:'SPECIALIST'}
 const packet=(type:string,config:Config)=>({type,campaign_id,player_id,turn_id:randomUUID(),
  player_count:1,state_version:0,action:'',text:'',offline:true,config})
 try{
  await store.draft(packet('SESSION_CREATE',world))
  const {config}=await store.draft(packet('PREPARE_WORLD',world))
  assert.equal(config.setting,'noir')
  assert.equal(config.strictDnd2024,strictDnd2024)
  const {view}=await store.handle(packet('FORGE',{...world,worldId:config.worldId,
   classId:'wizard',heroName:'Анна',backgroundId:'sage',speciesId:'human',culturePath:'follow',
   abilityMode:'standard',originBonuses:{int:2,con:1},setting:'fantasy',strictDnd2024:!strictDnd2024}))
  assert.equal(view.setting,'noir')
  assert.equal(view.strictDnd2024,strictDnd2024)
  if(strictDnd2024)assert.equal(view.hero.tempHP,0)
 }finally{store.close()}
})
