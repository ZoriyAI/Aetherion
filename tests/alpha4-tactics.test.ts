import test from 'node:test'
import assert from 'node:assert/strict'
import {createGame,act,legalActions,type RNG} from '../src/game.ts'
import {initPilot} from '../src/progression.ts'
import {buildCharacter,classToArchetype,type ClassId} from '../src/classes.ts'
import {buildWorldRoster} from '../src/world-roster.ts'
import type {Config} from '../src/contract.ts'
import {
 classCombatActions,queueClassCombatAction,resolveClassCombatPending,ensureClassCombat,
 classMainActionAvailable,classMovementLocked,consumeClassAttackAdvantage,classHexHitDamage,
 classHexAbilityCheckDisadvantage,classTargetDropped,classHasConcentration,loseClassConcentration,
 canUseMartialArts,
 type ClassGame,type ClassActionHost
} from '../src/class-actions.ts'
const low:RNG=min=>min,high:RNG=(_min,max)=>max
function game(classId:ClassId,level=3):ClassGame{
 const cfg:Config={locale:'en-US',setting:'fantasy',heroName:'Tester',archetype:classToArchetype(classId),classId,speciesId:'dwarf',backgroundId:'sage',tone:'heroic',worldPrompt:'A city',lines:'',veils:'',strictDnd2024:true}
 cfg.worldRoster=buildWorldRoster(cfg,'tactics-world')
 const g=initPilot(createGame(cfg,low)) as ClassGame
 g.pilot!.sheet=buildCharacter({classId,level,origin:{speciesId:'dwarf',backgroundId:'sage'}})
 g.hero.level=level;g.hero.stats={...g.pilot!.sheet.abilities};g.hero.maxHp=g.pilot!.sheet.maxHp;g.hero.hp=g.hero.maxHp
 g.enemy={name:{ru:'Цель',en:'Target'},hp:1000,maxHp:1000,ac:15,bonus:0,damage:1,phase:1,round:1,zone:1,intent:'strike',stunned:0,mark:0,resistance:0,legendary:0,partialControl:0,difficulty:'low',saveDC:10,cr:0,arena:false,controlPenalty:0,totalDPR:1,legendaryDamage:0}
 g.phase='combat';g.pilot!.combatSerial=1;ensureClassCombat(g)
 // Real server interaction: retain the starter weapon while freeing the hand
 // needed by the spell sequence under test; no slot or action is spent.
 return ['cleric','warlock','wizard','sorcerer'].includes(classId)?act(g,'class:equipment:stow-weapon',undefined,low) as ClassGame:g
}
function harness(){
 const packets:{amount:number,type?:string}[]=[]
 const selfPackets:{amount:number,type:string}[]=[]
 const host:ClassActionHost={
  damageEnemy:(g,amount,type)=>{const creature=g.combatTarget==='minion'?g.enemy!.minion!:g.enemy!;creature.hp-=amount;packets.push({amount,type});classTargetDropped(g,g.combatTarget);return amount},
  heal:(g,n)=>{g.hero.hp=Math.min(g.hero.maxHp,g.hero.hp+n)},
  endTurn:g=>{g.enemy!.round++;g.bonusUsed=false;g.movementUsed=false},
  battleWon:g=>g.enemy!.hp<=0&&(!g.enemy!.minion||g.enemy!.minion.hp<=0),
  victory:g=>{g.phase='epilogue'},narrate:()=>{},targetSaveBonus:()=>0
  ,damageSelf:(g,amount,_rng,type)=>{selfPackets.push({amount,type});g.hero.hp=Math.max(0,g.hero.hp-amount);if(g.hero.hp===0)g.phase='death'}
 }
 const act=(g:ClassGame,id:string,rng:RNG=low)=>queueClassCombatAction(g,id,rng,host)
 const resolve=(g:ClassGame,rng:RNG=low)=>{const p=g.pending!;g.pending=undefined;return resolveClassCombatPending(g,p,rng,host)}
 return {host,act,resolve,packets,selfPackets}
}
const ids=(g:ClassGame)=>classCombatActions(g).map(a=>a.id)
function minion(g:ClassGame){g.enemy!.minion={name:{ru:'Миньон',en:'Minion'},hp:1000,maxHp:1000,ac:15,bonus:0,damage:1,stunned:0,adjacentToMain:true}}

