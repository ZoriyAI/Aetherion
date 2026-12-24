import test from 'node:test'
import assert from 'node:assert/strict'
import {projectWorldText,projectWorldView,type WorldDisplay} from '../src/world-display.ts'
import type {WorldRoster} from '../src/world-contract.ts'
import type {View} from '../src/contract.ts'
import {buildCharacter,chooseSubclass} from '../src/classes.ts'
import {createSkillSheet} from '../src/systems.ts'
import {createArtifactState,frostWand} from '../src/artifacts.ts'
import {createGame,createBalanceEncounter} from '../src/game.ts'
import {CLASS_CATALOG} from '../src/classes.ts'
import {buildWorldRoster} from '../src/world-roster.ts'
import {sessionView,startSession} from '../src/session.ts'

function roster(ru=false):WorldRoster{
 const tr=(r:string,e:string)=>ru?r:e
 return {
  ontology:{worldId:'display-test-world',worldName:tr('Город звука','City of sound'),corePremise:'Private world premise',materialCulture:'Private source culture',powerParadigm:tr('Акустическая техника','Acoustic engineering'),suppressionRule:'Private suppression policy',realityCeiling:'grounded_tactical',currencyName:tr('Талоны','Vouchers'),shortRestName:tr('Перенастройка','Recalibration'),longRestName:tr('Восстановительный цикл','Recovery cycle'),attunementName:tr('Каналы подключения','Connection channels'),tabooLexicon:['PRIVATE_TABOO_SENTINEL','wizard','волшебник','elf','эльф'],damageManifestations:{Acid:'Corrosion',Bludgeoning:'Impact',Cold:'Cooling',Fire:tr('Термическое воздействие','Thermal impact'),Force:'Impulse',Lightning:'Discharge',Necrotic:'Cell degradation',Piercing:'Puncture',Poison:'Toxin',Psychic:'Neural disruption',Radiant:'Radiation',Slashing:'Cut',Thunder:'Shockwave'},skillAliases:{arcana:tr('Акустический анализ','Acoustic analysis'),religion:tr('Учения сообществ','Community doctrines')},toolAliases:{"Thieves’ Tools":tr('Набор обхода замков','Lock bypass kit')}},
  classes:[{canonicalId:'class:wizard',diegeticName:tr('Акустоинженер','Acoustic engineer'),tagline:'',playerDescription:'',combatStyle:'',weaponsAndGear:'',keySkills:[],signatureFeatures:[],subclassPreviews:[tr('Гаситель волн','Wave suppressor'),tr('Аналитик','Analyst'),tr('Ударный резонатор','Impact resonator'),tr('Имитатор','Mimic')]}],
  species:[{canonicalId:'species:elf',diegeticName:tr('Долгоживущие','Long-lived'),appearanceAndOrigin:'',diegeticTraits:[],culturalGoodEvil:0,culturalLawChaos:0,socialReputationSummary:'',startingNpcBias:0}],
  backgrounds:[{canonicalId:'background:sage',diegeticName:tr('Исследователь волн','Wave researcher'),playerDescription:'',abilities:['con','int','wis'],skills:[],gear:'',originFeat:'magic-initiate'}],
  lexicon:[
   {canonicalId:'spell:fireball',diegeticName:tr('Термоимпульс','Thermal pulse'),description:'',aliases:['Fireball','Огненный шар']},
   {canonicalId:'item:potion',diegeticName:tr('Восстановитель','Restorative'),description:'',aliases:['Dawn elixir','Эликсир зари','Elixir','эликсир']},
   {canonicalId:'item:pilot-frost',diegeticName:tr('Охладитель','Cooling projector'),description:'',aliases:['Wand of Frost Bolts','Жезл ледяных стрел']},
   {canonicalId:'action:skill:CASTER',diegeticName:tr('Разрыв резонанса','Resonance rupture'),description:'',aliases:['Aether rupture','Разлом эфира']},
   {canonicalId:'feat:spellcasting',diegeticName:tr('Управление резонансом','Resonance control'),description:'',aliases:['Spellcasting','Использование заклинаний']},
   {canonicalId:'feat:arcane-recovery',diegeticName:tr('Стабилизация','Stabilization'),description:'',aliases:['Arcane Recovery','Магическое восстановление']},
   {canonicalId:'feat:magic-initiate',diegeticName:tr('Базовая настройка','Basic calibration'),description:'',aliases:['Magic Initiate','Посвящённый в магию']},
   {canonicalId:'feat:spellbook',diegeticName:tr('Акустический архив','Acoustic archive'),description:'',aliases:['Spellbook','Книга заклинаний']},
   {canonicalId:'feat:ritual-adept',diegeticName:tr('Мастер процедур','Procedure specialist'),description:'',aliases:['Ritual Adept','Знаток ритуалов']},
   {canonicalId:'item:starterWeapon',diegeticName:tr('Ручной резонатор','Handheld resonator'),description:'',aliases:['Personal weapon','Личное оружие']},
  ]}
}
type RichView=View&{sheet:ReturnType<typeof buildCharacter>,gear:ReturnType<typeof createArtifactState>,skillSheet:ReturnType<typeof createSkillSheet>,worldDisplay:WorldDisplay}
function view(ru=false):RichView{
 const r=roster(ru),g=startSession(createGame({locale:ru?'ru-RU':'en-US',setting:'fantasy',heroName:'Wizard the Elf',worldPrompt:'Preserve Wizard and Elf as supplied',tone:'',lines:'',veils:'',archetype:'CASTER',classId:'wizard',speciesId:'elf',backgroundId:'sage',worldRoster:r},(lo)=>lo))
 const v=sessionView(g) as unknown as RichView
 v.sheet=chooseSubclass(buildCharacter({classId:'wizard',level:3,origin:{speciesId:'elf',backgroundId:'sage'}}),'wizard','evoker')
 v.gear=createArtifactState();v.gear.items.push(frostWand('pilot-frost'))
 v.skillSheet=createSkillSheet({abilities:v.sheet.abilities,proficiencyBonus:2,proficientSkills:['arcana']})
 v.gm=ru?'Волшебник: Огненный шар · 8d6 Fire':'Wizard: Fireball · 8d6 fire'
 v.actions=[{id:'skill',label:ru?'Разлом эфира':'Aether rupture',detail:'1 charge · 2d6 fire',kind:'skill'},{id:'short-rest',label:ru?'Короткий отдых · 1 час':'Short rest · 1 hour',kind:'rest'},{id:'long-rest',label:ru?'Длинный отдых · 8 часов · +1 угроза':'Long rest · 8 hours · +1 threat',kind:'rest'},{id:'pilot:subclass:wizard:evoker',label:ru?'Подкласс: Воплотитель':'Subclass: Evoker',kind:'skill'},{id:'potion',economy:'bonus',label:ru?'Эликсир (бонус)':'Elixir (bonus)',kind:'item'}]
 return v
}

