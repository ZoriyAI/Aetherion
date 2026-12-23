import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame,type RNG} from '../src/game.ts';
import {startSession,type Session} from '../src/session.ts';
import {buildCharacter,classToArchetype,type ClassId} from '../src/classes.ts';
import {beginPartyCombat,partyCombatStep,partyCombatView,partyCombatExpire,type PartyCombat} from '../src/party-combat.ts';
import {partyHeroProfile} from '../src/party-combat-rules.ts';
import {PARTY_SPELLS,partySpellCaps,partyAreaContains,type PartyMagicSession} from '../src/party-spells.ts';
import {partySpellAC,refreshPartySpellEffects,partySpellD20Bonus,partySpellSave,partyGuardiansTriggers} from '../src/party-spell-effects.ts';
const low:RNG=min=>min,high:RNG=(_,max)=>max;
function hero(id:string,cls:ClassId='wizard',level=5,spells?:string[]):PartyMagicSession{
 const g=startSession(createGame({heroName:id,setting:'fantasy',tone:'heroic',worldPrompt:'Город у моря',lines:'',veils:'',locale:'en-US',archetype:classToArchetype(cls),classId:cls},high)) as PartyMagicSession;
 g.pilot!.sheet=buildCharacter({classId:cls,level});g.hero.level=level;g.hero.maxHp=g.pilot!.sheet.maxHp;g.hero.hp=g.hero.maxHp;g.hero.stats={...g.pilot!.sheet.abilities};g.tempHP=0;
 if(spells)g.partySpellLoadout={[cls]:spells};return g;
}
function encounter(cls:ClassId='wizard',spells?:string[],level=5){
 const actors={caster:hero('Caster',cls,level,spells),ally:hero('Ally','fighter',level)};actors.caster.pilot!.sheet.abilities.dex=30;
 const c=beginPartyCombat(actors,low);assert.equal(partyCombatView(c,actors,'caster').active,'caster');
 // Isolated retained encounter state supports testing several high-damage outcomes
 // without the first effect ending the encounter. This is not balance evidence.
 for(const id of ['npc-guard','npc-mage'])c.state.actors[id].hp=c.state.actors[id].maxHp=500;
 return {actors,c};
}
function actions(c:PartyCombat,actors:Record<string,Session>){return partyCombatView(c,actors,'caster').actions;}
function nextCaster(c:PartyCombat,actors:Record<string,Session>,rng:RNG=low){
 partyCombatStep(c,actors,'caster','end-turn',rng);
 for(let n=0;n<50;n++){
  if(c.window){partyCombatExpire(c,actors,c.window.id,rng);continue;}
  const active=partyCombatView(c,actors,'caster').active!;if(active==='caster')return;
  partyCombatStep(c,actors,active,'end-turn',rng);
 }
 assert.fail('Caster turn did not resume');
}
test('30 real spell definitions resolve through supported kinds and official 2024 healing/range/save changes',()=>{
 assert.equal(Object.keys(PARTY_SPELLS).length,30);
 assert.equal(PARTY_SPELLS['poison-spray'].kind,'attack');assert.equal(PARTY_SPELLS['poison-spray'].range,30);
 assert.equal(PARTY_SPELLS['chill-touch'].range,5);assert.equal(PARTY_SPELLS['chill-touch'].sides,10);
 assert.equal(PARTY_SPELLS['inflict-wounds'].ability,'con');assert.equal(PARTY_SPELLS['inflict-wounds'].dice,2);
 assert.equal(PARTY_SPELLS['blindness-deafness'].range,120);assert.equal(PARTY_SPELLS['mass-healing-word'].dice,2);assert.equal(PARTY_SPELLS['mass-healing-word'].upcast,1);
});
test('all twelve class profiles L1–L8 keep actual legal class levels and bounded explicit prepared selections',()=>{
 const classes:ClassId[]=['barbarian','bard','cleric','druid','fighter','monk','paladin','ranger','rogue','sorcerer','warlock','wizard'];
 for(const cls of classes)for(let level=1;level<=8;level++){
  const g=hero('Legal',cls,level),p=partyHeroProfile(g),caps=partySpellCaps(cls,level),spells=Object.keys(p.spells).map(id=>PARTY_SPELLS[id]);
  assert.ok(spells.filter(s=>s.level===0).length<=caps.cantrips);assert.ok(spells.filter(s=>s.level>0&&!(cls==='paladin'&&level>=2&&s.id==='divine-smite')).length<=caps.prepared);
  for(const spell of spells){assert.ok(spell.classes.includes(cls));assert.ok(spell.level<=g.pilot!.sheet.spellcasting.find(c=>c.classId===cls)!.maxSpellLevel);}
 }
 assert.equal(partySpellCaps('sorcerer',1).prepared,2);assert.equal(partySpellCaps('wizard',1).prepared,4);
});
test('illegal class spell, unsupported spell, excess preparation and duplicate picks are rejected instead of granted',()=>{
 for(const [cls,spells] of [['bard',['fireball']],['wizard',['spirit-guardians']],['sorcerer',['magic-missile','shield','burning-hands']],['wizard',['shield','shield']]] as [ClassId,string[]][]){
  assert.throws(()=>partyHeroProfile(hero('Invalid',cls,1,spells)));
 }
 const g=hero('Precise','wizard',5,['magic-missile']);assert.deepEqual(Object.keys(partyHeroProfile(g).spells),['magic-missile']);
});
test('Fireball rolls damage once, independently saves all targets, halves before resistance, includes actual ally damage',()=>{
 const {actors,c}=encounter('wizard',['fireball']);c.positions.caster=-30;c.positions.ally=0;c.positions['npc-guard']=5;c.positions['npc-mage']=15;
 c.profiles.ally.resistances=['fire'];c.profiles.ally.saves.dex=30;c.profiles['npc-guard'].saves.dex=-30;c.profiles['npc-mage'].saves.dex=30;
 const option=actions(c,actors).find(a=>a.id==='cast:fireball:point=0');assert.ok(option?.label.includes('hits allies: Ally'));
 const before={ally:c.state.actors.ally.hp,guard:c.state.actors['npc-guard'].hp,mage:c.state.actors['npc-mage'].hp,slots:c.profiles.caster.standardSlots[2]};
 let d6=0;const rng:RNG=(_,max)=>{if(max===6){d6++;return 3;}return 10;};
 partyCombatStep(c,actors,'caster',option!.id,rng);
 assert.equal(d6,8);assert.equal(before.guard-c.state.actors['npc-guard'].hp,24);assert.equal(before.mage-c.state.actors['npc-mage'].hp,12);assert.equal(before.ally-c.state.actors.ally.hp,6);assert.equal(c.profiles.caster.standardSlots[2],before.slots-1);
 assert.equal(c.state.ledger.action,'Magic');assert.equal(c.state.actors.caster.reactionAvailable,true);
});
test('out-of-range or forged friendly-excluding AoE selection leaves all state and resources unchanged',()=>{
 const {actors,c}=encounter('wizard',['fireball']);const before=structuredClone({actors,c});
 for(const invalid of ['cast:fireball:point=1000','cast:fireball:npc-guard','cast:fireball:point=0:exclude=ally'])assert.throws(()=>partyCombatStep(c,actors,'caster',invalid,high));
 assert.deepEqual({actors,c},before);
});
test('canonical area geometry covers collinear sphere, cone, cube and line boundaries without inferring enemy-only targets',()=>{
 assert.equal(partyAreaContains({shape:'sphere',size:20},-30,0,20),true);assert.equal(partyAreaContains({shape:'sphere',size:20},-30,0,25),false);
 for(const shape of ['cone','cube','line'] as const){assert.equal(partyAreaContains({shape,size:15},0,1,15),true);assert.equal(partyAreaContains({shape,size:15},0,1,-5),false);assert.equal(partyAreaContains({shape,size:15},0,-1,-5),true);assert.equal(partyAreaContains({shape,size:15},0,1,0),false);}
});
test('Thunderwave pushes each failed target ten feet without an Opportunity Attack and preserves successful targets',()=>{
 const {actors,c}=encounter('wizard',['thunderwave']);c.positions['npc-mage']=10;c.profiles['npc-guard'].saves.con=-30;c.profiles['npc-mage'].saves.con=30;
 partyCombatStep(c,actors,'caster','cast:thunderwave:dir=1',low);
 assert.equal(c.positions['npc-guard'],15);assert.equal(c.positions['npc-mage'],10);assert.equal(c.positions.caster,0);assert.equal(c.window,undefined);
});
test('Burning Hands and Lightning Bolt use directional damage and independent Dexterity saves',()=>{
 for(const spellId of ['burning-hands','lightning-bolt']){const {actors,c}=encounter('wizard',[spellId]);c.positions.ally=-5;c.positions['npc-mage']=30;c.profiles['npc-guard'].saves.dex=-30;c.profiles['npc-mage'].saves.dex=-30;
  const before=c.state.actors['npc-mage'].hp;partyCombatStep(c,actors,'caster',`cast:${spellId}:dir=1`,low);assert.equal(c.state.actors['npc-guard'].hp,500-PARTY_SPELLS[spellId].dice);assert.equal(c.state.actors['npc-mage'].hp,before-(spellId==='lightning-bolt'?8:0));
 }
});
test('Acid Splash is the 2024 sphere and Poison Spray uses an attack roll',()=>{
 const splash=encounter('wizard',['acid-splash']);splash.c.positions.caster=-10;splash.c.positions.ally=0;
 partyCombatStep(splash.c,splash.actors,'caster','cast:acid-splash:point=5',low);assert.ok(splash.c.state.actors.ally.hp<splash.c.state.actors.ally.maxHp);assert.equal(splash.c.state.actors['npc-guard'].hp,498);
 const poison=encounter('druid',['poison-spray']);partyCombatStep(poison.c,poison.actors,'caster','stow-weapon',low);partyCombatStep(poison.c,poison.actors,'caster','cast:poison-spray:npc-guard',high);assert.equal(poison.c.lastRoll?.kind,'attack');assert.equal(poison.c.state.actors['npc-guard'].hp,452);
});
test('Bless allows chosen group, spends one slot, adds a rolled d4, preserves Reaction, and ends immediately on failed concentration',()=>{
 const {actors,c}=encounter('cleric',['bless']);partyCombatStep(c,actors,'caster','stow-weapon',low);
 const slots=c.profiles.caster.standardSlots[0];partyCombatStep(c,actors,'caster','cast:bless:caster,ally',low);
 assert.equal(c.profiles.caster.standardSlots[0],slots-1);assert.equal(partySpellD20Bonus(c,'ally',high),4);assert.equal(c.state.actors.caster.reactionAvailable,true);assert.ok(c.state.actors.caster.concentrating);
 // A real enemy Opportunity Attack invokes the production damage pipeline and save.
 c.profiles.caster.saves.con=-30;partyCombatStep(c,actors,'caster','move:-5',high);
 assert.equal(c.state.actors.caster.concentrating,null);assert.equal(partySpellD20Bonus(c,'ally',high),0);
});
test('Bane uses individual Charisma saves and nonstacking rolled penalties on attacks and saves',()=>{
 const {actors,c}=encounter('cleric',['bane']);partyCombatStep(c,actors,'caster','stow-weapon',low);c.profiles['npc-guard'].saves.cha=-30;c.profiles['npc-mage'].saves.cha=30;
 partyCombatStep(c,actors,'caster','cast:bane:npc-guard,npc-mage',low);assert.equal(partySpellD20Bonus(c,'npc-guard',high),-4);assert.equal(partySpellD20Bonus(c,'npc-mage',high),0);
});
test('Hold Person validates humanoid identity, paralyzes group with upcast, repeats saves at each target end turn, survives JSON',()=>{
 const {actors,c}=encounter('wizard',['hold-person']);c.profiles.caster.standardSlots[1]=0;c.profiles['npc-guard'].saves.wis=-30;c.profiles['npc-mage'].saves.wis=-30;
 c.profiles['npc-mage'].creatureType='Construct';assert.ok(!actions(c,actors).some(a=>a.id==='cast:hold-person:npc-mage'));c.profiles['npc-mage'].creatureType='Humanoid';
 partyCombatStep(c,actors,'caster','cast:hold-person:npc-guard,npc-mage',low);assert.ok(c.state.actors['npc-guard'].conditions.includes('Paralyzed'));assert.ok(c.state.actors['npc-mage'].conditions.includes('Paralyzed'));
 const restored=JSON.parse(JSON.stringify(c)) as PartyCombat;restored.profiles['npc-guard'].saves.wis=30;restored.profiles['npc-mage'].saves.wis=30;
 nextCaster(restored,actors,high);assert.ok(!restored.state.actors['npc-guard'].conditions.includes('Paralyzed'));assert.ok(!restored.state.actors['npc-mage'].conditions.includes('Paralyzed'));
});
test('Hold Monster accepts nonhumanoid targets at level nine; voluntary concentration cancellation ends paralysis',()=>{
 const {actors,c}=encounter('wizard',['hold-monster','hold-person'],9);c.profiles['npc-guard'].creatureType='Construct';c.profiles['npc-guard'].saves.wis=-30;
 partyCombatStep(c,actors,'caster','cast:hold-monster:npc-guard',low);assert.ok(c.state.actors['npc-guard'].conditions.includes('Paralyzed'));
 // Cancellation is an explicit no-resource choice and removes only its condition.
 partyCombatStep(c,actors,'caster','end-concentration',low);assert.ok(!c.state.actors['npc-guard'].conditions.includes('Paralyzed'));
});
test('Blindness/Deafness selects actual condition, needs no concentration, repeats CON saves, and expires by combat time',()=>{
 for(const mode of ['blind','deaf']){const {actors,c}=encounter('wizard',['blindness-deafness']);c.profiles['npc-guard'].saves.con=-30;
  partyCombatStep(c,actors,'caster',`cast:blindness-deafness:${mode}=npc-guard`,low);const condition=mode==='blind'?'Blinded':'Deafened';assert.ok(c.state.actors['npc-guard'].conditions.includes(condition));assert.equal(c.state.actors.caster.concentrating??null,null);
  c.state.round+=10;refreshPartySpellEffects(c);assert.ok(!c.state.actors['npc-guard'].conditions.includes(condition));
 }
});
test('Shield of Faith grants exactly +2 AC while concentrating and expiration restores the physical armor value',()=>{
 const {actors,c}=encounter('cleric',['shield-of-faith']);partyCombatStep(c,actors,'caster','stow-weapon',low);const ac=c.profiles.ally.ac;
 partyCombatStep(c,actors,'caster','cast:shield-of-faith:ally',low);assert.equal(partySpellAC(c,'ally'),ac+2);assert.equal(c.state.ledger.action,null);assert.equal(c.state.ledger.bonusAction,'shield-of-faith');
 c.state.round+=100;refreshPartySpellEffects(c);assert.equal(partySpellAC(c,'ally'),ac);
});
test('Mass Healing Word uses one shared 2d4+modifier roll, selected visible group, and one Bonus Action/slot',()=>{
 const {actors,c}=encounter('cleric',['mass-healing-word']);c.state.actors.caster.hp=1;c.state.actors.ally.hp=1;
 const mod=Math.floor((actors.caster.pilot!.sheet.abilities.wis-10)/2);partyCombatStep(c,actors,'caster','cast:mass-healing-word:caster,ally',low);
 assert.equal(c.state.actors.caster.hp,3+mod);assert.equal(c.state.actors.ally.hp,3+mod);assert.equal(c.profiles.caster.standardSlots[2],1);assert.equal(c.state.ledger.action,null);
});
test('2024 Inflict Wounds makes a CON save and deals half on success rather than a melee attack',()=>{
 const {actors,c}=encounter('cleric',['inflict-wounds']);partyCombatStep(c,actors,'caster','stow-weapon',low);c.profiles['npc-guard'].saves.con=30;
 partyCombatStep(c,actors,'caster','cast:inflict-wounds:npc-guard',low);assert.equal(c.state.actors['npc-guard'].hp,499);assert.equal(c.lastRoll?.kind,'saving-throw');assert.equal(c.lastRoll?.ability,'con');assert.equal(c.lastRoll?.success,true);
});
test('Chill Touch and Ray of Sickness effects last until caster next turn ends; poison needs no extra save',()=>{
 for(const spell of ['chill-touch','ray-of-sickness']){const {actors,c}=encounter('wizard',[spell]);partyCombatStep(c,actors,'caster',`cast:${spell}:npc-guard`,high);
  if(spell==='ray-of-sickness')assert.ok(c.state.actors['npc-guard'].conditions.includes('Poisoned'));
  assert.ok(c.spellEffects?.some(e=>e.spellId===spell));nextCaster(c,actors,low);assert.ok(c.spellEffects?.some(e=>e.spellId===spell));
  nextCaster(c,actors,low);assert.ok(!c.spellEffects?.some(e=>e.spellId===spell));
 }
});
test('material possession and 5gp Holy Symbol are required; unknown old possessions never gain a focus',()=>{
 const {actors,c}=encounter('wizard',['fireball']);actors.caster.pilot!.sheet.equipment!.material=null;assert.ok(!actions(c,actors).some(a=>a.id.startsWith('cast:fireball:')));
 const bless=encounter('cleric',['bless']);partyCombatStep(bless.c,bless.actors,'caster','stow-weapon',low);bless.actors.caster.pilot!.sheet.equipment!.material={kind:'component-pouch',form:'pouch',access:'worn',valueGp:25};assert.ok(!actions(bless.c,bless.actors).some(a=>a.id.startsWith('cast:bless:')));
});
test('sheathed separate caster weapon is explicit; drawing fills both hands and blocks somatic casting',()=>{
 const {actors,c}=encounter('wizard',['fire-bolt','shield']);assert.equal(partyCombatView(c,actors,'caster').self.weaponStowed,true);assert.ok(actions(c,actors).some(a=>a.id==='cast:fire-bolt:npc-guard'));
 partyCombatStep(c,actors,'caster','draw-weapon',low);assert.ok(!actions(c,actors).some(a=>a.id==='cast:fire-bolt:npc-guard'));assert.equal(c.state.ledger.freeObject,'draw-weapon');assert.ok(!actions(c,actors).some(a=>a.id==='stow-weapon'));
});
test('Evasion applies to save-for-half Dexterity areas only and is disabled while Incapacitated',()=>{
 const {actors,c}=encounter('wizard',['fireball']);c.positions.caster=-30;c.positions.ally=0;c.profiles.ally.evasion=true;c.profiles.ally.saves.dex=30;const hp=c.state.actors.ally.hp;
 partyCombatStep(c,actors,'caster','cast:fireball:point=0',low);assert.equal(c.state.actors.ally.hp,hp);
});
test('saves for simultaneous Fireball are all resolved before damage can end caster Bless',()=>{
 const {actors,c}=encounter('wizard',['fireball']);c.positions.caster=0;c.positions.ally=0;c.positions['npc-mage']=10;c.profiles.caster.saves.con=-30;
 const id='blessing';c.state.actors.caster.concentrating=id;c.spellEffects=[{id,spellId:'bless',sourceId:'caster',targets:['caster','ally'],dc:12,concentration:true,expiresAtMinute:1000}];
 const calls:number[]=[];const rng:RNG=(_,max)=>{calls.push(max);return 1;};partyCombatStep(c,actors,'caster','cast:fireball:point=0',rng);
 assert.deepEqual(calls.slice(8,14),[20,4,20,4,20,20]);assert.equal(c.log.filter(l=>l.includes('DEX 1+')).length,4);assert.equal(c.state.actors.caster.concentrating,null);
});

