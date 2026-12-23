import test from 'node:test';
import assert from 'node:assert/strict';
import type {Config} from '../src/contract.ts';
import {makeScene,createActor,resolveExploration,sceneActions,type Scene} from '../src/table-scene.ts';
import {tableRitualProposal,tableRitualView} from '../src/table-rituals.ts';
import {buildWorldRoster} from '../src/world-roster.ts';
import {campaignRitualConcentration,clearCampaignRitualConcentration} from '../src/campaign-rituals.ts';
import {PARTY_SPELLS,RITUAL_SPELLS,selectedPartySpells,type PartyMagicSession} from '../src/party-spells.ts';
import {beginPartyCombat,partyCombatStep,partyCombatView} from '../src/party-combat.ts';
import {createArtifactState,type Artifact} from '../src/artifacts.ts';
import type {RNG} from '../src/game.ts';
import {tableWorldTravel} from '../src/table-world.ts';
import {campaignMarketCount} from '../src/campaign-market.ts';
const noRoll:RNG=()=>{throw new Error('A utility ritual must not roll');};
const low:RNG=lo=>lo;
const copy=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
function scene(locale:Config['locale']='en-US'){
 const config:Config={heroName:'',archetype:'CASTER',locale,setting:'fantasy',worldPrompt:'Witnesses at a library',tone:'heroic',lines:'',veils:'',strictDnd2024:true,worldId:'ritual-proof'};
 config.worldRoster=buildWorldRoster(config,'ritual-proof');
 const s=makeScene(config,1,true);
 s.actors.a=createActor(s,{heroName:'North',classId:'wizard',speciesId:'elf',backgroundId:'sage'});
 s.actors.b=createActor(s,{heroName:'South',classId:'cleric',speciesId:'human',backgroundId:'acolyte'});
 s.phase='explore';s.floor='a';return s;
}
function act(s:Scene,action:string){resolveExploration(s,Object.keys(s.actors),s.floor,action,noRoll);}
function declared(s:Scene,text:string){const proposal=tableRitualProposal(s,s.floor,text);assert.ok(proposal&&'action' in proposal,JSON.stringify(proposal));act(s,proposal.action);return proposal.action;}
function book(s:Scene,id:string){act(s,'ritual:book:'+id);if(id!=='comprehend-languages')act(s,'ritual:stow-focus');}
function cast(s:Scene,id:string,target=''){act(s,'ritual:cast:wizard:'+id+(target?':'+target:''));act(s,'ritual:complete');}

for(const locale of ['ru-RU','en-US'] as const)test(`table ${locale}: declared wizard book ritual survives JSON and advances every actor10.1min without a slot`,()=>{
 let s=scene(locale);const slots=Object.fromEntries(Object.entries(s.actors).map(([id,g])=>[id,copy(g.pilot!.sheet.slots)]));
 const loadout=copy(s.actors.a.classCombat!.loadout),minutes=s.actors.a.minutes;
 assert.ok(!sceneActions(s,'a').some(a=>a.id==='ritual:cast:wizard:detect-magic'));
 assert.equal(declared(s,locale==='ru-RU'?'Выбираю Обнаружение магии в начальную книгу':'I add Detect Magic to my starting spellbook'),'ritual:book:detect-magic');
 declared(s,locale==='ru-RU'?'Убираю фокус':'I stow my focus');
 declared(s,locale==='ru-RU'?'Сотворяю Обнаружение магии как ритуал':'I cast Detect Magic as a ritual');
 assert.ok(campaignRitualConcentration(s.actors.a));
 assert.deepEqual(sceneActions(s,'a').map(a=>a.id),['ritual:complete','ritual:cancel']);
 assert.throws(()=>act(s,'inspect'),/unavailable/);
 s=copy(s);declared(s,locale==='ru-RU'?'Продолжаю ритуал':'I continue the ritual');
 for(const [id,g] of Object.entries(s.actors)){assert.ok(Math.abs(g.minutes-minutes-10.1)<1e-9);assert.deepEqual(g.pilot!.sheet.slots,slots[id]);}
 assert.deepEqual(s.actors.a.classCombat!.loadout,loadout);assert.ok(campaignRitualConcentration(s.actors.a));
 assert.ok(Math.abs(s.campaign!.elapsedMinutes!-10.1)<1e-9);
 assert.throws(()=>act(s,'ritual:complete'),/unavailable/);
});