test('Divine Spark reaches a visible Near target, stops at Far and spends Channel Divinity without a slot',()=>{
 const h=harness(),g=game('cleric',2),slots=structuredClone(g.pilot!.sheet.slots),before=structuredClone(g)
 assert.ok(ids(g).includes('class:cleric:divine-spark:radiant'));assert.deepEqual(g,before)
 g.enemy!.zone=2;assert.ok(!ids(g).some(a=>a.includes('divine-spark')))
 g.enemy!.zone=1;g.hero.conditions=['Blinded'];assert.ok(!ids(g).some(a=>a.includes('divine-spark')))
 g.hero.conditions=[];h.act(g,'class:cleric:divine-spark:necrotic');h.resolve(g)
 assert.equal(g.pilot!.sheet.resources['cleric-channel-divinity'].remaining,1)
 assert.deepEqual(g.pilot!.sheet.slots,slots);assert.equal(h.packets[0].type,'necrotic')
})

test('Guiding Bolt hit grants the very next spell attack Advantage, consumed on its roll even on a miss',()=>{
 const h=harness(),g=game('cleric');h.act(g,'class:spell:cleric:guiding-bolt',high);h.resolve(g)
 assert.equal(g.classCombat!.guidingBolt?.expiresRound,2)
 h.act(g,'class:end-turn')
 h.act(g,'class:spell:cleric:guiding-bolt',low)
 assert.equal(g.pending!.advantage,1);assert.deepEqual(g.pending!.rawFaces,[1,1]);assert.equal(g.classCombat!.guidingBolt,undefined)
 h.resolve(g);assert.equal(g.classCombat!.guidingBolt,undefined,'a miss does not reapply the effect')
})

test('Guiding Bolt is target-bound, expires after next turn, and a saving throw does not consume it',()=>{
 const h=harness(),g=game('cleric');minion(g)
 h.act(g,'class:spell:cleric:guiding-bolt',high);h.resolve(g)
 h.act(g,'class:end-turn')
 g.combatTarget='minion';assert.equal(consumeClassAttackAdvantage(g),false)
 g.combatTarget='main';h.act(g,'class:spell:cleric:sacred-flame',low)
 assert.ok(g.classCombat!.guidingBolt,'the target saving throw is not an attack roll')
 h.resolve(g);h.act(g,'class:end-turn');assert.equal(consumeClassAttackAdvantage(g),false,'end of next turn expired the unused light')
})

test('Steady Aim is L3+, requires no prior movement and an unused Bonus Action, and menu reads do not mutate',()=>{
 const g=game('rogue'),h=harness(),before=structuredClone(g)
 assert.ok(ids(g).includes('class:rogue:steady-aim'));assert.deepEqual(g,before)
 assert.ok(!ids(game('rogue',2)).includes('class:rogue:steady-aim'))
 g.movementUsed=true;assert.ok(!ids(g).includes('class:rogue:steady-aim'))
 assert.throws(()=>h.act(g,'class:rogue:steady-aim'),/unavailable/)
 g.movementUsed=false;g.bonusUsed=true;assert.ok(!ids(g).includes('class:rogue:steady-aim'))
})

test('Steady Aim applies once to the next attack roll but movement stays locked through turn end',()=>{
 const g=game('rogue'),h=harness();h.act(g,'class:rogue:steady-aim')
 assert.equal(g.bonusUsed,true);assert.ok(classMainActionAvailable(g));assert.equal(classMovementLocked(g),true)
 assert.equal(consumeClassAttackAdvantage(g),true);assert.equal(consumeClassAttackAdvantage(g),false)
 assert.equal(classMovementLocked(g),true,'consuming the attack benefit never restores Speed')
 g.enemy!.round++;assert.equal(classMovementLocked(g),false);assert.equal(consumeClassAttackAdvantage(g),false)
})

