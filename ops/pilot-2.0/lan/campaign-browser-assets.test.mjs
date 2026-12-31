import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile} from 'node:fs/promises';
import {networkInterfaces,tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {http,unusedPort,startPreview,stopPreview} from './campaign-probe.mjs';

const network=Object.entries(networkInterfaces()).find(([,rows])=>
  rows.filter(r=>r.family==='IPv4'&&!r.internal).length===1
  && rows.some(r=>r.family==='IPv4'&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(r.address)));

test('campaign browser serves shared hero modules used by forms and sheets',{skip:!network},async()=>{
  const [nic,rows]=network,address=rows.find(r=>r.family==='IPv4').address;
  const root=await mkdtemp(join(tmpdir(),'aetherion-browser-assets-')),home=join(root,'distribution');
  await mkdir(home,{recursive:true});
  const port=await unusedPort(address),origin='http://'+address+':'+port;
  const entry=fileURLToPath(new URL('./preview.mjs',import.meta.url));
  const client=fileURLToPath(new URL('../../../pilot-v2/mobile-shell/src/browser/',import.meta.url));
  let child;
  try {
    child=await startPreview(process.execPath,[entry,home,join(root,'samples'),nic,'0'.repeat(64)],
      {...process.env,AETHERION_CAMPAIGN:'1',AETHERION_PREVIEW_PORT:String(port)},origin,join(root,'server.log'));
    for(const name of ['hero-guide.mjs','hero-feature-names.mjs','campaign-bardic.mjs','campaign-combat-effects.mjs','campaign-creation-draft.mjs','campaign-roster-sources.mjs']) {
      const response=await http(origin+'/client/'+name);
      assert.equal(response.status,200,name);
      assert.equal(response.text,await readFile(join(client,name),'utf8'),name);
    }
  } finally {await stopPreview(child);}
});