test('ordinary prepared ritual requires actual class selection, counts against preparation and never becomes an instant combat buff',()=>{
 const s=scene(),g=s.actors.b as PartyMagicSession;s.floor='b';g.pilot!.sheet.equipment!.weapon=null;
 assert.ok(!sceneActions(s,'b').some(a=>a.id==='ritual:cast:cleric:detect-magic'));
 g.partySpellLoadout={cleric:['detect-magic']};
 assert.deepEqual(selectedPartySpells(g.pilot!.sheet,'cleric',1,g.partySpellLoadout.cleric),[]);
 const slots=copy(g.pilot!.sheet.slots);act(s,'ritual:cast:cleric:detect-magic');act(s,'ritual:complete');
 assert.ok(campaignRitualConcentration(s.actors.b));assert.deepEqual(s.actors.b.pilot!.sheet.slots,slots);
 assert.equal(PARTY_SPELLS['detect-magic'],undefined);assert.equal(RITUAL_SPELLS['detect-magic'].ritual,true);
 assert.throws(()=>selectedPartySpells(g.pilot!.sheet,'cleric',1,['detect-magic','bless','bane','guiding-bolt','cure-wounds']),/exceeds/);
 assert.throws(()=>selectedPartySpells(g.pilot!.sheet,'cleric',1,['identify']),/Illegal/);
 assert.throws(()=>selectedPartySpells(g.pilot!.sheet,'cleric',1,['detect-magic','detect-magic']),/Duplicate/);
});

test('narrative mentions, negation, questions, conditional/multiple attempts and unnamed Identify target never commit',()=>{
 const s=scene(),snapshot=structuredClone(s);
 for(const utterance of ['I read about Detect Magic in a book','Я слышал про книгу Обнаружение магии','I cast Detect Magic as a ritual?','If I stow my focus I cast Detect Magic as a ritual','I stow my focus and attack','Я не выбираю Опознание в книгу','I add Detect Magic and Identify to my spellbook','I cast Identify as a ritual','I cast Fireball as a ritual']){
  const p=tableRitualProposal(s,'a',utterance);assert.ok(p&&'clarification' in p,utterance);assert.deepEqual(s,snapshot);
 }
 assert.equal(tableRitualProposal(s,'a','I inspect the gate'),undefined);
 book(s,'detect-magic');
 for(const utterance of ['I cast Detect Magic as a ritual on South','I cast Detect Magic as a ritual attack the guard'])assert.ok('clarification' in tableRitualProposal(s,'a',utterance)!);
 act(s,'ritual:cast:wizard:detect-magic');
 assert.equal(tableRitualProposal(s,'a','I finish attacking'),undefined);assert.equal(tableRitualProposal(s,'a','I stop talking'),undefined);
 assert.ok(s.actors.a.campaignRituals!.casting);
});

test('Identify takes11min and needs an actual100GP pearl; private item properties omit curse and sentience',()=>{
 const s=scene();book(s,'identify');
 const ring:Artifact={id:'ring',name:'Silver Ring',templateId:'ring',rarity:'uncommon',requiresAttunement:true,charges:2,maxCharges:3,curse:{bound:false,revealed:false},sentience:{purpose:'Guard',egoCharisma:14,alignment:'Lawful Good'}};
 s.actors.a.pilot!.gear=createArtifactState([ring]);
 assert.ok('clarification' in tableRitualProposal(s,'a','I cast Identify on Silver Ring as a ritual')!);
 s.actors.a.campaignRituals!.pearl={owned:true,valueGp:99};assert.ok(!sceneActions(s,'a').some(a=>a.id==='ritual:cast:wizard:identify:ring'));
 s.actors.a.campaignRituals!.pearl={owned:true,valueGp:100};const before=s.actors.a.minutes;
 assert.ok('clarification' in tableRitualProposal(s,'a','I cast Identify on Gold Ring as a ritual')!);
 declared(s,'I cast Identify on Silver Ring as a ritual');declared(s,'I finish the ritual');
 assert.equal(s.actors.a.minutes-before,11);assert.equal(s.actors.b.minutes-before,11);
 const result=tableRitualView(s,'a')!.identified!.ring;assert.equal(result.charges,2);assert.equal(result.requiresAttunement,true);
 assert.equal((result.properties as Artifact).curse,undefined);assert.equal((result.properties as Artifact).sentience,undefined);
 assert.deepEqual(s.actors.a.campaignRituals!.pearl,{owned:true,valueGp:100});
});