test('Hex is an explicitly selected ability, real pact slot and Bonus Action, leaving the main action',()=>{
 const g=game('warlock',1),h=harness(),before=g.pilot!.sheet.slots.pact.remaining
 h.act(g,'class:warlock:hex:wis')
 assert.equal(g.pilot!.sheet.slots.pact.remaining,before-1);assert.equal(g.pilot!.sheet.slotUsedThisTurn,true)
 assert.equal(g.bonusUsed,true);assert.ok(classMainActionAvailable(g));assert.ok(classHasConcentration(g))
 assert.equal(classHexAbilityCheckDisadvantage(g,'main','wis'),true)
 assert.equal(classHexAbilityCheckDisadvantage(g,'main','dex'),false)
 assert.equal(g.classCombat!.hex!.expiresMinute,g.minutes+60)
 assert.ok(ids(g).includes('class:spell:warlock:eldritch-blast'),'slotless cantrip remains legal')
 assert.ok(!ids(g).some(a=>a.startsWith('class:warlock:hex:')))
})

test('Hex rejects unavailable slots, spent Bonus Action, an unselected spell, blindness and a dead target before mutation',()=>{
 const h=harness()
 for(const change of [
  (g:ClassGame)=>{g.pilot!.sheet.slots.pact.remaining=0},
  (g:ClassGame)=>{g.pilot!.sheet.slotUsedThisTurn=true},
  (g:ClassGame)=>{g.bonusUsed=true},
  (g:ClassGame)=>{g.classCombat!.loadout.warlock=['eldritch-blast']},
  (g:ClassGame)=>{g.hero.conditions=['Blinded']},
  (g:ClassGame)=>{g.enemy!.hp=0}
 ]){const g=game('warlock');change(g);const before=structuredClone(g);assert.throws(()=>h.act(g,'class:warlock:hex:str'),/unavailable/);assert.deepEqual(g,before)}
})

test('Hex Pact upcasting uses the official duration bands and never increases its damage die',()=>{
 const h=harness()
 for(const [level,minutes] of [[1,60],[3,240],[5,480],[7,480],[9,1440]]){
  const g=game('warlock',level);h.act(g,'class:warlock:hex:con')
  assert.equal(g.classCombat!.hex!.expiresMinute,g.minutes+minutes)
  assert.equal(classHexHitDamage(g,low,false),1);assert.equal(classHexHitDamage(g,high,true),12)
 }
})

test('Hex adds a separately typed Necrotic component on each Eldritch Blast hit and doubles only dice on criticals',()=>{
 const h=harness(),g=game('warlock',5),rolls:number[]=[]
 const rng:RNG=(_lo,hi)=>{rolls.push(hi);return hi===6?1:hi}
 h.act(g,'class:warlock:hex:str');h.act(g,'class:spell:warlock:eldritch-blast',rng)
 assert.deepEqual(rolls,[20]);assert.deepEqual(h.packets,[]);assert.equal(g.pending!.damage,0);assert.equal(g.pending!.secondAttack,undefined)
 h.resolve(g,rng)
 assert.deepEqual(h.packets,[{amount:20,type:'force'},{amount:2,type:'necrotic'}],'only the first beam resolves before committing the second attack')
 assert.equal(g.pending!.spellRayIndex,1);assert.equal(g.pending!.damage,0)
 h.resolve(g,rng)
 assert.deepEqual(h.packets,[{amount:20,type:'force'},{amount:2,type:'necrotic'},{amount:20,type:'force'},{amount:2,type:'necrotic'}])
 assert.deepEqual(rolls,[20,10,10,6,6,20,10,10,6,6]);assert.equal(g.pending,undefined)
 const miss=harness(),w=game('warlock');miss.act(w,'class:warlock:hex:cha');miss.act(w,'class:spell:warlock:eldritch-blast',low);miss.resolve(w)
 assert.deepEqual(miss.packets,[],'misses gain no Hex damage')
})

test('Hex does not attach to other targets or new encounter identities and expires or drops without a slot refund',()=>{
 const h=harness(),g=game('warlock');minion(g);h.act(g,'class:warlock:hex:int')
 g.combatTarget='minion';assert.equal(classHexHitDamage(g,high,false),0)
 g.combatTarget='main';g.pilot!.combatSerial++;assert.equal(classHexHitDamage(g,high,false),0)
 g.pilot!.combatSerial--;g.minutes=g.classCombat!.hex!.expiresMinute;assert.equal(classHasConcentration(g),false);assert.equal(classHexHitDamage(g,high,false),0)
 const w=game('warlock');h.act(w,'class:warlock:hex:int');const slots=w.pilot!.sheet.slots.pact.remaining
 h.act(w,'class:concentration:drop');assert.equal(classHasConcentration(w),false);assert.equal(w.pilot!.sheet.slots.pact.remaining,slots)
})