for(const ru of [false,true])test(`world view projects player labels with unchanged mechanics (${ru?'RU':'EN'})`,()=>{
 const source=view(ru)
 source.society!.culture={name:ru?'Эльф':'Elf',path:'defy',bias:{order_light:-7,merchants:3},proved:false}
 const before=structuredClone(source),r=roster(ru),p=projectWorldView(source,r) as RichView
 assert.deepEqual(source,before,'The saved session must remain untouched')
 assert.equal(Object.hasOwn(p,'worldRoster'),false)
 assert.ok(!JSON.stringify(p).includes('PRIVATE_TABOO_SENTINEL'))
 assert.ok(!JSON.stringify(p).includes('Private suppression policy'))
 assert.equal(p.heroName,source.heroName);assert.equal(p.worldPrompt,source.worldPrompt)
 assert.deepEqual(p.actions.map(a=>[a.id,a.kind]),source.actions.map(a=>[a.id,a.kind]))
 assert.deepEqual(p.hero.stats,source.hero.stats);assert.equal(p.hero.hp,source.hero.hp);assert.equal(p.hero.gold,source.hero.gold)
 assert.deepEqual(p.rules,source.rules);assert.deepEqual(p.sheet.slots,source.sheet.slots);assert.deepEqual(p.sheet.resources,source.sheet.resources)
 assert.deepEqual(p.society?.culture?.bias,source.society?.culture?.bias)
 assert.equal(p.society?.moral,source.society?.moral)
 assert.equal(p.society?.culture?.name,r.species[0].diegeticName)
 assert.equal(p.sheet.classes[0].subclassId,'evoker')
 assert.equal(p.worldDisplay.classes[0].subclass,r.classes[0].subclassPreviews[2])
 assert.equal(p.worldDisplay.className.includes(r.classes[0].diegeticName),true)
 assert.equal(p.worldDisplay.speciesName,r.species[0].diegeticName)
 assert.equal(p.worldDisplay.backgroundName,r.backgrounds[0].diegeticName)
 assert.equal(p.worldDisplay.currencyName,r.ontology.currencyName)
 assert.equal(p.skillSheet.arcana.name[ru?'ru':'en'],r.ontology.skillAliases.arcana)
 assert.deepEqual({...p.skillSheet.arcana,name:null},{...source.skillSheet.arcana,name:null})
 assert.equal(p.actions[0].label,r.lexicon.find(e=>e.canonicalId==='action:skill:CASTER')!.diegeticName)
 assert.ok(p.actions[0].detail?.includes('2d6'));assert.ok(p.actions[0].detail?.includes(r.ontology.damageManifestations.Fire))
 assert.ok(p.actions[1].label.includes(r.ontology.shortRestName));assert.ok(p.actions[2].label.includes(r.ontology.longRestName));assert.ok(p.actions[2].label.includes('+1'))
 assert.ok(p.actions[4].label.endsWith(ru?' · бонус':' · bonus'))
 assert.ok(!p.gm.match(/Wizard|Волшебник|Fireball|Огненный шар/iu))
 assert.equal(p.gear.items[0].name,r.lexicon.find(e=>e.canonicalId==='item:pilot-frost')!.diegeticName)
 assert.ok(p.worldDisplay.resources.some(resource=>resource.name===(ru?'Стабилизация':'Stabilization')))
 assert.ok(p.worldDisplay.slots.length>0)
 assert.ok(p.worldDisplay.slots.every(slot=>slot.recovery===r.ontology.longRestName))
})

