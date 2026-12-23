import type Database from 'better-sqlite3'

/** Additive DDL for the first catalog revision. Only static single-statement
 * tables and indexes are allowed. A conflicting definition needs a migration. */
export function installCampaignSchema(db:Database.Database,ddl:string){
 const get=db.prepare('SELECT type,sql FROM sqlite_schema WHERE name=? COLLATE NOCASE')
 const normalize=(sql:string)=>sql.trim().replace(/\s+/g,' ')
 db.transaction(()=>{
  for(const sql of ddl.split(';').map(s=>s.trim()).filter(Boolean)){
   const match=/^CREATE (TABLE|INDEX) ([a-z_]+)\b/.exec(sql)
   if(!match)throw Error('Unexpected catalog DDL')
   const [,kind,name]=match
   const current=get.get(name) as {type:string;sql:string}|undefined
   if(!current)db.exec(sql)
   else if(current.type!==kind.toLowerCase()||normalize(current.sql)!==normalize(sql))throw Error('campaign catalog schema conflict: '+name)
  }
 })()
}