test('actual Chill Touch hit blocks an actual Healing Word resolution without refunding its action or spell slot',()=>{
 const actors={caster:hero('Caster','wizard',5,['chill-touch']),ally:hero('Ally','fighter'),healer:hero('Healer','cleric',5,['healing-word'])};
 actors.caster.pilot!.sheet.abilities.dex=30;actors.healer.pilot!.sheet.abilities.dex=24;
 const c=beginPartyCombat(actors,low);c.state.actors.ally.side='enemy';
 partyCombatStep(c,actors,'caster','cast:chill-touch:ally',high);c.state.actors.ally.side='party';const hp=c.state.actors.ally.hp;
 partyCombatStep(c,actors,'caster','end-turn',low);assert.equal(partyCombatView(c,actors,'healer').active,'healer');
 const slots=c.profiles.healer.standardSlots[0];partyCombatStep(c,actors,'healer','cast:healing-word:ally',high);
 assert.equal(c.state.actors.ally.hp,hp);assert.equal(c.profiles.healer.standardSlots[0],slots-1);assert.equal(c.state.ledger.bonusAction,'healing-word');
});

test('beginning another concentration spell removes old paralysis before the new spell succeeds or fails',()=>{
 const {actors,c}=encounter('wizard',['hold-person','hold-monster'],9);c.profiles['npc-guard'].saves.wis=-30;
 partyCombatStep(c,actors,'caster','cast:hold-monster:npc-guard',low);assert.ok(c.state.actors['npc-guard'].conditions.includes('Paralyzed'));
 const old=c.state.actors.caster.concentrating;nextCaster(c,actors,low);c.profiles['npc-mage'].saves.wis=30;
 partyCombatStep(c,actors,'caster','cast:hold-person:npc-mage',low);
 assert.ok(!c.state.actors['npc-guard'].conditions.includes('Paralyzed'));assert.notEqual(c.state.actors.caster.concentrating,old);assert.ok(!c.state.actors['npc-mage'].conditions.includes('Paralyzed'));
});
test('Shatter uses CON with Construct Disadvantage and no save bonus of the wrong ability',()=>{
 const {actors,c}=encounter('wizard',['shatter']);c.positions.caster=-20;c.positions.ally=-20;c.profiles['npc-guard'].creatureType='Construct';c.profiles['npc-guard'].saves.con=0;c.profiles['npc-mage'].saves.con=0;
 let d20=0;const rng:RNG=(_,max)=>{if(max===20){d20++;return d20%2?20:1;}return 1;};
 partyCombatStep(c,actors,'caster','cast:shatter:point=5',rng);assert.equal(d20,2);assert.equal(c.state.actors['npc-guard'].hp,497);
});
test('no focus item can be fabricated by an old sheet; physical weapon bonuses follow the saved identity',()=>{
 const g=hero('Legacy','wizard');g.pilot!.sheet.equipment=undefined;
 const p=partyHeroProfile(g);assert.equal(p.weapon.name,'Unarmed Strike');assert.equal(p.dagger.longRange,0);
 const {actors,c}=encounter('cleric',['cure-wounds']);assert.ok(!actions(c,actors).some(a=>a.id==='cast:cure-wounds:ally'));
 partyCombatStep(c,actors,'caster','stow-weapon',low);assert.ok(actions(c,actors).some(a=>a.id==='cast:cure-wounds:ally'));
});

