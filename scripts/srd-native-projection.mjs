import {reviewedMonster,excludedItems} from '../src/srd-catalog/book-corrections.ts'
import {toNative} from '../src/srd-adapter/combat-contract-gate.ts'
import {toNativeEquipment} from '../src/srd-adapter/equipment.ts'
import {nativeContentHash,nativeDigest,verifyNativeIndex} from '../src/srd-catalog/native-index.ts'
const compare=(a,b)=>a<b?-1:a>b?1:0
const increment=(bucket,key)=>{bucket[key]=(bucket[key]??0)+1}
const omitSource=(k,v)=>['raw','provenance','upstream'].includes(k)?undefined:v
const outside=new Set(['magic_item','weapon_mastery','condition','damage_type'])
function decide(row,lookup){
 if(row.kind==='magic_item'&&excludedItems.has(row.slug))return {status:'rejected',issues:['BOOK_MELEE_ONLY']}
 if(outside.has(row.kind))return {status:'reference',issues:['NO_NATIVE_CONTRACT']}
 if(['weapon','armor','gear'].includes(row.kind))return toNativeEquipment({...row,nameRu:lookup(row)?.name??null})
 return toNative(row.kind==='monster'?reviewedMonster(row):row)
}

// All decisions are made before opening a writable DB. A missing contract may keep a licensed
// reference in the dictionary, never a partial executable value in the native index.
export function compileNative(payload,lookup,snapshotSha256,{rawRows}={}){
 const records=Object.values(payload).flat().sort((a,b)=>compare(a.kind,b.kind)||compare(a.slug,b.slug))
 const rows=[],nonAdmitted=[],corrections=[],byKind={},byIssue={}
 const totals={rows:records.length,accepted:0,reference:0,rejected:0,outsideScope:0}
 for(const row of records){
  const {kind,slug}=row
  const {status,value,issues=[]}=decide(row,lookup)
  if(!['reference','rejected','accepted'].includes(status)||!!value!==(status==='accepted')||
     (status==='accepted'?issues.length:!issues.length)||issues.some(code=>!/^[-A-Z0-9_]+$/.test(code)))
   throw new Error('Malformed native gate decision for '+kind+':'+slug)
  const group=byKind[kind]??={accepted:0,reference:0,rejected:0}
  group[status]++;totals[status]++
  if(outside.has(kind))totals.outsideScope++
  else if(!value){
   for(const code of issues)increment(byIssue,code)
   const fields=kind==='spell'?{castingTime:row.castingTime,range:row.range,duration:row.duration}:
    kind==='monster'?{actions:row.actions.map(a=>a.name),speeds:row.speeds}:{}
   nonAdmitted.push({kind,slug,status,issues,...fields})
  }
  if(row.provenance?.castingTimeCorrection)corrections.push({slug,...row.provenance.castingTimeCorrection})
  const source=row.provenance?.upstream??rawRows?.get(kind+':'+slug)??row
  const projected={kind,slug,status,issues_json:JSON.stringify(issues),value_json:value?JSON.stringify(value,omitSource):null,raw_json:JSON.stringify(source)}
  rows.push({...projected,content_hash:nativeContentHash(projected)})
 }
 const nativeSha256=nativeDigest(rows)
 const summary={...totals,withinScope:records.length-totals.outsideScope,notAdmitted:nonAdmitted.length,
  byKind,byIssue,nativeSha256,correctedCastingTimes:corrections.length}
 return {rows,summary,report:{source:'SRD 5.2 / 5.2.1, Wizards of the Coast, CC BY 4.0, adapted by Aetherion; https://www.dndbeyond.com/srd https://creativecommons.org/licenses/by/4.0/',snapshotSha256,
  scope:'Normalized metadata only. No implicit action or effect activation. Non-admitted includes reference and rejected in supported domains.',summary,corrections,nonAdmitted}}
}
export function writeNativeIndex(db,{rows,summary}){
 db.exec(`CREATE TABLE IF NOT EXISTS srd_native(
 kind TEXT NOT NULL, slug TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('accepted','reference','rejected')),
 raw_json TEXT NOT NULL CHECK(json_valid(raw_json)),content_hash TEXT NOT NULL CHECK(length(content_hash)=64),
 issues_json TEXT NOT NULL CHECK(json_valid(issues_json)), value_json TEXT, active INTEGER NOT NULL CHECK(active IN (0,1)),
 CHECK((status='accepted' AND value_json IS NOT NULL AND json_valid(value_json) AND json_type(value_json)='object') OR (status<>'accepted' AND value_json IS NULL)),
 PRIMARY KEY(kind,slug)) STRICT`)
 const columns=new Set(db.pragma('table_info(srd_native)').map(c=>c.name))
 if(!columns.has('raw_json'))db.exec("ALTER TABLE srd_native ADD COLUMN raw_json TEXT CHECK(json_valid(raw_json) OR raw_json IS NULL)")
 if(!columns.has('content_hash'))db.exec("ALTER TABLE srd_native ADD COLUMN content_hash TEXT")
 let changed=0
 const insert=db.prepare(`INSERT INTO srd_native(kind,slug,status,issues_json,value_json,raw_json,content_hash,active)
 VALUES(@kind,@slug,@status,@issues_json,@value_json,@raw_json,@content_hash,1) ON CONFLICT(kind,slug) DO UPDATE SET
 status=excluded.status,issues_json=excluded.issues_json,value_json=excluded.value_json,raw_json=excluded.raw_json,content_hash=excluded.content_hash,active=1
 WHERE active=0 OR content_hash IS NOT excluded.content_hash OR raw_json IS NOT excluded.raw_json OR status<>excluded.status OR issues_json<>excluded.issues_json OR value_json IS NOT excluded.value_json`)
 for(const row of rows)changed+=insert.run(row).changes
 changed+=db.prepare(`UPDATE srd_native AS n SET active=0 WHERE active=1 AND NOT EXISTS
  (SELECT 1 FROM catalog_sync_rows WHERE active=1 AND entity_type=n.kind AND slug=n.slug)`).run().changes
 verifyNativeIndex(db,summary.nativeSha256,rows.length)
 return changed
}