test('Hex transfer requires the marked target actually dropping to zero and a later turn, preserving ability/duration/slot',()=>{
 const h=harness(),g=game('warlock');minion(g);h.act(g,'class:warlock:hex:wis')
 const original=structuredClone(g.classCombat!.hex),slots=g.pilot!.sheet.slots.pact.remaining
 g.bonusUsed=false;g.combatTarget='minion';assert.ok(!ids(g).includes('class:warlock:hex-transfer'))
 g.enemy!.hp=0;classTargetDropped(g,'main');assert.ok(!ids(g).includes('class:warlock:hex-transfer'),'cannot transfer on the same turn even with a forged unused Bonus Action')
 g.enemy!.round++;assert.ok(ids(g).includes('class:warlock:hex-transfer'))
 h.act(g,'class:warlock:hex-transfer');assert.equal(g.classCombat!.hex!.target,'minion')
 assert.equal(g.classCombat!.hex!.ability,original!.ability);assert.equal(g.classCombat!.hex!.expiresMinute,original!.expiresMinute)
 assert.equal(g.classCombat!.hex!.droppedAt,undefined);assert.equal(g.pilot!.sheet.slots.pact.remaining,slots);assert.equal(g.bonusUsed,true)
})

test('Hex concentration is lost explicitly; replacing existing concentration clears the previous class marker',()=>{
 const h=harness(),g=game('warlock');g.classCombat!.huntersMark={target:'main',expiresMinute:g.minutes+60};g.role.concentration='shield-of-faith';g.buffs.summon=1
 h.act(g,'class:warlock:hex:dex');assert.equal(g.classCombat!.huntersMark,undefined);assert.equal(g.role.concentration,null);assert.equal(g.buffs.summon,0)
 loseClassConcentration(g);assert.equal(g.classCombat!.hex,undefined);assert.equal(classHexHitDamage(g,high,false),0)
})

test('Ice Knife bursts on a miss, including the main target, adjacent minion and engaged caster',()=>{
 const h=harness(),g=game('druid');minion(g);g.enemy!.zone=0
 assert.match(classCombatActions(g).find(a=>a.id==='class:spell:druid:ice-knife')!.detail!,/YOU are in the burst/)
 const hp=g.hero.hp,slots=g.pilot!.sheet.slots.standard[0]
 const rolls:number[]=[],rng:RNG=(lo,hi)=>{rolls.push(hi);return lo}
 h.act(g,'class:spell:druid:ice-knife',rng)
 assert.equal(g.pilot!.sheet.slots.standard[0],slots-1)
 assert.equal(g.classCombat!.pending!.iceBurst,undefined,'the burst waits for the attack outcome')
 assert.deepEqual(g.classCombat!.pending!.attackSequence!.iceTargets!.map(t=>t.target),['main','minion'])
 assert.equal(g.pending!.damage,0);assert.deepEqual(rolls,[20]);assert.deepEqual(h.packets,[]);assert.deepEqual(h.selfPackets,[])
 const restored=JSON.parse(JSON.stringify(g)) as ClassGame;h.resolve(restored,rng)
 assert.deepEqual(rolls,[20,6,6,20,20,20],'a missed knife rolls no piercing damage; shared Cold then three independent saves')
 assert.deepEqual(h.packets,[{amount:2,type:'cold'},{amount:2,type:'cold'}])
 assert.deepEqual(h.selfPackets,[{amount:2,type:'cold'}]);assert.equal(restored.hero.hp,hp-2)
})

