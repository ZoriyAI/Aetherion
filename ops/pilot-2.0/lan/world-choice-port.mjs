// Internal operator adapter. The browser cannot set the executable, credentials, mode or decision endpoint.
import {execFile} from 'node:child_process';
import {isAbsolute} from 'node:path';
import {jvmEnvironment} from './boundary.mjs';

/** Starts no JVM and requests no alternate text when world advice is unavailable or disabled. */
export function worldChoicePort(home,source=process.env,run=execFile) {
  const config=source.AETHERION_JEV_CONFIG, mode=source.AETHERION_JEV_WORLD_MODE??'advise';
  if(!config || !isAbsolute(config) || !['observe','advise'].includes(mode))return undefined;
  const env={...jvmEnvironment(source),AETHERION_JEV_CONFIG:config,AETHERION_JEV_WORLD_MODE:mode};
  return async (input,signal)=>{
    signal.throwIfAborted();
    const payload=JSON.stringify(input);
    if(Buffer.byteLength(payload)>32768)return null;
    const result=await new Promise(resolve=>{
      const child=run('/bin/bash',['bin/server-app','--world-choice'],
        {cwd:home,env,timeout:8000,signal,maxBuffer:8192},(error,out)=>{
          if(error)return resolve(null);
          try {resolve(JSON.parse(out));}catch{resolve(null);}
        });
      child.stdin.on('error',()=>resolve(null));
      child.stdin.end(payload);
    });
    signal.throwIfAborted();
    return result;
  };
}
