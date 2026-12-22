import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const forbidden = /\b(?:TODO|FIXME|simplified|averageDamage|avgDamage)\b|\bMath\s*\.\s*random\b/i;
let scanned = 0;
for (const dir of ['engine','packages/rules-engine','src']) {
 const base = resolve(root,dir);
 for (const name of readdirSync(base,{recursive:true})) {
  if (!name.endsWith('.ts')) continue;
  scanned++;
  readFileSync(resolve(base,name),'utf8').split('\n').forEach((line,i)=>{
   if (forbidden.test(line)) {
    console.error(dir + '/' + name + ':' + (i + 1),line);
    process.exitCode = 1;
   }
  });
 }
}
console.log('Rules source scan, TypeScript files:',scanned);
if (!scanned) process.exitCode = 1;
