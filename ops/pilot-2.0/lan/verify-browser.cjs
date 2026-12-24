const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
const url=process.argv[2];
if(!url || new URL(url).protocol!=='http:' || new URL(url).pathname!=='/') throw Error('Pass a local test root URL');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-proxy-server']});
 const capture=async(page,file)=>{
  await page.evaluate(()=>document.fonts.ready);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert(await page.evaluate(()=>[...document.querySelectorAll('button')].filter(b=>b.offsetHeight).every(b=>b.clientHeight>=42)));
  if(process.env.PILOT_SHOTS) await page.screenshot({path:process.env.PILOT_SHOTS+'/'+file+'.png'});
 };
 try {
  const owner=await browser.newPage({viewport:{width:1440,height:900}});
  const guest=await browser.newPage({viewport:{width:390,height:844}});
  const errors=[];
  let creates=0, guestResponse;
  owner.on('request',req=>{if(req.url().endsWith('/create'))creates++});
  guest.on('response',async r=>{if(r.url().endsWith('/api/watch')) guestResponse=await r.json()});
  for(const page of [owner,guest]) {
    page.setDefaultTimeout(12000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(url);
    await page.locator(page===owner?'.choice':'.drawer-handle').first().waitFor();
    assert.equal(await page.locator('input,canvas,form').count(),0);
    if(page===owner) assert.equal(await page.locator('.address').getAttribute('href'),new URL(url).origin+'/');
    else assert.equal(await page.locator('.address').count(),0);
    await capture(page,'lobby-'+page.viewportSize().width);
  }
  for(const [i,item] of ['staff','baton','key','pouch'].entries()) {
    if(i) await owner.locator('.new').click();
    await owner.locator('[data-item="'+item+'"]:visible').click();
    await owner.locator('#lang').click();
    await owner.locator('.share').waitFor();
    assert.equal(creates,i+1);
    await capture(owner,'owner-'+item);
    if(!i) {
      await owner.locator('.share').click();
      await owner.locator('.item .online').waitFor();
      await guest.locator('.watch').click();
      await guest.locator('body[data-mode=guest] .home').waitFor();
      assert.equal(await guest.locator('.share,.save,.fact,.choice:visible').count(),0);
      assert.deepEqual(Object.keys(guestResponse).sort(),['labels','stateVersion']);
      assert(!/weapon|bright|dim|details|material|modelKey|staff|посох/i.test(JSON.stringify(guestResponse)));
      await capture(guest,'guest-390');
      await guest.locator('#lang').click();
      await guest.setViewportSize({width:320,height:690});
      await capture(guest,'guest-320');
      await owner.locator('.share').click();
      await owner.locator('.share').waitFor();
      await guest.locator('.drawer-handle').waitFor();
      assert.equal(await guest.locator('.watch,.save').count(),0);
      console.log('Same address, no code, guest disclosure and owner-only revoke PASS');
    }
    await owner.locator('.home').click();
    await owner.locator('.new').waitFor();
    assert.equal(await owner.locator('.save').count(),i+1);
    console.log(item,'PASS');
  }
  await owner.reload();
  await owner.locator('.new').waitFor();
  assert.equal(await owner.locator('.save').count(),4);
  await owner.locator('.save').last().click();
  await owner.locator('.share').waitFor();
  assert.equal(creates,4);
  await owner.locator('.home').click();
  await owner.locator('.new').waitFor();
  for(const [width,height] of [[1920,1080],[412,915],[390,844],[320,690]]) {
    await owner.setViewportSize({width,height});
    await capture(owner,'saves-'+width);
    await owner.locator('.new').click();
    await capture(owner,'picker-'+width);
    await owner.goBack();
    await owner.locator('dialog').waitFor({state:'hidden'});
    assert(await owner.locator('.new').evaluate(el=>document.activeElement===el));
  }
  console.log('Reload, back, return focus, 320/390/412/1440/1920 PASS');
  const lost=[];
  await guest.route('**/api/create',async route=>{
    lost.push(route.request().postDataJSON().operationId);
    if(lost.length===1) {
      await route.fetch();
      await route.abort('connectionreset');
    } else await route.continue();
  });
  await guest.setViewportSize({width:390,height:844});
  await guest.locator('.drawer-handle').click();
  await guest.locator('[data-item="key"]').click();
  await guest.locator('.retry').waitFor();
  await guest.locator('#lang').click();
  await capture(guest,'reconnect');
  await guest.locator('.retry').click();
  await guest.locator('.share').waitFor();
  assert.equal(lost.length,2);
  assert.equal(lost[0],lost[1]);
  await guest.locator('.home').click();
  await guest.locator('.new').waitFor();
  assert.equal(await guest.locator('.save').count(),1);
  assert.deepEqual(errors,[]);
  console.log('Lost reply after commit, same operationId, RU/EN, one save PASS');
 } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
