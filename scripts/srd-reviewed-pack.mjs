/** Bilingual, non-executable reference overlay, pinned to the reviewed Open5e inputs. */
import fs from 'node:fs'
import {createHash} from 'node:crypto'
import {excludedItems,reviewedMonster,srdPdfHash} from '../src/srd-catalog/book-corrections.ts'
import {detectRuTerminologyDrift,isValidCategory,isValidBiome} from '../src/srd-unified/taxonomy-engine.ts'

export const packBase='172ae28d43bece52e3e5f25c325ec0348af64ccef2086094751da170af674ac6'
const pins={
 habitats:'7fc7e6c825ae5c55b149abd3e344ca40b4fec4d6649e0966b613649a97cbefd0',
 table:'0e8aea49200d7263f2ba6c5f4c11f204b73e3058396972ff687135be25fcd935',
 'equipment-en':'970f2efbad9a9a088edac1fd73d377f37f501429c8c13447681506d3d2a1e659',
 glossary:'76378f412d31f824f27e1b14d61ccebdec12c55b1642d20a489be355a8f29c6c',
}
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
export const reviewId=digest(JSON.stringify(pins))
const revision='2cf24d2cf27df4023344acd1ea4d46c726a87d12'
const proof={revision,source:'OmnisGM-App/OmnisGM-Rules/src/dnd/srd-5.2',sourcePdfSha256:srdPdfHash,reviewId}
function load(name){
 const bytes=fs.readFileSync(new URL('../data/srd-2024/reviewed/'+name+'.json',import.meta.url))
 if(digest(bytes)!==pins[name])throw Error('Unreviewed SRD data: '+name)
 return JSON.parse(bytes)
}
const validText=s=>typeof s==='string'&&s.trim()===s&&s.length>0&&s.length<3200&&!/[<>\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]|https?:\/\/|javascript:/iu.test(s)
function checkText(key,en,ru,descEn,descRu){
 if(![en,ru,descEn,descRu].every(validText)||![ru,descRu].every(s=>/[а-яё]/iu.test(s))||
  descRu.length<12||descEn.length<12||detectRuTerminologyDrift(ru+' '+descRu).length)throw Error('Invalid bilingual text '+key)
}
function referenceRows(cards){
 const input=[],seen=new Set()
 for(const r of cards){
  const category=r.category.replaceAll('-','_')
  const slug=r.category+'-'+r.slug
  if(!isValidCategory('rule_taxonomy',category)||!/^[-a-z0-9]+$/.test(slug)||seen.has(slug)||
   !Number.isSafeInteger(r.page)||r.page<1||r.page>364||!/^(\d\d_Classes\/)?\d\d_[A-Za-z0-9-]+\.md$/.test(r.sourceFile))throw Error('Bad rule identity '+slug)
  checkText(slug,r.nameEn,r.nameRu,r.descriptionEn,r.descriptionRu)
  seen.add(slug)
  const cat={domain:'rule_taxonomy',slug,sourceDocument:'srd-5.2.1',license:'CC-BY-4.0',provenance:{...proof,sourceFile:r.sourceFile,sourcePage:r.page}}
  const tags=['reference-only',r.category,...(r.classId?[r.classId,'level-'+r.level]:[])]
  input.push({...cat,sourceId:'srd-5.2.1-md',nameEn:r.nameEn,descEn:r.descriptionEn,category,tags,mechanics:{}})
  input.push({...cat,sourceId:'local-ru-glossary',nameRu:r.nameRu,descRu:r.descriptionRu,mechanics:{}})
 }
 return input
}
const weapons={'battleaxe':'Боевой топор','blowgun':'Духовая трубка','club':'Дубинка','dart':'Дротик','flail':'Цеп','glaive':'Глефа','greatclub':'Палица','halberd':'Алебарда','hand-crossbow':'Ручной арбалет','handaxe':'Ручной топор','heavy-crossbow':'Тяжёлый арбалет','javelin':'Метательное копьё','lance':'Рыцарское копьё','light-crossbow':'Лёгкий арбалет','whip':'Кнут'}
const damage={
 acid:['Кислота','Едкая жидкость или разъедающий секрет.'],bludgeoning:['Дробящий','Удар тупым предметом, сдавливание или падение.'],
 cold:['Холод','Обжигающий холод и ледяное дыхание.'],fire:['Огонь','Пламя, раскалённый металл и сильный жар.'],
 force:['Силовое поле','Чистая магическая энергия, причиняющая урон.'],lightning:['Электричество','Удар молнии или электрический разряд.'],
 necrotic:['Некротический','Энергия, разрушающая плоть и иссушающая жизненные силы.'],
 piercing:['Колющий','Прокол остриём, зубами или шипом.'],poison:['Яд','Ядовитые вещества, укусы и токсичные испарения.'],
 psychic:['Психический','Воздействие, причиняющее вред разуму.'],radiant:['Излучение','Ослепительное сияние и лучистая энергия.'],
 slashing:['Рубящий','Порезы от лезвий, когтей или острых кромок.'],thunder:['Звук','Ударная волна и разрушительный грохот.']
}
const conditions={
 blinded:'Существо не видит и автоматически проваливает проверки, требующие зрения.',
 charmed:'Существо не может атаковать очаровавшего его или применять к нему вредоносные эффекты.',
 deafened:'Существо не слышит и автоматически проваливает проверки, требующие слуха.',
 exhaustion:'Каждый уровень даёт −2 к тестам к20 и уменьшает скорость на 5 футов. На шестом уровне существо умирает.',
 frightened:'Пока источник страха в поле зрения, броски атаки и проверки характеристик совершаются с Помехой.',
 grappled:'Скорость равна нулю. Чтобы вырваться, можно потратить действие и пройти проверку против СЛ освобождения.',
 incapacitated:'Существо не может совершать действия, Бонусные действия и Реакции. Концентрация прерывается.',
 invisible:'Существо нельзя выбрать целью эффекта, требующего его видеть, если источник эффекта не способен его видеть.',
 paralyzed:'Существо недееспособно и автоматически проваливает спасброски Силы и Ловкости.',
 petrified:'Существо превращается в твёрдое вещество, становится недееспособным и получает сопротивление всему урону.',
 poisoned:'Помеха на броски атаки и проверки характеристик.',
 prone:'Чтобы встать, нужно потратить половину скорости с округлением вниз. При скорости ноль встать нельзя.',
 restrained:'Скорость равна нулю. Спасброски Ловкости и атаки существа совершаются с Помехой.',
 stunned:'Существо недееспособно и автоматически проваливает спасброски Силы и Ловкости.',
 unconscious:'Существо недееспособно, не осознаёт происходящего и падает ничком.'
}
const types={aberration:'Аберрация',beast:'Зверь',celestial:'Небожитель',construct:'Конструкт',dragon:'Дракон',elemental:'Элементаль',fey:'Фея',fiend:'Исчадие',giant:'Великан',humanoid:'Гуманоид',monstrosity:'Монстр',ooze:'Слизь',plant:'Растение',undead:'Нежить'}
const sizes={tiny:'крошечный',small:'маленький',medium:'средний',large:'большой',huge:'огромный',gargantuan:'исполинский'}
const moves={walk:'ходьба',climb:'лазание',fly:'полёт',burrow:'рытьё',swim:'плавание'}
function creature(raw){
 const r=reviewedMonster(raw)
 const speeds=Object.entries(r.speeds)
 if(speeds.some(([m])=>!moves[m])||!types[r.creatureType])throw Error('Unknown creature classification '+r.slug)
 const display=r.sizeOptions??[r.size]
 const en=display.join(' or ')+' '+r.creatureType+'. AC '+r.ac+', HP '+r.hp+' ('+r.hitDice+'), CR '+r.cr+'. '+speeds.map(([m,n])=>m+' '+n+' ft').join(', ')+'.'
 const ru=types[r.creatureType]+'. Размер — '+display.map(s=>sizes[s]).join(' или ')+'. КД '+r.ac+', ХП '+r.hp+' ('+r.hitDice+'), ПО '+r.cr+'. Скорость — '+speeds.map(([m,n])=>moves[m]+' '+n+' фт').join(', ')+'.'
 return [ru,en]
}
function gearCategory(r){
 if(r.kind!=='gear')return
 if(/^airship$|^(carriage|cart|chariot|galley|keelboat|longship|rowboat|sailing-ship|sled|wagon|warship)$/.test(r.slug))return 'vehicle'
 if(/^(backpack|barrel|basket|bottle-glass|bucket|case-crossbow-bolt|case-map-or-scroll|chest|flask|jug|pouch|quiver|sack|vial|waterskin)$/.test(r.slug))return 'container'
 if(/^(acid|alchemists-fire|antitoxin|feed-per-day|holy-water|oil|poison-basic|rations)$/.test(r.slug))return 'consumable'
}
// Published provider metadata only. A missing habitat never implies a biome.
function habitatRows(monsters){
 const revision='359dd386e39993bcdd79b210155a70355ca0fcf5'
 const index=new Map(monsters.map(m=>[m.slug,m]))
 return Object.entries(load('habitats')).map(([slug,h])=>{
  const target=index.get(slug)
  if(!target||target.nameEn!==h.name||target.cr!==h.cr||h.license!=='CC-BY-4.0'||h.edition!=='2024'||
   !/^[a-z0-9-]+\/[a-z0-9-]+\.yml$/.test(h.path)||!/^[a-f0-9]{64}$/.test(h.sha256)||
   !h.habitat.length||h.habitat.some(item=>!isValidBiome(item.type)))throw Error('Invalid provider habitat '+slug)
  return {sourceId:'foundry-srd-5.2.1',sourceDocument:'srd-5.2.1',domain:'monster',slug,license:h.license,
   environments:[...new Set(h.habitat.map(item=>item.type))],mechanics:{},
   provenance:{revision,sourceFile:h.path,sourceSha256:h.sha256,providerMetadata:true,habitat:h.habitat}}
 })
}
export function reviewedLibrary(bundle,prior){
 const words=load('glossary'),fixes=load('equipment-en'),cards=load('table')
 const entries={},records=JSON.parse(fs.readFileSync(new URL('../data/aetherion-canonical-books2024.json',import.meta.url))).records
 const book=new Map(records.map(r=>[r.entity_key,r]))
 const evidence=new Set()
 for(const r of Object.values(bundle).flat()){
  if(r.kind==='magic_item'&&excludedItems.has(r.slug))continue
  const key=r.kind+':'+r.slug, old=prior(r), label=words[key]
  const authority=book.get(r.kind+':'+(r.kind==='armor'?r.slug.replace(/-armor$/,''):r.slug))??book.get('rule:'+(r.kind==='condition'?'condition-':'mastery-')+r.slug)
  if(label){
   if(label.en!==r.nameEn)throw Error('Glossary identity drift '+key)
   evidence.add(key)
  }
  const name=[authority?.name_ru,old?.name,label?.ru,r.kind==='weapon'?weapons[r.slug]:damage[r.slug]?.[0]].find(v=>v&&/[а-яё]/iu.test(v))
  let summary=label?.hint,english=fixes[key]
  if(r.kind==='monster')[summary,english]=creature(r)
  if(r.kind==='damage_type'){
   summary=damage[r.slug][1]
   if(r.slug==='lightning')english='Electrical energy, including lightning strikes.'
  }
  if(r.kind==='condition')summary=conditions[r.slug]
  if(r.kind==='weapon_mastery')summary=authority?.short_hint_ru
  if(r.kind==='weapon'){
   const master=book.get('rule:mastery-'+r.mastery)
   summary='Урон — '+r.damageDice+' ('+damage[r.damageType][0].toLowerCase()+'). Мастерство — '+master.name_ru+'.'
   english='Damage '+r.damageDice+' '+r.damageType+'. Mastery: '+r.mastery+'.'
  }
  if(r.kind==='armor'){
   summary=r.isBonusAc?'Даёт +2 к КД. Надевание или снятие требует действия «Использование».':authority?.short_hint_ru.replace(/^(light|medium|heavy), /,'')+'. '+(r.stealthDisadvantage?'Помеха на проверки Скрытности.':'Нет помехи на проверки Скрытности от этого доспеха.')
   english=r.isBonusAc?'Grants +2 AC. Don or doff with one Utilize action.':'Base AC '+r.baseAc+(r.addsDexMod?' + Dex modifier'+(r.dexModCap===null?'':' (maximum +'+r.dexModCap+')'):'')+'. '+(r.stealthDisadvantage?'Disadvantage on Stealth checks.':'No Stealth disadvantage from this armor.')
  }
  if(!english&&!(r.descriptionEn??r.summaryEn??'').trim())throw Error('Missing English description '+key)
  checkText(key,r.nameEn,name,english??'Verified source text',summary)
  const aliases=[...new Set([...(old?.aliases??[]),...(label?.aliases??[]),old?.name,label?.ru].filter(v=>v&&v!==name))]
  entries[key]={name,summary,aliases,english,category:gearCategory(r),evidence:{...proof,...(label?.page?{sourcePage:label.page}:{})}}
 }
 if(evidence.size!==Object.keys(words).length||Object.keys(fixes).some(k=>!entries[k]))throw Error('Glossary and snapshot differ')
 return {entries,extra:referenceRows(cards),habitats:habitatRows(bundle.monsters),reviewId}
}
