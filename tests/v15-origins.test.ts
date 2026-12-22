import test from 'node:test';
import assert from 'node:assert/strict';
import { BACKGROUNDS, CLASS_CATALOG, ORIGIN_FEATS, SPECIES, buildCharacter, addClassLevel, chooseOriginOptions, originMechanics } from '../src/classes.ts';
import { PHB_2024_SPECIES_SKELETONS } from '../engine/diegetic_world_metamorphosis_v15.ts';
import { createGame } from '../src/game.ts';
import { initPilot, advancePilot, pilotView, type PilotState } from '../src/progression.ts';
import { buildWorldRoster } from '../src/world-roster.ts';
import type { Config } from '../src/contract.ts';
import type { Game } from '../src/game.ts';
const config:Config={locale:'en-US',setting:'fantasy',heroName:'Origins',classId:'fighter',archetype:'STRIKER',tone:'heroic',worldPrompt:'A city of resonant crystal',lines:'',veils:'',scope:'oneshot',speciesId:'dwarf',backgroundId:'guard',originBonuses:{str:1,int:1,wis:1}};
const pilot=(g:Game)=>(g as Game&{pilot:PilotState}).pilot;
const low=(min:number)=>min;
function start(overrides:Partial<Config>={}){const next={...config,...overrides};return initPilot(createGame({...next,worldRoster:buildWorldRoster(next,'origins-world')},low));}
test('canonical roster supplies twelve classes, forty-eight subclass identities, ten species, sixteen backgrounds and ten feats',()=>{
 assert.equal(CLASS_CATALOG.length,12);assert.equal(CLASS_CATALOG.flatMap(c=>c.subclasses).length,48);assert.equal(SPECIES.length,10);assert.equal(BACKGROUNDS.length,16);assert.equal(ORIGIN_FEATS.length,10);
 for(const s of SPECIES)assert.deepEqual(s.mechanicalTraits,PHB_2024_SPECIES_SKELETONS[s.canonicalId].mechanicalTraits);
 for(const b of BACKGROUNDS){assert.equal(b.abilities.length,3);assert.equal(b.skills.length,2);assert.ok(b.skills.every(s=>!s.includes('_')));assert.ok(b.tool&&b.gear&&b.source);assert.equal(b.equipmentGold,50);assert.ok(ORIGIN_FEATS.some(f=>f.id===b.featId));}
 assert.deepEqual(BACKGROUNDS.map(b=>b.id),['acolyte','artisan','charlatan','criminal','entertainer','farmer','guard','guide','hermit','merchant','noble','sage','sailor','scribe','soldier','wayfarer']);
});
test('all backgrounds apply only their permitted +2/+1 or +1/+1/+1 and retain two actual proficiencies',()=>{
 for(const b of BACKGROUNDS){const [one,two,three]=b.abilities;const split=buildCharacter({classId:'fighter',origin:{backgroundId:b.id,bonuses:{[one]:2,[two]:1}}}),even=buildCharacter({classId:'fighter',origin:{backgroundId:b.id,bonuses:{[one]:1,[two]:1,[three]:1}}});
  assert.equal(split.abilities[one],split.baseAbilities[one]+2);assert.equal(even.abilities[three],even.baseAbilities[three]+1);assert.deepEqual(split.skillProficiencies,b.skills);
 }
 assert.throws(()=>buildCharacter({classId:'fighter',origin:{backgroundId:'soldier',bonuses:{str:2,wis:1}}}),/Background boosts/);
});
test('background fixes its Magic Initiate list and spellcasting uses the recorded ability',()=>{
 for(const [id,list]of [['acolyte','cleric'],['guide','druid'],['sage','wizard']] as const)assert.equal(buildCharacter({classId:'fighter',origin:{backgroundId:id}}).origin.magicInitiate!.list,list);
 assert.throws(()=>buildCharacter({classId:'wizard',origin:{backgroundId:'acolyte',magicInitiate:{list:'wizard',ability:'int',cantrips:['light','mage-hand'],spell:'shield'}}}),/fixes/);
});
test('Dwarven Toughness adds one HP per level independently of background Tough and survives leveling',()=>{
 const dwarf=buildCharacter({classId:'fighter',level:3,origin:{speciesId:'dwarf',backgroundId:'farmer'}}),human=buildCharacter({classId:'fighter',level:3,origin:{speciesId:'human',backgroundId:'farmer'}});
 assert.equal(dwarf.maxHp-human.maxHp,3);assert.equal(addClassLevel(dwarf,'fighter').maxHp-addClassLevel(human,'fighter').maxHp,4);assert.deepEqual(dwarf.abilities,human.abilities);
 assert.deepEqual(originMechanics('aasimar').resistances,['necrotic','radiant']);assert.equal(originMechanics('goliath').speedFt,35);assert.equal(originMechanics('dwarf').darkvisionFt,120);
});
test('v15 pilot passes configured bonuses, trains background skills once and preserves exact reload',()=>{
 const g=start();assert.deepEqual(pilot(g).sheet.origin.bonuses,config.originBonuses);assert.deepEqual(g.hero.skillProficiencies,['athletics','perception']);assert.deepEqual(initPilot(JSON.parse(JSON.stringify(g))),g);
 assert.equal(g.hero.maxHp,pilot(g).sheet.maxHp);assert.equal(pilot(g).originRules,'phb2024');
 const trained=advancePilot(g,'pilot:proficiency:fighter:history',undefined,low);assert.ok(trained.hero.skillProficiencies!.includes('history'));assert.ok(trained.hero.skillProficiencies!.includes('perception'));assert.equal(new Set(trained.hero.skillProficiencies).size,trained.hero.skillProficiencies!.length);
});
test('human species proficiency and Skilled decisions persist and never choose in place of the player',()=>{
 let g=start({speciesId:'human',backgroundId:'charlatan',originBonuses:{dex:2,con:1}});assert.equal(pilot(g).sheet.origin.humanFeatId,undefined);assert.ok(pilotView(g).actions.some(a=>a.id==='pilot:origin-skill:species:perception'));
 g=advancePilot(g,'pilot:origin-skill:species:perception',undefined,low);g=advancePilot(g,'pilot:origin-skill:skilled:history',undefined,low);g=advancePilot(g,'pilot:origin-tool:skilled:herbalism-kit',undefined,low);g=advancePilot(g,'pilot:origin-skill:skilled:survival',undefined,low);
 assert.deepEqual(pilot(g).sheet.origin.skilledSkills,['history','survival']);assert.ok(pilot(g).sheet.toolProficiencies.includes('herbalism-kit'));assert.ok(g.hero.skillProficiencies!.includes('perception'));assert.ok(!pilotView(g).actions.some(a=>a.id.startsWith('pilot:origin-tool:')));assert.deepEqual(initPilot(JSON.parse(JSON.stringify(g))),g);
 const tough=advancePilot(g,'pilot:origin-feat:tough',undefined,low);assert.ok(pilot(tough).sheet.feats.includes('tough'));assert.equal(tough.hero.maxHp,g.hero.maxHp+2);
 assert.throws(()=>chooseOriginOptions(pilot(tough).sheet,{humanFeatId:'alert'}),/already selected/);
});

test('repeatable human origin feats retain independent allowances and Magic Initiate lists',()=>{
 const skilled=buildCharacter({classId:'fighter',origin:{backgroundId:'charlatan',humanFeatId:'skilled',skilledSkills:['history','survival','religion','nature','athletics','acrobatics']}});
 assert.equal(skilled.feats.filter(id=>id==='skilled').length,2);assert.equal(skilled.origin.skilledSkills!.length,6);
 const initiate=buildCharacter({classId:'wizard',origin:{backgroundId:'sage',humanFeatId:'magic-initiate'}});
 assert.equal(initiate.origin.magicInitiate!.list,'wizard');assert.equal(initiate.origin.humanMagicInitiate!.list,'cleric');assert.equal(initiate.resources['magic-initiate-free:cleric'].remaining,1);
});
