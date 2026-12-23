import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame,type RNG} from '../src/game.ts';
import {startSession} from '../src/session.ts';
import {buildCharacter,type ClassId} from '../src/classes.ts';
import {beginPartyCombat,partyCombatStep,partyCombatView} from '../src/party-combat.ts';
import {CHARACTER_WEAPONS,validateEquipment,type WeaponId,type CharacterEquipment} from '../src/character-equipment.ts';
import {masteryCapacity,masteryTrainingActions,actMasteryTraining,hasPartyMastery,consumePartyMasteryAttack,refreshPartyMasteries,partyMasterySlowPenalty,type MasterySession} from '../src/party-mastery.ts';
import {refreshPartyAuraSpeeds} from '../src/party-spell-effects.ts';
import {enterMarket,tradeAction} from '../src/society.ts';
import {campaignMarketCount,campaignMarketEquipmentActions,campaignMarketEquip} from '../src/campaign-market.ts';
const hit:RNG=(lo,hi)=>hi===20?15:lo;
const noRoll:RNG=()=>{throw new Error('No die should be rolled')};
function actor(classId:ClassId='fighter',level=5,weapon:WeaponId='greatsword'){
 const g=startSession(createGame({heroName:'Mastery QA',locale:'en-US',setting:'fantasy',archetype:'STRIKER',classId,strictDnd2024:true,tone:'heroic',worldPrompt:'A frontier town',lines:'',veils:''}));
 const equipment:CharacterEquipment={weapon,armor:null,shield:false,hands:CHARACTER_WEAPONS[weapon].grip==='two'?2:1};
 g.pilot!.sheet=buildCharacter({classId,level,equipment});g.pilot!.sheet.abilities.dex=30;g.hero.stats={...g.pilot!.sheet.abilities};g.hero.level=level;g.hero.hp=g.hero.maxHp=g.pilot!.sheet.maxHp;g.tempHP=0;return g;
}
function fixture(weapon:WeaponId,trained=true){
 const g=actor('fighter',5,weapon);if(trained)actMasteryTraining(g,'mastery:learn:fighter:'+weapon);
 const actors={hero:g},c=beginPartyCombat(actors,hit);assert.equal(partyCombatView(c,actors,'hero').active,'hero');
 for(const id of ['npc-guard','npc-mage']){c.state.actors[id].hp=c.state.actors[id].maxHp=500;c.profiles[id].spells={};}
 const grid=c.tacticalScene!;Object.assign(grid.tokens.hero,{x:0,y:0,z:0});Object.assign(grid.tokens['npc-guard'],{x:5,y:0,z:0});Object.assign(grid.tokens['npc-mage'],{x:5,y:5,z:0});c.positions.hero=0;c.positions['npc-guard']=5;c.positions['npc-mage']=5;
 return {g,actors,c};
}
const actions=(f:ReturnType<typeof fixture>)=>partyCombatView(f.c,f.actors,'hero').actions;
const act=(f:ReturnType<typeof fixture>,id:string,rng:RNG=hit)=>partyCombatStep(f.c,f.actors,'hero',id,rng);

test('weapon metadata covers all eight official properties and validates real occupied offhand hands',()=>{
 assert.deepEqual([...new Set(Object.values(CHARACTER_WEAPONS).map(w=>w.mastery))].sort(),['cleave','graze','nick','push','sap','slow','topple','vex']);
 assert.equal(CHARACTER_WEAPONS.greatclub.grip,'two');assert.equal(CHARACTER_WEAPONS.greatclub.sides,8);
 validateEquipment({weapon:'shortsword',offhand:'dagger',hands:1,shield:false,armor:null});
 for(const e of [{weapon:'greatsword',offhand:'dagger',hands:2},{weapon:'rapier',offhand:'dagger',hands:1},{weapon:'shortsword',offhand:'dagger',hands:1,shield:true}] as const)assert.throws(()=>validateEquipment({armor:null,shield:false,...e}),/Light|hands/);
 assert.throws(()=>validateEquipment({weapon:'shortsword',offhand:'dagger',hands:1,shield:false,armor:null,material:{kind:'arcane-focus',form:'orb',access:'held',valueGp:20}}),/available hand/);
})

