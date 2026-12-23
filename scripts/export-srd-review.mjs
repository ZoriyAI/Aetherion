#!/usr/bin/env node
/** Public, deterministic review projection. No database writes or raw source export. */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import Database from 'better-sqlite3';
import {SrdCatalogService} from '../src/srd-catalog/catalog-service.ts';
import {UnifiedSrdCatalogService} from '../src/srd-unified/catalog-service.ts';
import {assertCanonicalBooksIntegrity} from '../src/srd-adapter/books-integrity.ts';
import {ALLOWED_SOURCES} from '../src/srd-unified/schema.ts';

const compare = (a,b) => a < b ? -1 : a > b ? 1 : 0;
const require = createRequire(import.meta.url);
const hash = value => createHash('sha256').update(value).digest('hex');
export function stableJson(value) {
  const ordered = item => Array.isArray(item) ? item.map(ordered) : item !== null && typeof item === 'object'
    ? Object.fromEntries(Object.keys(item).sort(compare).map(key => [key,ordered(item[key])])) : item;
  return JSON.stringify(ordered(value));
}
const jsonFile = value => `${stableJson(value)}\n`;
const jsonLines = rows => rows.map(jsonFile).join('');
const withHash = record => ({...record,content_sha256:hash(stableJson(record))});
const parse = text => JSON.parse(text);
const digestOrNull = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value) ? value : null;

// A structural denylist removes storage envelopes, not game saving throws or dice
// commands described by rules. Unknown domain mechanics are otherwise retained.
const blocked = new Set(['raw','rawjson','upstream','provenance','sources','sourceurl','url','uri',
  'path','filepath','filename','sourcefile','sourcepath','localpath','private','privatetext','privatedata','privatenotes','booktext',
  'saves','savegame','savegames','savelog','logs','log','command','commands','prompt','prompts',
  'apikey','token','secret','password','credential','credentials','localkey','localkeys',
  'constructor','prototype','proto']);
