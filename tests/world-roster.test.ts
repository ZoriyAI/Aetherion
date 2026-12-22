import test from 'node:test'
import assert from 'node:assert/strict'
import {buildWorldRoster,validateWorldRoster} from '../src/world-roster.ts'
import {CLASS_CATALOG,BACKGROUNDS} from '../src/classes.ts'
import {PHB_2024_SPECIES_SKELETONS,resolveIntentToCanonicalId} from '../engine/diegetic_world_metamorphosis_v15.ts'
import type {Config} from '../src/contract.ts'
import type {WorldRoster} from '../src/world-contract.ts'
const config=(worldPrompt:string,locale:Config['locale']='ru-RU',laws:string[]=[]):Config=>({locale,worldPrompt,laws,setting:'fantasy',heroName:'Test',archetype:'CASTER',tone:'mystery',lines:'',veils:''})
const worlds=[['Инженерная станция без магии и без космоса','Engineering station without magic and without space'],['Подводная цивилизация биолюминесцентных существ','Underwater civilization of bioluminescent beings'],['Грибной мир живого мицелия','Mushroom world of living mycelium'],['Подземные кристаллы и песни камня','Underground crystals and songs of stone'],['Нуар 1930: детективы и тёмные улицы без магии','Noir 1930: detectives and dark streets without magic']]
for(const [ru,en] of worlds)for(const locale of ['ru-RU','en-US'] as const)test(`complete localized world-first roster: ${locale}: ${locale==='ru-RU'?ru:en}`,()=>{
 const roster=buildWorldRoster(config(locale==='ru-RU'?ru!:en!,locale),'roster-test')
 assert.doesNotThrow(()=>validateWorldRoster(roster))
 assert.equal(roster.classes.length,12);assert.equal(roster.species.length,10);assert.equal(roster.backgrounds.length,16)
 assert.equal(Object.keys(roster.ontology.damageManifestations).length,13)
 for(const c of roster.classes){assert.equal(c.subclassPreviews.length,4);assert.ok(c.playerDescription.length>100);assert.ok(c.combatStyle.length>50);assert.ok(c.weaponsAndGear.length>100);assert.ok(c.signatureFeatures.length>=3)}
 for(const s of roster.species)assert.ok(s.diegeticTraits.length>=PHB_2024_SPECIES_SKELETONS[s.canonicalId]!.mechanicalTraits.length)
 for(const [i,b] of roster.backgrounds.entries()){assert.deepEqual(b.abilities,BACKGROUNDS[i]!.abilities);assert.equal(b.skills.length,2);assert.ok(b.originFeat);assert.ok(b.gear)}
 for(const c of CLASS_CATALOG){const card=roster.classes.find(v=>v.canonicalId===`class:${c.id}`)!
  c.subclasses.forEach((s,i)=>assert.ok(card.subclassPreviews[i]!.startsWith(roster.lexicon.find(e=>e.canonicalId===`subclass:${c.id}:${s.id}`)!.diegeticName)))
 }
 const text=JSON.stringify({...roster,ontology:{...roster.ontology,tabooLexicon:[],corePremise:''},lexicon:roster.lexicon.map(({aliases,...e})=>e)})
 if(locale==='ru-RU')assert.doesNotMatch(text,/[Бб]ард|[Пп]аладин|[Пп]осох|[Зз]аклинан|[Ээ]льф/)
 else assert.doesNotMatch(roster.classes.map(c=>`${c.diegeticName} ${c.playerDescription}`).join(' '),/\b(?:bard|wizard|paladin|magic|spell)\b/i)
})
test('free premise and independent laws compose; setting label never overrides negations',()=>{
 const a=buildWorldRoster({...config('Станция без космоса, но с магией'),setting:'cyberpunk'},'a')
 assert.ok(a.ontology.tabooLexicon.includes('космос'));assert.equal(a.ontology.realityCeiling,'unbounded')
 const b=buildWorldRoster(config('Подводная грибная станция с кристаллическими песнями','ru-RU',['без магии']),'b')
 assert.match(b.ontology.materialCulture,/перламутр/);assert.match(b.ontology.materialCulture,/мицелий/);assert.match(b.ontology.materialCulture,/сплав/);assert.match(b.ontology.powerParadigm,/песен/);assert.equal(b.ontology.realityCeiling,'grounded_tactical')
 const c=buildWorldRoster(config('Underwater station, no sea, no space, no magic','en-US'),'c')
 assert.doesNotMatch(c.ontology.powerParadigm,/pressure/);assert.ok(c.ontology.tabooLexicon.includes('underwater'));assert.equal(c.ontology.realityCeiling,'grounded_tactical')
 assert.notEqual(buildWorldRoster(config('Живые часы с мостами воспоминаний'),'clock').ontology.worldName,buildWorldRoster(config('Песочные города на спинах гигантов'),'sand').ontology.worldName)
})
test('parser accepts world names and both canonical languages without leaking them into prose',()=>{
 const roster=buildWorldRoster(config(worlds[0]![0]!), 'parser')
 for(const [utterance,id] of [['посохом','item:quarterstaff'],['staff','item:quarterstaff'],['огненный шар','spell:fireball'],['fireball','spell:fireball'],['эликсиром','item:potion_healing']])assert.equal(resolveIntentToCanonicalId(utterance!,roster.lexicon),id)
 for(const id of ['item:quarterstaff','spell:fireball']){const e=roster.lexicon.find(e=>e.canonicalId===id)!;assert.equal(resolveIntentToCanonicalId(e.diegeticName,roster.lexicon),id)}
})
const invalid=(label:string,mutate:(r:WorldRoster)=>void,pattern:RegExp)=>test(`reject ${label}`,()=>{const r=buildWorldRoster(config(worlds[0]![0]!),label);mutate(r);assert.throws(()=>validateWorldRoster(r),pattern)})
invalid('missing explicit focus form',r=>{delete r.lexicon.find(e=>e.canonicalId==='item:arcane_focus')!.physicalForm},/HAND_DISARM/)
invalid('internal staff',r=>{r.lexicon.find(e=>e.canonicalId==='item:quarterstaff')!.physicalForm='intangible_internal'},/HAND_DISARM/)
invalid('missing two hand form',r=>{delete r.lexicon.find(e=>e.canonicalId==='item:greatsword')!.physicalForm},/TWO_HANDED/)
invalid('unknown construct type',r=>{delete r.lexicon.find(e=>e.canonicalId==='monster:security_construct')!.creatureType},/CREATURE_TYPE/)
invalid('humanoid construct',r=>{r.lexicon.find(e=>e.canonicalId==='monster:security_construct')!.creatureType='Humanoid'},/CREATURE_TYPE/)
invalid('wrong fire physics',r=>{r.lexicon.find(e=>e.canonicalId==='spell:fireball')!.description='Чистая кислота'},/DAMAGE_PHYSICS_CONFLICT/)
invalid('missing positive fire physics',r=>{const e=r.lexicon.find(e=>e.canonicalId==='spell:fireball')!;e.description='Влияние на цель';e.diegeticName='Нейтральный эффект'},/DAMAGE_PHYSICS_MISSING/)
invalid('missing manifestation',r=>{r.ontology.damageManifestations.Cold=''},/EMPTY_FIELD|DAMAGE_PHYSICS_MISSING/)
invalid('species missing trait',r=>{r.species.find(s=>s.canonicalId==='species:human')!.diegeticTraits.pop()},/MISSING_SPECIES_TRAITS/)
invalid('nonfinite morality',r=>{r.species[0]!.culturalGoodEvil=NaN},/INVALID_MORAL/)
invalid('npc bias outside range',r=>{r.species[0]!.startingNpcBias=16},/INVALID_NPC_BIAS/)
invalid('only three previews',r=>{r.classes[0]!.subclassPreviews.pop()},/SUBCLASS_COUNT/)
invalid('swapped preview order',r=>{r.classes[0]!.subclassPreviews.reverse()},/SUBCLASS_ORDER/)
invalid('duplicate global name',r=>{r.species[0]!.diegeticName=r.classes[0]!.diegeticName},/DUPLICATE_NAME/)
invalid('duplicate canonical ID',r=>{r.species[0]!.canonicalId=r.species[1]!.canonicalId},/DUPLICATE_ID/)
invalid('taboo in background gear',r=>{r.backgrounds[0]!.gear='Волшебный посох'},/TABOO_LEAK/)
invalid('taboo in class feature',r=>{r.classes[0]!.signatureFeatures[0]='Заряд магии'},/TABOO_LEAK/)
invalid('empty tagline',r=>{r.classes[0]!.tagline=''},/EMPTY_FIELD/)
invalid('background ability drift',r=>{r.backgrounds[0]!.abilities=['str','dex','con']},/BACKGROUND_ABILITY_DRIFT/)
invalid('missing background',r=>{r.backgrounds.pop()},/BACKGROUND_COUNT|MISSING_BACKGROUND/)
test('Russian no-sea constraint does not collide with personal morality prose',()=>{
 const roster=buildWorldRoster(config('Тайга без моря и без маяков'),'no-sea')
 assert.doesNotThrow(()=>validateWorldRoster(roster));assert.ok(roster.ontology.tabooLexicon.includes('морск'))
})