test('explicit mastery choices obey source class level caps and never grant inventory or infer a legacy choice',()=>{
 for(const [id,level,capacity] of [['fighter',1,3],['fighter',4,4],['fighter',10,5],['fighter',16,6],['barbarian',1,2],['barbarian',4,3],['barbarian',10,4],['rogue',20,2],['wizard',20,0]] as const)assert.equal(masteryCapacity(id,level),capacity);
 const g=actor(),before=structuredClone({inventory:g.inventory,equipment:g.pilot!.sheet.equipment,gold:g.hero.gold});assert.equal(hasPartyMastery(g,'greatsword'),false);
 for(const id of ['greatsword','quarterstaff','dagger','longsword'])actMasteryTraining(g,'mastery:learn:fighter:'+id);
 assert.equal(hasPartyMastery(g,'greatsword'),true);assert.throws(()=>actMasteryTraining(g,'mastery:learn:fighter:greatclub'),/unavailable/);
 assert.deepEqual({inventory:g.inventory,equipment:g.pilot!.sheet.equipment,gold:g.hero.gold},before);
 assert.ok(!masteryTrainingActions(actor('barbarian')).some(a=>a.id.endsWith(':longbow')));
 assert.ok(!masteryTrainingActions(actor('rogue')).some(a=>a.id.endsWith(':greatsword')));
 assert.deepEqual(masteryTrainingActions(actor('wizard')),[]);
})

test('retraining requires a real recorded Long Rest and observes one Fighter replacement per rest',()=>{
 const g=actor();actMasteryTraining(g,'mastery:learn:fighter:greatsword');assert.ok(!masteryTrainingActions(g).some(a=>a.id.startsWith('mastery:replace:')));
 g.lastLongRestEndedAt=960;actMasteryTraining(g,'mastery:replace:fighter:greatsword:greatclub');assert.equal(hasPartyMastery(g,'greatclub'),true);assert.equal(hasPartyMastery(g,'greatsword'),false);
 assert.throws(()=>actMasteryTraining(g,'mastery:replace:fighter:greatclub:greatsword'),/unavailable/);
 const loaded=JSON.parse(JSON.stringify(g)) as MasterySession;assert.equal(hasPartyMastery(loaded,'greatclub'),true);loaded.lastLongRestEndedAt=2400;actMasteryTraining(loaded,'mastery:replace:fighter:greatclub:greatsword');assert.equal(hasPartyMastery(loaded,'greatsword'),true);
})

test('multiclass capacity shares its pure authority, preserves per-class sources and cannot select the same weapon twice',()=>{
 const g=actor();g.pilot!.sheet=buildCharacter({classId:'fighter',classes:[{classId:'fighter',level:4},{classId:'rogue',level:1}],equipment:g.pilot!.sheet.equipment});
 assert.equal(g.pilot!.sheet.mechanics.weaponMasteries,6);actMasteryTraining(g,'mastery:learn:fighter:shortsword');
 assert.ok(!masteryTrainingActions(g).some(a=>a.id==='mastery:learn:rogue:shortsword'));assert.throws(()=>actMasteryTraining(g,'mastery:learn:rogue:shortsword'),/unavailable/);
 actMasteryTraining(g,'mastery:learn:rogue:dagger');assert.equal(hasPartyMastery(g,'dagger'),true);
 assert.deepEqual((g as MasterySession).partyMasteryTraining!.byClass,{fighter:['shortsword'],rogue:['dagger']});
})

test('legacy unknown training retains ordinary miss behavior without an invented mastery decision',()=>{
 const f=fixture('greatsword',false);act(f,'attack:npc-guard',()=>1);assert.equal(f.c.window,undefined);assert.equal(f.c.state.actors['npc-guard'].hp,500);assert.equal((f.g as MasterySession).partyMasteryTraining,undefined);
})

