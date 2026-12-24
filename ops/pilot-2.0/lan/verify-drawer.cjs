const assert = require('node:assert/strict');
const engines = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const url=process.argv[2];
if(!/^http:\/\/[\d.]+:\d+\/$/.test(url)) throw Error('Pass the isolated home test URL');

async function exercise(engine){
  const browser=await engines[engine].launch({
    executablePath:process.env[engine.toUpperCase()+'_PATH'] || undefined,
    args:engine==='chromium'?['--no-proxy-server']:[]
  });
  try{
    const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
    p.setDefaultTimeout(9000);
    await p.addInitScript(()=>{
      window.traversals=0;
      addEventListener('popstate',()=>window.traversals++);
    });
    await p.goto(url);
    await p.locator('.drawer-handle').tap();
    await p.goBack();
    await p.waitForFunction(()=>document.activeElement===document.querySelector('.drawer-handle'));
    const before=await p.evaluate(()=>window.traversals);
    let count=0;
    p.on('request',req=>{ if(req.url()===url+'api/create') count++; });
    for(const [i,id] of ['staff','key'].entries()) {
      await p.locator(i?'.more':'.drawer-handle').tap();
      await p.locator('[data-item='+id+']').tap();
      await p.locator('#lang').tap();
      await p.locator('.share').waitFor();
      assert.equal(await p.locator('html').getAttribute('lang'),i?'ru':'en');
      assert.equal(count,i+1);
      assert.equal(await p.evaluate(()=>window.traversals),before,'selection must not navigate during creation');
      assert.equal(await p.evaluate(()=>!!history.state?.picker),false);
    }
    console.log(engine,'back, immediate language, no stale traversal, exactly one create per selection PASS');
  }finally{await browser.close();}
}
(async()=>{
  for(const engine of ['webkit','chromium']) await exercise(engine);
})().catch(error=>{console.error(error);process.exitCode=1;});