test('Ice Knife critical doubles piercing only; higher slots add only burst Cold dice',()=>{
 const h=harness(),g=game('druid');minion(g);g.pilot!.sheet.slots.standard[0]=0
 const rolls:number[]=[];let d20=0;const rng:RNG=(_lo,hi)=>{rolls.push(hi);return hi===20?(d20++===0?20:1):hi}
 h.act(g,'class:spell:druid:ice-knife',rng)
 const attack=g.pending!;assert.deepEqual(rolls,[20]);assert.equal(attack.damage,0);assert.equal(attack.criticalDamage,0)
 assert.equal(g.classCombat!.pending!.iceBurst,undefined);assert.equal(g.classCombat!.pending!.slotLevel,2)
 h.resolve(g,rng)
 assert.equal(attack.damage,10);assert.equal(attack.criticalDamage,10)
 assert.deepEqual(rolls,[20,10,10,6,6,6,20,20],'piercing crit dice precede one shared upcast burst and independent saves')
 assert.deepEqual(h.packets,[{amount:20,type:'piercing'},{amount:18,type:'cold'},{amount:18,type:'cold'}])
 assert.deepEqual(h.selfPackets,[],'Near caster is outside the 5-foot burst')
})

test('Ice Knife saving throws are independent, successful save negates all burst damage, no invented half damage',()=>{
 const h=harness(),g=game('druid');minion(g);g.enemy!.zone=0
 let d20=0;const rng:RNG=(lo,hi)=>hi===20?([1,20,1,20][d20++]??20):lo
 h.act(g,'class:spell:druid:ice-knife',rng);assert.equal(d20,1);assert.deepEqual(h.packets,[])
 h.resolve(g,rng);assert.equal(d20,4,'the committed attack is not rerolled; main, minion and caster each save once')
 assert.deepEqual(h.packets,[{amount:2,type:'cold'}]);assert.equal(g.enemy!.hp,1000);assert.equal(g.enemy!.minion!.hp,998)
 assert.deepEqual(h.selfPackets,[])
})

test('Ice Knife excludes nonadjacent minions and refuses selected-minion geometry or missing self-damage adapter',()=>{
 const h=harness(),g=game('druid');minion(g);g.enemy!.minion!.adjacentToMain=false
 h.act(g,'class:spell:druid:ice-knife',low);h.resolve(g)
 assert.deepEqual(h.packets,[{amount:2,type:'cold'}]);assert.equal(g.enemy!.minion!.hp,1000)
 const w=game('druid');minion(w);w.combatTarget='minion'
 assert.ok(!ids(w).includes('class:spell:druid:ice-knife'))
 w.combatTarget='main';w.enemy!.zone=0;const before=structuredClone(w),{damageSelf,...withoutSelf}=h.host
 assert.throws(()=>queueClassCombatAction(w,'class:spell:druid:ice-knife',low,withoutSelf),/typed self-damage reducer/)
 assert.deepEqual(w,before)
})

test('Ice Knife self-damage may down its caster; do not turn simultaneous defeat into a victory or enemy turn',()=>{
 const h=harness(),g=game('druid');g.enemy!.zone=0;g.hero.hp=1
 h.act(g,'class:spell:druid:ice-knife',low);h.resolve(g)
 assert.equal(g.hero.hp,0);assert.equal(g.phase,'death');assert.equal(g.enemy!.round,1)
})

test('live game: Steady Aim blocks movement, feeds the weapon roll and opens real Sneak Attack damage',()=>{
 let g=game('rogue');g.enemy!.zone=0;g=act(g,'class:rogue:steady-aim',undefined,high) as ClassGame
 assert.ok(!legalActions(g).some(a=>['move','dash','disengage'].includes(a.id)))
 assert.throws(()=>act(g,'move',undefined,high),/unavailable|Unknown|Invalid/i)
 g=act(g,'attack',undefined,high) as ClassGame
 assert.equal(g.pending!.advantage,1);assert.equal(g.pending!.rawFaces!.length,2)
 assert.equal(classMovementLocked(g),true)
 const hp=g.enemy!.hp,dex=Math.floor((g.hero.stats.dex-10)/2),sneakDice=g.pilot!.sheet.mechanics.sneakAttackDice,rolls:number[]=[]
 assert.equal(g.pending!.damage,0);assert.equal(g.pending!.criticalDamage,0)
 g=act(g,'roll',undefined,(_lo,hi)=>{rolls.push(hi);return hi}) as ClassGame
 assert.equal(hp-g.enemy!.hp,12+dex+sneakDice*2*6,'shortsword and Sneak Attack critical double only dice; DEX is added once')
 assert.deepEqual(rolls,Array(2+sneakDice*2).fill(6),'damage waits for the already committed advantageous critical')
 assert.equal(classMovementLocked(g),true,'spending the Attack action does not end the turn or release Speed lock')
 g=act(g,'class:end-turn',undefined,low) as ClassGame
 assert.equal(classMovementLocked(g),false,'the real enemy turn advances and releases Speed lock')
 let moved=game('rogue');moved=act(moved,'move',undefined,low) as ClassGame
 assert.ok(!legalActions(moved).some(a=>a.id==='class:rogue:steady-aim'))
})