test('Graze is optional, does not roll damage, uses only the attack ability modifier and typed defenses',()=>{
 for(const immune of [false,true]){const f=fixture('greatsword');if(immune)f.c.profiles['npc-guard'].immunities=['slashing'];const hp=f.c.state.actors['npc-guard'].hp;
  act(f,'attack:npc-guard',()=>1);assert.equal(f.c.state.actors['npc-guard'].hp,hp);assert.equal(f.c.window!.trigger,'weapon_mastery');assert.equal(partyCombatView(f.c,f.actors,'hero').window!.consumesReaction,false);
  act(f,'mastery:graze',noRoll);assert.equal(f.c.state.actors['npc-guard'].hp,hp-(immune?0:f.c.profiles.hero.weapon.flat));assert.equal(f.c.state.actors.hero.reactionAvailable,true);
 }
 const f=fixture('greatsword');act(f,'attack:npc-guard',()=>1);act(f,'decline',noRoll);assert.equal(f.c.state.actors['npc-guard'].hp,500);
})

test('Cleave chooses its second target explicitly, uses geometry, omits positive ability damage and is once per turn',()=>{
 const f=fixture('greataxe');act(f,'attack:npc-guard');assert.equal(f.c.window!.trigger,'weapon_mastery');assert.equal(f.c.state.actors['npc-mage'].hp,500);
 assert.ok(actions(f).some(a=>a.id==='mastery:cleave:npc-mage'));const attacks=f.c.state.ledger.attacksRemaining;
 act(f,'mastery:cleave:npc-mage');assert.equal(f.c.state.actors['npc-mage'].hp,499);assert.equal(f.c.state.ledger.attacksRemaining,attacks);assert.equal(f.c.window,undefined);
 act(f,'attack:npc-guard');assert.equal(f.c.window,undefined);
 const far=fixture('greataxe');Object.assign(far.c.tacticalScene!.tokens['npc-mage'],{x:10,y:5});far.c.positions['npc-mage']=10;act(far,'attack:npc-guard');assert.equal(far.c.window,undefined);
})

test('Nick requires the actual second wielded Light weapon and its explicit mastery; extra attack spends no Bonus or normal attack',()=>{
 const f=fixture('shortsword');actMasteryTraining(f.g,'mastery:learn:fighter:dagger');f.g.pilot!.sheet.equipment!.offhand='dagger';
 assert.ok(!actions(f).some(a=>a.id.startsWith('mastery:nick:')));act(f,'attack:npc-guard');assert.ok(actions(f).some(a=>a.id==='mastery:nick:npc-guard'));
 const hp=f.c.state.actors['npc-guard'].hp,remaining=f.c.state.ledger.attacksRemaining;act(f,'mastery:nick:npc-guard');assert.equal(f.c.state.actors['npc-guard'].hp,hp-1);assert.equal(f.c.state.ledger.bonusAction,null);assert.equal(f.c.state.ledger.attacksRemaining,remaining);assert.ok(!actions(f).some(a=>a.id.startsWith('mastery:nick:')));
 const unknown=fixture('shortsword');act(unknown,'attack:npc-guard');assert.ok(!actions(unknown).some(a=>a.id.startsWith('mastery:nick:')));
})

