import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const root=new URL('../../../',import.meta.url);
const manifestPath=new URL('campaign.webmanifest',import.meta.url);
const htmlPath=new URL('pilot-v2/mobile-shell/src/browser/campaign.html',root);
const pngSize=bytes=>{
  assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  return [bytes.readUInt32BE(16),bytes.readUInt32BE(20)];
};

test('standalone identity and launch route stay stable without session material in URLs',async()=>{
  const manifest=JSON.parse(await readFile(manifestPath,'utf8'));
  assert.equal(manifest.id,'/campaign');assert.equal(manifest.start_url,'/campaign');
  assert.equal(manifest.scope,'/');assert.equal(manifest.display,'standalone');
  for (const value of [manifest.id,manifest.start_url,manifest.scope,...manifest.icons.map(icon=>icon.src)]) {
    const url=new URL(value,'https://table.example');
    assert.equal(url.origin,'https://table.example');assert.equal(url.search,'');assert.equal(url.hash,'');
    assert.equal(url.username,'');assert.equal(url.password,'');
  }
  assert.equal(new URL(manifest.start_url,'https://table.example').pathname,'/campaign');
});

test('Apple tags, authenticated manifest and safe-area viewport are present in the actual entry HTML',async()=>{
  const html=await readFile(htmlPath,'utf8');
  assert.match(html,/<meta name="viewport" content="[^"]*viewport-fit=cover/);
  assert.match(html,/<meta name="apple-mobile-web-app-capable" content="yes">/);
  assert.match(html,/<meta name="apple-mobile-web-app-title" content="Aetherion">/);
  assert.match(html,/<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">/);
  assert.match(html,/<link rel="manifest" href="\/campaign.webmanifest" crossorigin="use-credentials">/);
  assert.match(html,/<link rel="apple-touch-icon" sizes="1254x1254" href="\/art\/aetherion-app.png">/);
  assert.ok(!html.includes('serviceWorker'));
  assert.match(html,/<script type="module" src="\/client\/campaign.mjs"><\/script>/);
});

test('declared Home Screen icons are real opaque square PNGs at their declared sizes',async()=>{
  const manifest=JSON.parse(await readFile(manifestPath,'utf8'));
  for (const icon of manifest.icons) {
    const bytes=await readFile(new URL('.'+icon.src,import.meta.url));
    assert.equal(pngSize(bytes).join('x'),icon.sizes);
    assert.equal(icon.purpose,'any maskable');assert.equal(icon.type,'image/png');
    assert.equal(bytes[25],2,'RGB PNG: no transparent mask or pre-rounded corners');
  }
  const apple=await readFile(new URL('art/aetherion-app.png',import.meta.url));
  assert.deepEqual(pngSize(apple),[1254,1254]);assert.equal(apple[25],2);
});
