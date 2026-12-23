/** Offline replay of a reviewed Open5e source. No network or campaign access. */
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {canonicalCatalogJson} from '../src/srd-catalog/schema.ts'
import {buildSqliteFromCanonical} from './sync-srd-2024.mjs'
import {packBase} from './srd-reviewed-pack.mjs'
const [source,out]=process.argv.slice(2)
if(!source||!out||process.argv.length!==4)throw Error('Usage: npm run srd:reviewed -- <version-with-canonical> <output-directory>')
const read=relative=>JSON.parse(fs.readFileSync(path.join(source,relative),'utf8'))
const bundle=Object.fromEntries(['weapons','armor','gear','magicItems','spells','monsters','taxonomies'].map(key=>[key,read('canonical/'+key+'.json')]))
const hash=createHash('sha256').update(canonicalCatalogJson(bundle)).digest('hex')
if(hash!==packBase||read('manifest.json').snapshotSha256!==packBase)throw Error('Unknown source: do not promote without a new review')
const documents=read('provenance.json')
const doc=documents['srd-2024']
if(doc?.key!=='srd-2024'||doc.publisher?.key!=='wizards-of-the-coast'||!doc.licenses?.some(l=>l.key==='cc-by-40'))throw Error('SRD document identity or license mismatch')
const localeRu=JSON.parse(fs.readFileSync(new URL('../data/srd-2024/locales/ru-RU.json',import.meta.url),'utf8'))
const result=buildSqliteFromCanonical({bundle,outDir:path.resolve(out),sourceMode:'open5e-v2',sourceVersion:'5.2',documents,localeRu,mode:'diff'})
console.log(JSON.stringify(result,null,2))
