// Shared scripted-browser controls follow the visible manual roster path.
import assert from 'node:assert/strict';
const setupCopy={
  RU:{more:'Источник и первый ход',manual:'Создать героев без подбора',next:'Готово',review:'Проверить группу',create:'Создать мир'},
  EN:{more:'Source and first turn',manual:'Choose heroes without suggestions',next:'Done',review:'Review party',create:'Create world'},
};
export function createWorldButton(page,locale) {
  return page.getByRole('button',{name:setupCopy[locale].create,exact:true});
}
export async function partySize(page,count) {
  assert.ok(Number.isInteger(count)&&count>=1&&count<=4,'Shared phone supports 1–4 players');
  const button=page.locator('.seat-buttons').getByRole('button',{name:String(count),exact:true});
  assert.equal(await button.isVisible(),true,'Party size uses a visible button');
  await button.click();
  assert.equal(await page.locator('.seat-buttons').getByRole('button',{name:String(count),exact:true}).getAttribute('aria-pressed'),'true');
}
export async function manualRoster(page,locale,heroes) {
  const copy=setupCopy[locale];
  await partySize(page,heroes.length);
  await page.getByText(copy.more,{exact:true}).click();
  await page.getByRole('button',{name:copy.manual,exact:true}).click();
  for(const [index,hero] of heroes.entries()) {
    assert.equal(await page.locator('.class-grid [data-class-choice]').count(),12,'Every player can choose all twelve classes');
    const choice=page.locator(`[data-class-choice="${hero.basis}"]`);
    assert.equal(await choice.isVisible(),true,'Class is chosen from a visible card');
    await choice.click();
    const name=page.locator(`[name=${hero.seat}character]`);
    assert.equal(await name.isVisible(),true,'Only the current hero is edited');
    await name.fill(hero.character);
    assert.equal(await page.locator(`[name=${hero.seat}basis]`).inputValue(),hero.basis);
    const next=index+1<heroes.length?copy.next+' · '+(locale==='RU'?'Игрок ':'Player ')+(index+2):copy.review;
    await page.getByRole('button',{name:next,exact:true}).click();
  }
  assert.equal(await createWorldButton(page,locale).isVisible(),true,'CREATE is available on the party review');
  assert.equal(await page.locator('.party-recap .party-member').count(),heroes.length);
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
