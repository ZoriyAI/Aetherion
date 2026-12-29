// Shared scripted-browser controls follow the visible manual roster path.
import assert from 'node:assert/strict';
import {rosterWords} from '../../../pilot-v2/mobile-shell/src/browser/campaign-roster-words.mjs';
export async function manualRoster(page,locale,heroes) {
  await page.getByRole('button',{name:rosterWords[locale].manual,exact:true}).click();
  for(const hero of heroes) {
    await page.locator(`[name=${hero.seat}character]`).fill(hero.character);
    const basis=page.locator(`[name=${hero.seat}basis]`);
    assert.ok(await basis.isVisible(),'The class choice must be visible without expanding details');
    await basis.selectOption(hero.basis);
    assert.equal(await basis.inputValue(),hero.basis);
  }
}
export async function clearChecks(page,name) {
  const checked=page.locator(`[name=${name}]:checked`);
  while(await checked.count()) await checked.first().uncheck();
}

// Operators may restrict isolated proofs to a verified temporary listener range.
export async function unusedPort(address) {
  const {createServer}=await import('node:net');
  const first=Number(process.env.AETHERION_QA_PORT_MIN ?? 0);
  const last=Number(process.env.AETHERION_QA_PORT_MAX ?? first);
  assert.ok(Number.isInteger(first)&&Number.isInteger(last)&&first>=0&&last>=first&&last<=65535,'Invalid QA port range');
  for(let port=first;port<=last;port++) {
    const server=createServer();
    try {
      await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,address,resolve);});
      const selected=server.address().port;
      await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
      return selected;
    } catch(error) { if(error.code!=='EADDRINUSE')throw error; }
  }
  throw Error('No free port in the configured QA range');
}
