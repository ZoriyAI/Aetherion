import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame,type RNG} from '../src/game.ts';
import {startSession,type Session} from '../src/session.ts';
import {buildWorldRoster} from '../src/world-roster.ts';
import type {Config} from '../src/contract.ts';
import {PARTY_SPELLS,freeSpellHands,spellComponentsInHand,type PartyMagicSession} from '../src/party-spells.ts';
import {campaignRitualActions,campaignRitualAct,campaignRitualCanContinue} from '../src/campaign-rituals.ts';
import {shieldPayments} from '../src/solo-shield.ts';
import {classCombatActions} from '../src/class-actions.ts';
import {beginPartyCombat,partyCombatStep,partyCombatView} from '../src/party-combat.ts';
import {makeScene,type Scene} from '../src/table-scene.ts';
import {tableRitualProposal} from '../src/table-rituals.ts';
const low:RNG=lo=>lo;
const noRoll:RNG=()=>{throw new Error('Hand admission must not roll');};
function wizard():PartyMagicSession{
 const config:Config={heroName:'Hands',classId:'wizard',archetype:'CASTER',locale:'en-US',strictDnd2024:true,setting:'fantasy',speciesId:'elf',backgroundId:'sage',culturePath:'follow',tone:'heroic',worldPrompt:'A library',lines:'',veils:''};
 const g=startSession(createGame({...config,worldRoster:buildWorldRoster(config,'spell-hands')},low)) as PartyMagicSession;
 g.pilot!.sheet.equipment={armor:null,shield:false,weapon:'dagger',hands:1,offhand:'dagger',material:{kind:'arcane-focus',form:'quarterstaff',access:'carried',valueGp:5}};
 return g;
}
test('two wielded Light weapons block S; V remains possible and main weapon stow leaves the offhand independently occupied',()=>{
 const g=wizard();assert.equal(freeSpellHands(g),0);assert.equal(freeSpellHands(g,true),1);
 assert.equal(spellComponentsInHand(g,PARTY_SPELLS.shield,'wizard'),false);
 assert.equal(spellComponentsInHand(g,PARTY_SPELLS['healing-word'],'bard'),true);
 assert.equal(spellComponentsInHand(g,PARTY_SPELLS.shield,'wizard',true),true);
 assert.equal(g.pilot!.sheet.equipment!.offhand,'dagger');
 assert.equal(spellComponentsInHand(g,PARTY_SPELLS.shield,'wizard',true,1),false);
});
test('held focus shares M+S but not S-only; an additional reserved hand never manufactures room',()=>{
 const g=wizard();g.pilot!.sheet.equipment!.material!.access='held';
 assert.equal(spellComponentsInHand(g,PARTY_SPELLS.fireball,'wizard'),false);
 assert.equal(spellComponentsInHand(g,PARTY_SPELLS.fireball,'wizard',true),true);
 assert.equal(spellComponentsInHand(g,PARTY_SPELLS.shield,'wizard',true),false);
 assert.equal(spellComponentsInHand(g,PARTY_SPELLS.fireball,'wizard',true,1),false);
 g.pilot!.sheet.equipment!.offhand=null;
 assert.equal(spellComponentsInHand(g,PARTY_SPELLS.shield,'wizard',true),true);
});
test('shared staff focus counts once, while the staff or focus hand cannot perform S-only casting beside a shield',()=>{
 const g=wizard(),e=g.pilot!.sheet.equipment!;e.offhand=null;e.weapon='quarterstaff';e.material!.access='held';e.shield=true;
 assert.equal(freeSpellHands(g),0);assert.equal(spellComponentsInHand(g,PARTY_SPELLS.fireball,'wizard'),true);
 assert.equal(spellComponentsInHand(g,PARTY_SPELLS.shield,'wizard'),false);
 e.shield=false;assert.equal(freeSpellHands(g),1);assert.equal(spellComponentsInHand(g,PARTY_SPELLS.shield,'wizard'),true);
 assert.equal(spellComponentsInHand(g,PARTY_SPELLS.shield,'wizard',false,1),false);
 assert.equal(spellComponentsInHand(g,PARTY_SPELLS.fireball,'wizard',false,1),true);
});
test('component pouch requires a genuinely free hand even when a pouch is held',()=>{
 const g=wizard(),e=g.pilot!.sheet.equipment!;e.offhand=null;e.material={kind:'component-pouch',form:'pouch',access:'held',valueGp:25};
 assert.equal(spellComponentsInHand(g,PARTY_SPELLS.fireball,'wizard'),false);
 assert.equal(spellComponentsInHand(g,PARTY_SPELLS.fireball,'wizard',true),true);
 e.material.access='worn';assert.equal(spellComponentsInHand(g,PARTY_SPELLS.fireball,'wizard'),true);
 e.offhand='dagger';assert.equal(spellComponentsInHand(g,PARTY_SPELLS.fireball,'wizard'),false);
});
test('Identify pearl and ritual continuation honor offhand, actual shared staff identity and combat main-weapon stow',()=>{
 let g=wizard();g.campaignRituals!.wizardBook=['identify','detect-magic'];g.campaignRituals!.pearl={owned:true,valueGp:100};g.pilot!.gear.items=[{id:'ring',templateId:'ring',name:'Ring',rarity:'common',requiresAttunement:false}];
 assert.ok(!campaignRitualActions(g).some(a=>a.id==='ritual:cast:wizard:identify:ring'));
 assert.ok(campaignRitualActions(g,{weaponStowed:true}).some(a=>a.id==='ritual:cast:wizard:identify:ring'));
 g=campaignRitualAct(g,'ritual:cast:wizard:identify:ring',noRoll,{weaponStowed:true})!;
 assert.equal(campaignRitualCanContinue(g),false);assert.equal(campaignRitualCanContinue(g,{weaponStowed:true}),true);
 assert.equal(campaignRitualCanContinue(g,{weaponStowed:true,occupiedHands:1}),false);
 const before=g.minutes;g=campaignRitualAct(g,'ritual:complete',noRoll,{weaponStowed:true})!;
 assert.equal(g.minutes-before,11);assert.ok(g.campaignRituals!.identified!.ring);
 const staff=wizard();staff.campaignRituals!.wizardBook=['identify'];staff.campaignRituals!.pearl={owned:true,valueGp:100};staff.pilot!.gear.items=[{id:'ring',templateId:'ring',name:'Ring',rarity:'common',requiresAttunement:false}];staff.pilot!.sheet.equipment!.offhand=null;staff.pilot!.sheet.equipment!.material!.access='held';
 assert.ok(!campaignRitualActions(staff).some(a=>a.id==='ritual:cast:wizard:identify:ring'));
 staff.pilot!.sheet.equipment!.weapon='quarterstaff';assert.ok(campaignRitualActions(staff).some(a=>a.id==='ritual:cast:wizard:identify:ring'));
});
test('solo Shield and focus-draw options count the offhand without spending a slot; stowing it restores the free hand',()=>{
 const g=wizard();assert.deepEqual(shieldPayments(g,false),[]);
 const slots=structuredClone(g.pilot!.sheet.slots);g.pilot!.sheet.equipment!.offhand=null;
 assert.ok(shieldPayments(g,false).length);assert.deepEqual(g.pilot!.sheet.slots,slots);
 // This battle is only needed to query the existing class interaction menu.
 g.enemy={name:{ru:'Цель',en:'Target'},hp:100,maxHp:100,ac:15,bonus:0,damage:1,phase:1,round:1,zone:0,intent:'strike',stunned:0,mark:0,resistance:0,legendary:0,partialControl:0,difficulty:'low',saveDC:10,cr:0,arena:false,controlPenalty:0,totalDPR:1,legendaryDamage:0};g.phase='combat';
 g.pilot!.sheet.equipment!.offhand='dagger';assert.ok(!classCombatActions(g).some(a=>a.id==='class:equipment:draw-focus'));
 g.pilot!.sheet.equipment!.offhand=null;assert.ok(classCombatActions(g).some(a=>a.id==='class:equipment:draw-focus'));
});
test('actual party main-weapon stow restores S casting while preserving the separately wielded offhand',()=>{
 const g=wizard();g.pilot!.sheet.abilities.dex=30;g.partySpellLoadout={wizard:['fire-bolt','shield']};
 const actors:Record<string,Session>={w:g},c=beginPartyCombat(actors,low),before=structuredClone(g.pilot!.sheet.slots);
 assert.equal(partyCombatView(c,actors,'w').active,'w');assert.ok(!partyCombatView(c,actors,'w').actions.some(a=>a.id==='cast:fire-bolt:npc-guard'));
 partyCombatStep(c,actors,'w','stow-weapon',noRoll);
 assert.equal(actors.w.pilot!.sheet.equipment!.offhand,'dagger');assert.ok(partyCombatView(c,actors,'w').actions.some(a=>a.id==='cast:fire-bolt:npc-guard'));
 assert.deepEqual(actors.w.pilot!.sheet.slots,before);
});
test('exploration ritual offhand stow is explicit RU/EN, restores S and preserves the actual owned weapon quantity',()=>{
 let g=wizard();g.campaignRituals!.wizardBook=['detect-magic'];g.society!.market={held:{dagger:1},stock:{}};
 assert.ok(!campaignRitualActions(g).some(a=>a.id==='ritual:cast:wizard:detect-magic'));
 const s:Scene={...makeScene(g.config,1,true),actors:{w:g},phase:'explore',floor:'w'};
 for(const utterance of ['I stow my offhand weapon','Убираю второе оружие']){
  const proposal=tableRitualProposal(s,'w',utterance);assert.ok(proposal&&'action' in proposal);assert.equal(proposal.action,'ritual:stow-offhand');
 }
 const mixed=tableRitualProposal(s,'w','I stow my offhand weapon and cast Detect Magic as a ritual');assert.ok(mixed&&'clarification' in mixed);
 g=campaignRitualAct(g,'ritual:stow-offhand',noRoll)!;
 assert.equal(g.pilot!.sheet.equipment!.offhand,null);assert.equal(g.pilot!.sheet.equipment!.weapon,'dagger');assert.equal(g.society!.market!.held.dagger,1);
 assert.ok(campaignRitualActions(g).some(a=>a.id==='ritual:cast:wizard:detect-magic'));
});
