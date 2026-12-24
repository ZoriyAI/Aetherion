const assert = require('node:assert/strict');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const url = process.argv[2];
if (!url || !/^http:\/\/[\d.]+:\d+\/$/.test(url)) throw Error('Pass the isolated home test URL');
const engines = { chromium, webkit };

async function exercise(engine) {
  const path = process.env[engine.toUpperCase()+'_PATH'];
  const browser = await engines[engine].launch({
    executablePath:path || undefined, args:engine==='chromium'?['--no-proxy-server']:[]
  });
  const events = [], creates = [], failures = [];
  async function phone(width, height, supportsFullscreen) {
    const page = await browser.newPage({ viewport:{width,height}, hasTouch:true, isMobile:true, deviceScaleFactor:1 });
    page.setDefaultTimeout(14000);
    if (!supportsFullscreen) await page.addInitScript(()=>{
      Object.defineProperty(document,'fullscreenEnabled',{value:false});
    });
    page.on('pageerror',error=>failures.push(error.message));
    page.on('console',msg=>{if(['error','warning'].includes(msg.type())) failures.push(msg.text());});
    page.on('request', request=>{
      const path=new URL(request.url());
      if(path.origin!==new URL(url).origin) failures.push('external dependency: '+path.host);
      if(path.pathname==='/api/create') creates.push(request.postDataJSON().operationId);
    });
    page.on('response',response=>{if(response.status()>=400) failures.push(response.url());});
    await page.goto(url);
    await page.locator('.drawer-handle').waitFor();
    assert.equal(page.url(),url);
    assert.match(await page.title(),/AETHERION/i);
    assert.equal(await page.locator('input,form,iframe,canvas,script[src*="capacitor"],vite-error-overlay,nextjs-portal').count(),0);
    assert.equal(await page.locator('.address:visible').count(),0);
    assert.equal(await page.locator('.panel,.address,.choice').count(),0);
    if (!supportsFullscreen) assert.equal(await page.locator('#screen:visible').count(),0);
    return page;
  }
  async function capture(page, name) {
    await page.evaluate(async()=>{
      await document.fonts.ready;
      await Promise.all([...document.images].map(i=>i.decode()));
      const scene=document.querySelector('dialog').open ? getComputedStyle(document.querySelector('#tray')).backgroundImage : getComputedStyle(document.body,'::before').backgroundImage;
      const url=/url\(["']?([^"')]+)/.exec(scene)?.[1];
      if (!url) throw Error('No scene');
      const texture=new Image(); texture.src=url; await texture.decode(); await Promise.all(document.getAnimations().map(a=>a.finished));
    });
    const metrics=await page.evaluate(()=>({
      buttons:[...document.querySelectorAll('button')].filter(b=>b.offsetHeight)
        .every(b=>b.offsetWidth>=44 && b.offsetHeight>=44),
      width:document.documentElement.scrollWidth<=innerWidth,
      text:document.body.innerText.trim().length,
      height:document.documentElement.scrollHeight-innerHeight,
      mode:document.body.dataset.mode
    }));
    assert(metrics.width && metrics.buttons && metrics.text>24, name+' '+JSON.stringify(metrics));
    if(metrics.mode==='owner') assert.equal(metrics.height,0,name+' should keep actions in the viewport');
    // WebKit automation injects a style tag during screenshot capture, which our CSP blocks.
    // Exercise that engine with production policy intact. Keep Chromium frame evidence.
    if (process.env.PILOT_SHOTS && engine==='chromium') await page.screenshot({path:process.env.PILOT_SHOTS+'/'+engine+'-'+name+'.png'});
    events.push(name+'/'+metrics.mode+'('+metrics.height+')');
  }
  try {
    const owner=await phone(390,844,false), guest=await phone(412,915,true);
    await capture(owner,'entry390');
    await capture(guest,'entry412');
    if (await guest.locator('#screen').isVisible()) {
      await guest.locator('#screen').tap();
      await guest.waitForFunction(()=>document.fullscreenElement || document.querySelector('#screen').hidden);
      if (await guest.evaluate(()=>!!document.fullscreenElement)) {
        await guest.locator('#screen').tap();
        await guest.waitForFunction(()=>!document.fullscreenElement);
        events.push('fullscreen on/off');
      }
    }
    await owner.locator('.drawer-handle').tap();
    assert.equal(await owner.locator('dialog[open] .socket').count(),4);
    await capture(owner,'drawer');
    async function verifyCells(){
      assert.deepEqual(await owner.locator('#tray .socket').evaluateAll(cells=>cells.map(cell=>{
        const box=cell.getBoundingClientRect();
        const hit=document.elementFromPoint(box.x+box.width/2,box.y+box.height/2);
        const plate=cell.querySelector('.plate');
        return (plate.scrollWidth<=plate.clientWidth+1 && cell.contains(hit)) ? cell.dataset.item : null;
      })),['staff','baton','key','pouch']);
    }
    await verifyCells();
    await owner.locator('.drawer-lang').tap();
    await capture(owner,'drawer-en');
    await verifyCells();
    await owner.setViewportSize({width:320,height:568});
    await capture(owner,'drawer320');
    await verifyCells();
    await owner.setViewportSize({width:390,height:844});
    await owner.locator('.drawer-lang').tap();
    await owner.locator('[data-item=staff]').tap();
    await owner.locator('.share').waitFor();
    await capture(owner,'book390');
    await owner.locator('#lang').tap();
    await capture(owner,'book390en');
    assert.equal(creates.length,1);
    await owner.locator('#lang').tap();
    await owner.setViewportSize({width:320,height:568});
    await capture(owner,'book320');
    await owner.setViewportSize({width:844,height:390});
    await capture(owner,'landscape');
    await owner.setViewportSize({width:390,height:697});
    await capture(owner,'book697');
    await owner.locator('.share').tap();
    await owner.locator('.item .online').waitFor();
    await guest.locator('.watch').waitFor();
    const watch=guest.waitForResponse(response=>response.url().endsWith('/api/watch'));
    await guest.locator('.watch').tap();
    const seen=await (await watch).json();
    assert.deepEqual(Object.keys(seen).sort(),['labels','stateVersion']);
    await guest.locator('body[data-mode=guest] .home').waitFor();
    assert.equal(await guest.locator('.fact,.save,.share,.more').count(),0);
    await capture(guest,'shared');
    assert(await guest.locator('.note').evaluate(note=>{
      const box=note.getBoundingClientRect();
      return box.left>innerWidth*.50 && box.top>innerHeight*.5 && box.right<=innerWidth;
    }));
    await guest.locator('#lang').tap();
    await guest.setViewportSize({width:320,height:568});
    await capture(guest,'guest320-en');
    await guest.locator('#lang').tap();
    await capture(guest,'guest320');
    await owner.locator('.share').tap();
    await owner.locator('.share').waitFor();
    await guest.locator('.drawer-handle').waitFor();
    assert.equal(await guest.locator('.watch,.save,.sheet').count(),0);
    await guest.setViewportSize({width:320,height:568});
    await capture(guest,'entry320');
    await owner.locator('.home').tap();
    await owner.locator('.save').waitFor();
    await owner.reload();
    await owner.locator('.save').waitFor();
    await capture(owner,'saves');
    await owner.locator('.save').tap();
    await owner.locator('.share').waitFor();
    assert.equal(creates.length,1);
    for (const id of ['baton','key','pouch']) {
      await owner.locator('.more').tap();
      await owner.locator('dialog[open] [data-item='+id+']').tap();
      await owner.locator('.share').waitFor();
      await capture(owner,id);
    }
    await owner.locator('.home').tap();
    await owner.locator('.save').first().waitFor();
    assert.equal(await owner.locator('.save').count(),4);
    assert.equal(new Set(creates).size,4);
    assert.equal(creates.length,4);
    assert.deepEqual(failures,[]);
    console.log(engine,browser.version(),events.join(' '),'4 saves, no gesture gate, guest signal/revoke and console PASS');
  } finally {await browser.close();}
}
(async()=>{
  for(const engine of process.argv.slice(3).length ? process.argv.slice(3) : Object.keys(engines)) await exercise(engine);
})().catch(error=>{console.error(error);process.exitCode=1;});