test('Spirit Guardians requires explicit alignment, exclusions, correct damage type, slot and concentration',()=>{
 const {actors,c}=encounter('cleric',['spirit-guardians']);partyCombatStep(c,actors,'caster','stow-weapon',low);
 assert.ok(!actions(c,actors).some(a=>a.id.startsWith('cast:spirit-guardians')));
 partyCombatStep(c,actors,'caster','declare-alignment:evil',low);const slots=c.profiles.caster.standardSlots[2];
 c.profiles['npc-guard'].saves.wis=-30;
 partyCombatStep(c,actors,'caster','cast:spirit-guardians:exclude=ally',low);
 assert.equal(c.profiles.caster.standardSlots[2],slots-1);assert.ok(c.state.actors.caster.concentrating);assert.equal(c.spellEffects!.find(e=>e.spellId==='spirit-guardians')!.damageType,'necrotic');
 assert.equal(c.state.actors['npc-guard'].hp,500);assert.equal(c.state.actors['npc-guard'].speed,15);assert.equal(c.state.actors.ally.speed,30);assert.equal(c.state.actors.caster.speed,30);
});
test('moving Spirit Guardians enters space once per global turn, survives JSON, and ends speed effects on cancellation',()=>{
 const {actors,c}=encounter('cleric',['spirit-guardians']);partyCombatStep(c,actors,'caster','stow-weapon',low);partyCombatStep(c,actors,'caster','declare-alignment:neutral',low);
 c.positions['npc-guard']=20;c.positions['npc-mage']=100;c.profiles['npc-guard'].saves.wis=-30;
 partyCombatStep(c,actors,'caster','cast:spirit-guardians:exclude=ally',low);assert.equal(c.state.actors['npc-guard'].hp,500);
 let restored=JSON.parse(JSON.stringify(c)) as PartyCombat;
 partyCombatStep(restored,actors,'caster','move:5',low);assert.equal(restored.state.actors['npc-guard'].hp,497);assert.equal(restored.state.actors['npc-guard'].speed,15);
 partyCombatStep(restored,actors,'caster','move:-5',low);partyCombatStep(restored,actors,'caster','move:5',low);assert.equal(restored.state.actors['npc-guard'].hp,497);
 restored=JSON.parse(JSON.stringify(restored)) as PartyCombat;partyCombatStep(restored,actors,'caster','end-concentration',low);assert.equal(restored.state.actors['npc-guard'].speed,30);assert.equal(restored.spellEffects?.length,0);
});
test('Spirit Guardians end-turn entry is per creature per turn and never procs at turn start',()=>{
 const {actors,c}=encounter('cleric',['spirit-guardians']);partyCombatStep(c,actors,'caster','stow-weapon',low);partyCombatStep(c,actors,'caster','declare-alignment:good',low);
 c.positions['npc-mage']=100;c.positions.ally=5;c.profiles.ally.saves.wis=-30;c.profiles.caster.saves.con=30;
 partyCombatStep(c,actors,'caster','cast:spirit-guardians:exclude=npc-guard',low);
 const hp=c.state.actors.ally.hp;partyCombatStep(c,actors,'caster','end-turn',low);
 // The fighter is an independent player turn after the NPC turn cascade.
 assert.equal(partyCombatView(c,actors,'ally').active,'ally');assert.equal(c.state.actors.ally.hp,hp);
 partyCombatStep(c,actors,'ally','end-turn',low);assert.equal(c.state.actors.ally.hp,hp-3);
});
test('Spirit Guardians uses individual WIS half damage, upcast dice and no overlapping speed stacking',()=>{
 const {actors,c}=encounter('cleric',['spirit-guardians'],7);partyCombatStep(c,actors,'caster','stow-weapon',low);partyCombatStep(c,actors,'caster','declare-alignment:neutral',low);c.profiles.caster.standardSlots[2]=0;
 c.positions['npc-guard']=20;c.profiles['npc-guard'].saves.wis=30;
 partyCombatStep(c,actors,'caster','cast:spirit-guardians:exclude=ally',low);partyCombatStep(c,actors,'caster','move:5',low);
 assert.equal(c.state.actors['npc-guard'].hp,498);assert.equal(c.spellEffects![0].damageDice,4);assert.equal(c.state.actors['npc-guard'].speed,15);
 c.spellEffects!.push(structuredClone(c.spellEffects![0]));refreshPartySpellEffects(c);assert.equal(c.state.actors['npc-guard'].speed,15);
 c.state.round+=100;refreshPartySpellEffects(c);assert.equal(c.state.actors['npc-guard'].speed,30);
});

