import type Database from 'better-sqlite3';
import {extractTargetPhrase,normalizeLookupText,detectIntentDomain,resolveCandidatesWithDisambiguation,type LookupResolution,type SrdCandidate,type SrdEntityType} from './srd-lookup-disambiguator.ts';
import type {NativeSpell,NativeMonster} from './combat-contract-gate.ts';
import type {NativeEquipmentValue} from './equipment.ts';

type Row=Record<string,unknown>;
export type NativeRepositoryLocale='ru-RU'|'en-US';
export type NativeRepositoryEquipmentKind='weapon'|'armor'|'gear'|'magic_item';
const object=(v:unknown):Row=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Row:{};
const string=(v:unknown):string=>typeof v==='string'?v:'';
const parse=(v:unknown):Row=>typeof v==='string'?object(JSON.parse(v)):{};
const compare=(a:string,b:string)=>a<b?-1:a>b?1:0;
const kinds=new Set<SrdEntityType>(['spell','monster','weapon','armor','equipment','market','rule','language','monster_action','gear','magic_item','rule_taxonomy','bastion_facility','hazard']);
const blocked=/^(?:raw|provenance$|upstream$|private|hidden|secret|internal|gmNotes$|gm_notes$|journal$|metadata$)/i;
function withoutInternal(value:unknown):unknown{
 if(Array.isArray(value))return value.map(withoutInternal);
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([key])=>!blocked.test(key)).map(([key,v])=>[key,withoutInternal(v)]));
 return value;
}
function pick(value:Row,fields:readonly string[]):Row{
 return Object.fromEntries(fields.filter(field=>Object.hasOwn(value,field)).map(field=>[field,withoutInternal(value[field])]));
}
const shared=['id','kind','executionScope','effectExecutable','weaponProfiles','area','castingTimeMinutes'] as const;
const spellFields=[...shared,'en','ru','level','range','area','rangeKind','cost','combatCastable','castingTimeMinutes','reactionTrigger','castingTimeRaw','components','classes','ritual','concentrationRequired','concentration','duration','dice','sides','flat','type','ability','diceFormulaRaw'];
const monsterFields=[...shared,'name','source','creatureType','size','armorClass','maxHitPoints','abilities','savingThrows','initiativeBonus','speeds','damageImmunities','damageResistances','damageVulnerabilities','conditionImmunities','traits','actions','attacks','unsupportedEffects'];
const equipmentFields=[...shared,'weapon','armor','shield','market','marketIssues','properties','thrownRange','donTime','doffTime'];
const publicCommon=['slug','nameEn','nameRu','descriptionEn','descriptionRu','summaryEn','summaryRu','sourceDocument','license','category','subcategory'];
const publicItem=['costCp','weightLb','damageDice','damageType','mastery','properties','rangeNormalFt','rangeLongFt','versatileDice','baseAc','isBonusAc','addsDexMod','dexModCap','strMinimum','stealthDisadvantage','donTime','doffTime','rarity','requiresAttunement','attunementNote'];
const publicSpell=['level','school','castingTime','range','components','materialComponent','ritual','concentration','duration','classes','higherLevelEn'];
const publicMonster=['creatureType','size','alignment','cr','xp','ac','hp','hitDice','abilities','speeds','damageImmunities','damageResistances','damageVulnerabilities','conditionImmunities','actions','bonusActions','reactions','senses','languages','environments'];
function isHidden(value:Row):boolean{return value.hidden===true||value.private===true||value.visibility==='hidden'||value.visibility==='private'||value.public===false;}
function trueRu(ru:string,en:string):string{return ru&&(/[а-яё]/iu.test(ru)||normalizeLookupText(ru)!==normalizeLookupText(en))?ru:'';}
type PublicIndex={candidates:SrdCandidate[];terms:Map<string,SrdCandidate[]>};
const cache=new WeakMap<Database.Database,PublicIndex>();
function normalizedNames(candidate:SrdCandidate,aliases:string[]):string[]{
 const names=[candidate.nameEn,candidate.nameRu,candidate.slug,...aliases].filter(Boolean);
 const baseNames=names.map(name=>name.replace(/\s*\((?:spell|заклинание|cantrip|заговор|armor|armour|броня|доспех|equipment|снаряжение|предмет|weapon|оружие|monster|монстр|creature|существо)\)\s*$/iu,''));
 return [...new Set([...names,...baseNames].map(normalizeLookupText))];
}

