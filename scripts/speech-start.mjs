import {readFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const configPath=process.env.AETHERION_SPEECH_CONFIG||fileURLToPath(new URL('../.local/voice-runtime.json',import.meta.url));
const c=JSON.parse(await readFile(configPath,'utf8'));
const args=[fileURLToPath(new URL('./speech-worker.py',import.meta.url)),'--tts-ru',c.ttsRu,'--stt',c.stt,'--port',String(c.port),'--threads',String(c.threads)];if(c.ttsEn)args.push('--tts-en',c.ttsEn);
if(c.sttDevice)args.push('--stt-device',c.sttDevice);if(c.cudaMemoryMiB)args.push('--cuda-memory-mib',String(c.cudaMemoryMiB));
if(Object.hasOwn(c,'sttProfile')){
  if(!['standard','turbo-stream','accurate-cpu'].includes(c.sttProfile))throw Error('Invalid sttProfile');
  args.push('--stt-profile',c.sttProfile);
}
if(c.sttWarmup)args.push('--stt-warmup');
const env={...process.env,PYTHONDONTWRITEBYTECODE:'1',HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1'};
if(c.cudaVisibleDevices)env.CUDA_VISIBLE_DEVICES=c.cudaVisibleDevices;
const child=spawn(c.python,args,{stdio:'inherit',cwd:fileURLToPath(new URL('..',import.meta.url)),env});
child.on('error',error=>{console.error(error.message);process.exitCode=1});child.on('exit',code=>{process.exitCode=code||0});
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>child.kill(signal));