test('live game: Hex transfers after a real marked minion defeat without another slot and breaks on failed concentration',()=>{
 let g=game('warlock');minion(g);g.enemy!.minion!.hp=1;g.combatTarget='minion'
 g=act(g,'class:warlock:hex:wis',undefined,low) as ClassGame
 const slots=g.pilot!.sheet.slots.pact.remaining
 g=act(g,'class:spell:warlock:eldritch-blast',undefined,high) as ClassGame
 g=act(g,'roll',undefined,low) as ClassGame
 assert.equal(g.enemy!.minion!.hp,0);assert.ok(g.classCombat!.hex!.droppedAt)
 assert.ok(!legalActions(g).some(a=>a.id==='class:warlock:hex-transfer'),'Hex cannot transfer on the turn its target dropped')
 g=act(g,'class:end-turn',undefined,low) as ClassGame
 assert.equal(g.combatTarget,'main');assert.ok(legalActions(g).some(a=>a.id==='class:warlock:hex-transfer'))
 g=act(g,'class:warlock:hex-transfer',undefined,low) as ClassGame
 assert.equal(g.classCombat!.hex!.target,'main');assert.equal(g.classCombat!.hex!.ability,'wis')
 assert.equal(g.pilot!.sheet.slots.pact.remaining,slots)
 g.enemy!.bonus=100
 const failConcentration:RNG=(lo,hi)=>hi===20?2:lo
 g=act(g,'guard',undefined,failConcentration) as ClassGame
 if(g.shieldWindow)g=act(g,'reaction:take-hit',undefined,failConcentration) as ClassGame
 assert.equal(g.classCombat!.hex,undefined);assert.equal(classHasConcentration(g),false)
})

test('live game: Ice Knife invokes typed Cold self-damage and preserves the actual death transition',()=>{
 let g=game('druid');g.enemy!.zone=0;g.hero.hp=1
 g=act(g,'class:spell:druid:ice-knife',undefined,low) as ClassGame
 g=act(g,'roll',undefined,low) as ClassGame
 assert.equal(g.hero.hp,0);assert.equal(g.phase,'death');assert.ok(g.hero.conditions.includes('Unconscious'))
})

test('Bard True Strike requires the real equipped dagger within 5 ft, and uses CHA for attack and damage without a slot',()=>{
 const h=harness(),g=game('bard',1),slots=structuredClone(g.pilot!.sheet.slots)
 assert.ok(!ids(g).includes('class:spell:bard:true-strike'))
 g.enemy!.zone=0;assert.ok(ids(g).includes('class:spell:bard:true-strike'))
 h.act(g,'class:spell:bard:true-strike',high)
 assert.equal(g.pending!.bonus,g.pilot!.sheet.spellcasting[0].attackBonus)
 const attack=g.pending!,cha=Math.floor((g.pilot!.sheet.abilities.cha-10)/2)
 assert.equal(attack.damage,0);assert.equal(attack.criticalDamage,0);assert.equal(attack.secondAttack,undefined)
 assert.deepEqual(g.classCombat!.pending!.attackSequence!.dice,{count:1,sides:4,modifier:cha})
 assert.deepEqual(g.pilot!.sheet.slots,slots)
 h.resolve(g,high);assert.equal(attack.damage,4+cha);assert.equal(attack.criticalDamage,4)
 assert.deepEqual(h.packets,[{amount:8+cha,type:'piercing'}]);assert.deepEqual(g.pilot!.sheet.slots,slots)
 const disarmed=game('bard');disarmed.enemy!.zone=0;disarmed.pilot!.sheet.equipment!.weapon=null
 assert.ok(!ids(disarmed).some(a=>a.includes('true-strike')))
})

