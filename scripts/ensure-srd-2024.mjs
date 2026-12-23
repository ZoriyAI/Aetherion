// A fresh installation uses only the bundled attributed subset. Online imports are always explicit.
import {lstatSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
const root=new URL('../data/srd-2024/',import.meta.url)
if(!process.env.AETHERION_SRD_DB&&!process.env.AETHERION_SRD_SHA256&&!lstatSync(new URL('aetherion-srd-2024.sqlite',root),{throwIfNoEntry:false})){
 const {syncSrd}=await import('./sync-srd-2024.mjs')
 await syncSrd({source:'seed',mode:'full',outDir:fileURLToPath(root)})
}
