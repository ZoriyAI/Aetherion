import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
export function nativeTestDb(){
 const explicit=process.env.AETHERION_NATIVE_TEST_DB??process.env.AETHERION_SRD_TEST_DB
 if(explicit)return explicit
 const dir=mkdtempSync(join(tmpdir(),'aetherion-native-proof-'))
 execFileSync(process.execPath,['scripts/sync-srd-2024.mjs','--source=seed','--out='+dir])
 return join(dir,'aetherion-srd-2024.sqlite')
}