test('True Strike damage-type choice and Radiant upgrade use separate typed components and double only their dice on criticals',()=>{
 const h=harness(),g=game('bard',5);g.enemy!.zone=0
 h.act(g,'class:spell:bard:true-strike',high);assert.deepEqual(h.packets,[]);assert.equal(g.pending!.damage,0);h.resolve(g,high)
 const cha=Math.floor((g.pilot!.sheet.abilities.cha-10)/2)
 assert.deepEqual(h.packets,[{amount:8+cha,type:'piercing'},{amount:12,type:'radiant'}])
 const radiant=harness(),w=game('bard',5);w.enemy!.zone=0
 radiant.act(w,'class:spell:bard:true-strike:radiant',high);radiant.resolve(w,high)
 assert.deepEqual(radiant.packets,[{amount:8+cha,type:'radiant'},{amount:12,type:'radiant'}])
 const miss=harness(),m=game('bard',5);m.enemy!.zone=0;miss.act(m,'class:spell:bard:true-strike',low);miss.resolve(m,()=>{throw Error('A True Strike miss must not roll damage')})
 assert.deepEqual(miss.packets,[])
})

test('Shatter is a real L3+ slot spell with committed 10ft sphere, collateral and independent CON-save halves',()=>{
 assert.ok(!ids(game('bard',2)).includes('class:spell:bard:shatter'))
 const h=harness(),g=game('bard',3);minion(g);g.enemy!.zone=0
 const action=classCombatActions(g).find(a=>a.id==='class:spell:bard:shatter')!
 assert.match(action.detail!,/Point: Target · 5 ft/);assert.match(action.detail!,/YOU are in the sphere/)
 let d20=0;const rng:RNG=(lo,hi)=>hi===20?([1,20,20][d20++]??20):lo
 const slots=g.pilot!.sheet.slots.standard[1];h.act(g,action.id,rng)
 assert.equal(g.pilot!.sheet.slots.standard[1],slots-1)
 assert.equal(g.classCombat!.pending!.shatterBurst!.pointFeet,5)
 const restored=JSON.parse(JSON.stringify(g)) as ClassGame;h.resolve(restored)
 assert.deepEqual(h.packets,[{amount:3,type:'thunder'},{amount:1,type:'thunder'}])
 assert.deepEqual(h.selfPackets,[{amount:1,type:'thunder'}])
})

test('Shatter adds upcast d8, gives explicit Constructs Disadvantage, and Near caster stays outside the sphere',()=>{
 const h=harness(),g=game('bard',5);g.pilot!.sheet.slots.standard[1]=0;g.classCombat!.shatterConstructTargets=['main']
 const d20:number[]=[];const rng:RNG=(lo,hi)=>hi===20?([20,1][d20.push(1)-1]??1):hi
 h.act(g,'class:spell:bard:shatter',rng)
 assert.equal(g.classCombat!.pending!.shatterBurst!.damage,32)
 assert.equal(g.pending!.face,1);assert.equal(d20.length,2)
 h.resolve(g);assert.deepEqual(h.packets,[{amount:32,type:'thunder'}]);assert.deepEqual(h.selfPackets,[])
})

test('Shatter refuses unproven minion geometry, unknown allied positions, wrong selection and missing typed self-damage handler',()=>{
 const h=harness(),g=game('bard');minion(g);g.enemy!.minion!.adjacentToMain=false
 assert.ok(!ids(g).includes('class:spell:bard:shatter'))
 g.enemy!.minion!.adjacentToMain=true;g.combatTarget='minion';assert.ok(!ids(g).includes('class:spell:bard:shatter'))
 g.combatTarget='main';g.npcs=[{...g.npcs[0],id:'friend',helped:true}] as ClassGame['npcs'];assert.ok(!ids(g).includes('class:spell:bard:shatter'))
 const w=game('bard');w.enemy!.zone=0;const before=structuredClone(w),{damageSelf,...without}=h.host
 assert.throws(()=>queueClassCombatAction(w,'class:spell:bard:shatter',low,without),/typed self-damage/);assert.deepEqual(w,before)
})