test('Detect Magic and Comprehend Languages yield bounded real observations without leaking them into public narration',()=>{
 const s=scene();book(s,'detect-magic');s.actors.a.campaignRituals!.observations=[
  {id:'private-rune',distanceFt:20,visible:true,blocked:false,magical:true,school:'Abjuration'},
  {id:'hidden',distanceFt:20,visible:false,blocked:false,magical:true},
  {id:'lead',distanceFt:5,visible:true,blocked:true,magical:true}];
 cast(s,'detect-magic');declared(s,'I examine magical auras');
 assert.deepEqual(tableRitualView(s,'a')!.findings,[{id:'private-rune',school:'Abjuration'}]);
 assert.ok(!JSON.stringify(s.log).includes('private-rune'));assert.ok(!(JSON.stringify(tableRitualView(s,'b'))??'').includes('private-rune'));
 act(s,'ritual:book:comprehend-languages');s.actors.a.pilot!.sheet.equipment!.material!.access='held';cast(s,'comprehend-languages');
 assert.ok(!campaignRitualConcentration(s.actors.a));
 s.actors.a.campaignRituals!.texts=[{id:'letter',literal:'Private literal translation',touching:true,secret:false,pages:2},{id:'cipher',literal:'Undeciphered',touching:true,secret:true,pages:1}];
 const before=s.actors.a.minutes;declared(s,'I read letter');
 assert.equal(s.actors.a.minutes-before,2);assert.equal(s.actors.b.minutes-before,2);assert.equal(tableRitualView(s,'a')!.readings!.letter,'Private literal translation');
 assert.ok(!JSON.stringify(s.log).includes('Private literal translation'));
 assert.ok(!sceneActions(s,'a').some(a=>a.id==='ritual:read:cipher'));
});

test('component loss, armor training, silence and concentration loss prevent ritual completion/effects',()=>{
 const s=scene();book(s,'detect-magic');
 s.actors.a.flags.push('silence');assert.ok('clarification' in tableRitualProposal(s,'a','I cast Detect Magic as a ritual')!);
 s.actors.a.flags=[];s.actors.a.pilot!.sheet.equipment!.armor='plate';assert.ok(!sceneActions(s,'a').some(a=>a.id.startsWith('ritual:cast:')));
 s.actors.a.pilot!.sheet.equipment!.armor=null;act(s,'ritual:cast:wizard:detect-magic');
 s.actors.a.pilot!.sheet.equipment!.material!.access='held';const snapshot=structuredClone(s);assert.throws(()=>act(s,'ritual:complete'),/requirements/);assert.deepEqual(s,snapshot);
 clearCampaignRitualConcentration(s.actors.a);assert.throws(()=>act(s,'ritual:complete'),/unavailable/);assert.equal(s.actors.a.campaignRituals!.effects,undefined);
});

test('purchased pearl ownership is the same inventory evidence consumed by Identify eligibility and is retained after casting',()=>{
 const s=scene();book(s,'identify');s.actors.a.pilot!.gear=createArtifactState([{id:'seal',name:'Seal',templateId:'seal',rarity:'common',requiresAttunement:false}]);
 s.actors.a.society!.market={held:{pearl:1},stock:{}};assert.equal(s.actors.a.campaignRituals!.pearl,undefined);
 cast(s,'identify','seal');assert.equal(campaignMarketCount(s.actors.a,'pearl'),1);assert.ok(tableRitualView(s,'a')!.identified!.seal);
});

test('actual travel ages spell duration and invalidates location-bound aura/text facts without losing learned item properties',()=>{
 const s=scene();book(s,'detect-magic');s.actors.a.campaignRituals!.observations=[{id:'old-rune',distanceFt:5,visible:true,blocked:false,magical:true}];
 cast(s,'detect-magic');declared(s,'I examine magical auras');assert.deepEqual(tableRitualView(s,'a')!.findings,[{id:'old-rune',school:null}]);
 const target=s.campaign!.graph.nodes.find(n=>n.id===s.campaign!.current)!.links[0];
 s.campaign!.routeMinutes={[s.campaign!.current+':'+target]:1};tableWorldTravel(s,Object.keys(s.actors),target,noRoll);
 assert.ok(campaignRitualConcentration(s.actors.a));assert.equal(tableRitualView(s,'a')!.presence,null);assert.deepEqual(tableRitualView(s,'a')!.findings,[]);
 act(s,'ritual:auras');assert.deepEqual(tableRitualView(s,'a')!.findings,[]);
 const onward=s.campaign!.graph.nodes.find(n=>n.id===s.campaign!.current)!.links[0];
 s.campaign!.routeMinutes={[s.campaign!.current+':'+onward]:11};tableWorldTravel(s,Object.keys(s.actors),onward,noRoll);
 assert.ok(!campaignRitualConcentration(s.actors.a));assert.equal(tableRitualView(s,'a')!.presence,undefined);
 assert.ok(!sceneActions(s,s.floor).some(a=>a.id==='ritual:auras'));
});

