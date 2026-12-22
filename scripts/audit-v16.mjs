/** Pins for the supplied v16 package. A checkout can reproduce the engine tests without the private design archive. */
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
const root=fileURLToPath(new URL('../',import.meta.url))
const digest=file=>createHash('sha256').update(readFileSync(file)).digest('hex')
const pins={
 'engine/shared_phone_table_orchestrator_v16.ts':'2fcebed165629c5aeba4f192c25b70332eb434a5846a8e135cf10ba8a3614c63',
 'scripts/v16_verify_ts_orchestrator.mjs':'a04b762f538ece7fecbe47f01cc8323a3b99309fa9f41186a0fd200d70f4b780'
}
for(const [file,expected] of Object.entries(pins))assert.equal(digest(resolve(root,file)),expected,file)
execFileSync(process.execPath,['scripts/v16_verify_ts_orchestrator.mjs'],{cwd:root,stdio:'inherit'})
if(!process.argv.includes('--public-only')){
 const kit=resolve(process.env.AETHERION_KIT_V16??resolve(root,'.local/alpha3/v16/aetherion_pilot_master_kit_v16'))
 const manifest=resolve(kit,'manifest.json')
 assert.equal(digest(manifest),'32d627c2750e955a7b008683563a5a951dfa0e5e4a8b6b3698553673fa5c1737')
 const data=JSON.parse(readFileSync(manifest,'utf8'))
 assert.equal(data.version,'v16');assert.equal(data.files.length,57)
 for(const {path,sha256} of data.files)assert.equal(digest(resolve(kit,path)),sha256,path)
 console.log('Master Kit v16 manifest verified, 57 of 57 files')
}