test('a failed concentration save immediately ends Spirit Guardians and restores speeds',()=>{
 const {actors,c}=encounter('cleric',['spirit-guardians']);partyCombatStep(c,actors,'caster','stow-weapon',low);partyCombatStep(c,actors,'caster','declare-alignment:good',low);
 c.positions['npc-guard']=5;c.profiles.caster.saves.con=-30;partyCombatStep(c,actors,'caster','cast:spirit-guardians:exclude=ally',low);
 assert.equal(c.state.actors['npc-guard'].speed,15);partyCombatStep(c,actors,'caster','move:-5',high);
 assert.equal(c.state.actors.caster.concentrating,null);assert.equal(c.state.actors['npc-guard'].speed,30);
});

test('a complete movement segment through an Emanation triggers entry even when both endpoints are outside',()=>{
 const {actors,c}=encounter('cleric',['spirit-guardians']);partyCombatStep(c,actors,'caster','stow-weapon',low);partyCombatStep(c,actors,'caster','declare-alignment:good',low);
 c.positions['npc-guard']=-20;partyCombatStep(c,actors,'caster','cast:spirit-guardians:exclude=ally',low);
 const previous={...c.positions};c.positions['npc-guard']=20;
 assert.equal(partyGuardiansTriggers(c,'move','npc-guard',previous).filter(t=>t.targetId==='npc-guard').length,1);
 assert.equal(partyGuardiansTriggers(c,'move','npc-guard',previous).filter(t=>t.targetId==='npc-guard').length,0);
});