test('spellbook reading and seeing an aura use actual vision; prepared Detect Magic can sense magic while blinded',()=>{
 const s=scene();book(s,'detect-magic');s.actors.a.hero.conditions.push('Blinded');
 assert.ok(!sceneActions(s,'a').some(a=>a.id==='ritual:cast:wizard:detect-magic'));
 (s.actors.a as PartyMagicSession).partySpellLoadout={wizard:['detect-magic']};
 cast(s,'detect-magic');assert.ok(campaignRitualConcentration(s.actors.a));assert.ok(!sceneActions(s,'a').some(a=>a.id==='ritual:auras'));
 s.actors.a.hero.conditions=[];s.actors.a.pilot!.sheet.originMechanics.darkvisionFt=0;
 s.campaign!.graph.nodes.find(n=>n.id===s.campaign!.current)!.lighting='darkness';
 assert.ok(!sceneActions(s,'a').some(a=>a.id==='ritual:auras'));
 s.actors.a.pilot!.sheet.originMechanics.darkvisionFt=10;s.actors.a.campaignRituals!.observations=[{id:'within',distanceFt:5,visible:true,blocked:false,magical:true},{id:'beyond',distanceFt:20,visible:true,blocked:false,magical:true}];
 act(s,'ritual:auras');assert.deepEqual(tableRitualView(s,'a')!.findings,[{id:'within',school:null}]);
 assert.equal(s.actors.a.campaignRituals!.observations![1].visible,true);
});

test('campaign Detect Magic concentration survives combat entry and fails the actual damage CON save',()=>{
 const s=scene();book(s,'detect-magic');cast(s,'detect-magic');s.actors.a.pilot!.sheet.abilities.dex=30;
 const slots=copy(s.actors.a.pilot!.sheet.slots),before=s.actors.a.hero.hp;
 const c=beginPartyCombat(s.actors,low,{hazards:{a:{burning:true,source:'Authored fire'}}});
 assert.ok(s.actors.a.hero.hp<before);assert.ok(c.log.some(l=>l.includes('CON')));assert.equal(c.state.actors.a.concentrating,null);
 assert.ok(!campaignRitualConcentration(s.actors.a));assert.deepEqual(s.actors.a.pilot!.sheet.slots,slots);
});

test('campaign Detect Magic can be ended in combat and elapsed combat time expires its effect',()=>{
 const s=scene();book(s,'detect-magic');cast(s,'detect-magic');s.actors.a.pilot!.sheet.abilities.dex=30;
 let c=beginPartyCombat(s.actors,low);assert.equal(partyCombatView(c,s.actors,'a').active,'a');assert.ok(c.state.actors.a.concentrating);
 partyCombatStep(c,s.actors,'a','end-concentration',noRoll);assert.ok(!campaignRitualConcentration(s.actors.a));
 const t=scene();book(t,'detect-magic');cast(t,'detect-magic');t.actors.a.pilot!.sheet.abilities.dex=30;c=beginPartyCombat(t.actors,low);
 c.startedAtMinute!+=11;partyCombatStep(c,t.actors,'a','dodge',noRoll);
 assert.ok(!campaignRitualConcentration(t.actors.a));assert.equal(c.state.actors.a.concentrating,null);
});

test('ongoing ritual entering combat requires the actual Magic action every caster turn, no slot',()=>{
 const s=scene();book(s,'detect-magic');act(s,'ritual:cast:wizard:detect-magic');s.actors.a.pilot!.sheet.abilities.dex=30;
 let c=beginPartyCombat(s.actors,low);const slots=copy(s.actors.a.pilot!.sheet.slots);
 assert.ok(partyCombatView(c,s.actors,'a').actions.some(a=>a.id==='ritual:continue'));
 partyCombatStep(c,s.actors,'a','ritual:continue',noRoll);assert.equal(c.state.ledger.action,'Magic');assert.deepEqual(s.actors.a.pilot!.sheet.slots,slots);assert.ok(s.actors.a.campaignRituals!.casting);
 assert.ok(!partyCombatView(c,s.actors,'a').actions.some(a=>a.id==='ritual:continue'));
 const t=scene();book(t,'detect-magic');act(t,'ritual:cast:wizard:detect-magic');t.actors.a.pilot!.sheet.abilities.dex=30;c=beginPartyCombat(t.actors,low);
 partyCombatStep(c,t.actors,'a','dodge',noRoll);assert.equal(t.actors.a.campaignRituals!.casting,undefined);assert.equal(c.state.actors.a.concentrating,null);
});