test('table Nick accepts actually purchased dagger or sickle in the second hand, with retained ownership and no free replacement',()=>{
 for(const second of ['dagger','sickle'] as const){const g=actor(),gold=g.hero.gold;g.node='market';enterMarket(g,()=>4);tradeAction(g,'market:open');
  tradeAction(g,'market:buy:shortsword');tradeAction(g,'market:buy:'+second);tradeAction(g,'market:equip:stow');tradeAction(g,'market:equip:shortsword');
  assert.ok(campaignMarketEquipmentActions(g).some(a=>a.id==='market:equip:offhand:'+second));campaignMarketEquip(g,`offhand:${second}`);
  assert.equal(g.hero.gold,gold-10-(second==='dagger'?2:1));assert.equal(campaignMarketCount(g,second),1);actMasteryTraining(g,'mastery:learn:fighter:'+second);
  const actors={hero:g},c=beginPartyCombat(actors,hit),f={g,actors,c};act(f,'attack:npc-guard');assert.ok(actions(f).some(a=>a.id==='mastery:nick:npc-guard'));
  act(f,'mastery:nick:npc-guard');assert.equal(c.state.ledger.bonusAction,null);assert.equal(campaignMarketCount(g,second),1);assert.equal(g.pilot!.sheet.equipment!.offhand,second);
 }
 const single=actor('fighter',5,'dagger');single.node='market';enterMarket(single,()=>4);tradeAction(single,'market:open');
 assert.ok(!campaignMarketEquipmentActions(single).some(a=>a.id==='market:equip:offhand:dagger'));assert.throws(()=>campaignMarketEquip(single,'offhand:dagger'),/distinct second/);
})

test('ordinary Light needs a prior real Light attack and a distinct held second weapon, without mastery training',()=>{
 const f=fixture('shortsword',false);f.g.pilot!.sheet.equipment!.offhand='dagger';
 let before=JSON.stringify(f);assert.throws(()=>act(f,'light-attack:npc-guard',noRoll),/unavailable/);assert.equal(JSON.stringify(f),before);
 act(f,'attack:npc-guard',()=>1);assert.ok(actions(f).some(a=>a.id==='light-attack:npc-guard'));assert.ok(!actions(f).some(a=>a.id.startsWith('mastery:nick:')));
 const hp=f.c.state.actors['npc-guard'].hp,remaining=f.c.state.ledger.attacksRemaining;act(f,'light-attack:npc-guard');
 assert.equal(f.c.state.actors['npc-guard'].hp,hp-1);assert.equal(f.c.state.ledger.bonusAction,'light-weapon');assert.equal(f.c.state.ledger.attacksRemaining,remaining);assert.equal(f.c.state.actors.hero.reactionAvailable,true);
 before=JSON.stringify(f);assert.throws(()=>act(f,'light-attack:npc-guard',noRoll),/unavailable/);assert.equal(JSON.stringify(f),before);
 const missing=fixture('shortsword',false);act(missing,'attack:npc-guard');assert.ok(!actions(missing).some(a=>a.id.startsWith('light-attack:')));
 const heavy=fixture('greatsword',false);act(heavy,'attack:npc-guard');assert.ok(!actions(heavy).some(a=>a.id.startsWith('light-attack:')));
})

test('ordinary Light and Nick share one extra attack per turn whichever path the player chooses',()=>{
 for(const first of ['light-attack:npc-guard','mastery:nick:npc-guard']){const f=fixture('shortsword',false);f.g.pilot!.sheet.equipment!.offhand='dagger';actMasteryTraining(f.g,'mastery:learn:fighter:dagger');act(f,'attack:npc-guard');
  assert.ok(actions(f).some(a=>a.id==='light-attack:npc-guard'));assert.ok(actions(f).some(a=>a.id==='mastery:nick:npc-guard'));act(f,first);
  assert.equal(f.c.state.ledger.bonusAction,first.startsWith('light-')?'light-weapon':null);assert.ok(!actions(f).some(a=>a.id.startsWith('light-attack:')||a.id.startsWith('mastery:nick:')));
  const loaded=JSON.parse(JSON.stringify(f));assert.ok(!partyCombatView(loaded.c,loaded.actors,'hero').actions.some(a=>a.id.startsWith('light-attack:')||a.id.startsWith('mastery:nick:')));
 }
})

test('ordinary Light keeps negative damage modifiers, removes positive ones and doubles only dice on critical hit',()=>{
 for(const [second,strength,critical,expected] of [['dagger',16,false,4],['dagger',16,true,8],['sickle',8,false,3]] as const){const f=fixture('shortsword',false);f.g.pilot!.sheet.equipment!.offhand=second;f.g.pilot!.sheet.abilities.str=strength;act(f,'attack:npc-guard');const hp=f.c.state.actors['npc-guard'].hp;
  act(f,'light-attack:npc-guard',(lo,hi)=>hi===20?critical?20:15:hi);assert.equal(f.c.state.actors['npc-guard'].hp,hp-expected);
 }
})