test('Martial Arts eligibility follows actual armor, shield and Monk-weapon identities, including unarmed and Light martial weapons',()=>{
 const g=game('monk',5);assert.equal(canUseMartialArts(g),true)
 for(const weapon of ['dagger','mace','sickle','spear','quarterstaff','shortsword',null] as const){g.pilot!.sheet.equipment={armor:null,shield:false,weapon,hands:1};assert.equal(canUseMartialArts(g),true,String(weapon))}
 for(const weapon of ['rapier','greatsword','longsword','longbow','shortbow'] as const){g.pilot!.sheet.equipment={armor:null,shield:false,weapon,hands:weapon==='greatsword'||weapon==='longbow'||weapon==='shortbow'?2:1};assert.equal(canUseMartialArts(g),false,weapon)}
 g.pilot!.sheet.equipment={armor:'leather',shield:false,weapon:'spear',hands:1};assert.equal(canUseMartialArts(g),false)
 g.pilot!.sheet.equipment={armor:null,shield:true,weapon:'dagger',hands:1};assert.equal(canUseMartialArts(g),false)
 assert.equal(canUseMartialArts(game('fighter')),false)
})

test('Armored/shielded/non-Monk-weapon Focus Flurry uses ordinary STR damage, never a free Martial Arts die or DEX',()=>{
 const h=harness()
 for(const equipment of [{armor:'leather' as const,shield:false,weapon:'spear' as const,hands:1 as const},{armor:null,shield:true,weapon:'spear' as const,hands:1 as const},{armor:null,shield:false,weapon:'rapier' as const,hands:1 as const}]){
  const g=game('monk',5);g.enemy!.zone=0;g.pilot!.sheet.equipment=equipment;g.pilot!.sheet.abilities.str=12;g.pilot!.sheet.abilities.dex=20
  assert.ok(!ids(g).includes('class:monk:unarmed'));assert.ok(ids(g).includes('class:monk:flurry-of-blows'))
  h.act(g,'class:monk:flurry-of-blows',high)
  assert.equal(g.pending!.bonus,g.pilot!.sheet.proficiencyBonus+1)
  assert.equal(g.pending!.damage,2);assert.equal(g.pending!.criticalDamage,0)
  assert.equal(g.pending!.secondAttack!.damage,2);assert.equal(g.pending!.secondAttack!.criticalDamage,0)
 }
})

test('Disabled Martial Arts preserves a selected Tavern Brawler d4 and one-time reroll of ones',()=>{
 const h=harness(),g=game('monk',5);g.enemy!.zone=0;g.pilot!.sheet.equipment!.armor='leather';g.pilot!.sheet.feats.push('tavern-brawler')
 let d4=0;const rng:RNG=(lo,hi)=>hi===4?([1,4,1,3,2,1,2][d4++]??2):hi
 h.act(g,'class:monk:flurry-of-blows',rng)
 const str=Math.floor((g.pilot!.sheet.abilities.str-10)/2)
 assert.equal(g.pending!.damage,4+str);assert.equal(g.pending!.criticalDamage,3)
 assert.equal(g.pending!.secondAttack!.damage,2+str);assert.equal(g.pending!.secondAttack!.criticalDamage,2)
})

test('live Bard: True Strike makes a real in-range CHA dagger attack; Shatter delivers real typed Thunder self-risk',()=>{
 let g=game('bard',5);g.enemy!.zone=0
 g=act(g,'class:spell:bard:true-strike:radiant',undefined,high) as ClassGame
 const before=g.enemy!.hp,cha=Math.floor((g.pilot!.sheet.abilities.cha-10)/2)
 assert.equal(g.pending!.damage,0);g=act(g,'roll',undefined,high) as ClassGame
 assert.equal(before-g.enemy!.hp,8+cha+12,'critical dagger and Radiant upgrade dice are rolled only on reveal, with CHA once')
 let w=game('bard');w.enemy!.zone=0;w.hero.hp=1
 w=act(w,'class:spell:bard:shatter',undefined,low) as ClassGame
 w=act(w,'roll',undefined,low) as ClassGame
 assert.equal(w.hero.hp,0);assert.equal(w.phase,'death')
})
