import {access,stat} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join,resolve} from 'node:path';
import {chromium} from 'playwright-core';

/** Shared discovery for retained browser proofs; never installs or changes browsers. */
export async function browserExecutablePath(){
 const candidates=[];
 for(const name of ['AETHERION_CHROME','PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH','CHROME_PATH']){
  const path=process.env[name]?.trim();if(path)candidates.push({source:name,path:resolve(path)});
 }
 const rejected=[];
 try{const path=chromium.executablePath();if(path)candidates.push({source:'chromium.executablePath()',path});}
 catch(error){rejected.push({source:'chromium.executablePath()',reason:error.message});}
 const system=process.platform==='darwin'
  ?['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/Applications/Chromium.app/Contents/MacOS/Chromium']
  :process.platform==='win32'
   ?[process.env.PROGRAMFILES,process.env['PROGRAMFILES(X86)'],process.env.LOCALAPPDATA].filter(Boolean).flatMap(base=>[join(base,'Google','Chrome','Application','chrome.exe'),join(base,'Chromium','Application','chrome.exe')])
   :['/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium','/usr/bin/chromium-browser','/opt/google/chrome/chrome','/snap/bin/chromium'];
 candidates.push(...system.map(path=>({source:'system',path})));
 const seen=new Set();
 for(const candidate of candidates){
  if(seen.has(candidate.path))continue;seen.add(candidate.path);
  try{
   if(!(await stat(candidate.path)).isFile())throw new Error('not a regular file');
   await access(candidate.path,constants.X_OK);
   console.info(JSON.stringify({component:'browser-path',outcome:'selected',source:candidate.source,executablePath:candidate.path,rejected}));
   return candidate.path;
  }catch(error){rejected.push({...candidate,reason:error.code||error.message});}
 }
 throw new Error('No executable Chromium browser found. Set AETHERION_CHROME, PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH or CHROME_PATH to an installed browser, or install the matching Playwright Chromium. Checked: '+JSON.stringify(rejected));
}