test('spent Bonus Action blocks ordinary Light while leaving Nick legal, and a stowed primary enables neither',()=>{
 const f=fixture('shortsword',false);f.g.pilot!.sheet.equipment!.offhand='dagger';actMasteryTraining(f.g,'mastery:learn:fighter:dagger');act(f,'attack:npc-guard');f.c.state.ledger.bonusAction='bardic-inspiration';
 assert.ok(!actions(f).some(a=>a.id.startsWith('light-attack:')));assert.ok(actions(f).some(a=>a.id.startsWith('mastery:nick:')));
 f.c.weaponsStowed=['hero'];assert.ok(!actions(f).some(a=>a.id.startsWith('light-attack:')||a.id.startsWith('mastery:nick:')));
})

test('new mastery and Light labels use localized class and weapon names, including the existing world lexicon',()=>{
 const g=actor();g.config.locale='ru-RU';for(const action of masteryTrainingActions(g))assert.doesNotMatch(action.label+' '+action.detail,/greatsword|greatclub|dagger|sickle|fighter|rogue|longbow|quarterstaff|Weapon Mastery/);
 assert.match(masteryTrainingActions(g).find(a=>a.id==='mastery:learn:fighter:greatsword')!.label,/Двуручный меч/);assert.match(masteryTrainingActions(g)[0].detail!,/Воин/);
 actMasteryTraining(g,'mastery:learn:fighter:greatsword');g.lastLongRestEndedAt=1000;assert.match(masteryTrainingActions(g).find(a=>a.id==='mastery:replace:fighter:greatsword:greatclub')!.label,/Двуручный меч/);
 const f=fixture('shortsword',false);f.g.config.locale='ru-RU';f.g.pilot!.sheet.equipment!.offhand='dagger';actMasteryTraining(f.g,'mastery:learn:fighter:dagger');act(f,'attack:npc-guard');assert.match(actions(f).find(a=>a.id==='light-attack:npc-guard')!.label,/Кинжал/);assert.match(actions(f).find(a=>a.id==='mastery:nick:npc-guard')!.label,/Кинжал/);
})

test('Push chooses five or ten feet, respects Large cap and never provokes an Opportunity Attack or spends movement',()=>{
 const f=fixture('greatclub');Object.assign(f.c.tacticalScene!.tokens['npc-mage'],{x:30,y:5});f.c.positions['npc-mage']=30;act(f,'attack:npc-guard');assert.equal(f.c.positions['npc-guard'],5);assert.ok(actions(f).some(a=>a.id==='mastery:push:5'));assert.ok(actions(f).some(a=>a.id==='mastery:push:10'));
 const spent=f.c.state.ledger.movementSpent;act(f,'mastery:push:10',noRoll);assert.equal(f.c.positions['npc-guard'],15);assert.equal(f.c.tacticalScene!.tokens['npc-guard'].x,15);assert.equal(f.c.state.ledger.movementSpent,spent);assert.equal(f.c.window,undefined);assert.equal(f.c.state.actors['npc-guard'].reactionAvailable,true);
 const huge=fixture('greatclub');huge.c.controlSizes={...huge.c.controlSizes,'npc-guard':'Huge'};act(huge,'attack:npc-guard');assert.equal(huge.c.window,undefined);
})

test('Sap needs a hit but not damage and affects only the next real attack before the source next turn',()=>{
 const f=fixture('longsword');f.c.profiles['npc-guard'].immunities=['slashing'];act(f,'attack:npc-guard');assert.equal(f.c.state.actors['npc-guard'].hp,500);assert.equal(f.c.mastery!.sap.length,1);
 let rolls=0;const rng:RNG=(lo,hi)=>{if(hi===20)rolls++;return hi===20?15:lo;};act(f,'end-turn',rng);if(f.c.window?.trigger==='opportunity_attack')act(f,'decline',rng);assert.equal(f.c.lastRoll!.actorId,'npc-guard');assert.equal(rolls,3);assert.equal(f.c.mastery!.sap.length,0);
})

