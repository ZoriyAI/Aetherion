// Offline verifier-boundary tests only: no model, STT, JVM, browser or listener.
// Fixtures remain retained under the system temporary directory.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,writeFile,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const script=fileURLToPath(new URL('./campaign-three-webkit.mjs',import.meta.url));
const root=await mkdtemp(join(tmpdir(),'aetherion-webkit-retry-preflight-'));
const distribution=join(root,'distribution'),wav=join(root,'wav');
await mkdir(join(distribution,'bin'),{recursive:true});await mkdir(wav);
await writeFile(join(distribution,'bin/server-app'),'Never executed by preflight.\n');
await writeFile(join(root,'scenario.json'),JSON.stringify({premise:'Изолированная офлайн проверка входов.',heroes:[{name:'А',basis:'BARBARIAN'},{name:'Б',basis:'ROGUE'},{name:'В',basis:'WIZARD'}]}));
await writeFile(join(wav,'phrases.json'),JSON.stringify(['Первая реплика','Вторая реплика','Третья реплика']));
const clip=Buffer.alloc(46);clip.write('RIFF');clip.write('WAVE',8);
for(const i of [0,1,2])await writeFile(join(wav,'mic-'+i+'.wav'),clip);
const args=['--check-inputs','--distribution',distribution,'--scenario-file',join(root,'scenario.json'),'--wav-dir',wav,'--ai-port','1','--ai-model','offline-only','--speech-port','2'];
for(const injected of [false,true])test(injected?'opt-in 503 preflight never executes live services':'normal preflight stays offline',async()=>{
 const output=join(root,injected?'injected-output':'normal-output');
 const result=spawnSync(process.execPath,[script,...args,'--output',output,...(injected?['--retry-third-voice-failures']:[])],{encoding:'utf8',timeout:10000,cwd:tmpdir()});
 assert.equal(result.status,0,result.stderr);assert.deepEqual(JSON.parse(result.stdout),{status:'PASS',scope:'offline inputs only',heroes:3,wavs:3,networkRequests:0});
 await assert.rejects(stat(output),{code:'ENOENT'},'Preflight creates no game/output directory');
});
test('help names the opt-in synthetic retry case',()=>{
 const result=spawnSync(process.execPath,[script,'--help'],{encoding:'utf8',timeout:10000});
 assert.equal(result.status,0);assert.match(result.stdout,/--retry-third-voice-failures/);assert.match(result.stdout,/deterministic STT\/committed SPEAK 503/);
});