const keyToken = value => value.replace(/[^a-z0-9]/gi,'').toLowerCase();
const unsafeText = /(?:file|plugin|app):\/\/|https?:\/\/|(?:^|[\s"'(])(?:\/(?:home|tmp|root|var|etc|mnt|media|Users|data|private|srv|opt)\/|~\/|[A-Za-z]:[\\/]|\\\\)|-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,})\b|\b(?:api[_-]?key|access[_-]?token|password)\s*[:=]|\b(?:curl|wget|sudo|ssh|bash|powershell)\s+(?:--|https?:|\/|-[a-z])/i;
function publicText(value) {
  if (typeof value !== 'string' || unsafeText.test(value)) throw new Error('PUBLIC_EXPORT_UNSAFE_TEXT');
  return value;
}
export function publicMechanics(value) {
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('PUBLIC_EXPORT_NONFINITE_NUMBER');
    return value;
  }
  if (typeof value === 'string') return publicText(value);
  if (Array.isArray(value)) return value.map(publicMechanics);
  if (typeof value !== 'object') throw new Error('PUBLIC_EXPORT_INVALID_JSON_VALUE');
  return Object.fromEntries(Object.entries(value).filter(([key]) => !blocked.has(keyToken(key)))
    .map(([key,entry]) => [publicText(key),publicMechanics(entry)]));
}

/** Only document identity, public provider, PDF page and immutable hashes survive.
 * Source envelopes may contain private paths or whole upstream records; none are
 * copied, nor are raw/upstream branches traversed to discover provenance.
 */
export function compactSources(provenance) {
  const result = [];
  const document = value => typeof value === 'string' && /^(?:srd-(?:2024|5\.2(?:\.1)?)|errata-2025)$/.test(value) ? value : null;
  function visit(value, identity = {}, depth = 0) {
    if (!value || typeof value !== 'object' || depth > 12) return;
    if (Array.isArray(value)) { for (const item of value) visit(item,identity,depth+1); return; }
    const sourceId = ALLOWED_SOURCES.includes(value.sourceId) ? value.sourceId : identity.sourceId ?? null;
    const sourceDocument = document(value.sourceDocument) ?? identity.sourceDocument ?? null;
    const license = value.license === 'CC-BY-4.0' ? value.license : identity.license ?? null;
    const next = {sourceId,sourceDocument,license};
    const page = [value.sourcePage,value.page,value.pdfPage].find(n => Number.isSafeInteger(n) && n > 0 && n <= 10000) ?? null;
    const pdfSha256 = [value.sourcePdfSha256,value.pdfSha256].map(digestOrNull).find(Boolean) ?? null;
    const commit = [value.commit,value.sourceCommit,value.revision].find(v => typeof v === 'string' && /^[a-f0-9]{40}$/.test(v)) ?? null;
    if ((sourceId || sourceDocument) && (page || pdfSha256 || commit || value.sourceId || value.sourceDocument))
      result.push({...next,page,pdfSha256,commit,...(sourceId==='foundry-srd-5.2.1' && value.providerMetadata===true &&
        /^[a-z0-9-]+\/[a-z0-9-]+\.yml$/.test(value.sourceFile) && digestOrNull(value.sourceSha256)
        ? {providerMetadata:true,sourceFile:value.sourceFile,sourceSha256:value.sourceSha256} : {})});
    for (const key of ['evidence','details','citation','armorTiming','castingTimeCorrection'])
      if (Object.hasOwn(value,key)) visit(value[key],next,depth+1);
  }
  for (const entry of Object.values(provenance?._sources ?? {})) visit(entry);
  visit(provenance?.details);
  // Direct provenance is supported for reviewed seed and future compact sources.
  visit(provenance);
  const unique = new Map(result.map(entry => [stableJson(entry),entry]));
  return [...unique].sort(([a],[b]) => compare(a,b)).map(([,entry]) => entry);
}

export function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  // Quote is not enough: spreadsheet engines evaluate quoted formula cells too.
  if (/^[\s\u0000-\u001f\u007f\ufeff]*[=+@-]/u.test(text) || /^[\t\r\n]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"','""')}"`;
}
const nativeIdentity = entity => `${entity.domain === 'rule_taxonomy' ? entity.category : entity.domain}:${entity.slug}`;
function admission(native) {
  if (!native) return {status:'reference',issues:['NO_NATIVE_CONTRACT'],nativeIndexPresent:false};
  const issues = parse(native.issues_json);
  if (!['accepted','reference','rejected'].includes(native.status) || !Array.isArray(issues) || issues.some(code => typeof code !== 'string' || !/^[-A-Z0-9_]+$/.test(code)))
    throw new Error('PUBLIC_EXPORT_INVALID_ADMISSION');
  return {status:native.status,issues,nativeIndexPresent:true};
}
const metaOf = (db,table) => Object.fromEntries(db.prepare(`SELECT key,value FROM ${table}`).all().map(row => [row.key,row.value]));
function inspectSnapshot(filename) {
  const db = new Database(filename,{readonly:true,fileMustExist:true});
  db.pragma('query_only = ON');
  db.pragma('temp_store = MEMORY');
  try {
    db.exec('BEGIN');
    const syncMeta = metaOf(db,'sync_meta'), unifiedMeta = metaOf(db,'unified_meta');
    const integrity = {};
    for (const [key,Reader] of [['catalog',SrdCatalogService],['unified',UnifiedSrdCatalogService]]) {
      const service = new Reader(filename);
      try { integrity[key] = service.assertCatalogIntegrity(); } finally { service.close(); }
    }
    if (integrity.catalog.snapshotSha256 !== syncMeta.snapshotSha256 || integrity.unified.snapshotSha256 !== unifiedMeta.snapshotSha256)
      throw new Error('PUBLIC_EXPORT_SNAPSHOT_CHANGED_DURING_VALIDATION');
    const booksIntegrity = assertCanonicalBooksIntegrity(db);
    const entities = db.prepare('SELECT * FROM entities WHERE active=1 ORDER BY entity_key').all();
    const native = db.prepare('SELECT kind,slug,status,issues_json,content_hash FROM srd_native WHERE active=1 ORDER BY kind,slug').all();
    const sourceHashes = db.prepare('SELECT entity_type,slug,content_sha256 FROM catalog_sync_rows WHERE active=1 ORDER BY entity_type,slug').all();
    // Explicit column projection: private payload/raw/citation columns never leave SQLite.
    const books = db.prepare(`SELECT entity_key,entity_type,slug,name_en,name_ru,short_hint_en,short_hint_ru,
      taxonomy_json,admission_status,content_hash FROM aetherion_native_entities
      WHERE source_system='canonical-books-2024' ORDER BY entity_key`).all();
    return {entities,native,sourceHashes,books,integrity,booksIntegrity,syncMeta,unifiedMeta};
  } finally { if (db.inTransaction) db.exec('ROLLBACK'); db.close(); }
}

const ATTRIBUTION = `# Attribution / Указание авторства\n\nRussian translation material adapted from OmnisGM (https://rules.omnisgm.com), © 2026 Petr Radilov (OmnisGM), CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Source https://github.com/OmnisGM-App/OmnisGM-Rules/tree/2cf24d2cf27df4023344acd1ea4d46c726a87d12/src/dnd/srd-5.2. Changes include terminology review, shortened descriptions, bilingual mapping and indexing. This is a community translation.\n\nAdditional habitat metadata adapted from Foundry VTT D&D 5e contributors, https://github.com/foundryvtt/dnd5e/tree/359dd386e39993bcdd79b210155a70355ca0fcf5/packs/_source/actors24. Only records marked 2024 and CC-BY-4.0 were used. Environments are normalized metadata for encounter selection, not a printed SRD rule. No images or application code included.\n\nThis work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.\n\nWhere SRD 5.2 material is used, this work includes material from the System Reference Document 5.2 ("SRD 5.2") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. SRD 5.2 is licensed under the Creative Commons Attribution 4.0 International License.\n\nРусский перевод SRD 5.2.1 / 5.1: © 2026 Petr Radilov (OmnisGM), https://rules.omnisgm.com/, CC BY 4.0. Перевод, преобразование Markdown и организация исходного корпуса — OmnisGM. Проверенные дополнительные аннотации и преобразования структуры — Aetherion. Сохранение атрибуции не означает официального одобрения.\n\nДанные адаптированы в структурированные карточки: изменены формат, классификация и аннотации. Пустая аннотация означает отсутствие текста в выбранном снимке. Канонические 110 карточек экспортированы отдельной справкой по разрешённым полям без текстов книг, исходных payload и закрытых ссылок; лицензия SRD не распространяется автоматически на отсутствующие в SRD материалы.\n`;
const README = `# Публичный каталог для проверки архитектором\n\nНачните с index.csv: он содержит имена на русском и английском, классификацию, статус допуска, файл и номер строки JSONL. CSV записан в UTF-8 с BOM; опасные начала ячеек экранированы апострофом. В JSONL сохранён исходный текст значений.\n\nentities.<домен>.jsonl содержит каждую активную запись словаря, обе аннотации, всю публичную механическую структуру и компактные источники/страницы. Категории rule_taxonomy (class, class_feature, species и другие) являются справкой; наличие текста не означает исполнительный контракт. admission.status передаёт accepted/reference/rejected из native, а nativeIndexPresent отличает существующее решение от отсутствующего контракта. Accepted означает допуск нормализованных метаданных, а не включение эффекта и не приёмку полного движка.\n\nnative-quarantine.jsonl перечисляет записи без accepted, а также расхождения множеств entities и active native. membership=both означает наличие в обоих индексах, native_only — отсутствие в публичном словаре, entity_only — отсутствие native-контракта. Canonical 110 находятся отдельно в canonical-reference.jsonl и всегда остаются reference. Их закрытые источники, raw и payload не включены.\n\ncontent_sha256 каждой строки — SHA-256 канонического UTF-8 JSON этой публичной строки без самого поля content_sha256; ключи объектов сортируются, порядок массивов сохраняется. catalog_content_sha256/native_content_sha256/source_content_sha256 при наличии — хеши соответствующих исходных записей, а не хеш публичного JSON. Manifest содержит версии, счётчики и хеши файлов; SHA256SUMS проверяет все остальные файлы, включая manifest. Дата экспорта и пути машины намеренно отсутствуют для воспроизводимости.\n\nИсходная БД открывается только для чтения; до выгрузки проходят обе штатные integrity-проверки и отдельная проверка 110 эталонных карточек. Это проверка снимка и границы экспорта, не доказательство полноты SRD или игровая приёмка.\n`;

export function exportSrdReview(databaseFile, outputDirectory) {
  if (typeof databaseFile !== 'string' || !databaseFile || typeof outputDirectory !== 'string' || !outputDirectory)
    throw new Error('PUBLIC_EXPORT_ARGUMENTS_REQUIRED');
  const output = path.resolve(outputDirectory);
  if (fs.lstatSync(output,{throwIfNoEntry:false})) throw new Error('PUBLIC_EXPORT_NEW_DIRECTORY_REQUIRED');
  const snapshot = inspectSnapshot(path.resolve(databaseFile));
  const native = new Map(snapshot.native.map(row => [`${row.kind}:${row.slug}`,row]));
  const sourceHashes = new Map(snapshot.sourceHashes.map(row => [`${row.entity_type}:${row.slug}`,row.content_sha256]));
  const represented = new Set(), records = [], groups = new Map();
  for (const row of snapshot.entities) {
    const identity = nativeIdentity(row), decision = native.get(identity);
    represented.add(identity);
    const record = withHash({
      entityKey:publicText(row.entity_key),domain:row.domain,slug:row.slug,
      nameEn:publicText(row.name_en),nameRu:publicText(row.name_ru),
      descriptionEn:publicText(row.desc_en),descriptionRu:publicText(row.desc_ru),
      category:row.category,subcategory:row.subcategory,tags:publicMechanics(parse(row.tags_json)),
      costCp:row.cost_cp,weightLb:row.weight_lb,cr:row.cr,rarity:row.rarity,
      environments:publicMechanics(row.environments_csv.split(',').filter(Boolean)),
      license:row.license,rulesetTier:row.ruleset_tier,
      mechanics:publicMechanics(parse(row.mechanics_json)),admission:admission(decision),
      provenance:compactSources(parse(row.provenance_json)),
      catalog_content_sha256:digestOrNull(sourceHashes.get(identity)),
      native_content_sha256:digestOrNull(decision?.content_hash),
    });
    records.push(record);
    const group = groups.get(row.domain) ?? []; group.push(record); groups.set(row.domain,group);
  }
  const quarantine = [];
  for (const row of snapshot.native) {
    const present = represented.has(`${row.kind}:${row.slug}`);
    if (row.status === 'accepted' && present) continue;
    quarantine.push(withHash({kind:row.kind,slug:row.slug,membership:present?'both':'native_only',
      entityPresent:present,nativeIndexPresent:true,status:admission(row).status,issues:admission(row).issues,
      reasons:[...(!present?['NOT_IN_PUBLIC_ENTITIES']:[]),...(row.status!=='accepted'?['NOT_ACCEPTED']:[])],
      native_content_sha256:digestOrNull(row.content_hash)}));
  }
  for (const row of records.filter(record => !record.admission.nativeIndexPresent))
    quarantine.push(withHash({kind:row.domain==='rule_taxonomy'?row.category:row.domain,slug:row.slug,
      membership:'entity_only',entityPresent:true,nativeIndexPresent:false,status:'reference',
      issues:row.admission.issues,reasons:['NO_NATIVE_CONTRACT'],native_content_sha256:null}));
  quarantine.sort((a,b) => compare(`${a.kind}:${a.slug}`,`${b.kind}:${b.slug}`));
  const canonical = snapshot.books.map(row => withHash({entityKey:publicText(row.entity_key),
    domain:publicText(row.entity_type),slug:publicText(row.slug),nameEn:publicText(row.name_en),nameRu:publicText(row.name_ru),
    descriptionEn:publicText(row.short_hint_en),descriptionRu:publicText(row.short_hint_ru),
    taxonomy:Object.fromEntries(['l1','l2','l3'].flatMap(key => {
      const value = parse(row.taxonomy_json)[key]; return typeof value==='string'?[[key,publicText(value)]]:[];
    })),admission:{status:'reference',issues:['IMMUTABLE_REFERENCE_ONLY']},
    source_content_sha256:digestOrNull(row.content_hash)}));
  const files = new Map([['ATTRIBUTION.md',ATTRIBUTION],['README-RU.md',README],
    ['native-quarantine.jsonl',jsonLines(quarantine)],['canonical-reference.jsonl',jsonLines(canonical)]]);
  const index = [['entity_key','domain','category','subcategory','name_ru','name_en','status','native_index_present',
    'cost_cp','weight_lb','cr','rarity','tags','environments','record_file','record_line','content_sha256']];
  for (const [domain,rows] of [...groups].sort(([a],[b]) => compare(a,b))) {
    if (!/^[a-z_]+$/.test(domain)) throw new Error('PUBLIC_EXPORT_INVALID_DOMAIN');
    const filename = `entities.${domain}.jsonl`; files.set(filename,jsonLines(rows));
    rows.forEach((row,i) => index.push([row.entityKey,row.domain,row.category,row.subcategory,row.nameRu,row.nameEn,
      row.admission.status,row.admission.nativeIndexPresent,row.costCp,row.weightLb,row.cr,row.rarity,
      row.tags.join(' | '),row.environments.join(' | '),filename,i+1,row.content_sha256]));
  }
  files.set('index.csv','\ufeff'+index.map(row => row.map(csvCell).join(',')).join('\r\n')+'\r\n');
  const statusCounts = records.reduce((counts,row) => {counts[row.admission.status]++;return counts;},{accepted:0,reference:0,rejected:0});
  const packageVersion = parse(fs.readFileSync(new URL('../package.json',import.meta.url),'utf8')).version;
  const manifest = {schemaVersion:1,exporterVersion:1,applicationVersion:packageVersion,
    betterSqlite3Version:require('better-sqlite3/package.json').version,
    srdVersion:snapshot.integrity.catalog.srdVersion,catalogSchemaVersion:snapshot.syncMeta.schemaVersion ?? null,
    unifiedSchemaVersion:snapshot.unifiedMeta.schemaVersion ?? null,license:'CC-BY-4.0',
    licenseScope:'SRD entity files; canonical-reference metadata is a separate reference-only projection, not a grant to redistribute books.',
    catalogSnapshotSha256:snapshot.integrity.catalog.snapshotSha256,unifiedSnapshotSha256:snapshot.integrity.unified.snapshotSha256,
    nativeSnapshotSha256:digestOrNull(snapshot.syncMeta.nativeSha256),canonicalSourceSha256:snapshot.booksIntegrity.sourceSha256,
    counts:{entities:records.length,activeNative:snapshot.native.length,canonicalReference:canonical.length,
      quarantine:quarantine.length,quarantineByMembership:quarantine.reduce((counts,row)=>{
        counts[row.membership]=(counts[row.membership]??0)+1;return counts;
      },{}),byDomain:Object.fromEntries([...groups].map(([domain,rows])=>[domain,rows.length])),
      admission:statusCounts,missingNameRu:records.filter(row=>!row.nameRu.trim()).length,
      missingDescriptionRu:records.filter(row=>!row.descriptionRu.trim()).length,
      missingDescriptionEn:records.filter(row=>!row.descriptionEn.trim()).length},
    integrity:{catalog:true,unified:true,canonicalReferences:true},coverage:'loaded_records_only',
    completeSrdCoverageVerified:snapshot.unifiedMeta.completeSrdCoverageVerified==='true',
    files:Object.fromEntries([...files].sort(([a],[b])=>compare(a,b)).map(([filename,text])=>[filename,{bytes:Buffer.byteLength(text),sha256:hash(text)}]))};
  files.set('manifest.json',jsonFile(manifest));
  files.set('SHA256SUMS',[...files].sort(([a],[b])=>compare(a,b)).map(([filename,text])=>`${hash(text)}  ${filename}\n`).join(''));
  // All public content is prepared and checked before the new output directory
  // is created. A write failure leaves retained evidence, never cleanup/deletion.
  for (const [filename,text] of files) {
    if (filename.endsWith('.jsonl') || filename==='manifest.json') publicText(text);
  }
  fs.mkdirSync(output);
  for (const [filename,text] of [...files].sort(([a],[b])=>compare(a,b)))
    fs.writeFileSync(path.join(output,filename),text,{flag:'wx',mode:0o644});
  return manifest;
}

export function main(argv = process.argv.slice(2)) {
  if (argv.length !== 2) throw new Error('Usage: node scripts/export-srd-review.mjs <db> <new-out-dir>');
  const result = exportSrdReview(argv[0],argv[1]);
  console.log(JSON.stringify({status:'ok',schemaVersion:result.schemaVersion,counts:result.counts}));
  return result;
}
if (process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try { main(); } catch (error) {
    // Native driver errors may contain filenames or SQL; never echo them into a
    // public handoff. Detailed assertions remain available to local callers.
    const code = /^PUBLIC_EXPORT_[A-Z_]+$/.test(error.message) ? error.message : 'PUBLIC_EXPORT_FAILED';
    console.error(JSON.stringify({status:'error',code})); process.exitCode=1;
  }
}