test('Slow is optional, requires actual damage, caps identical penalties and composes with Ray of Frost',()=>{
 const f=fixture('longbow');act(f,'attack:npc-guard');assert.equal(f.c.state.actors['npc-guard'].speed,30);act(f,'mastery:slow',noRoll);assert.equal(f.c.state.actors['npc-guard'].speed,20);
 act(f,'attack:npc-guard');act(f,'mastery:slow',noRoll);assert.equal(partyMasterySlowPenalty(f.c,'npc-guard'),10);assert.equal(f.c.state.actors['npc-guard'].speed,20);
 f.c.slow['npc-guard']='hero';refreshPartyAuraSpeeds(f.c);assert.equal(f.c.state.actors['npc-guard'].speed,10);
 f.c.state.turn=f.c.mastery!.slow[0].expiresAtTurn;refreshPartyMasteries(f.c);refreshPartyAuraSpeeds(f.c);assert.equal(f.c.state.actors['npc-guard'].speed,20);
 const immune=fixture('longbow');immune.c.profiles['npc-guard'].immunities=['piercing'];act(immune,'attack:npc-guard');assert.equal(immune.c.window,undefined);assert.equal(immune.c.state.actors['npc-guard'].speed,30);
})

test('Topple waits for explicit choice, rolls real CON only then, applies Prone on failure and preserves a pending save through JSON',()=>{
 const f=fixture('quarterstaff');let conDice=0;act(f,'attack:npc-guard');assert.equal(f.c.state.actors['npc-guard'].conditions.includes('Prone'),false);assert.equal(f.c.lastRoll!.kind,'attack');
 const restored=JSON.parse(JSON.stringify(f.c));Object.assign(f.c,restored);act(f,'mastery:topple',(lo,hi)=>{assert.equal(hi,20);conDice++;return lo;});assert.equal(conDice,1);assert.equal(f.c.lastRoll!.ability,'con');assert.equal(f.c.lastRoll!.success,false);assert.equal(f.c.state.actors['npc-guard'].conditions.includes('Prone'),true);
 const declined=fixture('quarterstaff');act(declined,'attack:npc-guard');act(declined,'decline',noRoll);assert.equal(declined.c.state.actors['npc-guard'].conditions.includes('Prone'),false);
})

test('Vex requires damage, benefits only its owner against that target, and consumption precedes the actual next d20',()=>{
 const f=fixture('rapier');act(f,'attack:npc-guard');assert.equal(f.c.mastery!.vex.length,1);assert.deepEqual(consumePartyMasteryAttack(f.c,'npc-mage','npc-guard'),{advantage:false,disadvantage:false});assert.equal(f.c.mastery!.vex.length,1);
 let rolls=0;act(f,'attack:npc-guard',(lo,hi)=>{if(hi===20)rolls++;return hi===20?15:lo;});assert.equal(rolls,2);
 const immune=fixture('rapier');immune.c.profiles['npc-guard'].immunities=['piercing'];act(immune,'attack:npc-guard');assert.equal(immune.c.mastery!.vex.length,0);
})

test('Sap/Slow expire at source next start; Vex remains through that source turn and expires at its end',()=>{
 const sap=fixture('longsword');act(sap,'attack:npc-guard');sap.c.state.turn=sap.c.mastery!.sap[0].expiresAtTurn;refreshPartyMasteries(sap.c);assert.equal(sap.c.mastery!.sap.length,0);
 const vex=fixture('rapier');act(vex,'attack:npc-guard');vex.c.state.turn=vex.c.mastery!.vex[0].expiresAtTurn;refreshPartyMasteries(vex.c);assert.equal(vex.c.mastery!.vex.length,1);refreshPartyMasteries(vex.c,'hero');assert.equal(vex.c.mastery!.vex.length,0);
})