/** Reads one already-open immutable catalog; ownership of its handle stays with
 * SrdCatalogService. Native getters never fall back to raw reference records. */
export class NativeRepository {
 private readonly db:Database.Database;
 constructor(db:Database.Database){if(!db.readonly)throw new RangeError('NativeRepository requires an already-open readonly database');this.db=db;}
 private table(name:string):boolean{return !!this.db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(name);}
 private rows(table:'items'|'spells'|'monsters'|'taxonomies'|'entities'|'srd_native'|'aetherion_native_entities'):Row[]{
  if(!this.table(table))return [];
  const active=(this.db.prepare(`PRAGMA table_info(${table})`).all() as {name:string}[]).some(c=>c.name==='active');
  return this.db.prepare(`SELECT * FROM ${table}${active?' WHERE active=1':''}`).all() as Row[];
 }
 private native(kind:string,slug:string):Row|null{
  if(!this.table('srd_native'))return null;
  const row=this.db.prepare("SELECT value_json FROM srd_native WHERE kind=? AND slug=? AND status='accepted' AND active=1").get(kind,slug) as {value_json:string}|undefined;
  if(!row)return null;
  const value=parse(row.value_json);if(value.kind!==kind)throw new Error('Native value kind does not match its admitted identity');
  return pick(value,kind==='spell'?spellFields:kind==='monster'?monsterFields:equipmentFields);
 }
 getSpellBySlug(slug:string):NativeSpell|null{return this.native('spell',slug) as NativeSpell|null;}
 getMonsterBySlug(slug:string):NativeMonster|null{return this.native('monster',slug) as NativeMonster|null;}
 getEquipmentBySlug(kind:NativeRepositoryEquipmentKind,slug:string):NativeEquipmentValue|null{
  if(!['weapon','armor','gear','magic_item'].includes(kind))throw new RangeError('Unsupported native equipment kind');
  return this.native(kind,slug) as NativeEquipmentValue|null;
 }
 private publicIndex():PublicIndex{
  const existing=cache.get(this.db);if(existing)return existing;
  const entries=new Map<string,SrdCandidate>(),aliases=new Map<string,string[]>();
  const add=(key:string,kind:SrdEntityType,slug:string,en:string,ru:string,payload:Row,hintRu='',hintEn='')=>{
   if(!kinds.has(kind)||isHidden(payload))return;
   entries.set(key,{entityKey:key,entityType:kind,slug,nameEn:en,nameRu:trueRu(ru,en),shortHintRu:hintRu,shortHintEn:hintEn,payload});
  };
  for(const table of ['items','spells','monsters','taxonomies'] as const)for(const row of this.rows(table)){
   if(row.license!=='CC-BY-4.0')continue;
   const data=parse(row.payload_json);if(isHidden(data))continue;
   const kind=(table==='items'?string(row.kind):table==='spells'?'spell':table==='monsters'?'monster':'rule_taxonomy') as SrdEntityType;
   const slug=string(row.slug),en=string(row.name_en),ru=string(row.name_ru),taxonomyKind=table==='taxonomies'?string(row.kind):'';
   const key=kind==='rule_taxonomy'?`rule_taxonomy:${taxonomyKind}:${slug}`:`${kind}:${slug}`;
   const fields=kind==='spell'?publicSpell:kind==='monster'?publicMonster:kind==='rule_taxonomy'?[]:publicItem;
   const payload={...pick(data,[...publicCommon,...fields]),kind,slug,nameEn:en,nameRu:trueRu(ru,en),license:row.license};
   if(table==='taxonomies')Object.assign(payload,{taxonomyKind,summaryEn:string(row.summary_en),summaryRu:string(row.summary_ru)});
   const hintEn=kind==='spell'&&typeof row.level==='number'?`Level ${row.level}`:kind==='rule_taxonomy'?taxonomyKind:'';
   const hintRu=kind==='spell'&&typeof row.level==='number'?`Круг ${row.level}`:kind==='rule_taxonomy'?taxonomyKind:'';
   add(key,kind,slug,en,ru,payload,hintRu,hintEn);
  }
  const journal=this.table('assistant_field_edits')?this.db.prepare('SELECT entity_key,field,value_json FROM assistant_field_edits ORDER BY id').all() as Row[]:[];
  for(const row of this.rows('entities')){
   if(row.license!=='CC-BY-4.0')continue;
   const kind=string(row.domain) as SrdEntityType;if(!kinds.has(kind))continue;
   const slug=string(row.slug),prov=parse(row.provenance_json),mechanics=parse(row.mechanics_json);
   if(isHidden(row)||isHidden(mechanics))continue;
   const taxonomyKind=string(row.category),key=kind==='rule_taxonomy'?`rule_taxonomy:${taxonomyKind}:${slug}`:string(row.entity_key);
   const existing=entries.get(key),base=existing?.payload??{};
   const approved=(field:string,value:unknown)=>prov[field]==='local-ru-glossary'||object(object(prov._fields)[field]).sourceId==='local-ru-glossary'||journal.some(j=>j.entity_key===row.entity_key&&j.field===field&&JSON.stringify(JSON.parse(string(j.value_json)))===JSON.stringify(value));
   const en=existing?.nameEn??string(row.name_en),ru=approved('nameRu',row.name_ru)?string(row.name_ru):existing?.nameRu??'';
   const descRu=approved('descRu',row.desc_ru)?string(row.desc_ru):string(base.descriptionRu??base.summaryRu);
   const payload={...base,kind,slug,nameEn:en,nameRu:trueRu(ru,en),descriptionEn:string(row.desc_en)||string(base.descriptionEn??base.summaryEn),descriptionRu:descRu,category:row.category,subcategory:row.subcategory,license:row.license};
   // Unified mechanics is a source/merge record, never a public payload.
   add(key,kind,slug,en,ru,payload,existing?.shortHintRu,existing?.shortHintEn);
   if(approved('nameRu',row.name_ru))aliases.set(key,[string(row.name_ru)]);
  }
  // Native-only admitted values remain discoverable in a legitimate snapshot
  // even when a legacy reference table is absent. Internal fields are omitted.
  for(const row of this.rows('srd_native')){
   if(row.status!=='accepted'||row.value_json===null)continue;
   const kind=string(row.kind) as SrdEntityType,key=`${kind}:${string(row.slug)}`;if(entries.has(key))continue;
   const value=parse(row.value_json);if(isHidden(value))continue;
   const en=string(value.en??value.name??object(value.market).en),ru=string(value.ru??object(value.market).ru);
   add(key,kind,string(row.slug),en,ru,{kind,slug:row.slug,nameEn:en,nameRu:trueRu(ru,en)});
  }
  // Book references enrich the dictionary only. They never enter native(),
  // replace an admitted statblock, or activate an authored campaign mechanic.
  const armorAliases:Readonly<Record<string,string>>={padded:'padded-armor',leather:'leather-armor','studded-leather':'studded-leather-armor',hide:'hide-armor','half-plate':'half-plate-armor',splint:'splint-armor',plate:'plate-armor'};
  const bookFields=[...shared,...publicCommon,...publicItem,...publicSpell,...spellFields,...monsterFields,...equipmentFields,'en','ru','training','base','dexCap','bonusAc','cp','lb','summaryRu','summaryEn','hintRu','hintEn','class','classes','rollMin','rollMax','event','description'];
  const bookRows=this.rows('aetherion_native_entities').sort((a,b)=>Number(a.source_priority??0)-Number(b.source_priority??0)||compare(string(a.entity_key),string(b.entity_key)));
  for(const row of bookRows){
   if(row.admission_status!==undefined&&!['accepted','reference'].includes(string(row.admission_status)))continue;
   const kind=string(row.entity_type) as SrdEntityType;if(!kinds.has(kind))continue;
   const facts=parse(row.aetherion_native_json),taxonomy=parse(row.taxonomy_json);
   if(isHidden(row)||isHidden(facts))continue;
   const bookKey=string(row.entity_key),bookSlug=string(row.slug);
   let key=bookKey;
   if(kind==='armor'&&armorAliases[bookSlug]&&entries.has(`armor:${armorAliases[bookSlug]}`))key=`armor:${armorAliases[bookSlug]}`;
   if(kind==='rule'&&['weapon_mastery','condition','damage_type'].includes(string(taxonomy.l2))){
    const related=`rule_taxonomy:${string(taxonomy.l2)}:${string(taxonomy.l3)}`;
    if(entries.has(related))key=related;
   }
   const existing=entries.get(key),base=existing?.payload??{},effectiveKind=existing?.entityType??kind;
   const en=string(row.name_en)||existing?.nameEn||'',rawRu=string(row.name_ru),ru=bookKey==='rule:light'&&taxonomy.l2==='weapon_property'?'Лёгкое':rawRu;
   const slug=existing?.slug??bookSlug;
   // Preserve old source labels as exact aliases, including the owner's
   // compatibility alias Свет for the weapon property actually named Лёгкое.
   aliases.set(key,[...(aliases.get(key)??[]),existing?.nameEn??'',existing?.nameRu??'',existing?.slug??'',en,rawRu,bookSlug].filter(Boolean));
   const referenceFacts=pick(facts,bookFields);
   if(bookKey==='rule:light'&&taxonomy.l2==='weapon_property')referenceFacts.ru=ru;
   const payload={...base,kind:effectiveKind,slug,nameEn:en,nameRu:ru,referenceOnly:true,referenceKey:bookKey,referenceFacts,bookCitation:pick(parse(row.book_citation_json),['edition','books','status']),taxonomy:pick(taxonomy,['l1','l2','l3'])};
   add(key,effectiveKind,slug,en,ru,payload,string(row.short_hint_ru)||existing?.shortHintRu,string(row.short_hint_en)||existing?.shortHintEn);
  }
  const candidates=[...entries.values()].sort((a,b)=>compare(a.entityType,b.entityType)||compare(a.entityKey,b.entityKey));
  const terms=new Map<string,SrdCandidate[]>();
  for(const candidate of candidates)for(const term of normalizedNames(candidate,aliases.get(candidate.entityKey)??[])){
   if(!terms.has(term))terms.set(term,[]);terms.get(term)!.push(candidate);
  }
  const result={candidates,terms};cache.set(this.db,result);return result;
 }
 lookup(rawQuery:string,locale:NativeRepositoryLocale='ru-RU'):LookupResolution{
  if(!['ru-RU','en-US'].includes(locale))throw new RangeError('Unsupported repository locale');
  if(typeof rawQuery!=='string'||rawQuery.length>512)throw new RangeError('Invalid catalog lookup query');
  const target=extractTargetPhrase(rawQuery),intent=detectIntentDomain(rawQuery);
  if(!target)return resolveCandidatesWithDisambiguation(rawQuery,[],[]);
  const explicitMonster=intent==='monster'||intent==='monster_action';
  const index=this.publicIndex(),visible=(candidate:SrdCandidate)=>explicitMonster||candidate.entityType!=='monster';
  const exact=(index.terms.get(target)??[]).filter(visible);
  const fallbackKeys=new Set<string>();
  if(!exact.length)for(const [term,matches] of index.terms)if(term.startsWith(target)||term.includes(' '+target)||term.includes('-'+target))for(const match of matches)if(visible(match))fallbackKeys.add(match.entityKey);
  const fallback=exact.length?[]:index.candidates.filter(candidate=>fallbackKeys.has(candidate.entityKey)).slice(0,10);
  const localized=(candidate:SrdCandidate):SrdCandidate=>{
   const ru=locale==='ru-RU',descriptionRu=string(candidate.payload.descriptionRu??candidate.payload.summaryRu),descriptionEn=string(candidate.payload.descriptionEn??candidate.payload.summaryEn);
   return {...candidate,payload:{...candidate.payload,displayName:ru?candidate.nameRu||candidate.nameEn:candidate.nameEn,description:ru?descriptionRu||descriptionEn:descriptionEn,translationMissing:ru&&(!candidate.nameRu||!descriptionRu)}};
  };
  return structuredClone(resolveCandidatesWithDisambiguation(rawQuery,exact.map(localized),fallback.map(localized)));
 }
}