test('one-pass text projection protects world names, Unicode boundaries, punctuation and numerical expressions',()=>{
 const r=roster();r.lexicon.push({canonicalId:'feat:test',diegeticName:'Wizard ray',description:'',aliases:['private source alias']})
 assert.equal(projectWorldText('Wizard ray · private source alias · Wizard',r),'Wizard ray · Wizard ray · Acoustic engineer')
 assert.equal(projectWorldText('Fireball! 8d6+3 (DC 15); fireballer; elfish; goldsmith.',r),'Thermal pulse! 8d6+3 (DC 15); fireballer; elfish; goldsmith.')
 assert.equal(projectWorldText('THIEVES’ TOOLS; Arcana; gold',r),'Lock bypass kit; Acoustic analysis; Vouchers')
 assert.equal(projectWorldText('',r),'')
 r.lexicon.push({canonicalId:'feat:punctuation',diegeticName:'Safe [1] + (B)',description:'',aliases:['A+B[foo]?']})
 assert.equal(projectWorldText('A+B[foo]? · Safe [1] + (B)',r),'Safe [1] + (B) · Safe [1] + (B)')
})

test('legacy view without a class sheet projects its existing labels and does not invent class abilities',()=>{
 const {sheet:_sheet,gear:_gear,skillSheet:_skills,...legacy}=view()
 const p=projectWorldView(legacy,roster()) as View&{worldDisplay:WorldDisplay,sheet?:unknown}
 assert.equal(p.sheet,undefined)
 assert.deepEqual(p.worldDisplay.resources,[]);assert.deepEqual(p.worldDisplay.slots,[])
 assert.equal(p.actions.length,legacy.actions.length)
})

test('currency caption is compact while preserving the complete authored hierarchy',()=>{
 const r=roster();r.ontology.currencyName='Breath marks: minor / tenfold / hundredfold (1:10:100)'
 const p=projectWorldView(view(),r) as RichView
 assert.equal(p.worldDisplay.currencyName,'Breath marks')
 assert.equal(p.worldDisplay.currencyDetail,r.ontology.currencyName)
 assert.equal(p.hero.gold,view().hero.gold)
})

for(const locale of ['ru-RU','en-US'] as const)test(`generated nonfantasy roster projects all twelve real combat sheets (${locale})`,()=>{
 for(const c of CLASS_CATALOG){
  const cfg={locale,setting:'cyberpunk' as const,heroName:'Test',worldPrompt:'Станция Кассандра без магии',tone:'',lines:'',veils:'',archetype:c.archetype,classId:c.id,speciesId:'elf',backgroundId:'sage'}
  const r=buildWorldRoster(cfg,'battle-display-'+locale),g=createBalanceEncounter(c.archetype,5,'moderate',lo=>lo)
  g.config={...g.config,...cfg,worldRoster:r}
  const source=sessionView(startSession(g)),p=projectWorldView(source,r) as RichView
  const texts=[p.gm,p.light,...p.actions.flatMap(a=>[a.label,a.detail??'']),...p.inventory.flatMap(i=>[i.name,i.detail]),...p.sheet.features.map(f=>f.name[locale==='ru-RU'?'ru':'en']),...p.worldDisplay.resources.map(resource=>resource.name)]
  for(const taboo of r.ontology.tabooLexicon){
   const pattern=new RegExp('(?<![\\p{L}\\p{N}_])'+taboo.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'iu')
   for(const value of texts)assert.equal(pattern.test(value),false,`${c.id}: ${taboo} in ${value}`)
  }
  assert.deepEqual(p.actions.map(a=>a.id),source.actions.map(a=>a.id))
  assert.deepEqual(p.sheet.slots,source.sheet!.slots)
  assert.deepEqual(p.sheet.resources,source.sheet!.resources)
 }
})
